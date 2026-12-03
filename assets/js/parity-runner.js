// assets/js/parity-runner.js
// 浏览器侧对拍：把 JS 引擎输出与 Dart core 导出的基线（tests/parity-expected.json）逐字段比较。
// 该文件只做差异统计与呈现，不含任何命理计算逻辑；Node 侧 tests/parity.js 使用同一基线。
(function (root) {
  'use strict';

  const PILLAR_KEYS = ['year', 'month', 'day', 'hour'];
  const PILLAR_FIELDS = ['gan', 'zhi', 'ganZhi', 'ganWuXing', 'zhiWuXing', 'shiShen', 'hideGan', 'hideShiShen', 'naYin'];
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
    if (Array.isArray(a) && Array.isArray(b)) {
      return a.length === b.length && a.every((v, i) => eq(v, b[i]));
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      const ka = Object.keys(a);
      const kb = Object.keys(b);
      return ka.length === kb.length && ka.every((k) => eq(a[k], b[k]));
    }
    if (typeof a === 'number' && typeof b === 'number') {
      return Math.abs(a - b) < 1e-6;
    }
    return a === b;
  }

  function push(diff, label, actual, expected) {
    diff.push(label + '：实际 ' + JSON.stringify(actual) + ' ≠ 期望 ' + JSON.stringify(expected));
  }

  /** 返回 { diffs: string[], pillars: {year,month,day,hour} } */
  function compareOne(item, engine, lunar) {
    const chart = engine.compute(item.input, item.config, lunar);
    const diffs = [];
    for (const key of PILLAR_KEYS) {
      const actual = chart.pillars[key] || null;
      const expected = item.expected.pillars[key] || null;
      if (!actual || !expected) {
        if (actual !== expected) {
          push(diffs, key + ' 柱有无', actual, expected);
        }
        continue;
      }
      for (const field of PILLAR_FIELDS) {
        if (!eq(actual[field], expected[field])) {
          push(diffs, key + '.' + field, actual[field], expected[field]);
        }
      }
    }
    if (item.expected.dayMaster && !eq(chart.dayMaster && chart.dayMaster.gan, item.expected.dayMaster.gan)) {
      push(diffs, 'dayMaster', chart.dayMaster, item.expected.dayMaster);
    }
    if (item.expected.wuXingCount && !eq(chart.wuXingCount, item.expected.wuXingCount)) {
      push(diffs, 'wuXingCount', chart.wuXingCount, item.expected.wuXingCount);
    }
    for (const field of SOLAR_TIME_FIELDS) {
      if (!eq(chart.solarTime[field], item.expected.solarTime[field])) {
        push(diffs, 'solarTime.' + field, chart.solarTime[field], item.expected.solarTime[field]);
      }
    }
    if (item.expected.certainty) {
      for (const field of ['level', 'hourReliable']) {
        if (!eq(chart.certainty[field], item.expected.certainty[field])) {
          push(diffs, 'certainty.' + field, chart.certainty[field], item.expected.certainty[field]);
        }
      }
    }
    // 基线里的 expectPillars 是 "日柱/时柱" 文本（时柱不确定时为 null 表示为 "戊戌/null"）
    if (typeof item.expectPillars === 'string' && item.expectPillars.indexOf('/') > 0) {
      const parts = item.expectPillars.split('/');
      const day = chart.pillars.day ? chart.pillars.day.ganZhi : null;
      const hour = chart.pillars.hour ? chart.pillars.hour.ganZhi : null;
      if (!eq(day, parts[0])) {
        push(diffs, 'expectPillars 日柱', day, parts[0]);
      }
      if (!eq(hour, parts[1])) {
        push(diffs, 'expectPillars 时柱', hour, parts[1]);
      }
    }
    const pillars = {};
    for (const key of PILLAR_KEYS) {
      const p = chart.pillars[key];
      pillars[key] = p ? p.ganZhi : null;
    }
    return {
      id: item.id,
      label: item.label || '',
      anchor: String(item.id).indexOf('anchor-') === 0,
      diffs,
      pillars,
      engineVersion: chart.engineVersion,
    };
  }

  async function run(engine, lunar, fixtures) {
    const results = [];
    for (const item of fixtures.cases) {
      try {
        results.push(compareOne(item, engine, lunar));
      } catch (e) {
        results.push({ id: item.id, label: item.label || '', anchor: !!item.anchor, diffs: ['计算异常：' + (e && e.message ? e.message : String(e))], pillars: {} });
      }
    }
    return {
      engineVersion: engine.ENGINE_VERSION,
      baselineEngineVersion: fixtures.engineVersion,
      total: results.length,
      failed: results.filter((r) => r.diffs.length > 0).length,
      results,
    };
  }

  const api = { run, PILLAR_FIELDS, SOLAR_TIME_FIELDS };
  root.XuanxueParity = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
