// 数据备份界面：导出 / 导入 JSON（格式与解析见 backup.js）
import { allLevels, replaceAll } from './store.js';
import { toBackup, stringifyBackup, backupFileName, parseBackup } from './backup.js';
import { canDownload, download } from './download.js';
import { toast } from './toast.js';
import { $ } from './dom.js';
import { t } from './i18n.js';

// ---------- 导出 ----------
const exportDialog = $('#export-dialog');
const exportText = exportDialog.querySelector('textarea');

$('#export-data').addEventListener('click', () => {
  const backup = toBackup(allLevels());
  if (!backup.cities.length) return toast(t('还没有标记任何城市'));
  const text = stringifyBackup(backup);
  if (canDownload()) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    download(url, backupFileName());
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast(t('已导出 {0} 个城市', backup.cities.length));
  } else {
    // 内置浏览器无法下载文件：展示文本让用户复制
    exportText.value = text;
    exportDialog.showModal();
  }
});

$('#copy-data').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(exportText.value);
  } catch {
    exportText.select();
    document.execCommand('copy'); // 旧版内置浏览器没有 clipboard API
  }
  toast(t('已复制'));
});

// ---------- 导入 ----------
// 点「导入」先打开导入框：拖入或选择文件，按类型分流——本站备份（.json）直接确认，
// 足迹轨迹（GPX、CSV、世界迷雾）交给 track-ui.js（按需加载）分析、预览。最后一步都是「合并 / 替换」
const importDialog = $('#import-dialog');
const importFile = $('#import-file');
const drop = importDialog.querySelector('.drop');
const errorEl = importDialog.querySelector('.imp-error');
const helpBtn = importDialog.querySelector('.imp-help-toggle');
const helpEl = $('#imp-help');
const mergeBtn = importDialog.querySelector('button[value="merge"]');
const mergeText = mergeBtn.textContent;

let pending = null; // 待导入：{ levels: () => {代码: 等级}, done: 成功提示（或返回提示的函数）, ms: 提示显示多久 }
let track = null;
const loadTrack = () => import('./track-ui.js').then(m => (track = m));
// 按需加载的代码取不到（多半是网站刚更新、旧页面去取已不存在的旧文件）
const loadFailed = () => showError(t('网站刚更新过，请刷新页面后重试'));

const step = name => {
  importDialog.dataset.step = name;
  for (const el of importDialog.querySelectorAll('.imp-step')) el.hidden = el.dataset.step !== name;
  // 最后一步：本机没有标记时不用选合并还是替换，只有一个「导入」
  const empty = !Object.keys(allLevels()).length;
  importDialog.classList.toggle('empty', empty);
  mergeBtn.textContent = empty ? t('导入') : mergeText;
  if (name === 'confirm' || name === 'preview') mergeBtn.focus({ preventScroll: true });
};

const showError = msg => {
  step('pick');
  errorEl.textContent = msg;
  errorEl.hidden = !msg;
};

// 合并：同一城市取较高的等级
const mergeLevels = (a, b) => {
  const out = { ...a };
  for (const [code, level] of Object.entries(b)) out[code] = Math.max(out[code] ?? 0, level);
  return out;
};

const describeSkipped = skipped => (skipped.length
  ? t('，{0} 条无法识别：{1}', skipped.length, skipped.slice(0, 3).join(t('、')) + (skipped.length > 3 ? t(' 等') : ''))
  : '');

const openImport = () => {
  pending = null;
  track?.cancel();
  showError('');
  setHelp(false);
  importDialog.returnValue = '';
  if (!importDialog.open) importDialog.showModal();
  loadTrack().catch(() => {}); // 预先加载，选完文件马上能开始分析（失败时等选了文件再提示）
};

$('#import-data').addEventListener('click', openImport);

// 小问号：本站如何处理数据（内容随当前判定标准变化，由 track-ui.js 生成）
// 说明展开时单独占一页（CSS 收起下面的步骤），收起后回到原来的位置
let helpScroll = 0;
const setHelp = open => {
  helpBtn.setAttribute('aria-expanded', String(open));
  helpEl.hidden = !open;
  importDialog.classList.toggle('help-open', open);
};
helpBtn.addEventListener('click', async () => {
  const open = helpEl.hidden;
  if (open) {
    helpScroll = importDialog.scrollTop;
    try {
      (await loadTrack()).renderHelp(helpEl);
    } catch {
      return loadFailed();
    }
  }
  setHelp(open);
  importDialog.scrollTop = open ? 0 : helpScroll;
});

// 本站备份只认 .json；其他扩展名一律按轨迹处理。
// .json 里也可能是轨迹（Google 位置记录、GeoJSON、OwnTracks……）：备份里只有城市代码、名称、等级，
// 不会出现经纬度、时间这类字段，轨迹 JSON 开头就有。超过 5 MB 的 JSON 不可能是本站备份
const TRACK_KEYS = /"(latitudeE7|longitudeE7|timestampMs|semanticSegments|rawSignals|timelineObjects|timelinePath|placeVisit|activitySegment|FeatureCollection|Feature|coordinates|geometry|_type|lat|lng|lon|latitude|longitude|startTime|endTime)"/;
const isBackup = async file => {
  if (!/\.json$/i.test(file.name) || file.size >= 5e6) return false;
  return !TRACK_KEYS.test(await file.slice(0, 4096).text()); // 坏掉的 .json 仍按备份提示「不是有效的 JSON」
};

