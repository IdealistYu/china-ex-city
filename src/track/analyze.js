// 轨迹点 → 每个城市的统计（过夜、每天停留多久、点数）。参数见 rules.js 里 stage 为 'analyze' 的那些。
//
// 步骤：
// 1. 清洗：换算坐标系、丢掉误差太大的点、按时间排序、去掉重复点和单点漂移；
// 2. 交通：速度或海拔超过飞机门槛的点记为「飞过」，不算到过；
// 3. 找城市：每个点按地图上的城市边界找所在城市；
// 4. 停留：同一城市里前后两个点之间，如果移动得很慢（低于 slowSpeed），或者很久没记录但位置几乎没变（手机放着不动、睡觉），
//    这段时间算「停留」，按北京时间分到每一天、每一夜；
// 5. 汇总：每个城市每一夜停留了几小时、每一天停留了几分钟。
import { gcjToWgs, bdToWgs, distance } from './geo.js';

const BJ = 8 * 3600, DAY = 86400;

// 在 [t0, t1) 这段停留时间里，按北京时间切分到每一天、每一夜
const addStay = (m, t0, t1, p) => {
  const a = t0 + BJ, b = t1 + BJ;
  for (let d = Math.floor(a / DAY); d * DAY < b; d++) {
    const s = Math.min(b, (d + 1) * DAY) - Math.max(a, d * DAY);
    if (s > 0) m.days.set(d, (m.days.get(d) ?? 0) + s);
  }
  // 夜间时段：第 d 天 nightStart 点到第 d+1 天 nightEnd 点（nightStart 可以大于 24，即凌晨开始）
  const start = p.nightStart * 3600, len = (24 + p.nightEnd) * 3600 - start;
  for (let d = Math.floor(a / DAY) - 2; d * DAY + start < b; d++) {
    const w0 = d * DAY + start, w1 = w0 + len;
    const s = Math.min(b, w1) - Math.max(a, w0);
    if (s > 0) m.nights.set(d, (m.nights.get(d) ?? 0) + s);
  }
};

/**
 * @param pts   parse.js 的 Points
 * @param index geo.js 的 CityIndex
 * @param p     参数（rules.js）
 * @param fwss  世界迷雾的统计 Map<代码, 像素数>（可选）
 */
