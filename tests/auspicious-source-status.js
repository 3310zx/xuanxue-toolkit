#!/usr/bin/env node
// tests/auspicious-source-status.js
// 智能综合择日助手 · 来源状态约束专项测试（Node 直接运行，无外部依赖）
// 运行：node tests/auspicious-source-status.js
//
// 验证目标（对应第二轮验收修正）：
//   (1) 产品配置未被改成 traceable，来源待核规则仍是 pending / non_traceable；
//   (2) sourceStatus=pending 的规则配置 hardReject 会被校验阶段明确拒绝（错误码 + 字段定位）；
//   (3) sourceStatus=non_traceable 同样受限；
//   (4) sourceStatus=traceable 但缺少明确授权时仍被拒绝（E_HARDREJECT_AUTHORIZATION）；
//   (5) sourceStatus=traceable + effect.authorization 授权成立时，hardReject 合法且确实排除日期；
//   (6) 正常产品配置下破日规则不剔除日期，只出现在 advisories 提示输出中；
//   (7) advisory 规则不进入评分明细、不影响综合评分与分母。
//
// 说明：场景 4/5 使用的 citation 与 authorization 均为测试夹具，仅用于验证授权链路，
// 不代表任何真实典籍来源，也不会写回 assets/data。
'use strict';

const path = require('path');

const repoRoot = path.join(__dirname, '..');
const lunarLib = require(path.join(repoRoot, 'assets/vendor/lunar-1.7.8.js'));
const cal = require(path.join(repoRoot, 'assets/js/auspicious-date-calendar.js'));
const rules = require(path.join(repoRoot, 'assets/js/auspicious-date-rules.js'));
const engine = require(path.join(repoRoot, 'assets/js/auspicious-date-engine.js'));
cal.attach(lunarLib);

const config = rules.loadFromDisk(path.join(repoRoot, 'assets/data'));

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

// ---------------- 辅助：克隆规则集并做定向变更 ----------------
function withRules(mutator) {
  const ruleset = JSON.parse(JSON.stringify(config.rules));
  mutator(ruleset.rules);
  return { rules: ruleset, events: config.events, weights: config.weights };
}
function findRule(list, id) {
  return list.filter(function (r) { return r.id === id; })[0];
}
function testCitation() {
  return {
    title: '测试夹具（不构成真实引用）',
    author: '',
    edition: '',
    chapter: '',
    page: '',
    quoteOrSummary: '仅测试用，不代表任何典籍原文',
    verificationStatus: 'verified'
  };
}
function hasError(validation, code, fieldHint) {
  return (validation.errors || []).some(function (e) {
    return e.indexOf(code) >= 0 && (!fieldHint || e.indexOf(fieldHint) >= 0);
  });
}

// ============ 场景 1：产品配置来源状态现状 ============
(function () {
  const g = '1. 产品配置来源状态现状';
  const list = config.rules.rules;
  const byStatus = { traceable: 0, pending: 0, non_traceable: 0 };
  const byEffect = {};
  list.forEach(function (r) {
    byStatus[r.sourceStatus] = (byStatus[r.sourceStatus] || 0) + 1;
    byEffect[r.effect.type] = (byEffect[r.effect.type] || 0) + 1;
  });
  eq(g, 'traceable 规则数为 0（未把待核规则改成 traceable）', '配置口径', 0, byStatus.traceable || 0, JSON.stringify(byStatus));
  ok(g, '仍存在 pending 规则', 'pending > 0', (byStatus.pending || 0) > 0, 'pending=' + (byStatus.pending || 0));
  ok(g, '仍存在 non_traceable 规则', 'non_traceable > 0', (byStatus.non_traceable || 0) > 0, 'non_traceable=' + (byStatus.non_traceable || 0));
  eq(g, '产品配置中不再有 hardReject 规则', 'hardReject 计数', 0, byEffect.hardReject || 0, JSON.stringify(byEffect));
  ok(g, '存在 advisory 规则', 'advisory >= 3', (byEffect.advisory || 0) >= 3, 'advisory=' + (byEffect.advisory || 0));

  const breakRule = findRule(list, 'marriage-jianchu-break');
  ok(g, '破日规则存在', '按 id 命中', !!breakRule);
  eq(g, '破日规则仍为来源待核', 'sourceStatus', 'pending', breakRule && breakRule.sourceStatus);
  eq(g, '破日规则效果为 advisory（非排除机制）', 'effect.type', 'advisory', breakRule && breakRule.effect.type);
  eq(g, '破日规则 citation.title 仍为空（未伪造出处）', '', '', breakRule && breakRule.citation.title);
  eq(g, '破日规则 citation 仍为未核验', 'verificationStatus', 'unverified',
    breakRule && breakRule.citation.verificationStatus);
  eq(g, '破日规则条件未变', 'jianChuInList=[破]', '破', breakRule && breakRule.conditions.all[0].values[0]);

  const v = rules.validateConfig(config);
  ok(g, '产品配置整体校验通过', 'validateConfig ok', v.ok, (v.errors || []).join(' | '));
})();

