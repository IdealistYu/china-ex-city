// 朋友圈分享图（只有中文版）：竖版 3:4（1080×1440），版式沿用查看模式（手机端）——
// 上面是全国地图（左上角站名），下面一块白色面板：「足迹分享」标签 + 昵称标题、分数与已去城市、等级统计、
// 奖杯与成就数、各稀有度数量、徽章（与查看模式同样的排序），右下是二维码（本人的分享链接，长按识别即进入查看模式）。
// 网页不能直接发朋友圈（JS-SDK 要认证公众号和备案域名），只能生成图片，由用户保存后自己发。
// 点「生成朋友圈分享图」时才加载本模块与二维码库，首屏不受影响
import qrcode from 'qrcode-generator';
import { STYLE, FONT, rasterize } from './export.js';
import CARD_STYLE from './card.css?raw';
import { LEVELS, tally } from './levels.js';
import { buildMap, paint, setDetail, hasFine, units, FULL_VIEW } from './map.js';
import { evaluate, TIERS } from './achievements.js';
import { BADGE_DEFS, badge } from './badges.js';
import { esc } from './dom.js';

const W = 540, H = 720, SCALE = 2; // SVG 单位；成图 1080×1440
const M = 24; // 四周留白
const INK = '#222', MUTED = '#6b665c', YELLOW = '#FFE57E', DIVIDER = 'rgba(0,0,0,.18)';
const NAME_FONT = `'CityEx Name',${FONT}`;
const TIER_ORDER = ['legend', 'gold', 'silver', 'bronze'];
const SHOW_BADGES = 6;

// 稀有度标签底色（与查看模式 .va-tier 一致）
const TIER_FILL = { bronze: '#edb98a', silver: 'url(#mt-silver)', gold: 'url(#mt-gold)', legend: 'url(#mt-legend)' };
const grad = (id, stops) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">${
  stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const DEFS = `${grad('mt-silver', [[0, '#eef2f6'], [.5, '#c3ccd9'], [1, '#eef2f6']])}
${grad('mt-gold', [[0, '#fff0b0'], [.5, '#f2c13c'], [1, '#fff0b0']])}
${grad('mt-legend', [[0, '#ff7e7e'], [.25, '#ffb57e'], [.5, '#ffe57e'], [.75, '#a8ffbe'], [1, '#88aeff']])}
<radialGradient id="mt-glow"><stop offset="0" stop-color="#ffc83c" stop-opacity=".55"/><stop offset="1" stop-color="#ffc83c" stop-opacity="0"/></radialGradient>
<filter id="mt-sh" x="-20%" y="-20%" width="150%" height="150%"><feDropShadow dx="1.2" dy="2" stdDeviation="0" flood-color="#000" flood-opacity=".2"/></filter>`;

const BADGE_STYLE = '.bdg-sh *{fill:rgba(0,0,0,.22)!important;stroke:rgba(0,0,0,.22)!important}';

// 文字宽度（画标签底、荧光笔下划线用）：用页面已加载的字体实测
let ctx2d;
const measure = (text, size, family = FONT) => {
  ctx2d ??= document.createElement('canvas').getContext('2d');
  ctx2d.font = `bold 100px ${family}`;
  return ctx2d.measureText(text).width * size / 100;
};

// 徽章本是独立的 <svg viewBox="0 0 100 100">；嵌套 svg 会让缎带文字的位置算错（getCTM 只算到最近的 svg），改成 <g> 平移缩放
const placeBadge = (a, x, y, size) => `<g filter="url(#mt-sh)">${badge(a)
  .replace(/^<svg[^>]*>/, `<g transform="translate(${x} ${y}) scale(${size / 100})">`)
  .replace(/<\/svg>\s*$/, '</g>')}</g>`;

// 二维码：L 级纠错（码点更少、更大），四周靠面板的白底做静区。
// 每个码点取整数像素、左上角对齐像素格，边缘清晰，朋友圈压缩后也好识别。right、bottom：右下角位置；size：最大边长
const qrCode = (url, right, bottom, size) => {
  const qr = qrcode(0, 'L');
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  const px = Math.floor(size * SCALE / n), side = px * n / SCALE; // 码点像素、实际边长
  const x = Math.round((right - side) * SCALE) / SCALE, y = Math.round((bottom - side) * SCALE) / SCALE;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  return `<path d="${d}" fill="${INK}" shape-rendering="crispEdges" transform="translate(${x} ${y}) scale(${px / SCALE})"/>`;
};

