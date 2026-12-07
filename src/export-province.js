// 单省导出图：1080×1440（3:4 竖图），标题"XX制霸"、点亮率、带城市名的地图、全制霸印章、竖版全国位置小图
import { LEVELS, tally } from './levels.js';
import { units as allUnits, unitByCode, provinceByCode, unitsOf, loadFine, insetTitleLines } from './map.js';
import mapData from './map-data.json';
import { rasterize, FONT, FAMILY } from './export.js';
import { esc } from './dom.js';
import { layoutLabels, leaderEnd } from './label-layout.js';
import { L, t } from './i18n.js';

const W = 1080, H = 1440, PAD = 64, SCALE = 2;
const INK = '#222', MUTED = '#6b665c', BG = '#f3efe6', PAPER = '#fbf9f4';
const SANSHA = '460300';
const MAP = { x: PAD, y: 330, w: W - PAD * 2, h: 900 };
const STAMP = { w: 84, h: 200 };
// 印章文字（竖排，每项一行）；外文版由语言包提供
// 印章文字：竖排三个字。外文版可以改字数、字号，attrs 可加额外属性（如英文沿长边横写：旋转 -90°）
const STAMP_TEXT = L?.exportImage?.stamp ?? { lines: ['全', '制', '霸'], size: 48, gap: 52 };
const MINI_H = 250;

// 统计行里突出显示的数字
const big = v => `<tspan fill="${INK}" font-size="46">${v}</tspan>`;

const colorOf = Object.fromEntries(LEVELS.map(l => [l.value, l.value ? l.color : '#fff']));

// ---------- 城市名布局（算法见 label-layout.js） ----------
// 视图：省份外框居中，四周留白；k 为输出像素 / 地图单位
const viewOf = prov => {
  const [bx0, by0, bx1, by1] = prov.bbox;
  const bw = bx1 - bx0, bh = by1 - by0;
  const k = Math.min(MAP.w * 0.86 / bw, MAP.h * 0.86 / bh);
  const vw = MAP.w / k, vh = MAP.h / k;
  return { bw, bh, k, vw, vh, vx: bx0 + bw / 2 - vw / 2, vy: by0 + bh / 2 - vh / 2 };
};

const layoutFor = (code, fine) => {
  const units = unitsOf(code).filter(u => u.d); // 三沙不在主图上
  const view = viewOf(provinceByCode.get(code));
  const base = Math.max(22, Math.min(34, Math.sqrt((view.bw * view.bh * view.k * view.k) / units.length) * 0.16)) * (L?.layout?.exportScale ?? 1);
  return {
    view,
    ...layoutLabels({
      units, pathOf: c => fine.units[c], view, base,
      bounds: { x0: 8, y0: 8, x1: MAP.w - 8, y1: MAP.h - 8 },
      ...(L?.layout?.exportScales && { scales: L.layout.exportScales }),
      measure: L?.layout?.measure,
    }),
  };
};

// 供测试检查：某省导出图的城市名布局
export const provinceLabelReport = async code => {
  const { labels, missing } = layoutFor(code, await loadFine());
  return { labels: labels.map(({ u, x, y, s, leader }) => ({ code: u.code, short: u.short, x, y, s, leader: !!leader })), missing };
};

