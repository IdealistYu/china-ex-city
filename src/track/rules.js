// 足迹导入的判定标准：参数、三档预设、按参数给城市定等级。
//
// 参数分两类：
// - stage 'analyze'：影响「轨迹 → 每个城市的统计」，改了要重新分析轨迹（大文件要几秒）；
// - stage 'classify'：只影响「统计 → 等级」，改了立即重算（几毫秒）。
//
// 等级含义按语言版本不同（见 docs/MAINTENANCE.md 第 7 节），所以有两套方案：
// - zh：居住（住过一年以上）/ 短居（一个月以上）/ 游玩、出差（旅行过 / 去过没怎么玩，轨迹分不出，由用户选默认）/ 路过；
// - intl：住过 / 过夜 / 逛过 / 下车换乘 / 路过（与 JapanEx 一致，都能从轨迹判断）。

// key: [默认值, 最小, 最大, 步长, stage, 适用方案（省略为都适用）]
export const PARAMS = {
  // 等级门槛
  livedNights: [300, 1, 3650, 1, 'classify'],
  shortNights: [25, 1, 365, 1, 'classify', 'zh'],
  stayMinutes: [60, 1, 1440, 1, 'classify'],
  stopMinutes: [10, 1, 600, 1, 'classify', 'intl'],
  nightHours: [4, 0.5, 12, 0.5, 'classify'],
  stayLevel: [3, 2, 3, 1, 'classify', 'zh'],          // 停留过的城市标为：3 游玩 / 2 出差
  // 没有时间的轨迹、世界迷雾
  noTimeStayPoints: [200, 1, 100000, 1, 'classify'],
  noTimeStopPoints: [30, 1, 100000, 1, 'classify', 'intl'],
  fwssPixels: [10, 1, 100000, 1, 'classify'],
  flightPassed: [0, 0, 1, 1, 'classify'],             // 坐飞机飞过的城市算路过
  // 怎样算停留、过夜
  slowSpeed: [12, 1, 60, 1, 'analyze'],               // km/h：低于这个速度算在原地活动
  visitGap: [45, 1, 720, 1, 'analyze'],               // 分钟：同一城市两个点间隔不超过这么久，才按速度判断是否停留
  idleHours: [18, 1, 72, 1, 'analyze'],               // 小时：长时间没有记录、但位置没变时，最多算这么久的停留
  idleKm: [1.5, 0.1, 20, 0.1, 'analyze'],             // km：上面的「位置没变」指前后两点相距不超过
  nightStart: [23, 18, 26, 1, 'analyze'],             // 夜间时段（北京时间），26 即次日 2 点
  nightEnd: [6, 3, 12, 1, 'analyze'],
  // 交通识别
  flightSpeed: [380, 200, 1000, 10, 'analyze'],       // km/h：高于这个速度算在飞机上（复兴号最高 350）
  flightAltitude: [5600, 0, 12000, 100, 'analyze'],   // 米：高于这个海拔算在飞机上（0 为不按海拔判断）；唐古拉山口 5231 米
  // 数据清洗
  maxAccuracy: [500, 10, 10000, 10, 'analyze'],       // 米：定位误差大于这个值的点丢掉
  snapKm: [1.5, 0, 10, 0.1, 'analyze'],               // km：海边、边界外这么近的点归到最近的城市
  drift: [1, 0, 1, 1, 'analyze'],                     // 过滤定位漂移（单个点突然跳远又跳回）
  coord: ['wgs84', null, null, null, 'analyze'],      // 坐标系：wgs84 / gcj02 / bd09
  timezone: [8, -12, 14, 0.5, 'analyze'],             // 没写时区的时间按 UTC+?
};
export const COORDS = ['wgs84', 'gcj02', 'bd09'];

