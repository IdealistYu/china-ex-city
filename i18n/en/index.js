// 英文语言包：只被英文版打包（vite build --mode en），中文版不包含
import strings from './strings.js';
import places from './places.js';
import { measureWith, makeScore } from '../shared.js';

const FAMILY = 'CityEx EN';

export default {
  lang: 'en',
  number: n => n.toLocaleString('en-US'), // 英文习惯：1,850
  strings,
  places,
  font: {
    family: FAMILY,
    canvas: `'${FAMILY}','Arial Narrow',Arial,sans-serif`, // 导出图片
    bold: true,                                             // 有单独的粗体字重，导出前要一起加载
  },
  layout: {
    labelPx: 13,          // 省视图城市名字号（中文 13）
    provLabelPx: 14,      // 全国视图放大后的省名字号
    scales: [1, 0.88, 0.76],   // 放不下时逐级缩小（英文名长，多一级）
    exportScale: 0.92,    // 单省导出图的城市名字号相对中文
    exportScales: [1, 0.85, 0.72],
    measure: measureWith(`'${FAMILY}'`),
  },
  exportImage: {
    // 单省全部点亮时的印章：竖长印章（内框约 66×182），英文沿长边写一行
    stamp: { lines: ['ALL CLEAR'], size: 34, gap: 0, attrs: ' transform="rotate(-90)" font-weight="bold"' },
  },
  score: makeScore(),
};
