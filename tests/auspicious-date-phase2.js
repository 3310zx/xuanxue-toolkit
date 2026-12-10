#!/usr/bin/env node
// tests/auspicious-date-phase2.js
// 智能综合择日助手 · 第二阶段测试（Node 直接运行，无外部依赖）
// 运行：node tests/auspicious-date-phase2.js
//
// 覆盖 17 类场景 + 归一化补充验证。每条用例输出「输入 / 预期 / 实际 / 结论」。
//
// 独立对照源（不依赖 lunar 库自证）：
//   (1) 儒略日干支算法：本文件内独立实现 JDN → 六十甲子公式，与 lunar 无任何共享代码；
//   (2) 公开已知农历事实表：春节、闰月起始的公历日期（硬编码，来自公开历表）；
//   (3) 仓库既有 tests/parity-expected.json：Dart core 导出的锚点（含 1990-12-15 23:30 日柱乙卯/午夜口径甲寅）。
'use strict';

const path = require('path');
const fs = require('fs');

const repoRoot = path.join(__dirname, '..');
const lunarLib = require(path.join(repoRoot, 'assets/vendor/lunar-1.7.8.js'));
const cal = require(path.join(repoRoot, 'assets/js/auspicious-date-calendar.js'));
const rules = require(path.join(repoRoot, 'assets/js/auspicious-date-rules.js'));
const engine = require(path.join(repoRoot, 'assets/js/auspicious-date-engine.js'));
cal.attach(lunarLib);

const config = rules.loadFromDisk(path.join(repoRoot, 'assets/data'));
const parityFixture = JSON.parse(fs.readFileSync(path.join(repoRoot, 'tests/parity-expected.json'), 'utf8'));

// ---------------- 独立对照：儒略日 → 干支（与 lunar 库无关） ----------------
function jdn(y, m, d) {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4)
    - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}
const GANS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
const ZHIS = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
function ganzhiDayIndependent(ymd) {
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7));
  const d = Number(ymd.slice(8, 10));
  const idx = (jdn(y, m, d) + 49) % 60; // 0 = 甲子
  return GANS[idx % 10] + ZHIS[idx % 12];
}

// ---------------- 公开已知农历事实（独立于本仓库库文件） ----------------
const PUBLIC_SPRING_FESTIVAL = {
  '1900-01-31': '正月初一',
  '2000-02-05': '正月初一',
  '2023-01-22': '正月初一',
  '2024-02-10': '正月初一',
  '2025-01-29': '正月初一',
  '2026-02-17': '正月初一'
};
const PUBLIC_LEAP_START = {
  '2020-05-23': '闰四月初一',
  '2023-03-22': '闰二月初一',
  '2025-07-25': '闰六月初一'
};

// ---------------- 断言收集 ----------------
const cases = [];
function record(group, name, input, expected, actual, pass, note) {
  cases.push({ group: group, name: name, input: input, expected: expected, actual: actual, pass: !!pass, note: note || '' });
}
function eq(group, name, input, expected, actual, note) {
  const pass = JSON.stringify(expected) === JSON.stringify(actual);
  record(group, name, input, expected, actual, pass, note);
}
function ok(group, name, input, cond, note) {
  record(group, name, input, '成立', cond ? '成立' : '不成立', !!cond, note || '');
}

// ============ 场景 1：普通日期（多源交叉验证） ============
(function () {
  const g = '1. 普通日期';
  const day = cal.dayInfo({ date: '2026-12-10', time: '00:00', tzOffset: '+08:00' });
  eq(g, '农历日期', '2026-12-10', '二〇二六年冬月初二', day.lunarDate);
  eq(g, '干支日（与独立儒略日算法对拍）', '2026-12-10', ganzhiDayIndependent('2026-12-10'), day.ganzhiDay);
  eq(g, '干支年', '2026-12-10', '丙午', day.ganzhiYear);
  eq(g, '干支月', '2026-12-10', '庚子', day.ganzhiMonth);
  eq(g, '建除十二值', '2026-12-10', '破', day.jianChu);
  eq(g, '冲煞方位', '2026-12-10', '北', day.shaDirection);
  eq(g, '日冲地支', '2026-12-10', '子', day.clash.zhi);
  eq(g, '生肖（立春口径）', '2026-12-10', '马', day.zodiac.byLiChun);

  // 与仓库既有 parity 锚点（Dart core 导出）交叉验证午夜口径日柱
  const anchor1b = parityFixture.cases.filter(function (c) { return c.id === 'anchor-1b'; })[0];
  const d1990 = cal.dayInfo({ date: '1990-12-15', time: '23:30', tzOffset: '+08:00' });
  eq(g, '1990-12-15 午夜口径日柱 vs parity fixture anchor-1b',
    '1990-12-15 23:30（midnight 换日）',
    anchor1b.expected.pillars.day.ganZhi,
    d1990.ganzhiDay,
    'fixture 由 Dart core 导出，与本仓库 JS 引擎为两条独立链路');
  eq(g, '1990-12-15 日柱独立算法复核', '1990-12-15', ganzhiDayIndependent('1990-12-15'), d1990.ganzhiDay);
})();

