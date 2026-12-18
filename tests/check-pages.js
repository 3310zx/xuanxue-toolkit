// 无头 Chrome + CDP 检查：页面可访问、控制台无报错、关键 DOM 存在、无外部网络请求
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9343;
// 站点挂载前缀可用 BASE_URL 覆盖：默认本地 8089 静态服务的 /web-try/
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8089/web-try';

const pages = [
  { name: 'index', url: BASE + '/', expect: ['main h1', '.nav a', '[data-theme-mode-btn]'], collect: "document.querySelector('h1').textContent" },
  { name: 'try', url: BASE + '/try/', expect: ['#grid .cell', '#wuxing', '#solar', '#rules', '.ad-slot', '#city option'], collect: "document.getElementById('grid').innerText.replace(/\\s+/g,' ').slice(0,400)" },
  { name: 'palm', url: BASE + '/palm/', expect: ['.palm-card', '#palmResult', '.ad-slot'], collect: "document.querySelectorAll('.palm-card').length + ' cards'" },
  { name: 'solar-time', url: BASE + '/solar-time/', expect: ['#stForm', '#stDate', '#stTime', '#stCity', '#stLongitude', '#stSubmit', '#stResult', '#stKv', '[data-theme-mode-btn]'], collect: "document.getElementById('stCity').querySelectorAll('option').length + ' city options|' + (document.getElementById('stResult').classList.contains('hidden') ? 'result hidden' : 'result shown')" },
  { name: 'name', url: BASE + '/name/', expect: ['#nameForm', '#nameInput', '#nameResult', '.ad-slot', '.faq-item'], collect: "document.querySelectorAll('.name-grid').length + ' grids|' + document.querySelectorAll('.faq-item').length + ' faq|' + (document.querySelector('#nameResult .pending') ? 'pending' : 'filled')" },
  { name: 'parity', url: BASE + '/tests/parity.html', expect: ['.parity tbody tr', '#summary'], collect: "document.getElementById('summary').textContent + ' | ' + document.getElementById('status').textContent" },
];

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function main() {
  const profile = path.join(process.argv[2] || '/tmp', 'chrome-webtry-profile');
  fs.rmSync(profile, { recursive: true, force: true });
  const child = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1280,900',
    'about:blank',
  ], { stdio: 'ignore' });

  let version = null;
  for (let i = 0; i < 60; i++) {
    try {
      version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
      break;
    } catch (e) { await sleep(250); }
  }
  if (!version) { console.log(JSON.stringify({ error: 'chrome not ready' })); child.kill(); process.exit(2); }

  const ws = new WebSocket(version.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const events = [];
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    else if (msg.method) events.push(msg);
  };
  const send = (method, params, sessionId) => new Promise((res) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params: params || {}, sessionId }));
  });

  const t = await send('Target.createTarget', { url: 'about:blank' });
  const targetId = t.result.targetId;
  const a = await send('Target.attachToTarget', { targetId, flatten: true });
  const sid = a.result.sessionId;

  await send('Page.enable', {}, sid);
  await send('Network.enable', {}, sid);
  await send('Network.setCacheDisabled', { cacheDisabled: true }, sid);
  await send('Runtime.enable', {}, sid);
  await send('Log.enable', {}, sid);
  await send('Network.enable', {}, sid);

  const report = [];
  for (const p of pages) {
    events.length = 0;
    await send('Page.navigate', { url: p.url }, sid);
    await sleep(2600);
    const evalRes = await send('Runtime.evaluate', {
      expression: `(() => {
        const sel = ${JSON.stringify(p.expect)};
        const counts = {};
        for (const s of sel) counts[s] = document.querySelectorAll(s).length;
        return JSON.stringify({
          title: document.title,
          desc: (document.querySelector('meta[name=description]')||{}).content || '',
          og: (document.querySelector('meta[property="og:title"]')||{}).content || '',
          lang: document.documentElement.lang,
          jsonld: !!document.querySelector('script[type="application/ld+json"]'),
          counts,
          sample: ${p.collect},
          theme: document.documentElement.getAttribute('data-theme'),
          navCurrent: document.querySelectorAll('.nav a[aria-current=page]').length
        });
      })()`,
      returnByValue: true,
    }, sid);
    const data = JSON.parse(evalRes.result.result.value);
    const errors = [];
    for (const ev of events) {
      if (ev.method === 'Runtime.consoleAPICalled' && ev.params.type === 'error') {
        errors.push('console.error: ' + ev.params.args.map((x) => x.value || x.description || '').join(' '));
      }
      if (ev.method === 'Runtime.exceptionThrown') {
        errors.push('exception: ' + (ev.params.exceptionDetails.exception?.description || ev.params.exceptionDetails.text));
      }
      if (ev.method === 'Log.entryAdded' && ev.params.entry.level === 'error') {
        errors.push('log: ' + ev.params.entry.text + ' ' + (ev.params.entry.url || ''));
      }
    }
    const requests = events.filter((e) => e.method === 'Network.requestWillBeSent').map((e) => e.params.request.url);
    // 「外部」按同源判定：规则库在站点根 /assets/rules.json，不在 /web-try/ 前缀下，但仍是本地同源请求
    const origin = new URL(BASE).origin;
    const external = requests.filter(
      (u) => !u.startsWith('data:') && !u.startsWith('about:') && !u.startsWith(origin),
    );
    report.push({ page: p.name, url: p.url, data, errors, requestCount: requests.length, external });
  }

  // 主题切换验证：深色按钮
  await send('Page.navigate', { url: BASE + '/try/' }, sid);
  await sleep(2200);
  const themeCheck = await send('Runtime.evaluate', {
    expression: `(() => {
      const btn = document.querySelector('[data-theme-mode-btn="dark"]');
      btn.click();
      const dark = document.documentElement.getAttribute('data-theme');
      const stored = localStorage.getItem('app_theme_mode');
      const bg = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
      const light = document.querySelector('[data-theme-mode-btn="light"]');
      light.click();
      return JSON.stringify({ dark, stored, bg, afterLight: document.documentElement.getAttribute('data-theme') });
    })()`,
    returnByValue: true,
  }, sid);

  // 溢出检查：四柱网格与页面横向滚动
  const overflow = await send('Runtime.evaluate', {
    expression: `(() => {
      const g = document.getElementById('grid');
      const r = g.getBoundingClientRect();
      const cells = [...g.querySelectorAll('.cell')];
      const bad = cells.filter(c => c.scrollWidth > c.clientWidth + 1 || c.scrollHeight > c.clientHeight + 1).length;
      return JSON.stringify({
        docScrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        gridW: Math.round(r.width),
        cells: cells.length,
        overflowCells: bad,
        cols: getComputedStyle(g).gridTemplateColumns
      });
    })()`,
    returnByValue: true,
  }, sid);

  console.log(JSON.stringify({ report, theme: JSON.parse(themeCheck.result.result.value), overflow: JSON.parse(overflow.result.result.value) }, null, 2));
  ws.close();
  child.kill();
}

main().catch((e) => { console.log(JSON.stringify({ fatal: String(e && e.stack || e) })); process.exit(1); });
