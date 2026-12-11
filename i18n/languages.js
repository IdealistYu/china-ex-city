// 网站的语言版本。中文是源语言（网站根目录），其他语言各自一个子目录，单独构建、互不影响。
// 浏览器与 Node（构建插件）共用，只放纯数据
export const SITE = 'https://china.loveyou.moe/';

// hint：浏览器首选这种语言、却打开了别的语言版时的提示（文字、切换、关闭；见 src/lang-switch.js）。
// 写在这里而不是 src/：不会被收进中文字体子集（提示用系统字体显示）
export const LANGUAGES = [
  { code: 'zh', dir: '', html: 'zh-Hans', og: 'zh_CN', label: '简体中文', hint: ['本站有简体中文版', '切换', '关闭'] },
  { code: 'en', dir: 'en/', html: 'en', og: 'en_US', label: 'English', hint: ['This site is available in English', 'Switch', 'Close'] },
  { code: 'ja', dir: 'ja/', html: 'ja', og: 'ja_JP', label: '日本語', hint: ['日本語版もあります', '切り替える', '閉じる'] },
  { code: 'ko', dir: 'ko/', html: 'ko', og: 'ko_KR', label: '한국어', hint: ['한국어판도 있어요', '전환', '닫기'] },
];

// 语言提示「不再出现」的记录（i18n/hint.js 的内联脚本与 src/lang-switch.js 共用）
export const HINT_KEY = 'china-ex-city:lang-hint';

// 外文版本（不含中文）
export const FOREIGN = /* @__PURE__ */ LANGUAGES.filter(l => l.code !== 'zh').map(l => l.code);