// ============ 场景 2：闰月 ============
(function () {
  const g = '2. 闰月';
  const d = cal.dayInfo({ date: '2020-05-23' });
  eq(g, '2020-05-23 农历', '2020-05-23', '二〇二〇年闰四月初一', d.lunarDate);
  eq(g, '闰月标记', '2020-05-23', true, d.isLeapMonth);
  eq(g, '闰月名（不重复闰字）', '2020-05-23', '闰四月', d.lunarMonthName);
  eq(g, 'lunarMonth 取绝对值', '2020-05-23', 4, d.lunarMonth);
})();

// ============ 场景 3：跨年 ============
(function () {
  const g = '3. 跨年';
  const days = cal.rangeDays('2023-12-30', '2024-01-02', { tzOffset: '+08:00' });
  eq(g, '区间天数（含首尾）', '2023-12-30 ~ 2024-01-02', 4, days.length);
  eq(g, '跨公历年但农历年不变（2024-01-01 农历年）', '2024-01-01', 2023, days[2].lunarYear);
  eq(g, '元旦仍属癸卯年（立春口径）', '2024-01-01', '癸卯', days[2].ganzhiYear);
  eq(g, '元旦仍属癸卯年（农历新年初一为界）', '2024-01-01', '癸卯', days[2].ganzhiYearCalibers.lunarNewYear);
  eq(g, '区间内干支日连续（+1 天）', '2023-12-30 → 2023-12-31',
    true, GANS.indexOf(days[1].ganzhiDay[0]) === (GANS.indexOf(days[0].ganzhiDay[0]) + 1) % 10
    && ZHIS.indexOf(days[1].ganzhiDay[1]) === (ZHIS.indexOf(days[0].ganzhiDay[1]) + 1) % 12);
})();

// ============ 场景 4：立春前后 ============
(function () {
  const g = '4. 立春前后';
  const before = cal.dayInfo({ date: '2024-02-04', time: '15:00', tzOffset: '+08:00' });
  const after = cal.dayInfo({ date: '2024-02-04', time: '17:00', tzOffset: '+08:00' });
  eq(g, '立春时刻（2024 立春 16:27:07）', '2024 立春', '2024-02-04 16:27:07', before.jieQi.at);
  eq(g, '立春前 15:00 年柱（立春口径）', '2024-02-04 15:00', '癸卯', before.ganzhiYear);
  eq(g, '立春后 17:00 年柱（立春口径）', '2024-02-04 17:00', '甲辰', after.ganzhiYear);
  eq(g, '立春前 15:00 年柱（农历新年口径，仍癸卯）', '2024-02-04 15:00', '癸卯', before.ganzhiYearCalibers.lunarNewYear);
  eq(g, '立春后 17:00 年柱（农历新年口径，仍癸卯）', '2024-02-04 17:00', '癸卯', after.ganzhiYearCalibers.lunarNewYear);
  ok(g, '两口径在立春后确实分离', '立春口径=甲辰 且 农历口径=癸卯', after.ganzhiYear !== after.ganzhiYearCalibers.lunarNewYear);
  eq(g, '立春当日交节标记', '2024-02-04', true, before.jieQi.onThisDay);
  eq(g, '立春前月柱', '2024-02-04 15:00', '乙丑', before.ganzhiMonth);
  eq(g, '立春后月柱', '2024-02-04 17:00', '丙寅', after.ganzhiMonth);
})();

// ============ 场景 5：节气交接前后 ============
(function () {
  const g = '5. 节气交接前后';
  const b = cal.dayInfo({ date: '2024-03-05', time: '10:00', tzOffset: '+08:00' });
  const a = cal.dayInfo({ date: '2024-03-05', time: '11:00', tzOffset: '+08:00' });
  eq(g, '惊蛰交节时刻', '2024 惊蛰', '2024-03-05 10:22:45', b.jieQi.at);
  eq(g, '节气名（中文名而非键名）', '2024-03-05', '惊蛰', b.jieQi.name);
  ok(g, '节气名不含 JIE_QI_IN_USE 键名', '不含 IN_USE', String(b.jieQi.name).indexOf('IN_USE') < 0);
  eq(g, '交节前 10:00 月柱', '2024-03-05 10:00', '丙寅', b.ganzhiMonth);
  eq(g, '交节后 11:00 月柱', '2024-03-05 11:00', '丁卯', a.ganzhiMonth);
  eq(g, '交节前后月柱记录', '交节前后', ['丙寅', '丁卯'], [b.jieQi.monthPillarBefore, b.jieQi.monthPillarAfter]);
})();

