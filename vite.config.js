import { defineConfig } from 'vite';
import { i18n, langOfMode } from './i18n/vite-plugin.js';

// 样式只有几 KB：构建时直接内联进 index.html，省掉一次阻塞首屏渲染的请求。
// CSS 里的资源路径相对于 assets/，内联到 HTML 后要改成相对于 HTML 所在目录（根目录为 ./assets/，外文版子目录为 ../assets/）
const inlineCss = () => ({
  name: 'inline-css',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    for (const [htmlName, html] of Object.entries(bundle)) {
      if (!htmlName.endsWith('.html')) continue;
      const up = htmlName.includes('/') ? '../' : './';
      for (const [name, file] of Object.entries(bundle)) {
        if (!name.endsWith('.css')) continue;
        const link = new RegExp(`<link rel="stylesheet"[^>]*href="${up.replace(/\./g, '\\.')}${name.replace(/[.$]/g, '\\$&')}"[^>]*>`);
        if (!link.test(html.source)) continue;
        const css = file.source.replace(/url\(\.\//g, `url(${up}assets/`);
        html.source = html.source.replace(link, () => `<style>${css}</style>`);
        delete bundle[name];
      }
    }
  },
});

// 相对路径部署：dist/ 可以放在任意子路径下（如 GitHub Pages 的 /仓库名/）
// 语言：`vite build` 为中文版；`vite build --mode en|ja|ko` 为外文版（见 i18n/vite-plugin.js）
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [i18n(langOfMode(mode)), inlineCss()],
  // 地图数据较大（约 200KB）：整份以 JSON.parse("...") 形式输出，比写成 JS 对象字面量解析更快
  json: { stringify: true },
}));
