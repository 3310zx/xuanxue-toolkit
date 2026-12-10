// assets/js/auspicious-date-calendar.js
// 择日助手 · 历法适配层（calendar 层）
// 职责：把 lunar-javascript 1.7.8 的原始 API 收敛成「口径明确、可测试」的单一历法视图。
// 本层只做历法事实计算，不含任何吉凶评分、不含规则判断。
//
// 治理的 8 项口径陷阱（对应第一阶段审计）：
//  1) 版本：本层自报 1.7.8（与 vendor 实际文件一致），不读取 bazi-engine 的版本串；
//  2) getJieQiTable() 立春错年：表是「上年大雪 → 次年惊蛰」的 31 项窗口，且含拼音别名键；
//     本层只收 24 个中文名 + 7 个别名映射（别名指向同年更晚一次），并断言每年恰好 24 项；
//  3) getJieQiList() 返回的是键名（如 'DA_XUE'）：本层不直接暴露该 API，统一输出中文节气名；
//  4) 干支年至少两口径：农历正月初一为界 / 立春为界，两者都输出，并标 canonical；
//  5) 干支月严格用「时刻级」API getMonthInGanZhiExact()，不用日级月柱；
//  6) 时区：禁止 Solar.fromDate()/new Date(y,m,d) 之类宿主本地时区路径，
//     一律「绝对时刻 + 显式偏移」换算到 +08:00 墙上时间后再计算；
//  7) 时辰：getTimes() 返回 13 项（早子 00:00 与晚子 23:00 分列），本层归一化并显式标注 ziKind；
//  8) 规则统计口径不在本层，由 rules/engine 层区分 total/enabled/applicable/matched/effective。
//
// 用法（浏览器）：await lunar-loader 之后 attach；用法（Node）：attach 本地 vendor。
(function (root, factory) {
  const api = factory(root);
  if (root) {
    root.XuanxueAuspiciousCalendar = api;
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = '0.1.0';
  const CALCULATION_VERSION = 'auspicious-date/0.1.0+lunar.1.7.8';
  const DEFAULT_TZ_OFFSET_MINUTES = 480; // +08:00，显式常量，不是宿主时区

  // 24 节气（按太阳黄经顺序），用于校验与排序
  const JIEQI_NAMES = [
    '立春', '雨水', '惊蛰', '春分', '清明', '谷雨',
    '立夏', '小满', '芒种', '夏至', '小暑', '大暑',
    '立秋', '处暑', '白露', '秋分', '寒露', '霜降',
    '立冬', '小雪', '大雪', '冬至', '小寒', '大寒'
  ];

  // getJieQiTable() 里的拼音别名键：指向「同年更晚的下一次」同名节气（表窗口回绕造成）
  const JIEQI_ALIAS = {
    DA_XUE: '大雪',
    DONG_ZHI: '冬至',
    XIAO_HAN: '小寒',
    DA_HAN: '大寒',
    LI_CHUN: '立春',
    YU_SHUI: '雨水',
    JING_ZHE: '惊蛰'
  };

  let lib = null;

  function attach(source) {
    if (!source || !source.Solar || !source.Lunar) {
      throw new Error('[calendar] attach 需要一个含 Solar/Lunar 的 lunar 库对象');
    }
    lib = source;
    return API;
  }

  function ensureLib() {
    if (lib) {
      return lib;
    }
    const g = typeof globalThis !== 'undefined' ? globalThis : null;
    if (g && g.Solar && g.Lunar) {
      lib = { Solar: g.Solar, Lunar: g.Lunar, LunarUtil: g.LunarUtil };
      return lib;
    }
    throw new Error('[calendar] lunar 库未注入：请先 attach({Solar,Lunar,LunarUtil})');
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function ymdOf(y, m, d) {
    return String(y).padStart(4, '0') + '-' + pad2(m) + '-' + pad2(d);
  }

  function hmsOf(h, mi, s) {
    return pad2(h) + ':' + pad2(mi) + ':' + pad2(s || 0);
  }

  // 'YYYY-MM-DD' → {y,m,d}；非法即抛错（不静默纠正）
  function parseYmd(text) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || '').trim());
    if (!m) {
      throw new Error('[calendar] 日期格式非法，必须是 YYYY-MM-DD：' + text);
    }
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) {
      throw new Error('[calendar] 日期越界：' + text);
    }
    return { y: y, m: mo, d: d };
  }

  // 'HH:mm' / 'HH:mm:ss' → {h,mi,s}
  function parseHms(text) {
    if (text == null || text === '') {
      return { h: 0, mi: 0, s: 0 };
    }
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(text).trim());
    if (!m) {
      throw new Error('[calendar] 时间格式非法，必须是 HH:mm 或 HH:mm:ss：' + text);
    }
    const h = Number(m[1]);
    const mi = Number(m[2]);
    const s = m[3] ? Number(m[3]) : 0;
    if (h > 23 || mi > 59 || s > 59) {
      throw new Error('[calendar] 时间越界：' + text);
    }
    return { h: h, mi: mi, s: s };
  }

  // 时区偏移：支持 '+08:00' / '-05:00' / 480 / -300
  function parseOffset(value) {
    if (value == null) {
      return null;
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      return Math.round(value);
    }
    const m = /^([+-])(\d{2}):?(\d{2})$/.exec(String(value).trim());
    if (!m) {
      throw new Error('[calendar] 时区偏移非法，需形如 "+08:00" 或分钟数：' + value);
    }
    const sign = m[1] === '-' ? -1 : 1;
    return sign * (Number(m[2]) * 60 + Number(m[3]));
  }

  function offsetLabel(minutes) {
    const sign = minutes < 0 ? '-' : '+';
    const abs = Math.abs(minutes);
    return sign + pad2(Math.floor(abs / 60)) + ':' + pad2(abs % 60);
  }

  // 墙上时间 + 偏移 → 绝对时刻（epoch ms）。全程 Date.UTC，不触碰宿主时区。
  function toEpochMs(parts, tzOffsetMinutes) {
    return Date.UTC(parts.y, parts.m - 1, parts.d, parts.h || 0, parts.mi || 0, parts.s || 0)
      - tzOffsetMinutes * 60000;
  }

  // 绝对时刻 + 目标偏移 → 墙上时间
  function epochToWall(epochMs, tzOffsetMinutes) {
    const d = new Date(epochMs + tzOffsetMinutes * 60000);
    return {
      y: d.getUTCFullYear(),
      m: d.getUTCMonth() + 1,
      d: d.getUTCDate(),
      h: d.getUTCHours(),
      mi: d.getUTCMinutes(),
      s: d.getUTCSeconds()
    };
  }

  /**
   * 把外部输入规整成「择日口径的历法输入」。
   * 支持：
   *   { date:'2024-03-05', time:'10:00', tzOffset:'+08:00' }       // 指定时区墙上时间
   *   { instant:'2024-03-05T02:30:00Z' }                           // ISO 绝对时刻（Z 或带偏移）
   * 输出统一为 +08:00 墙上时间（lunar 库的节气/干支基准），并保留原时区信息。
   */
  function normalizeInput(input) {
    const opts = input || {};
    const explicitOffset = parseOffset(opts.tzOffset != null ? opts.tzOffset : opts.tzOffsetMinutes);
    let warnings = [];

    if (opts.instant) {
      const epochMs = Date.parse(String(opts.instant));
      if (Number.isNaN(epochMs)) {
        throw new Error('[calendar] instant 无法解析为绝对时刻：' + opts.instant);
      }
      const wall = epochToWall(epochMs, DEFAULT_TZ_OFFSET_MINUTES);
      return {
        epochMs: epochMs,
        tzOffsetMinutes: DEFAULT_TZ_OFFSET_MINUTES,
        sourceOffsetLabel: 'absolute',
        cst: wall,
        cstYmd: ymdOf(wall.y, wall.m, wall.d),
        cstHms: hmsOf(wall.h, wall.mi, wall.s),
        warnings: warnings
      };
    }

    const dateParts = parseYmd(opts.date);
    const timeParts = parseHms(opts.time);
    const offset = explicitOffset == null ? DEFAULT_TZ_OFFSET_MINUTES : explicitOffset;
    if (explicitOffset == null) {
      warnings.push('时区未显式指定，已按 +08:00 处理（禁止使用宿主本地时区）');
    }
    const supplied = {
      y: dateParts.y,
      m: dateParts.m,
      d: dateParts.d,
      h: timeParts.h,
      mi: timeParts.mi,
      s: timeParts.s
    };
    const epochMs = toEpochMs(supplied, offset);
    const wall = epochToWall(epochMs, DEFAULT_TZ_OFFSET_MINUTES);
    if (offset !== DEFAULT_TZ_OFFSET_MINUTES) {
      warnings.push(
        '输入时区为 ' + offsetLabel(offset) + '，历法计算已换算到 +08:00：'
        + ymdOf(wall.y, wall.m, wall.d) + ' ' + hmsOf(wall.h, wall.mi, wall.s)
      );
    }
    return {
      epochMs: epochMs,
      tzOffsetMinutes: offset,
      sourceOffsetLabel: offsetLabel(offset),
      cst: wall,
      cstYmd: ymdOf(wall.y, wall.m, wall.d),
      cstHms: hmsOf(wall.h, wall.mi, wall.s),
      warnings: warnings
    };
  }

  function solarOfWall(wall) {
    const L = ensureLib();
    return L.Solar.fromYmdHms(wall.y, wall.m, wall.d, wall.h, wall.mi, wall.s);
  }

  /**
   * 节气表规范化。
   * 返回 { entries:[{name, rawKey, ymd, hms, isAlias}], byYmd:{ymd:[...]} }
   * 只保留 24 个中文名与 7 个已知别名；未识别键记录在 ignored 中（不臆测）。
   */
  function jieQiTable(anchorInput) {
    const input = normalizeInput(anchorInput || { date: '2024-07-01' });
    const solar = solarOfWall(input.cst);
    const lunar = solar.getLunar();
    const raw = lunar.getJieQiTable() || {};
    const entries = [];
    const ignored = [];
    Object.keys(raw).forEach(function (key) {
      const s = raw[key];
      let name = null;
      let isAlias = false;
      if (JIEQI_NAMES.indexOf(key) >= 0) {
        name = key;
      } else if (JIEQI_ALIAS[key]) {
        name = JIEQI_ALIAS[key];
        isAlias = true;
      }
      if (!name) {
        ignored.push(key);
        return;
      }
      entries.push({
        name: name,
        rawKey: key,
        isAlias: isAlias,
        ymd: ymdOf(s.getYear(), s.getMonth(), s.getDay()),
        hms: hmsOf(s.getHour(), s.getMinute(), s.getSecond())
      });
    });
    entries.sort(function (a, b) {
      return (a.ymd + a.hms).localeCompare(b.ymd + b.hms);
    });
    const byYmd = {};
    entries.forEach(function (e) {
      (byYmd[e.ymd] = byYmd[e.ymd] || []).push(e);
    });
    return { entries: entries, byYmd: byYmd, ignored: ignored, total: entries.length };
  }

  const yearCache = {};

  /**
   * 某一公历年的 24 个节气（按时间升序）。
   * 合并两张窗口表后按年份过滤去重，并断言恰好 24 项——这是对「31 项窗口 + 别名」陷阱的正向校验。
   */
  function jieQiOfYear(year) {
    if (yearCache[year]) {
      return yearCache[year];
    }
    const prefix = String(year).padStart(4, '0');
    const tables = [
      jieQiTable({ date: prefix + '-01-15' }),
      jieQiTable({ date: prefix + '-07-15' })
    ];
    const seen = {};
    const list = [];
    tables.forEach(function (t) {
      t.entries.forEach(function (e) {
        if (e.ymd.slice(0, 4) !== prefix) {
          return;
        }
        const key = e.name + '@' + e.ymd;
        if (seen[key]) {
          return;
        }
        seen[key] = true;
        list.push({ name: e.name, ymd: e.ymd, hms: e.hms, at: e.ymd + ' ' + e.hms });
      });
    });
    list.sort(function (a, b) {
      return a.at.localeCompare(b.at);
    });
    if (list.length !== 24) {
      throw new Error('[calendar] ' + year + ' 年节气数量异常，期望 24，实际 ' + list.length);
    }
    yearCache[year] = list;
    return list;
  }

  // 当年某日是否为交节日；是则返回该节气（含精确时刻）
  function jieQiOnDay(ymd) {
    const year = Number(ymd.slice(0, 4));
    const hits = [];
    [year - 1, year, year + 1].forEach(function (y) {
      let list;
      try {
        list = jieQiOfYear(y);
      } catch (e) {
        return;
      }
      list.forEach(function (item) {
        if (item.ymd === ymd) {
          hits.push(item);
        }
      });
    });
    return hits;
  }

  /**
   * 某日 00:00（+08:00 墙上时间）所处的节气段名称。
   * 取「时刻 <= 当日 00:00:00」中最近的一个节气。
   */
  function jieQiSegmentAt(wall) {
    const ymd = ymdOf(wall.y, wall.m, wall.d);
    const anchor = ymd + ' ' + hmsOf(wall.h, wall.mi, wall.s);
    const year = wall.y;
    const pool = [];
    [year - 1, year, year + 1].forEach(function (y) {
      try {
        pool.push.apply(pool, jieQiOfYear(y));
      } catch (e) {
        // 年份超出库支持范围时忽略
      }
    });
    pool.sort(function (a, b) {
      return a.at.localeCompare(b.at);
    });
    let current = null;
    pool.forEach(function (item) {
      if (item.at <= anchor) {
        current = item;
      }
    });
    return current;
  }

  // 时刻级月柱（严格按节气交接）
  function monthPillarAt(wall) {
    const lunar = solarOfWall(wall).getLunar();
    return {
      ganZhi: lunar.getMonthInGanZhiExact(),
      gan: lunar.getMonthGanExact(),
      zhi: lunar.getMonthZhiExact()
    };
  }

  /**
   * 单日历法信息（择日最小单元）。
   * @param {object} input {date, time?, tzOffset?} 或 {instant}
   */
  function dayInfo(input) {
    const norm = normalizeInput(input);
    const wall = norm.cst;
    const solar = solarOfWall(wall);
    const lunar = solar.getLunar();
    const ymd = norm.cstYmd;
    const warnings = norm.warnings.slice();

    const lunarMonthValue = lunar.getMonth(); // 闰月为负数
    const isLeapMonth = lunarMonthValue < 0;
    const lunarDateText = lunar.toString();

    // 干支年两口径
    const ganZhiYearLunarNewYear = lunar.getYearInGanZhi();
    const ganZhiYearLiChun = lunar.getYearInGanZhiExact();

    // 干支日两口径：subStart = 23:00 换日；midnight = 00:00 换日（择日按 midnight）
    const ganZhiDayZiChu = lunar.getDayInGanZhiExact();
    const ganZhiDayMidnight = lunar.getDayInGanZhiExact2();

    const month = monthPillarAt(wall);

    const onDayJieQi = jieQiOnDay(ymd);
    let jieQi = null;
    if (onDayJieQi.length > 0) {
      const first = onDayJieQi[0];
      const baseWall = {
        y: Number(first.ymd.slice(0, 4)),
        m: Number(first.ymd.slice(5, 7)),
        d: Number(first.ymd.slice(8, 10)),
        h: Number(first.hms.slice(0, 2)),
        mi: Number(first.hms.slice(3, 5)),
        s: Number(first.hms.slice(6, 8))
      };
      // 交节前后各取 1 分钟，与调用方传入的 reference 时刻无关
      const beforeNormalized = epochToWall(
        toEpochMs(baseWall, DEFAULT_TZ_OFFSET_MINUTES) - 60000,
        DEFAULT_TZ_OFFSET_MINUTES
      );
      const afterNormalized = epochToWall(
        toEpochMs(baseWall, DEFAULT_TZ_OFFSET_MINUTES) + 60000,
        DEFAULT_TZ_OFFSET_MINUTES
      );
      const monthBefore = monthPillarAt(beforeNormalized);
      const monthAfter = monthPillarAt(afterNormalized);
      jieQi = {
        name: first.name,
        onThisDay: true,
        at: first.at,
        monthPillarBefore: monthBefore.ganZhi,
        monthPillarAfter: monthAfter.ganZhi
      };
      if (monthAfter.ganZhi !== month.ganZhi) {
        warnings.push(
          '交节日：当日 ' + first.hms + ' ' + first.name + '，月柱由 ' + monthBefore.ganZhi
          + ' 变为 ' + monthAfter.ganZhi + '；本日按 00:00 口径取 ' + month.ganZhi
        );
      }
      if (onDayJieQi.length > 1) {
        warnings.push('当日存在多个交节记录（异常），仅采用最早一项：' + onDayJieQi.map(function (x) { return x.name; }).join('/'));
      }
    } else {
      const segment = jieQiSegmentAt(wall);
      jieQi = {
        name: segment ? segment.name : null,
        onThisDay: false,
        at: segment ? segment.at : null,
        monthPillarBefore: month.ganZhi,
        monthPillarAfter: month.ganZhi
      };
    }

    // 时辰：getTimes() 固定 13 项，显式区分早子（00:00）与晚子（23:00），不假设 12 项
    const times = (lunar.getTimes() || []).map(function (t, idx) {
      const ganZhi = t.getGanZhi();
      const zhi = t.getZhi ? t.getZhi() : ganZhi.slice(1);
      const start = t.getMinHm ? t.getMinHm() : null;
      const end = t.getMaxHm ? t.getMaxHm() : null;
      let ziKind = 'none';
      if (zhi === '子') {
        if (/^23:/.test(start || '')) {
          ziKind = 'late'; // 晚子：23:00–23:59，日柱按子初换日口径才属次日
        } else if (/^00:/.test(start || '')) {
          ziKind = 'early'; // 早子：00:00–00:59
        } else {
          ziKind = idx === 0 ? 'early' : 'late';
        }
      }
      return {
        index: idx,
        ganZhi: ganZhi,
        zhi: zhi,
        startTime: start,
        endTime: end,
        ziKind: ziKind
      };
    });

    const zodiac = {
      byLunarNewYear: lunar.getYearShengXiao(),
      byLiChun: lunar.getYearShengXiaoByLiChun(),
      exact: lunar.getYearShengXiaoExact(),
      canonical: 'liChun'
    };

    const clash = {
      zhi: lunar.getDayChong(),
      gan: lunar.getDayChongGan ? lunar.getDayChongGan() : null,
      desc: lunar.getDayChongDesc(),
      shengXiao: lunar.getDayChongShengXiao ? lunar.getDayChongShengXiao() : null
    };

    return {
      // 时刻与时区
      timezone: 'Asia/Shanghai ' + offsetLabel(norm.tzOffsetMinutes),
      tzOffsetMinutes: norm.tzOffsetMinutes,
      inputOffsetLabel: norm.sourceOffsetLabel,
      epochMs: norm.epochMs,
      cstWall: ymd + ' ' + norm.cstHms,
      // 公历 / 农历
      solarDate: ymd,
      solarTime: norm.cstHms,
      solarYear: wall.y,
      lunarDate: lunarDateText,
      lunarYear: lunar.getYear(),
      lunarMonth: Math.abs(lunarMonthValue),
      lunarDay: lunar.getDay(),
      lunarMonthName: lunar.getMonthInChinese() + '月', // 闰月时该值已含「闰」字，禁止再拼一次
      lunarDayName: lunar.getDayInChinese(),
      isLeapMonth: isLeapMonth,
      // 干支
      ganzhiYear: ganZhiYearLiChun,
      ganzhiYearCalibers: {
        liChun: ganZhiYearLiChun,
        lunarNewYear: ganZhiYearLunarNewYear,
        canonical: 'liChun'
      },
      ganzhiMonth: month.ganZhi,
      ganzhiMonthZhi: month.zhi,
      ganzhiDay: ganZhiDayMidnight,
      ganzhiDayCalibers: {
        midnight: ganZhiDayMidnight,
        ziChu: ganZhiDayZiChu,
        canonical: 'midnight'
      },
      // 节气
      jieQi: jieQi,
      // 生肖 / 冲煞 / 建除
      zodiac: zodiac,
      clash: clash,
      shaDirection: lunar.getDaySha(),
      jianChu: lunar.getZhiXing(),
      // 时辰
      times: times,
      warnings: warnings
    };
  }

  /**
   * 区间遍历（含首尾），逐日输出 dayInfo。
   * 日期推进使用 Solar.next(1)，不做 Date 运算，避免时区与 DST 干扰。
   */
  function rangeDays(startDate, endDate, opts) {
    const options = opts || {};
    const start = parseYmd(startDate);
    const end = parseYmd(endDate);
    const startKey = start.y * 10000 + start.m * 100 + start.d;
    const endKey = end.y * 10000 + end.m * 100 + end.d;
    if (startKey > endKey) {
      throw new Error('[calendar] 区间非法：起始日晚于结束日 ' + startDate + ' > ' + endDate);
    }
    const L = ensureLib();
    const out = [];
    let cursor = L.Solar.fromYmd(start.y, start.m, start.d);
    let guard = 0;
    const limit = options.maxDays || 4000;
    while (guard < limit) {
      const ymd = ymdOf(cursor.getYear(), cursor.getMonth(), cursor.getDay());
      out.push(ymd);
      const key = cursor.getYear() * 10000 + cursor.getMonth() * 100 + cursor.getDay();
      if (key >= endKey) {
        break;
      }
      cursor = cursor.next(1);
      guard += 1;
    }
    if (guard >= limit) {
      throw new Error('[calendar] 区间超过上限 ' + limit + ' 天，请缩小范围');
    }
    return out.map(function (ymd) {
      return dayInfo({ date: ymd, time: options.time || '00:00', tzOffset: options.tzOffset });
    });
  }

  // 供 rules/engine 层判断规则条件是否可用（哪些维度本层保证提供）
  const PROVIDED_FIELDS = [
    'solarDate', 'solarYear', 'lunarYear', 'lunarMonth', 'lunarDay', 'lunarMonthName', 'isLeapMonth',
    'ganzhiYear', 'ganzhiYearCalibers', 'ganzhiMonth', 'ganzhiMonthZhi', 'ganzhiDay', 'ganzhiDayCalibers',
    'jieQi', 'zodiac', 'clash', 'shaDirection', 'jianChu', 'times'
  ];

  const API = {
    VERSION: VERSION,
    CALCULATION_VERSION: CALCULATION_VERSION,
    DEFAULT_TZ_OFFSET_MINUTES: DEFAULT_TZ_OFFSET_MINUTES,
    JIEQI_NAMES: JIEQI_NAMES,
    JIEQI_ALIAS: JIEQI_ALIAS,
    PROVIDED_FIELDS: PROVIDED_FIELDS,
    attach: attach,
    isReady: function () {
      return !!lib;
    },
    parseOffset: parseOffset,
    offsetLabel: offsetLabel,
    toEpochMs: toEpochMs,
    epochToWall: epochToWall,
    normalizeInput: normalizeInput,
    jieQiTable: jieQiTable,
    jieQiOfYear: jieQiOfYear,
    jieQiOnDay: jieQiOnDay,
    jieQiSegmentAt: jieQiSegmentAt,
    monthPillarAt: monthPillarAt,
    dayInfo: dayInfo,
    rangeDays: rangeDays
  };

  return API;
});