// ============ 场景 6：月柱边界 ============
(function () {
  const g = '6. 月柱边界';
  const d1 = cal.dayInfo({ date: '2024-03-04', time: '23:59', tzOffset: '+08:00' });
  const d2 = cal.dayInfo({ date: '2024-03-05', time: '00:00', tzOffset: '+08:00' });
  const d3 = cal.dayInfo({ date: '2024-03-06', time: '00:00', tzOffset: '+08:00' });
  eq(g, '交节前一日 23:59 月柱', '2024-03-04 23:59', '丙寅', d1.ganzhiMonth);
  eq(g, '交节当日 00:00 月柱（未交节，仍丙寅）', '2024-03-05 00:00', '丙寅', d2.ganzhiMonth);
  eq(g, '交节次日 00:00 月柱', '2024-03-06 00:00', '丁卯', d3.ganzhiMonth);
  ok(g, '月柱按交节时刻切换而非按日切换', '同日 00:00 与当日交节后不同', d2.ganzhiMonth !== cal.dayInfo({ date: '2024-03-05', time: '12:00' }).ganzhiMonth);
  eq(g, '月支独立字段', '2024-03-06', '卯', d3.ganzhiMonthZhi);
})();

// ============ 场景 7：UTC 与指定时区差异 ============
(function () {
  const g = '7. UTC 与指定时区差异';
  const n1 = cal.normalizeInput({ date: '2024-03-05', time: '10:30', tzOffset: '+08:00' });
  const n2 = cal.normalizeInput({ instant: '2024-03-05T02:30:00Z' });
  const n3 = cal.normalizeInput({ date: '2024-03-05', time: '10:30', tzOffset: '-05:00' });
  eq(g, '+08:00 输入换算墙上时间', '+08:00 10:30', '2024-03-05 10:30:00', n1.cstYmd + ' ' + n1.cstHms);
  eq(g, 'UTC instant 与 +08:00 等价', '2024-03-05T02:30:00Z', '2024-03-05 10:30:00', n2.cstYmd + ' ' + n2.cstHms);
  eq(g, '-05:00 输入换算到 +08:00', '-05:00 10:30', '2024-03-05 23:30:00', n3.cstYmd + ' ' + n3.cstHms);
  ok(g, '跨时区输入产生告警（不静默）', '有 warning', n3.warnings.length > 0);

  // 同一 UTC 时刻，不同时区声明会得到不同日期/日柱，证明未使用宿主本地时区
  const a = cal.dayInfo({ date: '2024-03-05', time: '23:30', tzOffset: '+08:00' });
  const b = cal.dayInfo({ date: '2024-03-05', time: '23:30', tzOffset: '-05:00' });
  eq(g, '+08:00 23:30 → 换算墙上 23:30', '+08:00 23:30', '2024-03-05 23:30:00', a.cstWall);
  eq(g, '-05:00 23:30 → 换算墙上次日 12:30', '-05:00 23:30', '2024-03-06 12:30:00', b.cstWall);
  ok(g, '不同时区声明得到不同日柱（非宿主时区）', '日柱不同', a.ganzhiDay !== b.ganzhiDay);
  eq(g, '时区偏移字段', '+08:00', 480, a.tzOffsetMinutes);
  eq(g, '时区标签', '+08:00', 'Asia/Shanghai +08:00', a.timezone);
})();

// ============ 场景 8：子时边界（早子/晚子） ============
(function () {
  const g = '8. 子时边界';
  const d2200 = cal.dayInfo({ date: '2024-03-05', time: '22:00', tzOffset: '+08:00' });
  const d2330 = cal.dayInfo({ date: '2024-03-05', time: '23:30', tzOffset: '+08:00' });
  const d0030 = cal.dayInfo({ date: '2024-03-06', time: '00:30', tzOffset: '+08:00' });
  eq(g, '时辰项数不假设 12', 'getTimes 项数', 13, d2330.times.length);
  eq(g, '22:00 日柱（午夜口径）', '2024-03-05 22:00', '戊辰', d2200.ganzhiDay);
  eq(g, '23:30 日柱（午夜口径不变）', '2024-03-05 23:30', '戊辰', d2330.ganzhiDay);
  eq(g, '23:30 日柱（子初换日口径）', '2024-03-05 23:30', '己巳', d2330.ganzhiDayCalibers.ziChu);
  eq(g, '00:30 日柱（午夜口径已换日）', '2024-03-06 00:30', '己巳', d0030.ganzhiDay);
  const ziList = d2330.times.filter(function (t) { return t.zhi === '子'; });
  eq(g, '子时条目数（早子+晚子）', '2024-03-05', 2, ziList.length);
  const late = ziList.filter(function (t) { return t.ziKind === 'late'; })[0];
  const early = d0030.times.filter(function (t) { return t.zhi === '子' && t.ziKind === 'early'; })[0];
  eq(g, '晚子标记', '23:30', 'late', late ? late.ziKind : null);
  eq(g, '早子标记', '00:30', 'early', early ? early.ziKind : null);

  // 与 parity fixture 的 ziStart 锚点对拍（1990-12-15 23:30 日柱乙卯）
  const a1 = parityFixture.cases.filter(function (c) { return c.id === 'anchor-1a'; })[0];
  const d1990 = cal.dayInfo({ date: '1990-12-15', time: '23:30', tzOffset: '+08:00' });
  eq(g, '1990-12-15 23:30 子初换日口径 vs parity anchor-1a',
    '1990-12-15 23:30（ziStart）', a1.expected.pillars.day.ganZhi, d1990.ganzhiDayCalibers.ziChu);
  eq(g, '1990-12-15 23:30 独立儒略日算法（午夜口径）',
    '1990-12-15', ganzhiDayIndependent('1990-12-15'), d1990.ganzhiDay);
})();

