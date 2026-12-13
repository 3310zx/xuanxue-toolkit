/* assets/js/nav-overflow.js
 * Priority+ 自适应溢出导航（新增文件，零依赖、无构建步骤、ES5 语法，兼容旧浏览器）。
 *
 * 行为契约：
 *   - 视口 ≥720px：导航单行 nowrap，放不下的条目按“优先级从后往前”收进「更多」下拉；
 *   - 视口 <720px：整体不介入，恢复全部条目，沿用 base.css / home.css 既有换行行为；
 *   - 无溢出时「更多」按钮不渲染、不占位；
 *   - 交互：点击展开（禁止 hover 展开）、Esc 关闭并归还焦点、点击面板外部关闭、焦点移出关闭；
 *   - 可访问性：aria-haspopup / aria-expanded / aria-controls 同步，面板保持原导航顺序与 aria-current；
 *   - 当前页被收进「更多」时，按钮自身显示当前页高亮；
 *   - 滞回（hysteresis）避免拖拽窗口边缘时条目在栏内与下拉间抖动；
 *   - 字体加载完成、容器尺寸变化、断点切换时重算。
 */
(function () {
  'use strict';

  var MQ = '(min-width: 720px)';
  var HYSTERESIS = 8;   /* 滞回带，单位 px */
  var SAFETY = 1;       /* 取整安全余量，单位 px */
  var uid = 0;

  /* ---------- 工具函数 ---------- */

  function toArray(list) {
    return Array.prototype.slice.call(list || []);
  }

  function clampInt(v, min, max) {
    if (v < min) return min;
    if (v > max) return max;
    return v;
  }

  function normalizePath(pathname) {
    var p = String(pathname || '');
    if (!p) return '';
    p = p.replace(/\/index\.html$/, '/');
    if (!/\.[a-z0-9]+$/i.test(p) && !/\/$/.test(p)) p += '/';
    return p;
  }

  function isCurrentLink(link) {
    if (link.getAttribute('aria-current') === 'page') return true;
    var href = link.getAttribute('href');
    if (!href || href.charAt(0) === '#' || /^[a-z]+:/i.test(href)) return false;
    var target;
    try {
      target = new URL(href, window.location.href).pathname;
    } catch (e) {
      return false;
    }
    return normalizePath(target) === normalizePath(window.location.pathname);
  }

  /* ---------- 主逻辑 ---------- */

  function enhance(nav) {
    if (nav.dataset && nav.dataset.navOverflowReady === 'true') return;
    var wrap = nav.parentElement;
    if (!wrap) return;

    var items = toArray(nav.children).filter(function (el) {
      return el.tagName === 'A';
    });
    if (items.length < 2) return;

    var index = ++uid;
    var btnId = 'nav-overflow-btn-' + index;
    var panelId = 'nav-overflow-panel-' + index;

    /* 「更多」容器（按钮 + 面板）插在导航之后、主题切换之前 */
    var host = document.createElement('div');
    host.className = 'nav-overflow';
    host.hidden = true;

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nav-overflow__btn';
    btn.id = btnId;
    btn.setAttribute('aria-haspopup', 'true');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', panelId);
    btn.setAttribute('aria-label', '更多导航');
    btn.innerHTML = '<span class="nav-overflow__label">更多</span>' +
      '<span class="nav-overflow__chev" aria-hidden="true"></span>';

    var panel = document.createElement('div');
    panel.className = 'nav-overflow__panel';
    panel.id = panelId;
    panel.setAttribute('role', 'menu');
    panel.setAttribute('aria-labelledby', btnId);
    panel.hidden = true;

    host.appendChild(btn);
    host.appendChild(panel);
    nav.insertAdjacentElement('afterend', host);

    nav.classList.add('nav-overflow__list');
    if (nav.dataset) nav.dataset.navOverflowReady = 'true';

    var lastVisible = items.length;
    var panelOpen = false;
    var rafId = 0;
    var needReset = true;
    var applied = false;
    var syncing = false;
    var orderSeq = 0;

    /* ---------- 导航项清单（支持后续扩容） ---------- */

    function isLink(el) { return el.tagName === 'A'; }

    function ensureOrder() {
      for (var i = 0; i < items.length; i++) {
        if (!items[i].hasAttribute('data-nav-overflow-order')) {
          items[i].setAttribute('data-nav-overflow-order', String(orderSeq++));
        }
      }
    }

    /* 导航项增加/删除后重建清单：新增项按「追加到末尾」处理，然后整轮重算 */
    function syncItems() {
      if (syncing) return;
      var merged = toArray(nav.children).filter(isLink).concat(toArray(panel.children).filter(isLink));
      if (!merged.length) return;
      var fresh = merged.filter(function (el) { return !el.hasAttribute('data-nav-overflow-order'); });
      if (!fresh.length && merged.length === items.length) return;
      for (var i = 0; i < fresh.length; i++) {
        fresh[i].setAttribute('data-nav-overflow-order', String(orderSeq++));
      }
      merged.sort(function (a, b) {
        return parseFloat(a.getAttribute('data-nav-overflow-order')) -
          parseFloat(b.getAttribute('data-nav-overflow-order'));
      });
      syncing = true;
      closePanel(false);
      items = merged;
      applied = false;
      lastVisible = items.length;
      restoreAll();
      syncing = false;
      schedule(true);
    }

    /* ---------- 面板开关 ---------- */

    function focusablesInPanel() {
      return toArray(panel.querySelectorAll('a'));
    }

    function openPanel() {
      if (host.hidden || panelOpen) return;
      panel.hidden = false;
      panelOpen = true;
      btn.setAttribute('aria-expanded', 'true');
      document.addEventListener('pointerdown', onDocPointerDown, true);
      document.addEventListener('keydown', onDocKeyDown, true);
      host.addEventListener('focusout', onHostFocusOut);
      host.addEventListener('keydown', onHostKeyDown);
    }

    function closePanel(returnFocus) {
      if (panelOpen) {
        panel.hidden = true;
        panelOpen = false;
        btn.setAttribute('aria-expanded', 'false');
        document.removeEventListener('pointerdown', onDocPointerDown, true);
        document.removeEventListener('keydown', onDocKeyDown, true);
        host.removeEventListener('focusout', onHostFocusOut);
        host.removeEventListener('keydown', onHostKeyDown);
      }
      if (returnFocus) btn.focus();
    }

    function onDocPointerDown(e) {
      if (!host.contains(e.target)) closePanel(false);
    }

    function onDocKeyDown(e) {
      if (e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27) {
        e.preventDefault();
        closePanel(true);
      }
    }

    function onHostFocusOut(e) {
      var next = e.relatedTarget;
      if (!next || !host.contains(next)) closePanel(false);
    }

    function onHostKeyDown(e) {
      if (!panelOpen) return;
      var links = focusablesInPanel();
      if (!links.length) return;
      var idx = links.indexOf(document.activeElement);
      var key = e.key;
      if (key === 'ArrowDown' || key === 'Down' || e.keyCode === 40) {
        e.preventDefault();
        if (idx < 0) { links[0].focus(); return; }
        links[Math.min(idx + 1, links.length - 1)].focus();
      } else if (key === 'ArrowUp' || key === 'Up' || e.keyCode === 38) {
        e.preventDefault();
        if (idx <= 0) { btn.focus(); return; }
        links[idx - 1].focus();
      } else if (key === 'Home') {
        e.preventDefault();
        links[0].focus();
      } else if (key === 'End') {
        e.preventDefault();
        links[links.length - 1].focus();
      } else if (key === 'Tab' && !e.shiftKey && idx < 0) {
        /* 焦点在按钮上按 Tab：自然进入面板第一项 */
        e.preventDefault();
        links[0].focus();
      }
    }

    btn.addEventListener('click', function (e) {
      e.preventDefault();
      if (panelOpen) closePanel(false);
      else openPanel();
    });

    /* ---------- 测量与计算 ---------- */

    function restoreAll() {
      for (var i = 0; i < items.length; i++) {
        if (items[i].parentElement !== nav) nav.appendChild(items[i]);
        items[i].removeAttribute('role');
      }
      /* 保证「更多」容器紧跟导航之后（万一被其它脚本搬动） */
      if (host.previousElementSibling !== nav) {
        nav.insertAdjacentElement('afterend', host);
      }
    }

    function measure() {
      closePanel(false);
      restoreAll();
      host.hidden = true;

      var navWidth = nav.getBoundingClientRect().width;
      var cs = window.getComputedStyle(nav);
      var gap = parseFloat(cs.columnGap || cs.gap || '0');
      if (!isFinite(gap) || gap < 0) gap = 0;

      var widths = [];
      var total = 0;
      for (var i = 0; i < items.length; i++) {
        var w = items[i].getBoundingClientRect().width;
        widths.push(w);
        total += w;
      }
      if (widths.length > 1) total += gap * (widths.length - 1);

      return { avail: navWidth, gap: gap, widths: widths, total: total };
    }

    function decide(m, reset) {
      var n = m.widths.length;
      if (m.avail <= 0) return n;

      /* 测量「更多」按钮宽度（临时显示） */
      host.hidden = false;
      var moreWidth = host.getBoundingClientRect().width;
      host.hidden = true;
      if (!moreWidth) return n;

      var prefix = [0];
      for (var i = 0; i < n; i++) prefix.push(prefix[i] + m.widths[i]);

      /* need(k)：常驻 k 条 + 「更多」的占位宽度
         = 前 k 条宽度和 + 条目间 gap*(k-1) + 末条与「更多」之间 gap + More 宽度
         need(n)：全部常驻、不出现「更多」 */
      function need(k) {
        if (k >= n) return m.total;
        return moreWidth + m.gap * k + prefix[k];
      }

      var avail = m.avail - SAFETY;
      var k = (reset || !applied) ? n : clampInt(lastVisible, 0, n);
      /* 1) 当前配置真放不下才收：收的阈值 = 精确溢出，避免把正常余量误判成溢出 */
      while (k > 0 && need(k) > avail) k--;
      /* 2) 放出条目要多留 HYSTERESIS：与第 1 步形成上下两个不同阈值，杜绝抖动 */
      while (k < n && need(k + 1) + HYSTERESIS <= avail) k++;
      return clampInt(k, 0, n);
    }

    function apply(k) {
      var n = items.length;
      if (k >= n) {
        closePanel(false);
        host.hidden = true;
        btn.setAttribute('aria-label', '更多导航');
        btn.removeAttribute('aria-current');
        btn.classList.remove('is-current');
        return;
      }

      host.hidden = false;
      /* 逆序插入，保持原导航顺序 */
      for (var i = n - 1; i >= k; i--) {
        if (items[i].parentElement !== panel) panel.insertBefore(items[i], panel.firstChild);
        items[i].setAttribute('role', 'menuitem');
      }

      var currentInPanel = false;
      for (var j = k; j < n; j++) {
        if (isCurrentLink(items[j])) { currentInPanel = true; break; }
      }
      if (currentInPanel) {
        btn.classList.add('is-current');
        btn.setAttribute('aria-current', 'page');
        btn.setAttribute('aria-label', '更多导航，当前页在本菜单内');
      } else {
        btn.classList.remove('is-current');
        btn.removeAttribute('aria-current');
        btn.setAttribute('aria-label', '更多导航');
      }
    }

    function run(reset) {
      if (!window.matchMedia(MQ).matches) { disable(); return; }
      var m = measure();
      var k = decide(m, reset);
      apply(k);
      lastVisible = k;
      applied = true;
    }

    function disable() {
      if (rafId) { window.cancelAnimationFrame(rafId); rafId = 0; }
      closePanel(false);
      restoreAll();
      host.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      lastVisible = items.length;
      applied = false;
      needReset = true;
    }

    function schedule(reset) {
      if (reset) needReset = true;
      if (rafId) return;
      rafId = window.requestAnimationFrame(function () {
        rafId = 0;
        var resetNow = needReset;
        needReset = false;
        run(resetNow);
      });
    }

    /* ---------- 触发重算 ---------- */

    var mql = window.matchMedia(MQ);
    function onMqlChange() { schedule(true); }
    if (mql.addEventListener) mql.addEventListener('change', onMqlChange);
    else if (mql.addListener) mql.addListener(onMqlChange);

    window.addEventListener('resize', function () { schedule(false); }, { passive: true });
    window.addEventListener('orientationchange', function () { schedule(true); }, { passive: true });

    var lastWrapWidth = -1;
    if (window.ResizeObserver) {
      var ro = new window.ResizeObserver(function (entries) {
        var w = entries[0].contentRect.width;
        if (Math.abs(w - lastWrapWidth) <= 0.5) return;
        lastWrapWidth = w;
        schedule(false);
      });
      ro.observe(wrap);
    }

    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
      document.fonts.ready.then(function () { schedule(true); });
    }

    /* 导航项数量变化（后续扩容或脚本动态插入）时自动重建清单 */
    if (window.MutationObserver) {
      var mo = new window.MutationObserver(function () { syncItems(); });
      mo.observe(nav, { childList: true });
      mo.observe(panel, { childList: true });
    }

    ensureOrder();
    schedule(true);
  }

  function start() {
    var navs = document.querySelectorAll('nav.nav');
    for (var i = 0; i < navs.length; i++) enhance(navs[i]);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
