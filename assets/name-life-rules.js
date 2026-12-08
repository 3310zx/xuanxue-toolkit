// assets/name-life-rules.js
// 姓名「一生四幕」运程层（N1）。纯数据 + 纯函数，无 DOM、无副作用。
//
// 口径（重要）：
//   1. 五格体系本身没有十年大运、流年干支（那是八字体系）。本层不排大运、不排流年，
//      只用五格自带的四运（主运 / 副运 / 前运 / 后运）做阶段结构解读。
//   2. 四运来源：主运 = 人格；副运 = 外格；前运 = 名的总画数（不加假成 1）；后运 = 总格。
//      注意前运 ≠ 地格：双字名两者同值，单字名前运 = 地格 − 1（地格另加假成 1）。
//   3. 年龄分界各家不一（36 岁 / 38 岁都有说法），本站采用细版四段：
//      0–17 起势、18–35 立身、36–54 承重、55 岁后收成，并在页面披露分界差异。
//   4. 文案为本站自撰，不是古籍原文；只写结构倾向（偏顺 / 平缓 / 需留意），
//      不写吉凶判词、不打分、不承诺结果、不预测具体事件。
//   5. 出生年份只用于在曲线图上标「当前所在幕」，只取年份不取月日时辰，不参与任何推算。
//
// 依赖：name-engine.js（relationOf）。数据全部在本文件内。