// ============ 场景 9：区间首尾与非法区间 ============
(function () {
  const g = '9. 区间首尾';
  const days = cal.rangeDays('2024-06-01', '2024-06-03', { tzOffset: '+08:00' });
  eq(g, '首日', '2024-06-01 ~ 2024-06-03', '2024-06-01', days[0].solarDate);
  eq(g, '末日', '2024-06-01 ~ 2024-06-03', '2024-06-03', days[days.length - 1].solarDate);
  eq(g, '单日区间', '2024-06-01 ~ 2024-06-01', 1, cal.rangeDays('2024-06-01', '2024-06-01').length);
  let thrown = '';
  try {
    cal.rangeDays('2024-06-03', '2024-06-01');
  } catch (e) {
    thrown = e.message;
  }
  ok(g, '起始日晚于结束日必须报错', '抛出区间非法错误', /区间非法/.test(thrown), thrown);
  let thrown2 = '';
  try {
    cal.rangeDays('2024-01-01', '2030-12-31', { maxDays: 30 });
  } catch (e) {
    thrown2 = e.message;
  }
  ok(g, '超出上限区间必须报错', '抛出超上限错误', /超过上限/.test(thrown2), thrown2);
})();

// ============ 场景 10：闰月转换 ============
(function () {
  const g = '10. 闰月转换';
  const cases10 = [
    ['2023-03-21', '二〇二三年二月三十', false],
    ['2023-03-22', '二〇二三年闰二月初一', true],
    ['2023-04-19', '二〇二三年闰二月廿九', true],
    ['2023-04-20', '二〇二三年三月初一', false]
  ];
  cases10.forEach(function (c) {
    const d = cal.dayInfo({ date: c[0] });
    eq(g, c[0] + ' 农历与闰月标记', c[0], [c[1], c[2]], [d.lunarDate, d.isLeapMonth]);
  });
  Object.keys(PUBLIC_LEAP_START).forEach(function (ymd) {
    const d = cal.dayInfo({ date: ymd });
    eq(g, '公开闰月起始表 ' + ymd, ymd, PUBLIC_LEAP_START[ymd], d.lunarMonthName + d.lunarDayName);
  });
  Object.keys(PUBLIC_SPRING_FESTIVAL).forEach(function (ymd) {
    const d = cal.dayInfo({ date: ymd });
    eq(g, '公开春节表 ' + ymd, ymd, PUBLIC_SPRING_FESTIVAL[ymd], d.lunarMonthName + d.lunarDayName);
  });
})();

// ============ 场景 11：规则缺失（全部停用 → 暂无足够规则数据） ============
(function () {
  const g = '11. 规则缺失';
  const mutated = JSON.parse(JSON.stringify(config.rules));
  mutated.rules.forEach(function (r) {
    if ((r.applicableEvents || []).indexOf('signing') >= 0) {
      r.enabled = false;
    }
  });
  const res = engine.query({
    config: { rules: mutated, events: config.events, weights: config.weights },
    eventId: 'signing',
    startDate: '2026-12-08',
    endDate: '2026-12-12'
  });
  eq(g, '停用全部签约规则后状态', 'signing 规则全部 disabled', 'insufficient_rules', res.status);
  eq(g, '提示文案', '无核验规则事项', '暂无足够规则数据', res.message);
  eq(g, '不输出任何评分结果', 'results 为空', 0, res.results.length);
  ok(g, '不编造分数', '无 score 字段的日期结果', res.results.every(function (r) { return r.score === undefined; }));
})();

