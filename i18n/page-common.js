// 外文页面共用的结构替换（构建插件生成 HTML 时使用，见 html.js）

/**
 * @param share  手机上"用系统分享"按钮的文字（代替复制并打开微信 / QQ）
 * @param hint   分享链接下方的提示（中文版有两种分享方式、各有小标题，不需要这行提示）
 */
export const commonReplace = ({ share, hint }) => [
  // 外文版没有打赏：去掉面板底部的入口和弹窗（src/donate-ui.js 找不到入口时什么也不做）
  [/<button id="donate"[\s\S]*?<\/button>/, ''],
  [/<dialog id="donate-dialog"[\s\S]*?<\/dialog>\n?/, ''],
  // 外文版没有朋友圈分享图：去掉「分享图片」一块；只剩分享链接，小标题也不要
  [/ *<section class="share-part share-image">[\s\S]*?<\/section>\n/, ''],
  [/ *<h3>分享链接<\/h3>\n/, ''],
  [/<div class="share-apps" hidden>[\s\S]*?<\/div>/, `<div class="share-apps" hidden>
          <button type="button" class="btn native">${share}</button>
        </div>
        <p class="share-hint">${hint}</p>`],
];
