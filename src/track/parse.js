// 轨迹文件解析：GPX、CSV → 轨迹点。分块流式读取，几百 MB 的文件也不会一次读进内存。
// 只认数据，不做任何判断（城市、等级在 analyze.js），出错时抛出带 code 的错误，由界面翻译成提示文字。

import { gcjToWgs } from './geo.js';

// ---------- 轨迹点缓冲 ----------
// 经纬度、时间用 Float64，速度、海拔、精度用 Float32；缺的值为 NaN。
// naive：时间没写时区（如「2024-05-01 08:00:00」），先按 UTC 存，分析时再按用户选的时区换算
// fixed：坐标系已确定、已换成 WGS-84（知道来源是火星坐标的文件在解析时就换好了），分析时不再按用户选的坐标系换算
export class Points {
  constructor(cap = 1 << 16) {
    this.n = 0;
    this.alloc(cap);
  }
  alloc(cap) {
    const old = this.n ? this : null;
    this.cap = cap;
    for (const [k, T] of [['lat', Float64Array], ['lon', Float64Array], ['t', Float64Array], ['spd', Float32Array], ['alt', Float32Array], ['acc', Float32Array], ['naive', Uint8Array], ['fixed', Uint8Array]]) {
      const a = new T(cap);
      if (old) a.set(old[k].subarray(0, this.n));
      this[k] = a;
    }
  }
  push(lat, lon, t = NaN, spd = NaN, alt = NaN, acc = NaN, naive = 0, fixed = 0) {
    if (this.n === this.cap) this.alloc(this.cap * 2);
    const i = this.n++;
    this.lat[i] = lat; this.lon[i] = lon; this.t[i] = t;
    this.spd[i] = spd; this.alt[i] = alt; this.acc[i] = acc; this.naive[i] = naive; this.fixed[i] = fixed;
  }
}

export class ParseError extends Error {
  constructor(code, detail = '') {
    super(code);
    this.code = code;
    this.detail = detail;
  }
}

