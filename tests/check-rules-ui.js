// tests/check-rules-ui.js
//
// 规则解读区实测：真实点一次排盘 / 选一个掌型，再从 DOM 里读回解读区文本，
// 断言「出现 ruleId + 出处 + 置信度」，而不是占位文案。
// 依赖：本地 8089 静态服务（站点根为工程根，页面在 /web-try/ 下）。
// 用法：node tests/check-rules-ui.js
'use strict';

const { spawn } = require('child_process');

// 站点挂载前缀可用 BASE_URL 覆盖：默认本地 8089 静态服务的 /web-try/
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8089/web-try';
// 站内已投放 AdSense：离线校验环境下外站脚本报错与页面自身无关，单独归入 external。
const EXTERNAL = /googlesyndication\.com|googleadservices\.com|doubleclick\.net|pagead2|adsbygoogle/;

const PORT = 9345;
const PROFILE = '/tmp/chrome-webtry-rules-profile';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(path) {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`);
  return res.json();
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    // Node 22 自带全局 WebSocket，无需外部依赖
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    const errors = [];
    const external = [];
    const requests = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString());
      if (msg.id && pending.has(msg.id)) {
        const { resolve: r, reject: j } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) {
          j(new Error(msg.error.message));
        } else {
          r(msg.result);
        }
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails || {};
        const frames = ((d.stackTrace && d.stackTrace.callFrames) || [])
          .map((fr) => fr.url || '')
          .join(' ');
        const where = [d.url || '', frames, (d.exception && d.exception.description) || ''].join(' ');
        const text = 'exception: ' + (d.text || '') + ' @ ' + where.trim();
        if (EXTERNAL.test(where)) external.push(text);
        else errors.push(text);
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        const line = 'console.error: ' + msg.params.args.map((a) => a.value || a.description || '').join(' ');
        if (EXTERNAL.test(line)) external.push(line);
        else errors.push(line);
      }
      if (msg.method === 'Network.requestWillBeSent') {
        requests.push(msg.params.request.url);
      }
    });
    ws.addEventListener('open', () =>
      resolve({
        send(method, params, sessionId) {
          const mid = ++id;
          const payload = { id: mid, method, params: params || {} };
          if (sessionId) payload.sessionId = sessionId;
          ws.send(JSON.stringify(payload));
          return new Promise((r, j) => pending.set(mid, { resolve: r, reject: j }));
        },
        errors,
        external,
        requests,
        close() {
          ws.close();
        },
      }),
    );
    ws.addEventListener('error', reject);
  });
}

async function runPage(client, url, actions, collect) {
  const { targetId } = await client.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await client.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => client.send(m, p, sessionId);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Page.navigate', { url });
  await sleep(2200);
  for (const act of actions) {
    await send('Runtime.evaluate', { expression: act, awaitPromise: true });
    await sleep(500);
  }
  await sleep(1200);
  const res = await send('Runtime.evaluate', {
    expression: collect,
    returnByValue: true,
    awaitPromise: true,
  });
  const value = res.result ? res.result.value : null;
  await client.send('Target.closeTarget', { targetId });
  return value;
}

(async () => {
  const chrome = spawn(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${PROFILE}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--window-size=1280,900',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  let version = null;
  for (let i = 0; i < 60; i += 1) {
    try {
      version = await getJson('/json/version');
      break;
    } catch (e) {
      await sleep(250);
    }
  }
  if (!version) {
    console.log(JSON.stringify({ error: 'chrome not ready' }));
    chrome.kill();
    process.exit(2);
  }

  const client = await connect(version.webSocketDebuggerUrl);
  const report = {};

  // 1) 八字：填默认输入 → 点排盘 → 读 #rules
  report.bazi = await runPage(
    client,
    BASE + '/try/',
    [
      `(() => {
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
        // 页面日期控件是 date/time（旧写法填 year/month/day 无效，实际一直跑默认 1990-01-01）。
        // 1990-01-09 10:00 日主属木：保证命中 BZ-WX-001（verified + citation 的样板 A）。
        set('date', '1990-01-09');
        set('time', '10:00');
        const city = document.getElementById('city');
        if (city && city.options.length) { city.selectedIndex = 0; }
        document.getElementById('submit').click();
        return true;
      })()`,
    ],
    `(() => {
      const box = document.getElementById('rules');
      const txt = box ? box.innerText.replace(/\\s+/g, ' ').trim() : '';
      return {
        hasBox: !!box,
        len: txt.length,
        ruleIds: (txt.match(/(BZ|PS)-[A-Z]{2}-\\d{3}/g) || []).slice(0, 12),
        hasEvidence: txt.includes('出处'),
        hasConfidence: txt.includes('置信度'),
        pending: txt.includes('待接入'),
        sample: txt.slice(0, 700),
        // C 方案：verified 条目应出现引用块，pending 条目只出现「出处待核」
        citationBlocks: box ? box.querySelectorAll('.citation').length : 0,
        citationQuotes: box
          ? Array.from(box.querySelectorAll('.citation-quote')).map((el) => el.innerText.trim())
          : [],
        citationPending: box ? box.querySelectorAll('.citation-pending').length : 0,
        citationLeak: box
          ? Array.from(box.querySelectorAll('.citation-pending')).some((el) =>
              /[「」]/.test(el.innerText))
          : false,
        cards: box ? box.querySelectorAll('.rule-item').length : 0,
        cards: box ? box.querySelectorAll('.rule-item').length : 0,
        split: (() => {
          if (!box) return null;
          const items = Array.from(box.querySelectorAll('.rule-item')).map((el) => ({
            locked: el.classList.contains('locked'),
            text: el.innerText.replace(/\\s+/g, ' ').trim(),
            hasCitation: !!el.querySelector('.citation, .citation-pending'),
          }));
          const lockedItems = items.filter((i) => i.locked);
          return {
            free: items.filter((i) => !i.locked).length,
            locked: lockedItems.length,
            lockedFirst: lockedItems.length ? lockedItems[0].text : '',
            lockedHasEvidence: lockedItems.some((i) => i.text.indexOf('出处') >= 0),
            lockedHasCitation: lockedItems.some((i) => i.hasCitation),
            lockedHasStub: lockedItems.some((i) => i.text.indexOf('解锁后可见') >= 0),
          };
        })(),
      };
    })()`,
  );

  // 2) 手相：选第一种掌型 → 读 #palmResult
  report.palm = await runPage(
    client,
    BASE + '/palm/',
    [
      `(() => {
        const first = document.querySelector('#palmTypes .palm-card');
        if (first) first.click();
        return !!first;
      })()`,
    ],
    `(() => {
      const box = document.getElementById('palmResult');
      const txt = box ? box.innerText.replace(/\\s+/g, ' ').trim() : '';
      return {
        hasBox: !!box,
        len: txt.length,
        ruleIds: (txt.match(/(BZ|PS)-[A-Z]{2}-\\d{3}/g) || []).slice(0, 12),
        hasEvidence: txt.includes('出处'),
        hasConfidence: txt.includes('置信度'),
        pending: txt.includes('待接入'),
        sample: txt.slice(0, 700),
        // C 方案：verified 条目应出现引用块，pending 条目只出现「出处待核」
        citationBlocks: box ? box.querySelectorAll('.citation').length : 0,
        citationQuotes: box
          ? Array.from(box.querySelectorAll('.citation-quote')).map((el) => el.innerText.trim())
          : [],
        citationPending: box ? box.querySelectorAll('.citation-pending').length : 0,
        citationLeak: box
          ? Array.from(box.querySelectorAll('.citation-pending')).some((el) =>
              /[「」]/.test(el.innerText))
          : false,
        cards: box ? box.querySelectorAll('.rule-item').length : 0,
        cards: box ? box.querySelectorAll('.rule-item').length : 0,
        split: (() => {
          if (!box) return null;
          const items = Array.from(box.querySelectorAll('.rule-item')).map((el) => ({
            locked: el.classList.contains('locked'),
            text: el.innerText.replace(/\\s+/g, ' ').trim(),
            hasCitation: !!el.querySelector('.citation, .citation-pending'),
          }));
          const lockedItems = items.filter((i) => i.locked);
          return {
            free: items.filter((i) => !i.locked).length,
            locked: lockedItems.length,
            lockedFirst: lockedItems.length ? lockedItems[0].text : '',
            lockedHasEvidence: lockedItems.some((i) => i.text.indexOf('出处') >= 0),
            lockedHasCitation: lockedItems.some((i) => i.hasCitation),
            lockedHasStub: lockedItems.some((i) => i.text.indexOf('解锁后可见') >= 0),
          };
        })(),
      };
    })()`,
  );

  report.errors = client.errors;
  report.external = client.external;
  // 只统计真实网络请求；data: URI 是内联图标，不算外部请求
  // 外站请求（AdSense / reCAPTCHA 等）由站内广告位产生，不属于页面自身行为，单独归入 externalRequests。
  const offsite = client.requests.filter((u) => /^https?:/i.test(u) && u.indexOf('127.0.0.1') < 0);
  report.requests = offsite.filter((u) => !EXTERNAL.test(u));
  report.externalRequests = offsite.filter((u) => EXTERNAL.test(u));
  report.rulesUrl = client.requests.filter((u) => u.indexOf('rules.json') >= 0);

  const ok =
    report.bazi.hasBox &&
    report.bazi.ruleIds.length > 0 &&
    report.bazi.hasEvidence &&
    report.bazi.hasConfidence &&
    !report.bazi.pending &&
    report.palm.hasBox &&
    report.palm.ruleIds.length > 0 &&
    report.palm.hasEvidence &&
    report.palm.hasConfidence &&
    !report.palm.pending &&
    report.bazi.split &&
    report.bazi.split.free >= 3 &&
    report.bazi.split.free <= 12 &&
    report.bazi.split.locked > 0 &&
    !report.bazi.split.lockedHasEvidence &&
    !report.bazi.split.lockedHasStub &&
    !report.bazi.split.lockedHasCitation &&
    // 样板 A（BZ-WX-001，verified）必须渲染出摘句引用块
    report.bazi.citationBlocks >= 1 &&
    report.bazi.citationQuotes.some((q) => q.indexOf('木为少阳，性腾上而无所止。') >= 0) &&
    // pending 条目不得泄露摘句（只显示「出处待核」）
    !report.bazi.citationLeak &&
    report.palm.split &&
    report.palm.split.free >= 5 &&
    report.palm.split.free <= 12 &&
    !report.palm.split.lockedHasEvidence &&
    !report.palm.split.lockedHasStub &&
    !report.palm.split.lockedHasCitation &&
    !report.palm.citationLeak &&
    report.errors.length === 0 &&
    // 站内已投放 AdSense，离线校验必然产生外站请求与脚本报错，已分别归入
    // external / externalRequests 仅作披露；这里只要求站内规则库链路正常加载。
    report.rulesUrl.length > 0;

  report.result = ok ? 'PASSED' : 'FAILED';
  console.log(JSON.stringify(report, null, 2));
  client.close();
  chrome.kill();
  process.exit(ok ? 0 : 1);
})();
