// 移动端视口验收：390x844 模拟，检查横向溢出与四柱网格可用性
// 站内已投放 AdSense：离线校验环境下外站脚本报错与页面自身无关，单独归入 external。
const EXTERNAL = /googlesyndication\.com|googleadservices\.com|doubleclick\.net|pagead2|adsbygoogle/;
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9341;
// 站点挂载前缀可用 BASE_URL 覆盖：默认本地 8089 静态服务的 /web-try/
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8089/web-try';
const urls = ['/', '/try/', '/palm/', '/name/', '/auspicious-date/', '/auspicious-date/?event=marriage&start=2026-12-24&end=2026-12-26', '/tests/parity.html'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const profile = path.join(process.argv[2] || '/tmp', 'chrome-webtry-mobile');
  fs.rmSync(profile, { recursive: true, force: true });
  const child = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank',
  ], { stdio: 'ignore' });

  let version = null;
  for (let i = 0; i < 60; i++) {
    try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); break; }
    catch (e) { await sleep(250); }
  }
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const errors = [];
  const external = [];
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails || {};
      const frames = ((d.stackTrace && d.stackTrace.callFrames) || []).map((fr) => fr.url || '').join(' ');
      const where = [d.url || '', frames].join(' ');
      if (EXTERNAL.test(where)) external.push('exception: ' + where.trim());
      else errors.push(d.text);
    }
    else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      const line = msg.params.args.map((a) => a.value || a.description || '').join(' ');
      if (EXTERNAL.test(line)) external.push('console.error: ' + line);
      else errors.push('console.error: ' + line);
    }
  };
  const send = (method, params, sessionId) => new Promise((res) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params: params || {}, sessionId }));
  });

  const t = await send('Target.createTarget', { url: 'about:blank' });
  const a = await send('Target.attachToTarget', { targetId: t.result.targetId, flatten: true });
  const sid = a.result.sessionId;
  await send('Page.enable', {}, sid);
  await send('Network.enable', {}, sid);
  await send('Network.setCacheDisabled', { cacheDisabled: true }, sid);
  await send('Runtime.enable', {}, sid);
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
  }, sid);

  const out = [];
  for (const u of urls) {
    await send('Page.navigate', { url: BASE + u + '?v=' + Date.now() }, sid);
    await sleep(2400);
    const r = await send('Runtime.evaluate', {
      expression: `(() => {
        const doc = document.documentElement;
        const g = document.getElementById('grid');
        const cells = g ? [...g.querySelectorAll('.cell')] : [];
        const bad = cells.filter(c => c.scrollWidth > c.clientWidth + 1 || c.scrollHeight > c.clientHeight + 1).length;
        return JSON.stringify({
          scrollW: doc.scrollWidth, clientW: doc.clientWidth,
          overflowX: doc.scrollWidth > doc.clientWidth,
          gridW: g ? Math.round(g.getBoundingClientRect().width) : null,
          cells: cells.length, overflowCells: bad,
          cols: g ? getComputedStyle(g).gridTemplateColumns : null,
          sticky: ['.ad-sticky', '#adSticky'].map((sel) => {
            const el = document.querySelector(sel);
            if (!el) return null;
            const cs = getComputedStyle(el);
            return { sel, display: cs.display, hidden: el.hasAttribute('hidden'), w: Math.round(el.getBoundingClientRect().width) };
          }).filter(Boolean)
        });
      })()`, returnByValue: true,
    }, sid);
    out.push({ url: u, ...JSON.parse(r.result.result.value) });
  }
  console.log(JSON.stringify({ viewport: '390x844 (DPR2)', results: out, errors, external }, null, 2));
  ws.close();
  child.kill();
}
main().catch((e) => { console.log(JSON.stringify({ fatal: String(e) })); process.exit(1); });
