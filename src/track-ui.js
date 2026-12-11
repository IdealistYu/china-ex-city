// 足迹导入的界面（按需加载）：分析进度、预览列表、判定标准（三档 + 游玩 / 出差 + 自定义参数）、「本站如何处理你的数据」说明。
// 计算在后台线程（track/worker.js），这里只管界面。判定规则与参数定义见 track/rules.js。
//
// 用户在预览里手动改的等级（overrides）优先：切换标准、改参数、重新分析都不会覆盖。
// 参数存在 localStorage 的 china-ex-city:track-params（{ zh: {...}, intl: {...} }，中文版与外文版等级含义不同，各存一份），下次导入沿用
import { LEVELS, levelOf } from './levels.js';
import { units, unitByCode, provinceByCode, loadFine } from './map.js';
import { L, t, num } from './i18n.js';
import { esc } from './dom.js';
import { PARAMS, PRESETS, PRESET_NAMES, defaults, sanitizeParams, presetOf, classify } from './track/rules.js';

const SCHEME = L ? 'intl' : 'zh';
const STORE = 'china-ex-city:track-params';
const name = v => levelOf(v).name;
const order = new Map(units.map((u, i) => [u.code, i]));

// ---------- 参数 ----------
const loadParams = () => {
  try {
    return sanitizeParams(SCHEME, JSON.parse(localStorage.getItem(STORE))?.[SCHEME]);
  } catch {
    return defaults(SCHEME);
  }
};
let params = loadParams();
const saveParams = () => {
  try {
    const all = JSON.parse(localStorage.getItem(STORE) || '{}') || {};
    all[SCHEME] = params;
    localStorage.setItem(STORE, JSON.stringify(all));
  } catch { /* 隐私模式等写不进去：本次照常可用 */ }
};
const isAnalyze = k => PARAMS[k][4] === 'analyze';
const analyzeParams = p => Object.fromEntries(Object.entries(p).filter(([k]) => isAnalyze(k)));
const sameAnalyze = (a, b) => JSON.stringify(analyzeParams(a)) === JSON.stringify(analyzeParams(b));

// ---------- 格式 ----------
const fmtMin = m => (m < 60 ? t('{0} 分钟', m) : t('{0} 小时', num(Math.round(m / 6) / 10)));
const fmtDate = s => new Date((s + 8 * 3600) * 1000).toISOString().slice(0, 10);
const fmtHour = h => `${String(h % 24).padStart(2, '0')}:00`;

// ---------- 后台线程 ----------
let worker = null, workerReady = null;
const getWorker = () => {
  if (!worker) {
    const w = worker = new Worker(new URL('./track/worker.js', import.meta.url), { type: 'module' });
    workerReady = loadFine().then(fine => w.postMessage({ type: 'init', fine: { proj: fine.proj, units: fine.units } }));
  }
  return worker;
};
// 线程脚本或地图数据没能加载（多半是网站刚更新、旧页面去取已不存在的旧文件）：标上 stale，提示刷新页面
const stale = () => Object.assign(new Error('stale'), { stale: true });
const failText = err => (err?.stale ? t('网站刚更新过，请刷新页面后重试') : t('读取失败：{0}', err?.message ?? err));
const call = (msg, onProgress) => new Promise((resolve, reject) => {
  const w = getWorker();
  w.onmessage = ({ data }) => {
    if (data.type === 'progress') onProgress?.(data);
    else if (data.type === 'result') resolve(data);
    else reject(new Error(data.message));
  };
  // 线程里未捕获的错误带 message；脚本加载失败的是不带 message 的普通 Event。出错的线程丢掉，下次重新建
  w.onerror = e => {
    e.preventDefault();
    if (worker === w) { w.terminate(); worker = null; }
    reject(e.message ? new Error(e.message) : stale());
  };
  workerReady.then(() => w.postMessage(msg), () => {
    if (worker === w) { w.terminate(); worker = null; }
    reject(stale());
  });
});

// ---------- 状态 ----------
let ui = null;          // backup-ui.js 传来的：{ dialog, step, error, ready, help }
let job = 0;            // 每次开始、取消都加一：过时的结果直接丢掉
let result = null;      // { cities, stats, files }
let analyzedWith = null;
let levels = new Map(); // 按当前标准算出的等级
let overrides = new Map();
let root = null;
let rowOrder = [];      // 列表顺序：只在判定结果变化时重排，手动改等级时位置不动
let tier = null;        // 只看某一档（点等级统计切换），null 为全部

