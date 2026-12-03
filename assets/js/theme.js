// assets/js/theme.js
// 三态主题（system / light / dark）+ 持久化，键名为 app_theme_mode（§3.3）。
// 另负责导航高亮与页脚年份，避免每页写内联脚本。
(function (root) {
  'use strict';

  const STORAGE_KEY = 'app_theme_mode';
  const MODES = ['system', 'light', 'dark'];

  function read() {
    try {
      const v = localStorage.getItem(STORAGE_KEY);
      return MODES.indexOf(v) >= 0 ? v : 'system';
    } catch (e) {
      return 'system';
    }
  }

  function write(mode) {
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch (e) {
      /* 隐私模式下静默降级：本次会话仍生效 */
    }
  }

  function apply(mode) {
    const el = document.documentElement;
    if (mode === 'system') {
      el.removeAttribute('data-theme');
      el.setAttribute('data-theme-mode', 'system');
    } else {
      el.setAttribute('data-theme', mode);
      el.setAttribute('data-theme-mode', mode);
    }
    for (const btn of document.querySelectorAll('[data-theme-mode-btn]')) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-theme-mode-btn') === mode ? 'true' : 'false');
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      const dark = mode === 'dark' || (mode === 'system' && root.matchMedia('(prefers-color-scheme: dark)').matches);
      meta.setAttribute('content', dark ? '#14120F' : '#FBF8F2');
    }
  }

  function set(mode) {
    if (MODES.indexOf(mode) < 0) {
      return;
    }
    write(mode);
    apply(mode);
  }

  function init() {
    apply(read());
    for (const btn of document.querySelectorAll('[data-theme-mode-btn]')) {
      btn.addEventListener('click', () => set(btn.getAttribute('data-theme-mode-btn')));
    }
    // 系统主题变化时，system 态需即时跟随
    const mq = root.matchMedia ? root.matchMedia('(prefers-color-scheme: dark)') : null;
    if (mq && mq.addEventListener) {
      mq.addEventListener('change', () => {
        if (read() === 'system') {
          apply('system');
        }
      });
    }
    // 导航高亮
    const here = location.pathname.replace(/\/index\.html$/, '/');
    for (const a of document.querySelectorAll('.nav a')) {
      const href = a.getAttribute('href');
      if (!href) {
        continue;
      }
      const target = new URL(href, location.href).pathname.replace(/\/index\.html$/, '/');
      if (target === here) {
        a.setAttribute('aria-current', 'page');
      }
    }
  }

  const api = { STORAGE_KEY, MODES, read, set, apply, init };
  root.XuanxueTheme = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
