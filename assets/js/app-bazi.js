// assets/js/app-bazi.js
// 八字排盘试玩页交互：输入 → 引擎 → 四柱网格 / 五行分布 / 真太阳时明细 / 解读占位。
// 排盘口径完全来自 assets/js/bazi-engine.js（与 Dart core 对拍一致），本文件不参与任何命理计算。
(function (root) {
  'use strict';

  const Cities = root.XuanxueCities;
  const Bazi = root.XuanxueBazi;
  const Loader = root.XuanxueLunarLoader;
  const Rules = root.XuanxueRules;
  const WuXing = root.XuanxueWuXing;

  const FORM_KEY = 'try_bazi_form_v1';
  const EMPTY = '—';

  const $ = (id) => document.getElementById(id);

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function pad2(v) {
    return String(v).padStart(2, '0');
  }

  // ---------- 城市选择 ----------
  function fillCities() {
    const sel = $('city');
    if (!sel || !Cities) {
      return;
    }
    const groups = new Map();
    for (const city of Cities.entries) {
      const key = city.province || '其他';
      if (!groups.has(key)) {
        groups.set(key, []);
      }
      groups.get(key).push(city);
    }
    const frag = document.createDocumentFragment();
    for (const [province, list] of groups) {
      const og = document.createElement('optgroup');
      og.label = province;
      for (const city of list) {
        const opt = document.createElement('option');
        opt.value = city.id;
        opt.textContent = city.name;
        og.appendChild(opt);
      }
      frag.appendChild(og);
    }
    sel.appendChild(frag);
  }

  function defaultForm() {
    return {
      calendar: 'solar',
      date: '1990-01-01',
      time: '12:00',
      hourUnknown: false,
      city: '310000',
      gender: 'unspecified',
      trueSolar: false,
      ziHourSchool: 'ziStart',
    };
  }

  function readForm() {
    return {
      calendar: $('calendar').value,
      date: $('date').value,
      time: $('time').value,
      hourUnknown: $('hourUnknown').checked,
      city: $('city').value,
      gender: $('gender').value,
      trueSolar: $('trueSolar').checked,
      ziHourSchool: $('ziHourSchool').value,
    };
  }

  function writeForm(form) {
    for (const key of ['calendar', 'date', 'time', 'city', 'gender', 'ziHourSchool']) {
      const el = $(key);
      if (el && form[key] !== undefined) {
        el.value = form[key];
      }
    }
    if (form.hourUnknown !== undefined) {
      $('hourUnknown').checked = !!form.hourUnknown;
    }
    if (form.trueSolar !== undefined) {
      $('trueSolar').checked = !!form.trueSolar;
    }
  }

  function restoreForm() {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(FORM_KEY) || 'null');
    } catch (e) {
      saved = null;
    }
    writeForm(Object.assign(defaultForm(), saved || {}));
  }

  function saveForm() {
    try {
      localStorage.setItem(FORM_KEY, JSON.stringify(readForm()));
    } catch (e) {
      /* 隐私模式静默降级 */
    }
  }

  // ---------- 输入装配 ----------
  function toInput(form, lunar) {
    const [y, m, d] = form.date.split('-').map((v) => Number.parseInt(v, 10));
    const [hh, mm] = (form.time || '12:00').split(':').map((v) => Number.parseInt(v, 10));
    const city = Cities.byId(form.city);
    const input = {
      calendar: form.calendar,
      year: form.calendar === 'lunar' && lunar ? lunar.year : y,
      month: form.calendar === 'lunar' && lunar ? lunar.month : m,
      day: form.calendar === 'lunar' && lunar ? lunar.day : d,
      hour: form.hourUnknown ? 0 : hh,
      minute: form.hourUnknown ? 0 : mm,
      hourKnown: !form.hourUnknown,
      cityId: form.city,
      timeZone: city ? city.timeZone : 'Asia/Shanghai',
      gender: form.gender,
    };
    return input;
  }

  function toConfig(form) {
    return {
      solarTimeMode: form.trueSolar ? 'on' : 'off',
      ziHourSchool: form.ziHourSchool,
      solarTimeFormula: 'longitudePlusEoT',
      longitudeSource: 'builtinCityTable',
      applyHistoricalDst: true,
      dstScope: 'ianaTimeZone',
      trueSolarTimeApplyToHourOnly: true,
      solarTimeDayBoundary: 'correctionApplied',
      minuteRounding: 'round',
      timeZoneFallback: 'Asia/Shanghai',
    };
  }

  // ---------- 渲染：四柱网格（§3.1）----------
  function cell(html, cls) {
    return '<div class="cell' + (cls ? ' ' + cls : '') + '">' + html + '</div>';
  }

  function renderGrid(chart) {
    const host = $('grid');
    const cols = [
      { key: 'year', name: '年柱' },
      { key: 'month', name: '月柱' },
      { key: 'day', name: '日柱' },
      { key: 'hour', name: '时柱' },
    ];
    const rows = [
      { label: '柱位', render: (p, c) => esc(c.name), head: true },
      { label: '主星', render: (p) => (p ? '<span class="shi-shen">' + esc(p.shiShen) + '</span>' : EMPTY) },
      {
        label: '天干',
        render: (p) => (p ? '<span class="ganzhi wx-' + esc(p.ganWuXing) + '">' + esc(p.gan) + '</span>' : EMPTY),
      },
      {
        label: '地支',
        render: (p) => (p ? '<span class="ganzhi wx-' + esc(p.zhiWuXing) + '">' + esc(p.zhi) + '</span>' : EMPTY),
      },
      {
        label: '藏干',
        render: (p) =>
          p ? p.hideGan.map((g, i) => '<span class="wx-' + esc(HIDE_WX[p.zhi][i]) + '">' + esc(g) + '</span>').join(' ') : EMPTY,
        cls: 'hide-gan',
      },
      {
        label: '副星',
        render: (p) => (p ? '<span class="hide-shi">' + esc(p.hideShiShen.join(' ')) + '</span>' : EMPTY),
      },
      { label: '纳音', render: (p) => (p ? '<span class="na-yin">' + esc(p.naYin) + '</span>' : EMPTY) },
    ];

    let html = '<div class="cell row-label">柱位</div>';
    for (const c of cols) {
      html += '<div class="cell col-head' + (c.key === 'day' ? ' is-day' : '') + '">' + c.name + '</div>';
    }
    for (let i = 1; i < rows.length; i += 1) {
      const row = rows[i];
      html += '<div class="cell row-label">' + row.label + '</div>';
      for (const c of cols) {
        const p = chart.pillars[c.key];
        const inner = row.render(p, c);
        html += cell(inner, (p ? '' : 'empty ') + (row.cls || ''));
      }
    }
    host.innerHTML = html;
  }

  // 藏干五行：与 LunarUtil.ZHI_HIDE_GAN 同序（本藏 / 中气 / 余气）
  const HIDE_WX = {
    子: ['水'],
    丑: ['土', '水', '金'],
    寅: ['木', '火', '土'],
    卯: ['木'],
    辰: ['土', '木', '水'],
    巳: ['火', '土', '金'],
    午: ['火', '土'],
    未: ['土', '火', '木'],
    申: ['金', '水', '土'],
    酉: ['金'],
    戌: ['土', '金', '火'],
    亥: ['水', '木'],
  };

  // ---------- 渲染：五行分布 ----------
  function renderWuXing(chart) {
    const host = $('wuxing');
    const order = (WuXing && WuXing.order) || ['木', '火', '土', '金', '水'];
    const count = chart.wuXingCount || {};
    const total = order.reduce((sum, wx) => sum + (count[wx] || 0), 0) || 1;
    let html = '<div class="wx-bars">';
    for (const wx of order) {
      const n = count[wx] || 0;
      const fillColor = WuXing ? WuXing.cssVar(wx) : 'currentColor';
      const pct = Math.max(n === 0 ? 0 : 6, Math.round((n / total) * 100));
      html +=
        '<div class="wx-bar"><span class="wx-' + wx + '">' + wx + '</span>' +
        '<span class="track"><span class="fill" style="width:' + pct + '%;background:' + fillColor + '"></span></span>' +
        '<span class="num">' + n + '</span></div>';
    }
    html += '</div>';
    html +=
      '<p class="small muted" style="margin-top:10px">统计口径：四柱天干 4 个 + 地支 4 个，共 8 个位置；藏干不计入。</p>';
    const dm = chart.dayMaster;
    if (dm) {
      html +=
        '<p class="small" style="margin-top:6px">日主：<strong class="wx-' + esc(dm.wuXing) + '">' + esc(dm.gan) +
        '</strong>（' + esc(dm.wuXing) + '·' + esc(dm.yinYang) + '）</p>';
    }
    host.innerHTML = html;
  }

  // ---------- 渲染：真太阳时与夏令时明细 ----------
  function yesNo(v) {
    return v ? '是' : '否';
  }

  function renderSolar(chart) {
    const st = chart.solarTime;
    const host = $('solar');
    const modeText = st.effectiveMode === 'trueSolar' ? '真太阳时' : '出生地标准时';
    const dstText = st.dstApplied
      ? '已扣减 ' + st.dstOffsetMinutes + ' 分钟（' + (st.dstZoneAbbreviation || '历史夏令时') + '）'
      : '未触发夏令时扣减';
    let html = '<dl class="kv">';
    html += '<dt>输入时刻</dt><dd class="mono">' + esc(st.inputLocal) + '</dd>';
    html += '<dt>排盘口径</dt><dd>' + esc(modeText) + '（' + esc(st.effectiveMode) + '）</dd>';
    html += '<dt>历史夏令时</dt><dd>' + esc(dstText) + '</dd>';
    if (st.applyToHourOnly !== undefined) {
      html += '<dt>校正作用范围</dt><dd>' + (st.applyToHourOnly ? '仅时辰（年/月柱仍按标准时）' : '年/月/日/时柱全部') + '</dd>';
    }
    html += '<dt>经度校正</dt><dd class="mono">' + st.longitudeCorrectionMinutes + ' 分钟</dd>';
    html += '<dt>均时差</dt><dd class="mono">' + st.equationOfTimeMinutes + ' 分钟</dd>';
    html += '<dt>校正合计</dt><dd class="mono">' + st.totalCorrectionMinutes + ' 分钟</dd>';
    html += '<dt>最终取用</dt><dd class="mono">' + esc(st.finalLocal) + '</dd>';
    html +=
      '<dt>跨日/跨月/跨年</dt><dd>' + yesNo(st.crossedDay) + ' / ' + yesNo(st.crossedMonth) + ' / ' + yesNo(st.crossedYear) + '</dd>';
    html += '<dt>结论</dt><dd>' + esc(st.note) + '</dd>';
    html += '</dl>';
    if (chart.notices && chart.notices.length) {
      html += '<ul class="notice-list">';
      for (const n of chart.notices) {
        html += '<li>' + esc(n) + '</li>';
      }
      html += '</ul>';
    }
    html +=
      '<p class="tiny muted" style="margin-top:10px">引擎 ' + esc(chart.engineVersion) + ' · 口径指纹 ' +
      esc(String(chart.configFingerprint).slice(0, 8)) + '（与 Flutter 版同源配置，便于排查差异）</p>';
    host.innerHTML = html;
  }

  /**
   * 古籍引用块：verified 渲染书名篇名、原文摘句与白话释义；
   * pending 只显示「出处待核」，不渲染摘句（未核原文不入前端）。
   */
  function citationBlock(hit) {
    const view = Rules.citationView(hit);
    if (!view) {
      return '';
    }
    if (view.state !== 'verified') {
      return (
        '<p class="citation-pending tiny muted"><span class="badge">出处待核</span>' +
        '该书卷篇与原文尚未核对，暂不出示摘句。</p>'
      );
    }
    return (
      '<blockquote class="citation">' +
      '<p class="citation-src">' + esc(view.source) + '</p>' +
      '<p class="citation-quote">「' + esc(view.quote) + '」</p>' +
      (view.gloss ? '<p class="citation-gloss">' + esc(view.gloss) + '</p>' : '') +
      (view.edition ? '<p class="citation-edition tiny muted">' + esc(view.edition) + '</p>' : '') +
      '</blockquote>'
    );
  }

  // ---------- 渲染：规则解读（匹配命中 + 可追溯出处）----------
  function ruleItem(hit, locked) {
    const pct = Math.round((hit.confidence || 0) * 100);
    const sev = hit.severity === 'CAUTION' ? '<span class="badge">需留意</span>' : '<span class="badge">倾向</span>';
    // 阶段 0 软付费墙：锁定项保留标题，正文只给首句摘要，不下发全文与出处
    const body = locked
      ? '<p class="small muted">' + esc(Rules.summary(hit.text)) + '</p>'
      : '<p class="small">' + esc(hit.text) + '</p>' +
        '<p class="tiny muted">出处：' + esc(hit.evidence) + '</p>' +
        citationBlock(hit);
    return (
      '<li class="rule-item' + (locked ? ' locked' : '') + '">' +
      '<div class="rule-head">' + sev + '<code>' + esc(hit.ruleId) + '</code>' +
      '<strong>' + esc(hit.title) + '</strong>' +
      '<span class="tiny muted">置信度 ' + pct + '%</span>' +
      (locked ? '<span class="badge">待解锁</span>' : '') +
      '</div>' +
      body +
      '<p class="tiny muted">命中条件：' + esc(hit.matchedBy.join(' / ')) + '</p>' +
      '</li>'
    );
  }

  async function renderRules(chart) {
    const host = $('rules');
    if (!host) {
      return;
    }
    const state = await Rules.load();
    if (state.status === Rules.STATUS.INVALID) {
      host.innerHTML =
        '<div class="pending"><span class="badge">规则库异常</span>已读取到 ' + esc(state.source) +
        '，但结构不合法，本次不输出解读，也不会凭空生成文案。</div>';
      return;
    }
    if (state.status !== Rules.STATUS.READY) {
      host.innerHTML =
        '<div class="pending"><span class="badge">规则库缺失</span>未读取到 assets/rules.json，' +
        '本次不输出解读。请确认已从工程根启动静态服务（规则库与 Flutter 版共用同一份文件）。</div>';
      return;
    }
    const result = Rules.evaluate(state, { chart });
    const c = state.counts || { total: 0, bazi: 0, palm: 0, free: 0 };
    const freeCount = result.freeHits.length;
    const lockedCount = result.paidHitsLocked.length + result.paidHits.length;
    let html =
      '<p class="small muted">规则库 <code>' + esc(String(c.total)) + '</code> 条（八字 ' +
      esc(String(c.bazi)) + ' / 手相 ' + esc(String(c.palm)) + '），本次命中 ' +
      esc(String(result.hits.length)) + ' 条，' +
      (lockedCount
        ? '其中免费展示 ' + esc(String(freeCount)) + ' 条、待解锁 ' + esc(String(lockedCount)) + ' 条。'
        : '已全部免费展示。') +
      '</p>';
    if (!result.hits.length) {
      html += '<div class="pending"><span class="badge">无命中</span>本次四柱未命中已收录的条目，不额外生成解读。</div>';
      host.innerHTML = html;
      return;
    }
    html += '<ul class="rule-list">';
    for (const hit of result.freeHits) {
      html += ruleItem(hit, false);
    }
    for (const hit of result.paidHitsLocked) {
      html += ruleItem(hit, true);
    }
    for (const hit of result.paidHits) {
      html += ruleItem(hit, true);
    }
    html += '</ul>';
    html +=
      '<p class="tiny muted">解读仅描述性格倾向与行为模式，属传统文化娱乐向内容，不涉及寿命、疾病、灾祸、' +
      '具体财富金额与婚姻成败的判断，也不构成任何专业建议。</p>';
    host.innerHTML = html;
  }

  // ---------- 分享图：只喂四柱与五行计数，不含出生时间/城市 ----------
  function buildShareData(chart) {
    const order = (WuXing && WuXing.order) || ['木', '火', '土', '金', '水'];
    const count = chart.wuXingCount || {};
    const names = { year: '年柱', month: '月柱', day: '日柱', hour: '时柱' };
    const pillars = ['year', 'month', 'day', 'hour'].map((key) => {
      const p = chart.pillars[key] || {};
      return {
        key: key,
        label: names[key],
        gan: p.gan || '',
        zhi: p.zhi || '',
        ganWx: p.ganWuXing || '',
        zhiWx: p.zhiWuXing || '',
        shiShen: p.shiShen || '',
      };
    });

    let maxWx = order[0];
    let minWx = order[0];
    for (const wx of order) {
      if ((count[wx] || 0) > (count[maxWx] || 0)) maxWx = wx;
      if ((count[wx] || 0) < (count[minWx] || 0)) minWx = wx;
    }
    const dm = chart.dayMaster || {};
    const parts = [];
    if (dm.gan) parts.push('日主 ' + dm.gan + '（' + dm.wuXing + '·' + dm.yinYang + '）');
    parts.push('五行偏' + maxWx + '（' + (count[maxWx] || 0) + '/8）');
    parts.push(minWx + ' 最少（' + (count[minWx] || 0) + '/8）');

    return {
      kind: 'bazi',
      title: '八字四柱',
      subtitle: '公历或农历输入 · 真太阳时校正 · 本地计算',
      seal: '本地排盘',
      pillars: pillars,
      wuxing: count,
      conclusion: parts.join('｜'),
    };
  }

  function mountShare(chart) {
    const Card = root.XuanxueShareCard;
    if (!Card) return;
    Card.mount('shareHost', buildShareData(chart));
  }

  // ---------- 主流程 ----------
  let busy = false;

  async function onSubmit(event) {
    if (event) {
      event.preventDefault();
    }
    if (busy) {
      return;
    }
    const form = readForm();
    saveForm();
    const status = $('status');
    const btn = $('submit');
    busy = true;
    btn.disabled = true;
    status.className = 'status';
    status.textContent = '正在加载万年历数据并排盘…';

    try {
      const lunar = await Loader.load();
      const chart = Bazi.compute(toInput(form, null), toConfig(form), lunar);
      renderGrid(chart);
      renderWuXing(chart);
      renderSolar(chart);
      $('result').classList.remove('hidden');
      status.textContent = '排盘完成（本地计算，无网络请求）。';
      await renderRules(chart);
      mountShare(chart);
      if (history.replaceState) {
        history.replaceState(null, '', location.pathname + location.search);
      }
    } catch (e) {
      status.className = 'status error';
      status.textContent = '排盘失败：' + (e && e.message ? e.message : String(e));
    } finally {
      busy = false;
      btn.disabled = false;
    }
  }

  function init() {
    fillCities();
    restoreForm();
    $('form').addEventListener('submit', onSubmit);
    $('hourUnknown').addEventListener('change', () => {
      $('time').disabled = $('hourUnknown').checked;
    });
    $('calendar').addEventListener('change', () => {
      const hint = $('dateHint');
      if (hint) {
        hint.textContent = $('calendar').value === 'lunar' ? '按农历年月日填写（闰月请选农历日期后核对）' : '按公历年月日填写';
      }
    });
    // 打开页面后若表单已有完整值，直接展示一次结果，减少一次点击
    onSubmit(null);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