// ============ 场景 2：pending 规则不得 hardReject ============
(function () {
  const g = '2. pending 规则 hardReject 被校验拒绝';
  const mutated = withRules(function (list) {
    const r = findRule(list, 'marriage-jianchu-break');
    r.effect = { type: 'hardReject', reasonKey: 'jianchu.break' };
  });
  const r = findRule(mutated.rules.rules, 'marriage-jianchu-break');
  eq(g, '构造前提：该规则仍为 pending', 'sourceStatus', 'pending', r.sourceStatus);

  const v = rules.validateConfig(mutated);
  ok(g, 'validateConfig 拒绝该配置', 'ok=false', v.ok === false);
  ok(g, '报出明确错误码 E_HARDREJECT_SOURCE_STATUS', '错误串含错误码',
    hasError(v, 'E_HARDREJECT_SOURCE_STATUS'), (v.errors || []).join(' | '));
  ok(g, '错误信息带字段定位 effect.type', '含 rules[i].effect.type',
    hasError(v, 'E_HARDREJECT_SOURCE_STATUS', '.effect.type'));
  ok(g, '错误信息提示改用 advisory', '含「请改用 advisory」',
    (v.errors || []).some(function (e) { return e.indexOf('advisory') >= 0; }));

  const q = engine.query({ config: mutated, eventId: 'marriage', startDate: '2026-12-10', endDate: '2026-12-10' });
  ok(g, '引擎拒绝带病计算（不静默降级）', 'ok=false / INVALID_CONFIG',
    q.ok === false && q.error && q.error.code === 'INVALID_CONFIG');
  ok(g, '不存在「排除候选日期」的结果对象', 'results 未返回', q.results === undefined);
})();

// ============ 场景 3：non_traceable 同样受限 ============
(function () {
  const g = '3. non_traceable 规则 hardReject 被校验拒绝';
  const targetId = 'common-weekend-modern-filter';
  const mutated = withRules(function (list) {
    const r = findRule(list, targetId);
    r.effect = { type: 'hardReject', reasonKey: 'jianchu.break' };
  });
  const r = findRule(mutated.rules.rules, targetId);
  ok(g, '构造前提：该规则为 non_traceable', 'sourceStatus', r.sourceStatus === 'non_traceable', r.sourceStatus);

  const v = rules.validateConfig(mutated);
  ok(g, 'validateConfig 拒绝该配置', 'ok=false', v.ok === false);
  ok(g, '报出明确错误码 E_HARDREJECT_SOURCE_STATUS', '错误串含错误码',
    hasError(v, 'E_HARDREJECT_SOURCE_STATUS'));

  const q = engine.query({ config: mutated, eventId: 'marriage', startDate: '2026-12-10', endDate: '2026-12-10' });
  ok(g, '引擎同样拒绝计算', 'ok=false', q.ok === false && q.error.code === 'INVALID_CONFIG');
})();

