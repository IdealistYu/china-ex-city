// JSON 轨迹：用 json-scan.js 流式逐条读取，每条按结构判断是哪种记录（同一个文件里不必只有一种）。
// 结构对照真实导出（字段名、类型来自 LocationHistoryFormat 的 schema、timelinize / dawarich / Reitti 的解析代码与真实样例）：
//
// Google 位置记录（Takeout 旧版）Records.json：{ "locations": [{ latitudeE7, longitudeE7（整数，度 × 10⁷）,
//   timestamp（ISO，UTC）或 timestampMs（毫秒数的字符串，更旧的导出）, accuracy（米）, velocity（米/秒）, altitude（米） }] }
// Google 语义位置记录（Takeout 旧版，按月一个文件 2023_JANUARY.json）：{ "timelineObjects": [ { placeVisit } | { activitySegment } ] }
//   placeVisit：location { latitudeE7, longitudeE7 }（可能为空，退而用 centerLatE7 / centerLngE7、otherCandidateLocations[0]），
//               duration { startTimestamp, endTimestamp }（ISO；更旧的是 startTimestampMs / endTimestampMs）；childVisits 与它重叠，不重复算
//   activitySegment：startLocation / endLocation { latitudeE7, longitudeE7 }（可能为空）, duration,
//               waypointPath.waypoints [{ latE7, lngE7 }]（没有时间）, simplifiedRawPath.points [{ latE7, lngE7, timestamp }]
// Google 地图时间轴（2024 年起存在手机上，安卓导出 Timeline.json）：
//   { "semanticSegments": [{ startTime, endTime（ISO，带当地时区）, visit | activity | timelinePath | timelineMemory }],
//     "rawSignals": [{ position: { LatLng, accuracyMeters, altitudeMeters, timestamp, speedMetersPerSecond } } | wifiScan | activityRecord],
//     "userLocationProfile": {…} }
//   坐标是字符串「39.9042°, 116.4074°」；visit.topCandidate.placeLocation.latLng、activity.start.latLng / end.latLng、
//   timelinePath [{ point, time }]、rawSignals 里是大写 L 的 LatLng
// Google 地图时间轴（iPhone 导出 location-history.json）：根是数组 [{ startTime, endTime, visit | activity | timelinePath | timelineMemory }]
//   坐标是「geo:39.9042,116.4074」；visit.topCandidate.placeLocation 直接是字符串；activity.start / end 是字符串；
//   timelinePath [{ point, durationMinutesOffsetFromStartTime（分钟数的字符串）}]；所有数字都是字符串
// Google「Timeline Edits.json」：{ "timelineEdits": [{ rawSignal: { signal: { position: { point: { latE7, lngE7 }, timestamp } } } }] }（零星的点）
// GeoJSON（RFC 7946，坐标 [经, 纬, 高]）：Point / MultiPoint / LineString / MultiLineString；
//   时间在 properties：点的 time / timestamp 等；线的 coordTimes（togeojson）或 coordinateProperties.times
// OwnTracks：{ _type: "location", lat, lon, tst, vel（km/h）, acc, alt }
// 其他 App 的「点数组」：对象里有 lat / latitude 与 lon / lng / longitude，时间在 time / timestamp / tst / date 等
import { textChunks, parseTime } from './parse.js';
import { scanJson } from './json-scan.js';
import { pushStay, pushPath } from './xml.js';
import { pushOwnTracks } from './lines.js';

const fail = (code, detail = '') => Object.assign(new Error(code), { code, detail });
const num = v => (v == null || v === '' ? NaN : +v);

// 「39.9°, 116.4°」「geo:39.9,116.4」「39.9, 116.4」→ [纬, 经]
const latLngStr = s => {
  if (typeof s !== 'string') return null;
  const p = s.replace(/^geo:/i, '').replace(/°/g, '').split(/\s*,\s*/).map(Number);
  return p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180 ? [p[0], p[1]] : null;
};
const e7 = (lat, lon) => (Number.isFinite(+lat) && Number.isFinite(+lon) && (+lat || +lon) ? [+lat / 1e7, +lon / 1e7] : null);
const locE7 = o => (o ? e7(o.latitudeE7 ?? o.latE7, o.longitudeE7 ?? o.lngE7) : null);
const time = v => parseTime(typeof v === 'number' ? String(v) : v);

const firstKey = (o, keys) => {
  for (const k of keys) if (o[k] != null && o[k] !== '') return o[k];
  return undefined;
};
const LAT = ['lat', 'latitude', 'Latitude', 'Lat', 'LAT'];
const LON = ['lon', 'lng', 'longitude', 'long', 'Longitude', 'Lng', 'Lon', 'LON', 'LNG'];
const TIME = ['time', 'timestamp', 'tst', 'datetime', 'dateTime', 'date', 'start_time', 'startDate', 'recordedAt', 'recorded_at', 'createdAt', 'created_at', 'locationTime', 'gpsTime', 'utc', 'ts'];

