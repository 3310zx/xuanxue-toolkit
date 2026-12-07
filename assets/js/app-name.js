// assets/js/app-name.js
// 姓名三才页交互层：接 name-engine.js（五格 / 三才计算）与 name-rules.js（25 种结构解读文案）。
// 隐私口径：姓名只在当前页面内存里参与计算，不写 localStorage、不进 URL、不发任何请求，刷新即清。
// 数据处置：表外字不猜笔画，缺字时由用户手动补填，补填值同样只存在内存里。
(function (root) {
  'use strict';

  const Engine = root.XuanxueNameEngine;
  const Rules = root.XuanxueNameRules;
  const $ = (id) => document.getElementById(id);

  const GRID_ORDER = ['tian', 'ren', 'di', 'wai', 'zong'];

  // 手动补填的康熙笔画（字 -> 笔画），只在内存中留存；换一个名字即清空。
  let manualStrokes = {};
  let currentName = '';

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function pending(badge, text) {
    return '<div class="pending"><span class="badge">' + esc(badge) + '</span>' + esc(text) + '</div>';
  }

  /** 单个格位卡片：格名 + 归位数 + 五行 + 数理名与档位。 */
  function gridCard(g) {
    const over = g.raw !== g.value;
    const s = g.shuli;
    let foot;
    if (s) {
      foot =
        '<span class="ng-name">' + esc(s.n) + ' ' + esc(s.name) + '</span>' +
        '<span class="badge">' + esc(s.grade) + '</span>';
    } else {
      foot = '<span class="ng-name">数理表未收录</span>';
    }
    return (
      '<div class="name-grid" data-grid="' + esc(g.key) + '">' +
      '<div class="ng-label">' + esc(g.label) + '</div>' +
      '<div class="ng-value">' + esc(g.value) + '<span class="ng-wx">' + esc(g.wuxing || '—') + '</span></div>' +
      (over ? '<div class="ng-raw">原 ' + esc(g.raw) + ' 画 → 归位 ' + esc(g.value) + '</div>' : '') +
      '<div class="ng-foot">' + foot + '</div>' +
      (s && s.disputed ? '<div class="ng-raw">该数各家表档位有出入</div>' : '') +
      '</div>'
    );
  }

  /** 三才轴：天格 → 人格 → 地格，箭头处标该段生克关系。 */
  function sancaiAxis(sancai) {
    const node = (label, wx) =>
      '<div class="sc-node"><span class="sc-label">' + esc(label) + '</span><strong>' + esc(wx || '—') + '</strong></div>';
    const arrow = (rel) =>
      '<span class="sc-arrow">' + esc((rel && rel.label) || '关系未取到') + ' →</span>';
    return (
      '<div class="sancai-axis">' +
      node('天格', sancai.tian) +
      arrow(sancai.tianToRen) +
      node('人格', sancai.ren) +
      arrow(sancai.renToDi) +
      node('地格', sancai.di) +
      '</div>'
    );
  }

  /** 缺字补填：表外字不猜笔画，交由用户填。 */
  function renderMissing(res) {
    const host = $('nameResult');
    const chars = (res.missing || []).slice();
    let html = '<div class="name-missing" id="nameMissing">';
    html +=
      '<p><span class="badge">待补笔画</span>「' +
      chars.map(esc).join('」「') +
      '」不在康熙笔画表内，可按你查到的笔画手动补填后重算。</p>';
    html += '<div class="name-missing-row">';
    for (const ch of chars) {
      html +=
        '<label class="field name-missing-field"><span>' +
        esc(ch) +
        ' 笔画</span><input type="number" min="1" max="64" step="1" inputmode="numeric" ' +
        'data-missing="' +
        esc(ch) +
        '" aria-label="' +
        esc(ch) +
        ' 的康熙笔画" placeholder="如 12"></label>';
    }
    html += '</div>';
    html += '<p><button class="btn" type="button" id="applyMissing">按补填值重算</button></p>';
    html +=
      '<p class="tiny muted">补填值只用于本次计算，不写入浏览器存储；表外字不猜笔画，是为了不让结果凭空生成。</p>';
    html += '</div>';
    host.innerHTML = html;
    const apply = $('applyMissing');
    if (apply) {
      apply.addEventListener('click', () => {
        let filled = 0;
        for (const el of host.querySelectorAll('input[data-missing]')) {
          const v = Number(el.value);
          if (Number.isFinite(v) && v >= 1) {
            manualStrokes[el.getAttribute('data-missing')] = Math.round(v);
            filled += 1;
          }
        }
        if (!filled) return;
        run(currentName);
      });
    }
  }

  function renderResult(res) {
    const host = $('nameResult');
    const sc = res.sancai;
    const ex = Rules && Rules.explain ? Rules.explain(res) : null;

    let html = '';
    // 1) 姓名与笔画明细
    html += '<h3 class="sec-h" style="margin-top:0">' + esc(res.name) + '</h3>';
    html +=
      '<p class="small muted">' +
      (res.surnameType === 'compound' ? '复姓' : '单姓') +
      ' ' +
      esc(res.surname) +
      ' + 名 ' +
      esc(res.given) +
      '；笔画（康熙笔画）：' +
      res.chars.map((c) => esc(c.char) + ' ' + esc(c.strokes) + ' 画').join(' · ') +
      '</p>';

    // 2) 五格
    html += '<h3 class="sec-h">五格与数理</h3>';
    html += '<div class="name-grids">' + GRID_ORDER.map((k) => gridCard(res.grids[k])).join('') + '</div>';
    html +=
      '<p class="tiny muted">数理档位取近代通行 81 数理表（吉 / 半吉 / 凶），各家口诀略有差异；' +
      '格值超过 81 时循环减 80 归位后查表。</p>';

    // 3) 三才结构
    html += '<h3 class="sec-h">三才结构</h3>';
    html += sancaiAxis(sc);
    if (!ex) {
      html += pending('数据不足', '三才五行未取到完整关系，本次不输出结构解读，也不编造结论。');
    } else {
      html +=
        '<p class="sancai-title"><span class="badge">' +
        esc(ex.tendency) +
        '</span><strong>' +
        esc(ex.title) +
        '</strong>' +
        '<span class="tiny muted">结构 ' +
        esc(ex.key) +
        ' · 结构分 ' +
        esc(ex.score) +
        '</span></p>';
      html += '<p class="small">' + esc(ex.summary) + '</p>';
      html += '<ul class="sancai-lines">' + ex.lines.map((l) => '<li>' + esc(l.text) + '</li>').join('') + '</ul>';
      html += '<p class="small muted">' + esc(ex.advice) + '</p>';
      for (const c of ex.conflicts || []) {
        html +=
          '<div class="pending name-conflict"><span class="badge">口径不一致</span>' + esc(c.message) + '</div>';
      }
      html += '<p class="tiny muted">' + esc(ex.statement) + esc(ex.boundary) + '</p>';
    }

    // 4) 笔画口径提示：一简对多繁、手动补填、复姓未配名等
    if (res.strokeNotes && res.strokeNotes.length) {
      html +=
        '<h3 class="sec-h">笔画口径提示</h3><ul class="tiny muted name-notes">' +
        res.strokeNotes.map((n) => '<li>' + esc(n.message) + '</li>').join('') +
        '</ul>';
    }
    if (res.traditionalChars && res.traditionalChars.length) {
      html +=
        '<p class="tiny muted">按繁体字形计的字符：' +
        res.traditionalChars
          .map((c) => esc(c.char) + '（' + esc(c.trad) + '）' + esc(c.strokes) + ' 画')
          .join(' · ') +
        '</p>';
    }
    for (const w of res.warnings || []) {
      html += '<p class="tiny muted">提示：' + esc(w.message) + '</p>';
    }

    html +=
      '<p class="disclaimer" style="margin-top:14px">本区只作结构解读与倾向参考：不做取名推荐、不打分、不承诺吉凶；' +
      '姓名仅在当前页面内存中参与计算，不写入浏览器存储、不进 URL、不发任何请求。</p>';
    host.innerHTML = html;
  }

  let currentDropped = [];

  /** 记录被清洗掉的非汉字字符，避免扩展区生僻字被静默丢弃后按错名字计算。 */
  function inspectDropped(raw) {
    if (!Engine || typeof Engine.isHan !== 'function') return [];
    const out = [];
    for (const ch of Array.from(String(raw || '').replace(/\s+/g, ''))) {
      if (ch === '·' || ch === '・' || ch === '•') continue;
      if (!Engine.isHan(ch)) out.push(ch);
    }
    return out;
  }

  function dropNote() {
    if (!currentDropped.length) return '';
    const uniq = [...new Set(currentDropped)];
    return (
      '<p class="name-notes name-dropped">已忽略 ' + currentDropped.length + ' 个非汉字字符（' +
      uniq.map(esc).join(' / ') + '）：本次只按「' + esc(currentName) + '」计算，不猜这些字的笔画；' +
      '如需连它们一起算，请先确认笔画后用「表外字补填」。</p>'
    );
  }

  function run(raw) {
    const host = $('nameResult');
    if (!host) return;
    if (!Engine) {
      host.innerHTML = pending('内核缺失', '未加载 name-engine.js，本次不输出结果。');
      return;
    }
    const name = Engine.normalizeName(raw);
    if (name !== currentName) {
      manualStrokes = {};
    }
    currentName = name;
    currentDropped = inspectDropped(raw);

    const res = Engine.compute(raw, { manualStrokes: manualStrokes });
    if (!res.ok) {
      if (res.code === 'missing-strokes') {
        renderMissing(res);
        host.insertAdjacentHTML('afterbegin', dropNote());
        return;
      }
      host.innerHTML = pending('无法计算', res.message || '输入不合法');
      host.insertAdjacentHTML('afterbegin', dropNote());
      return;
    }
    renderResult(res);
    host.insertAdjacentHTML('afterbegin', dropNote());
  }

  function init() {
    const form = $('nameForm');
    if (!form) return;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      run($('nameInput').value);
    });
    const clear = $('nameClear');
    if (clear) {
      clear.addEventListener('click', (event) => {
        event.preventDefault();
        $('nameInput').value = '';
        manualStrokes = {};
        currentName = '';
        $('nameResult').innerHTML = pending('待输入', '填入姓名后点「开始解读」，结果会出现在这里。');
        $('nameInput').focus();
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
