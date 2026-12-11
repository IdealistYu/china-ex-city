// 语言提示（浏览器首选语言是站内另一种语言时，顶栏下方提示一次，不自动跳转）：
// 构建时生成一小段内联脚本，放在主脚本之前、语言菜单之后同步执行，提示条随首帧一起出现。
// 放在主脚本里的话要等它下载执行完才出现，慢网速下会晚 1～2 秒，还会成为「最大内容绘制」（英文浏览器测中文页 LCP 2.3 s）。
// 提示文字用用户自己的语言写（当前页面的字体子集没有这些字，用系统字体）；关掉或用菜单换过语言后记在 localStorage，不再出现
// （菜单换语言时也会记下，见 src/lang-switch.js）
import { LANGUAGES, HINT_KEY } from './languages.js';

const HINTS = Object.fromEntries(LANGUAGES.map(l => [l.code, l.hint]));

// 浏览器语言都不在站内（法语、德语等）时按英文：英文最通用
const code = `(()=>{
const K=${JSON.stringify(HINT_KEY)},H=${JSON.stringify(HINTS)};
try{if(localStorage.getItem(K))return}catch(e){return}
const m=document.getElementById('lang-menu');if(!m)return;
const tags=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language];
let want='en';for(const t of tags){const c=String(t).toLowerCase().split('-')[0];if(H[c]){want=c;break}}
const cur=m.querySelector('[aria-current]');
const link=(!cur||cur.getAttribute('hreflang').split('-')[0]!==want)&&m.querySelector('a[hreflang^="'+want+'"]');if(!link)return;
const h=H[want],remember=()=>{try{localStorage.setItem(K,'1')}catch(e){}};
const bar=document.createElement('div');bar.id='lang-hint';bar.lang=link.getAttribute('hreflang');bar.setAttribute('role','note');
bar.innerHTML='<span></span><a></a><button type="button">×</button>';
bar.querySelector('span').textContent=h[0];
const go=bar.querySelector('a');go.textContent=h[1]+' →';go.href=link.getAttribute('href');go.hreflang=bar.lang;
go.addEventListener('click',()=>{remember();if(location.hash)go.hash=location.hash});
const x=bar.querySelector('button');x.setAttribute('aria-label',h[2]);x.title=h[2];
x.addEventListener('click',()=>{remember();bar.remove()});
document.body.append(bar)})();`.replace(/\n/g, '');

// 插在主脚本（type="module"）前面
export const injectHint = html => html.replace(/(\s*)<script type="module"/, (m, sp) => `${sp}<script>${code}</script>${m}`);
