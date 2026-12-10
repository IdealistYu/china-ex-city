// ZIP / gzip：只用浏览器自带的 DecompressionStream，按需从文件里切片读取（几 GB 的 Google 导出包也不用整个读进内存）。
// 支持 ZIP64（超过 4 GB 或超过 65535 个文件的包），不支持加密和 Deflate64（Windows 自带压缩在超过 2 GB 时会用）。

export const isZip = b => b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05) && (b[3] === 0x04 || b[3] === 0x06);
export const isGzip = b => b[0] === 0x1f && b[1] === 0x8b;

const fail = (code, detail = '') => Object.assign(new Error(code), { code, detail });
const bytesOf = async (blob, a, z) => new Uint8Array(await blob.slice(a, z).arrayBuffer());
const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
const u64 = (v, o) => v.getUint32(o, true) + v.getUint32(o + 4, true) * 2 ** 32;

const decompress = (blob, format) => new Response(blob.stream().pipeThrough(new DecompressionStream(format))).blob();
export const gunzip = blob => decompress(blob, 'gzip');
export const inflate = async (bytes, format) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format))).arrayBuffer());

// 文件名：标了 UTF-8 的按 UTF-8；没标的（Windows 中文系统压的包常是 GBK）先试 UTF-8，不行按 GB18030
const decodeName = (bytes, utf8) => {
  if (!utf8) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return new TextDecoder('gb18030').decode(bytes);
    }
  }
  return new TextDecoder().decode(bytes);
};

/**
 * 读 ZIP 的目录。
 * @returns [{ name, size（压缩后）, usize（解压后）, method, open(): Promise<Blob> }]，不含文件夹
 */
export const openZip = async blob => {
  const tailLen = Math.min(blob.size, 65557 + 20);
  const tail = await bytesOf(blob, blob.size - tailLen, blob.size);
  const tv = view(tail);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw fail('zip');
  let count = tv.getUint16(eocd + 10, true);
  let cdSize = tv.getUint32(eocd + 12, true);
  let cdOff = tv.getUint32(eocd + 16, true);
  // ZIP64：中央目录结束记录前 20 字节是 ZIP64 定位记录，指向 ZIP64 结束记录
  if ((count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) && eocd >= 20 && tv.getUint32(eocd - 20, true) === 0x07064b50) {
    const at = u64(tv, eocd - 20 + 8);
    const z = view(await bytesOf(blob, at, at + 56));
    if (z.getUint32(0, true) !== 0x06064b50) throw fail('zip');
    count = u64(z, 32);
    cdSize = u64(z, 40);
    cdOff = u64(z, 48);
  }
  const cd = await bytesOf(blob, cdOff, cdOff + cdSize);
  const v = view(cd);
  const out = [];
  let pos = 0;
  while (count-- > 0 && pos + 46 <= cd.length && v.getUint32(pos, true) === 0x02014b50) {
    const flags = v.getUint16(pos + 8, true);
    const method = v.getUint16(pos + 10, true);
    let size = v.getUint32(pos + 20, true), usize = v.getUint32(pos + 24, true);
    const nameLen = v.getUint16(pos + 28, true), extraLen = v.getUint16(pos + 30, true), commentLen = v.getUint16(pos + 32, true);
    let local = v.getUint32(pos + 42, true);
    const name = decodeName(cd.subarray(pos + 46, pos + 46 + nameLen), flags & 0x800).replace(/\\/g, '/');
    // ZIP64 扩展字段（0x0001）：依次是解压后大小、压缩后大小、本地头位置（只有对应字段为 0xFFFFFFFF 时才出现）
    for (let e = pos + 46 + nameLen, end = e + extraLen; e + 4 <= end;) {
      const id = v.getUint16(e, true), len = v.getUint16(e + 2, true);
      if (id === 1) {
        let p = e + 4;
        if (usize === 0xffffffff) { usize = u64(v, p); p += 8; }
        if (size === 0xffffffff) { size = u64(v, p); p += 8; }
        if (local === 0xffffffff) { local = u64(v, p); p += 8; }
      }
      e += 4 + len;
    }
    pos += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    out.push({
      name, size, usize, method,
      open: async () => {
        if (flags & 1) throw fail('zip-encrypted', name);
        const h = view(await bytesOf(blob, local, local + 30));
        if (h.getUint32(0, true) !== 0x04034b50) throw fail('zip');
        const start = local + 30 + h.getUint16(26, true) + h.getUint16(28, true);
        const raw = blob.slice(start, start + size);
        if (method === 0) return raw;
        if (method === 8) return decompress(raw, 'deflate-raw');
        throw fail('zip-method', name);
      },
    });
  }
  if (!out.length && count > 0) throw fail('zip');
  return out;
};