// ---------- 时间 ----------
// 返回 [秒, 是否没写时区]；认 ISO 8601（含 Z 或 ±hh:mm）、「2024/5/1 8:00」、「20240501080000」、Unix 秒 / 毫秒 / 微秒 / 纳秒，
// 其余交给 Date.parse（「Wed, 01 May 2024 08:00:00 GMT」等）；认不出为 [NaN, 0]
const DATE_RE = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[T\s]+(\d{1,2})[:时](\d{1,2})(?:[:分](\d{1,2})(?:[.,](\d+))?秒?)?)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?$/i;
export const parseTime = raw => {
  if (raw == null) return [NaN, 0];
  let s = String(raw).trim();
  if (!s) return [NaN, 0];
  // 12 小时制：「2025-12-24T下午4:00:01Z」（一生足迹在中文 12 小时制手机上导出的 GPX）、「2024-05-01 8:00:00 PM」。
  // 一生足迹的这种写法按 UTC（与 MemoLanes 的处理一致）
  const ampm = /(上午|下午|凌晨|中午|晚上|\b[AaPp]\.?[Mm]\.?(?=\s|$|Z))/.exec(s);
  if (ampm) {
    const pm = /下午|中午|晚上|^[Pp]/.test(ampm[1]);
    const chinese = /[上下午凌晨中晚]/.test(ampm[1]);
    s = (s.slice(0, ampm.index) + s.slice(ampm.index + ampm[1].length)).replace(/\s+(?=Z?$)/, '').replace(/T\s+/, 'T').replace(/(\d)\s{2,}/, '$1 ');
    s = s.replace(/([T\s])(\d{1,2})(?=:)/, (_, sep, h) => sep + String((+h % 12) + (pm ? 12 : 0)).padStart(2, '0'));
    if (chinese && !/(Z|[+-]\d{2}:?\d{2})$/.test(s)) s += 'Z';
  }
  if (/^(19|20)\d{12}$/.test(s)) { // 紧凑写法 YYYYMMDDHHmmss（没有时区）
    const t = Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14)) / 1000;
    return +s.slice(4, 6) >= 1 && +s.slice(4, 6) <= 12 ? [t, 1] : [NaN, 0];
  }
  if (/^\d+(\.\d+)?$/.test(s)) {
    const v = +s;
    if (v > 1e17 && v < 1e20) return [v / 1e9, 0];  // 纳秒
    if (v > 1e14 && v < 1e17) return [v / 1e6, 0];  // 微秒
    if (v > 1e11 && v < 1e14) return [v / 1000, 0]; // 毫秒
    if (v > 1e8 && v < 1e11) return [v, 0];          // 秒
    return [NaN, 0];
  }
  const m = DATE_RE.exec(s);
  if (!m) {
    if (!/[a-z]/i.test(s)) return [NaN, 0];
    // 带英文月份、星期的写法：写了时区按时区，没写时先按 UTC 解析，标为没写时区
    const zoned = /(\bZ\b|GMT|UTC|[+-]\d{2}:?\d{2}\s*$)/i.test(s);
    const v = Date.parse(zoned ? s : `${s} UTC`);
    return Number.isFinite(v) ? [v / 1000, zoned ? 0 : 1] : [NaN, 0];
  }
  const [, y, mo, d, h = 0, mi = 0, sec = 0, frac = '', tz] = m;
  let t = Date.UTC(+y, +mo - 1, +d, +h, +mi, +sec) / 1000 + (frac ? +`0.${frac}` : 0);
  if (Number.isNaN(t)) return [NaN, 0];
  if (!tz) return [t, 1];
  if (/^[+-]/.test(tz)) {
    const sign = tz[0] === '-' ? -1 : 1;
    const hh = +tz.slice(1, 3), mm = +tz.slice(-2);
    t -= sign * (hh * 3600 + mm * 60);
  }
  return [t, 0];
};

// ---------- 文件读取：按块解码成文字 ----------
const CHUNK = 4 << 20;

// 编码：有 BOM 的按 BOM（UTF-16 等）；合法 UTF-8 按 UTF-8；否则在 GB18030（中文 App、Excel 常见）与 Shift_JIS（日文）之间，
// 选解出来表头关键字更多的那个，一样多时按 GB18030
const KEYWORDS = /纬度|经度|时间|速度|海拔|坐标|緯度|経度|日時|時刻|標高/g;
const sniffEncoding = bytes => {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  const body = bytes.subarray(0, Math.max(0, bytes.length - 4));
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(body);
    return 'utf-8';
  } catch { /* 往下试 */ }
  const score = enc => {
    try {
      return (new TextDecoder(enc, { fatal: true }).decode(body).match(KEYWORDS) ?? []).length;
    } catch {
      return -1;
    }
  };
  return score('shift_jis') > score('gb18030') ? 'shift_jis' : 'gb18030';
};

export async function* textChunks(file, onBytes) {
  const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  const decoder = new TextDecoder(sniffEncoding(head));
  for (let pos = 0; pos < file.size; pos += CHUNK) {
    const end = Math.min(file.size, pos + CHUNK);
    yield decoder.decode(new Uint8Array(await file.slice(pos, end).arrayBuffer()), { stream: end < file.size });
    onBytes?.(end);
  }
}

export const sniffText = async file => {
  const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  return new TextDecoder(sniffEncoding(head)).decode(head);
};

