#!/usr/bin/env node
// tests/rules-match.js
// Web 侧规则匹配器自检 + 与 Dart core 对拍。
// 基线：tests/rules-expected.json（由 packages/core/tool/export_rule_baseline.dart
// 从 assets/rules.json 导出，禁止手改；本脚本也接受 --baseline 指定文件）。
// 组合命中：tests/rules-fixture-cases.json 每组锁定一个日主五行×月支组合，
// 断言 expectedComboRule 必须被命中，保证 BZ-CB-* 的新增条目「测得到」。
// 用法：node tests/rules-match.js [--baseline path]
'use strict';

const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const PROJECT = path.join(ROOT, '..');

require(path.join(ROOT, 'assets/js/wall.js'));
require(path.join(ROOT, 'assets/js/dst.js'));
require(path.join(ROOT, 'assets/js/solar-time.js'));
require(path.join(ROOT, 'assets/js/cities.js'));
const lunar = require(path.join(ROOT, 'assets/vendor/lunar-1.7.8.js'));
const engine = require(path.join(ROOT, 'assets/js/bazi-engine.js'));

globalThis.XuanxueRulesConfig = { enabled: true, paths: [], expectedTotal: 116, freeQuota: 12 };
const rules = require(path.join(ROOT, 'assets/js/rules.js'));

function arg(name, dflt) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
}

const baselinePath = arg('--baseline', path.join(__dirname, 'rules-expected.json'));
const rulesPath = path.join(PROJECT, 'assets', 'rules.json');

function counts(list) {
  const out = { total: list.length, bazi: 0, palm: 0, free: 0 };
  for (const r of list) {
    if (r.scope === 'BAZI') out.bazi += 1;
    if (r.scope === 'PALM') out.palm += 1;
    if (r.tier === 'FREE') out.free += 1;
  }
  return out;
}

