// assets/js/auspicious-date-rules.js
// 择日助手 · 规则层（rules）
// 职责：加载并校验规则/事项/权重配置，按事项筛出适用规则，逐条评估条件并给出命中/未命中/未知。
// 本层不做评分与排序（在 engine 层），也不做任何历法计算（在 calendar 层）。
//
// 设计红线：
//  - 规则条件全部来自配置文件，JS 里不硬编码任何「吉/凶」判断；
//  - 只允许可验证历法维度；宜忌表、吉神凶煞等不可追溯维度在 forbiddenConditionTypes 中显式禁止；
//  - 非法配置必须明确报错（重复 ID、未知条件类型、无效事项、缺权重、冒充 traceable），不得静默放过。
(function (root, factory) {
  const api = factory(root);
  if (root) {
    root.XuanxueAuspiciousRules = api;
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = '0.1.0';
  const RULES_SCHEMA_VERSION = 1;

  const SEVERITY_ENUM = ['info', 'low', 'medium', 'high', 'critical'];
  const SOURCE_STATUS_ENUM = ['traceable', 'pending', 'non_traceable'];
  // advisory：仅提示（advisory / informational 语义），不参与评分、不排除日期
  const EFFECT_TYPE_ENUM = ['score', 'hardReject', 'info', 'advisory'];
  const ADVISORY_LEVEL_ENUM = ['info', 'caution', 'warning'];
  // hardReject 来源状态约束的错误码（校验阶段明确报错，不静默降级）
  const HARD_REJECT_ERROR = {
    SOURCE_STATUS: 'E_HARDREJECT_SOURCE_STATUS',
    AUTHORIZATION: 'E_HARDREJECT_AUTHORIZATION'
  };
  const PROVENANCE_KIND_ENUM = ['calendar_derived', 'modern_product'];
  const COVERAGE_ENUM = ['full', 'partial', 'none'];
  const REQUIRED_RULE_FIELDS = [
    'id', 'name', 'description', 'category', 'applicableEvents', 'conditions',
    'effect', 'severity', 'provenance', 'sourceStatus', 'version', 'enabled',
    'limitations', 'citation'
  ];
  const REQUIRED_CITATION_FIELDS = [
    'title', 'author', 'edition', 'chapter', 'page', 'quoteOrSummary', 'verificationStatus'
  ];
  const FORBIDDEN_CONDITION_TYPES = [
    'almanacYi', 'almanacJi', 'dayYi', 'dayJi', 'jiShen', 'xiongSha',
    'tianShen', 'xiu', 'pengZu', 'jiuXing'
  ];

  function normDirection(text) {
    const t = String(text || '').trim();
    if (!t) {
      return null;
    }
    const map = {
      '北': '北', '北方': '北', '正北': '北',
      '南': '南', '南方': '南', '正南': '南',
      '东': '东', '东方': '东', '正东': '东',
      '西': '西', '西方': '西', '正西': '西',
      '东北': '东北', '东南': '东南', '西北': '西北', '西南': '西南'
    };
    return map[t] || null;
  }

  function weekdayOf(ymd) {
    const y = Number(ymd.slice(0, 4));
    const m = Number(ymd.slice(5, 7));
    const d = Number(ymd.slice(8, 10));
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = 周日
  }

  // ---- 条件求值器：每个求值器返回 {status, actual, expected, note} ----
  const CONDITION_EVALUATORS = {
    jianChuInList: {
      requires: ['jianChu'],
      evaluate: function (cond, day) {
        const hit = (cond.values || []).indexOf(day.jianChu) >= 0;
        return { status: hit ? 'matched' : 'not_matched', actual: day.jianChu, expected: cond.values };
      }
    },
    lunarMonthInList: {
      requires: ['lunarMonth', 'isLeapMonth'],
      evaluate: function (cond, day) {
        const target = cond.values || [];
        const hitMonth = target.indexOf(day.lunarMonth) >= 0;
        const leapOk = cond.excludeLeapMonth ? !day.isLeapMonth : true;
        const hit = hitMonth && leapOk;
        return {
          status: hit ? 'matched' : 'not_matched',
          actual: day.lunarMonthName + (day.isLeapMonth ? '（闰）' : ''),
          expected: target.map(function (m) { return m + '月'; })
        };
      }
    },
    isLeapMonth: {
      requires: ['isLeapMonth'],
      evaluate: function (cond, day) {
        const want = cond.value !== false;
        const hit = day.isLeapMonth === want;
        return { status: hit ? 'matched' : 'not_matched', actual: day.isLeapMonth, expected: want };
      }
    },
    jieQiOnDay: {
      requires: ['jieQi'],
      evaluate: function (cond, day) {
        const want = cond.value !== false;
        const hit = !!day.jieQi.onThisDay === want;
        return {
          status: hit ? 'matched' : 'not_matched',
          actual: day.jieQi.onThisDay ? (day.jieQi.name + ' ' + day.jieQi.at.slice(11)) : '非交节日',
          expected: want ? '交节日' : '非交节日'
        };
      }
    },
    jieQiInList: {
      requires: ['jieQi'],
      evaluate: function (cond, day) {
        const names = cond.values || [];
        const hit = day.jieQi.onThisDay && names.indexOf(day.jieQi.name) >= 0;
        return { status: hit ? 'matched' : 'not_matched', actual: day.jieQi.name, expected: names };
      }
    },
    ganzhiDayInList: {
      requires: ['ganzhiDay'],
      evaluate: function (cond, day) {
        const hit = (cond.values || []).indexOf(day.ganzhiDay) >= 0;
        return { status: hit ? 'matched' : 'not_matched', actual: day.ganzhiDay, expected: cond.values };
      }
    },
    ganzhiDayZhiInList: {
      requires: ['ganzhiDay'],
      evaluate: function (cond, day) {
        const zhi = day.ganzhiDay.slice(1);
        const hit = (cond.values || []).indexOf(zhi) >= 0;
        return { status: hit ? 'matched' : 'not_matched', actual: zhi, expected: cond.values };
      }
    },
    ganzhiMonthInList: {
      requires: ['ganzhiMonth'],
      evaluate: function (cond, day) {
        const hit = (cond.values || []).indexOf(day.ganzhiMonth) >= 0;
        return { status: hit ? 'matched' : 'not_matched', actual: day.ganzhiMonth, expected: cond.values };
      }
    },
    ganzhiMonthZhiInList: {
      requires: ['ganzhiMonthZhi'],
      evaluate: function (cond, day) {
        const hit = (cond.values || []).indexOf(day.ganzhiMonthZhi) >= 0;
        return { status: hit ? 'matched' : 'not_matched', actual: day.ganzhiMonthZhi, expected: cond.values };
      }
    },
    ganzhiYearInList: {
      requires: ['ganzhiYear'],
      evaluate: function (cond, day) {
        const caliber = cond.caliber === 'lunarNewYear' ? 'lunarNewYear' : 'liChun';
        const value = day.ganzhiYearCalibers[caliber];
        const hit = (cond.values || []).indexOf(value) >= 0;
        return { status: hit ? 'matched' : 'not_matched', actual: value + '（' + caliber + ' 口径）', expected: cond.values };
      }
    },
    ganzhiYearZhiInList: {
      requires: ['ganzhiYear'],
      evaluate: function (cond, day) {
        const zhi = day.ganzhiYear.slice(1);
        const hit = (cond.values || []).indexOf(zhi) >= 0;
        return { status: hit ? 'matched' : 'not_matched', actual: zhi, expected: cond.values };
      }
    },
    zodiacInList: {
      requires: ['zodiac'],
      evaluate: function (cond, day) {
        const hit = (cond.values || []).indexOf(day.zodiac.byLiChun) >= 0;
        return { status: hit ? 'matched' : 'not_matched', actual: day.zodiac.byLiChun, expected: cond.values };
      }
    },
    weekdayInList: {
      requires: ['solarDate'],
      evaluate: function (cond, day) {
        const w = weekdayOf(day.solarDate);
        const hit = (cond.values || []).indexOf(w) >= 0;
        const names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
        return { status: hit ? 'matched' : 'not_matched', actual: names[w], expected: (cond.values || []).map(function (d) { return names[d]; }) };
      }
    },
    clashZhiInList: {
      requires: ['clash'],
      evaluate: function (cond, day) {
        const hit = (cond.values || []).indexOf(day.clash.zhi) >= 0;
        return { status: hit ? 'matched' : 'not_matched', actual: day.clash.zhi, expected: cond.values };
      }
    },
    shaDirectionInList: {
      requires: ['shaDirection'],
      evaluate: function (cond, day) {
        const hit = (cond.values || []).indexOf(day.shaDirection) >= 0;
        return { status: hit ? 'matched' : 'not_matched', actual: day.shaDirection, expected: cond.values };
      }
    },
    shaDirectionNotInList: {
      requires: ['shaDirection'],
      evaluate: function (cond, day) {
        const hit = (cond.values || []).indexOf(day.shaDirection) < 0;
        return { status: hit ? 'matched' : 'not_matched', actual: day.shaDirection, expected: '不等于 ' + (cond.values || []).join('/') };
      }
    },
    // 需要当事人信息（本地计算，不上传）
    dayClashesUserZodiac: {
      requires: ['clash', 'userZodiacBranch'],
      evaluate: function (cond, day, ctx) {
        const branch = ctx && ctx.userZodiacBranch;
        if (!branch) {
          return {
            status: 'unknown',
            actual: '未提供当事人出生信息',
            expected: '当事人年支',
            note: '缺少出生信息，规则不参与评分（不计入分母）'
          };
        }
        const hit = day.clash.zhi === branch;
        return {
          status: hit ? 'matched' : 'not_matched',
          actual: '当日冲' + day.clash.zhi + '，当事人年支 ' + branch,
          expected: '不相同'
        };
      }
    },
    shaConflictsTravelDirection: {
      requires: ['shaDirection', 'travelDirection'],
      evaluate: function (cond, day, ctx) {
        const dir = normDirection(ctx && ctx.travelDirection);
        if (!dir) {
          return {
            status: 'unknown',
            actual: '未提供出行方位',
            expected: '出行方位',
            note: '缺少出行方位，规则不参与评分（不计入分母）'
          };
        }
        const hit = normDirection(day.shaDirection) === dir;
        return {
          status: hit ? 'matched' : 'not_matched',
          actual: '当日冲煞 ' + day.shaDirection + '，出行方位 ' + dir,
          expected: '不相同'
        };
      }
    }
  };

  // 仅用于「条件取值是否可为空」的浅层校验
  function validateCondition(cond, path, errors) {
    if (!cond || typeof cond !== 'object') {
      errors.push(path + '：条件必须是对象');
      return;
    }
    const type = cond.type;
    if (!type) {
      errors.push(path + '：缺少 type');
      return;
    }
    if (FORBIDDEN_CONDITION_TYPES.indexOf(type) >= 0) {
      errors.push(path + '：条件类型 ' + type + ' 属于禁止使用的不可追溯维度（宜忌/神煞），第一版不得参与评分');
      return;
    }
    if (!CONDITION_EVALUATORS[type]) {
      errors.push(path + '：未知条件类型 ' + type + '（支持：' + Object.keys(CONDITION_EVALUATORS).join(', ') + '）');
      return;
    }
    const ev = CONDITION_EVALUATORS[type];
    if (type.indexOf('InList') >= 0) {
      if (!Array.isArray(cond.values) || cond.values.length === 0) {
        errors.push(path + '：条件 ' + type + ' 需要非空 values 数组');
      }
    }
    if ((type === 'isLeapMonth' || type === 'jieQiOnDay') && typeof cond.value !== 'boolean') {
      errors.push(path + '：条件 ' + type + ' 需要布尔 value');
    }
    if (ev.requires && ev.requires.length === 0) {
      errors.push(path + '：条件 ' + type + ' 未声明依赖字段');
    }
  }

  function validateConditions(block, path, errors) {
    if (!block || typeof block !== 'object') {
      errors.push(path + '：conditions 必须是对象');
      return;
    }
    const keys = Object.keys(block);
    if (keys.length === 0) {
      errors.push(path + '：conditions 不能为空');
      return;
    }
    keys.forEach(function (key) {
      if (key !== 'all' && key !== 'any') {
        errors.push(path + '：conditions 仅支持 all / any，发现未知键 ' + key);
        return;
      }
      const arr = block[key];
      if (!Array.isArray(arr) || arr.length === 0) {
        errors.push(path + '.' + key + '：必须是非空数组');
        return;
      }
      arr.forEach(function (c, i) {
        validateCondition(c, path + '.' + key + '[' + i + ']', errors);
      });
    });
  }

  /**
   * hardReject 合规判定：只有「可追溯来源 + 明确授权」的规则才允许硬性排除日期。
   * 授权字段（最小设计）：
   *   effect.authorization = { granted: true, basis: '<授权依据，非空>' }
   * 返回 { allowed, code, field, message }；不允许时 code 为明确错误码，不静默降级。
   */
  function checkHardRejectEligibility(rule, path) {
    const p = path || 'rule';
    if (!rule || !rule.effect || rule.effect.type !== 'hardReject') {
      return { allowed: false, code: 'E_NOT_HARDREJECT', field: p + '.effect.type', message: '该规则不是 hardReject 型规则' };
    }
    if (rule.sourceStatus !== 'traceable') {
      return {
        allowed: false,
        code: HARD_REJECT_ERROR.SOURCE_STATUS,
        field: p + '.effect.type',
        message: 'hardReject 仅允许 sourceStatus=traceable 的规则使用，当前为 ' + rule.sourceStatus
          + '；来源待核（pending）或不可追溯（non_traceable）的规则不得硬性排除日期，请改用 advisory'
      };
    }
    const auth = rule.effect.authorization;
    const okAuth = !!auth && auth.granted === true
      && typeof auth.basis === 'string' && auth.basis.trim() !== '';
    if (!okAuth) {
      return {
        allowed: false,
        code: HARD_REJECT_ERROR.AUTHORIZATION,
        field: p + '.effect.authorization',
        message: 'hardReject 必须携带明确授权：effect.authorization = {granted: true, basis: "<授权依据>"}，当前缺失或 basis 为空'
      };
    }
    return { allowed: true, code: null, field: p + '.effect.type', message: 'ok' };
  }

  /**
   * 校验整套配置。返回 {ok, errors, warnings}。
   * 任一 error 存在时，引擎必须拒绝计算（不得带病运行）。
   */
  function validateConfig(config) {
    const cfg = config || {};
    const errors = [];
    const warnings = [];

    const events = cfg.events && cfg.events.events;
    const ruleset = cfg.rules;
    const weights = cfg.weights;

    if (!Array.isArray(events) || events.length === 0) {
      errors.push('events：缺少 events 数组或为空');
    }
    if (!ruleset || !Array.isArray(ruleset.rules)) {
      errors.push('rules：缺少 rules 数组');
    }
    if (!weights || !Array.isArray(weights.profiles)) {
      errors.push('weights：缺少 profiles 数组');
    }
    if (errors.length > 0) {
      return { ok: false, errors: errors, warnings: warnings };
    }

    if (ruleset.schemaVersion !== RULES_SCHEMA_VERSION) {
      warnings.push('rules.schemaVersion 为 ' + ruleset.schemaVersion + '，当前实现按 ' + RULES_SCHEMA_VERSION + ' 解析');
    }

    // 事项
    const eventIds = {};
    events.forEach(function (ev, i) {
      const p = 'events[' + i + ']';
      if (!ev || !ev.id) {
        errors.push(p + '：缺少 id');
        return;
      }
      if (eventIds[ev.id]) {
        errors.push(p + '：事项 id 重复 ' + ev.id);
      }
      eventIds[ev.id] = ev;
      if (!ev.name) {
        errors.push(p + '：缺少 name');
      }
      if (COVERAGE_ENUM.indexOf(ev.ruleCoverage) < 0) {
        errors.push(p + '：ruleCoverage 必须是 ' + COVERAGE_ENUM.join('/') + '，实际 ' + ev.ruleCoverage);
      }
    });

    // 权重
    const profileIds = {};
    const weightMapByProfile = {};
    weights.profiles.forEach(function (p, i) {
      const path = 'weights.profiles[' + i + ']';
      if (!p || !p.id) {
        errors.push(path + '：缺少 id');
        return;
      }
      if (profileIds[p.id]) {
        errors.push(path + '：权重档位 id 重复 ' + p.id);
      }
      profileIds[p.id] = true;
      if (!p.weights || typeof p.weights !== 'object') {
        errors.push(path + '：缺少 weights 对象');
        return;
      }
      Object.keys(p.weights).forEach(function (k) {
        if (typeof p.weights[k] !== 'number' || !isFinite(p.weights[k])) {
          errors.push(path + '.weights.' + k + '：必须是有限数字');
        }
      });
      weightMapByProfile[p.id] = p.weights;
    });
    if (weights.defaultProfile && !profileIds[weights.defaultProfile]) {
      errors.push('weights.defaultProfile 指向不存在的档位 ' + weights.defaultProfile);
    }

    const defaultWeights = weightMapByProfile[weights.defaultProfile || 'default'] || {};

    // 规则
    const ruleIds = {};
    ruleset.rules.forEach(function (rule, i) {
      const p = 'rules[' + i + ']';
      if (!rule || typeof rule !== 'object') {
        errors.push(p + '：规则必须是对象');
        return;
      }
      REQUIRED_RULE_FIELDS.forEach(function (f) {
        if (!(f in rule)) {
          errors.push(p + '：缺少必需字段 ' + f);
        }
      });
      if (!rule.id) {
        return;
      }
      if (!/^[a-z0-9][a-z0-9-]*$/.test(rule.id)) {
        errors.push(p + '：id 必须是小写字母/数字/连字符：' + rule.id);
      }
      if (ruleIds[rule.id]) {
        errors.push(p + '：规则 id 重复 ' + rule.id);
      }
      ruleIds[rule.id] = rule;

      if (!Array.isArray(rule.applicableEvents) || rule.applicableEvents.length === 0) {
        errors.push(p + '：applicableEvents 必须是非空数组');
      } else {
        rule.applicableEvents.forEach(function (eid) {
          if (!eventIds[eid]) {
            errors.push(p + '：applicableEvents 含无效率事项 ' + eid);
          }
        });
      }

      validateConditions(rule.conditions, p + '.conditions', errors);

      if (!rule.effect || EFFECT_TYPE_ENUM.indexOf(rule.effect.type) < 0) {
        errors.push(p + '：effect.type 必须是 ' + EFFECT_TYPE_ENUM.join('/'));
      } else if (rule.effect.type === 'score') {
        if (!rule.effect.weightKey) {
          errors.push(p + '：score 型规则必须有 weightKey');
        } else {
          if (!(rule.effect.weightKey in defaultWeights)) {
            errors.push(p + '：weightKey ' + rule.effect.weightKey + ' 在默认权重档位中不存在');
          }
          Object.keys(weightMapByProfile).forEach(function (pid) {
            if (!(rule.effect.weightKey in weightMapByProfile[pid])) {
              warnings.push(p + '：权重档位 ' + pid + ' 缺少 ' + rule.effect.weightKey + '，该档位下此规则按 0 处理');
            }
          });
        }
      } else if (rule.effect.type === 'hardReject' && !rule.effect.reasonKey) {
        errors.push(p + '：hardReject 型规则必须有 reasonKey');
      }

      // advisory 型：仅提示，不参与评分、不排除日期；级别字段可选
      if (rule.effect.type === 'advisory' && rule.effect.advisoryLevel !== undefined
        && ADVISORY_LEVEL_ENUM.indexOf(rule.effect.advisoryLevel) < 0) {
        errors.push(p + '：effect.advisoryLevel 必须是 ' + ADVISORY_LEVEL_ENUM.join('/'));
      }

      // 来源状态约束：pending / non_traceable 不得使用 hardReject（校验阶段明确报错，不静默降级）
      if (rule.effect.type === 'hardReject') {
        const hr = checkHardRejectEligibility(rule, p);
        if (!hr.allowed) {
          errors.push('[' + hr.code + '] ' + hr.field + '：' + hr.message);
        }
      }

      if (SEVERITY_ENUM.indexOf(rule.severity) < 0) {
        errors.push(p + '：severity 必须是 ' + SEVERITY_ENUM.join('/'));
      }
      if (SOURCE_STATUS_ENUM.indexOf(rule.sourceStatus) < 0) {
        errors.push(p + '：sourceStatus 必须是 ' + SOURCE_STATUS_ENUM.join('/'));
      }
      if (typeof rule.enabled !== 'boolean') {
        errors.push(p + '：enabled 必须是布尔值');
      }
      if (!Array.isArray(rule.limitations)) {
        errors.push(p + '：limitations 必须是数组');
      }
      if (!/^\d+\.\d+\.\d+$/.test(String(rule.version || ''))) {
        errors.push(p + '：version 必须是 x.y.z：' + rule.version);
      }
      if (!rule.provenance || PROVENANCE_KIND_ENUM.indexOf(rule.provenance.kind) < 0) {
        errors.push(p + '：provenance.kind 必须是 ' + PROVENANCE_KIND_ENUM.join('/'));
      }

      // citation 结构必须完整存在（可留空），否则视为未预留
      if (!rule.citation || typeof rule.citation !== 'object') {
        errors.push(p + '：缺少 citation 预留结构');
      } else {
        REQUIRED_CITATION_FIELDS.forEach(function (f) {
          if (!(f in rule.citation)) {
            errors.push(p + '：citation 缺少字段 ' + f);
          }
        });
        if (rule.sourceStatus === 'traceable') {
          const okCitation = rule.citation.title && rule.citation.verificationStatus === 'verified';
          if (!okCitation) {
            errors.push(p + '：sourceStatus=traceable 但没有可核验的 citation（title 为空或 verificationStatus 非 verified），禁止冒充可追溯');
          }
        }
      }
    });

    return { ok: errors.length === 0, errors: errors, warnings: warnings };
  }

  // 评估单条规则
  function evaluateRule(rule, day, ctx) {
    const block = rule.conditions;
    const mode = block.all ? 'all' : 'any';
    const list = block[mode] || [];
    const details = list.map(function (cond) {
      const ev = CONDITION_EVALUATORS[cond.type];
      const res = ev.evaluate(cond, day, ctx || {});
      return {
        type: cond.type,
        status: res.status,
        actual: res.actual,
        expected: res.expected,
        note: res.note || null
      };
    });

    let status;
    if (mode === 'all') {
      if (details.some(function (d) { return d.status === 'not_matched'; })) {
        status = 'not_matched';
      } else if (details.some(function (d) { return d.status === 'unknown'; })) {
        status = 'unknown';
      } else {
        status = 'matched';
      }
    } else {
      if (details.some(function (d) { return d.status === 'matched'; })) {
        status = 'matched';
      } else if (details.some(function (d) { return d.status === 'unknown'; })) {
        status = 'unknown';
      } else {
        status = 'not_matched';
      }
    }

    return { status: status, mode: mode, details: details };
  }

  /**
   * 针对某日 + 某事项，产出规则匹配结果与四口径统计。
   * stats 明确区分：
   *   total      规则库总条数
   *   enabled    启用条数（去掉 enabled=false）
   *   applicable 对本事项适用的启用规则条数
   *   matched    其中条件命中的条数
   *   effective  其中真正产生分值/排除效果的条数（命中且未被覆盖/权重缺失）
   */
  function matchRules(ruleset, eventId, day, ctx) {
    const all = (ruleset && ruleset.rules) || [];
    const stats = {
      total: all.length,
      enabled: 0,
      applicable: 0,
      matched: 0,
      effective: 0,
      unknown: 0,
      notMatched: 0
    };
    const applicable = [];
    all.forEach(function (rule) {
      if (!rule.enabled) {
        return;
      }
      stats.enabled += 1;
      if ((rule.applicableEvents || []).indexOf(eventId) < 0) {
        return;
      }
      stats.applicable += 1;
      const res = evaluateRule(rule, day, ctx);
      const item = {
        id: rule.id,
        name: rule.name,
        category: rule.category,
        severity: rule.severity,
        effect: rule.effect,
        sourceStatus: rule.sourceStatus,
        provenanceKind: rule.provenance && rule.provenance.kind,
        version: rule.version,
        limitations: rule.limitations,
        citation: rule.citation,
        status: res.status,
        mode: res.mode,
        details: res.details
      };
      applicable.push(item);
      if (res.status === 'matched') {
        stats.matched += 1;
        if (rule.effect.type === 'score' || rule.effect.type === 'hardReject') {
          stats.effective += 1;
        }
      } else if (res.status === 'unknown') {
        stats.unknown += 1;
      } else {
        stats.notMatched += 1;
      }
    });

    return {
      eventId: eventId,
      stats: stats,
      matched: applicable.filter(function (x) { return x.status === 'matched'; }),
      unknown: applicable.filter(function (x) { return x.status === 'unknown'; }),
      notMatched: applicable.filter(function (x) { return x.status === 'not_matched'; }),
      all: applicable
    };
  }

  function indexEvents(eventset) {
    const map = {};
    ((eventset && eventset.events) || []).forEach(function (ev) {
      map[ev.id] = ev;
    });
    return map;
  }

  function getProfile(weightset, profileId) {
    const list = (weightset && weightset.profiles) || [];
    const target = profileId || (weightset && weightset.defaultProfile) || 'default';
    const found = list.filter(function (p) { return p.id === target; })[0];
    if (!found) {
      throw new Error('[rules] 未找到权重档位 ' + target);
    }
    return found;
  }

  // Node 环境同步读取（测试用）；浏览器环境由调用方 fetch 后传入对象
  function loadFromDisk(baseDir) {
    if (typeof require !== 'function') {
      throw new Error('[rules] 浏览器环境请使用 fetch + loadFromObject');
    }
    const fs = require('fs');
    const path = require('path');
    const read = function (name) {
      return JSON.parse(fs.readFileSync(path.join(baseDir, name), 'utf8'));
    };
    return {
      rules: read('auspicious-rules.json'),
      events: read('auspicious-events.json'),
      weights: read('auspicious-weights.json')
    };
  }

  const API = {
    VERSION: VERSION,
    RULES_SCHEMA_VERSION: RULES_SCHEMA_VERSION,
    CONDITION_TYPES: Object.keys(CONDITION_EVALUATORS),
    FORBIDDEN_CONDITION_TYPES: FORBIDDEN_CONDITION_TYPES,
    SEVERITY_ENUM: SEVERITY_ENUM,
    SOURCE_STATUS_ENUM: SOURCE_STATUS_ENUM,
    EFFECT_TYPE_ENUM: EFFECT_TYPE_ENUM,
    ADVISORY_LEVEL_ENUM: ADVISORY_LEVEL_ENUM,
    HARD_REJECT_ERROR: HARD_REJECT_ERROR,
    checkHardRejectEligibility: checkHardRejectEligibility,
    validateConfig: validateConfig,
    validateCondition: validateCondition,
    evaluateRule: evaluateRule,
    matchRules: matchRules,
    indexEvents: indexEvents,
    getProfile: getProfile,
    loadFromDisk: loadFromDisk,
    normDirection: normDirection,
    weekdayOf: weekdayOf
  };

  return API;
});