// 关闭导入框、重新选文件时：停掉后台线程，释放读进内存的轨迹
export const cancel = () => {
  job++;
  stopWaiting();
  worker?.terminate();
  worker = null;
  result = null;
};

const fileError = f => ({
  xml: t('这个 XML 文件不是 GPX、KML 或 TCX 轨迹'),
  'json-unknown': t('JSON 文件里没有认得的位置记录'),
  'json-bad': t('JSON 文件损坏或不完整'),
  'fit-bad': t('FIT 文件损坏'),
  'zip-encrypted': t('压缩包有密码，请先解压'),
  'zip-method': t('压缩包用了不支持的压缩方式，请先解压'),
  'zip-nothing': t('压缩包里没有认得的轨迹文件'),
  binary: t('无法识别的文件格式'),
  'csv-columns': t('找不到经纬度所在的列'),
  empty: t('文件是空的'),
  'no-points': t('没有读到轨迹点'),
  zip: t('压缩包损坏或格式不支持'),
  'fwss-empty': t('压缩包里没有世界迷雾的数据'),
}[f.error] ?? t('读取失败：{0}', f.detail || f.error));

// 进度条延迟出现：小文件一般不到这么久就分析完，直接进预览，不让进度条一闪而过
const BUSY_DELAY = 400;
let busyTimer = 0;
const stopWaiting = () => {
  clearTimeout(busyTimer);
  ui?.dialog.classList.remove('waiting');
  ui?.dialog.removeAttribute('aria-busy');
};

export const start = async (files, handlers) => {
  cancel();
  ui = handlers;
  const my = job;
  overrides = new Map();
  // 等待期间留在选文件这一步，只把指针换成「处理中」
  ui.dialog.classList.add('waiting');
  ui.dialog.setAttribute('aria-busy', 'true');
  busyTimer = setTimeout(() => { if (my === job) ui.step('busy'); }, BUSY_DELAY);
  const text = ui.dialog.querySelector('.busy-text'), bar = ui.dialog.querySelector('.bar i');
  const show = (msg, r) => { text.textContent = msg; bar.style.width = `${Math.round(r * 100)}%`; };
  show(t('正在读取…'), 0);
  try {
    const res = await call({ type: 'files', files, params }, d => {
      if (my !== job) return;
      if (d.phase === 'read') show(t('正在读取 {0}…', d.name), d.ratio * 0.85);
      else show(t('正在分析…'), 0.85 + d.ratio * 0.15);
    });
    if (my !== job) return;
    stopWaiting();
    analyzedWith = { ...params };
    result = res;
    if (!res.cities.length) {
      const errs = res.files.filter(f => f.error);
      return ui.error(errs.length ? errs.map(f => `${f.name}：${fileError(f)}`).join('\n') : t('没有找到中国境内的足迹'));
    }
    build();
    ui.step('preview');
    ui.ready(finalLevels, () => t('已导入 {0} 个城市', Object.keys(finalLevels()).length));
  } catch (err) {
    if (my === job) {
      stopWaiting();
      ui.error(failText(err));
    }
  }
};

const finalLevels = () => {
  const out = {};
  for (const [code, v] of levels) out[code] = v.level;
  for (const [code, lv] of overrides) out[code] = lv;
  for (const code of Object.keys(out)) if (!out[code]) delete out[code];
  return out;
};

// 改了需要重新分析的参数：停一下再算（连续输入时不重复分析）
let timer = 0;
const reanalyze = () => {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    if (!result || sameAnalyze(params, analyzedWith)) return refresh();
    const my = job;
    root.classList.add('working');
    root.setAttribute('aria-busy', 'true');
    try {
      const res = await call({ type: 'analyze', params });
      if (my !== job) return;
      result = res;
      analyzedWith = { ...params };
      refresh();
    } catch (err) {
      if (my === job) ui.error(failText(err));
    } finally {
      root.classList.remove('working');
      root.removeAttribute('aria-busy');
    }
  }, 400);
};