// ---------- GPX ----------
// 不用 XML 解析器（大文件太慢、太占内存）：按标签逐个找 <trkpt>、<rtept>、<wpt>
const PT_RE = /<(trkpt|rtept|wpt)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1\s*>)/g;
const attr = (s, name) => {
  const m = new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`).exec(s);
  return m ? +m[1] : NaN;
};
const tag = (s, re) => {
  const m = s && re.exec(s);
  return m ? m[1].trim() : null;
};
const TIME_TAG = /<(?:\w+:)?time>([^<]+)</;
const ELE_TAG = /<(?:\w+:)?ele>([^<]+)</;
const SPEED_TAG = /<(?:\w+:)?speed>([^<]+)</;
const ACC_TAG = /<(?:\w+:)?(?:accuracy|hacc|horizontal_?accuracy)>([^<]+)</i;

export const parseGpx = async (file, pts, onBytes) => {
  let buf = '', count = 0;
  for await (const text of textChunks(file, onBytes)) {
    buf += text;
    PT_RE.lastIndex = 0;
    let m, end = 0;
    while ((m = PT_RE.exec(buf))) {
      end = PT_RE.lastIndex;
      const lat = attr(m[2], 'lat'), lon = attr(m[2], 'lon');
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const [t, naive] = parseTime(tag(m[3], TIME_TAG));
      const ele = tag(m[3], ELE_TAG), spd = tag(m[3], SPEED_TAG), acc = tag(m[3], ACC_TAG);
      pts.push(lat, lon, t, spd == null ? NaN : +spd, ele == null ? NaN : +ele, acc == null ? NaN : +acc, naive);
      count++;
    }
    // 留下最后一个还没读完的点，下一块接上
    const open = Math.max(buf.lastIndexOf('<trkpt', buf.length), buf.lastIndexOf('<rtept'), buf.lastIndexOf('<wpt'));
    buf = open >= end ? buf.slice(open) : buf.slice(-16);
  }
  return { format: 'gpx', points: count };
};

// ---------- CSV ----------
// 表头：去掉空格、符号、大小写后按同义词匹配（中英文都认）；没有表头时按数值范围猜列
const norm = s => s.toLowerCase().replace(/[\s_\-().[\]（）【】"'`/\\:：]/g, '');
// 同义词覆盖：常见英文写法、中文、日文，OwnTracks（tst、vel）、Garmin（enhanced_speed）等 App 的列名
const FIELDS = {
  lat: ['latitude', 'lat', 'wgslat', 'wgs84lat', 'gpslat', 'gpslatitude', 'positionlat', 'latdeg', 'latdegree', 'startlat', 'locationlat', 'coordlat', 'pointlat', 'geolat', '纬度', '緯度', 'y坐标'],
  lon: ['longitude', 'lon', 'lng', 'long', 'wgslon', 'wgslng', 'wgs84lon', 'wgs84lng', 'gpslon', 'gpslng', 'gpslongitude', 'positionlong', 'positionlon', 'londeg', 'lngdeg', 'longdeg', 'startlon', 'locationlon', 'coordlon', 'pointlon', 'geolon', 'geolng', '经度', '経度', 'x坐标'],
  coord: ['coordinates', 'coordinate', 'coords', 'coord', 'location', 'position', 'latlng', 'latlon', 'lnglat', 'lonlat', 'point', 'geometry', 'wkt', 'geom', '坐标', '经纬度', '緯度経度', '位置'],
  time: ['time', 'timestamp', 'datetime', 'datatime', 'date', 'gpstime', 'recordtime', 'createtime', 'createdat', 'recordedat', 'locationtime', 'loctime', 'locatetime', 'pointtime', 'tracktime', 'fixtime', 'geotime', 'devicetime', 'servertime', 'updatetime', 'collecttime', 'ctime',
    'utctime', 'utc', 'localtime', 'localtimestamp', 'isotime', 'isotst', 'tst', 'ts', 'epoch', 'unixtime', 'timems', 'timesec', 'starttime', 'dateandtime', 'when',
    '时间', '日期', '时间戳', '定位时间', '记录时间', '日期时间', '采集时间', '日時', '時刻', '記録日時'],
  clock: ['time', 'clock', '时刻', '时间', '時刻'],
  speed: ['speed', 'velocity', 'vel', 'spd', 'gpsspeed', 'enhancedspeed', 'speedms', 'speedmps', 'speedkmh', 'speedkph', 'kmh', 'kph', 'speedmph', 'speedknots', '速度', '速率'],
  alt: ['altitude', 'alt', 'elevation', 'ele', 'height', 'gpsaltitude', 'enhancedaltitude', 'altitudem', 'elevationm', 'altm', 'elem', '海拔', '高度', '高程', '標高'],
  acc: ['accuracy', 'horizontalaccuracy', 'hacc', 'haccuracy', 'gpsaccuracy', 'accuracym', 'acc', 'precision', 'radius', 'err', 'error', '精度', '误差', '定位精度', '水平精度'],
};
// 看着像、其实不是的列：时区、时长不是时间，belong 不是经度，垂直精度不是水平精度
const NOT = {
  time: /zone|offset|duration|elapsed|spent|stay|daytime|grouptime|时区|时长|耗时/,
  lon: /along|belong|prolong|oblong/,
  acc: /vertical|vacc|altitude|垂直/,
};
const matchField = (h, field) => {
  if (NOT[field]?.test(h)) return 0;
  const list = FIELDS[field];
  let s = 0;
  if (list.includes(h)) s = 4;
  // latitudewgs84、speedkmh、速度kmh……：英文键太短时（lat、ele）不按前缀匹配，免得误认
  else if (list.some(k => (k.length > 2 || /[^\x00-\x7f]/.test(k)) && h.startsWith(k))) s = 3;
  else if (list.some(k => k.length > 3 && h.includes(k))) s = 2;
  // 同时有 GPS 坐标列和高德 / 百度坐标列时，优先 GPS 列
  if (s && (field === 'lat' || field === 'lon') && /gcj|bd09|baidu|mars|amap|高德|百度|火星/.test(h)) s -= 1.5;
  return s;
};

