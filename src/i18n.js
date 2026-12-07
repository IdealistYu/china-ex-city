// 多语言：中文是源语言，界面文字直接写中文、用 t() 包起来；外文版（/en/ /ja/ /ko/）各自单独构建，
// 构建时把 virtual:locale 换成对应的语言包（i18n/<语言>/index.js），中文版换成 null：t() 原样返回，没有额外开销。
//
//   t('保存全国图')                    → 词典里的译文
//   t('已去 {0} / {1} 城', 76, 370)    → 占位符按顺序替换；词典里的译文也可以是函数（处理单复数、语序）
//
// 词典的键就是这里写的中文原文：改了中文要同步改各语言包（npm run check 会检查缺漏，缺的先显示中文）。
// 语言包除了词典，还可以提供地名、搜索、城市名布局、字体等（见 i18n/en/index.js）
import locale from 'virtual:locale';

/** 当前语言包；中文版为 null */
export const L = locale;

export const t = (s, ...args) => {
  const v = L ? L.strings[s] ?? missing(s) : s;
  if (typeof v === 'function') return v(...args);
  return args.length ? v.replace(/\{(\d)\}/g, (_, i) => args[i]) : v;
};

const missing = s => {
  if (import.meta.env.DEV) console.warn('[i18n] missing:', s);
  return s;
};

// 数字格式：语言包可提供 number（英文加千位分隔符 1,850）；中文版与未提供的语言原样显示
export const num = n => L?.number ? L.number(n) : n;

// 外文版的昵称：别国用户的昵称（如英文页面上的「小鱼」）不在本语言字体子集里，按文字判断语言后标上 lang，
// 换用该语言的系统字体（见 i18n/foreign.css），汉字字形也按那种语言显示。与页面同语言、或中文版时不标
export const markNameLang = (el, name) => {
  if (!L) return;
  const lang = /[\u3040-\u30ff\u31f0-\u31ff]/.test(name) ? 'ja'
    : /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/.test(name) ? 'ko'
    : /\p{Script=Han}/u.test(name) ? (L.lang === 'ja' ? 'ja' : 'zh-Hans') // \u65e5\u6587\u9875\u9762\u4e0a\u7684\u7eaf\u6c49\u5b57\u591a\u534a\u662f\u65e5\u672c\u4eba\u540d
    : null;
  if (lang && lang !== L.lang) el.lang = lang;
  else el.removeAttribute('lang');
};

// 地名换成当前语言（map.js 加载地图数据后立即调用）。原来的中文名留在 zh 里：搜索、导入备份仍认中文名
export const localizePlaces = data => {
  if (!L) return;
  for (const x of [...data.provinces, ...data.units]) {
    const p = L.places[x.code];
    x.zh = { name: x.name, short: x.short };
    if (!p) continue;
    // [全称, 简称（地图标注、按钮用，省略时同全称）, ...搜索别名]
    x.name = p[0];
    x.short = p[1] || p[0];
    x.alias = p.slice(2);
  }
};