// 圆角标签（足迹分享、稀有度、+N）：x、y 为左上角，返回 [svg, 宽度]
const pill = (text, x, y, { h = 22, size = 13, fill = '#fff', pad = 8, r = h / 2 } = {}) => {
  const w = measure(text, size) + pad * 2;
  return [`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${INK}" stroke-width="1.5"/>
<text x="${x + w / 2}" y="${y + h / 2}" text-anchor="middle" dominant-baseline="central" font-size="${size}" font-weight="bold">${esc(text)}</text>`, w];
};

// 地图线宽与页面一致（页面上按屏幕像素：国界 2px、省界 1px，见 style.css）；1 SVG 单位 = 1 CSS 像素
const mapLines = s => {
  const u = v => v / s;
  return `.mt-map .line-country{stroke-width:${u(2)}}.mt-map .line-province{stroke-width:${u(1)}}.mt-map .inset-frame{stroke-width:${u(2)}}`
    + `.mt-map .inset .line-country{stroke-width:${u(1)}}.mt-map .inset .line-province{stroke-width:${u(.6)}}.mt-map .inset .sansha{stroke-width:${u(1.2)}}`;
};

// levels：标记数据；name：昵称（已清理，可为空）；url：分享链接。返回 PNG 的 blob URL（能下载时顺便下载）
export const momentsImage = async (levels, name, url) => {
  await document.fonts.load(`bold 16px 'CityEx Sans'`, '足迹分享的城市制霸图金银铜传说').catch(() => {});
  if (name) {
    // 昵称用完整版得意黑分块（与分享弹窗、查看模式一致）；量宽度、画字前确保用到的分块已下载
    await import('./fonts/name.css').catch(() => {});
    await document.fonts.load(`bold 16px 'CityEx Name'`, name).catch(() => {});
  }
  const { counts, score, visited } = tally(levels, units);
  const list = evaluate(levels);
  const counted = list.filter(a => !a.egg);
  const got = counted.filter(a => a.done).length;
  // 与查看模式相同：解锁的彩蛋排最前，其余按稀有度从高到低
  const done = list.filter(a => a.done).sort((a, b) => (b.egg - a.egg) || TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier));

  // ---------- 面板（固定高度，贴底；地图占上面剩下的空间） ----------
  const PW = W - M * 2, P = 18;           // 面板宽、内边距
  const L0 = M + P, R0 = W - M - P;       // 面板内容左右边
  const panelH = 300, top = H - M - panelH, bottom = top + panelH - P;
  const out = [];
  out.push(`<rect x="${M + 3}" y="${top + 5}" width="${PW}" height="${panelH}" rx="14" fill="rgba(0,0,0,.12)"/>
<rect x="${M}" y="${top}" width="${PW}" height="${panelH}" rx="14" fill="#fff" stroke="${INK}" stroke-width="2.5"/>`);

  // 第一行：「足迹分享」标签 + 标题（昵称带荧光笔下划线；没填昵称写「我」）
  let y = top + P;
  const [tag, tagW] = pill('足迹分享', L0, y + 2, { h: 24, fill: YELLOW });
  out.push(tag);
  const who = name || '我', whoFont = name ? NAME_FONT : FONT;
  const titleX = L0 + tagW + 10;
  const titleSize = Math.min(26, (R0 - titleX - 6) / (measure(who, 1, whoFont) + measure('的城市制霸图', 1)));
  const whoW = measure(who, titleSize, whoFont);
  const base = y + 22;
  out.push(`<rect x="${titleX}" y="${base - titleSize * .3}" width="${whoW + 4}" height="${titleSize * .4}" fill="${YELLOW}"/>
<text x="${titleX + 2}" y="${base}" font-size="${titleSize}" font-weight="bold"><tspan style="font-family:${whoFont}">${esc(who)}</tspan><tspan>的城市制霸图</tspan></text>`);

  // 第二行：分数、已去城市
  y = base + 48;
  out.push(`<text x="${L0}" y="${y}"><tspan font-size="44" font-weight="bold">${score}</tspan><tspan font-size="17" style="fill:${MUTED}"> 分</tspan></text>
<text x="${R0}" y="${y}" text-anchor="end" font-size="17" style="fill:${MUTED}">已去 <tspan font-size="21" font-weight="bold" style="fill:${INK}">${visited}</tspan> / ${units.length} 城</text>`);

  // 第三行：五个等级
  y += 32;
  const step = (R0 - L0) / 5;
  LEVELS.filter(l => l.value).forEach((l, i) => {
    const x = L0 + i * step;
    out.push(`<rect x="${x}" y="${y - 13}" width="15" height="15" rx="4" fill="${l.color}" stroke="${INK}" stroke-width="1.5"/>
<text x="${x + 21}" y="${y}" font-size="16">${l.name} <tspan font-size="18" font-weight="bold">${counts[l.value]}</tspan></text>`);
  });

  // 虚线，下面左边成就、右边二维码
  y += 16;
  out.push(`<path d="M${L0} ${y}H${R0}" stroke="${DIVIDER}" stroke-width="1.5" stroke-dasharray="5 4"/>`);
  const secTop = y + 14, qrSize = bottom - secTop;
  out.push(qrCode(url, R0, bottom, qrSize));

  // 奖杯 + 成就数
  y = secTop;
  out.push(`<circle cx="${L0 + 12}" cy="${y + 12}" r="16" fill="url(#mt-glow)"/>
<g transform="translate(${L0} ${y})" stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10v5a5 5 0 0 1-10 0z" fill="#ffd95e"/><path d="M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5M12 14v4M8 20h8" fill="none"/></g>
<text x="${L0 + 32}" y="${y + 21}" font-size="16">成就 <tspan font-size="28" font-weight="bold">${got}</tspan><tspan style="fill:${MUTED}"> / ${counted.length}</tspan></text>`);

  // 各稀有度数量
  y += 32;
  if (got) {
    let x = L0;
    for (const t of TIER_ORDER) {
      const n = counted.filter(a => a.done && a.tier === t).length;
      if (!n) continue;
      const [chip, w] = pill(`${TIERS[t]} ${n}`, x, y, { h: 22, size: 13, fill: TIER_FILL[t], pad: 7, r: 5 });
      out.push(chip);
      x += w + 6;
    }
  }

  // 徽章：略微叠放，最多 6 枚，其余写 +N
  y += 30;
  const bs = 42, bstep = bs - 6;
  const shown = done.slice(0, SHOW_BADGES);
  shown.forEach((a, i) => out.push(placeBadge(a, L0 + i * bstep, y, bs)));
  if (done.length > shown.length) out.push(pill(`+${done.length - shown.length}`, L0 + (shown.length - 1) * bstep + bs + 10, y + bs / 2 - 12, { h: 24 })[0]);

  // 二维码说明（左下，与二维码底边对齐）
  out.push(`<text x="${L0}" y="${bottom - 1}" font-size="15"><tspan font-weight="bold">长按识别二维码</tspan><tspan font-size="13" style="fill:${MUTED}">，查看完整制霸图</tspan></text>`);

  // ---------- 地图（左上角空白处写站名与网址） ----------
  const map = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  buildMap(map, { withLabels: false });
  if (hasFine()) setDetail(map, 'fine');
  for (const [code, level] of Object.entries(levels)) paint(map, code, level);
  const [, , vw, vh] = FULL_VIEW;
  const mapH = top - 14 - M, s = mapH / vh, mapX = (W - vw * s) / 2;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<style>${STYLE}${CARD_STYLE}${BADGE_STYLE}</style><defs>${DEFS}${BADGE_DEFS.match(/<defs>([\s\S]*)<\/defs>/)[1]}</defs>
<style>${mapLines(s)}</style>
<g class="mt-map" transform="translate(${mapX} ${M}) scale(${s})" style="--k:${1 / (s * SCALE)}">${map.innerHTML}</g>
<text x="${M + 4}" y="${M + 30}" font-size="30" font-weight="bold">城市制霸</text>
<text x="${M + 5}" y="${M + 50}" font-size="13" style="fill:${MUTED}">china.loveyou.moe</text>
${out.join('\n')}
</svg>`;

  return rasterize(svg, W, H, SCALE, '城市制霸-朋友圈.png', { frame: false });
};
