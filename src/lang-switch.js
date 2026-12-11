// 语言切换：顶栏地球按钮 → 下拉菜单。菜单项是普通链接（不开 JS 也能用、搜索引擎能读到），
// 这里只负责开合、定位，以及点击时带上当前网址的 hash（省份、分享链接、成就页切换语言后仍在原处）
import { $ } from './dom.js';
import { LANGUAGES } from '../i18n/languages.js';

const button = $('#lang');
const menu = $('#lang-menu');

const place = () => {
  const r = button.getBoundingClientRect();
  menu.style.top = `${r.bottom + 6}px`;
  menu.style.right = `${Math.max(8, innerWidth - r.right)}px`;
};

const open = () => {
  place();
  menu.hidden = false;
  button.setAttribute('aria-expanded', 'true');
};
const close = (focus = false) => {
  if (menu.hidden) return;
  menu.hidden = true;
  button.setAttribute('aria-expanded', 'false');
  if (focus) button.focus();
};

button.addEventListener('click', e => {
  e.stopPropagation();
  if (menu.hidden) {
    open();
    if (e.detail === 0) menu.querySelector('[aria-current]')?.focus(); // 键盘打开时焦点进菜单
  } else close();
});
// 点菜单以外任何地方都关。地图、搜索框等会在冒泡阶段 stopPropagation，所以在捕获阶段听 pointerdown
// （拖地图也算）；按钮本身交给上面的 click 开合，这里跳过，否则会先关再被重新打开。
// 与搜索菜单一致：点在地图上的这一下只关菜单，不选城市 / 省份（其他按钮照常生效）
const map = $('#map');
let swallow = false;
document.addEventListener('pointerdown', e => {
  swallow = !menu.hidden && map.contains(e.target);
  if (!menu.contains(e.target) && !button.contains(e.target)) close();
}, true);
document.addEventListener('click', e => {
  if (!swallow || e.detail === 0) return; // detail 为 0 是键盘触发的 click，不拦
  swallow = false;
  e.stopImmediatePropagation();
}, true);
// 键盘 Tab 离开菜单时也关
menu.addEventListener('focusout', e => {
  if (!menu.contains(e.relatedTarget) && e.relatedTarget !== button) close();
});
addEventListener('resize', () => close());
// 菜单开着时 Esc 只关菜单，不触发地图的"返回全国"（焦点可能在按钮上，所以在捕获阶段拦截）
addEventListener('keydown', e => {
  if (e.key !== 'Escape' || menu.hidden) return;
  e.stopPropagation();
  close(true);
}, true);
menu.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const links = [...menu.querySelectorAll('a')];
    const i = links.indexOf(document.activeElement);
    links[(i + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length].focus();
  }
});
menu.addEventListener('click', e => {
  const a = e.target.closest('a');
  if (!a || a.hasAttribute('aria-current')) return close();
  remember(); // 用户亲手选过语言，以后不再提示
  if (location.hash) a.hash = location.hash;
});

// ---------- 语言提示：浏览器首选语言是站内另一种语言时，顶栏下方提示一次（不自动跳转，免得影响收录与误跳） ----------
// 提示文字用用户自己的语言写（当前页面的字体子集没有这些字，用系统字体）；关掉或用菜单换过语言后不再出现
const HINT_KEY = 'china-ex-city:lang-hint';
const HINTS = Object.fromEntries(LANGUAGES.map(l => [l.code, { text: l.hint[0], go: l.hint[1], close: l.hint[2] }]));
function remember() {
  try { localStorage.setItem(HINT_KEY, '1'); } catch { /* 无痕模式等存不了就算了 */ }
}
const preferred = () => {
  for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const code = String(tag).toLowerCase().split('-')[0];
    if (HINTS[code]) return code;
  }
  return 'en'; // 浏览器语言都不在站内（法语、德语等）：英文最通用
};
const showHint = () => {
  try { if (localStorage.getItem(HINT_KEY)) return; } catch { return; }
  const want = preferred();
  const current = menu.querySelector('[aria-current]')?.getAttribute('hreflang').split('-')[0];
  const link = want && want !== current && menu.querySelector(`a[hreflang^="${want}"]`);
  if (!link) return;
  const h = HINTS[want];
  const bar = document.createElement('div');
  bar.id = 'lang-hint';
  bar.lang = link.getAttribute('hreflang');
  bar.setAttribute('role', 'note');
  bar.innerHTML = `<span></span><a></a><button type="button">×</button>`;
  bar.querySelector('span').textContent = h.text;
  const go = bar.querySelector('a');
  go.textContent = `${h.go} →`;
  go.href = link.getAttribute('href');
  go.hreflang = bar.lang;
  go.addEventListener('click', () => { remember(); if (location.hash) go.hash = location.hash; });
  const x = bar.querySelector('button');
  x.setAttribute('aria-label', h.close);
  x.title = h.close;
  x.addEventListener('click', () => { remember(); bar.remove(); });
  document.body.append(bar);
};
// 随首屏一起出现（浮在地图上，不占位置、不引起布局偏移）。晚出现的话，它会成为「最大内容绘制」、拖慢 LCP
showHint();