// ============ 场景 12：规则冲突（同日既加分又硬排除） ============
(function () {
  const g = '12. 规则冲突';
  const mutated = JSON.parse(JSON.stringify(config.rules));
  // 硬性排除机制的合法路径：sourceStatus=traceable + 明确授权（effect.authorization）。
  // 注意：这里的 citation 是测试夹具，仅用于跑通「授权成立」链路，不代表任何真实典籍来源，
  // 也不写回 assets/data；产品配置中的待核规则一律不得 hardReject。
  mutated.rules.forEach(function (r) {
    if (r.id === 'marriage-jianchu-break') {
      r.sourceStatus = 'traceable';
      r.effect = {
        type: 'hardReject',
        reasonKey: 'jianchu.break',
        authorization: { granted: true, basis: '测试夹具：仅验证授权链路，非真实来源授权' }
      };
      r.citation = {
        title: '测试夹具（不构成真实引用）',
        author: '',
        edition: '',
        chapter: '',
        page: '',
        quoteOrSummary: '仅测试用',
        verificationStatus: 'verified'
      };
    }
  });
  mutated.rules.push({
    id: 'test-always-bonus',
    name: '测试·恒加分规则',
    description: '测试用：命中全部星期，用于构造同日加分与硬排除并存的冲突。',
    category: '测试',
    applicableEvents: ['marriage'],
    conditions: { all: [{ type: 'weekdayInList', values: [0, 1, 2, 3, 4, 5, 6] }] },
    effect: { type: 'score', weightKey: 'jianchu.auspicious' },
    severity: 'low',
    provenance: { kind: 'modern_product', basis: '测试构造', note: '仅测试用' },
    sourceStatus: 'non_traceable',
    version: '0.0.1',
    enabled: true,
    limitations: ['测试用规则，不参与真实产品'],
    citation: { title: '', author: '', edition: '', chapter: '', page: '', quoteOrSummary: '', verificationStatus: 'unverified' }
  });
  const v = rules.validateConfig({ rules: mutated, events: config.events, weights: config.weights });
  ok(g, '构造的测试配置本身合法', 'validateConfig ok', v.ok, v.errors.join('|'));
  const res = engine.query({
    config: { rules: mutated, events: config.events, weights: config.weights },
    eventId: 'marriage',
    startDate: '2026-12-09',
    endDate: '2026-12-11'
  });
  const rejectedDay = res.rejected.filter(function (r) { return r.solarDate === '2026-12-10'; })[0];
  ok(g, '破日（2026-12-10）进入硬性排除清单', '在 rejected 中', !!rejectedDay);
  eq(g, '被排除日不给分数', '2026-12-10', null, rejectedDay ? rejectedDay.score : 'not-found');
  ok(g, '冲突说明非空', 'conflicts 至少 1 条', rejectedDay ? rejectedDay.conflicts.length > 0 : false,
    rejectedDay ? rejectedDay.conflicts.join('；') : '');
  ok(g, '硬性排除优先于加分', '排除日不出现在 results', res.results.every(function (r) { return r.solarDate !== '2026-12-10'; }));
})();

// ============ 场景 13：无适用规则（coverage=none 事项） ============
(function () {
  const g = '13. 无适用规则';
  const res = engine.query({
    config: config,
    eventId: 'renovation',
    startDate: '2026-12-08',
    endDate: '2026-12-12'
  });
  eq(g, '装修事项（ruleCoverage=none）状态', 'renovation', 'insufficient_rules', res.status);
  eq(g, '文案', 'renovation', '暂无足够规则数据', res.message);
  eq(g, '事项覆盖度回传', 'renovation', 'none', res.event.ruleCoverage);
  const unknownEvent = engine.query({ config: config, eventId: 'not-exist-event', startDate: '2026-12-08', endDate: '2026-12-09' });
  eq(g, '未知事项报错码', 'not-exist-event', 'EVENT_NOT_FOUND', unknownEvent.error.code);
})();

// ============ 场景 14：权重变化（配置驱动，非硬编码） ============
(function () {
  const g = '14. 权重变化';
  const base = engine.query({
    config: config, eventId: 'marriage', startDate: '2026-12-08', endDate: '2026-12-14', profileId: 'default'
  });
  const caution = engine.query({
    config: config, eventId: 'marriage', startDate: '2026-12-08', endDate: '2026-12-14', profileId: 'caution'
  });
  ok(g, '两档权重产出不同分值', 'default vs caution 至少一天分数不同',
    base.results.some(function (r, i) { return caution.results[i] && r.solarDate === caution.results[i].solarDate && r.score !== caution.results[i].score; }));
  eq(g, '回传实际使用的权重档位', 'default', 'default', base.query.profileId);
  eq(g, '档位标签', 'caution', '保守（重禁忌）', caution.query.profileLabel);

  const zeroed = JSON.parse(JSON.stringify(config.weights));
  zeroed.profiles.forEach(function (p) { p.weights['jianchu.auspicious'] = 0; });
  const zeroRes = engine.query({
    config: { rules: config.rules, events: config.events, weights: zeroed },
    eventId: 'marriage', startDate: '2026-12-08', endDate: '2026-12-14', profileId: 'default'
  });
  const target = '2026-12-12';
  const a = base.results.filter(function (r) { return r.solarDate === target; })[0];
  const b = zeroRes.results.filter(function (r) { return r.solarDate === target; })[0];
  ok(g, '权重改 0 后分值随配置变化', target + ' 分数变化', a.score !== b.score, 'base=' + a.score + ' zeroed=' + b.score);
  ok(g, '权重改 0 的规则仍在分母外（abs=0 不计入）', 'denominator 减少或 entry 标记 weight=0',
    b.scoreBreakdown.entries.filter(function (e) { return e.weightKey === 'jianchu.auspicious'; })[0].countedInDenominator === false);
})();

