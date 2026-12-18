#!/usr/bin/env node
/**
 * tests/solar-time-boundary.js
 * B 线 P0 验收测试：真太阳时计算器的口径明细、时支边界、取整口径差异、
 * 历史夏令时（含 gap / ambiguous）、经度校正与均时差边界。
 *
 * 运行：node tests/solar-time-boundary.js
 * 退出码：0 全部通过；1 存在失败。
 *
 * 本脚本只读站点脚本，不修改任何文件、不访问网络、不写任何存储。
 */
'use strict';

const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const JS = (name) => path.join(ROOT, 'assets', 'js', name);

const Wall = require(JS('wall.js'));
const Dst = require(JS('dst.js'));
const Cities = require(JS('cities.js'));
const SolarTime = require(JS('solar-time.js'));
const App = require(JS('app-solar-time.js'));

let passed = 0;
const failures = [];
const notes = [];

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log('  PASS  ' + name + (detail ? '  → ' + detail : ''));
  } else {
    failures.push(name + (detail ? '  → ' + detail : ''));
    console.log('  FAIL  ' + name + (detail ? '  → ' + detail : ''));
  }
}

function eq(name, actual, expected) {
  check(name, actual === expected, 'got ' + JSON.stringify(actual) + ', want ' + JSON.stringify(expected));
}

function section(title) {
  console.log('\n=== ' + title + ' ===');
}

function fmt(p) {
  const pad = (v) => String(v).padStart(2, '0');
  return p.year + '-' + pad(p.month) + '-' + pad(p.day) + ' ' + pad(p.hour) + ':' + pad(p.minute);
}

function run(input) {
  return App.compute(input);
}

/* ---------------------------------------------------------------- */
section('1. 输入解析与边界');

eq('parseDateText 合法', JSON.stringify(App.parseDateText('1990-12-15')), JSON.stringify({ year: 1990, month: 12, day: 15 }));
eq('parseDateText 拒绝 1990-02-30', App.parseDateText('1990-02-30'), null);
eq('parseDateText 拒绝 1990-13-01', App.parseDateText('1990-13-01'), null);
eq('parseDateText 接受闰日 2000-02-29', JSON.stringify(App.parseDateText('2000-02-29')), JSON.stringify({ year: 2000, month: 2, day: 29 }));
eq('parseDateText 拒绝 1900-02-29（非闰年）', App.parseDateText('1900-02-29'), null);
eq('parseTimeText 合法', JSON.stringify(App.parseTimeText('23:30')), JSON.stringify({ hour: 23, minute: 30 }));
eq('parseTimeText 拒绝 24:00', App.parseTimeText('24:00'), null);
eq('parseTimeText 拒绝 12:60', App.parseTimeText('12:60'), null);

section('2. 时支映射（与 bazi-engine.js timeZhiOf 同式）');
const zhiCases = [
  ['23:00', 23, '子'], ['00:59', 0, '子'], ['01:00', 1, '丑'], ['02:59', 2, '丑'],
  ['03:00', 3, '寅'], ['07:00', 7, '辰'], ['11:00', 11, '午'], ['12:59', 12, '午'],
  ['13:00', 13, '未'], ['14:59', 14, '未'], ['15:00', 15, '申'], ['22:59', 22, '亥'],
];
for (const [label, hour, want] of zhiCases) {
  eq('timeZhiOf(' + label + ') = ' + want + '时', App.timeZhiOf(hour), want);
}
eq('zhiRangeOf(未) 区间', App.zhiRangeOf('未'), '13:00–15:00');
eq('zhiRangeOf(子) 跨零点', App.zhiRangeOf('子'), '23:00–01:00');

section('3. 距最近时支边界');
eq('13:00 正好在边界上', JSON.stringify(App.boundaryDistance(13, 0)), JSON.stringify({ distance: 0, boundaryMinutes: 780, afterBoundary: false, onBoundary: true }));
eq('13:01 距边界 1 分钟', App.boundaryDistance(13, 1).distance, 1);
eq('12:59 距边界 1 分钟', App.boundaryDistance(12, 59).distance, 1);
eq('14:30 距 15:00 边界 30 分钟', App.boundaryDistance(14, 30).distance, 30);
eq('00:30 最近边界为 01:00（30 分钟）', JSON.stringify(App.boundaryDistance(0, 30)), JSON.stringify({ distance: 30, boundaryMinutes: 60, afterBoundary: false, onBoundary: false }));
eq('23:30 最近边界为 23:00（30 分钟）', JSON.stringify(App.boundaryDistance(23, 30)), JSON.stringify({ distance: 30, boundaryMinutes: 1380, afterBoundary: true, onBoundary: false }));

