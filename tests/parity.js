#!/usr/bin/env node
// tests/parity.js
// JS 排盘引擎与 Dart core 对拍。
// 基线：tests/parity-expected.json（由 packages/core/tool/web_export.dart 调用真实 BaziEngine 导出）。
// 用法：node tests/parity.js
'use strict';

const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');

require(path.join(ROOT, 'assets/js/wall.js'));
require(path.join(ROOT, 'assets/js/dst.js'));
require(path.join(ROOT, 'assets/js/solar-time.js'));
require(path.join(ROOT, 'assets/js/cities.js'));
const lunar = require(path.join(ROOT, 'assets/vendor/lunar-1.7.8.js'));
const engine = require(path.join(ROOT, 'assets/js/bazi-engine.js'));

const fixtures = JSON.parse(fs.readFileSync(path.join(__dirname, 'parity-expected.json'), 'utf8'));

const PILLAR_FIELDS = [
  'gan',
  'zhi',
  'ganZhi',
  'ganWuXing',
  'zhiWuXing',
  'shiShen',
  'hideGan',
  'hideShiShen',
  'naYin',
];

const SOLAR_TIME_FIELDS = [
  'inputLocal',
  'effectiveMode',
  'dstApplied',
  'dstOffsetMinutes',
  'longitudeCorrectionMinutes',
  'equationOfTimeMinutes',
  'totalCorrectionMinutes',
  'finalLocal',
  'crossedDay',
  'applyToHourOnly',
  'uncertain',
  'note',
];

function eq(a, b) {
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) < 1e-9;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => eq(v, b[i]));
  }
  return a === b;
}

function diff(label, actual, expected, bucket) {
  if (typeof expected === 'object' && expected !== null && !Array.isArray(expected)) {
    for (const key of Object.keys(expected)) {
      const av = actual === null || actual === undefined ? undefined : actual[key];
      diff(label ? label + '.' + key : key, av, expected[key], bucket);
    }
    return;
  }
  if (!eq(actual, expected)) {
    bucket.push({ field: label, actual, expected });
  }
}

function main() {
  const problems = [];
  const rows = [];

  if (fixtures.engineVersion !== engine.ENGINE_VERSION) {
    problems.push({
      case: '(global)',
      field: 'engineVersion',
      actual: engine.ENGINE_VERSION,
      expected: fixtures.engineVersion,
    });
  }

  for (const item of fixtures.cases) {
    const starts = Date.now();
    let chart;
    let error = null;
    try {
      chart = engine.compute(item.input, item.config, lunar);
    } catch (e) {
      error = e;
    }
    const ms = Date.now() - starts;
    if (error) {
      problems.push({ case: item.id, field: '(throw)', actual: String(error.message || error), expected: 'ok' });
      rows.push({ id: item.id, label: item.label, ok: false, ms });
      continue;
    }

    const localProblems = [];
    const expected = item.expected;

    // 四柱逐字段
    for (const key of ['year', 'month', 'day', 'hour']) {
      const exp = expected.pillars[key];
      const act = chart.pillars[key];
      if (exp === null || exp === undefined) {
        if (act !== null && act !== undefined) {
          localProblems.push({ field: 'pillars.' + key, actual: JSON.stringify(act), expected: 'null' });
        }
        continue;
      }
      if (!act) {
        localProblems.push({ field: 'pillars.' + key, actual: 'null', expected: JSON.stringify(exp) });
        continue;
      }
      for (const f of PILLAR_FIELDS) {
        diff('pillars.' + key + '.' + f, act[f], exp[f], localProblems);
      }
    }

    diff('dayMaster', chart.dayMaster, expected.dayMaster, localProblems);
    diff('wuXingCount', chart.wuXingCount, expected.wuXingCount, localProblems);

    for (const f of SOLAR_TIME_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(expected.solarTime, f)) {
        diff('solarTime.' + f, chart.solarTime[f], expected.solarTime[f], localProblems);
      }
    }

    for (const f of Object.keys(expected.certainty || {})) {
      diff('certainty.' + f, chart.certainty[f], expected.certainty[f], localProblems);
    }

    // 任务锚点断言（日/时）
    const dayHour = chart.pillars.day.ganZhi + '/' + (chart.pillars.hour ? chart.pillars.hour.ganZhi : 'null');
    if (item.expectPillars && item.expectPillars !== dayHour) {
      localProblems.push({ field: 'expectPillars', actual: dayHour, expected: item.expectPillars });
    }

    const ok = localProblems.length === 0;
    rows.push({ id: item.id, label: item.label, ok, ms, dayHour });
    for (const p of localProblems) {
      problems.push(Object.assign({ case: item.id }, p));
    }
  }

  console.log('=== JS 排盘引擎 × Dart core 对拍（基线 ' + fixtures.cases.length + ' 例，engine ' + engine.ENGINE_VERSION + '）===');
  for (const r of rows) {
    console.log(
      (r.ok ? 'PASS ' : 'FAIL ') + r.id.padEnd(14) + ' ' + String(r.ms).padStart(3) + 'ms  ' + (r.dayHour || '') + '  ' + r.label
    );
  }
  console.log('');
  if (problems.length === 0) {
    console.log('结果：' + rows.length + '/' + rows.length + ' 全部一致（0 处差异）');
    process.exit(0);
  }
  console.log('结果：' + problems.length + ' 处差异');
  for (const p of problems) {
    console.log(
      '  [' + p.case + '] ' + p.field + ' -> 实际 ' + JSON.stringify(p.actual) + ' / 期望 ' + JSON.stringify(p.expected)
    );
  }
  process.exit(1);
}

main();