const importBackup = async file => {
  let parsed;
  try {
    parsed = parseBackup(await file.text());
  } catch (err) {
    return showError(t('导入失败：{0}', err.message));
  }
  const { levels, skipped } = parsed;
  const count = Object.keys(levels).length;
  if (!count) return showError(t('文件里没有可导入的城市') + describeSkipped(skipped));
  pending = { levels: () => levels, done: t('已导入 {0} 个城市', count) + describeSkipped(skipped), ms: skipped.length ? 5000 : 3000 };
  const currentCount = Object.keys(allLevels()).length;
  // 本机没有标记：直接导入
  if (!currentCount) return importDialog.close('replace');
  importDialog.querySelector('.summary').textContent = t('文件里有 {0} 个城市，本机现有 {1} 个。', count, currentCount);
  const skippedEl = importDialog.querySelector('.skipped');
  skippedEl.hidden = !skipped.length;
  skippedEl.textContent = skipped.length ? t('另有 {0} 条无法识别，将被忽略：{1}', skipped.length, skipped.join(t('、'))) : '';
  step('confirm');
};

const handleFiles = async files => {
  if (!files.length) return;
  if (!importDialog.open) openImport();
  showError('');
  const backups = [];
  for (const f of files) if (await isBackup(f)) backups.push(f);
  if (backups.length) {
    if (files.length > 1) return showError(t('本站备份（.json）请单独导入'));
    return importBackup(files[0]);
  }
  pending = null;
  try {
    await loadTrack();
  } catch {
    return loadFailed();
  }
  track.start(files, {
    dialog: importDialog,
    step,
    error: showError,
    ready: (levels, done) => { pending = { levels, done, ms: 3000 }; },
    help: () => !helpEl.hidden && track.renderHelp(helpEl),
  });
};

importFile.addEventListener('change', () => {
  const files = [...importFile.files];
  importFile.value = ''; // 允许重复选择同一个文件
  handleFiles(files);
});

// 拖入：整个导入框都能接住文件
importDialog.addEventListener('dragover', e => {
  if (![...e.dataTransfer.types].includes('Files')) return;
  e.preventDefault();
  drop.classList.add('over');
});
importDialog.addEventListener('dragleave', e => {
  if (!importDialog.contains(e.relatedTarget)) drop.classList.remove('over');
});
// 拖进来的文件夹（世界迷雾的 Sync 文件夹、解压后的 Google 导出）：递归取出里面的文件，跳过说明、网页、图片等显然不是轨迹的文件
const NOT_TRACK = /\.(md|html?|css|js|pdf|docx?|xlsx?|pptx?|jpe?g|png|gif|heic|webp|mp4|mov|mp3|m4a|db|sqlite|ds_store)$/i;
const entryFiles = async entry => {
  if (entry.isFile) return [await new Promise((ok, no) => entry.file(ok, no))];
  if (!entry.isDirectory) return [];
  const reader = entry.createReader(), out = [];
  for (;;) {
    const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
    if (!batch.length) return out;
    for (const e of batch) if (!e.name.startsWith('.') && !(e.isFile && NOT_TRACK.test(e.name))) out.push(...await entryFiles(e));
  }
};
importDialog.addEventListener('drop', async e => {
  e.preventDefault();
  drop.classList.remove('over');
  const entries = [...e.dataTransfer.items ?? []].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some(en => en.isDirectory)) return handleFiles([...e.dataTransfer.files]);
  try {
    handleFiles((await Promise.all(entries.map(entryFiles))).flat());
  } catch {
    showError(t('无法读取拖入的文件夹，请改为选择文件'));
  }
});

importDialog.addEventListener('close', () => {
  const mode = importDialog.returnValue, p = pending;
  pending = null;
  track?.cancel();
  if (!p || (mode !== 'merge' && mode !== 'replace')) return;
  const levels = p.levels();
  replaceAll(mode === 'merge' ? mergeLevels(allLevels(), levels) : levels);
  toast(typeof p.done === 'function' ? p.done() : p.done, p.ms);
});

// ---------- 清空 ----------
const clearDialog = $('#clear-dialog');

$('#clear-data').addEventListener('click', async () => {
  const count = Object.keys(allLevels()).length;
  if (!count) return toast(t('还没有标记任何城市'));
  clearDialog.querySelector('.summary').textContent = t('将删除本浏览器中保存的 {0} 个城市标记，删除后无法恢复。建议先导出备份。', count);
  clearDialog.returnValue = '';
  clearDialog.showModal();
  const choice = await new Promise(resolve => clearDialog.addEventListener('close', () => resolve(clearDialog.returnValue), { once: true }));
  if (choice === 'export') $('#export-data').click();
  if (choice === 'clear') {
    replaceAll({});
    toast(t('已清空 {0} 个城市的标记', count));
  }
});
