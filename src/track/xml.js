// KML / TCX：和 GPX 一样不用 XML 解析器，分块读文字，按标签逐段取出。
//
// KML（Google 地球、两步路、六只脚、Google 地图旧版时间轴导出……），坐标一律是「经度,纬度[,海拔]」：
//   <Placemark> 里可能有：
//     <Point><coordinates>经,纬,高</coordinates>          一个地点
//     <LineString><coordinates>经,纬,高 经,纬,高 …</coordinates>  一条线（点之间用空白分隔）
//     <gx:Track><when>时间</when>…<gx:coord>经 纬 高</gx:coord>…   带时间的轨迹（when 与 gx:coord 按顺序一一对应，坐标用空格分隔）
//     <TimeStamp><when>…</when></TimeStamp> 或 <TimeSpan><begin>…</begin><end>…</end></TimeSpan>
//   地点带 TimeSpan：在 begin～end 期间一直在这里（Google 时间轴的「停留」）；
//   线带 TimeSpan：起点 begin、终点 end，中间各点按距离分配时间。
// TCX（Garmin Training Center）：<Trackpoint> 里的 <Time>、<Position><LatitudeDegrees>/<LongitudeDegrees>、<AltitudeMeters>、
//   扩展里的 <Speed>（米/秒）。没有 <Position> 的点（室内跑步机）跳过。
import { textChunks, parseTime } from './parse.js';
import { distance } from './geo.js';

const fail = (code, detail = '') => Object.assign(new Error(code), { code, detail });

// 逐个取出 <名称 …>…</名称>（允许命名空间前缀，如 kml:Placemark），交给 fn(块内文字)
const eachBlock = async (file, tagName, onBytes, fn) => {
  const open = new RegExp(`<(?:\\w+:)?${tagName}\\b`, 'g');
  const close = new RegExp(`</(?:\\w+:)?${tagName}\\s*>`, 'g');
  let buf = '';
  for await (const text of textChunks(file, onBytes)) {
    buf += text;
    let from = 0;
    for (;;) {
      open.lastIndex = from;
      const o = open.exec(buf);
      if (!o) { from = Math.max(from, buf.length - tagName.length - 8); break; }
      close.lastIndex = o.index;
      const c = close.exec(buf);
      if (!c) { from = o.index; break; }
      fn(buf.slice(o.index, c.index));
      from = close.lastIndex;
    }
    buf = buf.slice(from);
  }
};

const inner = (s, tagName) => {
  const m = new RegExp(`<(?:\\w+:)?${tagName}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tagName}\\s*>`).exec(s);
  return m ? m[1].trim() : null;
};
const all = (s, tagName) => [...s.matchAll(new RegExp(`<(?:\\w+:)?${tagName}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tagName}\\s*>`, 'g'))].map(m => m[1].trim());
const cdata = s => s.replace(/^<!\[CDATA\[|\]\]>$/g, '').trim();

// 停留：起止时间之间每 30 分钟补一个点，分析时按「原地停留」计时（停留可能比「没有记录也算原地」的上限还长）
export const pushStay = (pts, lat, lon, t0, t1, naive = 0, acc = NaN) => {
  if (!(t1 > t0)) { pts.push(lat, lon, t0, NaN, NaN, acc, naive); return 1; }
  let n = 0;
  for (let t = t0; t < t1; t += 1800, n++) pts.push(lat, lon, t, 0, NaN, acc, naive);
  pts.push(lat, lon, t1, 0, NaN, acc, naive);
  return n + 1;
};

// 一串点（[纬, 经]）只知道起止时间：按距离比例分配时间
export const pushPath = (pts, coords, t0, t1, naive = 0) => {
  if (!coords.length) return 0;
  if (!(Number.isFinite(t0) && Number.isFinite(t1) && t1 >= t0) || coords.length === 1) {
    const t = Number.isFinite(t0) ? t0 : t1;
    for (const [lat, lon] of coords) pts.push(lat, lon, t, NaN, NaN, NaN, naive);
    return coords.length;
  }
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + distance(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]));
  const total = cum.at(-1);
  coords.forEach(([lat, lon], i) => pts.push(lat, lon, t0 + (t1 - t0) * (total ? cum[i] / total : i / (coords.length - 1)), NaN, NaN, NaN, naive));
  return coords.length;
};

// 「经,纬[,高]」或「经 纬 高」（gx:coord）
const lonLat = s => {
  const p = s.trim().split(/[\s,]+/).map(Number);
  return p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[1]) <= 90 && Math.abs(p[0]) <= 180 ? [p[1], p[0], p[2]] : null;
};

export const parseKml = async (file, pts, onBytes) => {
  let count = 0;
  await eachBlock(file, 'Placemark', onBytes, pm => {
    // gx:Track（可能有好几段，如 gx:MultiTrack）
    const tracks = all(pm, 'Track');
    for (const tr of tracks) {
      const whens = all(tr, 'when'), coords = all(tr, 'coord');
      coords.forEach((c, i) => {
        const p = lonLat(c);
        if (!p) return;
        const [t, naive] = parseTime(whens[i]);
        pts.push(p[0], p[1], t, NaN, Number.isFinite(p[2]) ? p[2] : NaN, NaN, naive);
        count++;
      });
    }
    if (tracks.length) return;
    const stamp = parseTime(inner(pm, 'TimeStamp') && inner(inner(pm, 'TimeStamp'), 'when'));
    const span = inner(pm, 'TimeSpan');
    const [t0, n0] = span ? parseTime(inner(span, 'begin')) : stamp;
    const [t1] = span ? parseTime(inner(span, 'end')) : stamp;
    const naive = span ? n0 : stamp[1];
    for (const c of all(pm, 'coordinates')) {
      const list = cdata(c).split(/\s+/).map(lonLat).filter(Boolean);
      if (!list.length) continue;
      if (/<(?:\w+:)?Point\b/.test(pm) && list.length === 1) count += pushStay(pts, list[0][0], list[0][1], t0, t1, naive);
      else count += pushPath(pts, list.map(p => [p[0], p[1]]), t0, t1, naive);
    }
  });
  return { format: 'kml', points: count };
};

export const parseTcx = async (file, pts, onBytes) => {
  let count = 0;
  await eachBlock(file, 'Trackpoint', onBytes, tp => {
    const pos = inner(tp, 'Position');
    if (!pos) return;
    const lat = +inner(pos, 'LatitudeDegrees'), lon = +inner(pos, 'LongitudeDegrees');
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const [t, naive] = parseTime(inner(tp, 'Time'));
    const alt = inner(tp, 'AltitudeMeters'), spd = inner(tp, 'Speed');
    pts.push(lat, lon, t, spd == null ? NaN : +spd, alt == null ? NaN : +alt, NaN, naive);
    count++;
  });
  if (!count) throw fail('no-points');
  return { format: 'tcx', points: count };
};
