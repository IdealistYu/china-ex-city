// 成就：全部由当前标记数据推算，不单独存档（导入备份、多标签页同步后自动一致）。
// 每个成就：id、类别、名称、说明、稀有度（bronze / silver / gold / legend）、卡面文字、目标值、进度函数；
// egg 为彩蛋：不计入总进度，解锁前名称、条件、进度都不透露
import { units, provinces } from './map.js';
import { t } from './i18n.js';

export const TIERS = {
  bronze: t('铜'),
  silver: t('银'),
  gold: t('金'),
  legend: t('传说'),
};

export const CATEGORIES = [
  { id: 'count', name: t('足迹') },
  { id: 'province', name: t('省份') },
  { id: 'level', name: t('等级') },
  { id: 'geo', name: t('区域') },
  { id: 'nature', name: t('山河') },
  { id: 'score', name: t('分数') },
];

// 省会（不含直辖市、港澳台）
const CAPITALS = [
  '130100', '140100', '150100', '210100', '220100', '230100', '320100', '330100', '340100', '350100',
  '360100', '370100', '410100', '420100', '430100', '440100', '450100', '460100', '510100', '520100',
  '530100', '540100', '610100', '620100', '630100', '640100', '650100',
];
const MUNICIPALITIES = ['110000', '120000', '310000', '500000'];
const HMT = ['810000', '820000', '710000'];
// 四极：东（佳木斯·抚远）、西（克孜勒苏·乌恰）、南（三沙）、北（大兴安岭·漠河）
const EXTREMES = ['230800', '653000', '460300', '232700'];
const JIANGNAN = ['310000', '320100', '320200', '320400', '320500', '330100', '330200', '330400', '330500', '330600'];
// 行政大区：省级代码首位（港澳台为 7、8）
const REGIONS = ['1', '2', '3', '4', '5', '6', '78'];
const NORTHWEST = ['610000', '620000', '630000', '640000', '650000'];
const NORTHEAST = ['210000', '220000', '230000'];
// 长三角中心区 27 城（《长江三角洲区域一体化发展规划纲要》）
const YRD = [
  '310000', '320100', '320200', '320400', '320500', '320600', '321000', '321100', '320900', '321200',
  '330100', '330200', '330300', '330500', '330400', '330600', '330700', '330900', '331000',
  '340100', '340200', '340500', '340700', '340800', '341100', '341700', '341800',
];
// 粤港澳大湾区：珠三角 9 市 + 香港、澳门
const GBA = ['440100', '440300', '440400', '440600', '441300', '441900', '442000', '440700', '441200', '810000', '820000'];
// 环渤海沿海城市：大连、营口、盘锦、锦州、葫芦岛、秦皇岛、唐山、沧州、天津、滨州、东营、潍坊、烟台
const BOHAI = ['210200', '210800', '211100', '210700', '211400', '130300', '130200', '130900', '120000', '371600', '370500', '370700', '370600'];
// 成都平原经济区：成都、德阳、绵阳、遂宁、乐山、雅安、眉山、资阳
const CHENGDU = ['510100', '510600', '510700', '510900', '511100', '511800', '511400', '512000'];
// 关中：西安、宝鸡、咸阳、渭南、铜川
const GUANZHONG = ['610100', '610300', '610400', '610500', '610200'];
const LINGNAN = ['440000', '450000', '460000'];
// 长江干流：青、藏、川、滇、渝、鄂、湘、赣、皖、苏、沪
const YANGTZE = ['630000', '540000', '510000', '530000', '500000', '420000', '430000', '360000', '340000', '320000', '310000'];
// 黄河：青、川、甘、宁、蒙、晋、陕、豫、鲁
const YELLOW_RIVER = ['630000', '510000', '620000', '640000', '150000', '140000', '610000', '410000', '370000'];
// 大陆沿海：辽、冀、津、鲁、苏、沪、浙、闽、粤、桂、琼
const COAST = ['210000', '130000', '120000', '370000', '320000', '310000', '330000', '350000', '440000', '450000', '460000'];
// 五岳：泰山（泰安）、华山（渭南）、衡山（衡阳）、恒山（大同）、嵩山（郑州）
const FIVE_PEAKS = ['370900', '610500', '430400', '140200', '410100'];
// 河西走廊：武威、金昌、张掖、酒泉、嘉峪关
const HEXI = ['620600', '620300', '620700', '620900', '620200'];
// 四大佛教名山：五台山（忻州）、峨眉山（乐山）、普陀山（舟山）、九华山（池州）
const BUDDHIST = ['140900', '511100', '330900', '341700'];
// 沙漠胜地：沙坡头（中卫）、鸣沙山（酒泉）、巴丹吉林（阿拉善）、响沙湾（鄂尔多斯）
const DESERTS = ['640500', '620900', '152900', '150600'];

