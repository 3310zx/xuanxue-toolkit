#!/usr/bin/env node
// tests/name-copy.js
// M2 三才文案层自检：25 种结构全覆盖、倾向与生克判定一致、无吉凶判词、与 $81 数理档位冲突显式披露。
// 运行：node tests/name-copy.js
'use strict';

const path = require('path');
const WEB = path.resolve(__dirname, '..');

require(path.join(WEB, 'assets/data/kangxi-strokes.js'));
require(path.join(WEB, 'assets/data/shuli81.js'));
const Engine = require(path.join(WEB, 'assets/js/name-engine.js'));
const Rules = require(path.join(WEB, 'assets/name-rules.js'));

let pass = 0;
const failures = [];

function eq(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    pass += 1;
    return;
  }
  failures.push(label + '\n    期望: ' + e + '\n    实际: ' + a);
}
function ok(cond, label, extra) {
  if (cond) {
    pass += 1;
    return;
  }
  failures.push(label + (extra ? '\n    ' + extra : ''));
}

// ---------- 1. 25 种结构全覆盖 ----------
const TYPES = ['生', '克', '比和', '被生', '被克'];
const expectedKeys = [];
for (const t of TYPES) for (const d of TYPES) expectedKeys.push(t + '|' + d);

const keys = Rules.allKeys();
eq(keys.slice().sort(), expectedKeys.slice().sort(), '结构键应为完整 5×5 共 25 条');
eq(keys.length, 25, '结构条数');

const missingCopy = expectedKeys.filter((k) => {
  const s = Rules.structOf(k.split('|')[0], k.split('|')[1]);
  return !s || !s.title || !s.summary;
});
eq(missingCopy, [], '每条结构都应有 title 与 summary');

const shortSummary = expectedKeys.filter((k) => {
  const s = Rules.structOf(k.split('|')[0], k.split('|')[1]);
  return s.summary.replace(/[^\u4e00-\u9fa5]/g, '').length < 18;
});
eq(shortSummary, [], '每条 summary 应有足够信息量（不少于 18 个汉字）');

const titles = expectedKeys.map((k) => Rules.structOf(k.split('|')[0], k.split('|')[1]).title);
eq(new Set(titles).size, 25, '25 条 title 不得重复');
const summaries = expectedKeys.map((k) => Rules.structOf(k.split('|')[0], k.split('|')[1]).summary);
eq(new Set(summaries).size, 25, '25 条 summary 不得重复');

// ---------- 2. 倾向判定与结构分一致（无矛盾档位） ----------
const tendMismatch = [];
const seen = {};
for (const k of expectedKeys) {
  const [t, d] = k.split('|');
  const got = Rules.tendencyOf(t, d);
  const expectScore = Rules.SCORE_TIAN[t] + Rules.SCORE_DI[d];
  const expectTend = expectScore >= 3 ? '顺势' : expectScore >= 1 ? '中和' : '留意';
  if (!got || got.score !== expectScore || got.tendency !== expectTend) {
    tendMismatch.push(k + ' 期望 ' + expectTend + '/' + expectScore + ' 实际 ' + (got && got.tendency) + '/' + (got && got.score));
  }
  seen[expectTend] = (seen[expectTend] || 0) + 1;
}
eq(tendMismatch, [], '25 种结构的倾向应与结构分公式一致');
eq([seen.顺势 || 0, seen.中和 || 0, seen.留意 || 0], [4, 10, 11], '三档分布');
eq(Rules.tendencyOf('不存在', '生'), null, '未知关系类型应返回 null');

// ---------- 3. 文案不得出现吉凶判词 ----------
const BANNED = ['大吉', '大凶', '必发', '必定', '注定', '必然成功', '必定成功', '旺财', '克夫', '克妻', '必死', '绝后', '包治'];
const bannedHit = [];
for (const k of expectedKeys) {
  const s = Rules.structOf(k.split('|')[0], k.split('|')[1]);
  for (const w of BANNED) {
    if (s.title.indexOf(w) >= 0 || s.summary.indexOf(w) >= 0) bannedHit.push(k + ' -> ' + w);
  }
}
for (const t of Rules.META.tendencySet) {
  for (const w of BANNED) if (Rules.ADVICE[t].indexOf(w) >= 0) bannedHit.push('advice/' + t + ' -> ' + w);
}
eq(bannedHit, [], '文案不得含吉凶判词');
ok(/各家口诀略有差异/.test(Rules.META.sourceNote), '来源声明应含「各家口诀略有差异」');
ok(/非古人原文/.test(Rules.META.sourceNote), '来源声明应注明非古人原文');
ok(/非古籍原文/.test(Rules.META.statement), '口径声明应写明非古籍原文');

