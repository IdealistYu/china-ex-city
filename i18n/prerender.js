// 首屏预渲染：把侧栏的「已去 0 / 370 城」与各等级计数（全为 0）直接写进页面 HTML。
// 否则这两块要等 JS 运行后才出现，手机上 CPU 慢、首帧先于 JS 画出时，底部面板会长高一截、整体上跳（布局偏移）。
// JS 运行后 renderStats（src/main.js）按真实数据重写同样的结构，尺寸不变。
//
// 等级名称与颜色取自 src/levels.js（唯一的定义处），译文取自语言包的 strings.js，生成的标记与 renderStats 一致
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const levelsOf = root => {
  const src = readFileSync(resolve(root, 'src/levels.js'), 'utf8');
  const levels = [...src.matchAll(/\{ value: ([1-5]), name: t\('([^']+)'\), zh: '[^']+', color: '([^']+)', hint: t\('([^']+)'\) \}/g)]
    .map(([, value, name, color, hint]) => ({ value: +value, name, color, hint }));
  if (levels.length !== 5) throw new Error('i18n/prerender.js：src/levels.js 的等级定义格式变了，请同步修改这里的解析');
  return levels;
};

const stringsOf = async (root, lang) => lang === 'zh' ? null
  : (await import(`${pathToFileURL(resolve(root, `i18n/${lang}/strings.js`)).href}?t=${Date.now()}`)).default;

// 与 src/i18n.js 的 t() 相同的规则
const translator = strings => (s, ...args) => {
  const v = strings ? strings[s] ?? s : s;
  if (typeof v === 'function') return v(...args);
  return args.length ? v.replace(/\{(\d)\}/g, (_, i) => args[i]) : v;
};

export const prerenderStats = async (html, root, lang) => {
  const t = translator(await stringsOf(root, lang));
  const total = JSON.parse(readFileSync(resolve(root, 'src/map-data.json'), 'utf8')).units.length;
  const visited = t('已去 {0} / {1} 城', '<b>0</b>', total);
  // 与 renderStats 的模板逐字一致（包括换行与缩进）
  const items = levelsOf(root).map(l => `<li style="--c:${l.color}">
      <i></i><span>${t(l.name)}<small>${t(l.hint)}</small></span><b>0</b></li>`).join('');
  const out = html
    .replace('<div id="visited"></div>', `<div id="visited">${visited}</div>`)
    .replace('<ul id="level-stats"></ul>', `<ul id="level-stats">${items}</ul>`);
  if (out === html || !out.includes('id="level-stats"><li')) throw new Error('i18n/prerender.js：index.html 里找不到空的 #visited / #level-stats');
  return out;
};
