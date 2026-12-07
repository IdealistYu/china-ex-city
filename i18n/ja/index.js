// 日文语言包：只被日文版打包（vite build --mode ja），中文版不包含
import strings from './strings.js';
import places from './places.js';
import { measureWith, makeScore, kanaFold } from '../shared.js';

const FAMILY = 'CityEx JA';

export default {
  lang: 'ja',
  strings,
  places,
  font: {
    family: FAMILY,
    canvas: `'${FAMILY}','Hiragino Sans','Yu Gothic','Meiryo','Noto Sans JP',sans-serif`, // 导出图片
    bold: true,
  },
  layout: {
    labelPx: 12,          // 日文字形比得意黑宽（全角 1em），字号小一点
    provLabelPx: 13,
    scales: [1, 0.86, 0.74],
    exportScale: 0.9,
    exportScales: [1, 0.85, 0.72],
    measure: measureWith(`'${FAMILY}'`),
  },
  exportImage: {
    stamp: { lines: ['全', '制', '覇'], size: 48, gap: 52 },
  },
  // 搜索：片假名与平假名不区分（はるびん 也能搜到 ハルビン）；中文简体字与拼音由 locator.js 兜底
  score: makeScore(kanaFold),
};