// ============ 场景 4：traceable 但缺少明确授权 → 仍拒绝 ============
(function () {
  const g = '4. traceable 无授权仍拒绝';
  const mutated = withRules(function (list) {
    const r = findRule(list, 'marriage-jianchu-break');
    r.sourceStatus = 'traceable';
    r.citation = testCitation();
    r.effect = { type: 'hardReject', reasonKey: 'jianchu.break' };
  });
  const v = rules.validateConfig(mutated);
  ok(g, '仅改为 traceable 不足以启用 hardReject', 'ok=false', v.ok === false);
  ok(g, '报出 E_HARDREJECT_AUTHORIZATION', '错误串含错误码', hasError(v, 'E_HARDREJECT_AUTHORIZATION'),
    (v.errors || []).join(' | '));
  ok(g, '错误信息带字段定位 effect.authorization', '含 .effect.authorization',
    hasError(v, 'E_HARDREJECT_AUTHORIZATION', '.effect.authorization'));
  ok(g, '不再报来源状态错误（该维度已合规）', '无 E_HARDREJECT_SOURCE_STATUS',
    !hasError(v, 'E_HARDREJECT_SOURCE_STATUS'));

  // 授权字段结构不完整（basis 为空）同样拒绝
  const mutated2 = withRules(function (list) {
    const r = findRule(list, 'marriage-jianchu-break');
    r.sourceStatus = 'traceable';
    r.citation = testCitation();
    r.effect = { type: 'hardReject', reasonKey: 'jianchu.break', authorization: { granted: true, basis: '   ' } };
  });
  const v2 = rules.validateConfig(mutated2);
  ok(g, 'authorization.basis 为空视同未授权', '仍报 E_HARDREJECT_AUTHORIZATION',
    v2.ok === false && hasError(v2, 'E_HARDREJECT_AUTHORIZATION'));
})();

// ============ 场景 5：traceable + 明确授权 → hardReject 合法且生效 ============
(function () {
  const g = '5. traceable + 授权可 hardReject';
  const mutated = withRules(function (list) {
    const r = findRule(list, 'marriage-jianchu-break');
    r.sourceStatus = 'traceable';
    r.citation = testCitation();
    r.effect = {
      type: 'hardReject',
      reasonKey: 'jianchu.break',
      authorization: { granted: true, basis: '测试夹具：仅验证授权链路，非真实来源授权' }
    };
  });
  const v = rules.validateConfig(mutated);
  ok(g, '合法路径：校验通过', 'ok=true', v.ok, (v.errors || []).join(' | '));

  const hr = rules.checkHardRejectEligibility(findRule(mutated.rules.rules, 'marriage-jianchu-break'), 'rules[0]');
  ok(g, 'checkHardRejectEligibility 判定允许', 'allowed=true', hr.allowed === true);

  const q = engine.query({ config: mutated, eventId: 'marriage', startDate: '2026-12-08', endDate: '2026-12-14' });
  ok(g, '查询正常返回', 'ok=true', q.ok === true);
  const rejectedBreak = q.rejected.filter(function (r) { return r.solarDate === '2026-12-10'; });
  eq(g, '破日（2026-12-10）被硬性排除', '在 rejected 中', 1, rejectedBreak.length);
  eq(g, '排除原因指向该规则', 'rejectedRules 含 marriage-jianchu-break', true,
    q.rejected[0].rejectedRules.some(function (r) { return r.id === 'marriage-jianchu-break'; }));
  eq(g, '被排除日不给分数', 'score=null（不出现在 results）', 0,
    q.results.filter(function (r) { return r.solarDate === '2026-12-10'; }).length);
})();