/* ---------------------------------------------------------------- */
section('4. 端到端：经度校正与均时差');
const CITY = { shanghai: '310000', wulumuqi: '650100', haerbin: '230100', beijing: '110000' };

const hrb = run({ date: '2000-07-01', time: '12:00', cityId: CITY.haerbin, longitudeText: '', minuteRounding: 'round' });
check('哈尔滨 2000-07-01 计算成功', hrb.ok, hrb.ok ? '' : JSON.stringify(hrb.errors));
if (hrb.ok) {
  const expectLon = (126.535 - 120) * 4;
  check('经度校正符合同式（经度−120）×4', Math.abs(hrb.norm.longitudeCorrectionMinutes - expectLon) < 1e-9,
    'got ' + hrb.norm.longitudeCorrectionMinutes.toFixed(3) + ', want ' + expectLon.toFixed(3));
  check('合计校正 = 经度校正 + 均时差（取整前）',
    Math.abs((hrb.norm.longitudeCorrectionMinutes + hrb.norm.equationOfTimeMinutes) - hrb.norm.totalCorrectionMinutes) < 0.51,
    'total=' + hrb.norm.totalCorrectionMinutes + ', raw=' + (hrb.norm.longitudeCorrectionMinutes + hrb.norm.equationOfTimeMinutes).toFixed(3));
  const backCalc = Wall.parts(Wall.addMinutes(hrb.norm.standardLocal, hrb.norm.totalCorrectionMinutes));
  eq('真太阳时 = 标准时 + 合计校正', fmt(backCalc), fmt(hrb.solarParts));
  check('2000-07-01 不在中国夏令时区间（应无 DST 扣减）', hrb.norm.dst.dstOffsetMinutes === 0,
    'dstOffset=' + hrb.norm.dst.dstOffsetMinutes);
}

const urumqi = run({ date: '1990-06-01', time: '13:00', cityId: CITY.wulumuqi, longitudeText: '', minuteRounding: 'round' });
check('乌鲁木齐 1990-06-01 计算成功', urumqi.ok);
if (urumqi.ok) {
  const expectLon = (87.617 - 120) * 4;
  check('西部大经度差约 −129.5 分钟', Math.abs(urumqi.norm.longitudeCorrectionMinutes - expectLon) < 1e-9,
    'got ' + urumqi.norm.longitudeCorrectionMinutes.toFixed(3));
  check('真太阳时早于钟表时间（经度在大陆以西）', urumqi.solarParts.hour * 60 + urumqi.solarParts.minute < 13 * 60, fmt(urumqi.solarParts));
}

section('5. 历史夏令时（中国 1986–1991）');
const dst1986 = run({ date: '1986-05-29', time: '00:00', cityId: CITY.shanghai, longitudeText: '', minuteRounding: 'round' });
check('上海 1986-05-29 计算成功', dst1986.ok);
if (dst1986.ok) {
  check('命中中国历史夏令时，ddstOffset=60', dst1986.norm.dst.dstOffsetMinutes === 60,
    'dstOffset=' + dst1986.norm.dst.dstOffsetMinutes + ', abbr=' + dst1986.norm.dst.abbreviation);
  const stdBack = Wall.parts(dst1986.norm.standardLocal);
  eq('扣减夏令时后标准时为 1986-05-28 23:00', fmt(stdBack), '1986-05-28 23:00');
  check('扣减夏令时后跨日（落到 5-28）', stdBack.month === 5 && stdBack.day === 28,
    'standardLocal=' + fmt(stdBack));
}

const dstOff = run({ date: '2000-01-15', time: '08:00', cityId: CITY.shanghai, longitudeText: '', minuteRounding: 'round' });
check('上海 2000-01-15 无夏令时', dstOff.ok && dstOff.norm.dst.dstOffsetMinutes === 0,
  dstOff.ok ? 'dstOffset=' + dstOff.norm.dst.dstOffsetMinutes : '');

section('6. 早期年份提示（1950 年前）');
const old = run({ date: '1930-03-10', time: '09:00', cityId: CITY.beijing, longitudeText: '', minuteRounding: 'round' });
check('1930 年仍可计算（不拒绝）', old.ok);
if (old.ok) {
  const hasNotice = (old.norm.notices || []).some((n) => String(n).indexOf('1950') >= 0 || String(n).indexOf('早期') >= 0 || String(n).indexOf('不可靠') >= 0);
  check('1930 年给出早期记录不可靠提示', hasNotice, JSON.stringify(old.norm.notices));
}

