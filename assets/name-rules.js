// assets/name-rules.js
// 三才结构文案层（M2）。纯数据 + 纯函数，无 DOM。
//
// 口径（重要）：
//   1. 本文案库为本站自撰，不是古籍原文，也不是 125 条传统「三才配置吉凶表」的复刻。
//      传统三才表按天/人/地三字五行逐条列口诀（125 条），各家版本差异大；
//      本站改为「以人格为轴、看天格与地格对人格的生克」，归并为 5×5=25 种结构，文案自行撰写。
//   2. 因此只输出「倾向」（顺势 / 中和 / 留意），不输出吉凶判词，不与 81 数理档位绑死。
//   3. 三才倾向与人格数理档位不一致时，不强行统一，而是显式披露（见 conflicts）。
//
// 依赖：无（只接 name-engine.js 的 sancai 结果结构）。
(function (root) {
  'use strict';

  const RULES_VERSION = '1.0.0';
  const SCHEMA_VERSION = 1;

  const META = {
    schemaVersion: SCHEMA_VERSION,
    rulesVersion: RULES_VERSION,
    statement: '三才判读为本站按生克结构自撰的解读框架，非古籍原文，亦非通行三才配置吉凶表原表。',
    sourceNote: '解读文案为本站撰写，非古人原文；近代姓名学通行算法为五格剖象法，各家口诀略有差异。',
    tendencySet: ['顺势', '中和', '留意'],
    axis: '以人格为轴，判天格对人格、人格对地格的生克',
  };

  // 关系语义（对应 name-engine.js relationOf(a, b) 的 type）：
  //   天→人：a=天格, b=人格
  //     生   = 天格生人格（主位得上方之助）
  //     被生 = 人格生天格（主位向外奉出）
  //     克   = 天格克人格（主位受上方之制）
  //     被克 = 人格克天格（主位逆制上位）
  //     比和 = 同气
  //   人→地：a=人格, b=地格
  //     生   = 人格生地格（主位向外施力）
  //     被生 = 地格生人格（下方回补主位）
  //     克   = 人格克地格（主位制下位）
  //     被克 = 地格克人格（下方反制主位）
  //     比和 = 同气
  const REL_LABEL = {
    生: '相生',
    被生: '上承',
    克: '相制',
    被克: '受制',
    比和: '同气',
  };

  // 结构分（本站自撰权重，不是传统吉凶表分数）：
  //   天→人：得助最顺，同气次之，向外奉出居中，受上制偏紧，逆制上位偏逆
  //   人→地：能施最顺，同气与得下补居中偏好，制下耗力居中，被下反制偏紧
  const SCORE_TIAN = { 生: 2, 比和: 1, 被生: 0, 克: -1, 被克: -1 };
  const SCORE_DI = { 生: 2, 比和: 1, 被生: 1, 克: 0, 被克: -1 };

  const STRUCTS = {
    '生|生': {
      title: '上下贯通',
      summary: '天格生人格、人格生地格，助力自上而下贯通：起手有靠，力气也能往下推得动。',
    },
    '生|克': {
      title: '先扶后制',
      summary: '天格扶人格，人格制地格：上方有帮衬，往下走要靠自己拿捏分寸，别一味收紧。',
    },
    '生|比和': {
      title: '得助自成',
      summary: '天格生人格，人格与地格同气：得助之后能自成一格，稳中带顺。',
    },
    '生|被生': {
      title: '两处受益',
      summary: '天格生人格，地格又回补人格：主位受两头之益，须防久等外助而自己不动。',
    },
    '生|被克': {
      title: '前顺后顶',
      summary: '天格相生，地格反制人格：前段顺，后段要顶住下方的牵扯。',
    },
    '比和|生': {
      title: '同气下传',
      summary: '天格与人格同气，人格生地格：根基稳，力气能顺畅往下传出去。',
    },
    '比和|克': {
      title: '同气下制',
      summary: '天格与人格同气，人格制地格：整体偏强，要防用力过猛、把余地收得太紧。',
    },
    '比和|比和': {
      title: '三元同气',
      summary: '三才同属一行：气纯少变，稳当但缺调剂，宜从环境与人事上补其他行气。',
    },
    '比和|被生': {
      title: '同气受补',
      summary: '天格与人格同气，地格回补人格：底气足，后段还有人接着。',
    },
    '比和|被克': {
      title: '同气受压',
      summary: '天格与人格同气，地格反制：格局不弱，但下方有抵，宜缓进不宜抢跑。',
    },
    '克|生': {
      title: '先抑后舒',
      summary: '天格制人格，起步约束多；人格生地格，往后能把力气用在正处。',
    },
    '克|克': {
      title: '上下夹制',
      summary: '天格制人格、人格又制地格：上下都在收紧，靠节奏与外援化解，不宜硬顶。',
    },
    '克|比和': {
      title: '压而同气',
      summary: '天格制人格，人格与地格同气：外有压力、内有同类相帮，局不至于散。',
    },
    '克|被生': {
      title: '外压内补',
      summary: '天格相制，地格回补人格：外部约束靠内部补益来抵，转机多在后段。',
    },
    '克|被克': {
      title: '两向收紧',
      summary: '天格制人格，地格又反制人格：两头用力，宜收锋芒、先稳住基本盘。',
    },
    '被生|生': {
      title: '上奉下行',
      summary: '人格生天格，情分向上走；人格又生地格，力气向下走：整体外放偏耗，宜留力。',
    },
    '被生|克': {
      title: '上奉下制',
      summary: '人格奉生于天格，又制地格：付出多、掌控心也强，注意别两头硬撑。',
    },
    '被生|比和': {
      title: '外放同气',
      summary: '人格生天格，人格与地格同气：多向外施与，靠同类相撑不散。',
    },
    '被生|被生': {
      title: '双向外放',
      summary: '人格同时生天格与地格：气往外泄得多，宜给自己留三分回旋。',
    },
    '被生|被克': {
      title: '上奉下抵',
      summary: '人格生天格，地格反制人格：一头上供、一头被推，容易疲于奔命。',
    },
    '被克|生': {
      title: '克上生下',
      summary: '人格克天格，性情偏自主；人格生地格，力气终有着落：属硬里有出路。',
    },
    '被克|克': {
      title: '上下施力',
      summary: '人格克天格又克地格：掌控欲强，得势时高效，失度则四面碰壁。',
    },
    '被克|比和': {
      title: '逆上同气',
      summary: '人格克天格，又与地格同气：主位强硬且有同类相帮，更需守规矩。',
    },
    '被克|被生': {
      title: '逆上受补',
      summary: '人格克天格，地格回补人格：前面顶着压力，后面有接应，不至孤军。',
    },
    '被克|被克': {
      title: '上下相拒',
      summary: '人格逆克天格，地格又反制人格：上下皆不易配合，宜借势、分段推进。',
    },
  };

  const ADVICE = {
    顺势: '结构顺畅时顺着已有节奏推进即可，不必刻意改道；顺畅不等于结果已定，仍看做事的取舍。',
    中和: '结构平缓，成效多取决于做事方式与环境配合，宜取稳、少赌单点。',
    留意: '结构偏紧，宜减少硬碰、分段推进，多借外部助力化解张力。',
  };

  function tendencyOf(tianType, diType) {
    const st = SCORE_TIAN[tianType];
    const sd = SCORE_DI[diType];
    if (st === undefined || sd === undefined) return null;
    const score = st + sd;
    return {
      score: score,
      tendency: score >= 3 ? '顺势' : score >= 1 ? '中和' : '留意',
    };
  }

  function structOf(tianType, diType) {
    return STRUCTS[tianType + '|' + diType] || null;
  }

  function allKeys() {
    return Object.keys(STRUCTS);
  }

  /**
   * 由 name-engine.js 的 compute() 结果生成三才解读。
   * @param {object} res compute() 返回值
   * @returns {object|null} ok=false 的输入返回 null
   */
  function explain(res) {
    if (!res || !res.ok || !res.sancai) return null;
    const t = res.sancai.tianToRen;
    const d = res.sancai.renToDi;
    if (!t || !d) return null;

    const struct = structOf(t.type, d.type);
    const tend = tendencyOf(t.type, d.type);
    if (!struct || !tend) return null;

    const tian = res.sancai.tian;
    const ren = res.sancai.ren;
    const di = res.sancai.di;

    // 三才倾向与人格（主位）数理档位若不一致，显式披露，不做单一结论
    const conflicts = [];
    const renShuli = res.grids && res.grids.ren && res.grids.ren.shuli;
    if (renShuli && renShuli.grade) {
      if (tend.tendency === '顺势' && renShuli.grade === '凶') {
        conflicts.push({
          code: 'tendency-vs-grade',
          message:
            '三才结构顺畅，但人格数理（' +
            renShuli.n +
            ' ' +
            renShuli.name +
            '）处凶档：结构讲整体配合，数理讲单点节奏，两者不必互证，宜合看而不取单一结论。',
        });
      } else if (tend.tendency === '留意' && renShuli.grade === '吉') {
        conflicts.push({
          code: 'tendency-vs-grade',
          message:
            '三才结构偏紧，但人格数理（' +
            renShuli.n +
            ' ' +
            renShuli.name +
            '）处吉档：结构讲配合关系，数理讲单点节律，宜分别看，不必互相覆盖。',
        });
      }
    }

    return {
      ok: true,
      rulesVersion: RULES_VERSION,
      schemaVersion: SCHEMA_VERSION,
      key: t.type + '|' + d.type,
      title: struct.title,
      summary: struct.summary,
      tendency: tend.tendency,
      score: tend.score,
      axis: {
        tian: tian,
        ren: ren,
        di: di,
      },
      lines: [
        {
          scope: 'tianToRen',
          type: t.type,
          label: REL_LABEL[t.type],
          text: '天格' + tian + '对人格' + ren + '：' + t.label + '。',
        },
        {
          scope: 'renToDi',
          type: d.type,
          label: REL_LABEL[d.type],
          text: '人格' + ren + '对地格' + di + '：' + d.label + '。',
        },
      ],
      advice: ADVICE[tend.tendency],
      conflicts: conflicts,
      statement: META.statement,
      sourceNote: META.sourceNote,
      boundary: '只作结构倾向参考，不做取名推荐、不打分、不承诺吉凶。',
    };
  }

  const api = {
    RULES_VERSION: RULES_VERSION,
    SCHEMA_VERSION: SCHEMA_VERSION,
    META: META,
    REL_LABEL: REL_LABEL,
    SCORE_TIAN: SCORE_TIAN,
    SCORE_DI: SCORE_DI,
    STRUCTS: STRUCTS,
    ADVICE: ADVICE,
    tendencyOf: tendencyOf,
    structOf: structOf,
    allKeys: allKeys,
    explain: explain,
  };

  root.XuanxueNameRules = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