export const analyze = (pts, index, p, fwss = null, onProgress = null) => {
  const n = pts.n;
  const fs = p.flightSpeed / 3.6, slow = p.slowSpeed / 3.6, gap = p.visitGap * 60, idle = p.idleHours * 3600, idleM = p.idleKm * 1000;
  const tzShift = p.timezone * 3600;
  const toWgs = p.coord === 'gcj02' ? gcjToWgs : p.coord === 'bd09' ? bdToWgs : null;
  const stats = { total: n, inaccurate: 0, outside: 0, flight: 0, drift: 0, duplicate: 0, timed: 0, untimed: 0, first: Infinity, last: -Infinity };

  // ---------- 1. 清洗 ----------
  const lat = new Float64Array(n), lon = new Float64Array(n), t = new Float64Array(n);
  const keep = [];
  for (let i = 0; i < n; i++) {
    if (pts.acc[i] > p.maxAccuracy) { stats.inaccurate++; continue; }
    let x = pts.lon[i], y = pts.lat[i];
    if (toWgs && !pts.fixed[i]) [x, y] = toWgs(x, y);
    lon[i] = x; lat[i] = y;
    t[i] = pts.naive[i] ? pts.t[i] - tzShift : pts.t[i];
    keep.push(i);
  }
  const timed = keep.filter(i => !Number.isNaN(t[i])).sort((a, b) => t[a] - t[b]);
  const untimed = keep.filter(i => Number.isNaN(t[i]));

  const metrics = new Map();
  const cityOf = code => {
    let m = metrics.get(code);
    if (!m) metrics.set(code, m = { code, points: 0, untimed: 0, flight: 0, fwss: 0, days: new Map(), nights: new Map(), seen: new Set(), first: Infinity, last: -Infinity });
    return m;
  };

  // 去重 + 单点漂移：A → B → A，B 离两边都远、A 与 A' 很近、跳过去的速度不合理
  const seq = [];
  for (const i of timed) {
    const j = seq.at(-1);
    if (j !== undefined && t[i] === t[j] && Math.abs(lat[i] - lat[j]) < 1e-6 && Math.abs(lon[i] - lon[j]) < 1e-6) { stats.duplicate++; continue; }
    seq.push(i);
  }
  const ok = new Uint8Array(seq.length).fill(1);
  if (p.drift) {
    for (let k = 1; k < seq.length - 1; k++) {
      const a = seq[k - 1], b = seq[k], c = seq[k + 1];
      const ab = distance(lat[a], lon[a], lat[b], lon[b]), bc = distance(lat[b], lon[b], lat[c], lon[c]);
      const ac = distance(lat[a], lon[a], lat[c], lon[c]);
      const v = ab / Math.max(1, t[b] - t[a]);
      if (ab > 1000 && bc > 1000 && ac < Math.min(ab, bc) * 0.3 && v > 50) { ok[k] = 0; stats.drift++; }
    }
  }

  // ---------- 2～4. 交通、城市、停留 ----------
  let prev = -1, prevCode = null, prevAny = -1;
  const step = Math.max(1, Math.floor(seq.length / 50));
  for (let k = 0; k < seq.length; k++) {
    if (onProgress && k % step === 0) onProgress(k / seq.length);
    if (!ok[k]) continue;
    const i = seq[k];
    // 飞机：报告的速度、海拔，或者与上一个点之间的平均速度（间隔 10 分钟以内、距离 1 km 以上才算）。
    // 定位跳动偶尔也会被当成飞行，只是这个点不算，不影响结果
    let flying = pts.spd[i] > fs || (p.flightAltitude > 0 && pts.alt[i] > p.flightAltitude);
    if (!flying && prevAny >= 0) {
      const dt = t[i] - t[prevAny];
      if (dt > 0 && dt <= 600) {
        const d = distance(lat[prevAny], lon[prevAny], lat[i], lon[i]);
        flying = d > 1000 && d / dt > fs;
      }
    }
    prevAny = i;
    if (flying) {
      stats.flight++;
      const code = index.lookup(lon[i], lat[i]);
      if (code) cityOf(code).flight++;
      prev = -1; prevCode = null; // 飞行前后的两段不连起来算停留
      continue;
    }
    const code = index.lookup(lon[i], lat[i], p.snapKm);
    if (!code) { stats.outside++; prev = -1; prevCode = null; continue; }
    stats.timed++;
    if (t[i] < stats.first) stats.first = t[i];
    if (t[i] > stats.last) stats.last = t[i];
    const m = cityOf(code);
    m.points++;
    m.seen.add(Math.floor((t[i] + BJ) / DAY));
    if (t[i] < m.first) m.first = t[i];
    if (t[i] > m.last) m.last = t[i];
    if (prevCode === code) {
      const dt = t[i] - t[prev];
      if (dt > 0) {
        const d = distance(lat[prev], lon[prev], lat[i], lon[i]);
        if (dt <= gap ? d / dt <= slow : dt <= idle && d <= idleM) addStay(m, t[prev], t[i], p);
      }
    }
    prev = i; prevCode = code;
  }

  // 没有时间的点：只数点数
  for (const i of untimed) {
    const code = index.lookup(lon[i], lat[i], p.snapKm);
    if (!code) { stats.outside++; continue; }
    stats.untimed++;
    cityOf(code).untimed++;
  }
  if (fwss) for (const [code, px] of fwss) cityOf(code).fwss += px;

  // ---------- 5. 汇总：可传给页面的普通对象 ----------
  const cities = [...metrics.values()].map(m => ({
    code: m.code,
    points: m.points,
    untimed: m.untimed,
    flight: m.flight,
    fwss: m.fwss,
    nights: [...m.nights.values()].map(s => Math.round(s / 360) / 10).filter(h => h >= 0.5),
    days: [...m.days.values()].map(s => Math.round(s / 60)),
    seenDays: m.seen.size,
    first: Number.isFinite(m.first) ? m.first : null,
    last: Number.isFinite(m.last) ? m.last : null,
  }));
  if (!Number.isFinite(stats.first)) stats.first = stats.last = null;
  return { cities, stats };
};
