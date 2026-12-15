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

  // iztro 2.6.5 单文件约 470KB，不在首屏加载：等用户真正点「排盘」时再按需注入。
  // 禁止 CDN 外链，路径由本文件 URL 推导，固定指向 assets/vendor/iztro/iztro.min.js。
  var SELF = document.currentScript;
  var IZTRO_URL = (SELF && SELF.src ? SELF.src.replace(/ziwei-ui\.js(?:\?.*)?$/, '') : '../assets/js/')
    + '../vendor/iztro/iztro.min.js?v=20261212.1';
  var iztroPending = null;

  function ensureIztro() {
    if (root.iztro && root.iztro.astro) return Promise.resolve(root.iztro);
    if (iztroPending) return iztroPending;
    iztroPending = new Promise(function (resolve, reject) {
      var tag = document.createElement('script');
      tag.src = IZTRO_URL;
      tag.async = true;
      tag.dataset.vendor = 'iztro';
      tag.onload = function () {
        if (root.iztro && root.iztro.astro) resolve(root.iztro);
        else reject(new Error('排盘内核已加载但缺少 astro 接口，请刷新页面重试'));
      };
      tag.onerror = function () {
        iztroPending = null;
        reject(new Error('排盘内核加载失败，请检查网络后重试'));
      };
      document.head.appendChild(tag);
    });
    return iztroPending;
  }

  function $(id) { return document.getElementById(id); }

  // 地支在 4×4 方阵中的固定位置：[row, col]（1-based，与 CSS grid 对齐）
  var BRANCH_POS = {
    '巳': [1, 1], '午': [1, 2], '未': [1, 3], '申': [1, 4],
    '辰': [2, 1], '酉': [2, 4],
    '卯': [3, 1], '戌': [3, 4],
    '寅': [4, 1], '丑': [4, 2], '子': [4, 3], '亥': [4, 4]
  };

  var TIME_NAMES = ['早子时', '丑时', '寅时', '卯时', '辰时', '巳时', '午时', '未时', '申时', '酉时', '戌时', '亥时', '晚子时'];
  // 命宫起手，再看三方四正：命 → 财帛 / 官禄 / 迁移
  var SANFANG_NAMES = ['财帛', '官禄', '迁移'];
  // 三方四正 = 本宫 + 对宫(+6) + 两个三合宫(+4 / +8)，按十二宫环形偏移计算
  var SANFANG_OFFSETS = [0, 4, 6, 8];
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
  var mingIndex = -1;

  // 给定宫位序号的十二宫环形位置，返回本宫 + 对宫 + 两个三合宫的序号
  function sanfangIndexes(index) {
    var total = currentPalaces.length || 12;
    return SANFANG_OFFSETS.map(function (d) { return (index + d) % total; });
  }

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
    // 命宫的三方四正：命宫自身用实色条，财帛 / 官禄 / 迁移用淡色条 + 极淡底色
    var isSanfang = mingIndex >= 0 && index !== mingIndex && sanfangIndexes(mingIndex).indexOf(index) >= 0;
    var node = el('button', 'zw-palace' + (isMing ? ' ming' : '') + (isSanfang ? ' sanfang' : ''));
    node.type = 'button';
    node.style.setProperty('--zw-r', String(pos[0]));
    node.style.setProperty('--zw-c', String(pos[1]));
    node.dataset.index = String(index);
    node.setAttribute('aria-pressed', 'false');
    node.setAttribute('aria-label', palace.name + (isMing ? '（解读起点）' : '') + (isSanfang ? '（命宫三方四正）' : '') + '，' + palace.heavenlyStem + palace.earthlyBranch + '，主星' + (majorNames(palace) || '无') + '，点开看详情');

    // 主次层级：宫名在顶、主星居中放大、干支与大限缩成底部小徽章
    var head = el('div', 'zw-head');
    head.appendChild(el('span', 'zw-name', palace.name));
    if (palace.isBodyPalace) head.appendChild(el('span', 'zw-flag', '身宫'));
    node.appendChild(head);

    var main = el('div', 'zw-main');
    if (palace.majorStars && palace.majorStars.length) {
      palace.majorStars.forEach(function (s) { main.appendChild(starSpan(s, 'zw-major')); });
    } else {
      main.appendChild(el('span', 'zw-major none', '无主星'));
    }
    node.appendChild(main);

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

    var meta = el('div', 'zw-meta');
    meta.appendChild(el('span', 'zw-ganzhi zw-badge', palace.heavenlyStem + palace.earthlyBranch));
    if (palace.decadal && palace.decadal.range) {
      meta.appendChild(el('span', 'zw-decadal zw-badge', palace.decadal.range[0] + '–' + palace.decadal.range[1] + ' 岁'));
    }
    node.appendChild(meta);

    // 辅星四化提示放最后一行，精简模式下替代被隐藏的辅星
    var mutText = auxMutagenText(palace);
    if (mutText) node.appendChild(el('div', 'zw-mut-line', mutText));

    return node;
  }

  // 中宫：把出生档案搬进盘心，四周十二宫众星捧月，不用上下滚动对照
  function renderCenter(astro, form, calc) {
    var center = el('div', 'zw-center');
    center.style.gridArea = '2 / 2 / 4 / 4';
    var ming = findMingPalace(astro);

    center.appendChild(el('div', 'zw-center-kicker', '本命盘 · 十二宫'));
    center.appendChild(el('div', 'zw-center-title', astro.fiveElementsClass));
    if (ming) {
      var sub = el('div', 'zw-center-sub');
      sub.appendChild(el('b', null, '命宫 · ' + ming.earthlyBranch));
      sub.appendChild(el('span', null, majorNames(ming) || '无主星'));
      center.appendChild(sub);
    }

    // 2x2 四格：只放最核心的四项，避免中宫被长文本撑爆
    var grid = el('div', 'zw-center-grid');
    function cell(k, v) {
      if (!v) return;
      var wrap = el('div', 'zw-center-cell');
      wrap.appendChild(el('span', 'zw-center-k', k));
      wrap.appendChild(el('span', 'zw-center-v', v));
      grid.appendChild(wrap);
    }
    cell('公历', astro.solarDate);
    cell('农历', astro.lunarDate);
    cell('干支', astro.chineseDate);
    cell('命主 / 身主', astro.soul + ' / ' + astro.body);
    center.appendChild(grid);

    // 时辰与真太阳时校正压成一行摘要
    if (form && calc) {
      var chartTime = TIME_NAMES[timeIndexOf(calc.parts.hour)] || '—';
      var timeText = form.trueSolar
        ? chartTime + ' · 真太阳时 ' + pad2(calc.parts.hour) + ':' + pad2(calc.parts.minute) +
          ' · 校正 ' + fmtMinutes(calc.norm.totalCorrectionMinutes)
        : chartTime + ' · 未启用真太阳时';
      center.appendChild(el('div', 'zw-center-time', timeText));
    }

    center.appendChild(el('div', 'zw-center-tip', '悬停看三方四正 · 点宫位看细节'));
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

    // 单颗星渲染成紧凑标签：星名 + 亮度小字 + 四化色标
    function starTag(star) {
      var tag = el('span', 'pd-tag');
      tag.appendChild(el('span', 'pd-tag-name', star.name));
      if (star.brightness) tag.appendChild(el('span', 'pd-tag-br', star.brightness));
      if (star.mutagen) tag.appendChild(el('b', 'mut ' + (MUTAGEN_CLASS[star.mutagen] || ''), star.mutagen));
      return tag;
    }

    function tagList(list, emptyText) {
      var wrap = el('div', 'pd-tags');
      if (!list || !list.length) {
        wrap.appendChild(el('span', 'pd-empty', emptyText));
        return wrap;
      }
      list.forEach(function (s) { wrap.appendChild(starTag(s)); });
      return wrap;
    }

    function block(label, node) {
      var row = el('div', 'pd-row');
      row.appendChild(el('span', 'pd-k', label));
      row.appendChild(node);
      body.appendChild(row);
    }

    block('主星', tagList(palace.majorStars, '无主星（正常结构，不是数据缺失）'));
    block('辅星', tagList(palace.minorStars, '无'));
    block('杂曜', tagList(palace.adjectiveStars, '无'));

    var facts = el('div', 'pd-facts');
    function fact(k, v) {
      if (!v) return;
      var cell = el('div', 'pd-fact');
      cell.appendChild(el('span', 'pd-k', k));
      cell.appendChild(el('span', 'pd-v', v));
      facts.appendChild(cell);
    }
    if (palace.decadal && palace.decadal.range) fact('大限', palace.decadal.range[0] + '–' + palace.decadal.range[1] + ' 岁');
    if (typeof palace.changsheng12 === 'string') fact('长生十二神', palace.changsheng12);
    if (typeof palace.boshi12 === 'string') fact('博士十二神', palace.boshi12);
    fact('宫位干支', palace.heavenlyStem + palace.earthlyBranch + (palace.isBodyPalace ? ' · 身宫' : ''));
    body.appendChild(facts);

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

  function selectPalace(btn, palace) {
    if (activePalace && activePalace !== btn) {
      activePalace.classList.remove('is-active');
      activePalace.setAttribute('aria-pressed', 'false');
    }
    activePalace = btn;
    btn.classList.add('is-active');
    btn.setAttribute('aria-pressed', 'true');
    renderPalaceDetail(palace);
  }

  function onBoardClick(event) {
    var btn = event.target.closest ? event.target.closest('.zw-palace') : null;
    if (!btn) return;
    var index = Number(btn.dataset.index);
    var palace = currentPalaces[index];
    if (!palace) return;
    if (activePalace === btn) { clearPalaceDetail(); return; }
    selectPalace(btn, palace);
    // 宽屏是右侧联动面板，视线不用动；窄屏详情在盘面下方，才需要滚过去
    if (window.innerWidth < 1024) {
      $('palaceDetail').scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'nearest'
      });
    }
  }

  // 悬停 / 聚焦任意宫位时，临时点亮它的三方四正，把盘面的空间关系显性化
  function highlightSanfang(btn) {
    var board = $('board');
    if (!board) return;
    var index = btn ? Number(btn.dataset.index) : -1;
    var set = index >= 0 ? sanfangIndexes(index) : [];
    Array.prototype.forEach.call(board.querySelectorAll('.zw-palace'), function (n) {
      n.classList.toggle('is-sf-hl', index >= 0 && set.indexOf(Number(n.dataset.index)) >= 0);
    });
  }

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
    var ming = findMingPalace(astro);
    mingIndex = ming ? currentPalaces.indexOf(ming) : -1;

    board.appendChild(renderCenter(astro, form, calc));
    astro.palaces.forEach(function (p, i) { board.appendChild(renderPalace(p, i)); });

    // 小屏默认列表：4×4 方阵在手机上一格不足 90px，字号被压到 10px 反而更难读
    setView(window.innerWidth < 560 ? 'list' : 'grid');
    setDensity('compact');

    $('chartCard').classList.remove('hidden');
    $('chartNote').textContent = '排盘内核 iztro 2.6.5（MIT，已自托管于 assets/vendor/iztro/）；宫位按地支固定排布，星曜右上角为亮度，四化标记为生年四化。';

    // 宽屏：右侧面板默认停在命宫，一上来就有内容可读
    if (mingIndex >= 0 && window.innerWidth >= 1024) {
      var mingBtn = board.querySelector('.zw-palace.ming');
      if (mingBtn) selectPalace(mingBtn, currentPalaces[mingIndex]);
    }
  }

  /* ---------------- 提交 ---------------- */

  function onSubmit(event) {
    if (event) event.preventDefault();
    if (!SolarTime || !Wall) { setStatus('时间校正模块未加载，请刷新页面重试', true); return; }
    if (root.iztro && root.iztro.astro) { runCalc(); return; }
    setStatus('正在加载排盘内核（约 470KB，只有第一次排盘需要）…');
    ensureIztro().then(runCalc).catch(function (err) {
      setStatus(err && err.message ? err.message : '排盘内核加载失败，请检查网络后重试', true);
    });
  }

  function runCalc() {
    var iztro = root.iztro;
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
    if (board) {
      board.addEventListener('click', onBoardClick);
      board.addEventListener('pointerover', function (e) {
        var btn = e.target.closest ? e.target.closest('.zw-palace') : null;
        if (btn) highlightSanfang(btn);
      });
      board.addEventListener('pointerleave', function () { highlightSanfang(null); });
      board.addEventListener('focusin', function (e) {
        var btn = e.target.closest ? e.target.closest('.zw-palace') : null;
        if (btn) highlightSanfang(btn);
      });
      board.addEventListener('focusout', function () { highlightSanfang(null); });
    }

    var pdClose = $('pdClose');
    if (pdClose) pdClose.addEventListener('click', clearPalaceDetail);

    // 说明文字收进 ? 提示，把控制栏留成清爽的一行
    var helpBtn = $('densityHelp');
    var helpTip = $('densityTip');
    if (helpBtn && helpTip) {
      function closeTip() {
        helpTip.hidden = true;
        helpBtn.setAttribute('aria-expanded', 'false');
      }
      helpBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        var willOpen = helpTip.hidden;
        helpTip.hidden = !willOpen;
        helpBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      });
      document.addEventListener('click', function (e) {
        if (helpTip.hidden) return;
        if (helpBtn.contains(e.target) || helpTip.contains(e.target)) return;
        closeTip();
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && !helpTip.hidden) {
          closeTip();
          helpBtn.focus();
        }
      });
    }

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
