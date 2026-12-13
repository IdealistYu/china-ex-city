// "保存图片"按钮与导出结果弹层
import { allLevels } from './store.js';
import { provinceByCode } from './map.js';
import { $ } from './dom.js';
import { openLayer, closeLayer } from './layers.js';
import { t } from './i18n.js';

const output = $('#output');
const saveButton = $('#save');
const closeButton = output.querySelector('button');
const caption = output.querySelector('p');
const DEFAULT_CAPTION = caption.textContent; // 手机端可长按图片保存
let outputUrl = null;
let target = null; // 当前省视图的省份代码；null 为全国

// 按钮随视图切换：全国视图导出全国图，省视图导出当前省（手机只显示图标，文字写进无障碍标签与提示）
export const setExportTarget = code => {
  target = code;
  const label = code ? t('保存{0}图', provinceByCode.get(code).short) : t('保存全国图');
  saveButton.querySelector('span').textContent = label;
  saveButton.setAttribute('aria-label', label);
  saveButton.title = label;
};


// 显示生成的图片（保存图片、朋友圈分享图共用）。text：图片下方的提示
export const showImage = (url, text = DEFAULT_CAPTION) => {
  if (outputUrl) URL.revokeObjectURL(outputUrl); // 释放上一次导出的图片
  outputUrl = url;
  output.querySelector('img').src = url;
  caption.textContent = text;
  openLayer({ el: output, hide: () => { output.hidden = true; } });
  closeButton.focus();
};

saveButton.addEventListener('click', async () => {
  if (saveButton.disabled) return; // 生成中，防止重复点击
  saveButton.disabled = true;
  document.documentElement.dataset.busy = '';
  try {
    // 出图代码只在保存时用到，点击时再加载（首屏少下载约 18KB）
    const url = target
      ? await (await import('./export-province.js')).exportProvinceImage(target, allLevels())
      : await (await import('./export.js')).exportImage(allLevels());
    showImage(url); // 返回键、Esc 也能关闭，关闭后焦点回到保存按钮
  } catch (err) {
    console.error(err);
    alert(t('图片生成失败，请重试'));
  } finally {
    saveButton.disabled = false;
    delete document.documentElement.dataset.busy;
  }
});

closeButton.addEventListener('click', closeLayer);
output.addEventListener('click', e => { if (e.target === output) closeLayer(); }); // 点背景关闭
