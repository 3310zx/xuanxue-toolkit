// assets/js/app-name.js
// 姓名三才页交互层：接 name-engine.js（五格 / 三才计算）与 name-rules.js（25 种结构解读文案）。
// 隐私口径：姓名只在当前页面内存里参与计算，不写 localStorage、不进 URL、不发任何请求，刷新即清。
// 数据处置：表外字不猜笔画，缺字时由用户手动补填，补填值同样只存在内存里。
(function (root) {
  'use strict';

  const Engine = root.XuanxueNameEngine;
  const Rules = root.XuanxueNameRules;
  const Life = root.XuanxueNameLife;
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
      '<div class="card card--flat name-grid" data-grid="' + esc(g.key) + '">' +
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

  /** 一生四幕折线：等宽四段，纵轴为幕分，仅表相对高低；有出生年份时标当前位置。 */
  function lifeSvg(life) {
    const W = 640;
    const H = 210;
    const padL = 18;
    const padR = 18;
    const padT = 26;
    const padB = 46;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const minY = life.curve.minY;
    const maxY = life.curve.maxY;
    const yOf = (y) => padT + ((maxY - y) / (maxY - minY)) * innerH;
    const xOf = (t) => padL + t * innerW;
    const segW = innerW / life.acts.length;
    const now = life.current && life.current.status === 'ok' ? life.current : null;

    let s = '<svg class="life-curve" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="一生四幕结构折线：' +
      life.acts.map((a) => a.name + a.label + a.tendency).join('，') + '">';

    life.acts.forEach((a, i) => {
      const x = padL + i * segW;
      s +=
        '<rect x="' + x + '" y="' + padT + '" width="' + segW + '" height="' + innerH + '" class="life-seg' +
        (now && now.actIndex === i ? ' is-now' : '') + '"></rect>';
      s +=
        '<text x="' + (x + segW / 2) + '" y="' + (H - 26) + '" class="life-seg-name" text-anchor="middle">' +
        esc(a.name) + '</text>';
      s +=
        '<text x="' + (x + segW / 2) + '" y="' + (H - 10) + '" class="life-seg-age" text-anchor="middle">' +
        esc(a.label) + '</text>';
    });

    const y0 = yOf(0);
    s +=
      '<line x1="' + padL + '" y1="' + y0 + '" x2="' + (W - padR) + '" y2="' + y0 + '" class="life-zero"></line>';

    const pts = life.curve.points.map((p) => xOf(p.x).toFixed(1) + ',' + yOf(p.y).toFixed(1));
    s += '<polyline points="' + pts.join(' ') + '" class="life-line"></polyline>';
    life.curve.points.forEach((p, i) => {
      s +=
        '<circle cx="' + xOf(p.x).toFixed(1) + '" cy="' + yOf(p.y).toFixed(1) + '" r="5.5" class="life-dot' +
        (now && now.actIndex === i ? ' is-now' : '') + '"></circle>';
    });

    if (now) {
      const cx = xOf(now.x).toFixed(1);
      s +=
        '<line x1="' + cx + '" y1="' + (padT - 4) + '" x2="' + cx + '" y2="' + (padT + innerH) + '" class="life-now-line"></line>';
      const anchor = Number(cx) > W - 140 ? 'end' : 'start';
      const tx = Number(cx) > W - 140 ? Number(cx) - 8 : Number(cx) + 8;
      s +=
        '<text x="' + tx + '" y="' + (padT - 12) + '" class="life-now-text" text-anchor="' + anchor + '">现在约 ' +
        esc(now.age) + ' 岁</text>';
    }

    s += '</svg>';
    return s;
  }

  function briefOf(g) {
    if (!g) return '—';
    const s = g.shuliN ? g.shuliN + ' ' + g.shuliName : '数理未收录';
    return esc(g.label) + ' ' + esc(g.value) + ' · ' + esc(g.wuxing || '—') + ' · ' + esc(s) +
      (g.grade ? ' <span class="badge">' + esc(g.grade) + '</span>' : '');
  }

  /** 一生四幕：四幕卡片 + 折线 + 四运交叉 + 边界披露。 */
  function renderLife(res, ex) {
    const host = $('birthYear');
    const birthYear = host ? String(host.value || '').trim() : '';
    const nowYear = new Date().getFullYear();
    const life = Life && Life.timeline ? Life.timeline(res, { birthYear: birthYear, nowYear: nowYear, sancai: ex }) : null;

    let html = '<h3 class="sec-h">一生四幕</h3>';
    if (!life) {
      html += pending('运程层未生成', '四运数据不完整，本次不输出运程解读，也不编造结论。');
      return html;
    }

    html +=
      '<p class="small muted">按五格自带的四运分段：前运（名的总画数）看前半段，主运（人格）为一生主轴，' +
      '副运（外格）为辅，后运（总格）看中晚年。五格体系本身没有大运流年排法，这里只给阶段结构倾向。</p>';

    html += lifeSvg(life);
    html += '<p class="tiny muted life-legend">纵轴为幕分（主导格分 + 辅格分 × 0.5），只表四幕之间的相对高低，不是吉凶分数。</p>';

    const linkTo = {};
    for (const l of life.links || []) linkTo[l.to] = l;

    life.acts.forEach((a, i) => {
      const isNow = life.current && life.current.status === 'ok' && life.current.actIndex === i;
      html +=
        '<article class="life-act" data-act="' + esc(a.key) + '">' +
        '<header class="la-head">' +
        '<span class="la-idx">' + (i + 1) + '</span>' +
        '<strong class="la-name">' + esc(a.name) + '</strong>' +
        '<span class="la-age">' + esc(a.label) + '</span>' +
        (isNow ? '<span class="badge la-now">当前</span>' : '') +
        '<span class="badge">' + esc(a.tendency) + '</span>' +
        '</header>';
      html += '<p class="la-grid">主导 ' + briefOf(a.lead) + '</p>';
      if (a.aux && a.auxWeight) {
        html += '<p class="la-grid">辅助 ' + briefOf(a.aux) + '</p>';
      } else if (a.aux && a.dupPreDi) {
        html +=
          '<p class="la-grid la-bg">辅助 ' + briefOf(a.aux) +
          '<span class="tiny muted">（与主导格同数，本幕不重复计权）</span></p>';
      } else if (a.aux) {
        html += '<p class="la-grid la-bg">背景 ' + briefOf(a.aux) + '<span class="tiny muted">（此幕只作背景，不单独判档）</span></p>';
      }
      html += '<p class="small">' + esc(a.text) + '</p>';
      html += '<p class="tiny muted">取格依据：' + esc(a.basis) + '</p>';
      const lk = linkTo[a.key];
      if (lk) {
        html +=
          '<p class="tiny muted la-link">承接自「' + esc(lk.fromName) + '」' + esc(lk.fromWuxing) + ' → ' +
          esc(lk.toWuxing) + '（' + esc(lk.label) + '）：' + esc(lk.phrase) + '</p>';
      }
      html += '</article>';
    });

    // 四运交叉
    const cross = life.cross;
    html += '<h4 class="life-h4">四运交叉</h4>';
    if (cross.quadrant) {
      html +=
        '<p class="sancai-title"><span class="badge">' + esc(cross.quadrant.tone) + '</span><strong>' +
        esc(cross.quadrant.title) + '</strong><span class="tiny muted">前运 ' + esc(cross.preTone) +
        ' × 主副运 ' + esc(cross.mvTone) + '</span></p>';
      html += '<p class="small">' + esc(cross.quadrant.text) + '</p>';
    } else {
      html += pending('交叉未取到', '四运档位不齐，本次不合成整体结论。');
    }
    if (cross.tail) {
      html += '<p class="small">' + esc(cross.tail.text) + '</p>';
    }
    if (cross.rules && cross.rules.length) {
      html += '<p class="tiny muted" style="margin-top:8px">命中的传统交叉口径（各家通行说法，仅作对照）：</p>';
      html += '<ul class="tiny muted name-notes">' + cross.rules.map((r) => '<li>' + esc(r.text) + '</li>').join('') + '</ul>';
    }

    // 当前位置
    if (life.current) {
      if (life.current.status === 'ok') {
        html +=
          '<p class="small life-now-note"><span class="badge">当前</span>按出生年份 ' + esc(life.current.birthYear) +
          ' 粗算约 ' + esc(life.current.age) + ' 岁，落在「' + esc(life.current.actName) + '」这一幕。' +
          '<span class="tiny muted">' + esc(life.current.note) + '</span></p>';
      } else if (life.current.status === 'invalid') {
        html += '<p class="tiny muted">' + esc(life.current.message) + '</p>';
      }
    }

    for (const c of life.conflicts || []) {
      html += '<div class="pending name-conflict"><span class="badge">' + esc(c.label || '口径不一致') + '</span>' + esc(c.message) + '</div>';
    }
    for (const n of life.boundaryNotes || []) {
      html += '<p class="tiny muted">' + esc(n.message) + '</p>';
    }
    if (life.preYunNote) {
      html += '<p class="tiny muted">' + esc(life.preYunNote) + '</p>';
    }
    if (life.waiNote) {
      html += '<p class="tiny muted">' + esc(life.waiNote) + '</p>';
    }
    html +=
      '<p class="tiny muted">' + esc(life.statement) + esc(life.boundary) + esc(life.birthYearNote) + '</p>';
    return html;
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

    // 4) 一生四幕（运程层）
    html += renderLife(res, ex);

    // 5) 笔画口径提示：一简对多繁、手动补填、复姓未配名等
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
    mountShare(res, ex);
  }

  // ---------- 分享图：五格 + 三才，姓名默认打码 ----------
  function maskName(name) {
    const a = Array.from(String(name || ''));
    if (a.length <= 1) return name || '';
    if (a.length === 2) return a[0] + '○';
    return a[0] + a.slice(1, -1).map(() => '○').join('') + a[a.length - 1];
  }

  function buildShareData(res, ex, showReal) {
    const grids = GRID_ORDER.map((k) => {
      const g = res.grids[k] || {};
      return {
        label: g.label || k,
        value: g.value === undefined ? '—' : g.value,
        wuxing: g.wuxing || '',
        grade: g.shuli ? g.shuli.grade : '',
      };
    });
    const fullName = res.name || '';
    return {
      kind: 'name',
      title: '名字五行',
      subtitle: '五格数理 · 三才结构 · 康熙笔画',
      seal: '五格解读',
      name: showReal ? fullName : maskName(fullName),
      nameNote: showReal ? '原样显示姓名' : '姓名默认打码，可原样显示',
      grids: grids,
      sancai: ex ? ex.key + ' · ' + ex.tendency : '',
      summary: ex ? ex.summary : '',
    };
  }

  function mountShare(res, ex) {
    const Card = root.XuanxueShareCard;
    if (!Card || !res || !res.grids) return;
    Card.mount('shareHost', buildShareData(res, ex, false));

    const row = document.querySelector('#shareHost .share-row');
    if (!row) return;
    const label = document.createElement('label');
    label.className = 'share-name-row tiny muted';
    label.innerHTML = '<input type="checkbox" id="shareRealName"> 原样显示姓名';
    row.appendChild(label);
    const box = label.querySelector('input');
    box.addEventListener('change', () => {
      root.__shareData = buildShareData(res, ex, box.checked);
    });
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
    // 出生年份只影响「当前所在幕」的标记，改完即时重算，不必重提表单
    const birth = $('birthYear');
    if (birth) {
      birth.addEventListener('change', () => {
        if (currentName) run(currentName);
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