function main() {
  const problems = [];
  const payload = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
  const list = Array.isArray(payload) ? payload : payload.rules;
  const state = { status: 'ready', source: rulesPath, rules: list, counts: counts(list) };

  if (state.counts.total !== 116) problems.push('总数应为 116，实际 ' + state.counts.total);
  if (state.counts.bazi !== 99) problems.push('BAZI 应为 99，实际 ' + state.counts.bazi);
  if (state.counts.palm !== 17) problems.push('PALM 应为 17，实际 ' + state.counts.palm);

  // 1) 六型手相：每型至少 2 条专属命中，通用条目恰好 5 条
  const palmTypes = ['SQUARE', 'RECTANGLE', 'ROUND', 'OVAL', 'SPATULATE', 'KNOTTY'];
  const palmRows = [];
  for (const t of palmTypes) {
    const hits = rules.match(state, { palmType: t });
    const own = hits.filter((h) => h.matchedBy.join('').indexOf('ANY(') < 0);
    const any = hits.filter((h) => h.matchedBy.join('').indexOf('ANY(') >= 0);
    if (own.length < 2) problems.push(t + ' 专属命中不足 2 条（' + own.length + '）');
    if (any.length !== 5) problems.push(t + ' 通用命中应为 5 条，实际 ' + any.length);
    for (const h of hits) {
      if (!h.evidence || h.evidence.length < 8) problems.push(t + ' / ' + h.ruleId + ' evidence 过短');
      if (!(h.confidence >= 0 && h.confidence <= 1)) problems.push(t + ' / ' + h.ruleId + ' confidence 越界');
    }
    const ev = rules.evaluate(state, { palmType: t });
    if (ev.freeHits.length > 12) problems.push(t + ' 免费额度超过 12 条');
    if (ev.freeHits.length + ev.paidHitsLocked.length !== hits.filter((h) => h.tier === 'FREE').length) {
      problems.push(t + ' 免费/锁定切分未覆盖全部 FREE 条目');
    }
    for (const h of ev.paidHitsLocked) {
      if (!rules.summary(h.text) || rules.summary(h.text).length > 41) {
        problems.push(t + ' / ' + h.ruleId + ' 锁定项摘要长度异常');
      }
    }
    palmRows.push({ type: t, hits: hits.length, own: own.length, anyway: any.length, free: ev.freeHits.length });
  }

  // 1b) 锁定项摘要：首句截断 + 40 字上限 + 省略号
  const shortText = '这一条首句到此为止。后面还有更长的解释，不应出现在锁定摘要里。';
  if (rules.summary(shortText) !== '这一条首句到此为止。') {
    problems.push('summary 未在首个句末标点处截断');
  }
  const longText = '无句读的一长串说明文字' .repeat(6);
  const longSummary = rules.summary(longText);
  if (longSummary.length !== 41 || longSummary.slice(-1) !== '…') {
    problems.push('summary 超长时未按 40 字加省略号（实际 ' + longSummary.length + '）');
  }

  // 2) 无掌型时不命中 PALM
  if (rules.match(state, {}).length !== 0) problems.push('无输入时不应命中任何规则');

  // 2b) 组合规则命中：fixture 每组必须命中它锁定的 BZ-CB-* 条目
  const comboPath = path.join(__dirname, 'rules-fixture-cases.json');
  let comboChecked = 0;
  if (fs.existsSync(comboPath)) {
    const combos = JSON.parse(fs.readFileSync(comboPath, 'utf8'));
    for (const item of combos.cases) {
      const chart = engine.compute(item.input, item.config, lunar);
      const ids = rules.match(state, { chart }).map((h) => h.ruleId);
      if (ids.indexOf(item.expectedComboRule) < 0) {
        problems.push(item.id + ' 未命中目标组合 ' + item.expectedComboRule + '（实际 ' + ids.filter((x) => x.indexOf('BZ-CB') === 0).join(',') + '）');
      }
      const others = ids.filter((x) => x.indexOf('BZ-CB') === 0 && x !== item.expectedComboRule);
      if (others.length) {
        problems.push(item.id + ' 额外命中其它组合 ' + others.join(','));
      }
      comboChecked += 1;
    }
  } else {
    problems.push('缺少组合 fixture ' + comboPath);
  }

  // 3) 真实排盘：JS 命中结果与 Dart 基线对拍
  if (!fs.existsSync(baselinePath)) {
    problems.push('缺少对拍基线 ' + baselinePath + '（先运行 dart 侧导出）');
  } else {
    const fixtures = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
    for (const item of fixtures.cases) {
      const chart = engine.compute(item.input, item.config, lunar);
      const hits = rules.evaluate(state, { chart });
      const actualIds = hits.freeHits.map((h) => h.ruleId);
      const expectedIds = item.expectedFreeHits;
      // 方案 C：年支 12 + 时支 12 也降为 FREE 后，每组排盘的免费命中应达到 6 条
      // （日主五行 + 日主阴阳 + 月支 + 月干 + 年支 + 时支）；
      // 未填时辰的用例缺少时支，为 5 条，因此下限取 5。
      if (hits.freeHits.length < 5) {
        problems.push(item.id + ' 免费命中仅 ' + hits.freeHits.length + ' 条，低于方案 C 下限 5 条');
      }
      if (actualIds.join(',') !== expectedIds.join(',')) {
        problems.push(
          item.id + ' 免费命中不一致（JS ' + actualIds.join(',') + ' / Dart ' + expectedIds.join(',') + '）'
        );
      }
      const actualTotal = hits.hits.length;
      if (actualTotal !== item.expectedHitCount) {
        problems.push(item.id + ' 命中总数不一致（JS ' + actualTotal + ' / Dart ' + item.expectedHitCount + '）');
      }
    }
  }

  console.log('规则库 ' + JSON.stringify(state.counts));
  console.log('组合 fixture 校验 ' + comboChecked + ' 组');
  for (const row of palmRows) console.log('掌型 ' + JSON.stringify(row));
  if (problems.length) {
    console.log('\n发现 ' + problems.length + ' 个问题：');
    for (const p of problems) console.log(' - ' + p);
    process.exitCode = 1;
    return;
  }
  console.log('\n结果：PASSED（手相六型覆盖 + 免费额度 + 与 Dart 命中对拍全部一致）');
}

main();