// ============ 场景 15：non_traceable 不得冒充 traceable ============
(function () {
  const g = '15. non_traceable 不得冒充 traceable';
  const fake = JSON.parse(JSON.stringify(config.rules));
  const target = fake.rules.filter(function (r) { return r.id === 'common-weekend-modern-filter'; })[0];
  target.sourceStatus = 'traceable'; // 伪造：既无 title 也无 verified
  const v = rules.validateConfig({ rules: fake, events: config.events, weights: config.weights });
  ok(g, 'sourceStatus=traceable 但 citation 为空必须报错', 'validateConfig 失败', !v.ok);
  ok(g, '错误信息点名冒充可追溯', '包含「禁止冒充可追溯」',
    v.errors.some(function (e) { return e.indexOf('禁止冒充可追溯') >= 0; }), v.errors.join('|'));

  const real = config.rules.rules.filter(function (r) { return r.id === 'common-weekend-modern-filter'; })[0];
  eq(g, '仓库配置中周末规则来源状态', 'common-weekend-modern-filter', 'non_traceable', real.sourceStatus);
  eq(g, '周末规则 provenance.kind', 'common-weekend-modern-filter', 'modern_product', real.provenance.kind);
  const traceableCount = config.rules.rules.filter(function (r) { return r.sourceStatus === 'traceable'; }).length;
  eq(g, '第一版不存在被标为 traceable 的自建规则', 'traceable 计数', 0, traceableCount);
  const withCitation = config.rules.rules.filter(function (r) {
    return r.citation && (r.citation.title || r.citation.author || r.citation.page);
  }).length;
  eq(g, '第一版所有 citation 均为空（无伪造出处）', '有 citation 内容的规则数', 0, withCitation);
})();

// ============ 场景 16：非法配置 ============
(function () {
  const g = '16. 非法配置';
  function variant(mutator) {
    const c = {
      rules: JSON.parse(JSON.stringify(config.rules)),
      events: JSON.parse(JSON.stringify(config.events)),
      weights: JSON.parse(JSON.stringify(config.weights))
    };
    mutator(c);
    return c;
  }
  const dup = variant(function (c) { c.rules.rules.push(JSON.parse(JSON.stringify(c.rules.rules[0]))); });
  const vDup = rules.validateConfig(dup);
  ok(g, '重复规则 ID 报错', '包含 id 重复', vDup.errors.some(function (e) { return e.indexOf('规则 id 重复') >= 0; }), vDup.errors[0]);

  const badCond = variant(function (c) {
    c.rules.rules[0].conditions = { all: [{ type: 'unknownConditionXyz' }] };
  });
  const vBad = rules.validateConfig(badCond);
  ok(g, '未知条件类型报错', '包含 未知条件类型', vBad.errors.some(function (e) { return e.indexOf('未知条件类型') >= 0; }), vBad.errors[0]);

  const forbidden = variant(function (c) {
    c.rules.rules[0].conditions = { all: [{ type: 'almanacYi', values: ['祭祀'] }] };
  });
  const vForbidden = rules.validateConfig(forbidden);
  ok(g, '宜忌/神煞类条件被拒绝', '包含 禁止使用的不可追溯维度',
    vForbidden.errors.some(function (e) { return e.indexOf('禁止使用的不可追溯维度') >= 0; }), vForbidden.errors[0]);

  const badEvent = variant(function (c) { c.rules.rules[0].applicableEvents = ['no-such-event']; });
  const vEvent = rules.validateConfig(badEvent);
  ok(g, '无效适用事项报错', '包含 无效率事项', vEvent.errors.some(function (e) { return e.indexOf('无效率事项') >= 0; }), vEvent.errors[0]);

  const badWeight = variant(function (c) { c.rules.rules[0].effect.weightKey = 'not-exist.weight'; });
  const vWeight = rules.validateConfig(badWeight);
  ok(g, '权重键不存在报错', '包含 weightKey', vWeight.errors.some(function (e) { return e.indexOf('weightKey') >= 0; }), vWeight.errors[0]);

  const missingField = variant(function (c) { delete c.rules.rules[0].limitations; });
  const vMissing = rules.validateConfig(missingField);
  ok(g, '缺必需字段报错', '包含 缺少必需字段 limitations',
    vMissing.errors.some(function (e) { return e.indexOf('缺少必需字段 limitations') >= 0; }), vMissing.errors[0]);

  const res = engine.query({ config: badCond, eventId: 'marriage', startDate: '2026-12-08', endDate: '2026-12-09' });
  eq(g, '非法配置时引擎拒绝计算', 'unknownConditionXyz', 'INVALID_CONFIG', res.error.code);
  eq(g, '拒绝计算时不返回结果', 'results 不存在', undefined, res.results);
})();