// 三档预设只改等级门槛（classify），切换时不用重新分析
export const PRESETS = {
  zh: {
    relaxed: { livedNights: 180, shortNights: 14, stayMinutes: 30, nightHours: 3 },
    standard: { livedNights: 300, shortNights: 25, stayMinutes: 60, nightHours: 4 },
    strict: { livedNights: 365, shortNights: 30, stayMinutes: 120, nightHours: 5 },
  },
  intl: {
    relaxed: { livedNights: 14, stayMinutes: 30, stopMinutes: 5, nightHours: 3 },
    standard: { livedNights: 30, stayMinutes: 60, stopMinutes: 10, nightHours: 4 },
    strict: { livedNights: 90, stayMinutes: 120, stopMinutes: 20, nightHours: 5 },
  },
};
export const PRESET_NAMES = ['relaxed', 'standard', 'strict'];

export const paramsFor = scheme => Object.keys(PARAMS).filter(k => !PARAMS[k][5] || PARAMS[k][5] === scheme);

export const defaults = scheme => {
  const out = {};
  for (const k of paramsFor(scheme)) out[k] = PARAMS[k][0];
  return { ...out, ...PRESETS[scheme].standard };
};

// 把用户填的、或从文件导入的参数整理成合法值：未知的键丢掉，数字限制在范围内
export const sanitizeParams = (scheme, input) => {
  const out = defaults(scheme);
  if (!input || typeof input !== 'object') return out;
  for (const k of paramsFor(scheme)) {
    if (!(k in input)) continue;
    const [, min, max, step] = PARAMS[k];
    if (k === 'coord') {
      if (COORDS.includes(input[k])) out[k] = input[k];
      continue;
    }
    const v = Number(input[k]);
    if (!Number.isFinite(v)) continue;
    out[k] = Math.min(max, Math.max(min, Math.round(v / step) * step));
    out[k] = +out[k].toFixed(2);
  }
  return out;
};

// 当前参数属于哪一档：等级门槛与某档完全相同、其余参数都是默认值时为那一档，否则为 custom
export const presetOf = (scheme, p) => {
  const base = defaults(scheme);
  return PRESET_NAMES.find(name => {
    const want = { ...base, ...PRESETS[scheme][name] };
    return Object.keys(want).every(k => k === 'stayLevel' || want[k] === p[k]);
  }) ?? 'custom';
};

/**
 * 按参数给每个城市定等级。
 * @param cities analyze.js 的结果：[{ code, nights: [小时…], days: [分钟…], points, untimed, flight, fwss }]
 * @returns Map<代码, { level, why }>，why 是判定依据（界面据此写说明），level 为 0 的城市不列出
 */
export const classify = (scheme, cities, p) => {
  const out = new Map();
  for (const c of cities) {
    const nights = c.nights.filter(h => h >= p.nightHours).length;
    const stay = c.days.reduce((m, d) => Math.max(m, d), 0); // 不用 Math.max(...)：数组很长时会栈溢出
    let level = 0, why = null;
    const set = (lv, w) => { if (lv > level) { level = lv; why = w; } };
    // 有时间的轨迹
    if (c.points) {
      if (scheme === 'zh') {
        if (nights >= p.livedNights) set(5, 'lived');
        else if (nights >= p.shortNights) set(4, 'short');
        else if (nights >= 1) set(p.stayLevel, 'night');
        else if (stay >= p.stayMinutes) set(p.stayLevel, 'stay');
        else set(1, 'pass');
      } else {
        if (nights >= p.livedNights) set(5, 'lived');
        else if (nights >= 1) set(4, 'night');
        else if (stay >= p.stayMinutes) set(3, 'stay');
        else if (stay >= p.stopMinutes) set(2, 'stop');
        else set(1, 'pass');
      }
    }
    // 没有时间的轨迹：只能按点数粗略判断
    if (c.untimed) {
      if (c.untimed >= p.noTimeStayPoints) set(scheme === 'zh' ? p.stayLevel : 3, 'untimedMany');
      else if (scheme === 'intl' && c.untimed >= p.noTimeStopPoints) set(2, 'untimedSome');
      else set(1, 'untimedFew');
    }
    if (c.fwss >= p.fwssPixels) set(1, 'fwss');
    if (p.flightPassed && c.flight) set(1, 'flight');
    if (level) out.set(c.code, { level, why, nights, stay });
  }
  return out;
};
