// 足迹导入的后台线程：读文件、找城市、统计，不卡页面。
// 读过的轨迹点留在这里，用户改「需要重新分析」的参数时不用再读一遍文件。
//
// 收到：{ type: 'init', fine }                    地图精细轮廓（map-fine.json）
//       { type: 'files', files: [File], params }  读文件并分析
//       { type: 'analyze', params }               用已读的轨迹按新参数重新分析
// 发出：{ type: 'progress', phase: 'read' | 'analyze', ratio, name }
//       { type: 'result', cities, stats, files: [{ name, format, points, error, detail, inner }] }
//
// 格式按内容判断，不看扩展名（扩展名常被改、被聊天软件加后缀）：
//   ZIP（含 KMZ、Google Takeout、Apple 健康、Strava 导出、世界迷雾 Sync 打包）→ 里面的文件逐个识别；有世界迷雾瓦片的按世界迷雾算
//   gzip（Strava 导出的 .fit.gz / .gpx.gz）→ 解压后识别
//   FIT → fit.js；XML → GPX / KML / TCX；JSON → json.js；NMEA、IGC、OwnTracks → lines.js；其余按 CSV
import { CityIndex } from './geo.js';
import { Points, ParseError, parseGpx, parseCsv, sniffText } from './parse.js';
import { parseFwss, isTileName } from './fwss.js';
import { openZip, isZip, isGzip, gunzip } from './zip.js';
import { isFit, parseFit } from './fit.js';
import { parseKml, parseTcx } from './xml.js';
import { parseJson } from './json.js';
import { looksNmea, parseNmea, looksIgc, parseIgc, looksOwnTracksRec, parseOwnTracksRec } from './lines.js';
import { analyze } from './analyze.js';

let index = null;
let pts = new Points();
let fwss = null;
let files = [];

export const _points = () => pts; // 测试用

const progress = (phase, ratio, name = '') => postMessage({ type: 'progress', phase, ratio, name });

// 压缩包里这些文件不用看：图片、视频、网页、说明文件……
const SKIP = /\.(jpe?g|png|gif|heic|webp|mp4|mov|html?|css|js|pdf|md|ico|svg|db|sqlite|mp3|m4a)$/i;
const MAX_DEPTH = 3;

const addFwss = res => {
  for (const [code, px] of res.cities) fwss.set(code, (fwss.get(code) ?? 0) + px);
  return { format: 'fwss', points: [...res.cities.values()].reduce((a, b) => a + b, 0), cities: res.cities.size };
};

// 读一个文件（或压缩包里的一个文件），返回 { format, points }；读不了时抛出带 code 的错误
export const readBlob = async (blob, name, report, depth = 0) => {
  if (!blob.size) throw new ParseError('empty');
  const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  if (isZip(head)) return readZip(blob, name, report, depth);
  if (isGzip(head)) {
    if (depth >= MAX_DEPTH) throw new ParseError('zip');
    return readBlob(await gunzip(blob), name.replace(/\.gz$/i, ''), report, depth + 1);
  }
  if (isFit(head)) return parseFit(blob, pts);
  const onBytes = b => report(b / blob.size);
  const text = (await sniffText(blob)).replace(/^﻿/, '').trimStart();
  if (text.startsWith('<')) {
    const root = /<(?:\w+:)?(gpx|kml|TrainingCenterDatabase)\b/i.exec(text)?.[1]?.toLowerCase();
    if (root === 'gpx') return parseGpx(blob, pts, onBytes);
    if (root === 'kml') return parseKml(blob, pts, onBytes);
    if (root === 'trainingcenterdatabase') return parseTcx(blob, pts, onBytes);
    throw new ParseError('xml', /<(?:\w+:)?([\w-]+)/.exec(text.replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>/g, ''))?.[1] ?? '');
  }
  if (text.startsWith('{') || text.startsWith('[')) return parseJson(blob, pts, onBytes);
  if (looksOwnTracksRec(text)) return parseOwnTracksRec(blob, pts, onBytes);
  if (looksNmea(text)) return parseNmea(blob, pts, onBytes);
  if (looksIgc(text)) return parseIgc(blob, pts, onBytes);
  if (/[\0-\x08\x0e-\x1a]/.test(text.slice(0, 1024))) throw new ParseError('binary');
  return parseCsv(blob, pts, onBytes);
};