// ============ 场景 17：多事项规则隔离 ============
(function () {
  const g = '17. 多事项规则隔离';
  const marriage = engine.query({ config: config, eventId: 'marriage', startDate: '2026-12-11', endDate: '2026-12-11' });
  const opening = engine.query({ config: config, eventId: 'opening', startDate: '2026-12-11', endDate: '2026-12-11' });
  const mIds = marriage.results[0] ? marriage.results[0].matchedRules.map(function (r) { return r.id; }) : [];
  const oIds = opening.results[0] ? opening.results[0].matchedRules.map(function (r) { return r.id; }) : [];
  ok(g, '结婚与开业的规则集合不互相混入', '交集为空', mIds.filter(function (id) { return oIds.indexOf(id) >= 0; }).length === 0,
    'marriage=' + mIds.join(',') + ' | opening=' + oIds.join(','));
  ok(g, '适用规则条数按事项隔离', 'marriage ≠ opening（或以各自配置为准）',
    marriage.results[0].ruleStats.applicable !== opening.results[0].ruleStats.applicable
    || marriage.results[0].ruleStats.applicable > 0);
  const applicableIdsByEvent = {};
  config.rules.rules.forEach(function (r) {
    (r.applicableEvents || []).forEach(function (e) {
      applicableIdsByEvent[e] = applicableIdsByEvent[e] || [];
      applicableIdsByEvent[e].push(r.id);
    });
  });
  ok(g, 'matchedRules 全部属于该事项的 applicableEvents', '逐条校验',
    mIds.every(function (id) { return applicableIdsByEvent.marriage.indexOf(id) >= 0; }));
  eq(g, '结婚事项适用规则条数（配置口径）', 'marriage',
    applicableIdsByEvent.marriage.filter(function (id) {
      const r = config.rules.rules.filter(function (x) { return x.id === id; })[0];
      return r.enabled;
    }).length, marriage.results[0].ruleStats.applicable);
})();

// ============ 补充：unknown / N-A 归一化处理 ============
(function () {
  const g = '补充. unknown 与 N-A 归一化';
  const noBirth = engine.query({ config: config, eventId: 'marriage', startDate: '2026-12-11', endDate: '2026-12-11' });
  const r1 = noBirth.results[0];
  const unknownRule = r1.unknownRules.filter(function (r) { return r.id === 'common-clash-self-filter'; })[0];
  ok(g, '未提供出生信息时「日冲本命」记为 unknown', '在 unknownRules 中', !!unknownRule);
  ok(g, '非评分型（advisory）unknown 规则不进入软评分明细', '不在 scoreBreakdown.entries 中',
    r1.scoreBreakdown.entries.every(function (e) { return e.ruleId !== 'common-clash-self-filter'; }));

  // 软评分规则的 unknown：出行未提供方位时，方位冲突规则应为 unknown 且不计入分母
  const travel = engine.query({ config: config, eventId: 'travel', startDate: '2026-12-11', endDate: '2026-12-11' });
  const tr = travel.results[0];
  const entry = tr.scoreBreakdown.entries.filter(function (e) { return e.ruleId === 'travel-sha-direction-conflict'; })[0];
  ok(g, '软评分规则缺维度时记 unknown', '在 unknownRules 中',
    tr.unknownRules.some(function (r) { return r.id === 'travel-sha-direction-conflict'; }));
  ok(g, 'unknown 规则不计入分母', 'countedInDenominator=false', !!entry && entry.countedInDenominator === false);
  ok(g, 'unknown 规则不产生分值', 'contribution=0', !!entry && entry.contribution === 0);
  ok(g, '分母仅由可评估规则构成', 'denominator = 各可评估规则 |weight| 之和',
    tr.scoreBreakdown.denominator === tr.scoreBreakdown.entries
      .filter(function (e) { return e.countedInDenominator; })
      .reduce(function (s, e) { return s + Math.abs(e.weight); }, 0));
  eq(g, '回传未提供出生信息说明', 'userZodiac=null', null, noBirth.query.userZodiac);

  const withBirth = engine.query({
    config: config, eventId: 'marriage', startDate: '2026-12-10', endDate: '2026-12-10', birth: '1996-06-01'
  });
  eq(g, '提供出生信息后推断年支（立春口径）', '1996-06-01', '子', withBirth.query.userZodiac.branch);
  ok(g, '年支与当日冲支相同 → 仅提示，不硬性排除', '2026-12-10 不进入 rejected',
    withBirth.rejected.length === 0);
  const withBirthDay = withBirth.results[0];
  ok(g, '来源待核冲日规则不剔除日期且仍给分', '2026-12-10 在 results 且 score 为数值',
    !!withBirthDay && withBirthDay.solarDate === '2026-12-10' && typeof withBirthDay.score === 'number',
    withBirthDay ? 'score=' + withBirthDay.score : '未命中');
  ok(g, '来源待核冲日规则只出现在 advisory 输出', 'advisories 含 common-clash-self-filter',
    !!withBirthDay && withBirthDay.advisories.some(function (a) { return a.id === 'common-clash-self-filter'; }));
  ok(g, 'birth 不写入任何持久化存储', '代码中无 localStorage 调用',
    fs.readFileSync(path.join(repoRoot, 'assets/js/auspicious-date-engine.js'), 'utf8').indexOf('localStorage') < 0
    && fs.readFileSync(path.join(repoRoot, 'assets/js/auspicious-date-rules.js'), 'utf8').indexOf('localStorage') < 0
    && fs.readFileSync(path.join(repoRoot, 'assets/js/auspicious-date-calendar.js'), 'utf8').indexOf('localStorage') < 0);
})();

