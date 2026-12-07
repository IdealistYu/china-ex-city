// 韩文语言包：只被韩文版打包（vite build --mode ko），中文版不包含
import strings from './strings.js';
import places from './places.js';
import { measureWith, makeScore } from '../shared.js';

const FAMILY = 'CityEx KO';

export default {
  lang: 'ko',
  strings,
  places,
  font: {
    family: FAMILY,
    canvas: `'${FAMILY}','Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif`, // 导出图片
    bold: true,
  },
  layout: {
    labelPx: 12,          // 韩文音节方块比得意黑宽，字号小一点
    provLabelPx: 13,
    scales: [1, 0.86, 0.74],
    exportScale: 0.9,
    exportScales: [1, 0.85, 0.72],
    measure: measureWith(`'${FAMILY}'`),
  },
  exportImage: {
    stamp: { lines: ['완', '전', '정', '복'], size: 40, gap: 42 }, // 완전 정복
  },
  score: makeScore(),
};
