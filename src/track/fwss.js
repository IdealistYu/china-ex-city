// 世界迷雾（Fog of World）的数据：同步文件夹（Sync）里的瓦片文件，或把它打包成的 ZIP。
// 格式参照开源项目 fog-machine（github.com/CaviarChen/fog-machine）的说明：
// - 全球按 Web 墨卡托分成 512 × 512 个瓦片，每个瓦片一个文件，文件名编码了瓦片号 id = y × 512 + x；
// - 文件内容是 zlib 压缩的：前 32768 字节是 128 × 128 个 uint16（小端）块号（0 表示没有），
//   之后每块 515 字节：64 × 64 的位图（每行 8 字节，高位在前）+ 3 字节附加数据；
// - 位图里的 1 表示「去过」：只有地理范围，没有时间，所以只能判断「到过哪些城市」。

import { inflate } from './zip.js';

const TILE_W = 128, BLOCK_W = 64, HEADER = TILE_W * TILE_W * 2, BLOCK = 515;
const WORLD = 512 * TILE_W * BLOCK_W; // 全球像素宽（约 9.5 米一个像素）

// ---------- 文件名 → 瓦片号 ----------
const MASK1 = 'olhwjsktri', MASK2 = 'eizxdwknmo';
export const tileIdOf = name => {
  if (name.length < 7) return null;
  const mid = name.slice(4, -2), tail = name.slice(-2);
  let id = '';
  for (const c of mid) {
    const d = MASK1.indexOf(c);
    if (d < 0) return null;
    id += d;
  }
  // 末两位是瓦片号最后两位数字的另一种编码，用来校验
  const last2 = id.slice(-2);
  if (id.length < 2 || [...last2].map(d => MASK2[d]).join('') !== tail) return null;
  return +id;
};
export const tileNameOf = (id, prefix = '0000') =>
  prefix + [...String(id)].map(d => MASK1[d]).join('') + [...String(id).slice(-2)].map(d => MASK2[d]).join('');

const POP = new Uint8Array(256).map((_, i) => { let c = 0; for (let x = i; x; x >>= 1) c += x & 1; return c; });

// 瓦片范围：只解压与中国范围相交的瓦片
const tileX = lon => Math.floor((lon + 180) / 360 * 512);
const tileY = lat => Math.floor((Math.PI - Math.asinh(Math.tan(lat * Math.PI / 180))) * 512 / (2 * Math.PI));
const X0 = tileX(73), X1 = tileX(135.5), Y0 = tileY(54), Y1 = tileY(3.3);

const pxLon = gx => gx / WORLD * 360 - 180;
const pxLat = gy => Math.atan(Math.sinh(Math.PI - 2 * Math.PI * gy / WORLD)) * 180 / Math.PI;

/**
 * 解析世界迷雾数据，统计每个城市点亮的像素数。
 * @returns { tiles: 中国范围内的瓦片数, cities: Map<代码, 像素数> }
 */
export const isTileName = path => {
  const base = path.slice(path.lastIndexOf('/') + 1);
  return !!base && !base.startsWith('.') && !/__macosx/i.test(path) && tileIdOf(base) != null;
};

// entries：[{ name, size, open(): Promise<Blob> }]，来自 ZIP 包，或直接拖进来的 Sync 文件夹里的瓦片文件
export const parseFwss = async (entries, index, onProgress) => {
  // 同一个瓦片可能出现多次（快照里有多份）：按瓦片号去重，留数据多的
  const tiles = new Map();
  for (const e of entries) {
    if (!isTileName(e.name)) continue;
    const id = tileIdOf(e.name.slice(e.name.lastIndexOf('/') + 1));
    if (!tiles.has(id) || tiles.get(id).size < e.size) tiles.set(id, e);
  }
  if (!tiles.size) throw Object.assign(new Error('fwss'), { code: 'fwss-empty' });

  const china = [...tiles].filter(([id]) => {
    const x = id % 512, y = Math.floor(id / 512);
    return x >= X0 && x <= X1 && y >= Y0 && y <= Y1;
  });
  const cities = new Map();
  const add = (code, n) => cities.set(code, (cities.get(code) ?? 0) + n);
  for (let k = 0; k < china.length; k++) {
    const [id, e] = china[k];
    const data = await inflate(new Uint8Array(await (await e.open()).arrayBuffer()), 'deflate');
    if (data.length < HEADER) continue;
    const head = new DataView(data.buffer, data.byteOffset, HEADER);
    const baseX = (id % 512) * TILE_W * BLOCK_W, baseY = Math.floor(id / 512) * TILE_W * BLOCK_W;
    for (let i = 0; i < TILE_W * TILE_W; i++) {
      const b = head.getUint16(i * 2, true);
      if (!b) continue;
      const off = HEADER + (b - 1) * BLOCK;
      if (off + BLOCK > data.length) continue;
      let bits = 0;
      for (let j = 0; j < 512; j++) bits += POP[data[off + j]];
      if (!bits) continue;
      const gx = baseX + (i % TILE_W) * BLOCK_W, gy = baseY + Math.floor(i / TILE_W) * BLOCK_W;
      // 一块约 600 米见方：四个角在同一个城市就整块算给它，否则逐个像素判断（边界、海岸）
      const corner = (dx, dy) => index.lookup(pxLon(gx + dx), pxLat(gy + dy));
      const c = corner(0.5, 0.5);
      if (c && c === corner(63.5, 0.5) && c === corner(0.5, 63.5) && c === corner(63.5, 63.5)) {
        add(c, bits);
        continue;
      }
      for (let py = 0; py < BLOCK_W; py++) {
        const lat = pxLat(gy + py + 0.5);
        for (let bx = 0; bx < 8; bx++) {
          const byte = data[off + py * 8 + bx];
          if (!byte) continue;
          for (let bit = 0; bit < 8; bit++) {
            if (!(byte & (0x80 >> bit))) continue;
            const code = index.lookup(pxLon(gx + bx * 8 + bit + 0.5), lat, 0.5);
            if (code) add(code, 1);
          }
        }
      }
    }
    onProgress?.((k + 1) / china.length);
  }
  return { tiles: china.length, cities };
};