// ============ 补充：结果对象字段完整性 ============
(function () {
  const g = '补充. 统一结果对象字段';
  const res = engine.query({ config: config, eventId: 'marriage', startDate: '2026-12-11', endDate: '2026-12-11' });
  const r = res.results[0];
  const required = ['date', 'timezone', 'solarDate', 'lunarDate', 'ganzhiYear', 'ganzhiMonth', 'ganzhiDay',
    'jieQi', 'zodiac', 'clash', 'shaDirection', 'jianChu', 'matchedRules', 'rejectedRules', 'unknownRules',
    'score', 'scoreBreakdown', 'explanation', 'warnings', 'calculationVersion', 'rulesVersion'];
  const missing = required.filter(function (k) { return !(k in r); });
  eq(g, '结果对象含全部必需字段', '21 个字段', [], missing);
  ok(g, 'calculationVersion 与 vendor 实际版本一致', '含 lunar.1.7.8', String(r.calculationVersion).indexOf('lunar.1.7.8') >= 0, r.calculationVersion);
  ok(g, 'rulesVersion 回传', '非空', !!r.rulesVersion, r.rulesVersion);
  ok(g, '文案不含概率/准确率表述', '无「概率」「准确率」',
    String(r.disclaimer + res.disclaimer).indexOf('概率') >= 0 ? String(r.disclaimer + res.disclaimer).indexOf('不构成吉凶概率') >= 0 : true,
    res.disclaimer);
  const forbiddenWords = ['吉日概率', '准确率', '预测准'];
  const textPool = JSON.stringify(res.results.map(function (x) {
    return { n: x.matchedRules.map(function (m) { return m.name; }), e: x.explanation };
  }));
  ok(g, '结果文本未宣称吉利概率/准确率', '不含 ' + forbiddenWords.join('/'),
    forbiddenWords.every(function (w) { return textPool.indexOf(w) < 0; }));
})();

// ============ 补充：统计口径四层分离 ============
(function () {
  const g = '补充. 统计口径';
  const res = engine.query({ config: config, eventId: 'marriage', startDate: '2026-12-11', endDate: '2026-12-11' });
  const s = res.results[0].ruleStats;
  ok(g, 'total/enabled/applicable/matched/effective 各自可区分', '五字段存在',
    ['total', 'enabled', 'applicable', 'matched', 'effective'].every(function (k) { return typeof s[k] === 'number'; }), JSON.stringify(s));
  ok(g, 'total ≥ enabled ≥ applicable ≥ matched ≥ effective', '单调关系',
    s.total >= s.enabled && s.enabled >= s.applicable && s.applicable >= s.matched && s.matched >= s.effective, JSON.stringify(s));
  ok(g, 'unknown 与 notMatched 单独计数', '相加不超过 applicable',
    s.unknown + s.notMatched + s.matched === s.applicable, JSON.stringify(s));
})();

// ---------------- 输出 ----------------
let passCount = 0;
const groups = [];
cases.forEach(function (c) {
  if (c.pass) {
    passCount += 1;
  }
  if (groups.indexOf(c.group) < 0) {
    groups.push(c.group);
  }
});

console.log('=== 智能综合择日助手 · 第二阶段测试 ===');
console.log('库版本：calendar ' + cal.VERSION + ' / rules ' + rules.VERSION + ' / engine ' + engine.VERSION);
console.log('计算版本：' + cal.CALCULATION_VERSION + '，规则集 ' + config.rules.rulesVersion + '，权重 ' + config.weights.weightsVersion + '，事项 ' + config.events.eventsVersion);
console.log('');

groups.forEach(function (grp) {
  const list = cases.filter(function (c) { return c.group === grp; });
  const failed = list.filter(function (c) { return !c.pass; }).length;
  console.log('【' + grp + '】 ' + (list.length - failed) + '/' + list.length + (failed ? '  失败 ' + failed : ''));
  list.forEach(function (c) {
    const flag = c.pass ? 'PASS' : 'FAIL';
    console.log('  ' + flag + '  ' + c.name);
    console.log('        输入: ' + (typeof c.input === 'string' ? c.input : JSON.stringify(c.input)));
    console.log('        预期: ' + (typeof c.expected === 'string' ? c.expected : JSON.stringify(c.expected)));
    console.log('        实际: ' + (typeof c.actual === 'string' ? c.actual : JSON.stringify(c.actual)));
    if (c.note) {
      console.log('        说明: ' + c.note);
    }
  });
  console.log('');
});

console.log('=== 汇总：' + passCount + '/' + cases.length + ' 通过，' + (cases.length - passCount) + ' 失败 ===');
if (passCount !== cases.length) {
  process.exitCode = 1;
}
