// 多语言构建插件（vite.config.js 使用）
//
// 每种语言单独构建一次：`vite build` 是中文版，`vite build --mode en` 等是外文版，输出到 dist/<语言>/。
// 各版本是互相独立的完整打包，没有共享的运行时代码：中文版不包含任何外文内容，外文版也不需要先加载中文。
//
//   virtual:locale  程序里的语言包（src/i18n.js 引用）。中文版是 null；外文版是 i18n/<语言>/index.js
//   <语言>/index.html 外文页面，由 index.html 自动翻译生成（见 html.js），不存盘
//
// 开发服务器（npm run dev）同时提供所有语言：/ 是中文，/en/ /ja/ /ko/ 是外文；
// 开发时语言包按网址在运行时加载（顶层 await），构建后则是直接打包进去的
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FOREIGN } from './languages.js';
import { translateHtml } from './html.js';
import { prerenderStats } from './prerender.js';
import { injectHint } from './hint.js';

const VIRTUAL = 'virtual:locale';
const RESOLVED = '\0virtual:locale';

export const langOfMode = mode => (FOREIGN.includes(mode) ? mode : 'zh');

const pageHtml = async (root, lang, loadPage) => {
  const source = await readFile(resolve(root, 'index.html'), 'utf8');
  return translateHtml(source, lang, await loadPage(lang));
};

export const i18n = lang => {
  let root = process.cwd();
  let command = 'build';
  const htmlId = () => resolve(root, `${lang}/index.html`);
  return {
    name: 'cityex-i18n',
    enforce: 'pre',
    configResolved(config) {
      root = config.root;
      command = config.command;
    },
    resolveId(id) {
      if (id === VIRTUAL) return RESOLVED;
      if (lang !== 'zh' && (id === htmlId() || id === `/${lang}/index.html`)) return htmlId();
      return null;
    },
    async load(id) {
      if (id === RESOLVED) {
        if (command === 'serve') {
          // 开发：同一个服务器提供所有语言，按网址的第一级目录决定
          return `const lang = location.pathname.match(/^\\/(${FOREIGN.join('|')})\\//)?.[1];
const packs = { ${FOREIGN.map(l => `${l}: () => import('/i18n/${l}/index.js')`).join(', ')} };
export default lang ? (await packs[lang]()).default : null;`;
        }
        return lang === 'zh' ? 'export default null;' : `export { default } from '/i18n/${lang}/index.js';`;
      }
      if (lang !== 'zh' && id === htmlId()) {
        // vite.config.js 会被打包到临时目录，这里按项目根目录的绝对路径加载
        const pageUrl = l => `${pathToFileURL(resolve(root, `i18n/${l}/page.js`)).href}?t=${Date.now()}`;
        const { html, missing } = await pageHtml(root, lang, async l => (await import(pageUrl(l))).default);
        if (missing.length) this.warn(`[${lang}] index.html 有 ${missing.length} 段未翻译（保留中文）：\n  ${missing.join('\n  ')}`);
        return html;
      }
      return null;
    },
    // 外文版构建：入口换成外文页面，接着中文版的输出继续写（中文版先构建、负责清空 dist 与复制 public）
    config(_, { command: cmd }) {
      if (lang === 'zh' || cmd !== 'build') return;
      return {
        build: {
          emptyOutDir: false,
          copyPublicDir: false,
          rolldownOptions: { input: resolve(process.cwd(), `${lang}/index.html`) },
        },
      };
    },
    // 所有语言（含中文版）：侧栏统计预渲染进 HTML，首帧即最终高度（见 prerender.js）；语言提示的内联脚本（见 hint.js）
    transformIndexHtml: {
      order: 'pre',
      handler: (html, ctx) => {
        const l = command === 'build' ? lang : ctx.path.match(new RegExp(`^/(${FOREIGN.join('|')})/`))?.[1] ?? 'zh';
        return prerenderStats(html, root, l).then(injectHint);
      },
    },
    configureServer(server) {
      const re = new RegExp(`^/(${FOREIGN.join('|')})(/(index\\.html)?)?(\\?.*)?$`);
      server.middlewares.use(async (req, res, next) => {
        const m = req.url.match(re);
        if (!m) return next();
        if (!m[2]) { // /en → /en/
          res.statusCode = 302;
          res.setHeader('Location', `/${m[1]}/${m[4] ?? ''}`);
          return res.end();
        }
        try {
          const { html, missing } = await pageHtml(server.config.root, m[1], async l => (await server.ssrLoadModule(`/i18n/${l}/page.js`)).default);
          if (missing.length) server.config.logger.warn(`[${m[1]}] index.html 有 ${missing.length} 段未翻译：${missing.join(' | ')}`);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(await server.transformIndexHtml(req.url, html, req.originalUrl));
        } catch (e) {
          next(e);
        }
      });
    },
  };
};