const readZip = async (blob, name, report, depth) => {
  if (depth >= MAX_DEPTH) throw new ParseError('zip');
  const entries = await openZip(blob);
  // 世界迷雾快照（.fwss）里只有 Model/*/ 下是迹点瓦片（Model/# 是校验、Model/~ 是缩放层）；Sync 打包里有 Sync/ 文件夹时只看它
  const lower = e => e.name.toLowerCase();
  const scope = entries.some(e => lower(e).includes('model/*/')) ? e => lower(e).includes('model/*/')
    : entries.some(e => lower(e).includes('sync/')) ? e => lower(e).includes('sync/') : () => true;
  const tiles = entries.filter(e => isTileName(e.name) && scope(e));
  let others = entries.filter(e => !isTileName(e.name) && !SKIP.test(e.name) && !/(^|\/)(__MACOSX|\.)/.test(e.name) && e.usize > 0);
  // KMZ：Google 地球只读第一个 .kml，其余忽略（里面的 .kml 可能是同一份的不同版本）
  if (/\.kmz$/i.test(name)) {
    const kml = others.find(e => /\.kml$/i.test(e.name));
    if (kml) others = [kml];
  }
  let format = null, points = 0, inner = 0, cities = 0;
  const errors = [];
  if (tiles.length) {
    const r = addFwss(await parseFwss(tiles, index, f => report(f * 0.5)));
    format = 'fwss';
    points += r.points;
    cities = r.cities;
  }
  const total = others.reduce((a, e) => a + e.size, 0) || 1;
  const base = tiles.length ? 0.5 : 0, span = tiles.length ? 0.5 : 1;
  let done = 0;
  for (const e of others) {
    const sub = f => report(base + span * (done + f * e.size) / total);
    try {
      const before = pts.n;
      const r = await readBlob(await e.open(), e.name, sub, depth + 1);
      if (r.format === 'fwss') { points += r.points; cities += r.cities; format = 'fwss'; }
      else if (pts.n > before) {
        points += pts.n - before;
        inner++;
        format = format == null || format === r.format ? r.format : format === 'fwss' ? 'fwss' : 'mixed';
      }
    } catch (err) {
      // 压缩包里认不出的文件（说明、设置……）不算错，只有全都认不出时才报
      if (err.code === 'zip-encrypted' || err.code === 'zip-method') throw err;
      errors.push(`${e.name}: ${err.code ?? err.message}`);
    }
    done += e.size;
  }
  if (!points) throw new ParseError(tiles.length ? 'fwss-empty' : 'zip-nothing', errors.slice(0, 3).join('; '));
  return { format, points, inner, cities, container: 'zip' };
};

const run = params => {
  progress('analyze', 0);
  const res = analyze(pts, index, params, fwss, r => progress('analyze', r));
  postMessage({ type: 'result', ...res, files });
};

onmessage = async ({ data: msg }) => {
  try {
    if (msg.type === 'init') {
      index = new CityIndex(msg.fine);
      return;
    }
    if (msg.type === 'files') {
      pts = new Points();
      fwss = new Map();
      files = [];
      // 直接拖进来的 Sync 文件夹：瓦片文件合在一起按世界迷雾算
      const tiles = msg.files.filter(f => isTileName(f.name));
      const rest = msg.files.filter(f => !isTileName(f.name));
      const total = msg.files.length;
      if (tiles.length) {
        try {
          const r = addFwss(await parseFwss(tiles.map(f => ({ name: f.name, size: f.size, open: async () => f })), index,
            f => progress('read', f * tiles.length / total, 'Sync')));
          files.push({ name: tiles.length > 1 ? `Sync (${tiles.length})` : tiles[0].name, ...r });
        } catch (err) {
          files.push({ name: 'Sync', error: err.code ?? 'unknown', detail: err.detail ?? '' });
        }
      }
      for (let i = 0; i < rest.length; i++) {
        const f = rest[i];
        const report = r => progress('read', (tiles.length + i + Math.min(1, r)) / total, f.name);
        try {
          const before = pts.n;
          const r = await readBlob(f, f.name, report);
          files.push({ name: f.name, ...r });
          if (r.format !== 'fwss' && pts.n === before) files.at(-1).error = 'no-points';
        } catch (err) {
          files.push({ name: f.name, error: err.code ?? 'unknown', detail: err.detail ?? String(err.message ?? err) });
        }
      }
      run(msg.params);
      return;
    }
    if (msg.type === 'analyze') run(msg.params);
  } catch (err) {
    postMessage({ type: 'error', message: String(err?.message ?? err) });
  }
};
