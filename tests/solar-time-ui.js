#!/usr/bin/env node
/**
 * tests/solar-time-ui.js
 * B 线 P0 UI 验收：真太阳时计算器在真实浏览器中的渲染、交互、无存储写入证据。
 *
 * 运行：
 *   python3 -m http.server 8089 --bind 127.0.0.1   # 在仓库根启动
 *   BASE_URL=http://127.0.0.1:8089 node tests/solar-time-ui.js [截图输出目录]
 *
 * 退出码：0 全部通过；1 存在失败；2 浏览器未就绪。
 * 依赖：本机 Google Chrome、Node 22+（内置 WebSocket/fetch）。不引入任何 npm 依赖。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8089';
const URL_PAGE = BASE + '/solar-time/';
const OUT_DIR = process.argv[2] || path.join(__dirname, '..', 'temp-shots');
const PORT = 9333;

let passed = 0;
const failures = [];

function check(name, condition, detail) {
  if (condition) { passed += 1; console.log('  PASS  ' + name + (detail ? '  → ' + detail : '')); }
  else { failures.push(name + (detail ? '  → ' + detail : '')); console.log('  FAIL  ' + name + (detail ? '  → ' + detail : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const profile = path.join(require('os').tmpdir(), 'chrome-solar-time-profile');
  fs.rmSync(profile, { recursive: true, force: true });

  const child = spawn(CHROME, [
    '--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--hide-scrollbars', '--window-size=1280,1000', 'about:blank',
  ], { stdio: 'ignore' });

  let version = null;
  for (let i = 0; i < 60; i += 1) {
    try { version = await (await fetch('http://127.0.0.1:' + PORT + '/json/version')).json(); break; }
    catch (e) { await sleep(250); }
  }
  if (!version) { child.kill(); console.log(JSON.stringify({ error: 'chrome not ready' })); process.exit(2); }

  const ws = new WebSocket(version.webSocketDebuggerUrl);
  let seq = 0;
  const pending = new Map();
  const consoleErrors = [];
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      consoleErrors.push(msg.params.args.map((a) => a.value || a.description || '').join(' '));
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(String(msg.params.exceptionDetails.exception && msg.params.exceptionDetails.exception.description || msg.params.exceptionDetails.text));
    }
  };
  const send = (method, params, sessionId) => new Promise((res) => {
    const id = ++seq;
    pending.set(id, (m) => res(m.result));
    ws.send(JSON.stringify({ id, method, params: params || {}, sessionId }));
  });

  const target = await send('Target.createTarget', { url: 'about:blank' });
  const attached = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  const sid = attached.sessionId;
  await send('Page.enable', {}, sid);
  await send('Runtime.enable', {}, sid);
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }, sid);
  await send('Page.navigate', { url: URL_PAGE }, sid);
  await sleep(2500);

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sid);
    if (r && r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r && r.result ? r.result.value : undefined;
  };

  console.log('\n=== 1. 首屏状态 ===');
  const first = await evaluate(`(() => {
    const g = (id) => document.getElementById(id);
    return {
      cityOptions: g('stCity').querySelectorAll('option').length,
      resultHidden: g('stResult').classList.contains('hidden'),
      kvRows: g('stKv').querySelectorAll('dt').length,
      storage: localStorage.length + sessionStorage.length,
      cookie: document.cookie,
      search: location.search,
      title: document.title,
      navCurrent: document.querySelectorAll('.nav a[aria-current="page"]').length,
      themeBtns: document.querySelectorAll('[data-theme-mode-btn]').length,
      adSlot: document.querySelectorAll('.ad-slot, ins.adsbygoogle').length,
    };
  })()`);
  check('城市下拉已填充（>40 个可选城市）', first.cityOptions > 40, first.cityOptions + ' 个 option');
  check('首屏结果卡隐藏', first.resultHidden === true);
  check('首屏无本地存储条目', first.storage === 0, 'storage=' + first.storage);
  const businessCookies = first.cookie.split(';').map((c) => c.trim().split('=')[0]).filter((n) => n && !/^_ga/.test(n) && n !== '_gid' && n !== '_gat');
  check('首屏无业务 cookie（GA4 站点既有 cookie 除外）', businessCookies.length === 0, businessCookies.join(',') || '仅 GA4');
  check('首屏 URL 无查询参数（D5 未实施）', first.search === '', JSON.stringify(first.search));
  check('主题切换按钮存在', first.themeBtns === 3, first.themeBtns + ' 个');
  check('未投放广告位（D10）', first.adSlot === 0, first.adSlot + ' 个');

  console.log('\n=== 2. 空表单提交的错误提示 ===');
  await evaluate(`document.getElementById('stSubmit').click()`);
  await sleep(400);
  const emptyState = await evaluate(`(() => {
    const s = document.getElementById('stStatus');
    return { text: s.textContent.trim(), cls: s.className, invalid: document.querySelectorAll('[aria-invalid="true"]').length, resultHidden: document.getElementById('stResult').classList.contains('hidden') };
  })()`);
  check('空表单提示错误文案', emptyState.text.length > 0, emptyState.text);
  check('空表单标出错误态', /error/.test(emptyState.cls), emptyState.cls);
  check('空表单标注 aria-invalid 字段', emptyState.invalid > 0, emptyState.invalid + ' 个');
  check('空表单不展示结果', emptyState.resultHidden === true);

  console.log('\n=== 3. 正常计算（上海 1990-12-15 23:30，round）===');
  await evaluate(`(() => {
    document.getElementById('stDate').value = '1990-12-15';
    document.getElementById('stTime').value = '23:30';
    document.getElementById('stCity').value = '310000';
    document.getElementById('stLongitude').value = '';
    const r = document.querySelector('input[name="stRounding"][value="round"]');
    if (r) r.checked = true;
    document.getElementById('stSubmit').click();
  })()`);
  await sleep(600);
  const filled = await evaluate(`(() => {
    const kv = [...document.querySelectorAll('#stKv dt')].map((dt) => ({ term: dt.textContent.trim(), value: dt.nextElementSibling ? dt.nextElementSibling.textContent.trim() : '' }));
    return {
      resultHidden: document.getElementById('stResult').classList.contains('hidden'),
      concl: document.getElementById('stConclMain').textContent.trim(),
      chips: [...document.querySelectorAll('#stChips .st-chip')].map((c) => c.textContent.trim()),
      rows: kv,
      note: document.getElementById('stNote').textContent.trim().slice(0, 120),
      formula: document.getElementById('stFormula').textContent.trim().slice(0, 200),
      warnHidden: document.getElementById('stRoundingWarn').classList.contains('hidden'),
      notices: document.getElementById('stNotices').textContent.trim(),
      storage: localStorage.length + sessionStorage.length,
      search: location.search,
      status: document.getElementById('stStatus').textContent.trim(),
    };
  })()`);
  check('结果卡已展示', filled.resultHidden === false);
  check('一句话结论非空', filled.concl.length > 10, filled.concl);
  check('结论 chip 至少 2 个', filled.chips.length >= 2, filled.chips.join(' / '));
  check('口径明细正好 13 行', filled.rows.length === 13, filled.rows.length + ' 行');
  check('明细顺序符合设计（出生地→指纹）', filled.rows[0].term.indexOf('出生地') === 0 && filled.rows[12].term.indexOf('指纹') >= 0,
    filled.rows[0].term + ' … ' + filled.rows[12].term);

  const fpText = String((filled.rows[12] || {}).value || '');
  // dd 内除指纹值外还挂了说明 <em>，故取文本前 8 位判断
  check('第 13 行以 8 位十六进制指纹开头', /^[0-9a-f]{8}/.test(fpText), fpText);
  check('第 13 行不含 Promise/object 文本', fpText.indexOf('Promise') < 0 && fpText.indexOf('object') < 0, fpText);
  check('明细各行值均不为空', filled.rows.every(function (r) { return String(r.value || '').trim() !== ''; }),
    filled.rows.length + ' 行');
  check('明细值全部非空', filled.rows.every((r) => r.value !== ''));
  check('真太阳时行含具体时刻', /真太阳时/.test(filled.rows[8].term) && /\d{1,2}:\d{2}/.test(filled.rows[8].value), filled.rows[8].value);
  check('时支行给出时支', /子|丑|寅|卯|辰|巳|午|未|申|酉|戌|亥/.test(filled.rows[9].value), filled.rows[9].value);
  check('边界行给出分钟距离', /分钟|边界/.test(filled.rows[10].value), filled.rows[10].value);
  check('公式区给出实际代入值', filled.formula.indexOf('经度校正 =') >= 0, filled.formula.slice(0, 60));
  check('提交后仍无本地存储条目', filled.storage === 0, 'storage=' + filled.storage);
  check('提交后 URL 仍无查询参数', filled.search === '', JSON.stringify(filled.search));

  console.log('\n=== 4. 取整口径差异（1990-06-15 01:54 上海）===');
  await evaluate(`(() => {
    document.getElementById('stDate').value = '1990-06-15';
    document.getElementById('stTime').value = '01:54';
    document.getElementById('stCity').value = '310000';
    document.getElementById('stSubmit').click();
  })()`);
  await sleep(500);
  const diffState = await evaluate(`(() => ({
    warnHidden: document.getElementById('stRoundingWarn').classList.contains('hidden'),
    warn: document.getElementById('stRoundingWarn').textContent.trim(),
    zhi: [...document.querySelectorAll('#stKv dt')].map((d)=>d.textContent.trim()).findIndex((t)=>t.indexOf('时支')>=0),
    zhiValue: document.getElementById('stKv').querySelectorAll('dd')[9].textContent.trim(),
  }))()`);
  check('取整口径差异警示可见（round/trunc 时支不同）', diffState.warnHidden === false, diffState.warn.slice(0, 90));

  console.log('\n=== 5. 自定义经度 ===');
  await evaluate(`(() => {
    document.getElementById('stDate').value = '2000-07-01';
    document.getElementById('stTime').value = '12:00';
    document.getElementById('stCity').value = '310000';
    document.getElementById('stLongitude').value = '87.617';
    document.getElementById('stSubmit').click();
  })()`);
  await sleep(500);
  const manual = await evaluate(`(() => {
    const dds = [...document.querySelectorAll('#stKv dd')].map((d)=>d.textContent.trim());
    return { lon: dds[1], correction: dds[5], storage: localStorage.length };
  })()`);
  check('自定义经度写入明细（87.617°E）', manual.lon.indexOf('87.617') >= 0, manual.lon);
  check('自定义经度改变经度校正值（约 −129.5 分钟）', /-129\.5|-129/.test(manual.correction), manual.correction);

  console.log('\n=== 5b. 负经度与零经度展示 ===');
  await evaluate(`(() => {
    document.getElementById('stLongitude').value = '-74.006';
    document.getElementById('stSubmit').click();
  })()`);
  await sleep(500);
  const westLon = await evaluate(`(() => {
    const dds = [...document.querySelectorAll('#stKv dd')].map((d)=>d.textContent.trim());
    const full = dds[1];
    return { lon: full.split(' / ')[0], full: full, correction: dds[5], hidden: document.getElementById('stResult').classList.contains('hidden') };
  })()`);
  check('负经度显示为西经（74.006°W 且值内不出现 °E）', /^74\.006°W$/.test(westLon.lon) && westLon.lon.indexOf('°E') < 0, westLon.lon);
  check('负经度经度校正为 −776.0 分钟', /-776\.0/.test(westLon.correction), westLon.correction);
  check('负经度照常出结果（未隐藏）', westLon.hidden === false);

  await evaluate(`(() => {
    document.getElementById('stLongitude').value = '0';
    document.getElementById('stSubmit').click();
  })()`);
  await sleep(500);
  const zeroLon = await evaluate(`(() => {
    const dds = [...document.querySelectorAll('#stKv dd')].map((d)=>d.textContent.trim());
    const full = dds[1];
    return { lon: full.split(' / ')[0], full: full, correction: dds[5] };
  })()`);
  check('零经度明确标注本初子午线且值内不含 °E/°W', /^0\.000°（本初子午线）$/.test(zeroLon.lon) && zeroLon.lon.indexOf('°E') < 0 && zeroLon.lon.indexOf('°W') < 0, zeroLon.lon);
  check('零经度经度校正为 −480.0 分钟', /-480\.0/.test(zeroLon.correction), zeroLon.correction);

  console.log('\n=== 6. 自定义经度超范围 ===');
  await evaluate(`(() => {
    document.getElementById('stLongitude').value = '200';
    document.getElementById('stForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  })()`);
  await sleep(400);
  const badLon = await evaluate(`(() => ({
    status: document.getElementById('stStatus').textContent.trim(),
    cls: document.getElementById('stStatus').className,
    invalid: document.getElementById('stLongitude').getAttribute('aria-invalid'),
    overflow: document.getElementById('stLongitude').validity.rangeOverflow,
    resultHidden: document.getElementById('stResult').classList.contains('hidden'),
  }))()`);
  check('经度 200 给出错误提示', /经度/.test(badLon.status), badLon.status);
  check('经度 200 标注 aria-invalid 或浏览器原生 rangeOverflow', badLon.invalid === 'true' || badLon.overflow === true, 'aria-invalid=' + String(badLon.invalid) + ', rangeOverflow=' + String(badLon.overflow));
  check('经度 200 不展示结果', badLon.resultHidden === true);

  console.log('\n=== 7. 示例按钮 + 深色模式 + 三档宽度截图 ===');
  await evaluate(`(() => {
    document.getElementById('stLongitude').value = '';
    const btn = document.querySelector('#stExamples .st-chip-btn');
    if (btn) btn.click();
  })()`);
  await sleep(500);
  const example = await evaluate(`(() => ({
    date: document.getElementById('stDate').value,
    time: document.getElementById('stTime').value,
    city: document.getElementById('stCity').value,
    shown: !document.getElementById('stResult').classList.contains('hidden'),
  }))()`);
  check('示例按钮可一键填充并计算', example.shown === true, JSON.stringify(example));

  const shots = [];
  for (const [label, width, height] of [['desktop-1280', 1280, 1000], ['tablet-768', 768, 1100], ['mobile-390', 390, 1400]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 500 }, sid);
    await sleep(500);
    const overflow = await evaluate(`(() => ({ scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth }))()`);
    check(label + ' 无横向溢出', overflow.scrollW <= overflow.clientW + 1, overflow.scrollW + 'px / ' + overflow.clientW + 'px');
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }, sid);
    const file = path.join(OUT_DIR, 'solar-time-' + label + '.png');
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    shots.push(file);
  }

  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 2, mobile: false }, sid);
  await evaluate(`(() => { const b = document.querySelector('[data-theme-mode-btn="dark"]'); if (b) b.click(); })()`);
  await sleep(600);
  const dark = await evaluate(`(() => ({
    mode: document.documentElement.getAttribute('data-theme') || document.body.getAttribute('data-theme'),
    bg: getComputedStyle(document.body).backgroundColor,
    storage: localStorage.length,
  }))()`);
  check('深色模式可切换', dark.mode === 'dark', JSON.stringify(dark));
  const darkShot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }, sid);
  const darkFile = path.join(OUT_DIR, 'solar-time-desktop-1280-dark.png');
  fs.writeFileSync(darkFile, Buffer.from(darkShot.data, 'base64'));
  shots.push(darkFile);

  // 深色模式点击主题按钮会写 localStorage，属站点既有 theme.js 行为，不在本页能力范围。
  await evaluate(`(() => { localStorage.clear(); sessionStorage.clear(); })()`);

  console.log('\n=== 8. 控制台错误 ===');
  const realErrors = consoleErrors.filter((e) => !/favicon|net::ERR|Failed to load resource/i.test(e));
  check('无 JS 控制台错误', realErrors.length === 0, realErrors.join(' | ') || '0 条');

  ws.close();
  child.kill();

  console.log('\n截图：');
  shots.forEach((s) => console.log('  ' + s));
  console.log('\n================ 汇总 ================');
  console.log('通过 ' + passed + ' 项，失败 ' + failures.length + ' 项');
  if (failures.length) { failures.forEach((f) => console.log('  - ' + f)); process.exit(1); }
  console.log('全部通过。');
}

main().catch((e) => { console.error(e); process.exit(1); });
