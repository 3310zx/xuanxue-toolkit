// assets/js/solar-time.js
// 时间归一化：先扣历史夏令时得标准时，再叠加经度差 + 均时差得真太阳时。
// 口径与 packages/core/lib/src/engine/solar_time/time_normalizer.dart 一致（顺序不可颠倒）。
(function (root) {
  'use strict';

  const Wall = root.XuanxueWall;
  const Dst = root.XuanxueDst;

  const ZHI_HOURS = 12;

  /** 经度校正：每偏离 120°E 一度 = 4 分钟。 */
  function longitudeCorrectionMinutes(longitude) {
    return (longitude - 120.0) * 4.0;
  }

  /** 均时差（分钟），公式与 equation_of_time.dart 一致。 */
  function equationOfTimeMinutes(year, month, day) {
    const dayOfYear = Math.round((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / 86400000) + 1;
    const b = (2 * Math.PI * (dayOfYear - 81)) / 365;
    return 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  }

  function round3(v) {
    return Number.parseFloat(v.toFixed(3));
  }

  /** Dart 的 roundToDouble 为四舍五入（.5 远离零），此处对齐。 */
  function dartRound(v) {
    return v < 0 ? -Math.round(-v) : Math.round(v);
  }

  function pad2(v) {
    return String(v).padStart(2, '0');
  }

  function fmtWall(ms) {
    const p = Wall.parts(ms);
    return p.year + '-' + pad2(p.month) + '-' + pad2(p.day) + ' ' + pad2(p.hour) + ':' + pad2(p.minute);
  }

  /**
   * @param {{year,month,day,hour,minute,second,hourKnown,timeZone}} solarInput 已转公历的输入
   * @param {object} config 见 bazi-engine.js 的 normalizeConfig
   * @param {number|null} effectiveLongitude
   */
  function normalize(solarInput, config, effectiveLongitude) {
    const notices = [];
    const wallMs = Wall.fromParts(
      solarInput.year,
      solarInput.month,
      solarInput.day,
      solarInput.hour,
      solarInput.minute,
      solarInput.second || 0
    );

    const dst = Dst.resolve(solarInput.timeZone, {
      year: solarInput.year,
      month: solarInput.month,
      day: solarInput.day,
      hour: solarInput.hour,
      minute: solarInput.minute,
      second: solarInput.second || 0,
    });

    const applyDst = config.applyHistoricalDst && config.dstScope === 'ianaTimeZone';
    const dstMinutes = applyDst ? dst.dstOffsetMinutes : 0;

    if (dst.inGap) {
      notices.push(
        '出生时刻 ' + fmtWall(wallMs) + ' 位于 ' + solarInput.timeZone +
          ' 当年夏令时跳变的空档区间（该墙钟时刻不存在），已按夏令时侧顺延解释，请与当事人核对。'
      );
    }
    if (dst.ambiguous) {
      notices.push(
        '出生时刻 ' + fmtWall(wallMs) + ' 位于 ' + solarInput.timeZone +
          ' 夏令时回拨的重叠区间（同一墙钟时刻出现两次），已取较早一次（夏令时侧），请核对。'
      );
    }
    if (dst.dstApplied && applyDst) {
      notices.push(
        '已扣减历史夏令时 ' + dst.dstOffsetMinutes + ' 分钟（' + dst.abbreviation +
          '，出生地时区 ' + solarInput.timeZone + '）。'
      );
    }
    if (dst.dstApplied && !applyDst) {
      notices.push('检测到出生时刻处于夏令时，但按配置未扣减（仅内部对照用）。');
    }
    if (solarInput.year < config.earlyEraWarningYear) {
      notices.push(
        '出生年份早于 ' + config.earlyEraWarningYear +
          ' 年，该年代部分地区实行过夏令时，已按出生地 IANA 时区判定，建议核对出生地。'
      );
    }

    const standardLocal = Wall.addMinutes(wallMs, -dstMinutes);

    let deltaLon = 0;
    let eot = 0;
    if (config.useTrueSolarTime) {
      if (effectiveLongitude !== null && effectiveLongitude !== undefined) {
        deltaLon = longitudeCorrectionMinutes(effectiveLongitude);
      } else {
        notices.push('未提供出生地经度，真太阳时仅作零经度差处理，请补充出生城市。');
      }
      if (config.solarTimeFormula === 'longitudePlusEoT') {
        const p = Wall.parts(standardLocal);
        eot = equationOfTimeMinutes(p.year, p.month, p.day);
      }
    }

    const rawTotal = deltaLon + eot;
    const total = config.minuteRounding === 'round' ? dartRound(rawTotal) : Math.trunc(rawTotal);

    const solarLocal = config.useTrueSolarTime ? Wall.addMinutes(standardLocal, total) : standardLocal;

    const longitudeMissing = config.useTrueSolarTime && (effectiveLongitude === null || effectiveLongitude === undefined);
    const uncertain = dst.inGap || dst.ambiguous || longitudeMissing || !dst.resolved;

    return {
      standardLocal,
      solarLocal,
      dst,
      useTrueSolarTime: config.useTrueSolarTime,
      longitudeCorrectionMinutes: round3(deltaLon),
      equationOfTimeMinutes: round3(eot),
      totalCorrectionMinutes: round3(total),
      uncertain,
      notices,
      chartLocal: config.useTrueSolarTime ? solarLocal : standardLocal,
    };
  }

  const api = {
    normalize,
    longitudeCorrectionMinutes,
    equationOfTimeMinutes,
    ZHI_HOURS,
  };
  root.XuanxueSolarTime = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
