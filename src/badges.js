// 成就徽章：每个成就一枚圆形奖章（SVG），替代卡面上的文字。
// 结构：稀有度金属外圈（滚边纹）→ 类别配色的内圈底盘（放射光、同心细纹）→ 白色贴纸风格的图案（粗描边 + 投影）
//      → 顶部高光 →（数字类成就）底部缎带写数字。
// 渐变统一定义在 BADGE_DEFS 里，页面只插入一次，所有徽章共用
import mapData from './map-data.json';

const INK = '#222';
const RED = '#ff7e7e', BLUE = '#88aeff', GREEN = '#a8ffbe', YELLOW = '#ffd95e', ORANGE = '#ffb57e';

// ---------- 共享渐变 ----------
const linear = (id, stops, x2 = 1, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${
  stops.map((c, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const radial = (id, light, base) => `<radialGradient id="${id}" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${base}"/></radialGradient>`;

const RIMS = {
  bronze: ['#f3c796', '#b87333', '#f7d6b3', '#9a5a25', '#e3a56d'],
  silver: ['#f7f9fb', '#a9b3c1', '#ffffff', '#8d98a8', '#dfe5ec'],
  gold: ['#fff2ad', '#e2a92a', '#fff7d6', '#c98a14', '#ffd95e'],
  legend: ['#ff7e7e', '#ffb57e', '#ffe57e', '#a8ffbe', '#88aeff', '#d7a8ff'],
};
// 底盘配色：类别；等级类按对应等级色
const DISCS = {
  count: ['#a8d4ff', '#5b9ee6'],
  province: ['#ffb4a6', '#e3665a'],
  geo: ['#a2e8cb', '#3fae88'],
  nature: ['#9fe3e8', '#2a9aa6'],
  score: ['#dbc0ff', '#9a6ee6'],
  l5: ['#ffa3a3', '#e45d5d'],
  l4: ['#ffcfa6', '#ee914a'],
  l3: ['#fff1a6', '#eec446'],
  l2: ['#c9ffd8', '#63cc8b'],
  l1: ['#b8d0ff', '#5a8bef'],
  egg: ['#ffd6e1', '#ef8aa7'],
  mystery: ['#d9d6cf', '#9d988d'],
};
const RIBBONS = { bronze: '#f6d3b0', silver: '#eef2f6', gold: '#ffe58a', legend: '#fff' };

export const BADGE_DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
${Object.entries(RIMS).map(([k, c]) => linear(`bdg-rim-${k}`, c)).join('')}
${Object.entries(DISCS).map(([k, [a, b]]) => radial(`bdg-disc-${k}`, a, b)).join('')}
${linear('bdg-rainbow', RIMS.legend, 1, 0)}
<linearGradient id="bdg-bevel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></linearGradient>
<clipPath id="bdg-half"><rect x="0" y="0" width="50" height="100"/></clipPath>
<linearGradient id="bdg-gloss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
</defs></svg>`;

// 底盘的放射光：16 道光束（奖章的光芒感）
const RAYS = Array.from({ length: 16 }, (_, i) => {
  const a0 = (i * 22.5 - 4.5) * Math.PI / 180, a1 = (i * 22.5 + 4.5) * Math.PI / 180;
  const p = a => `${(50 + 38 * Math.cos(a)).toFixed(1)} ${(50 + 38 * Math.sin(a)).toFixed(1)}`;
  return `M50 50L${p(a0)}L${p(a1)}z`;
}).join('');

// ---------- 图案用的小工具 ----------
const star = (cx, cy, r, fill = YELLOW, inner = 0.45) => {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * inner : r;
    return `${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`;
  });
  return `<polygon points="${pts.join(' ')}" fill="${fill}"/>`;
};
const pin = (x, y, s = 1, fill = RED) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 -14c-6 0-10 4.3-10 9.6C-10 2 0 11 0 11s10-9 10-15.4C10-9.7 6-14 0-14z" fill="${fill}"/><circle cx="0" cy="-4.6" r="3.4" fill="#fff"/></g>`;
const house = (x, y, s, roof = RED) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-9 -2v12h18V-2"/><path d="M-12.5 0L0 -11l12.5 11z" fill="${roof}"/><rect x="-2.6" y="2.5" width="5.2" height="7.5" fill="${YELLOW}"/></g>`;
const bird = (x, y, s) => `<path transform="translate(${x} ${y}) scale(${s})" d="M-13 1c4-5 9-5 13 1 4-6 9-6 13-1-5-1-9 1-13 6-4-5-8-7-13-6z"/>`;
// 月桂枝：沿圆弧排 5 片叶子（side = -1 左、1 右），叶子方向顺着圆弧
const laurel = side => Array.from({ length: 5 }, (_, i) => {
  const deg = side < 0 ? 115 + i * 28 : 65 - i * 28;
  const a = deg * Math.PI / 180, x = (50 + 23 * Math.cos(a)).toFixed(1), y = (46 + 23 * Math.sin(a)).toFixed(1);
  return `<ellipse cx="${x}" cy="${y}" rx="3.2" ry="6.2" fill="${GREEN}" transform="rotate(${deg} ${x} ${y})"/>`;
}).join('');
// 云朵（中心在 x, y）
const cloud = (x, y, s, fill = '#fff') => `<path transform="translate(${x} ${y}) scale(${s})" d="M-13 7a6 6 0 0 1 1-12a9 9 0 0 1 16-3a7 7 0 0 1 11 6a5 5 0 0 1-1 9z" fill="${fill}"/>`;
// 底部水面：从 x0 到 x1 的波浪，下沿到 bottom
const water = (y, bottom, x0 = 18, x1 = 82) => {
  let d = `M${x0} ${y}`;
  for (let x = x0, i = 0; x + 15 <= x1; x += 15, i++) d += `c5 ${i % 2 ? 3 : -3} 10 ${i % 2 ? 3 : -3} 15 0`;
  return `<path d="${d}L${x1} ${y}V${bottom}H${x0}z" fill="${BLUE}"/>`;
};
const road = d => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="12.5"/><path d="${d}" fill="none" stroke="#fff" stroke-width="8"/><path d="${d}" fill="none" stroke="${YELLOW}" stroke-width="1.8" stroke-dasharray="3 3"/>`;
const pie = n => {
  const colors = [RED, ORANGE, YELLOW, GREEN, BLUE, '#d7a8ff', '#fff'];
  return Array.from({ length: n }, (_, i) => {
    const a0 = -Math.PI / 2 + i * 2 * Math.PI / n, a1 = a0 + 2 * Math.PI / n, r = 20;
    const p = a => `${(50 + r * Math.cos(a)).toFixed(1)} ${(44 + r * Math.sin(a)).toFixed(1)}`;
    return `<path d="M50 44L${p(a0)}A${r} ${r} 0 0 1 ${p(a1)}z" fill="${colors[i % colors.length]}"/>`;
  }).join('');
};
// 中国外轮廓（地图数据里的全国轮廓，缩放到徽章中央）
const CHINA = (fill, extra = '') => {
  const s = 0.056;
  return `<g transform="translate(${(50 - 500 * s).toFixed(1)} ${(43 - 423.6 * s).toFixed(1)}) scale(${s})"><path d="${mapData.outline}" fill="${fill}" stroke-width="${(2.2 / s).toFixed(0)}"/></g>${extra}`;
};

// ---------- 每个成就的图案（100×100 坐标，有缎带时占上方 20～66，否则整体下移居中） ----------
const PICS = {
  // 足迹
  c1: `<g transform="rotate(-14 40 50)"><ellipse cx="40" cy="53" rx="6.2" ry="9.5"/><circle cx="34.8" cy="40" r="2.3"/><circle cx="39.6" cy="38.3" r="2.3"/><circle cx="44.2" cy="39.4" r="2.1"/></g>
<g transform="rotate(14 60 36)"><ellipse cx="60" cy="38" rx="6.2" ry="9.5"/><circle cx="54.8" cy="25" r="2.3"/><circle cx="59.6" cy="23.3" r="2.3"/><circle cx="64.2" cy="24.4" r="2.1"/></g>`,
  c10: `<path d="M30 66V46h40v20z"/><path d="M45 66V56a5 5 0 0 1 10 0v10z" fill="${ORANGE}"/><rect x="58" y="51" width="7" height="6" fill="${BLUE}" stroke-width="1.6"/><path d="M23 48L50 25l27 23q-3.4 3-6.8 0q-3.4 3-6.8 0q-3.4 3-6.8 0q-3.4 3-6.8 0q-3.4 3-6.8 0q-3.4 3-6.8 0q-3.4 3-6.8 0q-3.4 3-6.8 0z" fill="${YELLOW}"/><path d="M40 34l-5 10M50 30v15M60 34l5 10" fill="none" stroke-width="1.6"/>`,
  c30: `<rect x="47.5" y="23" width="5" height="44" rx="1.5"/><path d="M30 27h28l6 5.5-6 5.5H30z" fill="${RED}"/><path d="M70 42H42l-6 5.5 6 5.5h28z" fill="${BLUE}"/>`,
  c50: `<rect x="30" y="27" width="14" height="14" rx="3"/><rect x="56" y="27" width="14" height="14" rx="3"/><rect x="43" y="32" width="14" height="7" rx="2"/><circle cx="37" cy="50" r="11.5"/><circle cx="63" cy="50" r="11.5"/><circle cx="37" cy="50" r="6" fill="${BLUE}"/><circle cx="63" cy="50" r="6" fill="${BLUE}"/><circle cx="34.5" cy="47.5" r="1.6" fill="#fff" stroke="none"/><circle cx="60.5" cy="47.5" r="1.6" fill="#fff" stroke="none"/>`,
  c100: `${cloud(30, 56, .75)}${cloud(72, 30, .6)}<g transform="rotate(38 50 44)"><path d="M50 18c3 0 4.6 3 4.6 7.5v11l17 9.5v5.5l-17-4.3v10.3l5.3 4v4.2l-9.9-2.2-9.9 2.2v-4.2l5.3-4V52.2l-17 4.3V51l17-9.5v-11C45.4 21 47 18 50 18z"/><path d="M47.5 26h5" fill="none" stroke="${BLUE}" stroke-width="3"/></g>`,
  c200: `${road('M30 66C42 54 34 46 46 38s18-9 24-17')}<path d="M56 30l6-10 6 10z" fill="${GREEN}"/><circle cx="30" cy="30" r="5" fill="${YELLOW}"/>`,
  c300: `<path d="M42 30v-5h16v5" fill="none"/><rect x="26" y="30" width="48" height="35" rx="6"/><circle cx="38" cy="43" r="5.5" fill="${RED}"/><rect x="48" y="37" width="15" height="9" rx="2" fill="${BLUE}" transform="rotate(10 55.5 41.5)"/><circle cx="60" cy="55" r="4.5" fill="${GREEN}"/>${star(41, 56, 5.5)}`,
  c370: CHINA('url(#bdg-rainbow)'),
  // 省份
  p10: `<path d="M18 62h32v4H18z" fill="${GREEN}"/><path d="M50 62h32v4H50z" fill="${YELLOW}"/><path d="M50 22v44" fill="none" stroke-dasharray="3 3"/><g transform="translate(0 2)"><path d="M26 54v-7l7-11h27l9 11h5v7z" fill="${RED}"/><path d="M36 38.5h10v8.5H31z M49.5 38.5h9.5l6.5 8.5h-16z" fill="${BLUE}"/><circle cx="37" cy="56" r="6"/><circle cx="63" cy="56" r="6"/><circle cx="37" cy="56" r="2.2" fill="${INK}"/><circle cx="63" cy="56" r="2.2" fill="${INK}"/></g>`,
  p20: `${CHINA('#fff')}<g clip-path="url(#bdg-half)">${CHINA(RED)}</g><path d="M50 22v42" fill="none" stroke-dasharray="2.5 2.5" stroke-width="1.6"/>`,
  p34: CHINA('#fff', pin(40, 44, 0.62) + pin(60, 36, 0.62, BLUE) + pin(56, 56, 0.62, YELLOW) + pin(30, 34, 0.62, GREEN)),
  f1: `<path d="M22 66c8-11 18-15 28-15s20 4 28 15z" fill="${GREEN}"/><path d="M47 52V21" fill="none"/><path d="M47 22h20l-5.5 6.5L67 35H47z" fill="${RED}"/>`,
  f5: `<path d="M27 58l-3.5-25 14 11 12.5-17 12.5 17 14-11L73 58z" fill="${YELLOW}"/><rect x="27" y="57" width="46" height="8" rx="2" fill="${YELLOW}"/><circle cx="50" cy="47" r="3.5" fill="${RED}"/><circle cx="37" cy="50" r="2.5" fill="${BLUE}"/><circle cx="63" cy="50" r="2.5" fill="${BLUE}"/>`,
  f10: `${laurel(-1)}${laurel(1)}<path d="M36 55l-2.5-18 10 8 6.5-11 6.5 11 10-8L64 55z" fill="${YELLOW}"/><rect x="36" y="54" width="28" height="6" rx="1.5" fill="${YELLOW}"/><circle cx="50" cy="47" r="2.6" fill="${RED}"/>`,
  // 等级
  l5a: `<path d="M31 43v23h38V43"/><path d="M24 46L50 23l26 23z" fill="${RED}"/><rect x="45" y="50" width="10" height="16" rx="1.5" fill="${YELLOW}"/><rect x="35" y="48" width="7" height="7" fill="${BLUE}"/><rect x="58" y="48" width="7" height="7" fill="${BLUE}"/><path d="M62 33v-7h5v11.5" fill="#fff"/>`,
  l5b: `${house(32, 52, 1)}${house(68, 52, 1, BLUE)}${house(50, 36, 1.15, YELLOW)}`,
  l4: `${bird(40, 44, 1.25)}${bird(62, 30, 0.95)}${bird(64, 54, 0.75)}<path d="M24 62c10-6 20-8 32-6" fill="none" stroke-dasharray="3 3"/>`,
  l3a: `<path d="M38 34l4-6.5h16l4 6.5" /><rect x="25" y="34" width="50" height="31" rx="6"/><circle cx="50" cy="49.5" r="11" fill="${BLUE}"/><circle cx="50" cy="49.5" r="5" fill="#fff"/><rect x="63" y="38" width="7" height="4.5" rx="1" fill="${YELLOW}"/>`,
  l3b: `<path d="M28 66L70 20" fill="none" stroke="${INK}" stroke-width="6"/><path d="M28 66L70 20" fill="none" stroke="${ORANGE}" stroke-width="2.6"/><circle cx="33" cy="52" r="3.6" fill="${YELLOW}"/><circle cx="33" cy="58.5" r="5" fill="${YELLOW}"/><path d="M33 48.4l3-3.4" fill="none" stroke-width="1.6"/><path d="M22 45L50 27l28 18c-8 3-18 4.5-28 4.5S30 48 22 45z" fill="${YELLOW}"/><path d="M50 27l-9 21M50 27l9 21M50 27v22" fill="none" stroke-width="1.5"/><circle cx="50" cy="27" r="2.4" fill="${RED}"/>`,
  l2: `<g><path d="M27 37c-7-1-12-4-14-9 6 1 10 1 14 2zM27 44c-7 0-12-2-15-6 6 0 10 0 15 1zM27 51c-6 1-10 0-13-3 5-1 9-1 13-1z"/></g><g transform="translate(100 0) scale(-1 1)"><path d="M27 37c-7-1-12-4-14-9 6 1 10 1 14 2zM27 44c-7 0-12-2-15-6 6 0 10 0 15 1zM27 51c-6 1-10 0-13-3 5-1 9-1 13-1z"/></g><path d="M43 34v-5a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v5" fill="none"/><rect x="27" y="34" width="46" height="30" rx="5" fill="${ORANGE}"/><path d="M27 47h46" fill="none"/><rect x="45.5" y="43.5" width="9" height="8" rx="1.5" fill="${YELLOW}"/>`,
  l1: `<path d="M22 59V43c0-5 4-8.5 9-8.5h23c10.5 0 19 8 22 19l1 5.5z"/><path d="M58 38.5h3c5.5 0 10 4 12 10.5H58z" fill="${BLUE}"/><rect x="29" y="41" width="9" height="7" rx="1.5" fill="${BLUE}"/><rect x="42" y="41" width="9" height="7" rx="1.5" fill="${BLUE}"/><path d="M22 53h54" fill="none" stroke="${RED}" stroke-width="3"/><path d="M19 65h62M13 44h6M11 50h7" fill="none"/>`,
  // 地理
  'g-muni': `<path d="M16 66h68" fill="none"/><path d="M19 66V52h16v14z"/><path d="M24 66v-6a3 3 0 0 1 6 0v6" fill="${INK}"/><path d="M15 52l4-6h16l4 6z" fill="${RED}"/><path d="M20 46l3-4h10l3 4" fill="${RED}"/><path d="M43 66l1.6-26h2.8l1.6 26z"/><circle cx="46" cy="54" r="4.6" fill="${RED}"/><circle cx="46" cy="38" r="3.4" fill="${RED}"/><path d="M46 34.6V20" fill="none"/><path d="M55 66l2-28h4l2 28z"/><ellipse cx="59" cy="38" rx="6" ry="2.6" fill="${BLUE}"/><path d="M59 35.4V24" fill="none"/><path d="M66 66V40h14v26z"/><path d="M69 44h3v3h-3zM74 44h3v3h-3zM69 50h3v3h-3zM74 50h3v3h-3zM69 56h3v3h-3zM74 56h3v3h-3z" fill="${BLUE}" stroke-width="1.1"/>`,
  'g-hmt': `<path d="M35 56V36c5 2 9 10 9 20zM48 56V24c8 3 13 16 13 32zM63 56V36c5 2 8 10 8 20z" fill="${RED}"/><path d="M35 43h5M35 50h7M48 32h8M48 40h11M48 48h12M63 43h4M63 50h6" fill="none" stroke-width="1.4"/><path d="M26 56h50l-6 8H32z" fill="${ORANGE}"/>${water(63, 68, 20, 80)}`,
  'g-cap10': `${pin(50, 45, 1.75)}<path d="M44.5 37l4 4 7-7.5" fill="none" stroke="${RED}" stroke-width="3.2"/>`,
  'g-cap': `<rect x="21" y="28" width="7" height="34" rx="2" fill="${ORANGE}"/><rect x="72" y="28" width="7" height="34" rx="2" fill="${ORANGE}"/><path d="M28 31h44v28H28z" fill="${YELLOW}"/><path d="M33 38h18M33 44h24M33 50h14" fill="none" stroke-width="1.6"/><rect x="58" y="45" width="9" height="9" rx="1" fill="${RED}"/><path d="M60.5 47.5h4v4h-4z" fill="none" stroke="#fff" stroke-width="1.1"/>`,
  'g-ext': `<circle cx="50" cy="45" r="21" fill="none" stroke-dasharray="2 3"/><path d="M50 19l6.5 19.5L76 45l-19.5 6.5L50 71l-6.5-19.5L24 45l19.5-6.5z"/><path d="M50 19l6.5 19.5H43.5zM50 71l-6.5-19.5h13z" fill="${RED}"/><circle cx="50" cy="45" r="3" fill="${INK}"/>`,
  'g-region': `${pie(7)}<circle cx="50" cy="44" r="20" fill="none"/>`,
  'g-nw': `<circle cx="30" cy="28" r="5.5" fill="${YELLOW}"/><path d="M16 66c10-7 20-9 34-6s22 2 34-2v8H16z" fill="${YELLOW}"/>
<path d="M33 53h3.6v12H33zM38.5 53h3.6v12h-3.6zM53 53h3.6v12H53zM58.5 53h3.6v12h-3.6z"/>
<path d="M30 55V48c0-6 4-12 10-13 4-1 6 4 6 7 1-4 3-7 6-7 4 0 6 5 6 9l5-10c1-3 3-5 6-5l4 1v3h-4l-5 14c-1 4-2 8-4 8H32c-1.5 0-2-1-2-2z" fill="${ORANGE}"/>
<circle cx="68.6" cy="30.8" r=".9" fill="${INK}" stroke="none"/>`,
  'g-ne': `<g transform="translate(50 44)">${[0, 60, 120].map(a => `<g transform="rotate(${a})"><path d="M0-22V22M-6-16l6 5 6-5M-6 16l6-5 6 5" fill="none" stroke="${INK}" stroke-width="6.5"/><path d="M0-22V22M-6-16l6 5 6-5M-6 16l6-5 6 5" fill="none" stroke="#fff" stroke-width="3"/></g>`).join('')}<circle r="4.5"/></g>`,
  'g-jn': `<path d="M16 58Q50 28 84 58v7H68a18 15 0 0 0-36 0H16z"/><path d="M16 51Q50 21 84 51" fill="none"/><path d="M26 44.5v6M38 38.5v6.5M50 36v6.5M62 38.5v6.5M74 44.5v6" fill="none" stroke-width="1.8"/><path d="M22 69c4-3 8-3 12 0s8 3 12 0 8-3 12 0 8 3 12 0 8-3 12 0" fill="none" stroke="${BLUE}"/><path d="M30 22l-2 5M44 17l-2 5M58 18l-2 5M72 24l-2 5" fill="none" stroke="${BLUE}"/>`,
  'g-yrd': `<path d="M20 50c8-9 22-9 30 0-8 9-22 9-30 0z" fill="${BLUE}"/><path d="M50 50l9-7v14z" fill="${BLUE}"/><circle cx="27" cy="48.5" r="1.5" fill="${INK}" stroke="none"/>
<path d="M66 64c0-14 1-26 6-38" fill="none"/>${[0, 1, 2, 3].map(i => {
    const y = 30 + i * 6.5, x = 70.5 - i * 1.2;
    return `<ellipse cx="${(x - 3.6).toFixed(1)}" cy="${y}" rx="2.4" ry="4.4" fill="${YELLOW}" transform="rotate(-32 ${(x - 3.6).toFixed(1)} ${y})"/><ellipse cx="${(x + 3.6).toFixed(1)}" cy="${y}" rx="2.4" ry="4.4" fill="${YELLOW}" transform="rotate(32 ${(x + 3.6).toFixed(1)} ${y})"/>`;
  }).join('')}<ellipse cx="72.5" cy="23" rx="2.4" ry="4.4" fill="${YELLOW}"/>`,
  'g-gba': `<path d="${['M33 27L17 50M33 31L23 50M33 27L49 50M33 31L43 50', 'M67 27L51 50M67 31L57 50M67 27L83 50M67 31L77 50'].join('')}" fill="none" stroke-width="1.3"/><path d="M30 52V22h6v30zM64 52V22h6v30z" fill="${RED}"/><path d="M30 30h6M64 30h6" fill="none" stroke-width="1.6"/><path d="M14 48h72v4H14z" fill="${YELLOW}"/>${water(56, 66)}`,
  'g-bohai': `<circle cx="63" cy="44" r="10" fill="${RED}"/><path d="M24 59l3-17 6-7 7 3 3 7 3 14z"/><path d="M30 44l4 2" fill="none" stroke-width="1.6"/>${water(57, 66)}`,
  'g-chengdu': `<circle cx="34" cy="30" r="6.5" fill="${INK}"/><circle cx="66" cy="30" r="6.5" fill="${INK}"/><ellipse cx="50" cy="46" rx="21" ry="18"/>
<ellipse cx="41.5" cy="45" rx="5" ry="7" fill="${INK}" transform="rotate(35 41.5 45)"/><ellipse cx="58.5" cy="45" rx="5" ry="7" fill="${INK}" transform="rotate(-35 58.5 45)"/>
<circle cx="42.5" cy="44" r="1.7" stroke="none"/><circle cx="57.5" cy="44" r="1.7" stroke="none"/><ellipse cx="50" cy="53" rx="3.2" ry="2.2" fill="${INK}"/><path d="M46 57.5q4 3 8 0" fill="none" stroke-width="1.8"/>`,
  'g-henan': `<path d="M33 36v-9a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v9M58 36v-9a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v9" fill="none" stroke-width="3"/>
<path d="M35 50c0 6-2 10-5 15h7c2-4 4-8 5-12zM65 50c0 6 2 10 5 15h-7c-2-4-4-8-5-12zM46.5 55v10h7V55z" fill="${YELLOW}"/>
<path d="M27 36h46c0 13-10 21-23 21s-23-8-23-21z" fill="${YELLOW}"/><path d="M25 36h50" fill="none"/><path d="M31 43c4 2 8-2 12 0s8 2 14 0 8-2 12 0" fill="none" stroke-width="1.6"/>`,
  'g-guanzhong': `${Array.from({ length: 7 }, (_, i) => {
    const w = 30 - i * 3, y = 60 - i * 6, x = 50 - w / 2;
    return `<rect x="${x}" y="${y}" width="${w}" height="6"/><path d="M${x - 2} ${y}h${w + 4}" fill="none"/>`;
  }).join('')}<path d="M50 24v-6" fill="none"/><circle cx="50" cy="17" r="2" fill="${YELLOW}"/><path d="M47 66v-4a3 3 0 0 1 6 0v4z" fill="${YELLOW}" stroke-width="1.6"/>`,
  'g-lingnan': `<path d="M50 27c2-7 9-11 17-10-1 7-9 11-17 10z" fill="${GREEN}"/><path d="M50 30v-5" fill="none"/>
${[[39, 52], [61, 52], [50, 37]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="11" fill="${RED}"/>${
    [[-4, -3], [3, -5], [5, 2], [-2, 4], [-6, 3], [1, -1]].map(([dx, dy]) => `<circle cx="${x + dx}" cy="${y + dy}" r=".9" fill="${INK}" stroke="none"/>`).join('')}`).join('')}`,
  'g-yunnan': `${cloud(60, 30, 1.05, YELLOW)}${cloud(38, 41, 1, RED)}${cloud(60, 53, .95, BLUE)}`,
  // 山河
  'n-yangtze': `<circle cx="70" cy="28" r="6" fill="${YELLOW}"/><path d="M18 62V38c3-5 8-6 11-2 3-3 7-1 8 3l3 23z" fill="${RED}"/><path d="M24 44l4 3M30 52l3 2" fill="none" stroke-width="1.5"/><path d="M60 52V34" fill="none"/><path d="M61.5 36l9 13h-9z"/><path d="M50 52h20l-3 4H53z" fill="${ORANGE}"/>${water(56, 66)}`,
  'n-yellow': `<path d="M48 30C46 35 50.5 38 51 41S30 46 28.5 52 30 61 30 66H70C70 61 54 58 55.5 52S67 45 66 41 54 34 52.5 30z" fill="${ORANGE}"/><path d="M36 58c4-2 6 1 10-1M54 50c3-1.5 5 1 8-.5" fill="none" stroke-width="1.5"/>${cloud(50, 27, 1)}`,
  'n-coast': `<path d="M44 62l3-30h6l3 30z"/><path d="M46.2 40h7.6l.6 6h-8.8zM45 52h10l.6 6H44.4z" fill="${RED}" stroke-width="1.6"/>
<rect x="45" y="24" width="10" height="8" fill="${YELLOW}"/><path d="M43 24l7-6 7 6z" fill="${RED}"/><path d="M40 27l-8-3M60 27l8-3M40 31h-8M60 31h8" fill="none" stroke-width="1.8"/>${water(60, 66)}`,
  'n-yue': `<circle cx="73" cy="27" r="5" fill="${YELLOW}"/><path d="M18 64L24 48l6 6 6-16 6 8 8-22 8 22 6-8 6 16 6-6 6 16z" fill="${GREEN}"/><path d="M46.5 33.6L50 24l3.5 9.6-1.7-1.2-1.8 1.6-1.8-1.6z" stroke-width="1.6"/>`,
  'n-hexi': `<path d="M22 66V50h56v16z"/><path d="M22 50v-4h5v4h5v-4h5v4M63 50v-4h5v4h5v-4h5v4" fill="none"/>
<rect x="38" y="38" width="24" height="12"/><path d="M33 38l6-8h22l6 8z" fill="${RED}"/><path d="M40 30l4-6h12l4 6" fill="${RED}"/><path d="M45 66v-7a5 5 0 0 1 10 0v7z" fill="${YELLOW}"/>`,
  'n-buddha': `<path d="M46 30v-6h8v6" fill="none"/><path d="M36 58c0-4 3-6 3-14 0-9 5-15 11-15s11 6 11 15c0 8 3 10 3 14z" fill="${YELLOW}"/>
<path d="M39.5 42h21M39 48h22" fill="none" stroke-width="1.6"/><rect x="33" y="58" width="34" height="5" rx="1.5" fill="${YELLOW}"/><rect x="14" y="44" width="17" height="6" rx="3" fill="${ORANGE}"/>`,
  'n-desert': `<circle cx="64" cy="36" r="10" fill="${RED}"/><path d="M40 66c8-13 22-17 42-10v10z" fill="${ORANGE}"/><path d="M18 66c8-10 20-12 34-6s20 2 30 4v2z" fill="${YELLOW}"/>
<path d="M34 50V22" fill="none" stroke-width="2.6"/><path d="M30 57l1.5-7h5l1.5 7z"/>`,
  'n-grass': `<path d="M24 30c6-3 12 3 18 0M30 37c6-3 12 3 18 0" fill="none" stroke-width="1.8"/><path d="M41 55v8M47 55v8M53 55v8" fill="none" stroke-width="3"/>
<path d="M34 50a6 6 0 0 1 6-8 7 7 0 0 1 12-1 6 6 0 0 1 8 6 5 5 0 0 1-2 9H38a5 5 0 0 1-4-6z"/><ellipse cx="64" cy="46" rx="4.5" ry="5.5" fill="${INK}"/>
<path d="M18 66c2-6 3-11 3-15 1.5 4 3 9 4 15zM25 66c1-5 3-9 6-12-1 4-1 8 0 12zM72 66c1-6 3-10 6-13-1 4-1 9 0 13zM79 66c0-4 1-8 3-11 0 4 1 8 1 11z" fill="${GREEN}"/>`,
  'n-tianshan': `<path d="M16 60l14-18 8 8 12-24 14 22 6-6 14 18z" fill="${BLUE}"/><path d="M45 36l5-10 6.4 10-3-2-3 2.5-2.5-2.5z" stroke-width="1.6"/><path d="M25.8 48L30 42l6 6-2-1.2-2 1.5-2-1.5z" stroke-width="1.6"/><path d="M66 46l4-4 2.8 4-1.4-.8-1.4 1-1.4-1z" stroke-width="1.6"/><ellipse cx="50" cy="62" rx="20" ry="4" fill="#cdeeff"/>`,
  // 分数
  s100: `${star(50, 43, 21)}`,
  s500: `<path d="M34 31h32l9 11-25 25-25-25z" fill="${BLUE}"/><path d="M25 42h50M41 31l-4 11 13 25 13-25-4-11" fill="none" stroke-width="1.8"/><path d="M37 42l4-11M63 42l-4-11" fill="none" stroke-width="1.8"/>`,
  s1000: `<path d="M35 24h30v12c0 10-6 17-15 17s-15-7-15-17z" fill="${YELLOW}"/><path d="M35 29h-7v4c0 6 4 9 8 9M65 29h7v4c0 6-4 9-8 9" fill="none"/><path d="M46 53h8v6h-8z" fill="${YELLOW}"/><rect x="38" y="59" width="24" height="7" rx="1.5" fill="${YELLOW}"/>${star(50, 36, 5.5, '#fff')}`,
  s1850: `<path d="M50 31c-12-9-27 1-25 16 2 14 14 21 25 23 11-2 23-9 25-23 2-15-13-25-25-16z" fill="#ffb8c6"/><path d="M50 31c-3 11-3 24 0 39" fill="none" stroke="#e46f8e" stroke-width="1.8"/><path d="M50 31c-3-6-1-10 3-13" fill="none"/><path d="M53 22c6-6 15-5 17 0-6 4-12 4-17 0z" fill="${GREEN}"/><path d="M48 25c-6-5-14-3-16 1 7 3 12 3 16-1z" fill="${GREEN}"/><ellipse cx="38" cy="45" rx="4" ry="6" fill="#fff" stroke="none" opacity=".55"/>`,
  // 未解锁的彩蛋：只有问号
  mystery: `<text x="50" y="46" text-anchor="middle" dominant-baseline="central" font-size="42" font-weight="bold" fill="#fff" stroke="${INK}" stroke-width="2.5" paint-order="stroke">?</text>`,
};

// 缎带上的数字（数量类成就）
const RIBBON_TEXT = {
  c1: '1', c10: '10', c30: '30', c50: '50', c100: '100', c200: '200', c300: '300', c370: '370',
  p10: '10', p20: '20', p34: '34', f1: '1', f5: '5', f10: '10',
  l5b: '3', l4: '5', l3a: '30', l3b: '100', l2: '20', l1: '30',
  'g-cap10': '10', 'g-cap': '27', 'g-region': '7', 'g-yrd': '27', 'g-henan': '10', 'g-yunnan': '8',
  'n-grass': '5', 'n-tianshan': '5',
  s100: '100', s500: '500', s1000: '1000', s1850: '1850',
};
const DISC_OF = { l5a: 'l5', l5b: 'l5', l4: 'l4', l3a: 'l3', l3b: 'l3', l2: 'l2', l1: 'l1', s1850: 'egg' };

// 一枚徽章的 SVG。mystery：未解锁的彩蛋，不透露图案
export const badge = (a, mystery = false) => {
  const pic = mystery ? PICS.mystery : PICS[a.id] ?? '';
  const text = mystery ? null : RIBBON_TEXT[a.id];
  const disc = mystery ? 'mystery' : DISC_OF[a.id] ?? a.cat;
  const art = `<g class="bdg-pic" fill="#fff" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">${pic}</g>`;
  const body = `<g class="bdg-sh" transform="translate(1.6 2.2)" stroke-width="2.2">${pic}</g>${art}`;
  return `<svg class="badge" viewBox="0 0 100 100" aria-hidden="true">
<circle cx="50" cy="50" r="47" fill="url(#bdg-rim-${a.tier})" stroke="${INK}" stroke-width="2.6"/>
<circle cx="50" cy="50" r="43" fill="none" stroke="rgba(0,0,0,.22)" stroke-width="3" stroke-dasharray="1.1 1.9"/>
<circle cx="50" cy="50" r="45.2" fill="none" stroke="url(#bdg-bevel)" stroke-width="1.6"/>
<circle cx="50" cy="50" r="38" fill="url(#bdg-disc-${disc})" stroke="${INK}" stroke-width="2.2"/>
<path d="${RAYS}" fill="#fff" opacity=".13"/>
<circle cx="50" cy="50" r="35.6" fill="none" stroke="url(#bdg-bevel)" stroke-width="2.6"/>
<g transform="translate(0 ${text ? 0 : 4})">${body}</g>
<path d="M18 38a33 26 0 0 1 64 0c-12-7-24-9-32-9s-20 2-32 9z" fill="url(#bdg-gloss)"/>
${text ? `<path d="M17 68h66l-5.5 8 5.5 8H17l5.5-8z" fill="${RIBBONS[a.tier]}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
<text x="50" y="76.4" text-anchor="middle" dominant-baseline="central" font-size="${text.length > 3 ? 10 : 11.5}" font-weight="bold" fill="${INK}">${text}</text>` : ''}
</svg>`;
};
