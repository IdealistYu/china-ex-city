// 定位菜单：顶栏搜索框获得焦点时展开。无输入时为 一级省份（按大区分组）→ 二级城市；有输入时为搜索结果
import { levelOf } from './levels.js';
import { getLevel } from './store.js';
import { provinces, provinceByCode, units, unitsOf } from './map.js';
import { esc, narrowScreen } from './dom.js';
import { L, t } from './i18n.js';

const REGIONS = [
  [t('华北'), '1'], [t('东北'), '2'], [t('华东'), '3'], [t('中南'), '4'], [t('西南'), '5'], [t('西北'), '6'], [t('港澳台'), '78'],
];
const MAX_RESULTS = 30;

const color = code => levelOf(getLevel(code)).color;

// 搜索：中文名 / 简称，或拼音（全拼、首字母，如 shenzhen、sz）。得分越小越靠前：
// 中文完全匹配 0、中文包含 1、全拼完全匹配 2、全拼开头 3、首字母开头 4、全拼包含 5
const zhScore = (item, q) => {
  if (/[\u4e00-\u9fff]/.test(q)) {
    if (item.short === q || item.name === q) return 0;
    return item.name.includes(q) || item.short.includes(q) ? 1 : -1;
  }
  const a = q.toLowerCase().replace(/[\s']/g, '');
  if (!a || !/^[a-z]+$/.test(a)) return -1;
  if (item.py === a) return 2;
  if (item.py.startsWith(a)) return 3;
  if (item.pi.startsWith(a)) return 4;
  return item.py.includes(a) ? 5 : -1;
};
// 外文版：先按本语言的地名、别名匹配，再退回中文名与拼音（见语言包的 score）
const score = L ? (item, q) => L.score(item, q, zhScore) : zhScore;
const search = q => [
  ...units.map(u => ({ item: u, s: score(u, q) })),
  ...provinces.filter(p => !p.single).map(p => ({ item: { province: p.code, isProvince: true, name: p.name }, s: score(p, q) })),
].filter(h => h.s >= 0).sort((a, b) => a.s - b.s).map(h => h.item);

export const createLocator = ({ box, panel, onCity, onProvince, getActiveProvince }) => {
  const input = box.querySelector('input');
  const topbar = box.closest('#topbar');
  const body = panel.querySelector('.locator-body');
  let current = null; // 当前展开的省；null 为一级列表

  const progress = code => {
    const list = unitsOf(code);
    return `${list.filter(u => getLevel(u.code)).length}/${list.length}`;
  };

  const renderProvinces = () => {
    body.innerHTML = REGIONS.map(([name, digits]) => {
      const items = provinces.filter(p => digits.includes(p.code[0]));
      return `<section><h3>${name}</h3><div class="loc-grid">${items.map(p => p.single
        ? `<button data-city="${p.code}" style="--c:${color(p.code)}">${esc(p.short)}</button>`
        : `<button data-province="${p.code}">${esc(p.short)}<small>${progress(p.code)}</small></button>`).join('')}</div></section>`;
    }).join('');
  };

  const renderCities = code => {
    const p = provinceByCode.get(code);
    body.innerHTML = `<div class="loc-head">
        <button data-back aria-label="${esc(t('返回省份列表'))}">${esc(t('‹ 省份'))}</button>
        <b>${esc(p.name)}</b>
        <button data-view-province="${code}">${esc(t('查看全省'))}</button>
      </div>
      <div class="loc-grid">${unitsOf(code).map(u =>
        `<button data-city="${u.code}" style="--c:${color(u.code)}" title="${esc(u.name)}">${esc(u.short)}</button>`).join('')}</div>`;
  };

  const renderSearch = q => {
    const hits = search(q).slice(0, MAX_RESULTS);
    body.innerHTML = hits.length
      ? `<div class="loc-list">${hits.map(h => h.isProvince
        ? `<button data-province="${h.province}"><b>${esc(h.name)}</b><small>${esc(t('省份'))}</small></button>`
        : `<button data-city="${h.code}" style="--c:${color(h.code)}"><b>${esc(h.name)}</b><small>${esc(provinceByCode.get(h.province).short)}</small></button>`).join('')}</div>`
      : `<p class="loc-empty">${esc(t('没有找到，试试城市名、简称或拼音（如 shenzhen、sz）'))}</p>`;
  };

  const render = () => {
    const q = input.value.trim();
    if (q) renderSearch(q);
    else if (current) renderCities(current);
    else renderProvinces();
  };

  // 高度限制在可见区域内：窗口变矮时列表不能超出可见区域。
  // 触屏手机不跟键盘走：高度由 CSS 固定为屏幕的 30%（键盘之上还露出一截地图，点它关掉搜索），
  // 网页在键盘弹出前拿不到键盘高度，跟着算就免不了先撑满再缩回的抽动
  const phone = matchMedia('(max-width: 700px) and (pointer: coarse)');
  const fitHeight = () => {
    if (panel.hidden) return;
    if (phone.matches) { panel.style.maxHeight = ''; return; }
    const vv = window.visualViewport;
    const bottom = vv ? vv.offsetTop + vv.height : innerHeight;
    panel.style.maxHeight = `${Math.max(160, Math.min(640, bottom - panel.getBoundingClientRect().top - 8))}px`;
  };
  window.visualViewport?.addEventListener('resize', fitHeight);

  const open = () => {
    if (!panel.hidden) return;
    current = getActiveProvince(); // 在省视图打开时直接显示本省城市
    topbar.classList.add('searching'); // 窄屏时搜索框展开占满顶栏
    render();
    // 宽屏时对齐到搜索框下方，窄屏时由 CSS 撑满宽度
    panel.style.top = `${topbar.getBoundingClientRect().bottom - 8}px`;
    panel.style.left = narrowScreen.matches ? '' : `${box.getBoundingClientRect().left}px`;
    panel.hidden = false;
    fitHeight();
    box.classList.add('open');
    input.setAttribute('aria-expanded', 'true');
  };
  const close = () => {
    if (panel.hidden) return;
    panel.hidden = true;
    input.value = '';
    input.blur();
    topbar.classList.remove('searching');
    box.classList.remove('open');
    input.setAttribute('aria-expanded', 'false');
  };

  box.addEventListener('click', e => {
    e.stopPropagation();
    open();
    input.focus();
  });
  input.addEventListener('focus', open);
  input.addEventListener('input', () => { open(); render(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') body.querySelector('button[data-city], button[data-province]')?.click();
    if (e.key === 'ArrowDown') { // 方向键进入结果列表，之后用 Tab / 方向键在按钮间移动
      e.preventDefault();
      body.querySelector('button')?.focus();
    }
    if (e.key === 'Escape') {
      e.stopPropagation(); // 只关菜单，不要连带触发全局 Esc（返回全国）
      close();
    }
  });

  // 列表内方向键：在按钮之间按顺序移动；Esc 回到搜索框
  panel.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const buttons = [...body.querySelectorAll('button')];
    const i = buttons.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const next = i + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1);
    if (next < 0) input.focus();
    else buttons[Math.min(next, buttons.length - 1)].focus();
  });

  panel.addEventListener('click', e => {
    e.stopPropagation();
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-back')) {
      current = null;
      render();
    } else if (b.dataset.province) {
      current = b.dataset.province;
      input.value = '';
      render();
      if (b.matches(':focus-visible')) body.querySelector('button[data-city]')?.focus();
    } else if (b.dataset.viewProvince) {
      close();
      onProvince(b.dataset.viewProvince);
    } else if (b.dataset.city) {
      close();
      onCity(b.dataset.city);
    }
  });

  document.addEventListener('click', e => {
    if (!panel.hidden && !panel.contains(e.target) && !box.contains(e.target)) close();
  });

  return {
    close,
    isOpen: () => !panel.hidden,
    refresh: () => { if (!panel.hidden) render(); },
  };
};
