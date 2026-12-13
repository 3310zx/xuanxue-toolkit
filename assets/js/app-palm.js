// assets/js/app-palm.js
// 手型图鉴页：六型静态选择入口（首发不做图像识别、不采集照片）。
// 选择结果只存本地 localStorage，不上传；解读区由 assets/rules.json 命中的条目渲染（ruleId + 出处 + 置信度）。
(function (root) {
  'use strict';

  const Types = root.XuanxuePalmTypes;
  const Rules = root.XuanxueRules;
  const KEY = 'try_palm_type';

  const $ = (id) => document.getElementById(id);

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function read() {
    try {
      const v = localStorage.getItem(KEY);
      return Types.byWire(v) ? v : null;
    } catch (e) {
      return null;
    }
  }

  function save(wire) {
    try {
      localStorage.setItem(KEY, wire);
    } catch (e) {
      /* 隐私模式静默降级 */
    }
  }

  /** 古籍引用块：口径与八字页一致，verified 才出摘句，pending 只标「出处待核」。 */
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

  function renderCards() {
    const host = $('palmTypes');
    const selected = read();
    let html = '';
    for (const t of Types.TYPES) {
      const on = t.wire === selected ? 'true' : 'false';
      html +=
        '<button type="button" class="card card--flat palm-card" data-wire="' + esc(t.wire) + '" aria-pressed="' + on + '">' +
        '<h3>' + esc(t.label) + '</h3>' +
        '<div class="wx-tag">' + esc(t.shape) + '</div>' +
        '<ul>' + t.points.map((p) => '<li>' + esc(p) + '</li>').join('') + '</ul>' +
        '</button>';
    }
    host.innerHTML = html;
    for (const btn of host.querySelectorAll('.palm-card')) {
      btn.addEventListener('click', () => select(btn.getAttribute('data-wire')));
    }
  }

  async function renderResult() {
    const host = $('palmResult');
    const wire = read();
    if (!wire) {
      host.innerHTML = '<div class="pending"><span class="badge">未选择</span>对照上方六型观察要点，选出与你最接近的一型。</div>';
      return;
    }
    const t = Types.byWire(wire);
    const state = await Rules.load();
    let html = '<h2 style="margin-top:0">你的选择</h2>';
    html += '<p><strong>' + esc(t.label) + '</strong> <span class="tiny muted">wire: ' + esc(t.wire) + '</span></p>';
    html += '<p class="small muted">' + esc(t.shape) + '</p>';
    let result = null;
    if (state.status === Rules.STATUS.READY) {
      result = Rules.evaluate(state, { palmType: t.wire });
      const freeCount = result.freeHits.length;
      const lockedCount = result.paidHitsLocked.length + result.paidHits.length;
      html +=
        '<p class="small muted">规则库 <code>' + esc(String((state.counts || {}).total || 0)) + '</code> 条，' +
        '本型命中 ' + esc(String(result.hits.length)) + ' 条，' +
        (lockedCount
          ? '其中免费展示 ' + esc(String(freeCount)) + ' 条、待解锁 ' + esc(String(lockedCount)) + ' 条。'
          : '已全部免费展示。') +
        '</p>';
      if (!result.hits.length) {
        html +=
          '<div class="pending" style="margin-top:12px"><span class="badge">无命中</span>该掌型暂无已收录条目，不额外生成解读。</div>';
      } else {
        html += '<ul class="rule-list">';
        for (const hit of result.freeHits.concat(result.paidHitsLocked, result.paidHits)) {
          const locked = result.freeHits.indexOf(hit) < 0;
          const pct = Math.round((hit.confidence || 0) * 100);
          html +=
            '<li class="rule-item' + (locked ? ' locked' : '') + '">' +
            '<div class="rule-head">' +
            (hit.severity === 'CAUTION' ? '<span class="badge">需留意</span>' : '<span class="badge">倾向</span>') +
            '<code>' + esc(hit.ruleId) + '</code><strong>' + esc(hit.title) + '</strong>' +
            '<span class="tiny muted">置信度 ' + pct + '%</span>' +
            (locked ? '<span class="badge">待解锁</span>' : '') +
            '</div>' +
            (locked
              ? '<p class="small muted">' + esc(Rules.summary(hit.text)) + '</p>'
              : '<p class="small">' + esc(hit.text) + '</p>' +
                '<p class="tiny muted">出处：' + esc(hit.evidence) + '</p>' +
                citationBlock(hit)) +
            '<p class="tiny muted">命中条件：' + esc(hit.matchedBy.join(' / ')) + '</p>' +
            '</li>';
        }
        html += '</ul>';
        html +=
          '<p class="tiny muted">掌型解读仅描述手形倾向与常见行为模式，属传统文化娱乐向内容，不涉及寿命、疾病、' +
          '灾祸等判断，也不构成任何专业建议。</p>';
      }
    } else if (state.status === Rules.STATUS.INVALID) {
      html +=
        '<div class="pending" style="margin-top:12px"><span class="badge">规则库异常</span>已读取到 ' +
        esc(state.source) + '，但结构不合法，本次不输出解读。</div>';
    } else {
      html +=
        '<div class="pending" style="margin-top:12px"><span class="badge">规则库缺失</span>' +
        '未读取到 assets/rules.json，本次不输出解读，也不编造掌纹/神煞细节。</div>';
    }
    html +=
      '<p class="disclaimer" style="margin-top:14px">数据处置：本页未申请相机权限、未采集、未上传、未保存任何照片；' +
      '掌型选择仅作为本机偏好记录保存在浏览器 localStorage（键名 <code>try_palm_type</code>），可随时清除。</p>';
    host.innerHTML = html;
    mountShare(t, result);
  }

  // ---------- 分享图：掌型名称与观察要点，不含任何照片 ----------
  function mountShare(t, result) {
    const Card = root.XuanxueShareCard;
    if (!Card || !t) return;
    const freeCount = result && result.freeHits ? result.freeHits.length : 0;
    const hitCount = result && result.hits ? result.hits.length : 0;
    Card.mount('shareHost', {
      kind: 'palm',
      title: '掌型图鉴',
      subtitle: '六型对照自选 · 不收照片、不上传',
      seal: '掌型自选',
      label: t.label,
      shape: t.shape,
      points: t.points || [],
      types: (Types.TYPES || []).map((it) => ({ label: it.label, on: it.wire === t.wire })),
      stats: hitCount
        ? '已收录规则命中 ' + hitCount + ' 条，其中免费展示 ' + freeCount + ' 条'
        : '该掌型暂无已收录条目',
    });
  }

  function select(wire) {
    save(wire);
    for (const btn of document.querySelectorAll('.palm-card')) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-wire') === wire ? 'true' : 'false');
    }
    renderResult();
  }

  function init() {
    renderCards();
    renderResult();
    const clear = $('clearChoice');
    if (clear) {
      clear.addEventListener('click', (event) => {
        event.preventDefault();
        try {
          localStorage.removeItem(KEY);
        } catch (e) {
          /* 静默降级 */
        }
        renderCards();
        renderResult();
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
