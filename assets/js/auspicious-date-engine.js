// assets/js/auspicious-date-engine.js
// 择日助手 · 计算引擎（engine）
// 职责：多日筛选 → 硬性过滤 → 软性评分与归一化 → 排序 → 冲突说明 → 结果汇总。
// 依赖：auspicious-date-calendar.js（历法）、auspicious-date-rules.js（规则）。
//
// 红线：
//  - 权重一律来自配置文件，本文件不出现任何具体分值；
//  - 硬性过滤与软性评分严格分离：被硬性排除的日期不给分数；
//  - unknown / N-A 的规则不计入分子也不计入分母，禁止当 0 或满分；
//  - 无适用规则的事项返回「暂无足够规则数据」，禁止编造评分；
//  - 分值只用于同一批日期内部排序，文案不得出现概率、准确率、客观吉凶表述。
(function (root, factory) {
  const api = factory(root);
  if (root) {
    root.XuanxueAuspiciousEngine = api;
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const VERSION = '0.1.0';
  const ENGINE_VERSION = 'auspicious-engine/0.1.0';

  const DISCLAIMER = '分值与排序仅为同批日期内部的产品级筛选指标，不构成吉凶概率、准确率或客观吉凶结论，也不替代任何现实决策依据。';

  function getCalendar() {
    const cal = root && root.XuanxueAuspiciousCalendar;
    if (!cal) {
      throw new Error('[engine] 缺少 auspicious-date-calendar.js');
    }
    return cal;
  }

  function getRules() {
    const rules = root && root.XuanxueAuspiciousRules;
    if (!rules) {
      throw new Error('[engine] 缺少 auspicious-date-rules.js');
    }
    return rules;
  }

  function round1(n) {
    return Math.round(n * 10) / 10;
  }

  function uniq(arr) {
    const out = [];
    arr.forEach(function (x) {
      if (out.indexOf(x) < 0) {
        out.push(x);
      }
    });
    return out;
  }

  /**
   * 本地由出生公历日期推当事人年支（仅年支，用于日冲规则）。
   * 明确声明：这不是完整八字排盘，不做四柱、不做大运流年；结果只留在内存。
   */
  function inferUserZodiacBranch(birthDate) {
    if (!birthDate) {
      return { branch: null, note: '未提供出生信息' };
    }
    const cal = getCalendar();
    const info = cal.dayInfo({ date: birthDate, time: '12:00', tzOffset: '+08:00' });
    const branch = info.ganzhiYearCalibers.liChun.slice(1);
    return {
      branch: branch,
      zodiac: info.zodiac.byLiChun,
      caliber: 'liChun',
      note: '仅取立春口径年支，用于日冲判断；不做完整八字匹配'
    };
  }

  /**
   * 计算单日结果（统一结果对象）。
   */
  function evaluateDay(opts) {
    const cal = getCalendar();
    const rules = getRules();
    const input = opts || {};
    const day = input.dayInfo || cal.dayInfo({ date: input.date, time: input.time || '00:00', tzOffset: input.tzOffset });
    const match = rules.matchRules(input.ruleset, input.eventId, day, input.ctx || {});

    const weightMap = input.weights || {};
    const hardRejects = match.matched.filter(function (r) { return r.effect.type === 'hardReject'; });
    // advisory / info：仅提示，不参与评分、不进入排除清单（来源待核规则只能走这条通道）
    const advisories = match.matched.filter(function (r) {
      return r.effect.type === 'advisory' || r.effect.type === 'info';
    });

    // 软性评分：只统计可评估（非 unknown）且 effect=score 的适用规则
    let numerator = 0;
    let denominator = 0;
    const breakdown = [];
    match.all.forEach(function (r) {
      if (r.effect.type !== 'score') {
        return;
      }
      const w = typeof weightMap[r.effect.weightKey] === 'number' ? weightMap[r.effect.weightKey] : null;
      const entry = {
        ruleId: r.id,
        name: r.name,
        category: r.category,
        weightKey: r.effect.weightKey,
        weight: w,
        status: r.status,
        contribution: 0,
        countedInDenominator: false,
        sourceStatus: r.sourceStatus,
        reason: null
      };
      if (r.status === 'unknown') {
        entry.reason = '维度未知（缺少必要输入），不计入分子与分母';
        breakdown.push(entry);
        return;
      }
      if (w == null) {
        entry.reason = '当前权重档位未提供该权重键，按 0 处理且不计入分母';
        breakdown.push(entry);
        return;
      }
      if (w === 0) {
        // 权重被显式配置为 0：该规则不参与本次归一化，避免以 0 权重稀释分母
        entry.reason = '权重配置为 0，该规则不参与本次归一化（不计入分母）';
        breakdown.push(entry);
        return;
      }
      entry.countedInDenominator = true;
      denominator += Math.abs(w);
      if (r.status === 'matched') {
        entry.contribution = w;
        numerator += w;
      } else {
        entry.reason = '条件未命中，贡献 0（仍计入分母，避免未命中被当成未知）';
      }
      breakdown.push(entry);
    });

    let score = null;
    if (hardRejects.length === 0 && denominator > 0) {
      score = round1(50 + (50 * numerator) / denominator);
      if (score < 0) {
        score = 0;
      }
      if (score > 100) {
        score = 100;
      }
    }

    const warnings = day.warnings.slice();
    if (match.unknown.length > 0) {
      warnings.push('存在 ' + match.unknown.length + ' 条规则因缺少输入维度记为未知：'
        + match.unknown.map(function (r) { return r.name; }).join('、'));
    }
    const nonTraceable = match.matched.filter(function (r) { return r.sourceStatus === 'non_traceable'; });
    if (nonTraceable.length > 0) {
      warnings.push('本日命中的规则中 ' + nonTraceable.length + ' 条为现代产品口径（不可追溯到传统来源，sourceStatus=non_traceable），不应与传统口径混同展示');
    }

    // 解释文本（模板生成，不由模型编写）
    const explain = [];
    match.matched.forEach(function (r) {
      if (r.effect.type === 'hardReject') {
        explain.push('排除：' + r.name + '（' + r.details.map(function (d) { return d.actual; }).join('；') + '）');
      } else if (r.effect.type === 'advisory' || r.effect.type === 'info') {
        explain.push('提示（不参与评分、不排除日期）：' + r.name + '（来源状态 ' + r.sourceStatus + '）');
      } else {
        const w = weightMap[r.effect.weightKey];
        explain.push('加分依据：' + r.name + '（权重 ' + w + '，来源状态 ' + r.sourceStatus + '）');
      }
    });
    match.all.forEach(function (r) {
      if (r.status === 'matched' && r.effect.weightKey && weightMap[r.effect.weightKey] < 0) {
        // 负权重命中已在上面输出，这里仅补注降权语义
      }
    });
    match.all.forEach(function (r) {
      if (r.status === 'not_matched') {
        return;
      }
    });
    const negatives = match.matched.filter(function (r) {
      return r.effect.type === 'score' && weightMap[r.effect.weightKey] < 0;
    });
    if (negatives.length > 0) {
      explain.push('降权依据：' + negatives.map(function (r) { return r.name; }).join('、'));
    }
    if (match.unknown.length > 0) {
      explain.push('未能判断：' + match.unknown.map(function (r) { return r.name; }).join('、'));
    }

    const conflicts = [];
    if (hardRejects.length > 0 && match.matched.some(function (r) { return r.effect.type === 'score' && weightMap[r.effect.weightKey] > 0; })) {
      conflicts.push('该日同时命中加分规则与硬性排除规则；按「硬性过滤优先」原则不参与排序');
    }
    if (negatives.length > 0 && match.matched.some(function (r) { return r.effect.type === 'score' && weightMap[r.effect.weightKey] > 0; })) {
      conflicts.push('该日同时存在加分与降权规则，已在 scoreBreakdown 中逐条列出，供人工判断');
    }

    const rulesVersions = uniq(match.all.map(function (r) { return r.version; }));

    return {
      date: day.solarDate,
      timezone: day.timezone,
      tzOffsetMinutes: day.tzOffsetMinutes,
      solarDate: day.solarDate,
      solarTime: day.solarTime,
      lunarDate: day.lunarDate,
      lunarMonthName: day.lunarMonthName,
      isLeapMonth: day.isLeapMonth,
      ganzhiYear: day.ganzhiYear,
      ganzhiYearCalibers: day.ganzhiYearCalibers,
      ganzhiMonth: day.ganzhiMonth,
      ganzhiDay: day.ganzhiDay,
      ganzhiDayCalibers: day.ganzhiDayCalibers,
      jieQi: day.jieQi,
      zodiac: day.zodiac,
      clash: day.clash,
      shaDirection: day.shaDirection,
      jianChu: day.jianChu,
      eventId: input.eventId,
      profileId: input.profileId || null,
      matchedRules: match.matched.map(function (r) {
        return {
          id: r.id,
          name: r.name,
          category: r.category,
          effect: r.effect.type,
          severity: r.severity,
          sourceStatus: r.sourceStatus,
          provenanceKind: r.provenanceKind,
          version: r.version,
          weight: r.effect.weightKey ? weightMap[r.effect.weightKey] : null,
          reason: r.details.map(function (d) { return d.type + '：' + d.actual; }).join('；'),
          limitations: r.limitations
        };
      }),
      rejectedRules: hardRejects.map(function (r) {
        return {
          id: r.id,
          name: r.name,
          reasonKey: r.effect.reasonKey,
          severity: r.severity,
          sourceStatus: r.sourceStatus,
          reason: r.details.map(function (d) { return d.type + '：' + d.actual; }).join('；')
        };
      }),
      // 仅提示项：不参与评分、不影响排序、不进入排除清单
      advisories: advisories.map(function (r) {
        return {
          id: r.id,
          name: r.name,
          reasonKey: r.effect.reasonKey || null,
          advisoryLevel: r.effect.advisoryLevel || 'info',
          severity: r.severity,
          sourceStatus: r.sourceStatus,
          impact: 'informational_only',
          reason: r.details.map(function (d) { return d.type + '：' + d.actual; }).join('；')
        };
      }),
      unknownRules: match.unknown.map(function (r) {
        return {
          id: r.id,
          name: r.name,
          missing: r.details.filter(function (d) { return d.status === 'unknown'; }).map(function (d) { return d.note || d.expected; }),
          sourceStatus: r.sourceStatus
        };
      }),
      score: score,
      scoreBreakdown: {
        numerator: numerator,
        denominator: denominator,
        normalization: 'score = 50 + 50 * numerator / denominator（仅计可评估规则）',
        profileId: input.profileId || null,
        entries: breakdown
      },
      explanation: explain,
      conflicts: conflicts,
      warnings: warnings,
      ruleStats: match.stats,
      calculationVersion: cal.CALCULATION_VERSION,
      rulesVersion: rulesVersions.join(','),
      disclaimer: DISCLAIMER
    };
  }

  /**
   * 查询主入口：在区间内为某事项筛选日期。
   * @param {object} opts
   *   config     {rules, events, weights} 三份配置对象
   *   eventId    事项 id
   *   startDate  起始日 YYYY-MM-DD（含）
   *   endDate    结束日 YYYY-MM-DD（含）
   *   tzOffset   时区偏移，默认 '+08:00'
   *   profileId  权重档位
   *   birth      当事人出生公历日期 'YYYY-MM-DD'（可选，仅本地内存使用）
   *   travelDirection 出行方位（可选，仅出行类规则使用）
   */
  function query(opts) {
    const cal = getCalendar();
    const rules = getRules();
    const input = opts || {};
    const config = input.config || {};

    const validation = rules.validateConfig(config);
    if (!validation.ok) {
      return {
        ok: false,
        error: { code: 'INVALID_CONFIG', message: '择日配置校验失败，已拒绝计算', details: validation.errors },
        warnings: validation.warnings,
        engineVersion: ENGINE_VERSION
      };
    }

    const events = rules.indexEvents(config.events);
    const event = events[input.eventId];
    if (!event) {
      return {
        ok: false,
        error: { code: 'EVENT_NOT_FOUND', message: '未知或未配置的事项：' + input.eventId },
        engineVersion: ENGINE_VERSION
      };
    }

    const profile = rules.getProfile(config.weights, input.profileId);
    const weightMap = profile.weights;

    const applicableCount = ((config.rules && config.rules.rules) || []).filter(function (r) {
      return r.enabled && (r.applicableEvents || []).indexOf(input.eventId) >= 0;
    }).length;

    if (event.ruleCoverage === 'none' || applicableCount === 0) {
      return {
        ok: true,
        status: 'insufficient_rules',
        message: '暂无足够规则数据',
        detail: '「' + event.name + '」当前没有任何已启用且可适用、来源状态可说明的规则，因此不输出分数与排序，避免编造结论。',
        event: { id: event.id, name: event.name, ruleCoverage: event.ruleCoverage, coverageNote: event.coverageNote },
        ruleStats: { total: ((config.rules && config.rules.rules) || []).length, enabled: 0, applicable: 0, matched: 0, effective: 0 },
        results: [],
        warnings: ['该事项的规则覆盖为 ' + event.ruleCoverage + '，未生成任何评分'],
        engineVersion: ENGINE_VERSION,
        calculationVersion: cal.CALCULATION_VERSION,
        rulesVersion: (config.rules && config.rules.rulesVersion) || null,
        weightsVersion: config.weights && config.weights.weightsVersion,
        profileId: profile.id,
        disclaimer: DISCLAIMER
      };
    }

    const userInfo = inferUserZodiacBranch(input.birth);
    const ctx = {
      userZodiacBranch: userInfo.branch,
      travelDirection: input.travelDirection || null
    };

    const days = cal.rangeDays(input.startDate, input.endDate, {
      time: input.time || '00:00',
      tzOffset: input.tzOffset
    });

    const all = days.map(function (day) {
      return evaluateDay({
        dayInfo: day,
        ruleset: config.rules,
        eventId: input.eventId,
        weights: weightMap,
        profileId: profile.id,
        ctx: ctx
      });
    });

    const eligible = all.filter(function (r) { return r.rejectedRules.length === 0; });
    const rejected = all.filter(function (r) { return r.rejectedRules.length > 0; });

    // 稳定排序：分数降序（null 置底），同分按日期升序
    eligible.sort(function (a, b) {
      if (a.score == null && b.score == null) {
        return a.solarDate.localeCompare(b.solarDate);
      }
      if (a.score == null) {
        return 1;
      }
      if (b.score == null) {
        return -1;
      }
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return a.solarDate.localeCompare(b.solarDate);
    });
    rejected.sort(function (a, b) { return a.solarDate.localeCompare(b.solarDate); });

    const withRank = eligible.map(function (r, i) {
      const copy = r;
      copy.rank = i + 1;
      return copy;
    });

    const explicitUnknown = all.filter(function (r) { return r.unknownRules.length > 0; }).length;

    return {
      ok: true,
      status: 'computed',
      query: {
        eventId: event.id,
        eventName: event.name,
        startDate: input.startDate,
        endDate: input.endDate,
        dayCount: all.length,
        tzOffset: all.length > 0 ? all[0].tzOffsetMinutes : cal.DEFAULT_TZ_OFFSET_MINUTES,
        timezone: all.length > 0 ? all[0].timezone : 'Asia/Shanghai +08:00',
        profileId: profile.id,
        profileLabel: profile.label,
        userZodiac: userInfo.branch ? { branch: userInfo.branch, zodiac: userInfo.zodiac, caliber: userInfo.caliber } : null,
        userZodiacNote: userInfo.note,
        travelDirection: ctx.travelDirection
      },
      ruleStats: {
        total: ((config.rules && config.rules.rules) || []).length,
        enabled: ((config.rules && config.rules.rules) || []).filter(function (r) { return r.enabled; }).length,
        applicable: applicableCount,
        matched: withRank.length > 0 ? withRank[0].ruleStats.matched : 0,
        effective: withRank.length > 0 ? withRank[0].ruleStats.effective : 0,
        note: 'matched/effective 为样本首日口径；逐日明细见 results[].ruleStats'
      },
      event: {
        id: event.id,
        name: event.name,
        ruleCoverage: event.ruleCoverage,
        coverageNote: event.coverageNote,
        sourceDisclosure: '本事项结论仅基于自建口径的可计算维度（建除/节气/冲煞等），非典籍原文；不可追溯来源的宜忌与神煞未参与评分。'
      },
      results: withRank,
      rejected: rejected,
      summary: {
        total: all.length,
        eligible: eligible.length,
        rejected: rejected.length,
        daysWithUnknownRules: explicitUnknown,
        top: withRank.slice(0, 3).map(function (r) {
          return { date: r.solarDate, score: r.score, jianChu: r.jianChu, lunarDate: r.lunarDate };
        })
      },
      warnings: validation.warnings.concat([
        '本结果不含 lunar 库内置宜忌表与吉神凶煞（来源不可追溯，第一版禁用）'
      ]),
      engineVersion: ENGINE_VERSION,
      calculationVersion: cal.CALCULATION_VERSION,
      rulesVersion: (config.rules && config.rules.rulesVersion) || null,
      weightsVersion: config.weights && config.weights.weightsVersion,
      eventsVersion: config.events && config.events.eventsVersion,
      disclaimer: DISCLAIMER
    };
  }

  const API = {
    VERSION: VERSION,
    ENGINE_VERSION: ENGINE_VERSION,
    DISCLAIMER: DISCLAIMER,
    inferUserZodiacBranch: inferUserZodiacBranch,
    evaluateDay: evaluateDay,
    query: query
  };

  return API;
});
