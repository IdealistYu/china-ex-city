// 大 JSON 流式逐条读取：不把整个文件 JSON.parse（Google 位置记录常有几百 MB 到几 GB，整个解析会爆内存），
// 而是逐字符扫描，把这些位置上的值一个个切出来单独解析后交给 onItem(key, value)：
//   根是数组：每个元素，key 为 null（iOS 版 Google 地图导出、OwnTracks、各种点数组）
//   根是对象：值是数组的键 → 数组的每个元素，key 为这个键（locations、timelineObjects、semanticSegments、features……）
//             值不是数组的键 → 整个值，key 为这个键（"type": "FeatureCollection"、"geometry": {...} 等）
// 只认这两层，再深的结构由调用方处理。

const fail = (code, detail = '') => Object.assign(new Error(code), { code, detail });

export const scanJson = async (chunks, onItem) => {
  let buf = '';
  const stack = []; // 打开的容器：123 = {，91 = [
  let inStr = false, esc = false;
  let cap = -1, capDepth = 0, capKey = null, capScalar = false; // 正在切出的值
  let rootKey = null, keyStart = -1, expectValue = false;
  let items = 0;
  const emit = end => {
    const text = buf.slice(cap, end).trim();
    cap = -1;
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      throw fail('json-bad', text.slice(0, 60));
    }
    items++;
    onItem(capKey, value);
  };
  for await (const chunk of chunks) {
    // 只保留还没切完的部分
    const keep = cap >= 0 ? cap : keyStart >= 0 ? keyStart : buf.length;
    buf = buf.slice(keep) + chunk;
    if (cap >= 0) cap -= keep;
    if (keyStart >= 0) keyStart -= keep;
    let i = buf.length - chunk.length;
    for (const n = buf.length; i < n; i++) {
      const c = buf.charCodeAt(i);
      if (inStr) {
        if (esc) esc = false;
        else if (c === 92) esc = true;
        else if (c === 34) {
          inStr = false;
          if (keyStart >= 0) {
            rootKey = JSON.parse(buf.slice(keyStart, i + 1));
            keyStart = -1;
          }
        }
        continue;
      }
      if (c === 32 || c === 10 || c === 13 || c === 9) continue;
      const d = stack.length;
      if (cap < 0 && c !== 44 && c !== 58 && c !== 125 && c !== 93) {
        // 一个值从这里开始：是不是要切出来的位置
        const rootObj = d === 1 && stack[0] === 123;
        if (rootObj && !expectValue) {
          if (c === 34) { keyStart = i; inStr = true; }
          continue;
        }
        const slot = (d === 1 && stack[0] === 91) || rootObj || (d === 2 && stack[0] === 123 && stack[1] === 91);
        if (slot) {
          expectValue = false;
          if (rootObj && c === 91) { stack.push(91); continue; } // 根对象下的数组：切它的元素
          cap = i; capDepth = d; capKey = d === 1 && stack[0] === 91 ? null : rootKey;
          capScalar = c !== 123 && c !== 91;
          if (c === 34) inStr = true;
          else if (!capScalar) stack.push(c);
          continue;
        }
      }
      if (c === 123 || c === 91) stack.push(c);
      else if (c === 125 || c === 93) {
        if (cap >= 0 && capScalar && d === capDepth) emit(i);
        stack.pop();
        if (cap >= 0 && !capScalar && stack.length === capDepth) emit(i + 1);
      } else if (c === 44) {
        if (cap >= 0 && capScalar && d === capDepth) emit(i);
      } else if (c === 58) {
        if (d === 1 && stack[0] === 123) expectValue = true;
      } else if (c === 34) inStr = true;
    }
  }
  if (stack.length || inStr) throw fail('json-bad', 'truncated');
  return items;
};
