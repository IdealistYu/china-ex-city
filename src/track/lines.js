// 按行记录的文本格式：NMEA 0183、IGC、OwnTracks Recorder（.rec）。
//
// NMEA 0183（行车记录仪、GPS 记录仪的原始输出）：$GPRMC / $GNRMC 等（前两个字母是卫星系统：GP、GN、GL、BD、GB、GA），
//   RMC：时间 hhmmss.ss, 状态 A 有效 / V 无效, 纬度 ddmm.mmmm, N/S, 经度 dddmm.mmmm, E/W, 速度（节）, 航向, 日期 ddmmyy, …*校验
//   GGA：时间, 纬度, N/S, 经度, E/W, 定位质量（0 无效）, 卫星数, HDOP, 海拔, M, …（没有日期，借用最近一条 RMC 的日期）
//   时间是 UTC。行尾 *hh 是 $ 与 * 之间所有字符的异或，对不上的行跳过。
// IGC（滑翔伞 / 滑翔机飞行记录）：B 记录「B HHMMSS DDMMmmm N DDDMMmmm E A 气压高度5位 GNSS高度5位」，
//   日期在头部 HFDTE（「HFDTE010524」或「HFDTEDATE:010524,01」），时间是 UTC，过了午夜时间会变小。
// OwnTracks Recorder（.rec）：每行「ISO时间<Tab 或空格>主题或*<Tab 或空格>JSON」，JSON 的 _type 为 location 时有 lat、lon、tst（Unix 秒）、
//   vel（km/h）、acc（米）、alt（米）。
import { textChunks } from './parse.js';

const fail = (code, detail = '') => Object.assign(new Error(code), { code, detail });

const eachLine = async (file, onBytes, fn) => {
  let carry = '';
  for await (const text of textChunks(file, onBytes)) {
    const lines = (carry + text).split(/\r?\n|\r/);
    carry = lines.pop();
    for (const l of lines) fn(l);
  }
  if (carry) fn(carry);
};

// ---------- NMEA ----------
export const looksNmea = head => /(^|\n)[^\n$]{0,40}\$(GP|GN|GL|BD|GB|GA|GI|GQ)(RMC|GGA),/.test(head);

const dm = (v, hemi) => {
  if (!v) return NaN;
  const x = +v, deg = Math.floor(x / 100);
  const d = deg + (x - deg * 100) / 60;
  return hemi === 'S' || hemi === 'W' ? -d : d;
};
const checksumOk = s => {
  const star = s.lastIndexOf('*');
  if (star < 0) return true;
  let x = 0;
  for (let i = 1; i < star; i++) x ^= s.charCodeAt(i);
  return x === parseInt(s.slice(star + 1, star + 3), 16);
};
const hms = s => +s.slice(0, 2) * 3600 + +s.slice(2, 4) * 60 + +s.slice(4);

export const parseNmea = async (file, pts, onBytes) => {
  let count = 0, day = NaN, lastRmc = NaN;
  await eachLine(file, onBytes, line => {
    const at = line.indexOf('$');
    if (at < 0) return;
    const s = line.slice(at).trim();
    const type = s.slice(3, 6);
    if ((type !== 'RMC' && type !== 'GGA') || !checksumOk(s)) return;
    const f = s.split('*')[0].split(',');
    if (type === 'RMC') {
      if (f[2] !== 'A' || !/^\d{6}$/.test(f[9] ?? '')) return;
      const dd = f[9];
      day = Date.UTC(2000 + +dd.slice(4, 6), +dd.slice(2, 4) - 1, +dd.slice(0, 2)) / 1000;
      const lat = dm(f[3], f[4]), lon = dm(f[5], f[6]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      const t = day + hms(f[1]);
      lastRmc = t;
      pts.push(lat, lon, t, f[7] ? +f[7] * 0.514444 : NaN, NaN, NaN, 0);
      count++;
    } else {
      // 只有 GGA 的文件才用 GGA 的位置（有 RMC 时 GGA 与之重复）
      if (Number.isFinite(lastRmc) || !+f[6]) return;
      const lat = dm(f[2], f[3]), lon = dm(f[4], f[5]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      pts.push(lat, lon, Number.isFinite(day) ? day + hms(f[1]) : NaN, NaN, f[9] ? +f[9] : NaN, NaN, 0);
      count++;
    }
  });
  return { format: 'nmea', points: count };
};

// ---------- IGC ----------
export const looksIgc = head => /^A\w{3}/.test(head) && /(^|\n)H[FOP]DTE/.test(head);

export const parseIgc = async (file, pts, onBytes) => {
  let count = 0, day = NaN, last = -1;
  await eachLine(file, onBytes, l => {
    const d = /^H[FOP]DTE(?:DATE:)?(\d{2})(\d{2})(\d{2})/.exec(l);
    if (d) { day = Date.UTC((/^[89]/.test(d[3]) ? 1900 : 2000) + +d[3], +d[2] - 1, +d[1]) / 1000; return; }
    const m = /^B(\d{6})(\d{2})(\d{5})([NS])(\d{3})(\d{5})([EW])([AV])(\d{5}|-\d{4})(\d{5}|-\d{4})/.exec(l);
    if (!m) return;
    const sec = hms(m[1]);
    if (sec < last - 3600) day += 86400; // 过了午夜（与 igc-parser 一致：比上一点早一小时以上才算）
    last = sec;
    let lat = +m[2] + +m[3] / 60000, lon = +m[5] + +m[6] / 60000;
    if (m[4] === 'S') lat = -lat;
    if (m[7] === 'W') lon = -lon;
    const gnss = +m[10], baro = +m[9];
    pts.push(lat, lon, Number.isFinite(day) ? day + sec : NaN, NaN, gnss || baro || NaN, NaN, 0);
    count++;
  });
  return { format: 'igc', points: count };
};

// ---------- OwnTracks .rec ----------
// 新版用 Tab 分隔，旧版（2023 年前后）用空格对齐
export const looksOwnTracksRec = head => /^\d{4}-\d\d-\d\dT[\d:.]+Z?[\t ]+\S*[\t ]+\{/.test(head);

export const parseOwnTracksRec = async (file, pts, onBytes) => {
  let count = 0;
  await eachLine(file, onBytes, l => {
    const i = l.indexOf('{');
    if (i < 0) return;
    let o;
    try {
      o = JSON.parse(l.slice(i));
    } catch {
      return;
    }
    if (pushOwnTracks(pts, o)) count++;
  });
  if (!count) throw fail('no-points');
  return { format: 'owntracks', points: count };
};

export const pushOwnTracks = (pts, o) => {
  if (o?._type !== 'location' || !Number.isFinite(+o.lat) || !Number.isFinite(+o.lon)) return false;
  pts.push(+o.lat, +o.lon, Number.isFinite(+o.tst) ? +o.tst : NaN, o.vel != null ? +o.vel / 3.6 : NaN,
    o.alt != null ? +o.alt : NaN, o.acc != null ? +o.acc : NaN, 0);
  return true;
};