// ---------- 生成 SVG ----------
const buildSvg = (code, levels, fine) => {
  const prov = provinceByCode.get(code);
  const all = unitsOf(code);
  const units = all.filter(u => u.d); // 三沙不在主图上
  const sum = tally(levels, all);
  const full = sum.visited === sum.total;
  const pct = Math.round(sum.visited / sum.total * 100);

  const { view: { k, vw, vh, vx, vy }, labels } = layoutFor(code, fine);

  const others = allUnits.filter(u => u.province !== code && u.d);
  const mapSvg = `
<svg x="${MAP.x}" y="${MAP.y}" width="${MAP.w}" height="${MAP.h}" viewBox="${vx} ${vy} ${vw} ${vh}">
  <g fill="#f5f2eb" stroke="#e7e2d7" stroke-width="${1 / k}">${others.map(u => `<path d="${fine.units[u.code]}"/>`).join('')}</g>
  <g transform="translate(${4 / k} ${6 / k})" fill="rgba(0,0,0,.13)">${units.map(u => `<path d="${fine.units[u.code]}"/>`).join('')}</g>
  <g stroke="#cfc8b8" stroke-width="${1.4 / k}" stroke-linejoin="round">
    ${units.map(u => `<path d="${fine.units[u.code]}" fill="${colorOf[levels[u.code] ?? 0]}"/>`).join('')}
  </g>
  <path d="${fine.lines.province}" fill="none" stroke="${INK}" stroke-width="${2.4 / k}" stroke-linejoin="round"/>
  <path d="${fine.lines.country}" fill="none" stroke="${INK}" stroke-width="${3.2 / k}" stroke-linejoin="round"/>
</svg>`;

  const leaders = labels.filter(l => l.leader).map(l => {
    const [ax, ay] = l.leader, [ex, ey] = leaderEnd(l);
    return `<line x1="${MAP.x + ax}" y1="${MAP.y + ay}" x2="${MAP.x + ex}" y2="${MAP.y + ey}" stroke="${INK}" stroke-width="2"/>
<circle cx="${MAP.x + ax}" cy="${MAP.y + ay}" r="5" fill="#fff" stroke="${INK}" stroke-width="2.5"/>`;
  }).join('');
  const labelSvg = leaders + labels.map(({ u, x, y, s }) => `<text x="${MAP.x + x}" y="${MAP.y + y}" font-size="${s}" text-anchor="middle" dominant-baseline="central"
  stroke="rgba(255,255,255,.85)" stroke-width="${s * 0.22}" stroke-linejoin="round" paint-order="stroke">${esc(u.short)}</text>`).join('');

  // 竖版全国位置小图：国界轮廓 + 九段线，当前省涂黑
  const mini = `
<g id="mini">
  <svg id="mini-svg" height="${MINI_H}" viewBox="0 0 1000 1300" overflow="visible">
    <path d="${mapData.outline}" fill="#fff" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/>
    ${units.map(u => `<path d="${u.d}" fill="${INK}" stroke="${INK}" stroke-width="4"/>`).join('')}
    <path d="${mapData.jd}" fill="${INK}" stroke="${INK}" stroke-width="14" stroke-linecap="round"/>
  </svg>
</g>`;

  const header = `
<rect id="tag-bg" x="${PAD}" y="${PAD}" width="132" height="44" rx="10" fill="${INK}"/>
<text id="tag" x="${PAD + 66}" y="${PAD + 23}" font-size="26" fill="#fff" text-anchor="middle" dominant-baseline="central">${esc(t('城市制霸'))}</text>
<text id="title" x="${PAD - 4}" y="${PAD + 150}" font-size="92">${esc(t('{0}制霸', prov.short))}</text>
<text id="stats" x="${PAD}" y="${PAD + 222}" font-size="38" fill="${MUTED}">${t('{0} / {1} 城 · {2} 分 · 点亮 {3}', big(sum.visited), sum.total, sum.score, big(`${pct}%`))}</text>`;

  // 竖排长方形印章：全 / 制 / 霸（全省点亮时显示，位置在渲染后按标题宽度确定）
  const stamp = full ? `
<g id="stamp">
  <rect x="${-STAMP.w / 2}" y="${-STAMP.h / 2}" width="${STAMP.w}" height="${STAMP.h}" rx="12" fill="#FF7E7E" stroke="${INK}" stroke-width="6"/>
  <rect x="${-STAMP.w / 2 + 9}" y="${-STAMP.h / 2 + 9}" width="${STAMP.w - 18}" height="${STAMP.h - 18}" rx="6" fill="none" stroke="${INK}" stroke-width="2.5" stroke-dasharray="6 7"/>
  ${STAMP_TEXT.lines.map((c, i, a) => `<text y="${(i - (a.length - 1) / 2) * STAMP_TEXT.gap}" font-size="${STAMP_TEXT.size}"${STAMP_TEXT.attrs ?? ''} text-anchor="middle" dominant-baseline="central">${esc(c)}</text>`).join('')}
</g>` : '';

  // 海南：三沙在海南岛地图范围之外，右下角放南海诸岛插图
  let sansha = '';
  if (all.some(u => u.code === SANSHA)) {
    const [ix, iy, iw, ih] = mapData.inset.box;
    const BW = 190, BH = BW * ih / iw;
    const X = MAP.x + MAP.w - BW - 24, Y = MAP.y + MAP.h - BH - 24;
    const c = colorOf[levels[SANSHA] ?? 0];
    // 地图按圆角裁剪，边框最后画：否则左上角的陆地会盖住边框内侧一半，看起来粗细不一
    sansha = `
<g transform="translate(${X} ${Y})">
  <clipPath id="sansha-clip"><rect width="${BW}" height="${BH}" rx="14"/></clipPath>
  <rect width="${BW}" height="${BH}" rx="14" fill="${PAPER}"/>
  <g clip-path="url(#sansha-clip)"><svg width="${BW}" height="${BH}" viewBox="${ix} ${iy} ${iw} ${ih}">
    ${mapData.inset.units.map(u => (u.code === SANSHA
    ? `<path d="${u.d}" fill="${c}" stroke="${INK}" stroke-width="1.2"/>`
    : `<path d="${u.d}" fill="#f5f2eb" stroke="#e7e2d7" stroke-width="0.4"/>`)).join('')}
    <path d="${mapData.inset.jd}" fill="${INK}" stroke="${INK}" stroke-width="0.6"/>
  </svg></g>
  <rect width="${BW}" height="${BH}" rx="14" fill="none" stroke="${INK}" stroke-width="3"/>
  <rect x="${BW / 2 - 36}" y="${BH * 0.52}" width="72" height="34" rx="8" fill="${c}" stroke="${INK}" stroke-width="2.5"/>
  <text x="${BW / 2}" y="${BH * 0.52 + 17}" font-size="24" text-anchor="middle" dominant-baseline="central">${esc(unitByCode.get(SANSHA).short)}</text>
  ${insetTitleLines().map((line, i, a) => /* 每行单独一个 text：导出时文字由 canvas 重画，同一 text 里的 tspan 会连成一行 */
    `<text x="${BW - 10}" y="${BH - 10 - (a.length - 1 - i) * 18}" font-size="16" text-anchor="end" fill="${MUTED}">${esc(line)}</text>`).join('')}
</g>`;
  }

  const levelsShown = LEVELS.filter(l => l.value);
  const LW = (W - PAD * 2) / levelsShown.length;
  const legend = levelsShown.map((l, i) => `
<g transform="translate(${PAD + i * LW} ${MAP.y + MAP.h + 58})">
  <rect width="34" height="34" rx="8" fill="${l.color}" stroke="${INK}" stroke-width="3"/>
  <text class="fit" data-max="${LW - 56}" x="46" y="18" font-size="30" dominant-baseline="central">${esc(l.name)} ${sum.counts[l.value]}</text>
</g>`).join('');

  // 文字默认颜色写在根元素上（作为可继承的默认值）；写进 CSS 会压过各元素自己的 fill（如黑底白字的标签）
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="${INK}">
  <style>text{font-family:${FONT}}</style>
  <rect width="${W}" height="${H}" fill="${BG}"/>
  ${header}
  ${mini}
  <clipPath id="card"><rect x="${MAP.x}" y="${MAP.y}" width="${MAP.w}" height="${MAP.h}" rx="26"/></clipPath>
  <rect x="${MAP.x}" y="${MAP.y}" width="${MAP.w}" height="${MAP.h}" rx="26" fill="${PAPER}"/>
  <g clip-path="url(#card)">${mapSvg}${labelSvg}</g>
  <rect x="${MAP.x}" y="${MAP.y}" width="${MAP.w}" height="${MAP.h}" rx="26" fill="none" stroke="${INK}" stroke-width="5"/>
  ${sansha}
  ${stamp}
  ${legend}
</svg>`;
};

// 需要实际尺寸的部分（印章跟在标题后面、小图按轮廓实际范围裁切）放进页面里量一下再定位
const finalize = svgText => {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-99999px;top:0;visibility:hidden;pointer-events:none';
  host.innerHTML = svgText;
  document.body.append(host);
  try {
    const svg = host.firstElementChild;
    const q = id => svg.querySelector(`#${id}`);
    const stamp = q('stamp');
    // 外文版文字长短不一：放不下的缩小字号，标签底色随文字加宽（中文版都放得下，不受影响）
    for (const el of svg.querySelectorAll('.fit')) {
      const w = el.getBBox().width, max = +el.dataset.max;
      if (w > max) el.setAttribute('font-size', parseFloat(el.getAttribute('font-size')) * max / w);
    }
    const tag = q('tag').getBBox().width + 36;
    if (tag > 132) {
      q('tag-bg').setAttribute('width', tag);
      q('tag').setAttribute('x', PAD + tag / 2);
    }
    const mini = q('mini-svg');
    const b = mini.getBBox();
    const pad = 12;
    mini.setAttribute('viewBox', `${b.x - pad} ${b.y - pad} ${b.width + pad * 2} ${b.height + pad * 2}`);
    const w = MINI_H * (b.width + pad * 2) / (b.height + pad * 2);
    mini.setAttribute('width', w);
    q('mini').setAttribute('transform', `translate(${W - PAD - w} ${PAD - 8})`);
    // 标题与统计行不能伸进右侧的小图（外文省名可能很长）：留出印章的位置后仍放不下就缩小（中文版都放得下）
    const limit = W - PAD - w - 24 - (stamp ? STAMP.w + 36 : 0);
    for (const id of ['title', 'stats']) {
      const el = q(id), r = el.getBBox();
      if (r.x + r.width <= limit) continue;
      const k = (limit - r.x) / r.width;
      for (const n of [el, ...el.querySelectorAll('tspan')]) n.setAttribute('font-size', parseFloat(n.getAttribute('font-size')) * k);
    }
    if (stamp) {
      const right = id => { const r = q(id).getBBox(); return r.x + r.width; };
      const cx = Math.max(right('title'), right('stats')) + STAMP.w / 2 + 36;
      stamp.setAttribute('transform', `translate(${cx} ${PAD + 130}) rotate(-8)`);
    }
    return svg.outerHTML;
  } finally {
    host.remove();
  }
};

export const exportProvinceImage = async (code, levels) => {
  const fine = await loadFine();
  const prov = provinceByCode.get(code);
  await document.fonts.load(`92px '${FAMILY}'`, t('{0}制霸', prov.short) + STAMP_TEXT.lines.join(''));
  const text = finalize(buildSvg(code, levels, fine));
  return rasterize(text, W, H, SCALE, t('城市制霸-{0}.png', prov.short));
};