// ---------- 4. 与引擎集成的真实算例 ----------
const r1 = Rules.explain(Engine.compute('王小明')); // 土生金 · 金克木 => 生|克
ok(r1 && r1.ok, '王小明 应可生成三才解读');
eq(r1.key, '生|克', '王小明 结构键');
eq(r1.title, '先扶后制', '王小明 结构标题');
eq(r1.tendency, '中和', '王小明 倾向');
eq(r1.score, 2, '王小明 结构分');
eq(r1.lines.map((l) => l.text), ['天格土对人格金：土生金。', '人格金对地格木：金克木。'], '王小明 两句关系说明');
eq(r1.axis, { tian: '土', ren: '金', di: '木' }, '王小明 三才五行回填');
ok(r1.advice && r1.advice.length > 10, '王小明 应给出倾向建议');
eq(r1.conflicts, [], '三才中和时不产生档位冲突提示');
ok(/不做取名推荐/.test(r1.boundary), '解读应带边界声明');

const r2 = Rules.explain(Engine.compute('李刚')); // 金金比和 · 金克木 => 比和|克
eq(r2.key, '比和|克', '李刚 结构键');
eq(r2.title, '同气下制', '李刚 结构标题');
eq(r2.tendency, '中和', '李刚 倾向');

const r3 = Rules.explain(Engine.compute('欧阳明华')); // 天格木克人格土；地格木克人格土 => 克|被克
eq(r3.key, '克|被克', '欧阳明华 结构键');
eq(r3.title, '两向收紧', '欧阳明华 结构标题');
eq(r3.tendency, '留意', '欧阳明华 倾向');
eq(r3.score, -2, '欧阳明华 结构分');

// 顺势算例：构造天格生人格、人格生地格
const chain = [
  { name: '木生火生土', res: { ok: true, sancai: { tian: '木', ren: '火', di: '土', tianToRen: { type: '生', label: '木生火' }, renToDi: { type: '生', label: '火生土' } }, grids: {} } },
];
const rc = Rules.explain(chain[0].res);
eq(rc.key, '生|生', '相生贯通算例 结构键');
eq(rc.tendency, '顺势', '相生贯通算例 倾向');
eq(rc.score, 4, '相生贯通算例 结构分');
eq(rc.title, '上下贯通', '相生贯通算例 标题');

// ---------- 5. 与 81 数理档位冲突须显式披露 ----------
const conflictA = Rules.explain({
  ok: true,
  sancai: { tian: '木', ren: '火', di: '土', tianToRen: { type: '生', label: '木生火' }, renToDi: { type: '生', label: '火生土' } },
  grids: { ren: { shuli: { n: 34, name: '破家', grade: '凶' } } },
});
eq(conflictA.tendency, '顺势', '冲突算例A 仍按结构给顺势');
eq(conflictA.conflicts.length, 1, '顺势 + 人格凶档 应披露 1 条冲突');
eq(conflictA.conflicts[0].code, 'tendency-vs-grade', '冲突码');
ok(/34/.test(conflictA.conflicts[0].message), '冲突提示应带上人格数理数字', conflictA.conflicts[0].message);
ok(/宜合看而不取单一结论/.test(conflictA.conflicts[0].message), '冲突提示应给出合看口径');

const conflictB = Rules.explain({
  ok: true,
  sancai: { tian: '木', ren: '土', di: '土', tianToRen: { type: '克', label: '木克土' }, renToDi: { type: '克', label: '土克水' } },
  grids: { ren: { shuli: { n: 16, name: '厚重', grade: '吉' } } },
});
eq(conflictB.tendency, '留意', '冲突算例B 仍按结构给留意');
eq(conflictB.conflicts.length, 1, '留意 + 人格吉档 应披露 1 条冲突');
ok(/宜分别看/.test(conflictB.conflicts[0].message), '冲突提示B 口径');

const noConflict = Rules.explain({
  ok: true,
  sancai: { tian: '木', ren: '火', di: '土', tianToRen: { type: '生', label: '木生火' }, renToDi: { type: '克', label: '火生土' } },
  grids: { ren: { shuli: { n: 8, name: '八卦', grade: '凶' } } },
});
eq(noConflict.tendency, '中和', '中和档算例倾向');
eq(noConflict.conflicts, [], '中和档不触发冲突披露');

// ---------- 6. 兜底 ----------
eq(Rules.explain(null), null, '空输入返回 null');
eq(Rules.explain({ ok: false, code: 'missing-strokes' }), null, '计算失败返回 null');
eq(Rules.explain({ ok: true, sancai: { tianToRen: null, renToDi: null } }), null, '缺生克数据返回 null');

// ---------- 汇总 ----------
const total = pass + failures.length;
if (failures.length === 0) {
  console.log('name 三才文案自检：通过 ' + pass + '/' + total);
  console.log('结构覆盖 ' + keys.length + '/25，倾向分布 顺势 ' + (seen.顺势 || 0) + ' / 中和 ' + (seen.中和 || 0) + ' / 留意 ' + (seen.留意 || 0));
  process.exit(0);
}
console.log('name 三才文案自检：失败 ' + failures.length + '/' + total);
for (const f of failures) console.log('  ✗ ' + f);
process.exit(1);
