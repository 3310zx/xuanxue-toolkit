/* assets/js/ziwei-ui.js
 * 紫微斗数本命盘页面逻辑（ADHD 友好版）：
 *   1) 读表单（公历生日 / 出生时间 / 出生地城市 / 性别 / 真太阳时开关）
 *   2) 用 assets/js/solar-time.js 做真太阳时校正（先扣历史夏令时，再叠加经度差 + 均时差）
 *   3) 把校正后的时刻映射成 iztro 的 timeIndex（0=早子时 … 12=晚子时），交给 iztro 排盘
 *   4) 渲染顺序按「先结论、再盘面、后细节」：一句话结论 → 十二宫方阵 / 列表 → 单宫详情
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

  // 一键示例：只填入本页表单，不涉及任何持久化
  var EXAMPLES = [
    { date: '1993-07-22', time: '11:05', city: '北京', gender: 'male', trueSolar: true },
    { date: '1990-03-15', time: '08:20', city: '上海', gender: 'female', trueSolar: true },
    { date: '2000-11-02', time: '23:40', city: '广州', gender: 'male', trueSolar: true }
  ];

  var HINT_COMPACT = '精简：只显示宫名、干支、主星、生年四化与大限。点任意宫位看全部星曜。';
  var HINT_FULL = '完整：额外显示辅星、杂曜与大限区间，信息较多。';

  var hasResult = false;
  var activePalace = null;
  var currentPalaces = [];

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

  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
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

  function cityIdByName(name) {
    if (!Cities || !Cities.entries) return '';
    for (var i = 0; i < Cities.entries.length; i++) {
      var c = Cities.entries[i];
      if (c.name === name) return c.id;
    }
    for (var j = 0; j < Cities.entries.length; j++) {
      var c2 = Cities.entries[j];
      if (c2.name && c2.name.indexOf(name) === 0) return c2.id;
    }
    return '';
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
    var genderInput = document.querySelector('input[name="gender"]:checked');
    return {
      city: city,
      trueSolar: $('trueSolar').checked,
      gender: genderInput && genderInput.value === 'female' ? '女' : '男',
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

  function fmtMinutes(v) {
    if (v == null || isNaN(v)) return '—';
    var sign = v > 0 ? '+' : '';
    return sign + (Math.round(v * 10) / 10) + ' 分钟';
  }

  /* ---------------- 一句话结论 ---------------- */

  function findMingPalace(astro) {
    for (var i = 0; i < astro.palaces.length; i++) {
      if (astro.palaces[i].name === '命宫') return astro.palaces[i];
    }
    return null;
  }

  function majorNames(palace) {
    if (!palace || !palace.majorStars || !palace.majorStars.length) return '';
    return palace.majorStars.map(function (s) { return s.name; }).join(' ');
  }

  function renderBrief(astro, form, calc) {
    var ming = findMingPalace(astro);
    var mingStars = majorNames(ming) || '无主星';
    var main = $('briefMain');
    main.textContent = '命宫在' + (ming ? ming.earthlyBranch : '—') + ' · ' + mingStars + ' · ' + astro.fiveElementsClass;

    var chips = $('briefChips');
    chips.textContent = '';
    function chip(label, value) {
      var node = el('span', 'zw-chip');
      node.appendChild(el('b', null, label));
      node.appendChild(el('span', null, value));
      chips.appendChild(node);
    }

    var chartTime = TIME_NAMES[timeIndexOf(calc.parts.hour)] || '—';
    chip('公历', astro.solarDate);
    chip('农历', astro.lunarDate);
    chip('干支', astro.chineseDate);
    chip('时辰', chartTime + (form.trueSolar ? '（真太阳时 ' + pad2(calc.parts.hour) + ':' + pad2(calc.parts.minute) + '）' : ''));
    chip('命主 / 身主', astro.soul + ' / ' + astro.body);

    $('briefCard').classList.remove('hidden');
  }

  /* ---------------- 时间口径 ---------------- */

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

    // 折叠状态下先给一行结论，避免必须展开才知道校正结果
    $('solarSummary').textContent = form.trueSolar
      ? '真太阳时 ' + pad2(calc.parts.hour) + ':' + pad2(calc.parts.minute) + ' · 合计校正 ' + fmtMinutes(calc.norm.totalCorrectionMinutes)
      : '未启用真太阳时 · 按标准时判定时辰';

    $('solarNote').textContent = form.trueSolar
      ? '口径：真太阳时 = 出生地标准时 − 历史夏令时 + 经度差（(经度 − 120) × 4 分钟）+ 均时差；分钟以下截断。均时差随日期变化，已按输入日期逐年计算。'
      : '当前未启用真太阳时：时辰按出生地标准时判定，历史夏令时仍会按 IANA 时区规则扣减。若出生地在东经 120° 以西，标准时与真太阳时可能相差十几分钟到一小时以上，跨时辰边界时结论会变。';

    $('solarCard').classList.remove('hidden');
  }

  /* ---------------- 盘面 ---------------- */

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

  function auxMutagenText(palace) {
    var list = [];
    (palace.minorStars || []).forEach(function (s) {
      if (s.mutagen) list.push(s.mutagen + ' ' + s.name);
    });
    return list.join(' · ');
  }

  function renderPalace(palace, index) {
    var pos = BRANCH_POS[palace.earthlyBranch] || [1, 1];
    var isMing = palace.name === '命宫';
    var node = el('button', 'zw-palace' + (isMing ? ' ming' : ''));
    node.type = 'button';
    node.style.setProperty('--zw-r', String(pos[0]));
    node.style.setProperty('--zw-c', String(pos[1]));
    node.dataset.index = String(index);
    node.setAttribute('aria-label',
      palace.name + '，' + palace.heavenlyStem + palace.earthlyBranch + '，主星' + (majorNames(palace) || '无') + '，点开看详情');

    var head = el('div', 'zw-head');
    head.appendChild(el('span', 'zw-name', palace.name));
    if (palace.isBodyPalace) head.appendChild(el('span', 'zw-flag', '身宫'));
    node.appendChild(head);

    var meta = el('div', 'zw-meta');
    meta.appendChild(el('span', 'zw-ganzhi', palace.heavenlyStem + palace.earthlyBranch));
    if (palace.decadal && palace.decadal.range) {
      meta.appendChild(el('span', 'zw-decadal', '大限 ' + palace.decadal.range[0] + '–' + palace.decadal.range[1]));
    }
    node.appendChild(meta);

    var major = el('div', 'zw-stars');
    if (palace.majorStars && palace.majorStars.length) {
      palace.majorStars.forEach(function (s) { major.appendChild(starSpan(s, 'zw-major')); });
    } else {
      major.appendChild(el('span', 'zw-major none', '无主星'));
    }
    node.appendChild(major);

    var mutLine = el('div', 'zw-mut-line', auxMutagenText(palace));
    node.appendChild(mutLine);

    if (palace.minorStars && palace.minorStars.length) {
      var minor = el('div', 'zw-stars zw-minor-wrap');
      palace.minorStars.forEach(function (s) { minor.appendChild(starSpan(s, 'zw-minor')); });
      node.appendChild(minor);
    }

    if (palace.adjectiveStars && palace.adjectiveStars.length) {
      var adj = el('div', 'zw-stars zw-adj-wrap');
      adj.appendChild(el('span', 'zw-adj', palace.adjectiveStars.map(function (s) { return s.name; }).join(' ')));
      node.appendChild(adj);
    }

    return node;
  }

  function renderCenter(astro) {
    var center = el('div', 'zw-center');
    center.style.gridArea = '2 / 2 / 4 / 4';
    center.appendChild(el('div', 'zw-center-title', astro.fiveElementsClass));
    var ming = findMingPalace(astro);
    if (ming) center.appendChild(el('div', 'zw-center-sub', '命宫 · ' + ming.earthlyBranch));
    center.appendChild(el('div', 'zw-center-tip', '点任意宫位看细节'));
    return center;
  }

  /* ---------------- 宫位详情 ---------------- */

  function starLine(stars) {
    return (stars || []).map(function (s) {
      var t = s.name;
      if (s.brightness) t += '（' + s.brightness + '）';
      if (s.mutagen) t += ' 化' + s.mutagen;
      return t;
    }).join('、');
  }

  function renderPalaceDetail(palace) {
    $('pdTitle').textContent = palace.name + ' · ' + palace.heavenlyStem + palace.earthlyBranch +
      (palace.isBodyPalace ? ' · 身宫' : '');

    var body = $('pdBody');
    body.textContent = '';
    function row(term, value) {
      if (!value) return;
      body.appendChild(el('dt', null, term));
      body.appendChild(el('dd', null, value));
    }

    row('主星', starLine(palace.majorStars) || '无主星（正常结构，不是数据缺失）');
    row('辅星', starLine(palace.minorStars));
    row('杂曜', (palace.adjectiveStars || []).map(function (s) { return s.name; }).join('、'));
    if (palace.decadal && palace.decadal.range) {
      row('大限', palace.decadal.range[0] + '–' + palace.decadal.range[1] + ' 岁');
    }
    if (typeof palace.changsheng12 === 'string') row('长生十二神', palace.changsheng12);
    if (typeof palace.boshi12 === 'string') row('博士十二神', palace.boshi12);

    $('palaceDetail').classList.remove('hidden');
  }

  function clearPalaceDetail() {
    $('palaceDetail').classList.add('hidden');
    if (activePalace) {
      activePalace.classList.remove('is-active');
      activePalace.setAttribute('aria-pressed', 'false');
      activePalace = null;
    }
  }

  function onBoardClick(event) {
    var btn = event.target.closest ? event.target.closest('.zw-palace') : null;
    if (!btn) return;
    var index = Number(btn.dataset.index);
    var palace = currentPalaces[index];
    if (!palace) return;
    if (activePalace === btn) { clearPalaceDetail(); return; }
    if (activePalace) {
      activePalace.classList.remove('is-active');
      activePalace.setAttribute('aria-pressed', 'false');
    }
    activePalace = btn;
    btn.classList.add('is-active');
    btn.setAttribute('aria-pressed', 'true');
    renderPalaceDetail(palace);
    $('palaceDetail').scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'nearest'
    });
  }

  /* ---------------- 开关：密度 / 视图 ---------------- */

  function setDensity(mode) {
    var board = $('board');
    var isCompact = mode !== 'full';
    if (board) board.classList.toggle('is-compact', isCompact);
    var compactBtn = $('densityCompact');
    var fullBtn = $('densityFull');
    if (compactBtn) {
      compactBtn.classList.toggle('is-on', isCompact);
      compactBtn.setAttribute('aria-checked', isCompact ? 'true' : 'false');
    }
    if (fullBtn) {
      fullBtn.classList.toggle('is-on', !isCompact);
      fullBtn.setAttribute('aria-checked', isCompact ? 'false' : 'true');
    }
    var hint = $('densityHint');
    if (hint) hint.textContent = isCompact ? HINT_COMPACT : HINT_FULL;
  }

  function setView(mode) {
    var board = $('board');
    var isList = mode === 'list';
    if (board) board.classList.toggle('is-list', isList);
    var btn = $('viewToggle');
    if (btn) btn.textContent = isList ? '看方阵' : '看列表';
  }

  function currentView() {
    var board = $('board');
    return board && board.classList.contains('is-list') ? 'list' : 'grid';
  }

  /* ---------------- 渲染总入口 ---------------- */

  function renderBoard(astro, form, calc) {
    var board = $('board');
    board.textContent = '';
    clearPalaceDetail();
    currentPalaces = astro.palaces.slice();

    board.appendChild(renderCenter(astro));
    astro.palaces.forEach(function (p, i) { board.appendChild(renderPalace(p, i)); });

    // 小屏默认列表：4×4 方阵在手机上一格不足 90px，字号被压到 10px 反而更难读
    setView(window.innerWidth < 560 ? 'list' : 'grid');
    setDensity('compact');

    $('chartCard').classList.remove('hidden');
    $('chartNote').textContent = '排盘内核 iztro 2.6.5（MIT，已自托管于 assets/vendor/iztro/）；宫位按地支固定排布，星曜右上角为亮度，四化标记为生年四化。';
  }

  /* ---------------- 提交 ---------------- */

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
      renderBrief(astro, form, calc);
      renderSolarCard(form, calc);
      renderBoard(astro, form, calc);
      hasResult = true;
      setStatus('排好了：' + solarDate + ' ' + (TIME_NAMES[timeIndex] || ''));

      var main = $('briefMain');
      if (main) main.focus({ preventScroll: true });
      $('briefCard').scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'start'
      });
    } catch (err) {
      setStatus(err && err.message ? err.message : '排盘失败，请检查输入', true);
    }
  }

  function applyExample(index) {
    var ex = EXAMPLES[index];
    if (!ex) return;
    $('date').value = ex.date;
    $('time').value = ex.time;
    var cid = cityIdByName(ex.city);
    if (cid) $('city').value = cid;
    var g = document.querySelector('input[name="gender"][value="' + ex.gender + '"]');
    if (g) g.checked = true;
    $('trueSolar').checked = !!ex.trueSolar;
    onSubmit();
  }

  function markStale() {
    if (!hasResult) return;
    setStatus('输入已改动，点「排盘」更新结果');
  }

  function init() {
    fillCities();

    var form = $('form');
    if (form) {
      form.addEventListener('submit', onSubmit);
      form.addEventListener('input', markStale);
      form.addEventListener('change', markStale);
      form.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('[data-example]') : null;
        if (!btn) return;
        e.preventDefault();
        applyExample(Number(btn.dataset.example));
      });
    }

    var board = $('board');
    if (board) board.addEventListener('click', onBoardClick);

    var pdClose = $('pdClose');
    if (pdClose) pdClose.addEventListener('click', clearPalaceDetail);

    var compactBtn = $('densityCompact');
    if (compactBtn) compactBtn.addEventListener('click', function () { setDensity('compact'); });
    var fullBtn = $('densityFull');
    if (fullBtn) fullBtn.addEventListener('click', function () { setDensity('full'); });

    var viewBtn = $('viewToggle');
    if (viewBtn) viewBtn.addEventListener('click', function () {
      setView(currentView() === 'list' ? 'grid' : 'list');
    });

    setStatus('');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  root.XuanxueZiwei = { timeIndexOf: timeIndexOf, BRANCH_POS: BRANCH_POS, TIME_NAMES: TIME_NAMES };
})();