export const parseJson = async (file, pts, onBytes) => {
  let count = 0;
  const kinds = new Set();
  const root = {}; // 根对象里不是数组的值（单个 GeoJSON Feature / Geometry 时用）
  const rootCoords = [];
  const add = (lat, lon, [t, naive] = [NaN, 0], spd = NaN, alt = NaN, acc = NaN) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
    pts.push(lat, lon, t, spd, alt, acc, naive);
    count++;
  };
  const stay = (p, t0, t1) => { if (p) count += pushStay(pts, p[0], p[1], t0[0], t1[0], t0[1]); };
  const path = (list, t0, t1) => { count += pushPath(pts, list.filter(Boolean), t0[0], t1[0], t0[1]); };

  // ---------- Google ----------
  const record = o => { // Records.json
    const p = locE7(o);
    if (!p) return false;
    add(p[0], p[1], time(o.timestamp ?? o.timestampMs), num(o.velocity), num(o.altitude), num(o.accuracy));
    return true;
  };
  const timelineObject = o => { // 语义位置记录
    if (o.placeVisit) {
      const v = o.placeVisit, d = v.duration ?? {};
      const p = locE7(v.location) ?? e7(v.centerLatE7, v.centerLngE7) ?? locE7(v.otherCandidateLocations?.[0]);
      stay(p, time(d.startTimestamp ?? d.startTimestampMs), time(d.endTimestamp ?? d.endTimestampMs));
      return true;
    }
    if (o.activitySegment) {
      const a = o.activitySegment, d = a.duration ?? {};
      const t0 = time(d.startTimestamp ?? d.startTimestampMs), t1 = time(d.endTimestamp ?? d.endTimestampMs);
      for (const q of a.simplifiedRawPath?.points ?? []) {
        const p = locE7(q);
        if (p) add(p[0], p[1], time(q.timestamp ?? q.timestampMs), NaN, NaN, num(q.accuracyMeters));
      }
      path([locE7(a.startLocation), ...(a.waypointPath?.waypoints ?? []).map(locE7), locE7(a.endLocation)], t0, t1);
      return true;
    }
    return false;
  };
  const segment = o => { // 时间轴（安卓 semanticSegments、iPhone 根数组）
    if (!o || typeof o !== 'object' || !('startTime' in o || 'endTime' in o) || !(o.visit || o.activity || o.timelinePath || o.timelineMemory)) return false;
    const t0 = time(o.startTime), t1 = time(o.endTime);
    if (o.visit) {
      if (+o.visit.hierarchyLevel > 0) return true; // 子地点与上一级重叠
      const pl = o.visit.topCandidate?.placeLocation;
      stay(latLngStr(pl?.latLng ?? pl), t0, t1);
    } else if (o.activity) {
      const s = o.activity.start, e = o.activity.end;
      path([latLngStr(s?.latLng ?? s), latLngStr(e?.latLng ?? e)], t0, t1);
    } else if (Array.isArray(o.timelinePath)) {
      for (const q of o.timelinePath) {
        const p = latLngStr(q.point);
        if (!p) continue;
        const off = num(q.durationMinutesOffsetFromStartTime);
        add(p[0], p[1], q.time ? time(q.time) : Number.isFinite(off) ? [t0[0] + off * 60, t0[1]] : t0);
      }
    }
    return true; // timelineMemory 等没有坐标，也算认出来了
  };
  const rawSignal = o => {
    const q = o?.position;
    if (!q) return o && ('wifiScan' in o || 'activityRecord' in o);
    const p = latLngStr(q.LatLng ?? q.latLng);
    if (p) add(p[0], p[1], time(q.timestamp), num(q.speedMetersPerSecond), num(q.altitudeMeters), num(q.accuracyMeters));
    return true;
  };
  const timelineEdit = o => {
    const q = o?.rawSignal?.signal?.position;
    if (!q) return !!o?.placeAggregates || !!o?.rawSignal;
    const p = locE7(q.point);
    if (p) add(p[0], p[1], time(q.timestamp), NaN, num(q.altitudeMeters), num(q.accuracyMm) / 1000);
    return true;
  };

  // ---------- GeoJSON ----------
  const geometry = (g, props = {}) => {
    if (!g || typeof g !== 'object') return false;
    const c = g.coordinates;
    const one = (xy, t) => add(+xy?.[1], +xy?.[0], t, NaN, num(xy?.[2]));
    const timeOf = p => time(firstKey(p, TIME) ?? p.timespan?.begin);
    if (g.type === 'Point') {
      const ts = props.timespan;
      if (ts?.begin && ts?.end) stay([+c?.[1], +c?.[0]], time(ts.begin), time(ts.end));
      else one(c, timeOf(props));
    } else if (g.type === 'MultiPoint') {
      const times = props.coordTimes ?? props.coordinateProperties?.times ?? props.times;
      c?.forEach((xy, i) => one(xy, times?.[i] != null ? time(times[i]) : timeOf(props)));
    } else if (g.type === 'LineString' || g.type === 'MultiLineString') {
      const lines = g.type === 'LineString' ? [c] : c;
      let times = props.coordTimes ?? props.coordinateProperties?.times ?? props.times;
      // togeojson：只有一段时 coordTimes 不再套一层数组
      if (g.type === 'LineString' || (Array.isArray(times) && times.length && !Array.isArray(times[0]))) times = [times];
      lines?.forEach((line, k) => {
        const tl = times?.[k];
        if (Array.isArray(tl) && tl.length === line.length) line.forEach((xy, i) => one(xy, time(tl[i])));
        else path(line.map(xy => [+xy[1], +xy[0]]), time(props.timespan?.begin ?? firstKey(props, TIME)), time(props.timespan?.end ?? firstKey(props, TIME)));
      });
    } else if (g.type === 'GeometryCollection') g.geometries?.forEach(x => geometry(x, props));
    else return g.type === 'Polygon' || g.type === 'MultiPolygon'; // 区域不是足迹，认得但不用
    return true;
  };
  const feature = o => o?.type === 'Feature' && (geometry(o.geometry, o.properties ?? {}) || true);

  // ---------- Arc Timeline（timelineItems：isVisit、startDate、endDate、center、samples[{ date, location }]） ----------
  const arcItem = o => {
    if (!o || !Array.isArray(o.samples) || !('isVisit' in o || 'itemId' in o)) return false;
    for (const s of o.samples) {
      const l = s?.location;
      if (l && Number.isFinite(+l.latitude) && Number.isFinite(+l.longitude))
        add(+l.latitude, +l.longitude, arcTime(s.date ?? l.timestamp), num(l.speed), num(l.altitude), num(l.horizontalAccuracy));
    }
    const c = o.center ?? o.place?.center;
    if (o.isVisit && c && Number.isFinite(+c.latitude)) stay([+c.latitude, +c.longitude], arcTime(o.startDate), arcTime(o.endDate));
    return true;
  };
  // Swift 默认把日期写成「2001-01-01 起的秒数」
  const arcTime = v => (typeof v === 'number' && v < 1e9 ? [v + 978307200, 0] : time(v));

  // ---------- 通用点 ----------
  const generic = o => {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return false;
    if (o._type) return pushOwnTracks(pts, o) ? (count++, kinds.add('owntracks'), true) : o._type !== 'location';
    for (const src of [o, o.location, o.position, o.coords, o.coordinate, o.point]) {
      if (!src || typeof src !== 'object') continue;
      const lat = num(firstKey(src, LAT)), lon = num(firstKey(src, LON));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const tv = firstKey(o, TIME) ?? firstKey(src, TIME);
      let tt = time(tv);
      // Swarm（Foursquare）导出：createdAt 是 UTC，timeZoneOffset 只是当地时区
      if (tt[1] && o.timeZoneOffset != null) tt = [tt[0], 0];
      add(lat, lon, tt, num(o.speed ?? src.speed), num(o.altitude ?? o.alt ?? o.elevation ?? src.altitude), num(o.accuracy ?? o.acc ?? src.accuracy));
      return true;
    }
    return false;
  };

  const handlers = [
    ['google', record], ['google', timelineObject], ['google', segment], ['google', rawSignal], ['google', timelineEdit],
    ['geojson', feature], ['geojson', o => o?.type && o?.coordinates && geometry(o)], ['json', generic], ['arc', arcItem],
  ];
  // 按键名先试最可能的那种，认不出再全部试一遍
  const byKey = {
    locations: [0, 7], timelineItems: [8], timelineObjects: [1], semanticSegments: [2], rawSignals: [3], timelineEdits: [4], features: [5, 6], geometries: [6],
  };
  let unknown = 0;
  const onItem = (key, v) => {
    if (key === null || byKey[key] || Array.isArray(v) || (v && typeof v === 'object' && key !== 'properties' && key !== 'geometry' && key !== 'userLocationProfile')) {
      if (key === 'coordinates') { rootCoords.push(v); return; }
      if (!v || typeof v !== 'object') return;
      const order = byKey[key] ?? handlers.map((_, i) => i);
      for (const i of order) {
        if (handlers[i][1](v)) { if (handlers[i][0] !== 'json' || !kinds.size) kinds.add(handlers[i][0]); return; }
      }
      if (byKey[key]) for (const [k, h] of handlers) if (h(v)) { kinds.add(k); return; }
      unknown++;
    }
    if (key !== null) root[key] = v;
  };
  await scanJson(textChunks(file, onBytes), onItem);
  // 单个 Feature / Geometry 作为根
  if (root.type === 'Feature' && root.geometry) { if (geometry(root.geometry, root.properties ?? {})) kinds.add('geojson'); }
  else if (root.type && rootCoords.length && geometry({ type: root.type, coordinates: rootCoords })) kinds.add('geojson');
  // Google 的设置文件、只有常去地点的时间轴导出：认得，但没有足迹
  if (!kinds.size && (root.userLocationProfile || root.deviceSettings || root.retentionWindowDays != null)) kinds.add('google');
  if (!count && !kinds.size) throw fail('json-unknown');
  return { format: ['google', 'geojson', 'owntracks', 'arc'].find(k => kinds.has(k)) ?? 'json', points: count };
};