// ---------- 预览 ----------
const LV_OPTIONS = [...LEVELS.filter(l => l.value), { value: 0, name: t('不导入'), color: '#fff' }];
const lvOption = v => LV_OPTIONS.find(o => o.value === v);
// 「调参数」图标：自定义参数的入口和说明里提到它的地方用同一个，方便对上
const TUNE = '<svg class="i-tune" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h8M16 6h4M4 12h2M10 12h10M4 18h10M18 18h2"/><circle cx="14" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="18" r="2"/></svg>';
// 说明里提到「自定义参数」：预览已经出来时可以点，直接展开并滚到那里
const advRef = () => (root?.isConnected && ui?.dialog.dataset.step === 'preview'
  ? `<button type="button" class="adv-ref">${TUNE}${t('自定义参数')}</button>`
  : `<span class="adv-ref">${TUNE}${t('自定义参数')}</span>`);
export const showAdvanced = () => {
  const adv = root?.querySelector('.pv-adv');
  if (!adv) return;
  adv.open = true;
  const sum = adv.querySelector('summary');
  sum.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  sum.focus({ preventScroll: true });
  sum.classList.remove('flash');
  void sum.offsetWidth; // 重新触发动画
  sum.classList.add('flash');
};

const build = () => {
  root = ui.dialog.querySelector('.imp-step[data-step="preview"]');
  root.innerHTML = `
    <p class="pv-sum"></p>
    <p class="pv-busy" role="status">${t('正在重新分析…')}</p>
    <p class="pv-skip"></p>
    <p class="pv-warn" hidden></p>
    <div class="pv-rules">
      <div class="pv-row">
        <span class="pv-label">${t('判定标准')}</span>
        <div class="seg pv-preset" role="group" aria-label="${t('判定标准')}">${PRESET_NAMES.map(n =>
          `<button type="button" data-preset="${n}">${{ relaxed: t('宽松'), standard: t('标准'), strict: t('严格') }[n]}</button>`).join('')}</div>
        <span class="pv-custom" hidden>${t('自定义')}</span>
      </div>
      ${SCHEME === 'zh' ? `<div class="pv-row">
        <span class="pv-label">${t('停留过的城市标为')}</span>
        <div class="seg pv-stay" role="group" aria-label="${t('停留过的城市标为')}">${[3, 2].map(v =>
          `<button type="button" data-stay="${v}" style="--c:${levelOf(v).color}">${name(v)}</button>`).join('')}</div>
      </div>` : ''}
      <p class="pv-desc"></p>
      <details class="pv-adv"><summary>${TUNE}<span>${t('自定义参数')}</span></summary>${advanced()}</details>
    </div>
    <ul class="pv-tiers" aria-label="${t('按等级筛选')}"></ul>
    <ul class="pv-list"></ul>
    <p class="pv-empty" hidden>${t('这一档没有城市')}</p>
    <button type="button" class="pv-again">${t('重新选择文件')}</button>
    <div class="pv-menu" role="menu" hidden>${LV_OPTIONS.map(o =>
      `<button type="button" role="menuitemradio" data-level="${o.value}" style="--c:${o.color}"${o.value ? '' : ' class="off"'}>${o.name}</button>`).join('')}</div>`;
  root.querySelector('.pv-preset').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) setParams({ ...defaults(SCHEME), ...PRESETS[SCHEME][b.dataset.preset], stayLevel: params.stayLevel });
  });
  root.querySelector('.pv-stay')?.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) setParams({ ...params, stayLevel: +b.dataset.stay });
  });
  root.querySelector('.pv-list').addEventListener('click', e => {
    const b = e.target.closest('.pv-lv');
    if (b) menuOpen === b ? closeMenu() : openMenu(b);
  });
  root.querySelector('.pv-tiers').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    tier = tier === +b.dataset.tier ? null : +b.dataset.tier;
    renderTiers();
    applyFilter();
  });
  bindMenu();
  root.querySelector('.pv-again').addEventListener('click', () => {
    cancel();
    ui.error('');
  });
  bindAdvanced();
  refresh();
};

const refresh = () => {
  levels = classify(SCHEME, result.cities, params);
  renderSummary();
  renderRules();
  renderTiers();
  renderList();
  ui.help();
};

