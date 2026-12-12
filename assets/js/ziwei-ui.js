/* assets/js/ziwei-ui.js
 * 紫微斗数本命盘页面逻辑：
 *   1) 读表单（公历生日 / 出生时间 / 出生地城市 / 性别 / 真太阳时开关）
 *   2) 用 assets/js/solar-time.js 做真太阳时校正（先扣历史夏令时，再叠加经度差 + 均时差）
 *   3) 把校正后的时刻映射成 iztro 的 timeIndex（0=早子时 … 12=晚子时），交给 iztro 排盘
 *   4) 渲染 12 宫方阵（地支固定位）与中宫基础信息
 * 只做盘面结构呈现，不生成吉凶判断、不打分、不保存任何出生信息。
 */
(function () {
  'use strict';

  var root = typeof globalThis !== 'undefined' ? globalThis : this;
  var Cities = root.XuanxueCities;
  var SolarTime = root.XuanxueSolarTime;
  var Wall = root.XuanxueWall;
  var iztro = root.iztro;

  function $(id) { return document.getElementById(id); }

  // 地支在 4×4 方阵中的固定位置：[row, col]（1-based，与 CSS grid 对齐）
  var BRANCH_POS = {
    '巳': [1, 1], '午': [1, 2], '未': [1, 3], '申': [1, 4],
    '辰': [2, 1], '酉': [2, 4],
    '卯': [3, 1], '戌': [3, 4],
    '寅': [4, 1], '丑': [4, 2], '子': [4, 3], '亥': [4, 4]
  };

  var TIME_NAMES = ['早子时', '丑时', '寅时', '卯时', '辰时', '巳时', '午时', '未时', '申时', '酉时', '戌时', '亥时', '晚子时'];
  var GOOD_BRIGHTNESS = ['庙', '旺', '得', '利'];
  var BAD_BRIGHTNESS = ['不', '陷'];
  var MUTAGEN_CLASS = { '禄': 'lu', '权': 'quan', '科': 'ke', '忌': 'ji' };

  function timeIndexOf(hour) {
    // 0 → 早子时(0)，1~2 → 丑时(1) … 21~22 → 亥时(11)，23 → 晚子时(12)
    return Math.floor((hour + 1) / 2);
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function setStatus(text, isError) {
    var s = $('status');
    if (!s) return;
    s.textContent = text || '';
    s.className = 'status' + (isError ? ' error' : '');
  }

  function fillCities() {
    var sel = $('city');
    if (!sel || !Cities) return;
    var groups = new Map();
    for (var i = 0; i < Cities.entries.length; i++) {
      var city = Cities.entries[i];
      var key = city.province || '其他';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(city);
    }
    groups.forEach(function (list, province) {
      var og = document.createElement('optgroup');
      og.label = province;
      list.forEach(function (city) {
        var opt = document.createElement('option');
        opt.value = city.id;
        opt.textContent = city.name;
        og.appendChild(opt);
      });
      sel.appendChild(og);
    });
    sel.value = '110000';
    if (!sel.value) sel.value = (Cities.entries[0] || {}).id || '';
  }

  function readForm() {
    var dateText = $('date').value;
    var timeText = $('time').value || '12:00';
    var cityId = $('city').value;
    var city = Cities ? Cities.byId(cityId) : null;
    if (!dateText) throw new Error('请先填写出生日期');
    if (!city) throw new Error('请先选择出生地城市');
    var dm = dateText.split('-').map(Number);
    var tm = timeText.split(':').map(Number);
    return {
      city: city,
      trueSolar: $('trueSolar').checked,
      gender: $('gender').value === 'female' ? '女' : '男',
      year: dm[0], month: dm[1], day: dm[2],
      hour: tm[0] || 0, minute: tm[1] || 0,
      dateText: dateText,
      timeText: timeText
    };
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function computeCorrection(form) {
    var cfg = {
      useTrueSolarTime: !!form.trueSolar,
      solarTimeFormula: 'longitudePlusEoT',
      minuteRounding: 'trunc',
      applyHistoricalDst: true,
      dstScope: 'ianaTimeZone'
    };
    var input = {
      year: form.year, month: form.month, day: form.day,
      hour: form.hour, minute: form.minute,
      timeZone: form.city.timeZone
    };
    var norm = SolarTime.normalize(input, cfg, form.city.longitude);
    var parts = Wall.parts(norm.chartLocal);
    return { norm: norm, parts: parts };
  }

  function renderSolarCard(form, calc) {
    var kv = $('solarKv');
    kv.textContent = '';
    var norm = calc.norm;
    var dstMinutes = (norm.dst && norm.dst.dstOffsetMinutes) || 0;

    function row(term, value) {
      kv.appendChild(el('dt', null, term));
      kv.appendChild(el('dd', null, value));
    }

    row('出生地', form.city.name + (form.city.province ? '（' + form.city.province + '）' : ''));
    row('经度 / 时区', form.city.longitude + '°E / ' + form.city.timeZone);
    row('输入时刻（标准时）', form.dateText + ' ' + form.timeText);
    row('历史夏令时', dstMinutes > 0 ? '已扣减 ' + dstMinutes + ' 分钟' : (norm.dst && norm.dst.resolved ? '未涉及' : '无法判定（按未扣减处理）'));
    row('经度校正', fmtMinutes(norm.longitudeCorrectionMinutes));
    row('均时差', fmtMinutes(norm.equationOfTimeMinutes));
    row('合计校正', fmtMinutes(norm.totalCorrectionMinutes));
    row('排盘用时刻', form.trueSolar ? (calc.parts.year + '-' + pad2(calc.parts.month) + '-' + pad2(calc.parts.day) + ' ' + pad2(calc.parts.hour) + ':' + pad2(calc.parts.minute)) : '未启用真太阳时');
    row('对应时辰', TIME_NAMES[timeIndexOf(calc.parts.hour)] || '—');

    var note = $('solarNote');
    note.textContent = form.trueSolar
      ? '口径：真太阳时 = 出生地标准时 − 历史夏令时 + 经度差（(经度 − 120) × 4 分钟）+ 均时差；分钟以下截断。均时差随日期变化，已按输入日期逐年计算。'
      : '当前未启用真太阳时：时辰按出生地标准时判定，历史夏令时仍会按 IANA 时区规则扣减。若出生地在东经 120° 以西，标准时与真太阳时可能相差十几分钟到一小时以上，跨时辰边界时结论会变。';

    $('solarCard').classList.remove('hidden');
  }

  function fmtMinutes(v) {
    if (v == null || isNaN(v)) return '—';
    var sign = v > 0 ? '+' : '';
    return sign + (Math.round(v * 10) / 10) + ' 分钟';
  }

  function starSpan(star, kind) {
    var wrap = el('span', kind);
    wrap.textContent = star.name;
    if (star.brightness) {
      var br = el('sup', 'zw-br');
      br.textContent = star.brightness;
      if (GOOD_BRIGHTNESS.indexOf(star.brightness) >= 0) br.className += ' good';
      if (BAD_BRIGHTNESS.indexOf(star.brightness) >= 0) br.className += ' bad';
      wrap.appendChild(br);
    }
    if (star.mutagen) {
      var mu = el('sup', 'zw-mut ' + (MUTAGEN_CLASS[star.mutagen] || ''));
      mu.textContent = star.mutagen;
      wrap.appendChild(mu);
    }
    return wrap;
  }

  function renderPalace(palace) {
    var pos = BRANCH_POS[palace.earthlyBranch] || [1, 1];
    var node = el('div', 'zw-palace' + (palace.name === '命宫' ? ' ming' : ''));
    node.style.gridRow = String(pos[0]);
    node.style.gridColumn = String(pos[1]);
    node.setAttribute('role', 'cell');

    var head = el('div', 'zw-head');
    head.appendChild(el('span', 'zw-name', palace.name));
    if (palace.isBodyPalace) head.appendChild(el('span', 'zw-flag', '身宫'));
    node.appendChild(head);

    node.appendChild(el('div', 'zw-ganzhi', palace.heavenlyStem + palace.earthlyBranch));

    var major = el('div', 'zw-stars');
    if (palace.majorStars && palace.majorStars.length) {
      palace.majorStars.forEach(function (s) { major.appendChild(starSpan(s, 'zw-major')); });
    } else {
      major.appendChild(el('span', 'zw-major none', '无主星'));
    }
    node.appendChild(major);

    if (palace.minorStars && palace.minorStars.length) {
      var minor = el('div', 'zw-stars');
      palace.minorStars.forEach(function (s) { minor.appendChild(starSpan(s, 'zw-minor')); });
      node.appendChild(minor);
    }

    if (palace.adjectiveStars && palace.adjectiveStars.length) {
      var adj = el('div', 'zw-stars');
      adj.appendChild(el('span', 'zw-adj', palace.adjectiveStars.map(function (s) { return s.name; }).join(' ')));
      node.appendChild(adj);
    }

    if (palace.decadal && palace.decadal.range) {
      node.appendChild(el('div', 'zw-decadal', '大限 ' + palace.decadal.range[0] + '–' + palace.decadal.range[1]));
    }
    return node;
  }

  function renderCenter(astro, form, calc) {
    var center = el('div', 'zw-center');
    center.style.gridArea = '2 / 2 / 4 / 4';
    center.appendChild(el('div', 'zw-center-title', '本命盘 · ' + astro.fiveElementsClass));

    var dl = el('dl');
    function row(term, value) {
      dl.appendChild(el('dt', null, term));
      dl.appendChild(el('dd', null, value));
    }
    row('性别', astro.gender);
    row('公历', astro.solarDate);
    row('农历', astro.lunarDate);
    row('干支', astro.chineseDate);
    row('时辰', astro.time + ' ' + astro.timeRange);
    row('命主 / 身主', astro.soul + ' / ' + astro.body);
    row('生肖 / 星座', astro.zodiac + ' / ' + astro.sign);
    row('身宫地支', astro.earthlyBranchOfBodyPalace);
    if (form.trueSolar) {
      row('真太阳时', pad2(calc.parts.hour) + ':' + pad2(calc.parts.minute) + '（校正 ' + fmtMinutes(calc.norm.totalCorrectionMinutes) + '）');
    }
    center.appendChild(dl);
    return center;
  }

  function renderBoard(astro, form, calc) {
    var board = $('board');
    board.textContent = '';
    board.appendChild(renderCenter(astro, form, calc));
    astro.palaces.forEach(function (p) { board.appendChild(renderPalace(p)); });
    $('chartCard').classList.remove('hidden');
    $('chartNote').textContent = '排盘内核 iztro 2.6.5（MIT，已自托管于 assets/vendor/iztro/）；宫位按地支固定排布，星曜右上角为亮度，四化标记为生年四化。';
  }

  function onSubmit(event) {
    if (event) event.preventDefault();
    if (!SolarTime || !Wall) { setStatus('时间校正模块未加载，请刷新页面重试', true); return; }
    if (!iztro || !iztro.astro) { setStatus('排盘内核未加载，请刷新页面重试', true); return; }
    try {
      var form = readForm();
      var calc = computeCorrection(form);
      var timeIndex = timeIndexOf(calc.parts.hour);
      var solarDate = calc.parts.year + '-' + calc.parts.month + '-' + calc.parts.day;
      var astro = iztro.astro.bySolar(solarDate, timeIndex, form.gender, true, 'zh-CN');
      renderSolarCard(form, calc);
      renderBoard(astro, form, calc);
      setStatus('已排出 ' + solarDate + ' ' + TIME_NAMES[timeIndex] + ' 的本命盘');
    } catch (err) {
      setStatus(err && err.message ? err.message : '排盘失败，请检查输入', true);
    }
  }

  function init() {
    fillCities();
    var form = $('form');
    if (form) form.addEventListener('submit', onSubmit);
    setStatus('');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  root.XuanxueZiwei = { timeIndexOf: timeIndexOf, BRANCH_POS: BRANCH_POS, TIME_NAMES: TIME_NAMES };
})();
