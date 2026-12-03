// assets/js/lunar-loader.js
// lunar-javascript（本地 vendor，1.7.8）按需懒加载。
// 目的：首屏关键资源只含 HTML/CSS/自身 JS；lunar 单文件约 103KB gzip，仅在真正排盘时加载。
// 禁止 CDN 外链：路径固定指向 vendor/lunar-1.7.8.js（相对本文件的 URL 推导）。
(function (root) {
  'use strict';

  const self = document.currentScript;
  const baseUrl = self && self.src ? self.src.replace(/lunar-loader\.js(?:\?.*)?$/, '') : '../assets/js/';
  const vendorUrl = baseUrl + '../vendor/lunar-1.7.8.js';
  let pending = null;

  function pick() {
    if (!root.Solar || !root.Lunar || !root.LunarUtil) {
      throw new Error('lunar 库已加载但缺少 Solar/Lunar/LunarUtil 导出');
    }
    return { Solar: root.Solar, Lunar: root.Lunar, LunarUtil: root.LunarUtil };
  }

  function load() {
    if (pending) {
      return pending;
    }
    pending = new Promise((resolve, reject) => {
      if (root.Solar && root.Lunar && root.LunarUtil) {
        resolve(pick());
        return;
      }
      const tag = document.createElement('script');
      tag.src = vendorUrl;
      tag.async = true;
      tag.dataset.vendor = 'lunar-javascript';
      tag.onload = () => {
        try {
          resolve(pick());
        } catch (e) {
          reject(e);
        }
      };
      tag.onerror = () => reject(new Error('lunar 库加载失败：' + vendorUrl));
      document.head.appendChild(tag);
    });
    return pending;
  }

  const api = { load, vendorUrl };
  root.XuanxueLunarLoader = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
