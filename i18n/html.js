// 外文页面的 HTML：由中文的 index.html 自动翻译生成（不另存一份，改了 index.html 外文版自动跟上）。
//
// 步骤：
//   1. 结构差异：语言、网址、字体预加载、语言包样式、语言菜单、结构化数据，以及语言包里 replace 列出的整段替换；
//   2. 去掉注释（注释是写给开发者的中文）；
//   3. 逐段翻译：标签之间的文字、属性值里含中文的，按语言包 page.js 的 text 词典整段对应（键是去掉首尾空白的中文原文）。
// 词典里没有的段落原样保留中文，并在 missing 里报告（构建时警告，npm run check 时报错）
import { LANGUAGES, SITE } from './languages.js';

const CJK = /[　-〿㐀-鿿＀-￯]/;

const escAttr = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// 语言菜单：与 index.html 里的中文版结构相同，链接按所在目录改成相对路径
export const languageMenu = current => {
  const here = LANGUAGES.find(l => l.code === current);
  const up = here.dir ? '../' : '';
  return `<div id="lang-menu" class="lang-menu" hidden>${LANGUAGES.map(l =>
    `<a href="${up}${l.dir || './'}" hreflang="${l.html}" lang="${l.html}"${l.code === current ? ' aria-current="page"' : ''}>${l.label}</a>`).join('')}</div>`;
};

/**
 * @param source  中文 index.html 的内容
 * @param lang    语言代码（en / ja / ko）
 * @param page    语言包的页面词典（i18n/<lang>/page.js 的默认导出）
 * @returns { html, missing: [未翻译的中文段落] }
 */
export const translateHtml = (source, lang, page) => {
  const info = LANGUAGES.find(l => l.code === lang);
  const url = SITE + info.dir;
  const missing = [];
  const need = (ok, what) => { if (!ok) missing.push(`（结构）${what}`); };
  let html = source;
  const sub = (re, to, what) => {
    need(re.test(html), what);
    html = html.replace(re, to);
  };

  // ---------- 1. 结构差异 ----------
  sub(/<html lang="zh-Hans"/, `<html lang="${info.html}"`, 'html lang');
  sub(/(<link rel="canonical" href=")[^"]*"/, `$1${url}"`, 'canonical');
  sub(/(<meta property="og:url" content=")[^"]*"/, `$1${url}"`, 'og:url');
  sub(/(<meta property="og:locale" content=")[^"]*"/, `$1${info.og}"`, 'og:locale');
  // 分享预览图：各语言自己的 og.jpg（scripts/og/og-locale.mjs 生成）
  sub(/(<meta (?:property="og|name="twitter):image" content=")[^"]*\/og\.jpg"/g, `$1${url}og.jpg"`, 'og:image');
  sub(/<link rel="manifest" href="[^"]*">/, `<link rel="manifest" href="/${info.dir}site.webmanifest">`, 'manifest');
  // 字体：中文字体换成本语言的字体（预加载首屏用到的字重）
  sub(/<link rel="preload" href="\/src\/fonts\/cityex-sans\.woff2"[^>]*>\n?/,
    page.preload.map(f => `<link rel="preload" href="/i18n/${lang}/fonts/${f}" as="font" type="font/woff2" crossorigin>\n  `).join(''), 'font preload');
  // 语言包样式（字体、各语言自己的排版微调）紧跟在主样式之后
  sub(/(<link rel="stylesheet" href="\/src\/style\.css">)/, `$1\n  <link rel="stylesheet" href="/i18n/${lang}/style.css">`, 'stylesheet');
  // 已经是本语言的整段（语言菜单、语言包的整段替换）不再逐段翻译：先换成占位符，最后放回
  const kept = [];
  const keep = s => `\u0000${kept.push(s) - 1}\u0000`;
  sub(/<div id="lang-menu"[\s\S]*?<\/div>/, () => keep(languageMenu(lang)), 'lang menu');
  sub(/(<script type="application\/ld\+json">)[\s\S]*?(<\/script>)/,
    (_, a, b) => `${a}\n  ${JSON.stringify({ ...page.jsonld, image: `${url}og.jpg` }, null, 2).replace(/\n/g, '\n  ')}\n  ${b}`, 'ld+json');
  // 语言包的整段替换：[原文或正则, 替换后的 HTML]（结构与中文版不同的部分，如外文版没有打赏）
  for (const [from, to] of page.replace ?? []) {
    need(typeof from === 'string' ? html.includes(from) : from.test(html), `整段替换：${String(from).slice(0, 40)}…`);
    html = html.replace(from, () => keep(to));
  }

  // ---------- 2. 注释 ----------
  html = html.replace(/[ \t]*<!--[\s\S]*?-->\n?/g, '');

  // ---------- 3. 文字与属性 ----------
  const tr = s => {
    if (Object.hasOwn(page.text, s)) return page.text[s];
    missing.push(s);
    return s;
  };
  html = html.replace(/(<(script|style)\b[\s\S]*?<\/\2>)|(<[^>]+>)|([^<]+)/g, (m, raw, _, tag, text) => {
    if (raw) return raw;
    if (tag) return tag.replace(/(\s[\w:-]+=")([^"]*)(")/g, (a, pre, v, post) => (CJK.test(v) ? pre + escAttr(tr(v)) + post : a));
    if (!CJK.test(text)) return text;
    const [, lead, core, trail] = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return lead + tr(core) + trail;
  });
  html = html.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[i]);

  return { html, missing: [...new Set(missing)] };
};
