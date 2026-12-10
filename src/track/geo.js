// 足迹导入的地理部分：经纬度 → 地图坐标 → 城市代码。纯函数，不碰 DOM，在 Web Worker 里运行。
//
// 城市边界直接用地图本身的精细轮廓（map-fine.json，省视图用的那份）：按轨迹点判出的城市与用户在地图上看到的边界一致。
// 轮廓是简化过的（1 个地图单位约 5 km，误差约 1 km），边界附近的点可能判到隔壁城市，预览时可以手动改。

const RAD = Math.PI / 180;

// ---------- 投影：与 scripts/build-map.mjs 相同 ----------
// d3.geoConicEqualArea().parallels([25, 47]).rotate([-105, 0])，再按 map-fine.json 的 proj 缩放平移到主图坐标
const SY0 = Math.sin(25 * RAD);
const N = (SY0 + Math.sin(47 * RAD)) / 2;
const C = 1 + SY0 * (2 * N - SY0);
const R0 = Math.sqrt(C) / N;
// d3.geoConicEqualArea 默认的中心 [0, 33.6442]：投影结果整体减去中心点的投影
const YC = R0 - Math.sqrt(C - 2 * N * Math.sin(33.6442 * RAD)) / N;

export const projector = ([k, dx, dy]) => (lon, lat) => {
  let lambda = (lon - 105) * RAD;
  if (lambda > Math.PI) lambda -= 2 * Math.PI;
  else if (lambda < -Math.PI) lambda += 2 * Math.PI;
  const r = Math.sqrt(C - 2 * N * Math.sin(lat * RAD)) / N;
  return [r * Math.sin(lambda * N) * k + dx, (YC - R0 + r * Math.cos(lambda * N)) * k + dy];
};

// ---------- 坐标系：国内地图 App 常用的火星坐标（GCJ-02）、百度坐标（BD-09）换回 GPS 坐标（WGS-84） ----------
// 公开的近似公式，误差 1～2 米，对判断城市足够
const A = 6378245, EE = 0.00669342162296594323;
const tLat = (x, y) => -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x))
  + (20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2 / 3
  + (20 * Math.sin(y * Math.PI) + 40 * Math.sin(y / 3 * Math.PI)) * 2 / 3
  + (160 * Math.sin(y / 12 * Math.PI) + 320 * Math.sin(y * Math.PI / 30)) * 2 / 3;
const tLon = (x, y) => 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x))
  + (20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2 / 3
  + (20 * Math.sin(x * Math.PI) + 40 * Math.sin(x / 3 * Math.PI)) * 2 / 3
  + (150 * Math.sin(x / 12 * Math.PI) + 300 * Math.sin(x / 30 * Math.PI)) * 2 / 3;
// 港澳台不加偏移（与各地图 App 一致的简化判断：只按大陆的大致范围）
const outOfMainland = (lon, lat) => lon < 72.004 || lon > 137.8347 || lat < 0.8293 || lat > 55.8271;
const gcjOffset = (lon, lat) => {
  let dLat = tLat(lon - 105, lat - 35), dLon = tLon(lon - 105, lat - 35);
  const radLat = lat * RAD;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sq = Math.sqrt(magic);
  dLat = (dLat * 180) / ((A * (1 - EE)) / (magic * sq) * Math.PI);
  dLon = (dLon * 180) / (A / sq * Math.cos(radLat) * Math.PI);
  return [dLon, dLat];
};
export const gcjToWgs = (lon, lat) => {
  if (outOfMainland(lon, lat)) return [lon, lat];
  const [dLon, dLat] = gcjOffset(lon, lat);
  return [lon - dLon, lat - dLat];
};
export const bdToWgs = (lon, lat) => {
  const x = lon - 0.0065, y = lat - 0.006;
  const z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * Math.PI * 3000 / 180);
  const th = Math.atan2(y, x) - 0.000003 * Math.cos(x * Math.PI * 3000 / 180);
  return gcjToWgs(z * Math.cos(th), z * Math.sin(th));
};

// ---------- 距离 ----------
export const distance = (lat1, lon1, lat2, lon2) => {
  const dy = (lat2 - lat1) * 111320;
  const dx = (lon2 - lon1) * 111320 * Math.cos((lat1 + lat2) / 2 * RAD);
  return Math.sqrt(dx * dx + dy * dy);
};

// ---------- 三沙：主图里没有轮廓（只在南海插图里），按海域范围判断 ----------
// 海南岛最南端约北纬 18.1°；东经 109.6° 以西是越南沿岸，北纬 12° 以南、东经 117° 以东是巴拉望岛
const SANSHA = '460300';
const inSansha = (lon, lat) => lat > 3.3 && lat < 17.4 && lon > 109.6 && lon < 118.2 && !(lat < 12 && lon > 117);

