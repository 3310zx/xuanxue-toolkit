// 体积与 gzip 统计：按页面拆分首屏关键资源（不含懒加载的 lunar vendor）
const fs = require('node:fs');
const zlib = require('node:zlib');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const CSS = ['assets/css/wuxing-tokens.css', 'assets/css/base.css'];
const THEME = ['assets/js/theme.js'];

const pages = {
  'index.html（首页）': ['index.html', ...CSS, ...THEME],
  'try/index.html（八字排盘）': [
    'try/index.html', ...CSS, ...THEME,
    'assets/js/wall.js', 'assets/js/dst.js', 'assets/js/solar-time.js', 'assets/js/cities.js',
    'assets/js/wuxing-tokens.js', 'assets/js/bazi-engine.js', 'assets/js/lunar-loader.js',
    'assets/js/rules-config.js', 'assets/js/rules.js', 'assets/js/app-bazi.js',
  ],
  'palm/index.html（手型图鉴）': [
    'palm/index.html', ...CSS, ...THEME,
    'assets/js/palm-types.js', 'assets/js/rules-config.js', 'assets/js/rules.js', 'assets/js/app-palm.js',
  ],
  'tests/parity.html（口径校验）': [
    'tests/parity.html', ...CSS, ...THEME,
    'assets/js/wall.js', 'assets/js/dst.js', 'assets/js/solar-time.js', 'assets/js/cities.js',
    'assets/js/bazi-engine.js', 'assets/js/lunar-loader.js', 'assets/js/parity-runner.js',
    'tests/parity-expected.json',
  ],
};

const kb = (n) => (n / 1024).toFixed(1);
const rows = [];
let worst = 0;
for (const [label, files] of Object.entries(pages)) {
  let raw = 0;
  let gz = 0;
  for (const f of files) {
    const buf = fs.readFileSync(path.join(ROOT, f));
    raw += buf.length;
    gz += zlib.gzipSync(buf, { level: 9 }).length;
  }
  worst = Math.max(worst, gz);
  rows.push({ label, files: files.length, raw: kb(raw), gzip: kb(gz) });
}

const vendor = fs.readFileSync(path.join(ROOT, 'assets/vendor/lunar-1.7.8.js'));
console.log('首屏关键资源（不含懒加载 lunar vendor）');
for (const r of rows) console.log(`  ${r.label}: ${r.files} 个文件, 原始 ${r.raw} KB, gzip ${r.gzip} KB`);
console.log(`  首屏最大 gzip: ${kb(worst)} KB（预算 100 KB）`);
console.log(`懒加载 lunar-1.7.8.js: 原始 ${kb(vendor.length)} KB, gzip ${kb(zlib.gzipSync(vendor, { level: 9 }).length)} KB`);
console.log(JSON.stringify({ rows, worstGzipKB: kb(worst), lunarGzipKB: kb(zlib.gzipSync(vendor, { level: 9 }).length) }));
