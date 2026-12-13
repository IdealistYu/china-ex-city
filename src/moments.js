// 朋友圈分享图（只有中文版）：竖版 3:4（1080×1440）——昵称、全国地图、等级统计、奖杯与成就数、各稀有度数量（同查看模式）、已解锁的徽章、二维码。
// 二维码就是本人的分享链接（带全部标记和昵称），朋友在朋友圈长按「识别图中二维码」即进入查看模式。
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
const M = 30; // 左右上下留白
const INK = '#222', MUTED = '#6b665c';
const NAME_FONT = `'CityEx Name','CityEx Sans','PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif`;
const TIER_RANK = { legend: 3, gold: 2, silver: 1, bronze: 0 };

const TIER_ORDER = ['legend', 'gold', 'silver', 'bronze'];

// 稀有度标签底色与奖杯（与查看模式 .va-tier、.va-cup 一致）
const TIER_FILL = { bronze: '#edb98a', silver: 'url(#mt-silver)', gold: 'url(#mt-gold)', legend: 'url(#mt-legend)' };
const grad = (id, stops) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">${
  stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const DEFS = `<defs>${grad('mt-silver', [[0, '#eef2f6'], [.5, '#c3ccd9'], [1, '#eef2f6']])}
${grad('mt-gold', [[0, '#fff0b0'], [.5, '#f2c13c'], [1, '#fff0b0']])}
${grad('mt-legend', [[0, '#ff7e7e'], [.25, '#ffb57e'], [.5, '#ffe57e'], [.75, '#a8ffbe'], [1, '#88aeff']])}
<radialGradient id="mt-glow"><stop offset="0" stop-color="#ffc83c" stop-opacity=".6"/><stop offset="1" stop-color="#ffc83c" stop-opacity="0"/></radialGradient></defs>`;
const cup = (x, y) => `<circle cx="${x + 12}" cy="${y + 11}" r="15" fill="url(#mt-glow)"/>
<g transform="translate(${x} ${y})" stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10v5a5 5 0 0 1-10 0z" fill="#ffd95e"/><path d="M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5M12 14v4M8 20h8" fill="none"/></g>`;

// 文字宽度（排稀有度标签用）：用页面已加载的字体实测
let ctx2d;
const measure = (text, size) => {
  ctx2d ??= document.createElement('canvas').getContext('2d');
  ctx2d.font = `bold 100px ${FONT}`;
  return ctx2d.measureText(text).width * size / 100;
};

// 成就一行：奖杯、成就数，后面接各稀有度数量的小标签（金 2、银 8 …）
const achievementRow = (got, total, x, y) => {
  // 同查看模式：解锁数大号加黑，「/ 50」浅色
  let out = `${cup(x, y - 19)}<text x="${x + 30}" y="${y}" font-size="16">成就 <tspan font-size="26" font-weight="bold">${got.length}</tspan><tspan style="fill:${MUTED}"> / ${total}</tspan></text>`;
  let cx = x + 30 + measure('成就 ', 16) + measure(String(got.length), 26) + measure(` / ${total}`, 16) + 10;
  for (const t of TIER_ORDER) {
    const n = got.filter(a => a.tier === t).length;
    if (!n) continue;
    const text = `${TIERS[t]} ${n}`, w = measure(text, 12) + 12;
    out += `<rect x="${cx}" y="${y - 15}" width="${w}" height="20" rx="5" fill="${TIER_FILL[t]}" stroke="${INK}" stroke-width="1.5"/>
<text x="${cx + w / 2}" y="${y - 5}" text-anchor="middle" dominant-baseline="central" font-size="12" font-weight="bold">${text}</text>`;
    cx += w + 5;
  }
  return out;
};

const BADGE_STYLE = '.bdg-sh *{fill:rgba(0,0,0,.22)!important;stroke:rgba(0,0,0,.22)!important}';

// 徽章本是独立的 <svg viewBox="0 0 100 100">；嵌套 svg 会让缎带文字的位置算错（getCTM 只算到最近的 svg），改成 <g> 平移缩放
const placeBadge = (a, x, y, size) => badge(a)
  .replace(/^<svg[^>]*>/, `<g transform="translate(${x} ${y}) scale(${size / 100})">`)
  .replace(/<\/svg>\s*$/, '</g>');