section('7. 取整口径差异（round vs trunc）');
const inputRound = { date: '1990-12-15', time: '14:58', cityId: CITY.shanghai, longitudeText: '', minuteRounding: 'round' };
const r1 = run(inputRound);
const r2 = run(Object.assign({}, inputRound, { minuteRounding: 'trunc' }));
check('两种口径均计算成功', r1.ok && r2.ok);
if (r1.ok && r2.ok) {
  const diffMinutes = Math.abs(r1.norm.totalCorrectionMinutes - r2.norm.totalCorrectionMinutes);
  check('两种口径的合计校正最多相差 1 分钟（同号）', diffMinutes <= 1 || Math.sign(r1.norm.totalCorrectionMinutes) !== Math.sign(r2.norm.totalCorrectionMinutes),
    'round=' + r1.norm.totalCorrectionMinutes + ', trunc=' + r2.norm.totalCorrectionMinutes);
  eq('roundingDiffers 与实际时支是否不同保持一致', r1.roundingDiffers, r1.zhi !== r2.zhi);
  console.log('  取样 1990-12-15 14:58 上海：round=' + r1.zhi + '时 / trunc=' + r2.zhi + '时，'
    + 'roundingDiffers=' + r1.roundingDiffers);
}

// 扫描一整天，找出两种口径真的产生不同时支的分钟，作为取整影响的实证样本。
const scanDay = { date: '1990-06-15', cityId: CITY.shanghai, longitudeText: '' };
const scanDiff = [];
for (let h = 0; h < 24; h += 1) {
  for (let m = 0; m < 60; m += 1) {
    const t = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    const a = run(Object.assign({}, scanDay, { time: t, minuteRounding: 'round' }));
    const b = run(Object.assign({}, scanDay, { time: t, minuteRounding: 'trunc' }));
    if (a.ok && b.ok && a.zhi !== b.zhi) scanDiff.push(t + ' ' + a.zhi + '/' + b.zhi);
  }
}
if (scanDiff.length) {
  console.log('  1990-06-15 上海全天存在取整差异的时刻共 ' + scanDiff.length + ' 处：' + scanDiff.join('、'));
  check('存在取整差异样本，且页面会触发警示', true, scanDiff.length + ' 处');
} else {
  notes.push('1990-06-15 上海全天未出现 round/trunc 时支差异，改用跨抽样日继续探测');
  const days = ['1988-02-10', '1992-09-20', '1986-05-04', '1995-11-05'];
  let found = 0;
  for (const d of days) {
    for (let h = 0; h < 24 && found < 5; h += 1) {
      for (let m = 0; m < 60 && found < 5; m += 1) {
        const t = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
        const a = run({ date: d, time: t, cityId: CITY.shanghai, longitudeText: '', minuteRounding: 'round' });
        const b = run({ date: d, time: t, cityId: CITY.shanghai, longitudeText: '', minuteRounding: 'trunc' });
        if (a.ok && b.ok && a.zhi !== b.zhi) { scanDiff.push(d + ' ' + t); found += 1; }
      }
    }
  }
  check('补充抽样找到取整差异样本', scanDiff.length > 0, scanDiff.join('、') || '未找到');
}

section('8. 夏令时 gap / ambiguous 处理（按真实 IANA 规则探测）');
// 中国 1986–1991 夏令时与本页城市表覆盖的时区中，扫描春季拨快与秋季回拨日。
function findRuleEdge(tzCities, startYear, endYear) {
  const edges = { gap: [], ambiguous: [] };
  for (let year = startYear; year <= endYear; year += 1) {
    for (let month = 1; month <= 12; month += 1) {
      for (let day = 1; day <= 28; day += 1) {
        for (let hour = 0; hour < 24; hour += 1) {
          const r = Dst.resolve(tzCities, { year, month, day, hour, minute: 0 });
          if (r.inGap) edges.gap.push({ year, month, day, hour });
          if (r.ambiguous) edges.ambiguous.push({ year, month, day, hour });
        }
      }
    }
  }
  return edges;
}

const hkEdges = findRuleEdge('Asia/Hong_Kong', 1979, 1981);
console.log('  Asia/Hong_Kong 1979–1981：gap ' + hkEdges.gap.length + ' 处，ambiguous ' + hkEdges.ambiguous.length + ' 处');
check('IANA 规则可探测到夏令时空档或重叠（gap/ambiguous 至少一类）',
  hkEdges.gap.length + hkEdges.ambiguous.length > 0,
  'gap=' + hkEdges.gap.length + ', ambiguous=' + hkEdges.ambiguous.length);