const renderSummary = () => {
  const { stats, files } = result;
  const pts = stats.timed + stats.untimed;
  const parts = [t('识别到 {0} 个城市', levels.size + [...overrides.keys()].filter(c => !levels.has(c)).length)];
  if (pts) parts.push(t('{0} 个轨迹点', num(pts)));
  if (stats.first) parts.push(t('{0} 至 {1}', fmtDate(stats.first), fmtDate(stats.last)));
  if (files.some(f => f.format === 'fwss' && !f.error)) parts.push(t('世界迷雾'));
  root.querySelector('.pv-sum').textContent = parts.join(' · ');
  const skip = [[stats.flight, t('飞机上 {0} 个点')], [stats.outside, t('中国以外 {0} 个点')], [stats.inaccurate, t('误差太大 {0} 个点')], [stats.drift, t('漂移 {0} 个点')]]
    .filter(([n]) => n).map(([n, s]) => s.replace('{0}', num(n)));
  const skipEl = root.querySelector('.pv-skip');
  skipEl.textContent = skip.length ? t('已跳过：') + skip.join(' · ') : '';
  skipEl.hidden = !skip.length;
  const warn = files.filter(f => f.error);
  const warnEl = root.querySelector('.pv-warn');
  warnEl.textContent = warn.map(f => `${f.name}：${fileError(f)}`).join('\n');
  warnEl.hidden = !warn.length;
};

const renderRules = () => {
  const preset = presetOf(SCHEME, params);
  for (const b of root.querySelectorAll('[data-preset]')) b.setAttribute('aria-pressed', String(b.dataset.preset === preset));
  root.querySelector('.pv-custom').hidden = preset !== 'custom';
  for (const b of root.querySelectorAll('[data-stay]')) b.setAttribute('aria-pressed', String(+b.dataset.stay === params.stayLevel));
  root.querySelector('.pv-desc').textContent = levelRules().map(([v, rule]) => `${name(v)}：${rule}`).join(' · ');
  syncAdvanced();
};

// 各档数量；点一档只看这一档，再点一次看全部
const renderTiers = () => {
  const counts = new Map(LV_OPTIONS.map(o => [o.value, 0]));
  for (const { code } of rowOrder) counts.set(levelNow(code), counts.get(levelNow(code)) + 1);
  if (tier != null && !counts.get(tier)) tier = null;
  root.querySelector('.pv-tiers').innerHTML = LV_OPTIONS.filter(o => o.value || counts.get(0)).map(o =>
    `<li><button type="button" data-tier="${o.value}" style="--c:${o.color}" aria-pressed="${tier === o.value}"${counts.get(o.value) ? '' : ' disabled'}${o.value ? '' : ' class="off"'}
      title="${esc(t('只看这一档'))}"><i></i>${o.name}<b>${counts.get(o.value)}</b></button></li>`).join('');
};
const levelNow = code => (overrides.has(code) ? overrides.get(code) : levels.get(code)?.level ?? 0);
const applyFilter = () => {
  let shown = 0;
  for (const li of root.querySelectorAll('.pv-list li')) {
    const hide = tier != null && +li.dataset.level !== tier;
    li.hidden = hide;
    if (!hide) shown++;
  }
  root.querySelector('.pv-empty').hidden = !!shown || !rowOrder.length;
};

const why = (code, v) => {
  const c = result.cities.find(x => x.code === code);
  if (!v || !c) return '';
  switch (v.why) {
    case 'lived': case 'short': case 'night': return t('过夜 {0} 晚', v.nights) + (v.stay ? ` · ${t('最长一天停留 {0}', fmtMin(v.stay))}` : '');
    case 'stay': case 'stop': return t('最长一天停留 {0}', fmtMin(v.stay));
    case 'pass': return v.stay ? t('最长一天停留 {0}', fmtMin(v.stay)) : t('经过');
    case 'untimedMany': case 'untimedSome': case 'untimedFew': return t('{0} 个点（没有时间）', num(c.untimed));
    case 'fwss': return t('世界迷雾点亮 {0} 像素', num(c.fwss));
    case 'flight': return t('坐飞机飞过');
    default: return '';
  }
};

