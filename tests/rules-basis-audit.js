#!/usr/bin/env node
// tests/rules-basis-audit.js
// 择日规则集「计算依据审计」自检（P1）。
//
// 背景：规则集 citation 全部为空并标记 unverified，这是刻意的——没有任何单一权威定本
// 可指定版本与页码，填书名即属伪造出处。因此「来源可核」的落实方式不是补 citation，
// 而是 basisAudit：
//   1) computedBy 必须是 lunar-javascript 1.7.8 中真实存在的 API，且能实际调用；
//   2) apiProbe 记录该 API 在样本日期上的实际返回值，本脚本现场复算比对；
//   3) mappingStatus 说明「某历法值取为吉或忌」这一步的依据等级，必须是 meta 已定义值；
//   4) citation 仍必须全空 + unverified —— 本脚本是防伪造回归，任何人补假出处即失败。
//
// 用法：node tests/rules-basis-audit.js
'use strict';

const path = require('path');
const fs = require('fs');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const ruleset = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/data/auspicious-rules.json'), 'utf8'));

const libPath = path.join(ROOT, 'assets/vendor/lunar-1.7.8.js');
const ctx = { console, module: { exports: {} }, exports: {}, window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(libPath, 'utf8'), ctx);
// 库以 CommonJS 方式导出：类挂在 module.exports 上（Solar / Lunar 同层）。
const LIB = (ctx.module && ctx.module.exports && ctx.module.exports.Lunar) ? ctx.module.exports : ctx;
const LunarLib = LIB.Lunar;
const SolarCls = LIB.Solar || LunarLib.fromYmd(2026, 1, 1).getSolar().constructor;

const failures = [];
let checks = 0;

function check(name, ok, detail) {
  checks += 1;
  if (!ok) failures.push(name + (detail ? ' — ' + detail : ''));
}

const ALLOWED_MAPPING = Object.keys((ruleset.meta && ruleset.meta.mappingStatusKinds) || {});
const CITATION_KEYS = ['title', 'author', 'edition', 'chapter', 'page', 'quoteOrSummary'];

check('lunar 库可加载', !!LunarLib, 'assets/vendor/lunar-1.7.8.js');
check('meta.mappingStatusKinds 已定义', ALLOWED_MAPPING.length >= 4, ALLOWED_MAPPING.join('/'));
check('规则集非空', (ruleset.rules || []).length > 0, String((ruleset.rules || []).length));

function ymd(s) {
  return s.split('-').map((x) => parseInt(x, 10));
}

(ruleset.rules || []).forEach(function (r) {
  const tag = '[' + r.id + ']';
  const audit = r.basisAudit;
  check(tag + ' 有 basisAudit', !!audit);
  if (!audit) return;

  // 1) computedBy 必须真实可调
  const computed = audit.computedBy || [];
  check(tag + ' computedBy 非空', computed.length > 0);
  computed.forEach(function (expr) {
    const m = /^(Lunar|Solar)\.(\w+)\(\)$/.exec(expr);
    check(tag + ' computedBy 格式可解析：' + expr, !!m, expr);
    if (!m) return;
    let target = null;
    let label = '';
    try {
      const probe = LunarLib.fromYmd(2026, 12, 15);
      target = m[1] === 'Lunar' ? probe : probe.getSolar();
      label = m[1];
      check(tag + ' ' + label + '.' + m[2] + ' 存在', typeof target[m[2]] === 'function', expr);
      if (typeof target[m[2]] === 'function') {
        const v = target[m[2]]();
        check(tag + ' ' + expr + ' 返回非 undefined', v !== undefined, String(v));
      }
    } catch (e) {
      check(tag + ' ' + expr + ' 可调用', false, e.message);
    }
  });

  // 2) apiProbe 现场复算
  if (audit.apiProbe) {
    const d = ymd(audit.apiProbe.date);
    // apiProbe.date 记录的是公历日期，必须经 Solar → Lunar 转换后再取历法值，
    // 不能直接 Lunar.fromYmd(公历年月日)（那是把公历数字当成农历读）。
    const solar = SolarCls.fromYmd(d[0], d[1], d[2]);
    const lunar = solar.getLunar();
    let sampleValues = [];
    try {
      const first = /^(Lunar|Solar)\.(\w+)\(\)$/.exec(computed[0] || '');
      check(tag + ' apiProbe 日期合法', !!first && !!lunar, audit.apiProbe.date);
      if (first) {
        const obj = first[1] === 'Lunar' ? lunar : solar;
        sampleValues.push(obj[first[2]]());
      }
    } catch (e) {
      check(tag + ' apiProbe 复算可执行', false, e.message);
    }
    check(tag + ' apiProbe.value 与复算一致',
      JSON.stringify(sampleValues) === JSON.stringify(audit.apiProbe.value),
      '记录 ' + JSON.stringify(audit.apiProbe.value) + ' / 复算 ' + JSON.stringify(sampleValues));
  } else {
    check(tag + ' 无 apiProbe 时必须标记 requiresUserInput', audit.requiresUserInput === true);
    check(tag + ' requiresUserInput 需有 probeNote 说明', typeof audit.probeNote === 'string' && audit.probeNote.length > 10);
  }

  // 3) mappingStatus 合法
  check(tag + ' mappingStatus 在 meta 定义内', ALLOWED_MAPPING.indexOf(audit.mappingStatus) >= 0, salt(audit.mappingStatus));
  check(tag + ' mappingNote 非空', typeof audit.mappingNote === 'string' && audit.mappingNote.length > 8);

  // 4) 防伪造出处回归：citation 必须仍为空
  CITATION_KEYS.forEach(function (k) {
    check(tag + ' citation.' + k + ' 仍为空（不得伪造出处）', (r.citation || {})[k] === '', String((r.citation || {})[k]));
  });
  check(tag + ' citation.verificationStatus 仍为 unverified',
    (r.citation || {}).verificationStatus === 'unverified', (r.citation || {}).verificationStatus);
  check(tag + ' basisAudit.citationStatus 与 citation 空态一致',
    audit.citationStatus === 'no_canonical_edition', String(audit.citationStatus));

  // 5) 与 provenance 不矛盾
  const kinds = Object.keys((ruleset.meta && ruleset.meta.provenanceKinds) || {});
  check(tag + ' provenance.kind 在 meta 定义内', kinds.indexOf((r.provenance || {}).kind) >= 0, String((r.provenance || {}).kind));
  if ((r.provenance || {}).kind === 'modern_product') {
    check(tag + ' modern_product 不得标 folk_common', audit.mappingStatus !== 'folk_common', audit.mappingStatus);
  }
});

function salt(v) {
  return String(v);
}

console.log('规则集 ' + ruleset.rulesVersion + '，规则 ' + (ruleset.rules || []).length +
  ' 条，mappingStatus 取值 ' + ALLOWED_MAPPING.join('/'));
if (failures.length) {
  console.log('\nFAIL（' + failures.length + '/' + checks + '）');
  failures.forEach(function (f) { console.log('  ✗ ' + f); });
  process.exit(1);
}
console.log('PASS：' + checks + '/' + checks + ' —— basisAudit 与 lunar 1.7.8 实算一致，citation 仍为未核验空态');