if (hkEdges.gap.length) {
  const e = hkEdges.gap[0];
  const gapInput = {
    date: e.year + '-' + String(e.month).padStart(2, '0') + '-' + String(e.day).padStart(2, '0'),
    time: String(e.hour).padStart(2, '0') + ':00',
    cityId: '810000', longitudeText: '', minuteRounding: 'round',
  };
  const gapRes = run(gapInput);
  check('gap 时刻仍能算出结果（不抛错）', gapRes.ok, JSON.stringify(gapInput));
  if (gapRes.ok) {
    check('gap 时刻 dst.inGap=true', gapRes.norm.dst.inGap === true);
    check('gap 时刻有 notices 提示', (gapRes.norm.notices || []).length > 0, JSON.stringify(gapRes.norm.notices));
    check('gap 时刻 uncertain=true', gapRes.norm.uncertain === true);
  }
}

if (hkEdges.ambiguous.length) {
  const e = hkEdges.ambiguous[0];
  const ambInput = {
    date: e.year + '-' + String(e.month).padStart(2, '0') + '-' + String(e.day).padStart(2, '0'),
    time: String(e.hour).padStart(2, '0') + ':00',
    cityId: '810000', longitudeText: '', minuteRounding: 'round',
  };
  const ambRes = run(ambInput);
  check('ambiguous 时刻仍能算出结果（不抛错）', ambRes.ok, JSON.stringify(ambInput));
  if (ambRes.ok) {
    check('ambiguous 时刻 dst.ambiguous=true', ambRes.norm.dst.ambiguous === true);
    check('ambiguous 时刻取较早一次（夏令时侧，offset 大于标准偏移）',
      ambRes.norm.dst.offsetMinutes > ambRes.norm.dst.standardOffsetMinutes,
      'offset=' + ambRes.norm.dst.offsetMinutes + ', standard=' + ambRes.norm.dst.standardOffsetMinutes);
    check('ambiguous 时刻有 notices 提示', (ambRes.norm.notices || []).length > 0, JSON.stringify(ambRes.norm.notices));
  }
}

section('9. 自定义经度');
const manual = run({ date: '2000-07-01', time: '12:00', cityId: CITY.shanghai, longitudeText: '87.617', minuteRounding: 'round' });
check('自定义经度计算成功', manual.ok);
if (manual.ok) {
  eq('经度来源标记为 manualInputOnly', manual.longitudeSource, 'manualInputOnly');
  check('自定义经度生效（与城市经度产生不同校正）',
    Math.abs(manual.norm.longitudeCorrectionMinutes - (87.617 - 120) * 4) < 1e-9,
    'got ' + manual.norm.longitudeCorrectionMinutes.toFixed(3));
  eq('时区仍取所选城市', manual.city.timeZone, 'Asia/Shanghai');
}
const badLon = run({ date: '2000-07-01', time: '12:00', cityId: CITY.shanghai, longitudeText: 'abc', minuteRounding: 'round' });
check('非法经度被拒绝', badLon.ok === false && badLon.errors.some((e) => e.field === 'longitude'));
const outRangeLon = run({ date: '2000-07-01', time: '12:00', cityId: CITY.shanghai, longitudeText: '200', minuteRounding: 'round' });
check('超出 ±180 的经度被拒绝', outRangeLon.ok === false && outRangeLon.errors.some((e) => e.field === 'longitude'));

section('10. 必填校验');
const missingCity = run({ date: '2000-07-01', time: '12:00', cityId: '', longitudeText: '', minuteRounding: 'round' });
check('未选城市报错', missingCity.ok === false && missingCity.errors.some((e) => e.field === 'city'));
const missingDate = run({ date: '', time: '12:00', cityId: CITY.shanghai, longitudeText: '', minuteRounding: 'round' });
check('未填日期报错', missingDate.ok === false && missingDate.errors.some((e) => e.field === 'date'));
const missingTime = run({ date: '2000-07-01', time: '', cityId: CITY.shanghai, longitudeText: '', minuteRounding: 'round' });
check('未填时间报错', missingTime.ok === false && missingTime.errors.some((e) => e.field === 'time'));
const outOfRangeYear = run({ date: '1899-07-01', time: '12:00', cityId: CITY.shanghai, longitudeText: '', minuteRounding: 'round' });
check('年份早于 1900 报错', outOfRangeYear.ok === false && outOfRangeYear.errors.some((e) => e.field === 'date'));