// 列表：判定结果变了才重新排序（等级高的在前）；手动改等级只更新那一行，位置不动
const rowHtml = code => {
  const auto = levels.get(code), lv = levelNow(code), o = lvOption(lv);
  const u = unitByCode.get(code), p = provinceByCode.get(u.province);
  const sub = [p.code !== u.code ? p.short : '', why(code, auto)].filter(Boolean).join(' · ');
  return `<li data-code="${code}" data-level="${lv}"${lv ? '' : ' class="off"'}>
      <span class="pv-name"><b>${esc(u.name)}</b>${overrides.has(code) ? `<em>${t('已改')}</em>` : ''}<small>${esc(sub)}</small></span>
      <button type="button" class="pv-lv" data-code="${code}" data-level="${lv}" style="--c:${o.color}" aria-haspopup="menu" aria-expanded="false"
        aria-label="${esc(t('{0}的等级', u.name))}: ${esc(o.name)}">${esc(o.name)}</button>
    </li>`;
};
const renderList = () => {
  closeMenu();
  const codes = new Set([...levels.keys(), ...overrides.keys()]);
  rowOrder = [...codes].map(code => ({ code, lv: levelNow(code) }))
    .sort((a, b) => (b.lv || -1) - (a.lv || -1) || order.get(a.code) - order.get(b.code));
  root.querySelector('.pv-list').innerHTML = rowOrder.map(({ code }) => rowHtml(code)).join('');
  renderTiers();
  applyFilter();
  renderSummary();
};
const setLevel = (code, v) => {
  if (v === (levels.get(code)?.level ?? 0)) overrides.delete(code);
  else overrides.set(code, v);
  const li = root.querySelector(`.pv-list li[data-code="${code}"]`);
  const tmp = document.createElement('ul');
  tmp.innerHTML = rowHtml(code);
  const fresh = tmp.firstElementChild;
  fresh.hidden = li.hidden; // 筛选中改了等级：这一行先留着，换筛选时再隐藏
  li.replaceWith(fresh);
  renderTiers();
  renderSummary();
  return fresh.querySelector('.pv-lv');
};

// ---------- 等级菜单（不用系统下拉框：各端样式一致，每个等级显示自己的颜色） ----------
let menuOpen = null;
const menu = () => root.querySelector('.pv-menu');
const openMenu = btn => {
  closeMenu();
  const m = menu(), lv = +btn.dataset.level;
  for (const b of m.children) {
    const on = +b.dataset.level === lv;
    b.setAttribute('aria-checked', String(on));
    b.classList.toggle('current', on);
  }
  m.hidden = false;
  menuOpen = btn;
  btn.setAttribute('aria-expanded', 'true');
  // 放在按钮下方右对齐；下方放不下就放上方
  const r = btn.getBoundingClientRect(), mh = m.offsetHeight, mw = m.offsetWidth;
  const below = r.bottom + 4 + mh <= innerHeight - 8;
  m.style.top = `${below ? r.bottom + 4 : Math.max(8, r.top - 4 - mh)}px`;
  m.style.left = `${Math.max(8, Math.min(r.right - mw, innerWidth - mw - 8))}px`;
  m.querySelector('.current')?.focus();
};
const closeMenu = (refocus = false) => {
  if (!menuOpen) return;
  menu().hidden = true;
  menuOpen.setAttribute('aria-expanded', 'false');
  if (refocus) menuOpen.focus();
  menuOpen = null;
};
const bindMenu = () => {
  const m = menu();
  m.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || !menuOpen) return;
    const code = menuOpen.dataset.code;
    closeMenu();
    setLevel(code, +b.dataset.level).focus();
  });
  m.addEventListener('keydown', e => {
    const items = [...m.children], i = items.indexOf(document.activeElement);
    const go = j => { e.preventDefault(); items[(j + items.length) % items.length].focus(); };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(items.length - 1);
    else if (e.key === 'Tab') closeMenu(true);
  });
  // 点菜单外面、滚动、改窗口大小：收起；Esc 只收起菜单，不关导入框
  ui.dialog.addEventListener('pointerdown', e => {
    if (menuOpen && !m.contains(e.target) && e.target !== menuOpen) closeMenu();
  });
  ui.dialog.addEventListener('scroll', () => closeMenu(), { passive: true });
  addEventListener('resize', () => closeMenu());
  ui.dialog.addEventListener('cancel', e => {
    if (menuOpen) { e.preventDefault(); closeMenu(true); }
  });
};

