// assets/js/rules-config.js
// 规则解读库接入开关。规则库单一来源为工程根 assets/rules.json（60 条：BAZI 43 + PALM 17），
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
  expectedTotal: 60,
  expectedBazi: 43,
  expectedPalm: 17,
  // §7.4：免费额度 3 条，按 confidence 降序取
  freeQuota: 3
};
