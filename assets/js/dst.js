// assets/js/dst.js
// 历史夏令时判定。
// 口径与 packages/core/lib/src/engine/dst/dst_resolver.dart 完全一致：
//   1. 以"墙钟时间当作 UTC"得到 naive 时刻；
//   2. 在 naive ±48h 内每 6 小时采样真实偏移，得到候选集合；
//   3. 额外采样当年 1 月 15 日 12:00 与 7 月 15 日 12:00 UTC，集合最小值视为标准时偏移；
//   4. 候选偏移反算 instant 后自洽者即为解：无解 = 空档（gap），多解 = 重叠（ambiguous，取较晚偏移即夏令时侧）；
//   5. dstOffset = 生效偏移 - 标准偏移（负数归零）。
//
// 浏览器侧用 Intl 时区数据库替代 Dart 的 tzdata；两者都源自 IANA 规则。
(function (root) {
  'use strict';

  const MIN_MS = 60000;
  const HOUR_MS = 3600000;

  /** 某 IANA 时区在给定时区瞬间的 UTC 偏移（分钟，东为正）。 */
  function offsetMinutesAt(timeZone, epochMs) {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts = dtf.formatToParts(new Date(epochMs));
    const box = {};
    for (const p of parts) {
      if (p.type !== 'literal') {
        box[p.type] = p.value;
      }
    }
    const asUTC = Date.UTC(
      Number(box.year),
      Number(box.month) - 1,
      Number(box.day),
      Number(box.hour) % 24,
      Number(box.minute),
      Number(box.second)
    );
    return Math.round((asUTC - Math.floor(epochMs / 1000) * 1000) / MIN_MS);
  }

  function abbreviationAt(timeZone, epochMs) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        timeZoneName: 'short',
      }).formatToParts(new Date(epochMs));
      for (const p of parts) {
        if (p.type === 'timeZoneName') {
          return p.value;
        }
      }
    } catch (e) {
      /* 忽略：缩写仅用于展示 */
    }
    return '';
  }

  function isSupported(timeZone) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date(0));
      return true;
    } catch (e) {
      return false;
    }
  }

  const unresolved = Object.freeze({
    resolved: false,
    offsetMinutes: 0,
    standardOffsetMinutes: 0,
    dstOffsetMinutes: 0,
    abbreviation: '',
    inGap: false,
    ambiguous: false,
  });

  /**
   * @param {string} timeZone IANA 时区 id
   * @param {{year:number,month:number,day:number,hour:number,minute:number,second?:number}} wall
   */
  function resolve(timeZone, wall) {
    if (!timeZone || !isSupported(timeZone)) {
      return unresolved;
    }
    const naive = Date.UTC(
      wall.year,
      wall.month - 1,
      wall.day,
      wall.hour,
      wall.minute,
      wall.second || 0
    );

    const candidates = new Set();
    for (let dh = -48; dh <= 48; dh += 6) {
      candidates.add(offsetMinutesAt(timeZone, naive + dh * HOUR_MS));
    }
    const baseline = new Set(candidates);
    for (const probeMonth of [1, 7]) {
      baseline.add(
        offsetMinutesAt(timeZone, Date.UTC(wall.year, probeMonth - 1, 15, 12))
      );
    }

    const selfConsistent = [];
    for (const offset of candidates) {
      const instant = naive - offset * MIN_MS;
      if (offsetMinutesAt(timeZone, instant) === offset) {
        selfConsistent.push(offset);
      }
    }
    selfConsistent.sort((a, b) => a - b);

    const standardOffset = Math.min(...baseline);

    let effectiveOffset;
    let inGap = false;
    let ambiguous = false;
    if (selfConsistent.length === 0) {
      inGap = true;
      effectiveOffset = Math.max(...candidates);
    } else if (selfConsistent.length > 1) {
      ambiguous = true;
      effectiveOffset = selfConsistent[selfConsistent.length - 1];
    } else {
      effectiveOffset = selfConsistent[0];
    }

    const instant = naive - effectiveOffset * MIN_MS;
    const dstOffset = effectiveOffset > standardOffset ? effectiveOffset - standardOffset : 0;

    return {
      resolved: true,
      offsetMinutes: effectiveOffset,
      standardOffsetMinutes: standardOffset,
      dstOffsetMinutes: dstOffset,
      abbreviation: abbreviationAt(timeZone, instant),
      inGap,
      ambiguous,
    };
  }

  const api = { resolve, offsetMinutesAt, isSupported };
  root.XuanxueDst = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
