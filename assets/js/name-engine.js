// assets/js/name-engine.js
// 姓名五格 / 三才五行内核（纯函数，无 DOM、无副作用）。
// 口径（与 docs/name-sancai-plan.md 一致）：
//   - 笔画按康熙笔画（繁体字形）计，数据见 assets/data/kangxi-strokes.js；表外字不猜笔画。
//   - 五格剖象法为近代姓名学通行算法（源出日本熊崎健翁体系），非古籍原文。
//   - 五格数理取近代通行 81 数理表（assets/data/shuli81.js），各家口诀略有差异。
//   - 数理五行：尾数 1/2 木、3/4 火、5/6 土、7/8 金、9/0 水。
//   - 五格任一格超过 81 时循环减 80 归位后查表。
//   - 本期不做按日主五行选字取名建议（用户 2026-12-07 决策），也不输出吉凶判词（M2 文案层负责）。
// 依赖：assets/data/kangxi-strokes.js、assets/data/shuli81.js（需先加载）。
(function (root) {
  'use strict';

  const Kangxi = root.XuanxueKangxi;
  const Shuli = root.XuanxueShuli81;

  const ENGINE_VERSION = '1.0.0';
  const SCHEMA_VERSION = 1;

  const WUXING_BY_TAIL = {
    1: '木',
    2: '木',
    3: '火',
    4: '火',
    5: '土',
    6: '土',
    7: '金',
    8: '金',
    9: '水',
    0: '水',
  };
  const WU_XING_ORDER = ['木', '火', '土', '金', '水'];
  const GENERATES = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' };
  const CONTROLS = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' };

  // 常见复姓（两字）。未列入的两字姓按单姓处理，调用方可用 opts.compoundSurnames 追加。
  const COMPOUND_SURNAMES = [
    '欧阳', '太史', '端木', '上官', '司马', '东方', '独孤', '南宫', '万俟', '闻人',
    '夏侯', '诸葛', '尉迟', '公羊', '赫连', '澹台', '皇甫', '宗政', '濮阳', '公冶',
    '太叔', '申屠', '公孙', '慕容', '仲孙', '钟离', '长孙', '宇文', '司徒', '鲜于',
    '司空', '闾丘', '子车', '亓官', '司寇', '巫马', '公西', '颛孙', '壤驷', '公良',
    '漆雕', '乐正', '宰父', '谷梁', '拓跋', '夹谷', '轩辕', '令狐', '段干', '百里',
    '呼延', '东郭', '南门', '羊舌', '微生', '梁丘', '左丘', '西门', '第五', '公乘',
    '南荣', '东里', '东宫', '仲长', '子桑', '即墨', '达奚', '褚师', '公孙', '王孙',
  ];

  const NOTES = {
    algorithm: '五格剖象法为近代姓名学通行算法（源出日本熊崎健翁体系），非中国古籍原文。',
    shuli: '五格数理取近代通行数理表（81 数理），各家口诀略有差异。',
    strokes: '笔画按康熙笔画（繁体字形）计；表外字不猜笔画，由用户手动补填。',
    boundary: '本工具只作结构解读与倾向参考，不做取名推荐、不打分、不承诺吉凶。',
  };

  function isHan(ch) {
    const c = ch.codePointAt(0);
    return (
      (c >= 0x3400 && c <= 0x4dbf) ||
      (c >= 0x4e00 && c <= 0x9fff) ||
      (c >= 0xf900 && c <= 0xfaff) ||
      (c >= 0x20000 && c <= 0x2fa1f)
    );
  }

  /** 清洗输入：去空白与间隔号，只保留汉字。 */
  function normalizeName(raw) {
    if (typeof raw !== 'string') return '';
    const chars = Array.from(raw.trim());
    const out = [];
    for (const ch of chars) {
      if (isHan(ch)) out.push(ch);
    }
    return out.join('');
  }

  /** 复姓识别。返回 { surnameType, surname, given }，字数不足返回 null。 */
  function splitName(name, opts) {
    const list = (opts && opts.compoundSurnames) || [];
    const chars = Array.from(name);
    if (chars.length < 2) return null;
    const head2 = chars.slice(0, 2).join('');
    const compound = COMPOUND_SURNAMES.indexOf(head2) >= 0 || list.indexOf(head2) >= 0;
    const useCompound = compound && chars.length >= 3;
    const sLen = useCompound ? 2 : 1;
    return {
      surnameType: useCompound ? 'compound' : 'single',
      surname: chars.slice(0, sLen).join(''),
      given: chars.slice(sLen).join(''),
      compoundDetectedButNoGiven: compound && !useCompound,
    };
  }

  /** 数理五行（按尾数）。 */
  function wuxingOf(value) {
    const v = Number(value);
    if (!Number.isFinite(v) || v < 1) return null;
    return WUXING_BY_TAIL[Math.round(v) % 10] || null;
  }

  /**
   * a 五行对 b 五行的影响。
   * @returns {{type:string, label:string, detail:string}} type: 生 | 克 | 比和 | 被生 | 被克
   */
  function relationOf(a, b) {
    if (!a || !b) return null;
    if (a === b) return { type: '比和', label: a + b + '比和', detail: a + '与' + b + '同气' };
    if (GENERATES[a] === b) return { type: '生', label: a + '生' + b, detail: a + '生' + b };
    if (CONTROLS[a] === b) return { type: '克', label: a + '克' + b, detail: a + '克' + b };
    if (GENERATES[b] === a) return { type: '被生', label: b + '生' + a, detail: b + '生' + a };
    if (CONTROLS[b] === a) return { type: '被克', label: b + '克' + a, detail: b + '克' + a };
    return { type: '未知', label: a + '·' + b, detail: '' };
  }

  function fail(code, message, extra) {
    return Object.assign(
      {
        ok: false,
        code: code,
        message: message,
        engineVersion: ENGINE_VERSION,
        schemaVersion: SCHEMA_VERSION,
        notes: NOTES,
      },
      extra || {}
    );
  }

  function resolveChar(ch, opts) {
    const manual = (opts && opts.manualStrokes) || null;
    if (manual && Object.prototype.hasOwnProperty.call(manual, ch)) {
      const n = Number(manual[ch]);
      if (Number.isFinite(n) && n >= 1) {
        return {
          char: ch,
          strokes: Math.round(n),
          trad: null,
          traditional: false,
          basis: 'manual',
          altStrokes: null,
          source: 'manual',
        };
      }
    }
    if (!Kangxi) {
      return { char: ch, strokes: null, trad: null, traditional: false, basis: null, altStrokes: null, source: 'no-table' };
    }
    const hit = Kangxi.lookup(ch);
    if (!hit) {
      return { char: ch, strokes: null, trad: null, traditional: false, basis: null, altStrokes: null, source: 'missing' };
    }
    const sb = hit.selfBasis || null;
    return {
      char: ch,
      strokes: hit.strokes,
      trad: hit.trad,
      traditional: hit.traditional,
      basis: hit.basis,
      // 一简对多繁字给出另一口径笔画，供前端提示「各家不一」
      altStrokes: sb ? (hit.basis === 'self' ? sb.tradStrokes : sb.selfStrokes) : null,
      altTradForm: sb ? sb.tradForm : null,
      source: 'table',
    };
  }

  function grid(key, label, raw) {
    const reduced = Shuli.reduce(raw);
    const entry = reduced === null ? null : Shuli.get(reduced);
    return {
      key: key,
      label: label,
      raw: raw,
      value: reduced,
      reduced: reduced,
      wuxing: wuxingOf(reduced),
      shuli: entry
        ? {
            n: entry.n,
            name: entry.name,
            grade: entry.grade,
            alt: entry.alt,
            disputed: entry.disputed,
          }
        : null,
    };
  }

  /**
   * 计算姓名五格与三才。
   * @param {string} raw 原始姓名
   * @param {object} [opts]
   * @param {object} [opts.manualStrokes] 手动补填笔画，如 { '𰻝': 12 }
   * @param {string[]} [opts.compoundSurnames] 追加复姓
   * @returns {object} 结果对象；未收录字时 ok=false, code='missing-strokes'
   */
  function compute(raw, opts) {
    if (!Kangxi || !Shuli) {
      return fail('missing-data', '未加载笔画表或数理表，请先引入 assets/data/kangxi-strokes.js 与 assets/data/shuli81.js');
    }
    const name = normalizeName(raw);
    if (!name) return fail('empty-name', '请输入姓名（至少 2 个汉字）');
    const split = splitName(name, opts);
    if (!split) return fail('too-short', '姓名至少需要 2 个汉字：1 个姓 + 1 个名');

    const chars = Array.from(name).map(function (ch) {
      return resolveChar(ch, opts);
    });
    const missing = chars.filter(function (c) {
      return c.strokes === null;
    });
    const warnings = [];
    if (split.compoundDetectedButNoGiven) {
      warnings.push({
        code: 'compound-no-given',
        message: '两字姓名按单姓 + 单名计算（复姓需配名才能识别）',
      });
    }
    const traditional = chars.filter(function (c) {
      return c.traditional;
    });

    if (missing.length > 0) {
      return fail('missing-strokes', '有字暂无康熙笔画数据，可手动补填后重算', {
        input: raw,
        name: name,
        surname: split.surname,
        given: split.given,
        surnameType: split.surnameType,
        chars: chars,
        missing: missing.map(function (c) {
          return c.char;
        }),
        warnings: warnings,
      });
    }

    const surnameChars = chars.slice(0, Array.from(split.surname).length);
    const givenChars = chars.slice(surnameChars.length);
    const sWrap = function (c) {
      return c.strokes;
    };
    const sSum = surnameChars.reduce(function (a, c) {
      return a + sWrap(c);
    }, 0);
    const gSum = givenChars.reduce(function (a, c) {
      return a + sWrap(c);
    }, 0);
    const sLen = surnameChars.length;
    const gLen = givenChars.length;

    // 五格（按 docs/name-sancai-plan.md 第 3 节）
    const tianRaw = sLen === 1 ? surnameChars[0].strokes + 1 : surnameChars[0].strokes + surnameChars[1].strokes;
    const renRaw = surnameChars[sLen - 1].strokes + givenChars[0].strokes;
    const diRaw = gLen === 1 ? givenChars[0].strokes + 1 : gSum;
    const zongRaw = sSum + gSum;
    let waiRaw;
    if (sLen === 1) {
      waiRaw = gLen === 1 ? 2 : givenChars[gLen - 1].strokes + 1;
    } else {
      waiRaw = gLen === 1 ? surnameChars[0].strokes + 1 : surnameChars[0].strokes + givenChars[gLen - 1].strokes;
    }

    const grids = {
      tian: grid('tian', '天格', tianRaw),
      ren: grid('ren', '人格', renRaw),
      di: grid('di', '地格', diRaw),
      wai: grid('wai', '外格', waiRaw),
      zong: grid('zong', '总格', zongRaw),
    };

    // 前运：名的各字笔画和，不加假成之 1（与地格的区别；单字名时 前运 = 地格 − 1）。
    // 前运不是第五格，单列为运程字段，供 name-life-rules.js 的运程层使用。
    const preRaw = gSum;
    const preYun = grid('pre', '前运', preRaw);

    const tianToRen = relationOf(grids.tian.wuxing, grids.ren.wuxing);
    const renToDi = relationOf(grids.ren.wuxing, grids.di.wuxing);

    return {
      ok: true,
      engineVersion: ENGINE_VERSION,
      schemaVersion: SCHEMA_VERSION,
      input: raw,
      name: name,
      surname: split.surname,
      given: split.given,
      surnameType: split.surnameType,
      chars: chars,
      traditionalChars: traditional.map(function (c) {
        return { char: c.char, trad: c.trad, strokes: c.strokes };
      }),
      manualChars: chars
        .filter(function (c) {
          return c.source === 'manual';
        })
        .map(function (c) {
          return { char: c.char, strokes: c.strokes };
        }),
      missing: [],
      warnings: warnings,
      // 笔画口径提示：一简对多繁的字，本字与繁体笔画不同，需向用户说明
      strokeNotes: chars
        .filter(function (c) {
          return c.basis === 'self' || c.basis === 'manual';
        })
        .map(function (c) {
          if (c.basis === 'manual') {
            return {
              char: c.char,
              strokes: c.strokes,
              basis: 'manual',
              message: '「' + c.char + '」为手动补填笔画 ' + c.strokes + ' 画',
            };
          }
          return {
            char: c.char,
            strokes: c.strokes,
            basis: 'self',
            altStrokes: c.altStrokes,
            altTradForm: c.altTradForm,
            message:
              '「' +
              c.char +
              '」按本字 ' +
              c.strokes +
              ' 画计（该字一简对多繁，按繁体「' +
              c.altTradForm +
              '」为 ' +
              c.altStrokes +
              ' 画，各家取法不一）',
          };
        }),
      grids: grids,
      // 前运（运程层专用，不参与五格展示）：名的总画数，不加假成之 1。
      preYun: preYun,
      preYunNote:
        gLen === 1
          ? '单字名：前运取「' +
            split.given +
            '」' +
            preRaw +
            ' 画；地格另加假成 1 画为 ' +
            diRaw +
            ' 画。运程层按前运 ' +
            preYun.value +
            ' 看前半段。'
          : '多字名：前运取名的各字笔画和 ' +
            preRaw +
            ' 画，与地格同源同数，运程层不重复计权（立身幕只按前运一处算）。',
      sancai: {
        tian: grids.tian.wuxing,
        ren: grids.ren.wuxing,
        di: grids.di.wuxing,
        tianToRen: tianToRen,
        renToDi: renToDi,
        structure: [tianToRen && tianToRen.label, renToDi && renToDi.label].filter(Boolean).join(' · '),
      },
      notes: NOTES,
    };
  }

  const api = {
    ENGINE_VERSION: ENGINE_VERSION,
    SCHEMA_VERSION: SCHEMA_VERSION,
    NOTES: NOTES,
    WU_XING_ORDER: WU_XING_ORDER,
    WUXING_BY_TAIL: WUXING_BY_TAIL,
    GENERATES: GENERATES,
    CONTROLS: CONTROLS,
    COMPOUND_SURNAMES: COMPOUND_SURNAMES,
    isHan: isHan,
    normalizeName: normalizeName,
    splitName: splitName,
    wuxingOf: wuxingOf,
    relationOf: relationOf,
    compute: compute,
  };

  root.XuanxueNameEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