// ---------- 判定标准的文字（预览里的一行摘要、小问号里的说明共用） ----------
const levelRules = () => {
  const p = params;
  if (SCHEME === 'zh') return [
    [5, t('累计过夜 {0} 晚以上', p.livedNights)],
    [4, t('累计过夜 {0} 晚以上', p.shortNights)],
    [p.stayLevel, t('过夜过，或某一天停留 {0}以上', fmtMin(p.stayMinutes))],
    [1, t('其余到过的城市')],
  ];
  return [
    [5, t('累计过夜 {0} 晚以上', p.livedNights)],
    [4, t('至少过夜 1 晚')],
    [3, t('某一天停留 {0}以上', fmtMin(p.stayMinutes))],
    [2, t('某一天停留 {0}以上', fmtMin(p.stopMinutes))],
    [1, t('其余到过的城市')],
  ];
};

export const renderHelp = el => {
  const p = params;
  const preset = presetOf(SCHEME, p);
  const presetName = { relaxed: t('宽松'), standard: t('标准'), strict: t('严格'), custom: t('自定义') }[preset];
  const stayName = SCHEME === 'zh' ? name(p.stayLevel) : name(3);
  const li = items => items.filter(Boolean).map(s => `<li>${s}</li>`).join('');
  el.innerHTML = `
    <h3>${t('本站如何处理你的数据')}</h3>
    <p>${t('文件只在你的浏览器里读取和计算，不会上传到任何服务器。导入后只保存城市和等级，不保存轨迹。')}</p>
    <h4>${t('支持的文件')}</h4>
    <ul>${li([
      t('本站导出的备份（.json）'),
      t('轨迹文件：GPX、KML / KMZ、TCX、FIT、GeoJSON、NMEA、IGC，大多数运动、足迹 App 和手表都能导出'),
      t('CSV 表格：如一生足迹，自动识别经纬度、时间、速度等列'),
      t('Google 地图时间轴：手机导出的 Timeline.json 或 location-history.json，以及 Google Takeout 的位置记录（整个压缩包也可以）'),
      t('世界迷雾：导出的快照（.fwss）、同步文件夹（Sync），或把它打包成的 .zip'),
      t('压缩包（.zip、.gz）：如 Strava、Apple 健康的导出，里面认得的文件都会读取'),
      t('可以一次选多个文件，或把整个文件夹拖进来'),
      t('火星坐标（GCJ-02，高德、腾讯等）：灵敢足迹的导出会自动换算；其他来源可以在 {0} 里选择坐标系', advRef()),
    ])}</ul>
    <h4>${t('怎么定等级（当前：{0}）', presetName)}</h4>
    <ul class="help-levels">${levelRules().map(([v, rule]) => `<li style="--c:${levelOf(v).color}"><i></i><b>${name(v)}</b>${rule}</li>`).join('')}</ul>
    <ul>${li([
      t('过夜：北京时间 {0}～{1} 之间，在同一个城市停留 {2} 小时以上。', fmtHour(p.nightStart), fmtHour(p.nightEnd), num(p.nightHours)),
      t('停留：移动速度低于 {0} km/h；或者很久没有记录、但位置没变（{1} 小时以内、相距 {2} km 以内），比如睡觉时手机没记录。', num(p.slowSpeed), num(p.idleHours), num(p.idleKm)),
      SCHEME === 'zh' && t('游玩和出差的区别从轨迹上看不出来，停留过的城市先标为{0}，可以在预览里逐个修改。', name(p.stayLevel)),
      SCHEME === 'zh'
        ? t('没有时间的轨迹：一个城市里有 {0} 个点以上算{1}，否则算{2}。', num(p.noTimeStayPoints), stayName, name(1))
        : t('没有时间的轨迹：一个城市里有 {0} 个点以上算{1}，{2} 个以上算{3}，否则算{4}。', num(p.noTimeStayPoints), stayName, num(p.noTimeStopPoints), name(2), name(1)),
      t('世界迷雾只记录去过哪里、没有时间，只用它点亮的城市算{0}。', name(1)),
    ])}</ul>
    <h4>${t('不算的点')}</h4>
    <ul>${li([
      p.flightAltitude ? t('在飞机上：速度超过 {0} km/h，或海拔高于 {1} 米', num(p.flightSpeed), num(p.flightAltitude)) : t('在飞机上：速度超过 {0} km/h', num(p.flightSpeed)),
      t('定位误差大于 {0} 米', num(p.maxAccuracy)),
      p.drift && t('定位漂移：单个点突然跳到远处又跳回来'),
      t('中国以外的点'),
    ])}</ul>
    <p class="help-note">${t('城市边界是简化过的，边界附近一两公里内的点可能算到隔壁城市。以上标准都可以在预览的 {0} 里调整。', advRef())}</p>
    <button type="button" class="btn primary help-close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg>${t('收起说明')}</button>`;
  el.onclick = e => {
    if (e.target.closest('.help-close')) el.closest('dialog')?.querySelector('.imp-help-toggle')?.click();
    else if (e.target.closest('button.adv-ref')) {
      el.closest('dialog')?.querySelector('.imp-help-toggle')?.click();
      showAdvanced();
    }
  };
};

