// assets/js/bazi-engine.js
// 四柱排盘（浏览器版）。逐条对齐 packages/core/lib/src/engine/bazi/bazi_engine.dart：
//   - 年月柱：节气定月（lunar getYearInGanZhiExact / getMonthInGanZhiExact）
//   - 日柱：ziStart 用 getDayInGanZhiExact，midnight 用 getDayInGanZhiExact2
//   - 时柱：时支按两小时一段，时干用五鼠遁
//   - 真太阳时：先扣历史夏令时，再叠加经度差与均时差
// 依赖：wall.js、dst.js、solar-time.js、cities.js（顺序在前）、lunar vendor（懒加载后传入）。
(function (root) {
  'use strict';

  const Wall = root.XuanxueWall;
  const SolarTime = root.XuanxueSolarTime;
  const Cities = root.XuanxueCities;

  // 版本串口径统一：实际加载的 vendor 库为 lunar-1.7.8.js（见 lunar-loader.js 与文件头），
  // 此前标注 1.7.9 与实际依赖不一致，第二阶段按最小修正改为 1.7.8。仅字符串变更，算法无改动。
  const ENGINE_VERSION = '1.3.1+lunar.1.7.8';
  const SCHEMA_VERSION = 1;

  const GANS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
  const ZHIS = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
  const WU_XING_ORDER = ['木', '火', '土', '金', '水'];

  const GENERATES = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' };
  const CONTROLS = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' };

  const DEFAULT_CONFIG = {
    configSchemaVersion: 1,
    solarTimeMode: 'unset', // unset | on | off
    ziHourSchool: 'ziStart', // ziStart | midnight
    solarTimeFormula: 'longitudePlusEoT',
    longitudeSource: 'builtinCityTable', // builtinCityTable | manualInputOnly
    applyHistoricalDst: true,
    dstScope: 'ianaTimeZone',
    trueSolarTimeApplyToHourOnly: true,
    minuteRounding: 'round',
    earlyEraWarningYear: 1950,
    solarTimeDayBoundary: 'correctionApplied', // correctionApplied | byInputDate
    timeZoneFallback: null,
  };

  function normalizeConfig(partial) {
    const cfg = Object.assign({}, DEFAULT_CONFIG, partial || {});
    cfg.useTrueSolarTime = cfg.solarTimeMode === 'on';
    return cfg;
  }

  /** dst.js 不直接给 dstApplied，按 core 语义：夏令时偏移 > 0 即视为已应用。 */
  function dstAppliedOf(norm) {
    return norm.dst && norm.dst.dstOffsetMinutes > 0;
  }

  /** Dart double 的 toString：整数值补 `.0`（如 10.0、-127.0）。 */
  function dartDouble(v) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      return String(v);
    }
    return Number.isInteger(v) ? v.toFixed(1) : String(v);
  }

  function ganIndex(gan) {
    const i = GANS.indexOf(gan);
    if (i < 0) {
      throw new Error('非法天干: ' + gan);
    }
    return i;
  }

  function zhiIndex(zhi) {
    const i = ZHIS.indexOf(zhi);
    if (i < 0) {
      throw new Error('非法地支: ' + zhi);
    }
    return i;
  }

  function ganYinYang(gan) {
    return ganIndex(gan) % 2 === 0 ? '阳' : '阴';
  }

  function timeZhiOf(hour) {
    return ZHIS[Math.floor(((hour + 1) % 24) / 2)];
  }

  /** 五鼠遁：日干 + 时支 → 时干。 */
  function timeGan(dayGan, tz) {
    return GANS[((ganIndex(dayGan) % 5) * 2 + zhiIndex(tz)) % 10];
  }

  /** 十神：以 dayGan 为日主，判定与 targetGan 的关系（同 core 自实现口径）。 */
  function shiShen(dayGan, targetGan, lunar) {
    const WX_GAN = lunar.LunarUtil.WU_XING_GAN;
    const dm = WX_GAN[dayGan];
    const tg = WX_GAN[targetGan];
    const samePolarity = (ganIndex(dayGan) % 2) === (ganIndex(targetGan) % 2);
    if (dm === tg) {
      return samePolarity ? '比肩' : '劫财';
    }
    if (GENERATES[dm] === tg) {
      return samePolarity ? '食神' : '伤官';
    }
    if (CONTROLS[dm] === tg) {
      return samePolarity ? '偏财' : '正财';
    }
    if (CONTROLS[tg] === dm) {
      return samePolarity ? '七杀' : '正官';
    }
    if (GENERATES[tg] === dm) {
      return samePolarity ? '偏印' : '正印';
    }
    throw new Error('无法判定十神: ' + dayGan + ' -> ' + targetGan);
  }

  function buildPillar(ganZhi, dayGan, isDayPillar, lunar) {
    const gan = ganZhi.slice(0, 1);
    const zhi = ganZhi.slice(1, 2);
    const hidden = lunar.LunarUtil.ZHI_HIDE_GAN[zhi] || [];
    return {
      gan,
      zhi,
      ganZhi,
      ganWuXing: lunar.LunarUtil.WU_XING_GAN[gan],
      zhiWuXing: lunar.LunarUtil.WU_XING_ZHI[zhi],
      shiShen: isDayPillar ? '日主' : shiShen(dayGan, gan, lunar),
      hideGan: hidden.slice(),
      hideShiShen: hidden.map((g) => shiShen(dayGan, g, lunar)),
      naYin: lunar.LunarUtil.NAYIN[ganZhi],
    };
  }

  function resolveTimeZoneId(input, config) {
    if (input.timeZone && String(input.timeZone).trim() !== '') {
      return String(input.timeZone).trim();
    }
    const fromCity = Cities.timeZoneOf(input.cityId);
    if (fromCity) {
      return fromCity;
    }
    if (config.timeZoneFallback && String(config.timeZoneFallback).trim() !== '') {
      return String(config.timeZoneFallback).trim();
    }
    throw new Error('无法解析时区 "' + (input.timeZone || '') + '"，且未配置兜底时区。');
  }

  function resolveLongitude(input, config) {
    if (config.longitudeSource === 'manualInputOnly') {
      return input.longitude;
    }
    const city = Cities.byId(input.cityId);
    if (city) {
      return city.longitude;
    }
    return input.longitude === undefined ? null : input.longitude;
  }

  function lunarToSolarInput(input, lunar) {
    // 与 core 一致：优先 lunarRaw；未显式给出时用 year/month/day 作为农历事实，
    // isLeapMonth 时月份取负数（lunar-javascript 用负月表示闰月）。
    const raw = input.lunarRaw || {
      year: input.year,
      lunarMonthNumber: input.isLeapMonth ? -input.month : input.month,
      day: input.day,
    };
    const l = lunar.Lunar.fromYmdHms(raw.year, raw.lunarMonthNumber, raw.day, input.hour, input.minute, input.second || 0);
    const s = l.getSolar();
    return Object.assign({}, input, {
      calendar: 'solar',
      year: s.getYear(),
      month: s.getMonth(),
      day: s.getDay(),
      hourKnown: raw.hourKnown !== false && input.hourKnown !== false,
    });
  }

  function countWuXing(pillars) {
    const count = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 };
    for (const p of [pillars.year, pillars.month, pillars.day, pillars.hour]) {
      if (!p) {
        continue;
      }
      count[p.ganWuXing] = (count[p.ganWuXing] || 0) + 1;
      count[p.zhiWuXing] = (count[p.zhiWuXing] || 0) + 1;
    }
    return count;
  }

  function buildCertainty(config, input, norm) {
    const order = ['high', 'medium', 'low'];
    let idx = 0;
    const downgrade = () => {
      idx = Math.min(idx + 1, order.length - 1);
    };
    const reasons = [];

    if (!input.hourKnown) {
      downgrade();
      downgrade();
      reasons.push('时辰未知：时柱缺失，相关维度已省略。');
    }
    if (config.solarTimeMode === 'unset') {
      downgrade();
      reasons.push('尚未确认是否使用真太阳时：本次按未启用计算，已下调置信度。');
    }
    if (norm.dst.inGap || norm.dst.ambiguous) {
      downgrade();
      reasons.push(
        norm.dst.inGap
          ? '出生时刻落在夏令时空档区间，时间存在不确定性。'
          : '出生时刻落在夏令时重叠区间，时间存在歧义。'
      );
    }
    if (input.year < config.earlyEraWarningYear) {
      downgrade();
      reasons.push('出生年份较早（早于 ' + config.earlyEraWarningYear + ' 年），历史时区信息请核对。');
    }
    if (dstAppliedOf(norm) && config.applyHistoricalDst) {
      reasons.push(
        '出生时刻处于 ' + input.timeZone + ' 历史夏令时区间，已扣减 ' + norm.dst.dstOffsetMinutes + ' 分钟。'
      );
    }
    if (config.useTrueSolarTime && norm.longitudeCorrectionMinutes === 0) {
      reasons.push('真太阳时已启用但未获得有效经度，未做经度校正。');
    }

    return {
      level: order[idx],
      reasons,
      hourReliable: !!input.hourKnown && !norm.uncertain,
    };
  }

  function solarNote(config, norm, rawInputWall, dstAppliedByConfig, dayBoundaryByInputDate) {
    if (!config.useTrueSolarTime) {
      if (dstAppliedByConfig) {
        return '已按出生地时区扣减历史夏令时 ' + norm.dst.dstOffsetMinutes + ' 分钟';
      }
      if (dstAppliedOf(norm)) {
        return '检测到出生时刻处于夏令时区间，但按配置未扣减历史夏令时，按出生地墙钟时间排盘';
      }
      if (config.solarTimeMode === 'unset') {
        return '尚未确认真太阳时，本次按未启用计算，未做任何时差校正';
      }
      return '未启用真太阳时，未做任何时差校正，按出生地标准时排盘';
    }
    if (norm.uncertain) {
      return '真太阳时校正存在不确定性，详见 notices';
    }
    const a = Wall.parts(rawInputWall);
    const b = Wall.parts(norm.solarLocal);
    const crossed = a.year !== b.year || a.month !== b.month || a.day !== b.day;
    const boundaryNote = dayBoundaryByInputDate ? '；日界按输入日期判定，日柱未随校正位移' : '';
    return '经度与均时差校正后 ' + (crossed ? '跨日' : '未跨日') +
      '，校正合计 ' + dartDouble(norm.totalCorrectionMinutes) + ' 分钟' + boundaryNote;
  }

  /**
   * 计算四柱。
   * @param {object} input 见 README：calendar/year/month/day/hour/minute/hourKnown/cityId/timeZone/gender
   * @param {object} config 见 normalizeConfig
   * @param {object} lunar vendor 模块（{Solar, Lunar, LunarUtil}）
   */
  function compute(inputIn, configIn, lunar) {
    const config = normalizeConfig(configIn);
    const input = Object.assign(
      { calendar: 'solar', hourKnown: true, second: 0 },
      inputIn || {}
    );
    input.timeZone = resolveTimeZoneId(input, config);

    const solarInput = input.calendar === 'lunar' ? lunarToSolarInput(input, lunar) : input;
    solarInput.timeZone = input.timeZone;

    // 农历换算后要重新校验一次 DST（与 core 一致：用换算后的公历时刻探测）。
    const probe = root.XuanxueDst.resolve(input.timeZone, {
      year: solarInput.year,
      month: solarInput.month,
      day: solarInput.day,
      hour: solarInput.hour,
      minute: solarInput.minute,
      second: solarInput.second || 0,
    });
    if (!probe.resolved) {
      throw new Error('无法解析时区 "' + input.timeZone + '"。');
    }

    const longitude = resolveLongitude(input, config);
    const norm = SolarTime.normalize(solarInput, config, longitude);

    const chartWall = norm.chartLocal;
    const ymWall = config.trueSolarTimeApplyToHourOnly ? norm.standardLocal : chartWall;

    const pYM = Wall.parts(ymWall);
    const pChart = Wall.parts(chartWall);

    const lunarYM = lunar.Solar.fromYmdHms(pYM.year, pYM.month, pYM.day, pYM.hour, pYM.minute, 0).getLunar();
    const lunarChart = lunar.Solar.fromYmdHms(pChart.year, pChart.month, pChart.day, pChart.hour, pChart.minute, 0).getLunar();

    const yearGz = lunarYM.getYearInGanZhiExact();
    const monthGz = lunarYM.getMonthInGanZhiExact();

    const dayBoundaryByInputDate = config.solarTimeDayBoundary === 'byInputDate';
    const rawInputWall = Wall.fromParts(
      solarInput.year,
      solarInput.month,
      solarInput.day,
      solarInput.hour,
      solarInput.minute,
      solarInput.second || 0
    );
    const lunarDay = dayBoundaryByInputDate
      ? lunar.Solar.fromYmdHms(
          solarInput.year,
          solarInput.month,
          solarInput.day,
          solarInput.hour,
          solarInput.minute,
          0
        ).getLunar()
      : lunarChart;

    const dayGz = config.ziHourSchool === 'ziStart'
      ? lunarDay.getDayInGanZhiExact()
      : lunarDay.getDayInGanZhiExact2();

    const dayGan = dayGz.slice(0, 1);
    const tz = timeZhiOf(pChart.hour);
    const tg = timeGan(dayGan, tz);

    const pillars = {
      year: buildPillar(yearGz, dayGan, false, lunar),
      month: buildPillar(monthGz, dayGan, false, lunar),
      day: buildPillar(dayGz, dayGan, true, lunar),
      hour: solarInput.hourKnown ? buildPillar(tg + tz, dayGan, false, lunar) : null,
    };

    const wuXingCount = countWuXing(pillars);
    const certainty = buildCertainty(config, solarInput, norm);

    const dateChanged =
      solarInput.year !== pChart.year || solarInput.month !== pChart.month || solarInput.day !== pChart.day;
    const chartDateText = Wall.dateText(chartWall);
    const inputDateText = Wall.dateText(rawInputWall);
    const notices = norm.notices.slice();
    if (config.useTrueSolarTime && dateChanged) {
      notices.push(
        dayBoundaryByInputDate
          ? '真太阳时校正后时刻已到 ' + chartDateText + '，但配置为按输入日期判日界，日柱取输入日期（' +
              inputDateText + '）的日柱，时辰仍按校正后时刻。'
          : '真太阳时校正后日期变为 ' + chartDateText + '，四柱按该日计算。'
      );
    }
    if (!config.useTrueSolarTime && dayBoundaryByInputDate && dateChanged) {
      notices.push('已按出生地时区扣减历史夏令时后跨至 ' + chartDateText + '，但配置为按输入日期判日界，日柱取输入日期的日柱。');
    }
    for (const r of certainty.reasons) {
      notices.push(r);
    }

    let dstAdjustment;
    if (!config.applyHistoricalDst || config.dstScope !== 'ianaTimeZone') {
      dstAdjustment = { applied: false, reason: 'DISABLED_BY_CONFIG' };
    } else if (dstAppliedOf(norm)) {
      dstAdjustment = { applied: true, reason: 'APPLIED' };
    } else if (!norm.dst.resolved) {
      dstAdjustment = { applied: false, reason: 'UNRESOLVED' };
    } else {
      dstAdjustment = { applied: false, reason: 'NOT_IN_DST_RANGE' };
    }

    const dstAppliedByConfig = dstAppliedOf(norm) && config.applyHistoricalDst;
    const finalOffsetMinutes = norm.dst.offsetMinutes - (dstAppliedByConfig ? norm.dst.dstOffsetMinutes : 0);

    const solarTime = {
      inputLocal: Wall.isoWithOffset(rawInputWall, norm.dst.offsetMinutes),
      effectiveMode: config.useTrueSolarTime ? 'on' : 'off',
      dstApplied: dstAppliedByConfig,
      dstOffsetMinutes: dstAppliedByConfig ? norm.dst.dstOffsetMinutes : 0,
      dstZoneAbbreviation: norm.dst.abbreviation || null,
      longitudeCorrectionMinutes: norm.longitudeCorrectionMinutes,
      equationOfTimeMinutes: norm.equationOfTimeMinutes,
      totalCorrectionMinutes: norm.totalCorrectionMinutes,
      finalLocal: Wall.isoWithOffset(chartWall, finalOffsetMinutes),
      crossedDay:
        solarInput.day !== pChart.day || solarInput.month !== pChart.month || solarInput.year !== pChart.year,
      crossedMonth: solarInput.month !== pChart.month,
      crossedYear: solarInput.year !== pChart.year,
      applyToHourOnly: config.trueSolarTimeApplyToHourOnly,
      uncertain: norm.uncertain,
      note: solarNote(config, norm, rawInputWall, dstAppliedByConfig, dayBoundaryByInputDate),
      notices: norm.notices.slice(),
    };

    return {
      schemaVersion: SCHEMA_VERSION,
      engineVersion: ENGINE_VERSION,
      input,
      config,
      configFingerprint: fingerprint(config),
      dstAdjustment,
      solarTime,
      pillars,
      dayMaster: {
        gan: dayGan,
        wuXing: lunar.LunarUtil.WU_XING_GAN[dayGan],
        yinYang: ganYinYang(dayGan),
      },
      wuXingCount,
      certainty,
      notices,
    };
  }

  /** 配置指纹（8 位十六进制），与 Dart 侧 fingerprint 算法不同但同样用于排查定位。 */
  function fingerprint(config) {
    const raw = [
      config.configSchemaVersion,
      config.solarTimeMode,
      config.ziHourSchool,
      config.solarTimeFormula,
      config.longitudeSource,
      config.applyHistoricalDst ? 1 : 0,
      config.dstScope,
      config.trueSolarTimeApplyToHourOnly ? 1 : 0,
      config.minuteRounding,
      config.solarTimeDayBoundary,
    ].join('|');
    let h1 = 0x811c9dc5;
    for (let i = 0; i < raw.length; i++) {
      h1 ^= raw.charCodeAt(i);
      h1 = (h1 * 0x01000193) >>> 0;
    }
    return h1.toString(16).padStart(8, '0');
  }

  const api = {
    ENGINE_VERSION,
    SCHEMA_VERSION,
    DEFAULT_CONFIG,
    WU_XING_ORDER,
    GANS,
    ZHIS,
    normalizeConfig,
    compute,
    shiShen,
    timeZhiOf,
    timeGan,
    ganYinYang,
    fingerprint,
  };
  root.XuanxueBazi = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
