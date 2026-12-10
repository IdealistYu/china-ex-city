// Garmin FIT（佳明、高驰、华为、Strava 导出等运动设备 / App 的二进制格式）。按 FIT SDK 协议说明实现，只读「记录」消息里的位置。
// 文件：头（12 或 14 字节，第 8～11 字节是「.FIT」）+ 数据 + 2 字节 CRC；可能几个文件首尾相连（链式 FIT）。
// 每条记录先是 1 字节记录头：
//   最高位 1：压缩时间戳头，第 5～6 位是本地消息号，低 5 位是相对上一个时间戳的秒数（只记低 5 位）；
//   否则低 4 位是本地消息号，第 6 位为 1 表示「定义消息」，第 5 位为 1 表示定义里带开发者字段。
// 定义消息：保留 1 字节、字节序 1 字节（0 小端，1 大端）、全局消息号 2 字节、字段数 1 字节、每个字段 3 字节（编号、长度、基础类型），
//   带开发者字段时再有开发者字段数 1 字节和每个 3 字节。
// 全局消息 20（record）里用到的字段：253 时间（uint32，自 1989-12-31 00:00 UTC 起的秒数）、0 纬度 / 1 经度（sint32，半圆单位，
//   × 180 / 2³¹ 得度数）、2 海拔（uint16，÷5 − 500 米）、6 速度（uint16，÷1000 米/秒）、73 增强速度（uint32，÷1000）、78 增强海拔（uint32，÷5 − 500）。
//   无效值：sint32 0x7FFFFFFF、uint32 0xFFFFFFFF、uint16 0xFFFF。

const FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z 的 Unix 秒
const SEMI = 180 / 2 ** 31;

const fail = (code, detail = '') => Object.assign(new Error(code), { code, detail });

export const isFit = b => b.length >= 12 && b[0] >= 12 && b[0] <= 64 && b[8] === 0x2e && b[9] === 0x46 && b[10] === 0x49 && b[11] === 0x54;

export const parseFit = async (blob, pts) => {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let count = 0, pos = 0;
  while (pos + 12 <= buf.length && isFit(buf.subarray(pos))) {
    const headSize = buf[pos];
    const end = Math.min(buf.length, pos + headSize + v.getUint32(pos + 4, true));
    pos += headSize;
    const defs = [];
    let lastTime = NaN;
    while (pos < end) {
      const h = buf[pos++];
      let local, compressedTime = NaN;
      if (h & 0x80) {
        local = (h >> 5) & 3;
        const off = h & 0x1f;
        if (Number.isFinite(lastTime)) {
          let t = (lastTime & ~0x1f) + off;
          if (off < (lastTime & 0x1f)) t += 0x20;
          compressedTime = lastTime = t;
        }
      } else {
        local = h & 0x0f;
        if (h & 0x40) {
          const big = buf[pos + 1] === 1;
          const global = v.getUint16(pos + 2, !big);
          const n = buf[pos + 4];
          pos += 5;
          const fields = [];
          let size = 0;
          for (let i = 0; i < n; i++, pos += 3) {
            fields.push({ num: buf[pos], size: buf[pos + 1], at: size });
            size += buf[pos + 1];
          }
          if (h & 0x20) {
            const nd = buf[pos++];
            for (let i = 0; i < nd; i++, pos += 3) size += buf[pos + 1];
          }
          defs[local] = { global, little: !big, fields, size };
          continue;
        }
      }
      const def = defs[local];
      if (!def) throw fail('fit-bad', `local ${local} @${pos}`);
      const at = pos;
      pos += def.size;
      if (pos > buf.length) break;
      let time = compressedTime, lat = NaN, lon = NaN, alt = NaN, spd = NaN, ealt = NaN, espd = NaN;
      for (const f of def.fields) {
        const o = at + f.at;
        if (f.num === 253 && f.size === 4) {
          const t = v.getUint32(o, def.little);
          // 小于 0x10000000 的是设备开机后的秒数，不是真实时间
          if (t !== 0xffffffff && t >= 0x10000000) time = lastTime = t;
        }
        if (def.global !== 20) continue;
        if (f.num === 0 && f.size === 4) { const x = v.getInt32(o, def.little); if (x !== 0x7fffffff) lat = x * SEMI; }
        else if (f.num === 1 && f.size === 4) { const x = v.getInt32(o, def.little); if (x !== 0x7fffffff) lon = x * SEMI; }
        else if (f.num === 2 && f.size === 2) { const x = v.getUint16(o, def.little); if (x !== 0xffff) alt = x / 5 - 500; }
        else if (f.num === 6 && f.size === 2) { const x = v.getUint16(o, def.little); if (x !== 0xffff) spd = x / 1000; }
        else if (f.num === 73 && f.size === 4) { const x = v.getUint32(o, def.little); if (x !== 0xffffffff) espd = x / 1000; }
        else if (f.num === 78 && f.size === 4) { const x = v.getUint32(o, def.little); if (x !== 0xffffffff) ealt = x / 5 - 500; }
      }
      if (def.global !== 20 || !Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
      pts.push(lat, lon, Number.isFinite(time) ? time + FIT_EPOCH : NaN,
        Number.isFinite(espd) ? espd : spd, Number.isFinite(ealt) ? ealt : alt, NaN, 0);
      count++;
    }
    pos = end + 2; // 跳过文件末的 CRC
  }
  if (!count && !pos) throw fail('fit-bad');
  return { format: 'fit', points: count };
};
