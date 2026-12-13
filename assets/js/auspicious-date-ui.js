/* assets/js/auspicious-date-ui.js
 * 择日助手（第三阶段）UI 层。
 *
 * 设计要点：
 * 1) 只消费引擎真实返回，不补造任何数据（分值为 null 就不显示分值，字段缺失就标注「引擎未返回」）；
 * 2) 渲染逻辑写成纯函数（输入数据对象，输出 HTML 字符串），浏览器与 Node 测试共用同一份实现；
 * 3) advisory 一律渲染在「可见层」（不放进任何 <details>），并显式声明不参与评分、不会排除该日期；
 * 4) caution / warning / info 三档在颜色、图标、文案前缀三处同时区分。
 *
 * 依赖（浏览器按顺序 defer 加载）：XuanxueAuspiciousCalendar / XuanxueAuspiciousRules / XuanxueAuspiciousEngine。
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.XuanxueAuspiciousDateUI = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (global) {
  'use strict';

  var UI_VERSION = 'auspicious-date-ui/0.1.0';
  var MAX_RANGE_DAYS = 366; // UI 单次查询上限（含首尾），比引擎 4000 天更保守
  // 引擎的冲煞方位冲突规则只认四正/四隅汉字方位，UI 先行拦截非法输入，避免出现「有框但引擎不用」的假交互。
  var DIRECTIONS = ['东', '南', '西', '北', '东北', '东南', '西北', '西南'];

  var TEXT = {
    ADVISORY_SCOPE: '仅作传统历法参考提示，不参与评分，也不会自动排除该日期。',
    INSUFFICIENT: '规则数据不足，当前结果仅供参考，尚不能形成可靠的综合择日判断。',
    SORT_NOTE: '按当前规则命中情况排列',
    SCORE_NOTE: '分值口径：50 + 50 ×（命中权重合计 ÷ 可评估权重合计），仅计入本事项可评估的评分规则。基线 50 只代表权重统计的起点，不是吉凶刻度中点，也不表示「中等吉利」或「刚刚及格」；分值仅用于同一次查询内的日期先后比较。',
    ZODIAC_NOTE: '已婚配条件可选：出生日期仅用于「日冲本人生肖」判断，取立春口径年支；不做八字匹配、不排四柱。',
    DIRECTION_NOTE: '出行方位仅对「出行」事项的「冲煞方位冲突」规则生效，只比对四正/四隅汉字方位，不做二十四山精算。',
    PRIVACY: '出生信息只在本次浏览器的内存中参与计算：不写入 localStorage、不进 URL、不上传、不写远程日志，刷新或关闭页面即失效。「最近查询」只在本机保存事项与日期区间，不含出生信息，可随时清除。'
  };

  var LEVEL_META = {
    warning: {
      cls: 'is-warning',
      prefix: '▲ 警示提示',
      label: '警示',
      legend: '警示：当前规则标记为需要优先关注的情形；同样不参与评分、也不会自动排除该日期。'
    },
    caution: {
      cls: 'is-caution',
      prefix: '● 注意提示',
      label: '注意',
      legend: '注意：当前规则给出的谨慎提示；不参与评分、也不会自动排除该日期。'
    },
    info: {
      cls: 'is-info',
      prefix: '○ 参考提示',
      label: '参考',
      legend: '参考：补充说明性质的传统历法提示；不参与评分、也不会自动排除该日期。'
    }
  };


  /* ---------------- 查询复现 / 本机历史 / 导出模型（纯函数，浏览器与 Node 测试共用） ---------------- */

  var HISTORY_KEY = 'xuanxue-auspicious-history-v1';
  var HISTORY_LIMIT = 8;
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var EVENT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
  // 权重档 id 只允许小写字母开头，避免把任意字符串塞进 select
  var PROFILE_ID_RE = /^[a-z][a-z0-9-]{0,31}$/;
  // 分享地址只认这三个键；出生日期等任何其他参数一律不解析、不回写。
  var SHARE_PARAMS = ['event', 'start', 'end', 'profile'];

  function isValidIsoDate(value) {
    if (typeof value !== 'string' || !DATE_RE.test(value)) {
      return false;
    }
    var y = parseInt(value.slice(0, 4), 10);
    var m = parseInt(value.slice(5, 7), 10);
    var d = parseInt(value.slice(8, 10), 10);
    if (m < 1 || m > 12 || d < 1 || d > 31) {
      return false;
    }
    var probe = new Date(y, m - 1, d);
    return probe.getFullYear() === y && probe.getMonth() === m - 1 && probe.getDate() === d;
  }

  function decodeParam(raw) {
    if (typeof raw !== 'string' || !raw) {
      return '';
    }
    var v = raw.replace(/\+/g, ' ');
    try {
      return decodeURIComponent(v);
    } catch (e) {
      return '';
    }
  }

  function parseShareQuery(search) {
    var out = { eventId: '', startDate: '', endDate: '', profileId: '' };
    var q = typeof search === 'string' ? search : '';
    if (q.charAt(0) === '?') {
      q = q.slice(1);
    }
    if (!q) {
      return out;
    }
    var map = {};
    q.split('&').forEach(function (pair) {
      if (!pair) {
        return;
      }
      var idx = pair.indexOf('=');
      var key = idx < 0 ? pair : pair.slice(0, idx);
      var val = idx < 0 ? '' : pair.slice(idx + 1);
      if (SHARE_PARAMS.indexOf(key) >= 0) {
        map[key] = val;
      }
    });
    var ev = decodeParam(map.event);
    if (EVENT_ID_RE.test(ev)) {
      out.eventId = ev;
    }
    var st = decodeParam(map.start);
    if (isValidIsoDate(st)) {
      out.startDate = st;
    }
    var en = decodeParam(map.end);
    if (isValidIsoDate(en)) {
      out.endDate = en;
    }
    var pf = decodeParam(map.profile);
    if (PROFILE_ID_RE.test(pf)) {
      out.profileId = pf;
    }
    return out;
  }

  function buildShareSearch(params) {
    params = params || {};
    var parts = [];
    if (EVENT_ID_RE.test(params.eventId || '')) {
      parts.push('event=' + encodeURIComponent(params.eventId));
    }
    if (isValidIsoDate(params.startDate || '')) {
      parts.push('start=' + encodeURIComponent(params.startDate));
    }
    if (isValidIsoDate(params.endDate || '')) {
      parts.push('end=' + encodeURIComponent(params.endDate));
    }
    if (params.profileId && PROFILE_ID_RE.test(params.profileId)) {
      parts.push('profile=' + encodeURIComponent(params.profileId));
    }
    return parts.length ? '?' + parts.join('&') : '';
  }

  function makeHistoryItem(params, at) {
    params = params || {};
    var ev = params.eventId || '';
    var st = params.startDate || '';
    var en = params.endDate || '';
    if (!EVENT_ID_RE.test(ev) || !isValidIsoDate(st) || !isValidIsoDate(en)) {
      return null;
    }
    // 只保留事项与日期区间：出生日期及任何其他输入都不接收、不写入。
    return { eventId: ev, startDate: st, endDate: en, at: typeof at === 'number' ? at : 0 };
  }

  function pushHistory(list, item, limit) {
    var cap = typeof limit === 'number' && limit > 0 ? limit : HISTORY_LIMIT;
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (raw) {
      var norm = makeHistoryItem(raw, raw && typeof raw.at === 'number' ? raw.at : 0);
      if (norm) {
        out.push(norm);
      }
    });
    if (!item) {
      return out.slice(0, cap);
    }
    out = out.filter(function (x) {
      return !(x.eventId === item.eventId && x.startDate === item.startDate && x.endDate === item.endDate);
    });
    out.unshift(item);
    return out.slice(0, cap);
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function formatStamp(date) {
    if (!(date instanceof Date) || isNaN(date.getTime())) {
      return '';
    }
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate()) +
      ' ' + pad2(date.getHours()) + ':' + pad2(date.getMinutes());
  }

  var EXPORT_ROW_LIMIT = 30;

  /**
   * 把引擎返回整理成导图用的极简模型。
   * 刻意不读取 birthDate 之类字段：导出物只含事项、区间与逐日结果。
   */
  function buildExportModel(result, meta) {
    meta = meta || {};
    var days = (result && result.results) || [];
    var rejected = (result && result.rejected) || [];
    var rows = days.slice(0, EXPORT_ROW_LIMIT).map(function (day) {
      var hits = ((day && day.matchedRules) || []).filter(function (r) {
        return r && r.effect !== 'advisory' && r.effect !== 'info';
      }).map(function (r) {
        return r.name || r.id || '';
      }).filter(function (x) {
        return !!x;
      });
      var score = fmtScore(day && day.score);
      return {
        date: (day && (day.solarDate || day.date)) || '',
        rankText: typeof (day && day.rank) === 'number' ? '第 ' + day.rank + ' 位' : '已排除',
        scoreText: score === null || score === undefined || score === '' ? '—' : String(score),
        hits: hits.join(' · ')
      };
    });
    var range = [meta.startDate || '', meta.endDate || ''].filter(function (x) {
      return !!x;
    }).join(' 至 ');
    return {
      title: '智能综合择日 · ' + (meta.eventName || (result && result.event && result.event.name) || '查询结果'),
      subtitle: range + ' · ' + days.length + ' 天参与排列、' + rejected.length + ' 天被排除',
      generatedAt: formatStamp(meta.generatedAt),
      fileTag: (meta.startDate || '') + '_' + (meta.endDate || ''),
      rows: rows,
      truncated: days.length > EXPORT_ROW_LIMIT ? days.length - EXPORT_ROW_LIMIT : 0,
      footnote: '分值 = 50 + 50 ×（命中权重合计 ÷ 可评估权重合计），只在本事项内比较先后，不代表吉凶程度；提示类规则不参与评分、也不会自动排除日期。',
      privacyNote: '本图由浏览器本机生成：只含事项、日期区间与逐日结果，不含出生信息，不上传。'
    };
  }

  function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight) {
    var line = '';
    for (var i = 0; i < text.length; i += 1) {
      var test = line + text.charAt(i);
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, y);
        y += lineHeight;
        line = text.charAt(i);
      } else {
        line = test;
      }
    }
    if (line) {
      ctx.fillText(line, x, y);
      y += lineHeight;
    }
    return y;
  }

  function drawExportCanvas(model, doc, scale) {
    if (!model || !doc || typeof doc.createElement !== 'function') {
      return null;
    }
    var ratio = typeof scale === 'number' && scale > 0 ? scale : 2;
    var W = 900;
    var pad = 48;
    var rowH = 58;
    var rows = model.rows || [];
    var H = 240 + rows.length * rowH + (model.truncated ? 34 : 0) + 130;
    var canvas = doc.createElement('canvas');
    canvas.width = Math.round(W * ratio);
    canvas.height = Math.round(H * ratio);
    var ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) {
      return null;
    }
    ctx.scale(ratio, ratio);
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FBF8F2';
    ctx.fillRect(0, 0, W, H);

    var font = '"PingFang SC", "Hiragino Sans GB", system-ui, -apple-system, sans-serif';
    var y = pad + 24;
    ctx.fillStyle = '#1F1B16';
    ctx.font = 'bold 26px ' + font;
    ctx.fillText(model.title, pad, y);

    y += 36;
    ctx.font = '15px ' + font;
    ctx.fillStyle = '#5C5347';
    ctx.fillText(model.subtitle, pad, y);

    if (model.generatedAt) {
      y += 24;
      ctx.fillStyle = '#8A8073';
      ctx.font = '13px ' + font;
      ctx.fillText('生成于 ' + model.generatedAt, pad, y);
    }

    y += 26;
    ctx.strokeStyle = '#E3D9C8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(W - pad, y);
    ctx.stroke();
    y += 30;

    rows.forEach(function (row) {
      ctx.fillStyle = '#1F1B16';
      ctx.font = 'bold 18px ' + font;
      ctx.fillText(row.date || '—', pad, y);
      ctx.fillStyle = '#5C5347';
      ctx.font = '14px ' + font;
      ctx.fillText(row.rankText + ' · 分值 ' + row.scoreText, pad + 150, y);
      if (row.hits) {
        ctx.fillStyle = '#8A8073';
        ctx.font = '12px ' + font;
        ctx.fillText(row.hits, pad + 320, y);
      }
      y += rowH;
    });

    if (model.truncated) {
      ctx.fillStyle = '#8A8073';
      ctx.font = '12px ' + font;
      ctx.fillText('另有 ' + model.truncated + ' 天未画入图片，请在页面查看完整结果。', pad, y);
      y += 34;
    }

    y += 14;
    ctx.fillStyle = '#6B6154';
    ctx.font = '12px ' + font;
    y = wrapCanvasText(ctx, model.footnote, pad, y, W - pad * 2, 20);
    y += 6;
    ctx.fillStyle = '#8A8073';
    y = wrapCanvasText(ctx, model.privacyNote, pad, y, W - pad * 2, 20);
    return canvas;
  }

  var COVERAGE_LABEL = { full: '完整', partial: '部分', none: '无' };

  // 下拉选项的后缀状态词：短语化，避免把后台配置字段直出给用户。
  var COVERAGE_TAG = { full: '完整规则', partial: '部分规则', none: '暂未开放' };

  // 选中「部分 / 无覆盖」事项时才出现的轻量提示条文案（覆盖说明本身仍来自事项配置）。
  var COVERAGE_TIP = {
    partial: '该事项规则覆盖不完整：结论只反映已覆盖的维度，未覆盖维度既不计入分子也不计入分母。',
    none: '该事项暂无可用规则：查询会直接返回「规则数据不足」，既不生成分值也不排序。'
  };


  var CONFIG_ERROR_PREFIX = '配置加载失败：';

  // 配置读取失败与用户输入校验失败必须使用不同状态，避免把配置故障误导为填写错误。
  function configError(message) {
    var error = new Error(message);
    error.isConfigError = true;
    return error;
  }

  function isConfigError(error) {
    return !!(error && error.isConfigError === true);
  }

  function describeConfigError(error) {
    return CONFIG_ERROR_PREFIX + (error && error.message ? error.message : '未知错误');
  }

  var SOURCE_LABEL = {
    traceable: '已核验可追溯',
    pending: '待核验（来源尚不可追溯）',
    non_traceable: '不可追溯'
  };

  /* ---------------- 基础工具 ---------------- */

  function esc(value) {
    if (value === null || value === undefined) {
      return '';
    }
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtScore(score) {
    return typeof score === 'number' && isFinite(score) ? score.toFixed(1) : null;
  }

  function sourceLabel(status) {
    return SOURCE_LABEL[status] || (status ? String(status) : '未标注');
  }

  function coverageLabel(coverage) {
    return COVERAGE_LABEL[coverage] || (coverage ? String(coverage) : '未标注');
  }

  function ymdToUTC(text) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text == null ? '' : text));
    if (!m) {
      return null;
    }
    var y = Number(m[1]);
    var mo = Number(m[2]);
    var d = Number(m[3]);
    var t = Date.UTC(y, mo - 1, d);
    var dt = new Date(t);
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
      return null;
    }
    return t;
  }

  function diffDays(start, end) {
    var s = ymdToUTC(start);
    var e = ymdToUTC(end);
    if (s === null || e === null) {
      return null;
    }
    return Math.round((e - s) / 86400000);
  }

  /* ---------------- 输入校验 ---------------- */

  /**
   * 校验查询输入。返回 { ok, errors:[{field,message}], dayCount, event }。
   * 区间合法性在这里判，因为 calendar.rangeDays 遇到起始晚于结束会直接抛错。
   */
  /**
   * 把事项配置归一化为 id -> event 的索引。
   * 允许传入三种形态：事件数组、事项配置对象（含 events 数组）、已建好的索引。
   */
  function toEventIndex(events) {
    var map = {};
    if (!events) {
      return map;
    }
    var list = null;
    if (Array.isArray(events)) {
      list = events;
    } else if (Array.isArray(events.events)) {
      list = events.events;
    }
    if (list) {
      list.forEach(function (ev) {
        if (ev && ev.id) {
          map[ev.id] = ev;
        }
      });
      return map;
    }
    Object.keys(events).forEach(function (key) {
      map[key] = events[key];
    });
    return map;
  }

  function validateQuery(input, events) {
    input = input || {};
    var errors = [];
    var index = toEventIndex(events);
    var eventId = input.eventId ? String(input.eventId).trim() : '';
    var startDate = input.startDate ? String(input.startDate).trim() : '';
    var endDate = input.endDate ? String(input.endDate).trim() : '';

    if (!eventId) {
      errors.push({ field: 'eventId', message: '请先选择要择日的事项' });
    } else if (Object.keys(index).length && !index[eventId]) {
      errors.push({ field: 'eventId', message: '所选择的事项不在事项配置中，请重新选择' });
    }

    if (!startDate) {
      errors.push({ field: 'startDate', message: '请填写开始日期' });
    } else if (ymdToUTC(startDate) === null) {
      errors.push({ field: 'startDate', message: '开始日期格式不正确或日期不存在，应为 YYYY-MM-DD，例如 2026-12-08' });
    }

    if (!endDate) {
      errors.push({ field: 'endDate', message: '请填写结束日期' });
    } else if (ymdToUTC(endDate) === null) {
      errors.push({ field: 'endDate', message: '结束日期格式不正确或日期不存在，应为 YYYY-MM-DD，例如 2026-12-14' });
    }

    var dayCount = null;
    if (!errors.length) {
      var d = diffDays(startDate, endDate);
      if (d < 0) {
        errors.push({ field: 'endDate', message: '开始日期（' + startDate + '）不能晚于结束日期（' + endDate + '）' });
      } else {
        dayCount = d + 1;
        if (dayCount > MAX_RANGE_DAYS) {
          errors.push({
            field: 'endDate',
            message: '查询区间共 ' + dayCount + ' 天，超过单次上限 ' + MAX_RANGE_DAYS + ' 天，请缩小范围后重试'
          });
          dayCount = null;
        }
      }
    }

    // L2 可选条件：只在对应字段真正启用时传入，避免「填了但引擎不用」。
    var birthDate = input.birthDate ? String(input.birthDate).trim() : '';
    if (birthDate && ymdToUTC(birthDate) === null) {
      errors.push({ field: 'birthDate', message: '出生日期格式不正确或日期不存在，应为 YYYY-MM-DD，例如 1990-06-15' });
    }
    var travelDirection = input.travelDirection ? String(input.travelDirection).trim() : '';
    if (travelDirection && DIRECTIONS.indexOf(travelDirection) < 0) {
      errors.push({ field: 'travelDirection', message: '出行方位只支持四正/四隅汉字方位：东、南、西、北、东北、东南、西北、西南' });
    }

    return {
      ok: errors.length === 0,
      errors: errors,
      dayCount: dayCount,
      startDate: startDate,
      endDate: endDate,
      eventId: eventId,
      birthDate: birthDate,
      travelDirection: travelDirection
    };
  }

  /**
   * 判断某事项的规则集中是否真的包含某个条件类型（用于决定 L2 输入是否可用）。
   * 只按配置里真实存在的规则判断，避免出现「有输入框但引擎不用」的假交互。
   */
  function eventSupportsCondition(rulesConfig, eventId, conditionType) {
    var list = (rulesConfig && rulesConfig.rules) || [];
    var needle = '"type":"' + conditionType + '"';
    return list.some(function (r) {
      if (!r || !r.enabled) {
        return false;
      }
      var events = r.applicableEvents || [];
      if (events.indexOf(eventId) < 0) {
        return false;
      }
      var raw = '';
      try {
        raw = JSON.stringify(r.conditions || {});
      } catch (e) {
        raw = '';
      }
      return raw.indexOf(conditionType) >= 0 && (raw.indexOf(needle) >= 0 || raw.indexOf('"' + conditionType + '"') >= 0);
    });
  }

  function supportsBirthZodiac(rulesConfig, eventId) {
    return eventSupportsCondition(rulesConfig, eventId, 'dayClashesUserZodiac');
  }

  function supportsTravelDirection(rulesConfig, eventId) {
    return eventSupportsCondition(rulesConfig, eventId, 'shaConflictsTravelDirection');
  }

  /* ---------------- 事项下拉 ---------------- */

  /** 事项下拉：数据全部来自 auspicious-events.json，不在 UI 里写第二套事项。 */
  function renderEventOptions(eventsList) {
    var list = Array.isArray(eventsList) ? eventsList : ((eventsList && Array.isArray(eventsList.events)) ? eventsList.events : []);
    var head = '<option value="">请选择事项（来自事项配置）</option>';
    var body = list.map(function (ev) {
      var coverage = ev.ruleCoverage || 'partial';
      var tag = COVERAGE_TAG[coverage] || COVERAGE_TAG.partial;
      var disabled = coverage === 'none' ? ' disabled aria-disabled="true"' : '';
      return '<option value="' + esc(ev.id) + '" data-coverage="' + esc(coverage) + '"' + disabled + '>' +
        esc(ev.name) + ' · ' + esc(tag) + '</option>';
    }).join('');
    return head + body;
  }

  /* ---------------- 权重档下拉 ---------------- */

  /** 权重档下拉：选项全部来自 auspicious-weights.json，UI 不写第二套档位。 */
  function renderProfileOptions(weightsConfig) {
    var profiles = (weightsConfig && Array.isArray(weightsConfig.profiles)) ? weightsConfig.profiles : [];
    var defId = (weightsConfig && weightsConfig.defaultProfile) || 'default';
    return profiles.map(function (p) {
      var selected = p.id === defId ? ' selected' : '';
      var label = p.label || p.id;
      return '<option value="' + esc(p.id) + '"' + selected + '>' + esc(label) + '</option>';
    }).join('');
  }

  /** 档位归一：配置里不存在的档位一律回退默认档，避免引擎 getProfile 抛错。 */
  function resolveProfileId(weightsConfig, wanted) {
    var profiles = (weightsConfig && Array.isArray(weightsConfig.profiles)) ? weightsConfig.profiles : [];
    var defId = (weightsConfig && weightsConfig.defaultProfile) || 'default';
    if (!wanted) {
      return defId;
    }
    var hit = profiles.filter(function (p) { return p.id === wanted; })[0];
    return hit ? hit.id : defId;
  }

  // 事项状态提示条：只在选中「部分规则 / 暂未开放」事项时出现，替代原来常驻的三行长解释。
  function renderEventTip(event) {
    if (!event) {
      return '';
    }
    var coverage = event.ruleCoverage || 'partial';
    var body = COVERAGE_TIP[coverage];
    if (!body) {
      return '';
    }
    return '<span class="ad-tip-tag" data-coverage="' + esc(coverage) + '">' + esc(COVERAGE_TAG[coverage] || '') +
      '</span><span class="ad-tip-text">' + esc(body) + '</span>';
  }

  function renderCoverageChip(coverage) {
    if (coverage === 'none') {
      return '<span class="ad-chip is-none" data-coverage="none">规则覆盖：无（无可用规则，不评分）</span>';
    }
    if (coverage === 'partial') {
      return '<span class="ad-chip is-partial" data-coverage="partial">规则覆盖：部分（覆盖不完整）</span>';
    }
    return '<span class="ad-chip is-full" data-coverage="' + esc(coverage || 'full') + '">规则覆盖：' + esc(coverageLabel(coverage)) + '</span>';
  }

  /* ---------------- advisory（必须可见） ---------------- */

  function renderAdvisoryBlock(day) {
    var advisories = (day && day.advisories) || [];
    if (!advisories.length) {
      return '<p class="ad-advisory-none" data-testid="advisory-none">本日未命中提示类规则（advisory）。</p>';
    }
    var items = advisories.map(function (a) {
      var meta = LEVEL_META[a.advisoryLevel] || LEVEL_META.info;
      return '<div class="ad-advisory ' + meta.cls + '" role="note" data-advisory-level="' + esc(a.advisoryLevel || 'info') + '">' +
        '<p class="ad-adv-head"><span class="ad-adv-prefix">' + esc(meta.prefix) + '</span><span>' + esc(a.name || a.id) + '</span></p>' +
        '<p class="ad-adv-body">判定依据：<span class="ad-mono">' + esc(a.reason || a.reasonKey || '未标注') + '</span>；规则来源状态：' + esc(sourceLabel(a.sourceStatus)) + '</p>' +
        '<p class="ad-adv-scope">' + esc(TEXT.ADVISORY_SCOPE) + '</p>' +
        '</div>';
    }).join('');
    return '<div class="ad-advisories" data-testid="advisory-visible">' + items + '</div>';
  }

  function renderAdvisoryLegend() {
    var order = ['warning', 'caution', 'info'];
    return '<ul class="ad-legend">' + order.map(function (key) {
      var meta = LEVEL_META[key];
      return '<li class="' + meta.cls + '"><span class="ad-legend-key">' + esc(meta.prefix) + '</span><span>' + esc(meta.legend) + '</span></li>';
    }).join('') + '</ul>';
  }

  /* ---------------- 单日卡片 ---------------- */

  function zodiacText(zodiac) {
    if (!zodiac) {
      return '引擎未返回';
    }
    if (typeof zodiac === 'string') {
      return zodiac;
    }
    var value = zodiac.exact || zodiac.byLiChun || zodiac.byLunarNewYear;
    if (!value) {
      return '引擎未返回';
    }
    var caliber = zodiac.canonical === 'lunarNewYear' ? '农历年口径' : '立春口径';
    return value + '（' + caliber + '）';
  }

  function jieQiText(jieQi) {
    if (!jieQi || !jieQi.name) {
      return '引擎未返回';
    }
    if (jieQi.onThisDay) {
      return jieQi.name + '（当日交节 ' + (jieQi.at || '时刻未返回') + '）';
    }
    return jieQi.name + '（非当日交节' + (jieQi.at ? '，交节时刻 ' + jieQi.at : '') + '）';
  }

  function clashText(clash) {
    if (!clash) {
      return '引擎未返回';
    }
    if (typeof clash === 'string') {
      return clash;
    }
    var desc = clash.desc || '';
    var shengXiao = clash.shengXiao ? '（' + clash.shengXiao + '）' : '';
    return (desc || clash.zhi || '引擎未返回') + shengXiao;
  }

  // 8 个短字段按「2 列 × 4 行」紧凑网格排布，核心字段（农历 / 干支 / 建除 / 日冲）优先，
  // 公历因与卡片标题重复，放到最后一项。
  function renderDayFacts(day) {
    // 第三项为窄屏是否跨两列（长值字段避免在窄屏被挤压换行）；短值字段两两相邻，保证网格不被切碎
    var rows = [
      ['农历', esc(day.lunarDate || '引擎未返回') + (day.isLeapMonth ? '（闰月）' : ''), true],
      ['干支', '年 ' + esc(day.ganzhiYear || '—') + ' · 月 ' + esc(day.ganzhiMonth || '—') + ' · 日 ' + esc(day.ganzhiDay || '—'), true],
      ['日冲', esc(clashText(day.clash)), true],
      ['节气', esc(jieQiText(day.jieQi)), true],
      ['建除十二值', esc(day.jianChu || '引擎未返回'), false],
      ['冲煞方向', esc(day.shaDirection || '引擎未返回'), false],
      ['生肖', esc(zodiacText(day.zodiac)), false],
      ['公历', esc(day.solarDate || '引擎未返回') + (day.solarTime ? ' ' + esc(day.solarTime) : ''), true]
    ];
    return '<dl class="kv ad-kv ad-facts">' + rows.map(function (row) {
      return '<div class="ad-fact' + (row[2] ? ' is-wide' : '') + '"><dt>' + row[0] + '</dt><dd>' + row[1] + '</dd></div>';
    }).join('') + '</dl>';
  }

  function renderUnknownLine(day) {
    var unknown = (day && day.unknownRules) || [];
    if (!unknown.length) {
      return '';
    }
    var names = unknown.map(function (u) { return u.name || u.id; }).join('、');
    return '<p class="ad-note" data-testid="unknown-line">本日有 ' + unknown.length + ' 条规则因缺少数据未能判断：' +
      esc(names) + '（不计入分值分子与分母，明细见下方「计算明细」）。</p>';
  }

  function renderScoreDetail(day) {
    var sb = (day && day.scoreBreakdown) || {};
    var entries = sb.entries || [];
    if (!entries.length) {
      return '<p class="ad-note">引擎未返回评分构成明细。</p>';
    }
    var items = entries.map(function (e) {
      var weight = typeof e.weight === 'number' ? e.weight : null;
      var weightText = weight === null ? '权重未提供（当前档位缺该权重键）' : '权重 ' + weight;
      var statusText;
      if (e.status === 'unknown') {
        statusText = '未知：' + (e.reason || '缺少必要输入');
      } else if (!e.countedInDenominator) {
        statusText = (e.reason || '未计入分母');
      } else if (e.status === 'matched') {
        statusText = '命中，贡献 ' + (typeof e.contribution === 'number' ? e.contribution : 0);
      } else {
        statusText = '未命中，贡献 0（仍计入分母）';
      }
      var cls = e.status === 'unknown' ? 'is-unknown' : (e.status === 'matched' ? 'is-w' : '');
      return '<li class="' + cls + '"><span class="ad-r-name">' + esc(e.name || e.ruleId) + '</span> · ' +
        esc(weightText) + ' · ' + esc(statusText) + '</li>';
    }).join('');
    var totals = '分子 numerator = ' + (typeof sb.numerator === 'number' ? sb.numerator : '—') +
      '；分母 denominator = ' + (typeof sb.denominator === 'number' ? sb.denominator : '—') +
      (sb.normalization ? '；' + sb.normalization : '');
    return '<p class="ad-sub">评分构成（只计可评估规则）</p>' +
      '<ul class="ad-rules">' + items + '</ul>' +
      '<p class="ad-note ad-mono">' + esc(totals) + '</p>';
  }

  function renderMatchedRules(day) {
    var rules = ((day && day.matchedRules) || []).filter(function (r) {
      return r.effect !== 'advisory' && r.effect !== 'info';
    });
    if (!rules.length) {
      return '<p class="ad-note">本日没有评分类规则命中。</p>';
    }
    return '<p class="ad-sub">命中的评分类规则</p><ul class="ad-rules">' + rules.map(function (r) {
      return '<li class="is-w"><span class="ad-r-name">' + esc(r.name || r.id) + '</span> · 类别 ' + esc(r.category || '—') +
        ' · 来源状态 ' + esc(sourceLabel(r.sourceStatus)) + ' · 依据 <span class="ad-mono">' + esc(r.reason || '—') + '</span></li>';
    }).join('') + '</ul>';
  }

  function renderUnknownDetail(day) {
    var unknown = (day && day.unknownRules) || [];
    if (!unknown.length) {
      return '<p class="ad-note">本日没有因缺少数据而未能判断的规则。</p>';
    }
    return '<p class="ad-sub">未能判断的规则（unknown）</p><ul class="ad-rules">' + unknown.map(function (u) {
      var missing = (u.missing || []).join('；');
      return '<li class="is-unknown"><span class="ad-r-name">' + esc(u.name || u.id) + '</span> · 缺少：' +
        esc(missing || '未标注') + ' · 来源状态 ' + esc(sourceLabel(u.sourceStatus)) + '</li>';
    }).join('') + '</ul>';
  }

  var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  // 公历日期 → 星期：只按 UTC 推算，不读系统时间，保证同输入同输出。
  function weekdayOf(isoDate) {
    if (!isValidIsoDate(isoDate)) {
      return '';
    }
    var y = parseInt(isoDate.slice(0, 4), 10);
    var m = parseInt(isoDate.slice(5, 7), 10);
    var d = parseInt(isoDate.slice(8, 10), 10);
    return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] || '';
  }

  // 结论先行：只有引擎给出有效数值分值时，才取「本次排列第 1 位」做首屏概览；
  // 分值缺失（规则不足、字段未返回）一律不挑首位，避免把「无分值」读成「最优」。
  // 长区间结果默认展开条数；超出部分收进 <details>，用户主动展开
  var VISIBLE_DAY_LIMIT = 10;

  function pickTopInfo(days) {
    if (!Array.isArray(days) || !days.length) {
      return null;
    }
    var top = null;
    for (var i = 0; i < days.length; i += 1) {
      if (days[i] && typeof days[i].rank === 'number' && days[i].rank === 1) {
        top = days[i];
        break;
      }
    }
    if (!top) {
      top = days[0];
    }
    if (!top) {
      return null;
    }
    var scoreText = fmtScore(top.score);
    if (scoreText === null) {
      return null;
    }
    // 并列第 1 位：只按引擎返回的分值文本比较，不改写引擎给出的 rank。
    var ties = [];
    for (var j = 0; j < days.length; j += 1) {
      var d = days[j];
      if (d && d !== top && fmtScore(d.score) === scoreText) {
        ties.push(d);
      }
    }
    return { top: top, scoreText: scoreText, ties: ties };
  }

  function pickTopDay(days) {
    var info = pickTopInfo(days);
    return info ? info.top : null;
  }

  // 分值进度条：只做同一张卡片内的相对长度示意，基于 50（基线）~100 的区间。
  // 分值缺失时不渲染，避免把「无分值」画成 0 分。
  function scorePercent(score) {
    if (typeof score !== 'number' || !isFinite(score)) {
      return null;
    }
    var pct = ((score - 50) / 50) * 100;
    if (pct < 0) {
      pct = 0;
    }
    if (pct > 100) {
      pct = 100;
    }
    return Math.round(pct * 10) / 10;
  }

  function renderScoreMeter(day) {
    var pct = scorePercent(day && day.score);
    if (pct === null) {
      return '';
    }
    var tier = day.score >= 75 ? ' is-tier-high' : (day.score > 50 ? ' is-tier-mid' : '');
    return '<span class="ad-meter" aria-hidden="true"><i class="ad-meter-fill' + tier + '" style="width:' +
      esc(String(pct)) + '%"></i></span>';
  }

  // 首位「人话版」命中亮点：只取引擎已返回的 matchedRules 与建除/星期字段拼接，
  // 不新增任何判断结论，也不把 advisory 说成加分项。
  function topHighlights(day, limit) {
    var max = typeof limit === 'number' ? limit : 2;
    var out = [];
    var rules = ((day && day.matchedRules) || []).filter(function (r) {
      return r && r.effect !== 'advisory' && r.effect !== 'info';
    }).slice().sort(function (a, b) {
      var wa = typeof a.weight === 'number' ? Math.abs(a.weight) : 0;
      var wb = typeof b.weight === 'number' ? Math.abs(b.weight) : 0;
      return wb - wa;
    });
    rules.forEach(function (r) {
      if (out.length >= max) {
        return;
      }
      var label;
      if (r.category === '建除十二值' && day.jianChu) {
        label = '建除「' + day.jianChu + '」日';
      } else if (r.id === 'weekend-bonus' || String(r.name || '').indexOf('周末') >= 0) {
        label = '周末加成';
      } else {
        label = r.name || r.id || '';
      }
      label = String(label).replace(/^\S+·/, '');
      if (label && out.indexOf(label) < 0) {
        out.push(label);
      }
    });
    var week = weekdayOf(day.solarDate || day.date);
    if (week && out.indexOf(week) < 0 && out.length < max + 1) {
      out.push(week);
    }
    return out;
  }

  function renderDayCard(day, opts) {
    opts = opts || {};
    var rank = typeof day.rank === 'number' ? day.rank : null;
    var scoreText = fmtScore(day.score);
    var dateText = day.solarDate || day.date || '日期未返回';
    var week = weekdayOf(day.solarDate || day.date);
    // 提示类规则不必展开卡片才看得到：取最高层级做成 head 里的小徽标。
    var advisoryLevels = ((day && day.advisories) || []).map(function (a) { return a.advisoryLevel || 'info'; });
    var topLevel = ['warning', 'caution', 'info'].filter(function (lv) { return advisoryLevels.indexOf(lv) >= 0; })[0];
    var advisoryBadge = topLevel
      ? '<span class="ad-day-flag ' + LEVEL_META[topLevel].cls + '">' + esc(LEVEL_META[topLevel].prefix) + '</span>'
      : '';
    var isBase = !opts.top && !opts.rejected && typeof day.score === 'number' && day.score <= 50;
    var head = '<div class="ad-day-head">' +
      '<span class="ad-day-date">' + esc(dateText) + '</span>' +
      (week ? '<span class="ad-day-week">' + esc(week) + '</span>' : '') +
      advisoryBadge +
      (opts.top ? '<span class="ad-day-badge">本次排列第 1 位 · 非吉凶结论</span>' : '') +
      (rank !== null
        ? '<span class="ad-day-rank" title="' + esc(TEXT.SORT_NOTE) + '">第 ' + rank + ' 位' +
          (opts.total ? ' / 共 ' + esc(String(opts.total)) + ' 天' : '') + '</span>'
        : '<span class="ad-day-rank">已排除，不参与排列</span>') +
      '<span class="ad-day-score-wrap">' +
      (scoreText !== null
        ? '<span class="ad-day-score">分值 <b>' + esc(scoreText) + '</b>（仅本次查询内比较）</span>'
        : '<span class="ad-day-score">未生成分值</span>') +
      renderScoreMeter(day) +
      '</span>' +
      '</div>';

    var advisory = renderAdvisoryBlock(day);
    var unknownLine = renderUnknownLine(day);

    var detail = '<details class="ad-detail">' +
      '<summary>展开「' + esc(day.solarDate || day.date || '') + '」的计算明细（规则命中与权重构成）</summary>' +
      '<div class="ad-detail-body">' +
      (day.explanation ? '<p class="ad-note">' + esc(day.explanation) + '</p>' : '') +
      renderMatchedRules(day) +
      renderUnknownDetail(day) +
      renderScoreDetail(day) +
      (day.rejectedRules && day.rejectedRules.length
        ? '<p class="ad-sub">排除原因</p><ul class="ad-rules">' + day.rejectedRules.map(function (r) {
          return '<li class="is-unknown">' + esc(r.name || r.id) + ' · ' + esc(r.message || r.reason || '') + '</li>';
        }).join('') + '</ul>'
        : '') +
      (day.conflicts && day.conflicts.length
        ? '<p class="ad-sub">同日并存情况</p><ul class="ad-rules">' + day.conflicts.map(function (c) {
          return '<li>' + esc(c) + '</li>';
        }).join('') + '</ul>'
        : '') +
      (day.warnings && day.warnings.length
        ? '<p class="ad-sub">该日警告</p><ul class="ad-rules">' + day.warnings.map(function (w) {
          return '<li>' + esc(w) + '</li>';
        }).join('') + '</ul>'
        : '') +
      '</div></details>';

    return '<li class="ad-day' + (opts.rejected ? ' is-rejected' : '') + (opts.top ? ' is-top' : '') +
      (isBase ? ' is-base' : '') + '">' + head +
      renderDayFacts(day) + advisory + unknownLine + detail + '</li>';
  }

  /* ---------------- 结果区 ---------------- */

  function renderErrorBlock(result) {
    var err = (result && result.error) || {};
    var details = err.details;
    var detailHtml = '';
    if (details && details.length) {
      detailHtml = '<ul class="ad-rules">' + details.map(function (d) {
        if (typeof d === 'string') {
          return '<li>' + esc(d) + '</li>';
        }
        return '<li>' + esc([d.path || d.field || '', d.message || ''].filter(Boolean).join('：')) + '</li>';
      }).join('') + '</ul>';
    }
    return '<div class="card card--inset ad-block is-insufficient" role="alert" data-testid="engine-error">' +
      '<p class="ad-block-title">计算未完成（' + esc(err.code || 'UNKNOWN') + '）</p>' +
      '<p>' + esc(err.message || '引擎未返回可用结果。') + '</p>' +
      detailHtml +
      '<p>这不是吉凶结论，只是本次查询没有成功执行；可调整事项或日期区间后重试。</p>' +
      '</div>';
  }

  function renderInsufficient(result) {
    var event = (result && result.event) || {};
    var stats = (result && result.ruleStats) || {};
    var coverage = event.ruleCoverage || 'none';
    return '<div class="card card--inset ad-block is-insufficient" role="status" data-testid="insufficient-rules">' +
      '<p class="ad-block-title">规则数据不足：本次不输出评分与排列</p>' +
      '<p>引擎返回：' + esc(result.message || '暂无足够规则数据') + '</p>' +
      (result.detail ? '<p>' + esc(result.detail) + '</p>' : '') +
      (event.coverageNote ? '<p>事项说明：' + esc(event.coverageNote) + '</p>' : '') +
      '<p>' + esc(TEXT.INSUFFICIENT) + '</p>' +
      '</div>' +
      '<div class="ad-summary-row" style="margin-top:12px">' +
      '<span class="ad-chip">事项：' + esc(event.name || '—') + '</span>' +
      renderCoverageChip(coverage) +
      '<span class="ad-chip">可用规则 ' + esc(String(stats.applicable != null ? stats.applicable : 0)) + ' 条 / 规则集 ' + esc(String(stats.total != null ? stats.total : 0)) + ' 条</span>' +
      '</div>' +
      '<p class="ad-note">当前事项没有任何已启用且可适用、来源状态可说明的规则，因此既不生成分值也不排序；没有结果不等于该日期吉或凶。</p>';
  }

  // 首位结论条：主视觉卡片，左侧日期+命中亮点、右侧大分值形成强对比。
  // 长口径文案（排序说明/分值口径）不再堆在这里，统一收进下方折叠抽屉。
  function renderHero(info, total) {
    var top = info.top;
    var dateText = top.solarDate || top.date || '日期未返回';
    var week = weekdayOf(dateText);
    var highlights = topHighlights(top, 2);
    var tieNote = info.ties.length
      ? '<p class="ad-hero-tie" data-testid="hero-tie">并列第 1 位（共 ' + esc(String(info.ties.length + 1)) + ' 天）：' +
        info.ties.map(function (d) { return esc(d.solarDate || d.date || ''); }).join('、') +
        ' 与本日分值相同，按同一口径同列首位。</p>'
      : '';
    return '<div class="ad-hero" data-testid="result-hero">' +
      '<p class="ad-hero-label">本次排列第 1 位 · 共 ' + esc(String(total)) + ' 天参与' +
      (info.ties.length ? ' · 存在并列' : '') + '</p>' +
      '<div class="ad-hero-main">' +
      '<div class="ad-hero-left">' +
      '<p class="ad-hero-date">' + esc(dateText) +
      (week ? '<span class="ad-hero-week">（' + esc(week) + '）</span>' : '') + '</p>' +
      (highlights.length
        ? '<p class="ad-hero-highlights" data-testid="hero-highlights">命中：' + esc(highlights.join(' · ')) + '</p>'
        : '<p class="ad-hero-highlights is-empty">本日无评分类规则命中，分值为基线值。</p>') +
      '</div>' +
      '<div class="ad-hero-right">' +
      '<p class="ad-hero-score"><b>' + esc(info.scoreText) + '</b><span>分值</span></p>' +
      '</div>' +
      '</div>' +
      tieNote +
      '<p class="ad-hero-caliber">仅本次查询内比较 · 不代表吉凶结论</p>' +
      '</div>';
  }

  // 顶部提示合并为一行紧凑提示栏，替代原来各自一个色块的覆盖提示与未判断提示。
  function renderNoticeBar(result) {
    var event = (result && result.event) || {};
    var days = (result && result.results) || [];
    var items = [];
    if (event.ruleCoverage === 'partial') {
      items.push('<span class="ad-notice-item is-partial" data-coverage="partial" data-testid="coverage-partial">规则覆盖：部分（结论不完整）</span>');
    }
    var unknownDays = typeof result.summary === 'object' && result.summary && typeof result.summary.daysWithUnknownRules === 'number'
      ? result.summary.daysWithUnknownRules
      : days.filter(function (d) { return (d.unknownRules || []).length > 0; }).length;
    if (unknownDays) {
      items.push('<span class="ad-notice-item is-warn" data-testid="insufficient-unknown">' +
        esc(String(unknownDays)) + ' 天有未能判断的规则</span>');
    }
    var advDays = days.filter(function (d) { return (d.advisories || []).length > 0; }).length;
    if (advDays) {
      items.push('<span class="ad-notice-item is-info" data-testid="advisory-summary">' +
        esc(String(advDays)) + ' 天命中提示类规则</span>');
    }
    if (!items.length) {
      return '';
    }
    return '<p class="ad-notice" data-testid="result-notice">' + items.join('<span class="ad-notice-sep">·</span>') + '</p>';
  }

  // 口径与规则说明：默认折叠，避免长文案压过结论；内容与被折叠前逐字一致，
  // 覆盖说明、未判断说明、提示类规则图例都在案，且都可用键盘展开。
  function renderCaliberDetails(result) {
    var event = (result && result.event) || {};
    var days = (result && result.results) || [];
    var parts = [];
    parts.push('<p class="ad-note">排序说明：<strong>' + esc(TEXT.SORT_NOTE) + '</strong>。列表只是本次查询内按规则命中情况的排列，不代表普遍意义上的先后优劣。</p>');
    parts.push('<p class="ad-note is-quiet">' + esc(TEXT.SCORE_NOTE) + '</p>');
    if (event.ruleCoverage === 'partial') {
      parts.push('<p class="ad-note"><strong>规则覆盖：部分（结论不完整）</strong>：本事项只有部分维度有可计算规则，未覆盖的维度不会用推测补齐。' +
        (event.coverageNote ? '覆盖说明：' + esc(event.coverageNote) + ' ' : '') +
        (event.sourceDisclosure ? esc(event.sourceDisclosure) : '') + '</p>');
    }
    var unknownDays = typeof result.summary === 'object' && result.summary && typeof result.summary.daysWithUnknownRules === 'number'
      ? result.summary.daysWithUnknownRules
      : days.filter(function (d) { return (d.unknownRules || []).length > 0; }).length;
    if (unknownDays) {
      parts.push('<p class="ad-note"><strong>存在未能判断的规则（影响判断完整性）</strong>：本次有 ' + esc(String(unknownDays)) +
        ' 天存在因缺少数据而未能判断的规则（例如未提供出生信息时的「日冲本人生肖」）。' + esc(TEXT.INSUFFICIENT) + '</p>');
    }
    var advDays = days.filter(function (d) { return (d.advisories || []).length > 0; }).length;
    if (advDays) {
      parts.push('<p class="ad-note"><strong>提示类规则（advisory）说明</strong>：本次有 ' + esc(String(advDays)) +
        ' 天命中提示类规则。这类规则' + esc(TEXT.ADVISORY_SCOPE) + '它们与分值构成分区展示，不构成扣分项。</p>' +
        renderAdvisoryLegend());
    }
    return '<details class="ad-glance" data-testid="caliber-details">' +
      '<summary>口径与规则说明（点击展开）</summary>' +
      '<div class="ad-glance-body">' + parts.join('') + '</div>' +
      '</details>';
  }

  function renderResultHead(result) {
    var q = result.query || {};
    var days = (result && result.results) || [];
    var info = pickTopInfo(days);
    var chips = [];
    chips.push('<span class="ad-chip">事项：' + esc(q.eventName || result.event && result.event.name || '—') + '</span>');
    chips.push(renderCoverageChip(result.event && result.event.ruleCoverage));
    chips.push('<span class="ad-chip">区间 ' + esc(q.startDate || '—') + ' ~ ' + esc(q.endDate || '—') +
      (q.dayCount ? '（' + esc(String(q.dayCount)) + ' 天）' : '') + '</span>');
    chips.push('<span class="ad-chip is-never">时区口径 ' + esc(q.timezone || 'Asia/Shanghai +08:00') + '</span>');
    if (q.profileLabel) {
      chips.push('<span class="ad-chip">权重档位 ' + esc(q.profileLabel) + '</span>');
    }
    if (q.userZodiac && q.userZodiac.branch) {
      chips.push('<span class="ad-chip">当事人年支 ' + esc(q.userZodiac.branch) +
        (q.userZodiac.zodiac ? '（' + esc(q.userZodiac.zodiac) + '）' : '') + ' · 立春口径</span>');
    }
    if (q.travelDirection) {
      chips.push('<span class="ad-chip">出行方位 ' + esc(q.travelDirection) + '</span>');
    }
    return (info ? renderHero(info, days.length) : '') +
      renderNoticeBar(result) +
      '<div class="ad-result-head"><div class="ad-summary-row">' + chips.join('') + '</div>' +
      renderCaliberDetails(result) +
      '</div>';
  }

  // 说明：原来各自成块的「规则覆盖」「存在未能判断的规则」「提示类规则说明」三块
  // 已合并进 renderNoticeBar（一行紧凑提示）与 renderCaliberDetails（默认折叠抽屉）。
  // coverage='none' 不会走结果区：引擎在该状态下返回 status='insufficient_rules'，
  // 由 renderInsufficient 承担提示。

  function renderWarnings(result) {
    var warnings = (result && result.warnings) || [];
    if (!warnings.length) {
      return '';
    }
    return '<details class="ad-detail"><summary>本次引擎警告（' + warnings.length + ' 条）</summary>' +
      '<div class="ad-detail-body"><ul class="ad-rules">' + warnings.map(function (w) {
        return '<li>' + esc(w) + '</li>';
      }).join('') + '</ul></div></details>';
  }

  function renderComputed(result) {
    var days = result.results || [];
    var rejected = result.rejected || [];
    var parts = [];
    parts.push(renderResultHead(result));

    if (!days.length) {
      parts.push('<div class="card card--inset ad-block is-insufficient" data-testid="empty-result"><p class="ad-block-title">区间内没有可参与排列的日期</p>' +
        '<p>所有日期都被当前规则排除，或区间内没有可用结果；这不代表这些日期「凶」，只是本次自建口径下没有可展示的候选。</p></div>');
    } else {
      var topInfo = pickTopInfo(days);
      var highlightTop = days.length > 1 && topInfo !== null;
      // 长区间默认只铺前 VISIBLE_DAY_LIMIT 张卡，其余收进原生 <details>，避免一次排出上百张卡
      var headDays = days.slice(0, VISIBLE_DAY_LIMIT);
      var restDays = days.slice(VISIBLE_DAY_LIMIT);
      parts.push('<ul class="ad-days" data-testid="day-list">' + headDays.map(function (d, index) {
        return renderDayCard(d, { top: highlightTop && index === 0, total: days.length });
      }).join('') + '</ul>');
      if (restDays.length) {
        var hiddenTies = topInfo ? topInfo.ties.filter(function (t) {
          return restDays.indexOf(t) !== -1;
        }).length : 0;
        var moreLabel = '其余 ' + restDays.length + ' 条结果' +
          (hiddenTies ? '（含并列第 1 位的另外 ' + hiddenTies + ' 天）' : '');
        // 展开后同一位置显示「收起」，纯 CSS 按 [open] 切换，不引入状态脚本
        parts.push('<details class="ad-detail ad-more" data-testid="day-list-more">' +
          '<summary>' +
          '<span class="ad-more-text-closed">展开' + moreLabel + '</span>' +
          '<span class="ad-more-text-open">收起' + moreLabel + '</span>' +
          '</summary>' +
          '<div class="ad-detail-body"><ul class="ad-days" data-testid="day-list-rest">' +
          restDays.map(function (d) {
            return renderDayCard(d, { total: days.length });
          }).join('') + '</ul></div></details>');
      }
    }

    if (rejected.length) {
      parts.push('<details class="ad-detail" data-testid="rejected-block"><summary>被排除的日期（' + rejected.length + ' 天，不参与排列）</summary>' +
        '<div class="ad-detail-body"><ul class="ad-days">' + rejected.map(function (d) {
          return renderDayCard(d, { rejected: true });
        }).join('') + '</ul></div></details>');
    }

    parts.push(renderWarnings(result));
    return parts.join('');
  }

  /**
   * 渲染查询结果。result 为 engine.query 的真实返回（或 { ok:false, error } 结构）。
   */
  function renderResult(result, ctx) {
    if (!result) {
      return '<div class="card card--inset ad-block is-info"><p class="ad-block-title">尚未查询</p>' +
        '<p>选择事项与日期区间后点击「查询」，结果会显示在这里。</p></div>';
    }
    if (result.ok === false) {
      return renderErrorBlock(result);
    }
    if (result.status === 'insufficient_rules') {
      return renderInsufficient(result);
    }
    if (result.status === 'computed') {
      return renderComputed(result);
    }
    return '<div class="card card--inset ad-block is-insufficient" role="alert"><p class="ad-block-title">未知返回状态</p>' +
      '<p>引擎返回了无法识别的状态：' + esc(result.status || '（空）') + '，未渲染任何结论。</p></div>';
  }

  /* ---------------- 数据透明度面板 ---------------- */

  function summarizeSources(rulesConfig) {
    var list = (rulesConfig && rulesConfig.rules) || [];
    var out = {
      total: list.length,
      enabled: 0,
      traceable: 0,
      pending: 0,
      non_traceable: 0,
      advisory: 0,
      hardReject: 0,
      score: 0
    };
    list.forEach(function (r) {
      if (!r) {
        return;
      }
      if (r.enabled) {
        out.enabled += 1;
      }
      if (r.sourceStatus === 'traceable') {
        out.traceable += 1;
      } else if (r.sourceStatus === 'pending') {
        out.pending += 1;
      } else if (r.sourceStatus === 'non_traceable') {
        out.non_traceable += 1;
      }
      var type = r.effect && r.effect.type;
      if (type === 'advisory' || type === 'info') {
        out.advisory += 1;
      } else if (type === 'hardReject') {
        out.hardReject += 1;
      } else if (type === 'score') {
        out.score += 1;
      }
    });
    return out;
  }

  function kvList(pairs) {
    return '<dl class="kv ad-kv">' + pairs.map(function (p) {
      return '<dt>' + esc(p[0]) + '</dt><dd>' + p[1] + '</dd>';
    }).join('') + '</dl>';
  }

  /**
   * 数据透明度面板：规则集版本、历法库版本、来源核验状态、事项覆盖、已知限制、计算口径、数据处置。
   * ctx = { rulesConfig, eventsConfig, weightsConfig, result, event, loadedAt }
   */
  function renderTransparency(ctx) {
    ctx = ctx || {};
    var rulesConfig = ctx.rulesConfig || null;
    var eventsConfig = ctx.eventsConfig || null;
    var weightsConfig = ctx.weightsConfig || null;
    var result = ctx.result || null;

    if (!rulesConfig || !eventsConfig) {
      return '<p class="ad-note">配置尚未加载完成，版本与来源状态将在加载后显示。</p>';
    }

    var src = summarizeSources(rulesConfig);
    var calcVersion = (result && result.calculationVersion) || (global.XuanxueAuspiciousCalendar && global.XuanxueAuspiciousCalendar.CALCULATION_VERSION) || '未知';
    var engineVersion = (result && result.engineVersion) || (global.XuanxueAuspiciousEngine && global.XuanxueAuspiciousEngine.ENGINE_VERSION) || '未知';
    var rulesVersion = (result && result.rulesVersion) || rulesConfig.rulesVersion || '未知';
    var weightsVersion = (result && result.weightsVersion) || (weightsConfig && weightsConfig.weightsVersion) || '未知';
    var eventsVersion = (result && result.eventsVersion) || eventsConfig.eventsVersion || '未知';
    var event = ctx.event || (result && result.event) || null;

    var profileName = '';
    if (result && result.query && result.query.profileLabel) {
      profileName = result.query.profileLabel;
    } else if (weightsConfig) {
      var defId = weightsConfig.defaultProfile || 'default';
      var defProfile = (weightsConfig.profiles || []).filter(function (x) { return x.id === defId; })[0];
      profileName = defProfile ? (defProfile.label || defProfile.id) : defId;
    }

    var versionBlock = kvList([
      ['规则集版本', esc(rulesVersion)],
      ['当前权重档', esc(profileName || '—')],
      ['权重配置版本', esc(weightsVersion)],
      ['事项配置版本', esc(eventsVersion)],
      ['历法库版本', esc(calcVersion)],
      ['引擎版本', esc(engineVersion)]
    ]);

    var sourceBlock = kvList([
      ['规则总数', esc(String(src.total)) + ' 条（已启用 ' + esc(String(src.enabled)) + ' 条）'],
      ['已核验可追溯', esc(String(src.traceable)) + ' 条'],
      ['待核验', esc(String(src.pending)) + ' 条'],
      ['不可追溯', esc(String(src.non_traceable)) + ' 条'],
      ['评分类 / 提示类 / 硬排除', esc(String(src.score)) + ' / ' + esc(String(src.advisory)) + ' / ' + esc(String(src.hardReject)) + ' 条']
    ]) + '<p class="ad-note">当前规则集没有「已核验可追溯」的条文依据，全部为平台自建口径；铭刻出处字段为空并标记 unverified。</p>';

    var coverageBlock = event
      ? kvList([
        ['当前事项', esc(event.name || event.id || '—') + '（' + esc(event.id || '') + '）'],
        ['规则覆盖', esc(coverageLabel(event.ruleCoverage))],
        ['覆盖说明', esc(event.coverageNote || '未提供')]
      ])
      : '<p class="ad-note">尚未选择事项；选择后可查看该事项的规则覆盖状态。</p>';

    var statements = (rulesConfig.meta && rulesConfig.meta.statement) || [];
    var limitItems = statements.slice();
    if (eventsConfig.meta && eventsConfig.meta.disclaimer) {
      limitItems.push(eventsConfig.meta.disclaimer);
    }
    if (weightsConfig && weightsConfig.meta && weightsConfig.meta.disclaimer) {
      limitItems.push(weightsConfig.meta.disclaimer);
    }
    var limitsBlock = limitItems.length
      ? '<ul class="ad-rules">' + limitItems.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>'
      : '<p class="ad-note">配置未声明已知限制。</p>';

    var caliberBlock = kvList([
      ['日期语义', '按 Asia/Shanghai（+08:00）的日历日计算，每日取 00:00'],
      ['区间语义', '含开始与结束日期，逐日计算'],
      ['分值公式', 'score = 50 + 50 × 分子 ÷ 分母（只计可评估规则）'],
      ['不计入分母', '维度未知（unknown）、当前权重档缺该权重键、权重被配置为 0'],
      ['提示类规则', 'advisory/info 不参与评分、不影响排列、不进入排除清单'],
      ['排序依据', TEXT.SORT_NOTE + '（仅同一次查询内）']
    ]) + (result && result.ruleStats
      ? '<p class="ad-note">本次规则统计：规则集 ' + esc(String(result.ruleStats.total)) + ' 条 · 已启用 ' +
      esc(String(result.ruleStats.enabled)) + ' 条 · 本事项适用 ' + esc(String(result.ruleStats.applicable)) + ' 条。</p>'
      : '');

    // 默认可见层：只留一行状态摘要 + 数据处置（隐私披露必须常驻可见，不进折叠）
    var leadChip = event
      ? renderCoverageChip(event.ruleCoverage)
      : '<span class="ad-chip">尚未选择事项</span>';
    var leadText = event
      ? '当前事项：' + esc(event.name || event.id || '—') + '（' + esc(event.id || '') + '）'
      : '选择事项后会显示该事项的规则覆盖状态。';
    var sourceLine = '规则库共 ' + esc(String(src.total)) + ' 条：已核验可追溯 ' + esc(String(src.traceable)) +
      ' 条 · 待核验 ' + esc(String(src.pending)) + ' 条 · 不可追溯 ' + esc(String(src.non_traceable)) + ' 条。';

    return '<div class="ad-panel-lead">' +
        '<p class="ad-panel-lead-line">' + leadChip + '<span class="ad-panel-lead-text">' + leadText + '</span></p>' +
        '<p class="ad-note">' + sourceLine + '版本与核验明细见下方折叠项。</p>' +
        '<p class="ad-note"><strong>出生信息与数据处置</strong>：' + esc(TEXT.PRIVACY) + '</p>' +
        '<p class="ad-note">' + esc(TEXT.ZODIAC_NOTE) + '</p>' +
      '</div>' +
      '<details class="ad-acc" data-acc="version">' +
        '<summary>查看规则库版本与核验状态（' + esc(String(src.total)) + ' 条规则 · 待核验 ' + esc(String(src.pending)) + ' 条）</summary>' +
        '<div class="ad-acc-body"><div class="ad-panel-grid">' +
          '<div class="ad-panel-block"><h3>版本信息</h3>' + versionBlock + '</div>' +
          '<div class="ad-panel-block"><h3>规则来源核验状态</h3>' + sourceBlock + '</div>' +
        '</div></div>' +
      '</details>' +
      '<details class="ad-acc" data-acc="caliber">' +
        '<summary>查看计算公式与已知限制</summary>' +
        '<div class="ad-acc-body"><div class="ad-panel-grid">' +
          '<div class="ad-panel-block"><h3>本次计算口径</h3>' + caliberBlock + '</div>' +
          '<div class="ad-panel-block"><h3>已知限制</h3>' + limitsBlock + '</div>' +
        '</div></div>' +
      '</details>' +
      '<details class="ad-acc" data-acc="coverage">' +
        '<summary>查看当前事项规则覆盖说明</summary>' +
        '<div class="ad-acc-body"><div class="ad-panel-grid">' +
          '<div class="ad-panel-block"><h3>当前事项规则覆盖</h3>' + coverageBlock + '</div>' +
        '</div></div>' +
      '</details>';
  }

  /* ---------------- 浏览器交互 ---------------- */

  function scriptBase(doc) {
    var scripts = doc.getElementsByTagName('script');
    for (var i = 0; i < scripts.length; i += 1) {
      var src = scripts[i].getAttribute('src') || '';
      if (/auspicious-date-ui\.js/.test(src)) {
        return src.replace(/assets\/js\/auspicious-date-ui\.js.*$/, '');
      }
    }
    return '../';
  }

  function boot() {
    var doc = typeof document !== 'undefined' ? document : null;
    if (!doc) {
      return;
    }
    var form = doc.getElementById('adForm');
    if (!form) {
      return;
    }

    var els = {
      form: form,
      event: doc.getElementById('eventId'),
      profile: doc.getElementById('profileId'),
      profileField: doc.getElementById('profileField'),
      eventTip: doc.getElementById('eventTip'),
      start: doc.getElementById('startDate'),
      end: doc.getElementById('endDate'),
      birth: doc.getElementById('birthDate'),
      birthField: doc.getElementById('birthField'),
      birthNote: doc.getElementById('birthNote'),
      dir: doc.getElementById('travelDirection'),
      dirField: doc.getElementById('travelDirectionField'),
      dirNote: doc.getElementById('travelDirectionNote'),
      submit: doc.getElementById('adSubmit'),
      reset: doc.getElementById('adReset'),
      status: doc.getElementById('adStatus'),
      errors: doc.getElementById('adErrors'),
      result: doc.getElementById('adResult'),
      resultTitle: doc.getElementById('result-title'),
      panel: doc.getElementById('adPanel'),
      history: doc.getElementById('adHistory'),
      historyList: doc.getElementById('adHistoryList'),
      historyClear: doc.getElementById('adHistoryClear'),
      tools: doc.getElementById('adTools'),
      exportBtn: doc.getElementById('adExport'),
      sticky: doc.getElementById('adSticky'),
      stickySubmit: doc.getElementById('adStickySubmit'),
      stickyExport: doc.getElementById('adStickyExport')
    };

    var base = scriptBase(doc);
    var state = { rules: null, events: null, weights: null, eventIndex: null, lastResult: null, configError: null };

    function setStatus(text, kind) {
      if (!els.status) {
        return;
      }
      els.status.textContent = text || '';
      els.status.setAttribute('data-state', kind || 'idle');
    }

    function setErrors(errors) {
      if (!els.errors) {
        return;
      }
      if (!errors || !errors.length) {
        els.errors.innerHTML = '';
        els.errors.hidden = true;
        return;
      }
      els.errors.hidden = false;
      els.errors.innerHTML = errors.map(function (e) {
        return '<li data-field="' + esc(e.field) + '">' + esc(e.message) + '</li>';
      }).join('');
    }

    function setBusy(busy) {
      if (els.submit) {
        els.submit.disabled = !!busy;
        els.submit.textContent = busy ? '正在计算…' : '查询';
      }
    }

    function showConfigError(error) {
      state.configError = error || configError('未知错误');
      setErrors([]);
      setStatus(describeConfigError(state.configError), 'config-error');
      if (els.result) {
        els.result.innerHTML = '<div class="card card--inset ad-block is-insufficient" role="alert"><p class="ad-block-title">' + esc(CONFIG_ERROR_PREFIX.slice(0, -1)) + '</p>' +
          '<p>' + esc(state.configError.message) + '</p>' +
          '<p>规则与事项配置未能读取，因此不会执行查询，也不会生成任何分值与排列。</p></div>';
      }
      if (els.panel) {
        els.panel.innerHTML = '<p class="ad-note">' + esc(describeConfigError(state.configError)) + '</p>';
      }
    }

    function clearConfigError() {
      state.configError = null;
    }

    function loadJson(rel) {
      return fetch(base + rel, { cache: 'no-store' }).then(function (res) {
        if (!res.ok) {
          throw configError('读取配置失败（HTTP ' + res.status + '）：' + rel);
        }
        return res.json().catch(function (parseError) {
          throw configError('配置解析失败（' + rel + '）：' + (parseError && parseError.message ? parseError.message : '非法 JSON'));
        });
      });
    }

    function ensureLunar() {
      var cal = global.XuanxueAuspiciousCalendar;
      var loader = global.XuanxueLunarLoader;
      if (!cal) {
        return Promise.reject(new Error('历法模块未加载（auspicious-date-calendar.js）'));
      }
      if (cal.isReady && cal.isReady()) {
        return Promise.resolve();
      }
      if (!loader || !loader.load) {
        return Promise.reject(new Error('lunar-loader.js 未加载，无法取得历法库'));
      }
      return loader.load().then(function (lib) {
        cal.attach(lib);
      });
    }

    function ensureConfig() {
      if (state.rules && state.events && state.weights) {
        return Promise.resolve(state);
      }
      return Promise.all([
        loadJson('assets/data/auspicious-rules.json'),
        loadJson('assets/data/auspicious-events.json'),
        loadJson('assets/data/auspicious-weights.json')
      ]).then(function (res) {
        var recovered = state.configError !== null;
        clearConfigError();
        state.rules = res[0];
        state.events = res[1];
        state.weights = res[2];
        state.eventIndex = {};
        (state.events.events || []).forEach(function (ev) { state.eventIndex[ev.id] = ev; });
        if (els.event) {
          els.event.innerHTML = renderEventOptions(state.events.events || []);
        }
        if (els.profile) {
          els.profile.innerHTML = renderProfileOptions(state.weights);
        }
        renderPanel();
        syncEventDependents();
        if (recovered) {
          setStatus('配置已恢复，可重新选择条件后查询', 'idle');
        }
        return state;
      });
    }

    function renderPanel() {
      if (!els.panel) {
        return;
      }
      els.panel.innerHTML = renderTransparency({
        rulesConfig: state.rules,
        eventsConfig: state.events,
        weightsConfig: state.weights,
        result: state.lastResult,
        event: currentEvent()
      });
    }

    function currentEvent() {
      var id = els.event ? els.event.value : '';
      return (state.eventIndex && state.eventIndex[id]) || null;
    }

    function applyFieldState(field, note, enabled, noteText) {
      if (!field) {
        return;
      }
      field.hidden = !enabled;
      var input = field.querySelector('input, select');
      if (input) {
        input.disabled = !enabled;
        if (!enabled) {
          input.value = '';
        }
      }
      if (note) {
        note.textContent = noteText;
      }
    }

    function syncEventTip() {
      if (!els.eventTip) {
        return;
      }
      var html = renderEventTip(currentEvent());
      els.eventTip.innerHTML = html;
      if (html) {
        els.eventTip.removeAttribute('hidden');
      } else {
        els.eventTip.setAttribute('hidden', 'hidden');
        els.eventTip.innerHTML = '';
      }
    }

    function syncEventDependents() {
      var ev = currentEvent();
      var id = ev ? ev.id : '';
      var birthOk = !!id && supportsBirthZodiac(state.rules, id);
      var dirOk = !!id && supportsTravelDirection(state.rules, id);

      syncEventTip();
      applyFieldState(els.birthField, els.birthNote, birthOk,
        birthOk ? '已启用：该事项规则集中含「日冲本人生肖」维度，仅取立春口径年支，不做八字匹配。'
          : '当前事项的规则集中没有依赖当事人年支的规则，因此本项不启用。');
      applyFieldState(els.dirField, els.dirNote, dirOk,
        dirOk ? '已启用：该事项规则集中含「冲煞方位冲突」维度，仅比对四正/四隅汉字方位。'
          : '仅「出行」事项的规则集包含「冲煞方位冲突」，当前事项不启用本项。');
    }

    // 查询完成后把视口与焦点带到结果区，避免用户还要自己往下翻找结论。
  // 尊重 prefers-reduced-motion：用户要求减少动效时不做平滑滚动。
  function focusResult() {
    var win = doc.defaultView || global;
    var target = els.resultTitle || els.result;
    if (!target) {
      return;
    }
    var reduce = false;
    try {
      reduce = !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (err) {
      reduce = false;
    }
    if (typeof target.scrollIntoView === 'function') {
      try {
        target.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
      } catch (err) {
        target.scrollIntoView();
      }
    }
    if (typeof target.focus === 'function') {
      // 标题默认不可聚焦：仅在运行时补 tabindex="-1"（不进 Tab 序列，只供程序聚焦），
      // 静态 HTML 保持无 tabindex，不改变既有键盘顺序。
      try {
        if (typeof target.hasAttribute === 'function' && typeof target.setAttribute === 'function' &&
            !target.hasAttribute('tabindex')) {
          target.setAttribute('tabindex', '-1');
        }
      } catch (err) {
        /* 环境不支持属性操作时忽略，仅做滚动定位 */
      }
      try {
        target.focus({ preventScroll: true });
      } catch (err) {
        target.focus();
      }
    }
  }

  function onSubmit(event) {
      event.preventDefault();
      setBusy(true);
      setStatus('正在读取配置…', 'loading');
      ensureConfig()
        .then(function () {
          var check = validateQuery({
            eventId: els.event ? els.event.value : '',
            startDate: els.start ? els.start.value : '',
            endDate: els.end ? els.end.value : '',
            birthDate: els.birth && !els.birth.disabled ? els.birth.value : '',
            travelDirection: els.dir && !els.dir.disabled ? els.dir.value : ''
          }, state.eventIndex || {});
          setErrors(check.errors);
          if (!check.ok) {
            setStatus('输入有误，请按提示修正后重试', 'error');
            if (els.result) {
              els.result.innerHTML = '<div class="card card--inset ad-block is-insufficient" role="alert"><p class="ad-block-title">未执行查询</p>' +
                '<p>请先修正上方标注的输入问题。</p></div>';
            }
            return null;
          }
          return ensureLunar().then(function () {
            setStatus('正在计算…', 'loading');
            var engine = global.XuanxueAuspiciousEngine;
            if (!engine) {
              throw new Error('择日引擎未加载（auspicious-date-engine.js）');
            }
            var birth = els.birth && !els.birth.disabled ? els.birth.value : '';
            var dir = els.dir && !els.dir.disabled ? els.dir.value : '';
            var result = engine.query({
              config: { rules: state.rules, events: state.events, weights: state.weights },
              eventId: check.eventId,
              startDate: check.startDate,
              endDate: check.endDate,
              profileId: els.profile ? resolveProfileId(state.weights, els.profile.value) : null,
              birth: birth || null,
              travelDirection: dir || null
            });
            state.lastResult = result && result.ok !== false ? result : null;
            if (els.result) {
              els.result.innerHTML = renderResult(result);
            }
            renderPanel();
            focusResult();
            if (state.lastResult) {
              syncShareUrl();
              refreshTools();
              rememberQuery();
            }
            if (result && result.ok === false) {
              setStatus('未完成计算：' + ((result.error && result.error.message) || '引擎返回错误'), 'error');
            } else if (result && result.status === 'insufficient_rules') {
              setStatus('已计算：该事项规则数据不足，未生成分值与排列', 'done');
            } else {
              var days = (result.results || []).length;
              setStatus('已完成：' + days + ' 天参与排列，' + ((result.rejected || []).length) + ' 天被排除', 'done');
            }
          });
        })
        .catch(function (error) {
          if (isConfigError(error)) {
            showConfigError(error);
            return;
          }
          setStatus('计算失败：' + (error && error.message ? error.message : '未知错误'), 'error');
          if (els.result) {
            els.result.innerHTML = '<div class="card card--inset ad-block is-insufficient" role="alert"><p class="ad-block-title">计算失败</p>' +
              '<p>' + esc(error && error.message ? error.message : '未知错误') + '</p>' +
              '<p>常见原因：区间超过上限、本地以 file:// 打开导致无法读取配置、历法库加载失败。可用本地静态服务器重试。</p></div>';
          }
        })
        .then(function () {
          setBusy(false);
        });
    }

    function onReset() {
      if (els.form) {
        els.form.reset();
      }
      setErrors([]);
      if (state.configError) {
        setStatus(describeConfigError(state.configError), 'config-error');
        return;
      }
      setStatus('已清空，可重新选择条件', 'idle');
      state.lastResult = null;
      refreshTools();
      if (els.result) {
        els.result.innerHTML = renderResult(null);
      }
      syncEventDependents();
      renderPanel();
    }

    function refreshTools() {
      if (els.tools) {
        els.tools.hidden = !state.lastResult;
      }
      if (els.stickyExport) {
        els.stickyExport.disabled = !state.lastResult;
      }
    }

    function syncShareUrl() {
      if (!global || !global.history || !global.location) {
        return;
      }
      var defProfile = (state.weights && state.weights.defaultProfile) || 'default';
      var profileId = els.profile ? els.profile.value : '';
      var search = buildShareSearch({
        eventId: els.event ? els.event.value : '',
        startDate: els.start ? els.start.value : '',
        endDate: els.end ? els.end.value : '',
        profileId: profileId && profileId !== defProfile ? profileId : ''
      });
      try {
        global.history.replaceState(null, '', global.location.pathname + search + (global.location.hash || ''));
      } catch (e) {
        // file:// 或受限环境下静默失败：不写地址也不影响查询结果。
      }
    }

    function readHistory() {
      if (!global || !global.localStorage) {
        return [];
      }
      try {
        var raw = global.localStorage.getItem(HISTORY_KEY);
        if (!raw) {
          return [];
        }
        var parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) {
          return [];
        }
        return parsed.map(function (item) {
          return makeHistoryItem(item, item && typeof item.at === 'number' ? item.at : 0);
        }).filter(function (x) {
          return !!x;
        }).slice(0, HISTORY_LIMIT);
      } catch (e) {
        return [];
      }
    }

    function writeHistory(list) {
      if (!global || !global.localStorage) {
        return;
      }
      try {
        global.localStorage.setItem(HISTORY_KEY, JSON.stringify(list || []));
      } catch (e) {
        // 隐私模式或配额不足时静默放弃，不影响查询。
      }
    }

    function renderHistory(list) {
      if (!els.history || !els.historyList) {
        return;
      }
      var items = Array.isArray(list) ? list : [];
      if (!items.length) {
        els.history.hidden = true;
        els.historyList.innerHTML = '';
        return;
      }
      els.history.hidden = false;
      els.historyList.innerHTML = items.map(function (item, index) {
        var ev = (state.eventIndex && state.eventIndex[item.eventId]) || null;
        var label = (ev && ev.name ? ev.name : item.eventId) + ' · ' + item.startDate + ' 至 ' + item.endDate;
        return '<li><button class="ad-history-item" type="button" data-index="' + index + '">' + esc(label) + '</button></li>';
      }).join('');
    }

    function rememberQuery() {
      var item = makeHistoryItem({
        eventId: els.event ? els.event.value : '',
        startDate: els.start ? els.start.value : '',
        endDate: els.end ? els.end.value : ''
      }, Date.now());
      if (!item) {
        return;
      }
      var list = pushHistory(readHistory(), item, HISTORY_LIMIT);
      writeHistory(list);
      renderHistory(list);
    }

    function applyHistoryItem(item) {
      if (!item) {
        return;
      }
      if (els.event) {
        els.event.value = item.eventId;
      }
      syncEventDependents();
      if (els.start) {
        els.start.value = item.startDate;
      }
      if (els.end) {
        els.end.value = item.endDate;
      }
      submitForm();
    }

    function submitForm() {
      if (!form) {
        return;
      }
      if (typeof form.requestSubmit === 'function') {
        form.requestSubmit();
        return;
      }
      var view = doc.defaultView || global;
      if (view && typeof view.Event === 'function') {
        form.dispatchEvent(new view.Event('submit', { cancelable: true, bubbles: true }));
        return;
      }
      onSubmit({ preventDefault: function () {} });
    }

    function restoreFromUrl() {
      var list = readHistory();
      renderHistory(list);
      if (!global || !global.location) {
        return;
      }
      var params = parseShareQuery(global.location.search || '');
      if (!params.eventId || !params.startDate || !params.endDate) {
        return;
      }
      if (!state.eventIndex || !state.eventIndex[params.eventId]) {
        return;
      }
      if (els.event) {
        els.event.value = params.eventId;
      }
      syncEventDependents();
      if (els.profile && params.profileId) {
        els.profile.value = resolveProfileId(state.weights, params.profileId);
      }
      if (els.start) {
        els.start.value = params.startDate;
      }
      if (els.end) {
        els.end.value = params.endDate;
      }
      submitForm();
    }

    function doExport() {
      if (!state.lastResult) {
        setStatus('先完成一次查询，再导出图片', 'idle');
        return;
      }
      var ev = currentEvent();
      var model = buildExportModel(state.lastResult, {
        eventName: ev && ev.name ? ev.name : ((state.lastResult.event && state.lastResult.event.name) || ''),
        startDate: els.start ? els.start.value : '',
        endDate: els.end ? els.end.value : '',
        generatedAt: new Date()
      });
      var canvas = drawExportCanvas(model, doc, 2);
      if (!canvas) {
        setStatus('导出失败：当前环境不支持画布导出', 'error');
        return;
      }
      var name = 'auspicious-date' + (model.fileTag ? '-' + model.fileTag : '') + '.png';
      var trigger = function (href) {
        var a = doc.createElement('a');
        a.href = href;
        a.download = name;
        a.rel = 'noopener';
        doc.body.appendChild(a);
        a.click();
        doc.body.removeChild(a);
      };
      if (typeof canvas.toBlob === 'function' && global && (global.URL || global.webkitURL)) {
        var urlApi = global.URL || global.webkitURL;
        canvas.toBlob(function (blob) {
          if (!blob) {
            setStatus('导出失败：图片生成失败，请重试', 'error');
            return;
          }
          var href = urlApi.createObjectURL(blob);
          trigger(href);
          setTimeout(function () {
            urlApi.revokeObjectURL(href);
          }, 5000);
          setStatus('已导出图片：' + name, 'done');
        }, 'image/png');
        return;
      }
      trigger(canvas.toDataURL('image/png'));
      setStatus('已导出图片：' + name, 'done');
    }

    form.addEventListener('submit', onSubmit);
    if (els.event) {
      els.event.addEventListener('change', syncEventDependents);
    }
    if (els.reset) {
      els.reset.addEventListener('click', onReset);
    }
    if (els.exportBtn) {
      els.exportBtn.addEventListener('click', doExport);
    }
    if (els.stickyExport) {
      els.stickyExport.addEventListener('click', doExport);
    }
    if (els.stickySubmit) {
      els.stickySubmit.addEventListener('click', submitForm);
    }
    if (els.historyClear) {
      els.historyClear.addEventListener('click', function () {
        writeHistory([]);
        renderHistory([]);
        setStatus('已清除本机保存的查询历史', 'idle');
      });
    }
    if (els.historyList) {
      els.historyList.addEventListener('click', function (event) {
        var target = event.target;
        while (target && target !== els.historyList && !(target.getAttribute && target.getAttribute('data-index') !== null)) {
          target = target.parentNode;
        }
        if (!target || target === els.historyList || !target.getAttribute) {
          return;
        }
        var index = parseInt(target.getAttribute('data-index'), 10);
        var list = readHistory();
        if (isNaN(index) || !list[index]) {
          return;
        }
        applyHistoryItem(list[index]);
      });
    }
    if (els.sticky && doc.documentElement && typeof doc.documentElement.clientWidth === 'number' &&
        doc.documentElement.clientWidth <= 720) {
      els.sticky.hidden = false;
    }
    refreshTools();

    if (els.result) {
      els.result.innerHTML = renderResult(null);
    }
    if (els.panel) {
      els.panel.innerHTML = '<p class="ad-note">正在加载配置…</p>';
    }
    ensureConfig().then(function () {
      restoreFromUrl();
    }).catch(function (error) {
      showConfigError(isConfigError(error) ? error : configError(error && error.message ? error.message : '未知错误'));
    });
  }

  var api = {
    UI_VERSION: UI_VERSION,
    MAX_RANGE_DAYS: MAX_RANGE_DAYS,
    DIRECTIONS: DIRECTIONS,
    TEXT: TEXT,
    LEVEL_META: LEVEL_META,
    esc: esc,
    fmtScore: fmtScore,
    validateQuery: validateQuery,
    diffDays: diffDays,
    supportsBirthZodiac: supportsBirthZodiac,
    supportsTravelDirection: supportsTravelDirection,
    renderEventOptions: renderEventOptions,
    renderProfileOptions: renderProfileOptions,
    resolveProfileId: resolveProfileId,
    renderEventTip: renderEventTip,
    renderCoverageChip: renderCoverageChip,
    renderAdvisoryBlock: renderAdvisoryBlock,
    renderAdvisoryLegend: renderAdvisoryLegend,
    renderDayCard: renderDayCard,
    renderResult: renderResult,
    renderTransparency: renderTransparency,
    HISTORY_KEY: HISTORY_KEY,
    HISTORY_LIMIT: HISTORY_LIMIT,
    parseShareQuery: parseShareQuery,
    buildShareSearch: buildShareSearch,
    makeHistoryItem: makeHistoryItem,
    pushHistory: pushHistory,
    buildExportModel: buildExportModel,
    drawExportCanvas: drawExportCanvas,
    summarizeSources: summarizeSources,
    boot: boot,
    CONFIG_ERROR_PREFIX: CONFIG_ERROR_PREFIX,
    configError: configError,
    isConfigError: isConfigError,
    describeConfigError: describeConfigError
  };

  if (global && typeof global === 'object' && typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }

  return api;
});
