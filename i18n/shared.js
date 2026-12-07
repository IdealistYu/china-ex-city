// 各语言包共用的工具（只被外文版打包，中文版不包含）

// ---------- 城市名宽度 ----------
// 中文城市名按字数估算就够了；外文名长短、字宽差别大，用 canvas 按网站字体实际测量。
// 字体加载完成后的结果才缓存（之前量的是备用字体，main.js 会在字体就绪后重新布局）
export const measureWith = (family, weight = 'normal') => {
  let ctx = null;
  const cache = new Map();
  const font = `${weight} 100px ${family}`;
  return (text, size) => {
    let w = cache.get(text);
    if (w === undefined) {
      ctx ??= document.createElement('canvas').getContext('2d');
      ctx.font = font;
      w = ctx.measureText(text).width / 100;
      if (document.fonts.check(font, text)) cache.set(text, w);
    }
    return w * size;
  };
};

// ---------- 搜索 ----------
// 先按本语言的全称、简称、别名匹配（完全相同 0、开头 1、包含 2），再退回中文名与拼音（3 起）。
// fold：语言特有的归一化（如日文片假名转平假名）
const norm = s => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s'’\-‐·・.,()（）]/g, '');

export const makeScore = (fold = s => s) => {
  const keys = new WeakMap();
  const keysOf = item => {
    let k = keys.get(item);
    if (!k) keys.set(item, k = [item.name, item.short, ...(item.alias ?? [])].map(s => fold(norm(s))));
    return k;
  };
  return (item, q, zhScore) => {
    const a = fold(norm(q));
    if (!a) return -1;
    const k = keysOf(item);
    if (k.includes(a)) return 0;
    if (k.some(x => x.startsWith(a))) return 1;
    if (k.some(x => x.includes(a))) return 2;
    const z = zhScore(item.zh ? { ...item, ...item.zh } : item, q);
    return z < 0 ? -1 : 3 + z;
  };
};

// 片假名 → 平假名（日文搜索不区分）
export const kanaFold = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