(function (root) {
  'use strict';

  const Engine = root.XuanxueNameEngine;

  const LIFE_VERSION = '1.0.0';
  const SCHEMA_VERSION = 1;

  // 曲线纵轴取值范围（幕分 = 主导格分 + 辅格分 × 0.5）
  const SCORE_MIN = -2;
  const SCORE_MAX = 3;

  // 81 数理三档 → 结构分（本站自撰权重，不是传统吉凶分数）
  const GRADE_SCORE = { 吉: 2, 半吉: 1, 凶: -1 };

  const META = {
    schemaVersion: SCHEMA_VERSION,
    lifeVersion: LIFE_VERSION,
    statement:
      '一生四幕为本站按五格四运与 81 数理档位搭建的阶段解读框架，非古籍原文，也不是大运流年排盘。',
    sourceNote:
      '五格剖象法属近代姓名学通行算法；四运（主运/副运/前运/后运）与 81 数理各家口诀略有差异。',
    boundary: '只作阶段结构倾向参考，不排大运流年、不预测具体事件、不做取名推荐、不打分、不承诺结果。',
    tendencySet: ['偏顺', '平缓', '需留意'],
    waiNote: '外格按名末字笔画加 1 计；四字及以上名氏各家算法不一，本站只取这一种简化法，不作吉凶断言。',
    ageBoundaryNote: '年龄分界各家有 36 岁、38 岁等不同说法，本站采用细版四段，仅供参考。',
    birthYearNote: '出生年份只取四位年份、不取月日时辰，仅在本地内存中用于标记当前所在幕。',
  };

  // 四幕定义：lead 为主判格，aux 为辅助格（auxWeight 为权重）。
  const ACT_DEFS = [
    {
      key: 'start',
      name: '起势',
      from: 0,
      to: 17,
      label: '0–17 岁',
      lead: 'di',
      aux: 'tian',
      auxWeight: 0,
      basis: '地格主早年基础；天格在此幕只作背景参照，不单独判档',
    },
    {
      key: 'build',
      name: '立身',
      from: 18,
      to: 35,
      label: '18–35 岁',
      lead: 'pre',
      aux: 'di',
      auxWeight: 0.5,
      basis: '前运主出生至 36 岁的前半段，地格为辅',
    },
    {
      key: 'bear',
      name: '承重',
      from: 36,
      to: 54,
      label: '36–54 岁',
      lead: 'ren',
      aux: 'wai',
      auxWeight: 0.5,
      basis: '主运（人格）为一生主轴、20–50 岁最显；副运（外格）为辅',
    },
    {
      key: 'gain',
      name: '收成',
      from: 55,
      to: 120,
      label: '55 岁后',
      lead: 'zong',
      aux: null,
      auxWeight: 0,
      basis: '后运（总格）主 36 岁之后的中晚年',
    },
  ];

  const GRID_NAME = {
    tian: '天格',
    ren: '人格',
    di: '地格',
    wai: '外格',
    zong: '总格',
    pre: '前运',
  };

  // 每一幕 × 主导格档位 → 本站自撰落点（克制表述，不下判词）
  const ACT_TEXT = {
    start: {
      '偏顺': '早年基础偏稳：成长阶段可用的支持较多，起步不太容易被条件卡住。',
      '平缓': '早年基础平缓：条件够用但不厚，怎么走比条件本身更影响起点。',
      '需留意': '早年基础偏紧：起步可借的外力有限，多靠自己调适与适应。',
    },
    build: {
      '偏顺': '前半段整体偏顺：求学与初入社会这一段，节奏较容易对上，用力较易看到回应。',
      '平缓': '前半段整体平缓：成效多取决于方向选择与环境配合，宜稳中求进。',
      '需留意': '前半段整体偏紧：这一段容易遇反复，宜把目标切小、分段推进。',
    },
    bear: {
      '偏顺': '主运区间整体偏顺：这是承压能力相对最足的区间，事务多也较能消化。',
      '平缓': '主运区间整体平缓：承压靠安排，宜早做取舍，别把摊子一次铺太满。',
      '需留意': '主运区间整体偏紧：事务与关系最容易在这一段互相牵扯，宜减负、多借外力。',
    },
    gain: {
      '偏顺': '后段整体偏顺：中晚年的收束较顺，前期积下的东西较容易显出价值。',
      '平缓': '后段整体平缓：晚年走向取决于前期积累的多寡，宜早做安排。',
      '需留意': '后段整体偏紧：这一段的建议强度是守成，不宜再押重注，多留余地。',
    },
  };

  // 幕间五行生克 → 转场措辞
  const REL_PHRASE = {
    生: '前一幕的行气顺势传到下一幕，转场不费力。',
    被生: '下一幕回补上一幕，转场处有接应。',
    比和: '两幕同气，衔接平顺，但少了调剂的行气。',
    克: '前一幕的力量在下一幕收得更紧，转场宜留缓冲。',
    被克: '下一幕反推上一幕，转场处容易反复。',
  };

  // 四运交叉：前运档位（吉/中/凶）× 主副运强弱（强/中/弱）
  const CROSS_QUADRANTS = {
    '吉-强': {
      title: '前中两段更顺',
      tone: '偏顺',
      text: '前运与主运区间结构都偏顺：起手有底气，中段承压也有支撑，是本框架里较顺的组合。',
    },
    '吉-中': {
      title: '前顺中平',
      tone: '偏顺',
      text: '前运偏顺、主运区间偏平：前半程省力，中段要靠安排与取舍接上。',
    },
    '吉-弱': {
      title: '前顺后紧',
      tone: '需留意',
      text: '前运偏顺但主运区间偏弱：传统口径把这一组合以「前半顺、中年转紧」看，50 岁前的用力方向尤其关键。',
    },
    '中-强': {
      title: '中段发力',
      tone: '平缓',
      text: '前运平缓、主运区间偏顺：真正使得上劲的窗口在中段，前期不必急于求成。',
    },
    '中-中': {
      title: '全程平缓',
      tone: '平缓',
      text: '前运与主运区间都偏平：走势不陡，成效更多取决于做法与环境配合。',
    },
    '中-弱': {
      title: '中段宜减负',
      tone: '需留意',
      text: '前运平缓、主运区间偏弱：中段事务容易积压，宜提前减负、分段卸力。',
    },
    '凶-强': {
      title: '低开中段拉起',
      tone: '平缓',
      text: '前运偏紧、主运区间偏顺：起步多费周章，中段较能逐步拉开。',
    },
    '凶-中': {
      title: '前紧后平',
      tone: '平缓',
      text: '前运偏紧、主运区间偏平：起步吃力，中段回到可用力的状态。',
    },
    '凶-弱': {
      title: '整体偏紧',
      tone: '需留意',
      text: '前运与主运区间都偏紧：这一组合在本框架里属吃力型，宜守节奏、少硬碰。',
    },
  };

  // 后段补述（后运 = 总格）
  const TAIL_TEXT = {
    吉: { tone: '偏顺', text: '后段补述：后运结构偏顺，中晚年较容易收束。' },
    半吉: { tone: '平缓', text: '后段补述：后运结构平缓，中晚年不大起大落。' },
    凶: { tone: '需留意', text: '后段补述：后运结构偏紧，传统口径看 50 岁后张力较显，宜早留余地。' },
  };

  // 传统四运交叉口径（各家通行说法，逐条列出以便对照，不作为结论）
  const TRAD_RULES = [
    {
      code: 'pre-good-main-tight',
      pre: ['吉'],
      mv: ['弱'],
      text: '前运吉、主副运偏弱：传统口径以「凶」论，尤以 50 岁前为重。',
    },
    {
      code: 'pre-good-main-good',
      pre: ['吉'],
      mv: ['强', '中'],
      main: ['吉'],
      text: '前运吉、主运吉：传统口径看四五十岁前际遇平顺。',
    },
    {
      code: 'post-good-main-tight',
      post: ['吉'],
      mv: ['弱'],
      text: '后运吉、主副运偏弱：传统口径看一生多坎，但晚年有几分福。',
    },
    {
      code: 'post-bad-main-good',
      post: ['凶'],
      mv: ['强', '中'],
      text: '后运凶、主副运偏强：传统口径看中年有吉象，50 岁后张力显现。',
    },
  ];

  const CONFLICT_TEXT = {
    'pre-vs-di':
      '前运（{pre}，{preGrade}）与地格（{di}，{diGrade}）档位不同：前运取名的总画数，地格在单字名时另加假成 1 画，两者本就不是同一个数，各按各的看即可。',
    'act-internal':
      '「{act}」这一幕主导格（{lead}）与辅格（{aux}）档位相差较多：幕内本身有张力，宜按更紧的一侧安排节奏。',
    'life-vs-sancai':
      '运程层整体基调偏「{life}」，与三才结构倾向「{sancai}」方向不一致：两者一个看阶段节奏、一个看三格配合，并列披露，不强行统一。',
    'post-boundary':
      '主运区间（36–54）与后运（36 岁后）在 36–54 岁这一段是重叠的：传统上主运管一生主轴、后运管中晚年，重叠处宜合看。',
  };

  function filled(s) {
    return s !== null && s !== undefined && s !== '';
  }

  function scoreOf(grade) {
    const v = GRADE_SCORE[grade];
    return v === undefined ? 0 : v;
  }

  /** 幕分 → 倾向三档（偏顺 / 平缓 / 需留意）。 */
  function tendencyOfScore(score) {
    if (score >= 1.5) return '偏顺';
    if (score >= 0) return '平缓';
    return '需留意';
  }

  /** 前运档位归一为三档标签（吉 / 中 / 凶），用于交叉表。 */
  function preToneOf(grade) {
    if (grade === '吉') return '吉';
    if (grade === '凶') return '凶';
    return '中';
  }

  /** 主副运强弱：主运为轴，副运只在主运不吉时起作用。 */
  function mainViceTone(mainGrade, viceGrade) {
    if (mainGrade === '吉') return '强';
    if (mainGrade === '凶') return '弱';
    // 半吉：副运为凶时偏弱，否则仍算能撑住
    return viceGrade === '凶' ? '中' : '强';
  }

  function gridBrief(g) {
    if (!g) return null;
    return {
      key: g.key,
      label: g.label || GRID_NAME[g.key] || g.key,
      raw: g.raw,
      value: g.value,
      wuxing: g.wuxing,
      grade: g.shuli ? g.shuli.grade : null,
      shuliName: g.shuli ? g.shuli.name : null,
      shuliN: g.shuli ? g.shuli.n : null,
      disputed: !!(g.shuli && g.shuli.disputed),
    };
  }

  function buildActs(res) {
    const pool = {
      tian: res.grids.tian,
      ren: res.grids.ren,
      di: res.grids.di,
      wai: res.grids.wai,
      zong: res.grids.zong,
      pre: res.preYun,
    };
    return ACT_DEFS.map(function (def) {
      const leadGrid = pool[def.lead];
      const auxGrid = def.aux ? pool[def.aux] : null;
      const lead = gridBrief(leadGrid);
      const aux = auxGrid ? gridBrief(auxGrid) : null;
      const leadScore = lead ? scoreOf(lead.grade) : 0;
      // 多字名的前运 = 名的总画数 = 地格，若两者同根则辅格不重复计权，
      // 否则立身幕会把同一格按 1.5 倍算两遍，导致幕分被单向放大。
      const dupPreDi = def.key === 'build' && !!(aux && pool.pre && aux.value === pool.pre.value);
      const auxWeightUsed = dupPreDi ? 0 : def.auxWeight;
      const auxScore = aux && auxWeightUsed ? scoreOf(aux.grade) * auxWeightUsed : 0;
      const score = leadScore + auxScore;
      const tendency = tendencyOfScore(score);
      return {
        key: def.key,
        name: def.name,
        label: def.label,
        from: def.from,
        to: def.to,
        basis: def.basis,
        lead: lead,
        aux: aux,
        auxWeight: auxWeightUsed,
        dupPreDi: dupPreDi,
        overlapNote: dupPreDi ? '前运与地格同为名的总画数，本幕不重复计权。' : null,
        score: score,
        tendency: tendency,
        text: ACT_TEXT[def.key][tendency] || ACT_TEXT[def.key]['平缓'],
        hasGrade: !!(lead && filled(lead.grade)),
      };
    });
  }

  function buildLinks(acts) {
    const out = [];
    for (let i = 1; i < acts.length; i += 1) {
      const prev = acts[i - 1];
      const next = acts[i];
      if (!prev.lead || !next.lead || !prev.lead.wuxing || !next.lead.wuxing) continue;
      const rel = Engine && Engine.relationOf ? Engine.relationOf(prev.lead.wuxing, next.lead.wuxing) : null;
      if (!rel) continue;
      out.push({
        from: prev.key,
        fromName: prev.name,
        to: next.key,
        toName: next.name,
        fromWuxing: prev.lead.wuxing,
        toWuxing: next.lead.wuxing,
        type: rel.type,
        label: rel.label,
        phrase: REL_PHRASE[rel.type] || rel.label,
      });
    }
    return out;
  }

  function matchRule(rule, preTone, mvTone, postGrade, mainGrade) {
    if (rule.pre && rule.pre.indexOf(preTone) < 0) return false;
    if (rule.mv && rule.mv.indexOf(mvTone) < 0) return false;
    if (rule.post && rule.post.indexOf(postGrade) < 0) return false;
    if (rule.main && rule.main.indexOf(mainGrade) < 0) return false;
    return true;
  }

  function buildCross(res, acts) {
    const pre = res.preYun;
    const main = res.grids.ren;
    const vice = res.grids.wai;
    const post = res.grids.zong;
    const preGrade = pre && pre.shuli ? pre.shuli.grade : null;
    const mainGrade = main && main.shuli ? main.shuli.grade : null;
    const viceGrade = vice && vice.shuli ? vice.shuli.grade : null;
    const postGrade = post && post.shuli ? post.shuli.grade : null;

    const preTone = preToneOf(preGrade);
    const mvTone = mainViceTone(mainGrade, viceGrade);
    const quadrant = CROSS_QUADRANTS[preTone + '-' + mvTone] || null;
    const tail = postGrade && TAIL_TEXT[postGrade] ? TAIL_TEXT[postGrade] : null;

    const rules = TRAD_RULES.filter(function (r) {
      return matchRule(r, preTone, mvTone, postGrade, mainGrade);
    }).map(function (r) {
      return { code: r.code, text: r.text };
    });

    return {
      pre: gridBrief(pre),
      main: gridBrief(main),
      vice: gridBrief(vice),
      post: gridBrief(post),
      preTone: preTone,
      mvTone: mvTone,
      quadrantKey: quadrant ? preTone + '-' + mvTone : null,
      quadrant: quadrant,
      tail: tail,
      tone: quadrant ? quadrant.tone : '平缓',
      rules: rules,
    };
  }

  function buildCurve(acts) {
    const pts = acts.map(function (a, i) {
      return {
        key: a.key,
        name: a.name,
        x: (i + 0.5) / acts.length,
        y: a.score,
      };
    });
    return { points: pts, minY: SCORE_MIN, maxY: SCORE_MAX };
  }

  /**
   * 由出生年份估算当前年龄并定位所在幕。
   * 纯函数：不取系统时间，nowYear 由调用方传入。
   */
  function currentOf(acts, birthYear, nowYear) {
    if (!filled(birthYear)) return { status: 'none', message: '未填出生年份，不标当前位置。' };
    const by = Number(birthYear);
    const ny = Number(nowYear);
    if (!Number.isFinite(by) || !Number.isFinite(ny) || Math.floor(by) !== by) {
      return { status: 'invalid', message: '出生年份要给四位数字年份，如 1990。' };
    }
    if (by < 1900 || by > ny) {
      return { status: 'invalid', message: '出生年份需在 1900 与今年之间，否则不标记位置。' };
    }
    const age = ny - by;
    let idx = acts.length - 1;
    for (let i = 0; i < acts.length; i += 1) {
      if (age >= acts[i].from && age <= acts[i].to) {
        idx = i;
        break;
      }
    }
    const act = acts[idx];
    const span = act.to - act.from + 1;
    let ratio = (age - act.from) / span;
    if (!Number.isFinite(ratio)) ratio = 0;
    ratio = Math.max(0, Math.min(1, ratio));
    return {
      status: 'ok',
      age: age,
      birthYear: by,
      nowYear: ny,
      actIndex: idx,
      actName: act.name,
      actLabel: act.label,
      ratio: ratio,
      x: (idx + ratio) / acts.length,
      note: '按年份粗算：' + ny + ' − ' + by + ' = ' + age + ' 岁，未计月日。',
    };
  }

  function buildConflicts(res, acts, cross, ex) {
    const out = [];
    const pre = res.preYun;
    const di = res.grids.di;
    // 幕内张力：主导格与辅格一吉一凶（分数差 3）才提示。半吉与吉/凶之差 1 分属正常跨度，不列。
    // 仅限辅格参与幕分计算的幕；起势的天格只作背景、不参与幕分，故不列入。
    for (const a of acts) {
      if (!a.lead || !a.aux || !a.auxWeight || !a.lead.grade || !a.aux.grade) continue;
      const d = Math.abs(scoreOf(a.lead.grade) - scoreOf(a.aux.grade));
      if (d >= 3) {
        out.push({
          code: 'act-internal',
          label: '幕内张力',
          message: CONFLICT_TEXT['act-internal']
            .replace('{act}', a.name)
            .replace('{lead}', a.lead.grade)
            .replace('{aux}', a.aux.grade),
        });
        break;
      }
    }

    // 运程整体基调 vs 三才倾向
    if (ex && ex.tendency && cross.quadrant) {
      const lifeTone = cross.quadrant.tone;
      if (
        (lifeTone === '需留意' && ex.tendency === '顺势') ||
        (lifeTone === '偏顺' && ex.tendency === '留意')
      ) {
        out.push({
          code: 'life-vs-sancai',
          label: '口径不一致',
          message: CONFLICT_TEXT['life-vs-sancai'].replace('{life}', lifeTone).replace('{sancai}', ex.tendency),
        });
      }
    }

    return out;
  }

  /**
   * 一生四幕主入口。
   * @param {object} res name-engine.js compute() 的返回结果
   * @param {object} [opts] { birthYear, nowYear, sancai }（nowYear 由调用方传入系统年份）
   * @returns {object|null}
   */
  function timeline(res, opts) {
    if (!res || !res.ok || !res.grids || !res.preYun) return null;
    const o = opts || {};
    const acts = buildActs(res);
    const links = buildLinks(acts);
    const cross = buildCross(res, acts);
    const curve = buildCurve(acts);
    const current = currentOf(acts, o.birthYear, o.nowYear);
    const ex = o.sancai && o.sancai.tendency ? { tendency: o.sancai.tendency } : null;

    // 整体基调：前段与主运区间合看为主，后段单列补述，不合成单一结论
    const summary = [
      cross.quadrant ? cross.quadrant.text : '',
      cross.tail ? cross.tail.text : '',
    ]
      .filter(Boolean)
      .join(' ');

    return {
      ok: true,
      lifeVersion: LIFE_VERSION,
      schemaVersion: SCHEMA_VERSION,
      acts: acts,
      links: links,
      cross: cross,
      curve: curve,
      current: current,
      summary: summary,
      conflicts: buildConflicts(res, acts, cross, ex),
      // 口径边界提示（不是冲突，是必须随结论一起给出的说明）
      boundaryNotes: [
        { code: 'age-boundary', message: META.ageBoundaryNote },
        { code: 'post-boundary', message: CONFLICT_TEXT['post-boundary'] },
      ],
      preYunNote: res.preYunNote || null,
      statement: META.statement,
      sourceNote: META.sourceNote,
      boundary: META.boundary,
      ageBoundaryNote: META.ageBoundaryNote,
      birthYearNote: META.birthYearNote,
      waiNote: META.waiNote,
      tendencySet: META.tendencySet,
    };
  }

  const api = {
    LIFE_VERSION: LIFE_VERSION,
    SCHEMA_VERSION: SCHEMA_VERSION,
    META: META,
    ACT_DEFS: ACT_DEFS,
    ACT_TEXT: ACT_TEXT,
    GRID_NAME: GRID_NAME,
    REL_PHRASE: REL_PHRASE,
    CROSS_QUADRANTS: CROSS_QUADRANTS,
    TAIL_TEXT: TAIL_TEXT,
    TRAD_RULES: TRAD_RULES,
    GRADE_SCORE: GRADE_SCORE,
    SCORE_MIN: SCORE_MIN,
    SCORE_MAX: SCORE_MAX,
    scoreOf: scoreOf,
    tendencyOfScore: tendencyOfScore,
    preToneOf: preToneOf,
    mainViceTone: mainViceTone,
    currentOf: currentOf,
    timeline: timeline,
  };

  root.XuanxueNameLife = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
