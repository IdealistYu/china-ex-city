// 页面（index.html）的英文版：构建时由中文页面自动翻译生成（见 ../html.js）。
//   text：中文段落 → 译文（键是去掉首尾空白的原文，标签之间的文字与属性值都在这里）
//   jsonld：结构化数据；preload：首屏预加载的字体文件；replace：结构不同的整段替换
import { commonReplace } from '../page-common.js';

export default {
  preload: ['cityex-en.woff2', 'cityex-en-bold.woff2'], // 粗体用于首屏的站名与等级数字：一起预加载，免得晚到后换字体时面板跳动
  replace: commonReplace({ share: 'Share…' }),
  jsonld: {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'CN City Level',
    url: 'https://china.loveyou.moe/en/',
    description: 'Mark the 370 cities of China you’ve been to, color them by how well you know them — lived, stayed, visited, alighted, passed through — and create a map of your footprints across China or any province.',
    applicationCategory: 'TravelApplication',
    operatingSystem: 'Any',
    inLanguage: 'en',
    image: 'https://china.loveyou.moe/og.jpg',
    featureList: ['Mark 370 Chinese cities on a country and province map', 'Five levels that add up to your Lv', 'Export a China map or a province map as an image', '33 collectible achievements', 'Share your map with a link', 'Data stays in your browser, with JSON backup'],
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  },
  text: {
    // ---------- 标题与搜索、分享预览 ----------
    '城市制霸 - 标记你去过的中国城市，生成城市足迹地图': 'CN City Level – Map every Chinese city you’ve been to',
    '标记你去过的每一座中国城市，按居住、短居、游玩、出差、路过给城市上色，生成你的城市足迹地图':
      'Mark every Chinese city you’ve been to, color them as lived, stayed, visited, alighted or passed through, and create your own map of China.',
    '城市制霸,中国制霸,足迹地图,去过的城市,旅行足迹,城市打卡,中国地图涂色,旅行地图生成':
      'China travel map,cities visited,China map,travel tracker,been map,visited cities map,China city map,travel footprint',
    '城市制霸': 'CN City Level',
    '城市制霸 · 标记你去过的每一座中国城市': 'CN City Level · Map every Chinese city you’ve been to',
    '370 座城市，按居住、短居、游玩、出差、路过涂色，一键生成你的城市足迹地图。': '370 cities, five levels — lived, stayed, visited, alighted, passed through. Make your China travel map in a click.',
    '城市制霸：一张标记了去过城市的中国地图': 'CN City Level: a map of China with visited cities colored in',

    // ---------- 顶栏 ----------
    '当前位置': 'Location',
    '复位视图': 'Reset view',
    '搜索城市、省份或拼音': 'Search cities or provinces',
    '搜索城市或省份': 'Search cities or provinces',
    '语言 Language': 'Language 语言',
    '使用说明': 'Help',
    '成就': 'Achievements',
    'GitHub 代码仓库': 'Source code on GitHub',
    '保存全国图': 'Save China map',
    '分享我的制霸图': 'Share my map',

    // ---------- 地图、面板 ----------
    '标记三沙市（南海诸岛）': 'Mark Sansha (South China Sea Islands)',
    '三沙': 'Sansha',
    '南海诸岛': 'South China Sea Islands',
    '收起面板': 'Collapse panel',
    '足迹分享': 'Shared map',
    '的城市制霸图': '’s map',
    '分': 'Lv',
    '点击省份进入，给去过的城市标记等级': 'Tap a province, then mark the cities you’ve been to',
    '数据只保存在本浏览器': 'Your data stays in this browser',
    '导出为 JSON 文件，可在本地编辑后再导入': 'Export as a JSON file (you can edit it and import it again)',
    '导出': 'Export',
    '导入': 'Import',
    '清空全部标记': 'Clear all marks',
    '清空': 'Clear',
    '欢迎第': 'You’re visitor No.',
    '位旅行者到访本站~': '— welcome!',
    '画笔': 'Brush',
    '选中后点城市直接涂色': 'pick one, then tap cities to paint',
    '创建我的城市制霸图': 'Create my own map',
    '免费 · 无需注册 · 标记你去过的每一座城市': 'Free · No sign-up · Mark every city you’ve been to',

    // ---------- 弹窗 ----------
    '导出的图片': 'Exported image',
    '手机端可长按图片保存': 'On a phone, long-press the image to save it',
    '关闭': 'Close',
    '分享我的城市制霸图': 'Share my map',
    '昵称': 'Nickname',
    '（可选，最多 12 个字）': '(optional, up to 12 characters)',
    '例如：小明': 'e.g. Alex',
    '分享链接': 'Share link',
    '复制链接': 'Copy link',
    '提示：点击复制链接，分享给好友吧~': 'Tip: copy the link and send it to your friends!',
    '导入数据': 'Import data',
    '导入备份，或从足迹轨迹自动识别': 'Import a backup, or detect cities from your tracks',
    '本站如何处理你的数据': 'How we handle your data',
    '拖入文件，或点击选择': 'Drop files here, or click to choose',
    '本站备份 .json': 'Backup .json',
    '轨迹 GPX / KML / FIT / CSV 等': 'Tracks: GPX / KML / FIT / CSV…',
    'Google 时间轴': 'Google Timeline',
    '世界迷雾': 'Fog of World',
    '文件只在你的浏览器里处理，不会上传': 'Files are processed in your browser and never uploaded',
    '合并': 'Merge',
    '保留现有标记，同一城市取较高的等级': 'Keep existing marks; for the same city, keep the higher level',
    '替换': 'Replace',
    '清空现有标记，只保留文件里的': 'Clear existing marks and keep only those in the file',
    '取消': 'Cancel',
    '导出数据': 'Export data',
    '当前浏览器不支持下载文件，请复制下面的内容保存到备忘录等地方，之后可粘贴成 .json 文件导入。':
      'This browser can’t download files. Copy the text below and keep it somewhere safe (e.g. a note); you can paste it into a .json file and import it later.',
    '复制': 'Copy',
    '清空全部标记？': 'Clear all marks?',
    '先导出备份': 'Export a backup first',

    // ---------- 不执行 JS 的爬虫 ----------
    '城市制霸：标记你去过的每一座中国城市': 'CN City Level: map every Chinese city you’ve been to',
    '免费的在线足迹地图工具：在中国地图上标记去过的 370 座城市，按居住、短居、游玩、出差、路过五个等级上色，自动统计分数、解锁成就，生成全国或单省的足迹分享图，并可通过链接分享给朋友查看。无需注册，数据只保存在你自己的浏览器里。':
      'A free online travel map: mark the 370 cities of China you’ve been to on a map, color them in five levels — lived, stayed, visited, alighted, passed through — level up, unlock achievements, export a map of China or of a single province, and share it with friends via a link. No sign-up; your data stays in your own browser.',
    '城市制霸需要开启 JavaScript 才能使用。': 'CN City Level needs JavaScript to run.',
    '查看使用说明': 'Read the help page',

    // ---------- 成就页 ----------
    '返回地图': 'Back to map',
    '筛选': 'Filter',
    '全部': 'All',
    '已解锁': 'Unlocked',
    '未解锁': 'Locked',
    '全部标为已看': 'Mark all as seen',
    '全部已看': 'All seen',
    '点击任意处关闭': 'Tap anywhere to close',
  },
};
