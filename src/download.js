// 触发浏览器下载。App 内置浏览器不支持 <a download>，调用方需另行处理（展示图片或文本让用户长按/复制）：
// 微信、微博、QQ；外文用户常用的 LINE、KakaoTalk、Naver、Daum、Instagram、Facebook
export const canDownload = () => !/weibo|micromessenger|qq\/|\bline\/|kakaotalk|naver\(inapp|daumapps|instagram|fban\/|fbav\/|fb_iab/i.test(navigator.userAgent);

export const download = (url, filename) => {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
};
