// assets/js/rules-config.js
// 规则解读库接入开关。规则库单一来源为工程根 assets/rules.json（116 条：BAZI 99 + PALM 17），
// 严禁为 Web 另存裁剪版或子集：web-try 与 Flutter app 读取的是同一份文件。
window.XuanxueRulesConfig = {
  enabled: true,
  // 站点根（web-try/）为基准的规则库相对路径，由 rules.js 用脚本自身 URL 反推站点根后拼成绝对地址，
  // 因此 web-try/index.html 与 web-try/try/index.html 都能命中同一个文件。
  // 注意：siteRoot 已包含结尾斜杠，此处不得再写 ../，否则在 GitHub Pages 子路径部署
  // （/xuanxue-toolkit/）下会被解析到域名根而 404。
  siteRootAsset: 'assets/rules.json',
  // 兜底：脚本 URL 不可得时按文档相对路径依次尝试（站内页面都在 try/ 或 palm/ 子目录下）。
  paths: ['../../assets/rules.json'],
  expectedTotal: 116,
  expectedBazi: 99,
  expectedPalm: 17,
  // 软付费墙兜底上限：免费额度 12 条，按 confidence 降序取；超出部分仅展示标题 + 首句摘要。
  // v1.3 方案 C 后 FREE tier 池扩至 58 条（八字 53 + 手相 5），单次排盘命中的 FREE 条目
  // 实测最多 6 条（日主五行/阴阳 + 月支/月干 + 年支 + 时支），未填时辰为 5 条，
  // 因此本额度实际不触发，仅作为极端情况下的展示上限保留。
  freeQuota: 12
};