// ============ 场景 6：正常配置下破日不再剔除日期，只进 advisory ============
(function () {
  const g = '6. 正常配置破日只作提示';
  const q = engine.query({ config: config, eventId: 'marriage', startDate: '2026-12-08', endDate: '2026-12-14' });
  ok(g, '查询正常返回', 'ok=true', q.ok === true);
  eq(g, '无任何日期被硬性排除', 'rejected 为空', 0, q.rejected.length);

  const day = q.results.filter(function (r) { return r.solarDate === '2026-12-10'; })[0];
  ok(g, '破日仍在候选结果中', '2026-12-10 出现在 results', !!day);
  ok(g, '破日仍得到综合评分', 'typeof score === number', !!day && typeof day.score === 'number',
    day ? 'score=' + day.score : '未命中');
  eq(g, '该日 advisories 含破日规则', 'marriage-jianchu-break', 1,
    (day ? day.advisories : []).filter(function (a) { return a.id === 'marriage-jianchu-break'; }).length);
  const adv = (day.advisories || []).filter(function (a) { return a.id === 'marriage-jianchu-break'; })[0];
  eq(g, 'advisory 标记为仅提示', 'impact=informational_only', 'informational_only', adv && adv.impact);
  eq(g, 'advisory 级别已透出', 'advisoryLevel=caution', 'caution', adv && adv.advisoryLevel);
  eq(g, 'advisory 不进入 rejectedRules', 'rejectedRules 不含破日规则', 0,
    (day ? day.rejectedRules : []).filter(function (r) { return r.id === 'marriage-jianchu-break'; }).length);
  ok(g, '解释文本使用提示措辞', '含「提示（不参与评分、不排除日期）」',
    String(day ? day.explanation : '').indexOf('提示（不参与评分、不排除日期）') >= 0,
    day ? day.explanation : '');
  ok(g, '解释文本不含「排除：」', '无排除措辞',
    String(day ? day.explanation : '').indexOf('排除：') < 0);

  // 出行的建除破日同样只作提示
  const qTravel = engine.query({ config: config, eventId: 'moving', startDate: '2026-12-08', endDate: '2026-12-14' });
  const travelDay = qTravel.results.filter(function (r) { return r.solarDate === '2026-12-10'; })[0];
  ok(g, '搬迁事项破日同样不被剔除', '2026-12-10 在 results',
    !!travelDay && typeof travelDay.score === 'number');
  eq(g, '搬迁事项破日进入 advisories', 'moving-jianchu-break', 1,
    (travelDay ? travelDay.advisories : []).filter(function (a) { return a.id === 'moving-jianchu-break'; }).length);
})();

// ============ 场景 7：advisory 不影响评分与分母 ============
(function () {
  const g = '7. advisory 不影响综合评分';
  const q1 = engine.query({ config: config, eventId: 'marriage', startDate: '2026-12-10', endDate: '2026-12-10' });
  const d1 = q1.results[0];
  ok(g, '破日规则不进 scoreBreakdown', 'entries 不含 marriage-jianchu-break',
    !!d1 && d1.scoreBreakdown.entries.every(function (e) { return e.ruleId !== 'marriage-jianchu-break'; }));

  const mutated = withRules(function (list) {
    findRule(list, 'marriage-jianchu-break').enabled = false;
  });
  const q2 = engine.query({ config: mutated, eventId: 'marriage', startDate: '2026-12-10', endDate: '2026-12-10' });
  const d2 = q2.results[0];
  eq(g, '关闭该 advisory 规则后综合评分不变', 'score 相同', d1 && d1.score, d2 && d2.score);
  eq(g, '关闭该 advisory 规则后分母不变', 'denominator 相同',
    d1 && d1.scoreBreakdown.denominator, d2 && d2.scoreBreakdown.denominator);

  const matchedBreak = (d1.matchedRules || []).filter(function (r) { return r.id === 'marriage-jianchu-break'; })[0];
  eq(g, 'matchedRules 中该规则 effect 为 advisory', 'effect', 'advisory', matchedBreak && matchedBreak.effect);
  eq(g, 'matchedRules 中该规则 weight 为 null（不参与评分）', 'weight=null', null, matchedBreak && matchedBreak.weight);
})();

// ============ 输出 ============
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

console.log('=== 智能综合择日助手 · 来源状态约束测试 ===');
console.log('库版本：calendar ' + cal.VERSION + ' / rules ' + rules.VERSION + ' / engine ' + engine.VERSION);
console.log('规则集 ' + config.rules.rulesVersion + '，事项 ' + config.events.eventsVersion + '，权重 ' + config.weights.weightsVersion);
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