// 二维码：白底圆角框，码本身四周留 2 个模块的空白（框内的白底也算静区）
const qrBlock = (url, x, y, size) => {
  const qr = qrcode(0, 'L'); // 自动选版本；L 级纠错，码点更少、更大，网页上的图片不怕污损
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  const inset = 6, quiet = 2;
  const m = (size - inset * 2) / (n + quiet * 2);
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  const ox = x + inset + quiet * m, oy = y + inset + quiet * m;
  return `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="10" fill="#fff" stroke="${INK}" stroke-width="2.5"/>
<path d="${d}" fill="${INK}" shape-rendering="crispEdges" transform="translate(${ox} ${oy}) scale(${m})"/>`;
};

// levels：标记数据；name：昵称（已清理，可为空）；url：分享链接。返回 PNG 的 blob URL（能下载时顺便下载）
export const momentsImage = async (levels, name, url) => {
  if (name) {
    // 昵称用完整版得意黑分块（与分享弹窗、查看模式一致）；画字前确保用到的分块已下载
    await import('./fonts/name.css').catch(() => {});
    await document.fonts.load(`bold 16px 'CityEx Name'`, name).catch(() => {});
  }
  const { counts, score, visited } = tally(levels, units);
  const list = evaluate(levels).filter(a => !a.egg);
  const got = list.filter(a => a.done);
  // 展示稀有度最高的 6 枚（同稀有度按成就表顺序）
  const shown = got.map((a, i) => [a, i]).sort(([a, i], [b, j]) => TIER_RANK[b.tier] - TIER_RANK[a.tier] || i - j).slice(0, 6).map(([a]) => a);

  // 标题：昵称长时缩小字号（汉字按一个字号宽估算，宁小勿出界）
  const title = name ? `${name}的城市制霸图` : '我的城市制霸图';
  const titleSize = Math.min(34, Math.floor((W - M * 2) / [...title].length));
  const titleSvg = name
    ? `<text x="${M}" y="64" font-size="${titleSize}" font-weight="bold"><tspan style="font-family:${NAME_FONT}">${esc(name)}</tspan>的城市制霸图</text>`
    : `<text x="${M}" y="64" font-size="${titleSize}" font-weight="bold">${title}</text>`;

  // 地图：无城市名，精细版已加载就用精细版
  const map = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  buildMap(map, { withLabels: false });
  if (hasFine()) setDetail(map, 'fine');
  for (const [code, level] of Object.entries(levels)) paint(map, code, level);
  const [, , vw, vh] = FULL_VIEW;
  const mapW = 420, s = mapW / vw, mapX = (W - mapW) / 2, mapY = 104;
  const mapBottom = mapY + vh * s;

  // 等级图例一行五项
  const legendY = mapBottom + 30, step = (W - M * 2) / 5;
  const legend = LEVELS.filter(l => l.value).map((l, i) => {
    const x = M + i * step;
    return `<rect x="${x}" y="${legendY - 13}" width="24" height="15" rx="3" fill="${l.color}" stroke="${INK}" stroke-width="1.2"/>
<text x="${x + 31}" y="${legendY}" font-size="15">${l.name} <tspan font-size="19" font-weight="bold">${counts[l.value]}</tspan></text>`;
  }).join('');

  // 底部：左边成就与提示文字，右边二维码
  const top = legendY + 20, qrSize = 136, qrX = W - M - qrSize, qrY = H - M - qrSize;
  const badgeSize = 48, gap = 5, badgeY = top + 38;
  const badges = shown.map((a, i) => placeBadge(a, M + i * (badgeSize + gap), badgeY, badgeSize)).join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<style>${STYLE}${CARD_STYLE}${BADGE_STYLE}</style>${BADGE_DEFS.match(/<defs>[\s\S]*<\/defs>/)[0]}${DEFS}
${titleSvg}
<text x="${M + 1}" y="96" font-size="17" style="fill:${MUTED}">已去 <tspan font-size="22" font-weight="bold" style="fill:${INK}">${visited}</tspan> / ${units.length} 城 · <tspan font-size="22" font-weight="bold" style="fill:${INK}">${score}</tspan> 分</text>
<g transform="translate(${mapX} ${mapY}) scale(${s})" style="--k:${1 / (s * SCALE)}">${map.innerHTML}</g>
${legend}
<path d="M${M} ${top}H${W - M}" stroke="${INK}" stroke-opacity=".25" stroke-width="1.5" stroke-dasharray="5 5"/>
${achievementRow(got, list.length, M, top + 26)}
${badges}
<text x="${M}" y="${H - M - 26}" font-size="20" font-weight="bold">长按识别二维码</text>
<text x="${M}" y="${H - M - 4}" font-size="14" style="fill:${MUTED}">查看我的完整制霸图 · china.loveyou.moe</text>
${qrBlock(url, qrX, qrY, qrSize)}
</svg>`;

  return rasterize(svg, W, H, SCALE, '城市制霸-朋友圈.png');
};
