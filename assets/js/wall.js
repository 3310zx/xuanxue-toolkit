// assets/js/wall.js
// "墙钟时间"工具：用一个 naive 毫秒数表示本地墙钟（Date.UTC(组件)），
// 避免浏览器本地时区影响计算。与 Dart 侧 DateTime(y,m,d,...) 的语义等价。
(function (root) {
  'use strict';

  const MIN_MS = 60000;

  /** 由年月日时分秒构造墙钟毫秒（按 UTC 解释，不含任何时区偏移）。 */
  function fromParts(year, month, day, hour, minute, second) {
    const ms = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0);
    // 兼容 0-99 年（setUTCFullYear 不会把 90 解释成 1990）
    if (year >= 0 && year < 100) {
      const d = new Date(ms);
      d.setUTCFullYear(year);
      return d.getTime();
    }
    return ms;
  }

  function parts(ms) {
    const d = new Date(ms);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(),
    };
  }

  function addMinutes(ms, minutes) {
    return ms + Math.trunc(minutes) * MIN_MS;
  }

  function pad2(v) {
    return String(v).padStart(2, '0');
  }

  /** 形如 1990-12-15T23:30:00+08:00，与 Dart 侧 _isoWithOffset 一致。 */
  function isoWithOffset(ms, offsetMinutes) {
    const p = parts(ms);
    const sign = offsetMinutes < 0 ? '-' : '+';
    const abs = Math.abs(offsetMinutes);
    return (
      p.year + '-' + pad2(p.month) + '-' + pad2(p.day) +
      'T' + pad2(p.hour) + ':' + pad2(p.minute) + ':' + pad2(p.second) +
      sign + pad2(Math.floor(abs / 60)) + ':' + pad2(abs % 60)
    );
  }

  /** 形如 1990-12-15。 */
  function dateText(ms) {
    const p = parts(ms);
    return p.year + '-' + pad2(p.month) + '-' + pad2(p.day);
  }

  /** 形如 23:30。 */
  function timeText(ms) {
    const p = parts(ms);
    return pad2(p.hour) + ':' + pad2(p.minute);
  }

  const api = { fromParts, parts, addMinutes, isoWithOffset, dateText, timeText, pad2 };
  root.XuanxueWall = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