const splitLine = (line, delim) => {
  if (!line.includes('"')) return line.split(delim);
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
};

const detectDelim = lines => {
  let best = ',', score = -1;
  for (const d of [',', '\t', ';', '|']) {
    const counts = lines.map(l => splitLine(l, d).length);
    const min = Math.min(...counts);
    // 每行列数一致、且不止一列的分隔符
    const s = min > 1 ? min * 10 - (Math.max(...counts) - min) : -1;
    if (s > score) { score = s; best = d; }
  }
  return best;
};

const num = s => {
  if (s == null) return NaN;
  const t = String(s).trim();
  return t && /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t) ? +t : NaN;
};
// 坐标格：「39.9」「39.9N」「N39.9」「39°54'26.4"N」「39°54.44'」；分号、Tab 分隔的文件里允许逗号作小数点（「39,9」）
const DMS_RE = /^([NSEW])?\s*(-?\d+(?:\.\d+)?)\s*(?:[°度]\s*(?:(\d+(?:\.\d+)?)\s*['′分]\s*(?:(\d+(?:\.\d+)?)\s*(?:"|″|''|秒)\s*)?)?)?([NSEW])?$/i;
const coordNum = (s, comma) => {
  if (s == null) return NaN;
  let t = String(s).trim();
  if (comma) t = t.replace(/^(-?\d+),(\d+)$/, '$1.$2');
  const v = num(t);
  if (Number.isFinite(v)) return v;
  const m = DMS_RE.exec(t);
  if (!m || (m[1] && m[5])) return NaN;
  let d = Math.abs(+m[2]) + (m[3] ? +m[3] / 60 : 0) + (m[4] ? +m[4] / 3600 : 0);
  if (+m[2] < 0 || /[SW]/i.test(m[1] ?? m[5] ?? '')) d = -d;
  return d;
};
const decNum = (s, comma) => (comma && s != null ? num(String(s).trim().replace(/^(-?\d+),(\d+)$/, '$1.$2')) : num(s));

const isLat = v => v >= 3 && v <= 54;
const isLon = v => v >= 73 && v <= 136;

// 一个格子里同时写了经纬度：「39.9,116.4」「116.4 39.9」「POINT(116.4 39.9)」；按数值范围判断哪个是经度
const COORD_RE = /[-+]?\d+\.\d+[\s,;/]+[-+]?\d+\.\d+/;
const parseCoordCell = s => {
  if (!COORD_RE.test(s)) return null; // 必须是两个带小数的数，日期「2024-05-01」不算
  const nums = String(s).match(/[-+]?\d+(?:\.\d+)?/g);
  if (!nums || nums.length < 2) return null;
  const a = +nums[0], b = +nums[1];
  if (isLon(a) && isLat(b) && !(isLat(a) && isLon(b))) return [b, a];
  if (isLat(a) && isLon(b)) return [a, b];
  return /point|wkt/i.test(s) ? [b, a] : [a, b]; // WKT 是「经度 纬度」
};

const schemaFromHeader = cells => {
  const hs = cells.map(norm);
  const pick = (field, exclude = []) => {
    let best = -1, score = 0;
    hs.forEach((h, i) => {
      const s = exclude.includes(i) ? 0 : matchField(h, field);
      if (s > score) { score = s; best = i; }
    });
    return best;
  };
  const lat = pick('lat'), lon = pick('lon', [lat]);
  const coord = lat < 0 || lon < 0 ? pick('coord') : -1;
  if ((lat < 0 || lon < 0) && coord < 0) return null;
  const time = pick('time', [lat, lon, coord]);
  // 日期与时刻分成两列（「日期」「时间」）
  const dateCol = hs.findIndex((h, i) => i !== time && /^(date|日期)$/.test(h));
  const clock = dateCol >= 0 && /^(time|时间|时刻)$/.test(hs[time]) ? time : -1;
  const speed = pick('speed', [lat, lon, coord, time]);
  return {
    lat, lon, coord,
    time: clock >= 0 ? dateCol : time,
    clock,
    speed,
    // 速度单位：默认米 / 秒；表头写了 km/h、mph、节时换算。OwnTracks 的 vel 是 km/h
    speedScale: speed < 0 ? 1
      : /km|kph|公里|千米/.test(cells[speed].toLowerCase()) || (hs[speed] === 'vel' && hs.some(h => h === 'tst' || h === 'isotst')) ? 1 / 3.6
      : /mph/.test(cells[speed].toLowerCase()) ? 0.44704
      : /knot|kts?\b|节/.test(cells[speed].toLowerCase()) ? 0.514444 : 1,
    alt: pick('alt', [lat, lon, coord, time, speed]),
    acc: pick('acc', [lat, lon, coord, time, speed]),
    e7: lat >= 0 && /e7/.test(hs[lat]),
    // 灵敢足迹的导出是火星坐标（GCJ-02）：表头 geoTime,latitude,longitude,altitude,course,horizontalAccuracy,verticalAccuracy,speed,dayTime,groupTime,isSplit,isMerge,isAdd
    gcj: ['geotime', 'grouptime', 'issplit', 'ismerge', 'isadd'].every(k => hs.includes(k)),
    header: true,
  };
};

// 没有表头：取前几十行，经纬度列按数值范围找，时间列找能解析成时间的。八成的行对得上就算（容许少数空行、脏数据）
const schemaFromData = rows => {
  const cols = Math.max(...rows.map(r => r.length));
  const all = (i, fn) => rows.filter(r => fn(r[i])).length >= rows.length * 0.8;
  let lat = -1, lon = -1, coord = -1, time = -1;
  for (let i = 0; i < cols; i++) {
    if (lon < 0 && all(i, v => isLon(num(v))) && !all(i, v => isLat(num(v)))) lon = i;
  }
  for (let i = 0; i < cols; i++) {
    if (i !== lon && lat < 0 && all(i, v => isLat(num(v)))) lat = i;
  }
  if (lat < 0 || lon < 0) {
    for (let i = 0; i < cols; i++) if (all(i, v => parseCoordCell(v ?? '') !== null && !Number.isFinite(num(v)))) { coord = i; break; }
    if (coord < 0) return null;
  }
  for (let i = 0; i < cols; i++) {
    if (i !== lat && i !== lon && i !== coord && all(i, v => Number.isFinite(parseTime(v)[0]))) { time = i; break; }
  }
  return { lat, lon, coord, time, clock: -1, speed: -1, speedScale: 1, alt: -1, acc: -1, header: false };
};

export const parseCsv = async (file, pts, onBytes) => {
  let carry = '', schema = null, delim = ',', comma = false, count = 0, bad = 0;
  const sample = [];
  const handle = cells => {
    let lat, lon;
    if (schema.coord >= 0) {
      const c = parseCoordCell(cells[schema.coord] ?? '');
      if (!c) { bad++; return; }
      [lat, lon] = c;
    } else {
      lat = coordNum(cells[schema.lat], comma);
      lon = coordNum(cells[schema.lon], comma);
      // E7 整数（Google 位置记录转成的表格：latitudeE7 = 纬度 × 10⁷）
      if (schema.e7 || (Math.abs(lat) > 1e6 && Math.abs(lon) > 1e6 && Number.isInteger(lat))) { lat /= 1e7; lon /= 1e7; }
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) { bad++; return; }
    let t = NaN, naive = 0;
    if (schema.time >= 0) {
      const raw = schema.clock >= 0 ? `${cells[schema.time]} ${cells[schema.clock]}` : cells[schema.time];
      [t, naive] = parseTime(raw);
    }
    let spd = schema.speed >= 0 ? decNum(cells[schema.speed], comma) : NaN;
    spd *= schema.speedScale;
    if (spd < 0) spd = NaN; // 部分 App 用 -1 表示没有速度
    const acc = schema.acc >= 0 ? decNum(cells[schema.acc], comma) : NaN;
    if (schema.gcj) [lon, lat] = gcjToWgs(lon, lat);
    pts.push(lat, lon, t, spd, schema.alt >= 0 ? decNum(cells[schema.alt], comma) : NaN, acc < 0 ? NaN : acc, naive, schema.gcj ? 1 : 0);
    count++;
  };
  const decide = () => {
    const lines = sample.filter(l => l.trim());
    if (!lines.length) return;
    delim = detectDelim(lines.slice(0, 20));
    comma = delim !== ',';
    const rows = lines.map(l => splitLine(l, delim));
    // 第一行里有数字、坐标或时间，说明没有表头
    const isData = rows[0].some(c => Number.isFinite(num(c)) || parseCoordCell(c) || Number.isFinite(parseTime(c)[0]));
    schema = isData ? null : schemaFromHeader(rows[0]);
    let start = 1;
    // 表头认不出（列名是「pos」「值1」之类）：跳过表头，按数据猜列；没有表头时从第一行猜
    if (!schema) {
      start = isData ? 0 : 1;
      schema = schemaFromData(rows.slice(start, start + 50));
    }
    if (!schema) throw new ParseError('csv-columns', rows[0].join(delim).slice(0, 80));
    for (const r of rows.slice(start)) handle(r);
  };
  for await (const text of textChunks(file, onBytes)) {
    const lines = (carry + text).split(/\r?\n/);
    carry = lines.pop();
    if (!schema) {
      for (const l of lines) sample.push(l); // 一块有十几万行：不能用 push(...lines)，参数太多会栈溢出
      if (sample.length >= 60) decide();
      continue;
    }
    for (const l of lines) if (l.trim()) handle(splitLine(l, delim));
  }
  if (carry.trim()) (schema ? handle(splitLine(carry, delim)) : sample.push(carry));
  if (!schema) decide();
  if (!schema) throw new ParseError('empty');
  return { format: 'csv', points: count, bad, hasTime: schema.time >= 0 };
};
