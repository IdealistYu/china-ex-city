// 分享：顶栏分享按钮 → 弹窗（可选昵称、复制链接、生成朋友圈分享图）；手机上另有「复制链接并打开微信 / QQ」。
// 链接里带着全部标记，对方打开即是只读的查看模式（见 share.js、view-ui.js）。查看模式下不显示分享入口
import { encodeShare, cleanName } from './share.js';
import { allLevels, viewing } from './store.js';
import { tally } from './levels.js';
import { units } from './map.js';
import { evaluate } from './achievements.js';
import { $ } from './dom.js';
import { toast } from './toast.js';
import { showImage } from './image-ui.js';
import { L, markNameLang, t } from './i18n.js';

const NAME_KEY = 'china-ex-city:share-name'; // 上次填的昵称（只是方便，不属于标记数据）
const button = $('#share');
const dialog = $('#share-dialog');
const nameInput = dialog.querySelector('.share-name input');
const linkInput = dialog.querySelector('.share-link input');
const copyButton = dialog.querySelector('.copy');
const momentsButton = dialog.querySelector('.moments'); // 朋友圈分享图（只有中文版）
const momentsLabel = momentsButton?.querySelector('span');
const apps = dialog.querySelector('.share-apps');
const native = apps.querySelector('.native'); // 外文版：系统分享面板（代替微信 / QQ 按钮）
const isMobile = matchMedia('(hover: none) and (pointer: coarse)').matches || /android|iphone|ipad|mobile/i.test(navigator.userAgent);

const url = () => `${location.origin}${location.pathname}${encodeShare(allLevels(), nameInput.value)}`;

const refresh = () => {
  linkInput.value = url();
  markNameLang(nameInput, nameInput.value);
  try { localStorage.setItem(NAME_KEY, cleanName(nameInput.value)); } catch { /* 忽略 */ }
};

// 复制：优先剪贴板接口，不可用时（部分内置浏览器）退回选中输入框复制
const copy = async () => {
  refresh();
  try {
    await navigator.clipboard.writeText(linkInput.value);
    return true;
  } catch {
    linkInput.select();
    try { return document.execCommand('copy'); } catch { return false; }
  }
};

// 昵称字体（完整版得意黑分块）的声明：打开分享弹窗时才加载，首页不受影响。外文版昵称用本语言字体 + 系统字体
const loadNameFont = () => L || import('./fonts/name.css').catch(() => { /* 失败时昵称用系统字体 */ });

const open = () => {
  loadNameFont();
  const levels = allLevels();
  const sum = tally(levels, units);
  const list = evaluate(levels).filter(a => !a.egg);
  const got = list.filter(a => a.done).length;
  const empty = !sum.visited;
  dialog.querySelector('.share-sum').textContent = empty
    ? t('还没有标记任何城市，先去点亮几座再来分享吧！')
    : t('已去 {0} 座城市 · {1} 分 · 成就 {2} / {3}。对方打开链接即可查看你的制霸图。', sum.visited, sum.score, got, list.length);
  try { nameInput.value = localStorage.getItem(NAME_KEY) ?? ''; } catch { nameInput.value = ''; }
  for (const el of [nameInput, linkInput, copyButton, momentsButton, ...apps.querySelectorAll('button')]) if (el) el.disabled = empty;
  apps.hidden = !isMobile || !!(native && !navigator.share);
  refresh();
  dialog.showModal();
};

if (viewing) {
  button.hidden = true;
} else {
  button.addEventListener('click', open);
  nameInput.addEventListener('input', refresh);
  linkInput.addEventListener('focus', () => linkInput.select());
  copyButton.addEventListener('click', async () => {
    if (await copy()) {
      toast(t('链接已复制，发给朋友吧'));
      copyButton.textContent = t('已复制');
      setTimeout(() => { copyButton.textContent = t('复制链接'); }, 2000);
    } else {
      toast(t('复制失败，请长按链接手动复制'));
    }
  });
  // 网页无法直接发给微信 / QQ 好友：复制链接后打开 App，由用户粘贴发送（外文版没有这两个按钮，见下）
  for (const [cls, scheme, name] of [['.wechat', 'weixin://', '微信'], ['.qq', 'mqq://', 'QQ']]) {
    apps.querySelector(cls)?.addEventListener('click', async () => {
      const ok = await copy();
      toast(ok ? `链接已复制，正在打开${name}…` : '复制失败，请长按链接手动复制');
      if (ok) setTimeout(() => { location.href = scheme; }, 400);
    });
  }
  // 朋友圈分享图：生成后关掉分享弹窗，在图片弹层里按所在环境提示怎么发
  const inWechat = /MicroMessenger/i.test(navigator.userAgent);
  momentsButton?.addEventListener('click', async () => {
    if (momentsButton.dataset.busy) return; // 生成中，防止重复点击
    refresh();
    momentsButton.dataset.busy = '';
    momentsLabel.textContent = '正在生成…';
    document.documentElement.dataset.busy = '';
    try {
      const { momentsImage } = await import('./moments.js');
      const url = await momentsImage(allLevels(), cleanName(nameInput.value), linkInput.value);
      dialog.close();
      showImage(url, inWechat ? '长按图片保存到手机，再发到朋友圈'
        : isMobile ? '长按图片保存到相册，再打开微信发朋友圈'
          : '图片已下载，传到手机后即可发朋友圈');
    } catch (err) {
      console.error(err);
      toast('图片生成失败，请重试');
    } finally {
      delete momentsButton.dataset.busy;
      momentsLabel.textContent = '生成朋友圈分享图';
      delete document.documentElement.dataset.busy;
    }
  });
  native?.addEventListener('click', async () => {
    refresh();
    try { await navigator.share({ title: document.title, url: linkInput.value }); } catch { /* 用户取消或不支持 */ }
  });
}