// 粗略的中国范围（含南海），范围外的点直接跳过
export const inChinaBox = (lon, lat) => lon > 73 && lon < 135.5 && lat > 3.3 && lat < 54;

// ---------- 城市索引 ----------
// SVG 路径（只有 M、l、z）→ 多个环；每个城市记下外接框，再按网格建索引，点只和所在格子里的城市比
const parseRings = d => {
  const rings = [];
  const re = /([Mlz])([^Mlz]*)/g;
  let m, ring = null, x = 0, y = 0;
  while ((m = re.exec(d))) {
    const nums = m[2].trim() ? m[2].trim().split(/[\s,]+/).map(Number) : [];
    if (m[1] === 'M') {
      [x, y] = nums;
      ring = [x, y];
      rings.push(ring);
      for (let i = 2; i < nums.length; i += 2) ring.push(x = nums[i], y = nums[i + 1]); // M 后的隐式 L
    } else if (m[1] === 'l') {
      for (let i = 0; i < nums.length; i += 2) ring.push(x += nums[i], y += nums[i + 1]);
    }
  }
  return rings.map(r => Float64Array.from(r));
};

// 奇偶规则：所有环一起算，岛屿与飞地（洞）都能正确处理
const inside = (x, y, rings) => {
  let hit = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const yi = r[i + 1], yj = r[j + 1];
      if ((yi > y) !== (yj > y) && x < (r[j] - r[i]) * (y - yi) / (yj - yi) + r[i]) hit = !hit;
    }
  }
  return hit;
};

const distSqToRings = (x, y, rings) => {
  let best = Infinity;
  for (const r of rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const x1 = r[j], y1 = r[j + 1], ex = r[i] - x1, ey = r[i + 1] - y1;
      const len = ex * ex + ey * ey;
      let t = len ? ((x - x1) * ex + (y - y1) * ey) / len : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = x - x1 - t * ex, dy = y - y1 - t * ey, d = dx * dx + dy * dy;
      if (d < best) best = d;
    }
  }
  return best;
};

const CELL = 8; // 网格大小（地图单位，约 40 km）
const KM_PER_UNIT = 5.2; // 1 个地图单位约 5.2 km（全国宽约 5200 km，地图宽 1000）

export class CityIndex {
  /** @param fine map-fine.json：{ proj, units: { 代码: 路径 } } */
  constructor(fine) {
    this.project = projector(fine.proj);
    this.cities = [];
    this.grid = new Map();
    for (const [code, d] of Object.entries(fine.units)) {
      const rings = parseRings(d);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const r of rings) {
        for (let i = 0; i < r.length; i += 2) {
          if (r[i] < x0) x0 = r[i];
          if (r[i] > x1) x1 = r[i];
          if (r[i + 1] < y0) y0 = r[i + 1];
          if (r[i + 1] > y1) y1 = r[i + 1];
        }
      }
      const idx = this.cities.push({ code, rings, x0, y0, x1, y1 }) - 1;
      for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) {
        for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++) {
          const key = gx * 1024 + gy;
          if (!this.grid.has(key)) this.grid.set(key, []);
          this.grid.get(key).push(idx);
        }
      }
    }
    this.last = null; // 上一个命中的城市：相邻的轨迹点大多在同一个城市，先试它
  }

  /**
   * 经纬度（WGS-84）所在城市的代码，不在任何城市里时返回 null。
   * snapKm：不在任何城市里、但离某个城市的边界不到这么远时归到那个城市（海边的机场、码头、跨海大桥，以及简化轮廓的误差）
   */
  lookup(lon, lat, snapKm = 0) {
    if (!inChinaBox(lon, lat)) return null;
    if (lat < 17.4 && inSansha(lon, lat)) return SANSHA;
    const [x, y] = this.project(lon, lat);
    const c = this.last;
    if (c && x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1 && inside(x, y, c.rings)) return c.code;
    for (const i of this.grid.get(Math.floor(x / CELL) * 1024 + Math.floor(y / CELL)) ?? []) {
      const u = this.cities[i];
      if (u !== c && x >= u.x0 && x <= u.x1 && y >= u.y0 && y <= u.y1 && inside(x, y, u.rings)) {
        this.last = u;
        return u.code;
      }
    }
    if (!snapKm) return null;
    const r = snapKm / KM_PER_UNIT;
    let best = r * r, hit = null;
    const seen = new Set();
    for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++) {
      for (let gy = Math.floor((y - r) / CELL); gy <= Math.floor((y + r) / CELL); gy++) {
        for (const i of this.grid.get(gx * 1024 + gy) ?? []) {
          const u = this.cities[i];
          if (seen.has(i) || x < u.x0 - r || x > u.x1 + r || y < u.y0 - r || y > u.y1 + r) continue;
          seen.add(i);
          const d = distSqToRings(x, y, u.rings);
          if (d < best) { best = d; hit = u; }
        }
      }
    }
    return hit?.code ?? null;
  }
}
