// 朋友圈分享图（只有中文版）：竖版 3:4（1080×1440）——昵称、全国地图、等级统计、已解锁的徽章、二维码。
// 二维码就是本人的分享链接（带全部标记和昵称），朋友在朋友圈长按「识别图中二维码」即进入查看模式。
// 网页不能直接发朋友圈（JS-SDK 要认证公众号和备案域名），只能生成图片，由用户保存后自己发。
// 点「生成朋友圈分享图」时才加载本模块与二维码库，首屏不受影响
import qrcode from 'qrcode-generator';
import { STYLE, rasterize } from './export.js';
import CARD_STYLE from './card.css?raw';
import { LEVELS, tally } from './levels.js';
import { buildMap, paint, setDetail, hasFine, units, FULL_VIEW } from './map.js';
import { evaluate } from './achievements.js';
import { BADGE_DEFS, badge } from './badges.js';
import { esc } from './dom.js';

const W = 540, H = 720, SCALE = 2; // SVG 单位；成图 1080×1440
const M = 30; // 左右上下留白
const INK = '#222', MUTED = '#6b665c';
const NAME_FONT = `'CityEx Name','CityEx Sans','PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif`;
const TIER_RANK = { legend: 3, gold: 2, silver: 1, bronze: 0 };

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
<text x="${x + 31}" y="${legendY}" font-size="15">${l.name} ${counts[l.value]}</text>`;
  }).join('');

  // 底部：左边成就与提示文字，右边二维码
  const top = legendY + 20, qrSize = 136, qrX = W - M - qrSize, qrY = H - M - qrSize;
  const badgeSize = 48, gap = 5, badgeY = top + 32;
  const badges = shown.map((a, i) => placeBadge(a, M + i * (badgeSize + gap), badgeY, badgeSize)).join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<style>${STYLE}${CARD_STYLE}${BADGE_STYLE}</style>${BADGE_DEFS.match(/<defs>[\s\S]*<\/defs>/)[0]}
${titleSvg}
<text x="${M + 1}" y="94" font-size="17" style="fill:${MUTED}">已去 ${visited} / ${units.length} 城 · ${score} 分</text>
<g transform="translate(${mapX} ${mapY}) scale(${s})" style="--k:${1 / (s * SCALE)}">${map.innerHTML}</g>
${legend}
<path d="M${M} ${top}H${W - M}" stroke="${INK}" stroke-opacity=".25" stroke-width="1.5" stroke-dasharray="5 5"/>
<text x="${M}" y="${top + 24}" font-size="16" font-weight="bold">成就 ${got.length} / ${list.length}</text>
${badges}
<text x="${M}" y="${H - M - 26}" font-size="20" font-weight="bold">长按识别二维码</text>
<text x="${M}" y="${H - M - 4}" font-size="14" style="fill:${MUTED}">查看我的完整制霸图 · china.loveyou.moe</text>
${qrBlock(url, qrX, qrY, qrSize)}
</svg>`;

  return rasterize(svg, W, H, SCALE, '城市制霸-朋友圈.png');
};