// ---------- 自定义参数 ----------
const field = (key, label, unit = '', hint = '') => ({ key, label, unit, hint });
const groups = () => {
  const stayName = SCHEME === 'zh' ? t('停留') : name(3);
  return [
    { title: t('等级门槛'), fields: [
      field('livedNights', t('{0}：累计过夜至少', name(5)), t('晚')),
      SCHEME === 'zh' && field('shortNights', t('{0}：累计过夜至少', name(4)), t('晚')),
      field('stayMinutes', t('{0}：某一天停留至少', stayName), t('分钟')),
      SCHEME === 'intl' && field('stopMinutes', t('{0}：某一天停留至少', name(2)), t('分钟')),
      field('nightHours', t('一晚至少停留'), t('小时')),
    ] },
    { title: t('没有时间的数据'), fields: [
      field('noTimeStayPoints', t('{0}：一个城市里的点数至少', SCHEME === 'zh' ? t('停留') : name(3)), t('个')),
      SCHEME === 'intl' && field('noTimeStopPoints', t('{0}：一个城市里的点数至少', name(2)), t('个')),
      field('fwssPixels', t('世界迷雾：一个城市至少点亮'), t('像素')),
      field('flightPassed', t('坐飞机飞过的城市算{0}', name(1))),
    ] },
    { title: t('停留与过夜'), analyze: true, fields: [
      field('slowSpeed', t('移动速度低于这个值算停留'), 'km/h'),
      field('visitGap', t('同一城市两点间隔不超过这么久时，按速度判断'), t('分钟'), t('间隔更长时，按下面「位置没变」判断')),
      field('idleHours', t('很久没记录但位置没变，最多算停留'), t('小时')),
      field('idleKm', t('「位置没变」指前后两点相距不超过'), 'km'),
      field('nightStart', t('夜间时段（北京时间）')),
    ] },
    { title: t('交通'), analyze: true, fields: [
      field('flightSpeed', t('速度高于这个值算在飞机上'), 'km/h'),
      field('flightAltitude', t('海拔高于这个值算在飞机上'), t('米'), t('填 0 为不按海拔判断')),
    ] },
    { title: t('数据清洗'), analyze: true, fields: [
      field('maxAccuracy', t('丢掉定位误差大于这个值的点'), t('米')),
      field('snapKm', t('海边、边界外这么近的点算进最近的城市'), 'km'),
      field('drift', t('过滤定位漂移')),
      field('coord', t('坐标系')),
      field('timezone', t('没写时区的时间按')),
    ] },
  ];
};

const control = f => {
  const k = f.key, [, min, max, step] = PARAMS[k];
  if (k === 'flightPassed' || k === 'drift') {
    return `<label class="adv-check"><input type="checkbox" data-key="${k}"> ${f.label}</label>`;
  }
  let input;
  if (k === 'coord') {
    input = `<select data-key="coord">${[
      ['wgs84', t('GPS 原始坐标（WGS-84）')], ['gcj02', t('火星坐标（GCJ-02，高德、腾讯等）')], ['bd09', t('百度坐标（BD-09）')],
    ].map(([v, s]) => `<option value="${v}">${s}</option>`).join('')}</select>`;
  } else if (k === 'nightStart') {
    const opts = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => `<option value="${from + i}">${fmtHour(from + i)}</option>`).join('');
    input = `<span class="adv-range"><select data-key="nightStart" aria-label="${t('开始')}">${opts(18, 26)}</select>～<select data-key="nightEnd" aria-label="${t('结束')}">${opts(3, 12)}</select></span>`;
  } else if (k === 'timezone') {
    input = `<span class="adv-in">UTC+<input type="number" data-key="timezone" min="${min}" max="${max}" step="${step}" inputmode="decimal"></span>`;
  } else {
    input = `<span class="adv-in"><input type="number" data-key="${k}" min="${min}" max="${max}" step="${step}" inputmode="decimal"></span>`;
  }
  // 三列对齐：说明 | 输入框 | 单位
  return `<label class="adv-field"><span>${f.label}${f.hint ? `<small>${f.hint}</small>` : ''}</span>${input}<i class="adv-u">${f.unit}</i></label>`;
};

