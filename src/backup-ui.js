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
const importDialog = $('#import-dialog');
const importFile = $('#import-file');

$('#import-data').addEventListener('click', () => importFile.click());

// 合并：同一城市取较高的等级
const mergeLevels = (a, b) => {
  const out = { ...a };
  for (const [code, level] of Object.entries(b)) out[code] = Math.max(out[code] ?? 0, level);
  return out;
};

const describeSkipped = skipped => (skipped.length
  ? t('，{0} 条无法识别：{1}', skipped.length, skipped.slice(0, 3).join(t('、')) + (skipped.length > 3 ? t(' 等') : ''))
  : '');

// 本机已有数据时询问合并还是替换，返回 'merge' | 'replace' | 其他（取消）
const askMode = (count, currentCount, skipped) => {
  importDialog.querySelector('.summary').textContent = t('文件里有 {0} 个城市，本机现有 {1} 个。', count, currentCount);
  const skippedEl = importDialog.querySelector('.skipped');
  skippedEl.hidden = !skipped.length;
  skippedEl.textContent = skipped.length ? t('另有 {0} 条无法识别，将被忽略：{1}', skipped.length, skipped.join(t('、'))) : '';
  importDialog.returnValue = '';
  importDialog.showModal();
  return new Promise(resolve => importDialog.addEventListener('close', () => resolve(importDialog.returnValue), { once: true }));
};

importFile.addEventListener('change', async () => {
  const file = importFile.files[0];
  importFile.value = ''; // 允许重复选择同一个文件
  if (!file) return;

  let parsed;
  try {
    parsed = parseBackup(await file.text());
  } catch (err) {
    return toast(t('导入失败：{0}', err.message), 5000);
  }
  const { levels, skipped } = parsed;
  const count = Object.keys(levels).length;
  if (!count) return toast(t('文件里没有可导入的城市') + describeSkipped(skipped), 5000);

  const current = allLevels();
  const currentCount = Object.keys(current).length;
  const mode = currentCount ? await askMode(count, currentCount, skipped) : 'replace';
  if (mode !== 'merge' && mode !== 'replace') return;

  replaceAll(mode === 'merge' ? mergeLevels(current, levels) : levels);
  toast(t('已导入 {0} 个城市', count) + describeSkipped(skipped), skipped.length ? 5000 : 3000);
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
