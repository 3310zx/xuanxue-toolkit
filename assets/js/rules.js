// assets/js/rules.js
// 规则解读库加载器 + 匹配器。规则库单一来源为工程根 assets/rules.json（同一份 116 条），
// 严禁为 Web 另存裁剪版；此处只做「按 platforms 字段过滤」与「按 condition 匹配」，
// 不做任何内容改写。匹配语义与 packages/core 的 RuleEngine 严格对齐：
//   - 条件为「与」关系，任一字段不等即不命中；
//   - PALM 条目 condition 为空表表示「全型通用」（选中任意掌型即命中）；
//   - 命中排序固定 confidence 降序 + ruleId 升序；
//   - 免费额度兜底 12 条，按 confidence 降序切分；FREE tier 池已扩至 34 条，实际不触发。
(function (root) {
  'use strict';

  const conf = root.XuanxueRulesConfig || { enabled: false, paths: ['../assets/rules.json'], expectedTotal: 116 };
  /**
   * 规则库路径解析。
   * 规则库位于工程根（web-try 的上一级）的 assets/rules.json，只此一份。
   * 站内页面深度不一致（web-try/index.html 与 web-try/try/index.html），
   * 因此优先用本脚本自身 URL 反推站点根，再拼出唯一候选路径，
   * 避免先探测错误路径造成 404 噪音；脚本 URL 不可得时才退回文档相对路径。
   */
  function resolveCandidates() {
    const fallback = Array.isArray(conf.paths) ? conf.paths.slice() : ['../assets/rules.json'];
    if (!conf.siteRootAsset) {
      return fallback;
    }
    const doc = root.document;
    if (!doc) {
      return fallback;
    }
    let tag = doc.currentScript;
    if (!tag || !tag.src) {
      const all = doc.scripts || [];
      for (const s of all) {
        if (s.src && /\/assets\/js\/rules\.js(\?|$)/.test(s.src)) {
          tag = s;
          break;
        }
      }
    }
    if (!tag || !tag.src) {
      return fallback;
    }
    const marker = '/assets/js/rules.js';
    const at = tag.src.indexOf(marker);
    if (at < 0) {
      return fallback;
    }
    const siteRoot = tag.src.slice(0, at + 1);
    try {
      return [new URL(conf.siteRootAsset, siteRoot).href].concat(fallback);
    } catch (e) {
      return fallback;
    }
  }

  const CANDIDATES = resolveCandidates();
  const STATUS = { READY: 'ready', PENDING: 'pending', INVALID: 'invalid' };
  const FREE_QUOTA = typeof conf.freeQuota === 'number' ? conf.freeQuota : 12;
  const SUMMARY_MAX = 40;
  const SENTENCE_END = /[。！？；…!?;]/;

  const BAZI_KEYS = [
    'yearGan',
    'yearZhi',
    'monthGan',
    'monthZhi',
    'dayGan',
    'dayZhi',
    'hourGan',
    'hourZhi',
    'dayMasterWuXing',
    'dayMasterYinYang',
  ];
  const PALM_KEYS = ['palmType'];

  let cache = null;
  let loading = null;

  function pickRules(payload) {
    const list = Array.isArray(payload) ? payload : payload && Array.isArray(payload.rules) ? payload.rules : null;
    if (!list) {
      return null;
    }
    return list.filter((r) => {
      if (!r || typeof r.ruleId !== 'string') {
        return false;
      }
      const platforms = r.platforms;
      if (!Array.isArray(platforms) || platforms.length === 0) {
        return true;
      }
      return platforms.indexOf('web') >= 0 || platforms.indexOf('all') >= 0;
    });
  }

  async function tryFetch(url) {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) {
      return null;
    }
    const text = await res.text();
    if (text.trimStart().startsWith('<')) {
      // 静态服务对缺失文件常回落到 index.html，视为未提供
      return null;
    }
    try {
      return JSON.parse(text);
    } catch (e) {
      return { __invalid: true };
    }
  }

  function counts(rules) {
    const out = { total: rules.length, bazi: 0, palm: 0, free: 0 };
    for (const r of rules) {
      if (r.scope === 'BAZI') {
        out.bazi += 1;
      } else if (r.scope === 'PALM') {
        out.palm += 1;
      }
      if (r.tier === 'FREE') {
        out.free += 1;
      }
    }
    return out;
  }

  async function load() {
    if (cache) {
      return cache;
    }
    if (loading) {
      return loading;
    }
    loading = (async () => {
      if (!conf.enabled) {
        // 开关关闭时不再探测文件（规则库已生产，正常路径应保持 enabled=true）
        cache = { status: STATUS.PENDING, source: null, rules: [], reason: conf.note || '' };
        return cache;
      }
      for (const url of CANDIDATES) {
        let payload = null;
        try {
          payload = await tryFetch(url);
        } catch (e) {
          payload = null;
        }
        if (!payload) {
          continue;
        }
        if (payload.__invalid) {
          cache = { status: STATUS.INVALID, source: url, rules: [] };
          return cache;
        }
        const rules = pickRules(payload);
        if (rules === null) {
          cache = { status: STATUS.INVALID, source: url, rules: [] };
          return cache;
        }
        cache = { status: STATUS.READY, source: url, rules, meta: payload, counts: counts(rules) };
        return cache;
      }
      cache = { status: STATUS.PENDING, source: null, rules: [] };
      return cache;
    })();
    return loading;
  }

  /** 按 scope 取规则；规则库未就绪时恒返回空数组。 */
  function byScope(state, scope) {
    if (!state || state.status !== STATUS.READY) {
      return [];
    }
    return state.rules.filter((r) => r.scope === scope);
  }

  /** 由排盘结果生成匹配事实，键名与 core 的 _baziFacts 一致。 */
  function baziFacts(chart) {
    const facts = {};
    if (!chart || !chart.pillars) {
      return facts;
    }
    const p = chart.pillars;
    const took = (pillar, prefix) => {
      if (!pillar) {
        return;
      }
      if (typeof pillar.gan === 'string') {
        facts[prefix + 'Gan'] = pillar.gan;
      }
      if (typeof pillar.zhi === 'string') {
        facts[prefix + 'Zhi'] = pillar.zhi;
      }
    };
    took(p.year, 'year');
    took(p.month, 'month');
    took(p.day, 'day');
    took(p.hour, 'hour');
    const dm = chart.dayMaster;
    if (dm) {
      if (typeof dm.wuXing === 'string') {
        facts.dayMasterWuXing = dm.wuXing;
      }
      if (typeof dm.yinYang === 'string') {
        facts.dayMasterYinYang = dm.yinYang;
      }
    }
    return facts;
  }

  function matchOne(rule, facts, palmType) {
    const cond = rule && rule.condition;
    if (!cond || typeof cond !== 'object') {
      return null;
    }
    const keys = Object.keys(cond);
    if (rule.scope === 'BAZI') {
      if (!keys.length) {
        return null;
      }
      const matchedBy = [];
      for (const k of keys) {
        if (BAZI_KEYS.indexOf(k) < 0) {
          return null;
        }
        const expected = String(cond[k]);
        if (facts[k] !== expected) {
          return null;
        }
        matchedBy.push(k + '=' + expected);
      }
      return matchedBy;
    }
    if (rule.scope === 'PALM') {
      if (!palmType) {
        return null;
      }
      if (!keys.length) {
        // 通用条目：不绑定掌型，选中任意型即生效（与 core 一致）
        return ['palmType=ANY(' + palmType + ')'];
      }
      const matchedBy = [];
      for (const k of keys) {
        if (PALM_KEYS.indexOf(k) < 0) {
          return null;
        }
        const expected = String(cond[k]);
        if (palmType !== expected) {
          return null;
        }
        matchedBy.push('palmType=' + expected);
      }
      return matchedBy;
    }
    return null;
  }

  function toHit(rule, matchedBy) {
    return {
      ruleId: rule.ruleId,
      scope: rule.scope,
      title: rule.title || '',
      text: rule.text || '',
      evidence: rule.evidence || '',
      confidence: typeof rule.confidence === 'number' ? rule.confidence : 0,
      matchedBy,
      severity: rule.severity || 'NEUTRAL',
      tier: rule.tier || 'PAID',
      tags: Array.isArray(rule.tags) ? rule.tags : [],
      // C 方案：citation 原样透传，渲染口径由 citationView 统一裁决
      citation: rule.citation && typeof rule.citation === 'object' ? rule.citation : null,
    };
  }

  /** 返回全部命中（未做额度截断），排序 confidence 降序 + ruleId 升序。 */
  function match(state, options) {
    const opts = options || {};
    if (!state || state.status !== STATUS.READY) {
      return [];
    }
    const facts = baziFacts(opts.chart);
    const palmType = opts.palmType || null;
    const hits = [];
    for (const rule of state.rules) {
      const matchedBy = matchOne(rule, facts, palmType);
      if (matchedBy) {
        hits.push(toHit(rule, matchedBy));
      }
    }
    hits.sort((a, b) => {
      if (b.confidence !== a.confidence) {
        return b.confidence - a.confidence;
      }
      return a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0;
    });
    return hits;
  }

  /** 锁定项摘要：取首个句末标点前的首句，最长 40 字，超出加省略号。 */
  function summary(text) {
    const raw = typeof text === 'string' ? text.trim() : '';
    if (!raw) {
      return '';
    }
    const at = raw.search(SENTENCE_END);
    const first = at >= 0 ? raw.slice(0, at + 1) : raw;
    const chars = Array.from(first);
    if (chars.length > SUMMARY_MAX) {
      return chars.slice(0, SUMMARY_MAX).join('') + '…';
    }
    return first;
  }

  /**
   * 引用块视图（C 方案渲染口径）。
   * - verified 且摘句非空：返回书名篇名/卷次/摘句/释义/版本，允许渲染原文；
   * - pending、或字段残缺：一律降级为「出处待核」，不下发摘句（不猜不补）。
   */
  function citationView(hit) {
    const c = hit && hit.citation;
    if (!c || typeof c !== 'object') {
      return null;
    }
    const str = (v) => (typeof v === 'string' ? v.trim() : '');
    const quote = str(c.quote);
    const book = str(c.book);
    const chapter = str(c.chapter);
    const volume = str(c.volume);
    const gloss = str(c.gloss);
    const edition = str(c.edition);
    const verified = c.verification === 'verified' && quote.length > 0 && book.length > 0;
    if (!verified) {
      return { state: 'pending', label: '出处待核' };
    }
    return {
      state: 'verified',
      source: '《' + book + (chapter ? '·' + chapter : '') + '》' + (volume ? '（' + volume + '）' : ''),
      quote,
      gloss,
      edition,
    };
  }

  /** 按免费额度切分：免费额度内展示全文，其余进入待解锁。 */
  function evaluate(state, options) {
    const opts = options || {};
    const quota = typeof opts.freeQuota === 'number' ? opts.freeQuota : FREE_QUOTA;
    const hits = match(state, opts);
    let used = 0;
    const freeHits = [];
    const paidHitsLocked = [];
    const paidHits = [];
    for (const hit of hits) {
      if (hit.tier === 'FREE' && used < quota) {
        freeHits.push(hit);
        used += 1;
      } else if (hit.tier === 'FREE') {
        paidHitsLocked.push(hit);
      } else {
        paidHits.push(hit);
      }
    }
    return { hits, freeHits, paidHitsLocked, paidHits, quota };
  }

  const api = {
    STATUS,
    load,
    byScope,
    baziFacts,
    match,
    evaluate,
    summary,
    citationView,
    SUMMARY_MAX,
    FREE_QUOTA,
    CANDIDATES,
    expectedTotal: conf.expectedTotal,
  };
  root.XuanxueRules = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