const advanced = () => groups().map(g => `<fieldset>
    <legend>${g.title}${g.analyze ? `<small>${t('改了要重新分析轨迹')}</small>` : ''}</legend>
    <div class="adv-grid">${g.fields.filter(Boolean).map(control).join('')}</div>
  </fieldset>`).join('') + `
  <div class="adv-foot">
    <button type="button" class="btn adv-reset">${t('恢复标准')}</button>
    <button type="button" class="btn adv-copy">${t('复制参数')}</button>
    <button type="button" class="btn adv-paste">${t('粘贴参数')}</button>
  </div>
  <div class="adv-import" hidden>
    <textarea rows="3" aria-label="${t('粘贴参数')}" placeholder="${t('把复制的参数粘贴到这里')}"></textarea>
    <p class="adv-import-error" hidden>${t('参数格式不对')}</p>
    <button type="button" class="btn primary adv-apply">${t('应用')}</button>
  </div>`;

// 输入框与当前参数同步；与标准档不同的标出来
const syncAdvanced = () => {
  const base = defaults(SCHEME);
  for (const el of root.querySelectorAll('.pv-adv [data-key]')) {
    const k = el.dataset.key;
    if (el.type === 'checkbox') el.checked = !!params[k];
    else if (document.activeElement !== el) el.value = params[k];
    el.closest('label').classList.toggle('changed', params[k] !== base[k]);
  }
};

const setParams = next => {
  const before = params;
  params = sanitizeParams(SCHEME, next);
  saveParams();
  if (!sameAnalyze(before, params)) {
    renderRules();
    reanalyze();
  } else refresh();
};

const bindAdvanced = () => {
  const adv = root.querySelector('.pv-adv');
  adv.addEventListener('change', e => {
    const el = e.target.closest('[data-key]');
    if (!el) return;
    const v = el.type === 'checkbox' ? (el.checked ? 1 : 0) : el.dataset.key === 'coord' ? el.value : el.value === '' ? params[el.dataset.key] : +el.value;
    setParams({ ...params, [el.dataset.key]: v });
    if (el.type === 'number') el.value = params[el.dataset.key]; // 超出范围时显示整理后的值
  });
  // 输入框里按回车：只应用参数，不提交导入框（表单的默认按钮是「取消」）
  root.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('input')) {
      e.preventDefault();
      e.target.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  adv.querySelector('.adv-reset').addEventListener('click', () =>
    setParams({ ...defaults(SCHEME), stayLevel: params.stayLevel }));
  const copyBtn = adv.querySelector('.adv-copy'), copyText = copyBtn.textContent;
  copyBtn.addEventListener('click', async () => {
    const text = JSON.stringify({ app: 'china-ex-city', params }, null, 1);
    try {
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = t('已复制');
    } catch {
      // 不能写剪贴板（部分内置浏览器）：放进下面的文本框让用户自己复制
      adv.querySelector('.adv-import').hidden = false;
      adv.querySelector('textarea').value = text;
      adv.querySelector('textarea').select();
    }
    setTimeout(() => { copyBtn.textContent = copyText; }, 1500);
  });
  adv.querySelector('.adv-paste').addEventListener('click', () => {
    const box = adv.querySelector('.adv-import');
    box.hidden = !box.hidden;
    if (!box.hidden) adv.querySelector('textarea').focus();
  });
  adv.querySelector('.adv-apply').addEventListener('click', () => {
    const err = adv.querySelector('.adv-import-error');
    let data;
    try {
      data = JSON.parse(adv.querySelector('textarea').value);
    } catch {
      data = null;
    }
    const input = data?.params ?? data;
    err.hidden = !!(input && typeof input === 'object' && !Array.isArray(input));
    if (!err.hidden) return;
    setParams({ ...params, ...input });
    adv.querySelector('.adv-import').hidden = true;
  });
};