const count = codes => ctx => codes.filter(c => ctx.lv[c]).length;
const provincesLit = codes => ctx => codes.filter(p => ctx.litProvinces.has(p)).length;
const citiesIn = province => ctx => units.filter(u => u.province === province && ctx.lv[u.code]).length;

const DEFS = [
  // 足迹：去过的城市数
  { id: 'c1', cat: 'count', tier: 'bronze', name: t('迈出第一步'), desc: t('点亮第一座城市'), goal: 1, of: c => c.visited },
  { id: 'c10', cat: 'count', tier: 'bronze', name: t('初出茅庐'), desc: t('去过 10 座城市'), goal: 10, of: c => c.visited },
  { id: 'c30', cat: 'count', tier: 'silver', name: t('走南闯北'), desc: t('去过 30 座城市'), goal: 30, of: c => c.visited },
  { id: 'c50', cat: 'count', tier: 'silver', name: t('见多识广'), desc: t('去过 50 座城市'), goal: 50, of: c => c.visited },
  { id: 'c100', cat: 'count', tier: 'gold', name: t('百城之旅'), desc: t('去过 100 座城市'), goal: 100, of: c => c.visited },
  { id: 'c200', cat: 'count', tier: 'gold', name: t('行万里路'), desc: t('去过 200 座城市'), goal: 200, of: c => c.visited },
  { id: 'c300', cat: 'count', tier: 'gold', name: t('城市收藏家'), desc: t('去过 300 座城市'), goal: 300, of: c => c.visited },
  { id: 'c370', cat: 'count', tier: 'legend', name: t('全国制霸'), desc: t('去过全部 370 座城市'), goal: 370, of: c => c.visited },

  // 省份
  { id: 'p10', cat: 'province', tier: 'bronze', name: t('跨省旅行'), desc: t('在 10 个省级行政区留下足迹'), goal: 10, of: c => c.litProvinces.size },
  { id: 'p20', cat: 'province', tier: 'silver', name: t('半壁江山'), desc: t('在 20 个省级行政区留下足迹'), goal: 20, of: c => c.litProvinces.size },
  { id: 'p34', cat: 'province', tier: 'gold', name: t('神州漫游'), desc: t('在全部 34 个省级行政区留下足迹'), goal: 34, of: c => c.litProvinces.size },
  { id: 'f1', cat: 'province', tier: 'silver', name: t('一省制霸'), desc: t('点亮一个省的全部城市'), goal: 1, of: c => c.fullProvinces },
  { id: 'f5', cat: 'province', tier: 'gold', name: t('五省制霸'), desc: t('点亮五个省的全部城市'), goal: 5, of: c => c.fullProvinces },
  { id: 'f10', cat: 'province', tier: 'legend', name: t('十省制霸'), desc: t('点亮十个省的全部城市'), goal: 10, of: c => c.fullProvinces },

  // 等级
  { id: 'l5a', cat: 'level', tier: 'bronze', name: t('安家落户'), desc: t('有一座标记为「居住」的城市'), goal: 1, of: c => c.counts[5] },
  { id: 'l5b', cat: 'level', tier: 'silver', name: t('四海为家'), desc: t('在 3 座城市居住过'), goal: 3, of: c => c.counts[5] },
  { id: 'l4', cat: 'level', tier: 'silver', name: t('候鸟'), desc: t('在 5 座城市短居过'), goal: 5, of: c => c.counts[4] },
  { id: 'l3a', cat: 'level', tier: 'silver', name: t('旅行家'), desc: t('游玩过 30 座城市'), goal: 30, of: c => c.counts[3] },
  { id: 'l3b', cat: 'level', tier: 'gold', name: t('徐霞客'), desc: t('游玩过 100 座城市'), goal: 100, of: c => c.counts[3] },
  { id: 'l2', cat: 'level', tier: 'silver', name: t('空中飞人'), desc: t('出差去过 20 座城市'), goal: 20, of: c => c.counts[2] },
  { id: 'l1', cat: 'level', tier: 'silver', name: t('匆匆过客'), desc: t('路过 30 座城市'), goal: 30, of: c => c.counts[1] },

  // 区域
  { id: 'g-muni', cat: 'geo', tier: 'silver', name: t('直辖市巡礼'), desc: t('去过北京、天津、上海、重庆'), goal: 4, of: count(MUNICIPALITIES) },
  { id: 'g-hmt', cat: 'geo', tier: 'gold', name: t('港澳台之旅'), desc: t('去过香港、澳门、台湾'), goal: 3, of: count(HMT) },
  { id: 'g-cap10', cat: 'geo', tier: 'bronze', name: t('省会打卡'), desc: t('去过 10 个省会城市'), goal: 10, of: count(CAPITALS) },
  { id: 'g-cap', cat: 'geo', tier: 'gold', name: t('代天巡狩'), desc: t('去过全部 27 个省会城市'), goal: 27, of: count(CAPITALS) },
  { id: 'g-region', cat: 'geo', tier: 'silver', name: t('大区巡游'), desc: t('华北、东北、华东、中南、西南、西北、港澳台各去过至少一座城市'), goal: REGIONS.length,
    of: c => REGIONS.filter(r => [...c.litProvinces].some(p => r.includes(p[0]))).length },
  { id: 'g-nw', cat: 'geo', tier: 'silver', name: t('丝绸之路'), desc: t('西北五省区（陕、甘、宁、青、新）都留下足迹'), goal: 5, of: provincesLit(NORTHWEST) },
  { id: 'g-ne', cat: 'geo', tier: 'bronze', name: t('闯关东'), desc: t('东北三省（辽、吉、黑）都留下足迹'), goal: 3, of: provincesLit(NORTHEAST) },
  { id: 'g-jn', cat: 'geo', tier: 'silver', name: t('烟雨江南'), desc: t('去过上海、南京、苏州、无锡、常州、杭州、宁波、嘉兴、湖州、绍兴'), goal: 10, of: count(JIANGNAN) },
  { id: 'g-yrd', cat: 'geo', tier: 'gold', name: t('鱼米之乡'), desc: t('去过长三角中心区全部 27 座城市'), goal: 27, of: count(YRD) },
  { id: 'g-gba', cat: 'geo', tier: 'silver', name: t('长桥卧波'), desc: t('去过粤港澳大湾区全部 11 座城市（珠三角 9 市与香港、澳门）'), goal: 11, of: count(GBA) },
  { id: 'g-bohai', cat: 'geo', tier: 'gold', name: t('东临碣石'), desc: t('去过环渤海全部 13 座沿海城市（大连至烟台）'), goal: 13, of: count(BOHAI) },
  { id: 'g-chengdu', cat: 'geo', tier: 'silver', name: t('天府之国'), desc: t('去过成都平原全部 8 座城市'), goal: 8, of: count(CHENGDU) },
  { id: 'g-henan', cat: 'geo', tier: 'silver', name: t('逐鹿中原'), desc: t('在河南去过 10 座城市'), goal: 10, of: citiesIn('410000') },
  { id: 'g-guanzhong', cat: 'geo', tier: 'bronze', name: t('八百里秦川'), desc: t('去过关中全部 5 座城市：西安、宝鸡、咸阳、渭南、铜川'), goal: 5, of: count(GUANZHONG) },
  { id: 'g-lingnan', cat: 'geo', tier: 'bronze', name: t('日啖荔枝'), desc: t('广东、广西、海南都留下足迹'), goal: 3, of: provincesLit(LINGNAN) },
  { id: 'g-yunnan', cat: 'geo', tier: 'silver', name: t('彩云之南'), desc: t('在云南去过 8 座城市'), goal: 8, of: citiesIn('530000') },

  // 山河
  { id: 'g-ext', cat: 'nature', tier: 'gold', name: t('八荒四极'), desc: t('去过四极所在的城市：佳木斯、克孜勒苏、三沙、大兴安岭'), goal: 4, of: count(EXTREMES) },
  { id: 'n-yangtze', cat: 'nature', tier: 'gold', name: t('大江东去'), desc: t('长江干流流经的 11 个省级行政区（青、藏、川、滇、渝、鄂、湘、赣、皖、苏、沪）都留下足迹'), goal: 11, of: provincesLit(YANGTZE) },
  { id: 'n-yellow', cat: 'nature', tier: 'gold', name: t('黄河远上'), desc: t('黄河流经的 9 个省区（青、川、甘、宁、蒙、晋、陕、豫、鲁）都留下足迹'), goal: 9, of: provincesLit(YELLOW_RIVER) },
  { id: 'n-coast', cat: 'nature', tier: 'gold', name: t('海纳百川'), desc: t('大陆沿海 11 个省级行政区（辽、冀、津、鲁、苏、沪、浙、闽、粤、桂、琼）都留下足迹'), goal: 11, of: provincesLit(COAST) },
  { id: 'n-yue', cat: 'nature', tier: 'silver', name: t('五岳归来'), desc: t('去过五岳所在的城市：泰安、渭南、衡阳、大同、郑州'), goal: 5, of: count(FIVE_PEAKS) },
  { id: 'n-hexi', cat: 'nature', tier: 'silver', name: t('西出阳关'), desc: t('去过河西走廊全部 5 座城市：武威、金昌、张掖、酒泉、嘉峪关'), goal: 5, of: count(HEXI) },
  { id: 'n-buddha', cat: 'nature', tier: 'silver', name: t('晨钟暮鼓'), desc: t('去过四大佛教名山所在的城市：忻州、乐山、舟山、池州'), goal: 4, of: count(BUDDHIST) },
  { id: 'n-desert', cat: 'nature', tier: 'silver', name: t('大漠孤烟'), desc: t('去过四处沙漠胜地所在的城市：中卫（沙坡头）、酒泉（鸣沙山）、阿拉善（巴丹吉林）、鄂尔多斯（响沙湾）'), goal: 4, of: count(DESERTS) },
  { id: 'n-grass', cat: 'nature', tier: 'silver', name: t('风吹草低'), desc: t('在内蒙古去过 5 座城市'), goal: 5, of: citiesIn('150000') },
  { id: 'n-tianshan', cat: 'nature', tier: 'silver', name: t('天山南北'), desc: t('在新疆去过 5 座城市'), goal: 5, of: citiesIn('650000') },

  // 分数
  { id: 's100', cat: 'score', tier: 'bronze', name: t('百分选手'), desc: t('总分达到 100 分'), goal: 100, of: c => c.score },
  { id: 's500', cat: 'score', tier: 'silver', name: t('高分玩家'), desc: t('总分达到 500 分'), goal: 500, of: c => c.score },
  { id: 's1000', cat: 'score', tier: 'gold', name: t('千分大师'), desc: t('总分达到 1000 分'), goal: 1000, of: c => c.score },
  { id: 's1850', cat: 'score', tier: 'legend', name: t('彭祖再世'), desc: t('恭喜您活到了370岁！'), goal: 1850, of: c => c.score, egg: true }, // 与等级类成就互斥（全部居住时其他等级为 0），只作彩蛋
];

// 推算所需的汇总数据
const contextOf = lv => {
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const litProvinces = new Set();
  const perProvince = new Map();
  let score = 0, visited = 0;
  for (const u of units) {
    const l = lv[u.code] ?? 0;
    const p = perProvince.get(u.province) ?? { total: 0, lit: 0 };
    p.total++;
    if (l) {
      counts[l]++;
      score += l;
      visited++;
      p.lit++;
      litProvinces.add(u.province);
    }
    perProvince.set(u.province, p);
  }
  // 全制霸只算有多座城市的省（直辖市、港澳台去过一次就算"全部"，不计入）
  const fullProvinces = provinces.filter(p => !p.single && perProvince.get(p.code)?.lit === perProvince.get(p.code)?.total).length;
  return { lv, counts, score, visited, litProvinces, fullProvinces };
};

// 每个成就的当前进度：{ ...定义, value（封顶到 goal）, done }
export const evaluate = levels => {
  const ctx = contextOf(levels);
  return DEFS.map(d => {
    const value = Math.min(d.goal, d.of(ctx));
    return { ...d, value, done: value >= d.goal };
  });
};

export const unlockedIds = levels => new Set(evaluate(levels).filter(a => a.done).map(a => a.id));