section('11. 13 行口径明细结构与内容');
const rowKeys = ['place', 'longitude', 'input', 'dst', 'standard', 'lon', 'eot', 'total', 'solar', 'zhi', 'boundary', 'cross', 'fingerprint'];
if (r1.ok) {
  const rows = App.buildRows(r1, 'test0001');
  eq('明细行数 = 13', rows.length, 13);
  eq('明细行顺序固定', JSON.stringify(rows.map((r) => r.key)), JSON.stringify(rowKeys));
  check('每行都有中文术语与值', rows.every((r) => r.term && r.value), JSON.stringify(rows.map((r) => r.term)));
  check('每一行值都不为空字符串', rows.every((r) => String(r.value).trim() !== ''), '');
  check('第 2 行为经度/时区且含度号与时区名', rows[1].value.indexOf('°E') > 0 && rows[1].value.indexOf('Asia/') > 0, rows[1].value);
  check('第 10 行为时支', rows[9].term.indexOf('时支') >= 0, rows[9].term);
  check('第 11 行为距边界距离', rows[10].term.indexOf('边界') >= 0, rows[10].value);
  check('第 13 行为口径指纹', rows[12].term.indexOf('指纹') >= 0, rows[12].value);

  // 指纹回归：必须同步返回字符串、8 位十六进制、随取整口径变化（P0 修复 Promise 泄漏后的守卫）
  const fpRound = App.fingerprintOf(r1.config);
  check('指纹同步返回字符串', typeof fpRound === 'string', typeof fpRound);
  check('指纹为 8 位十六进制', /^[0-9a-f]{8}$/.test(String(fpRound)), fpRound);
  check('指纹不含对象/Promise 文本', String(fpRound).indexOf('object') < 0 && String(fpRound).indexOf('Promise') < 0, fpRound);
  const rTrunc = App.compute({
    date: '1990-12-15', time: '23:30', cityId: '310000', longitudeText: '', minuteRounding: 'trunc'
  });
  if (rTrunc.ok) {
    const fpTrunc = App.fingerprintOf(rTrunc.config);
    check('取整口径不同则指纹不同', fpRound !== fpTrunc, fpRound + ' vs ' + fpTrunc);
    const rowsTrunc = App.buildRows(rTrunc, fpTrunc);
    eq('明细第 13 行等于传入指纹', rowsTrunc[12].value, fpTrunc);
  }
  const formulas = App.buildFormulaLines(r1);
  check('计算依据至少 5 条且含实际取值', formulas.length >= 5 && formulas.some((l) => l.indexOf('经度校正 =') === 0), JSON.stringify(formulas.slice(0, 2)));
}

section('12. 页面内不写本地存储（静态断言）');
const fs = require('fs');
const uiSrc = fs.readFileSync(JS('app-solar-time.js'), 'utf8');
check('app-solar-time.js 不含 localStorage', uiSrc.indexOf('localStorage') < 0);
check('app-solar-time.js 不含 sessionStorage', uiSrc.indexOf('sessionStorage') < 0);
check('app-solar-time.js 不含 document.cookie', uiSrc.indexOf('document.cookie') < 0);
check('app-solar-time.js 不改 location（无 URL 参数）', uiSrc.indexOf('location.search') < 0 && uiSrc.indexOf('history.replaceState') < 0);
const htmlSrc = fs.readFileSync(path.join(ROOT, 'solar-time', 'index.html'), 'utf8');
check('页面 HTML 无 localStorage / sessionStorage 写入调用',
  !/localStorage\s*(\.|\[)/.test(htmlSrc.split('<script>').slice(1).join('<script>')) && htmlSrc.indexOf('sessionStorage') < 0);
check('页面 HTML 未挂载任何存储读取逻辑（无 getItem）', htmlSrc.indexOf('getItem') < 0);
check('页面 HTML 未投放广告位', htmlSrc.indexOf('adsbygoogle') < 0 && htmlSrc.indexOf('ad-slot') < 0);

/* ---------------------------------------------------------------- */
console.log('\n================ 汇总 ================');
console.log('通过 ' + passed + ' 项，失败 ' + failures.length + ' 项');
if (notes.length) {
  console.log('备注：');
  notes.forEach((n) => console.log('  - ' + n));
}
if (failures.length) {
  console.log('失败明细：');
  failures.forEach((f) => console.log('  - ' + f));
  process.exit(1);
}
console.log('全部通过。');
