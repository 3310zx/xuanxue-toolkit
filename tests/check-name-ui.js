// tests/check-name-ui.js
// 姓名三才页交互实测：真实填姓名、真实提交、再从 DOM 读回五格与三才结构文本，
// 断言「五格数值对上内核算例」「缺字会要求手动补填」「姓名没有落进 localStorage」。
// 依赖：本地 8089 静态服务（站点根为工程根，页面在 /web-try/ 下）。
// 用法：node tests/check-name-ui.js
'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9347;
// 站点挂载前缀可用 BASE_URL 覆盖：默认本地 8089 静态服务的 /web-try/
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8089/web-try';
const PAGE = BASE + '/name/';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 三组内核算例锚点（与 tests/name-engine.js 一致）
const CASES = [
  { input: '王小明', expect: { tian: 6, ren: 8, di: 11, wai: 9, zong: 16 }, sancai: ['土', '金', '木'] },
  { input: '李刚', expect: { tian: 8, ren: 17, di: 11, wai: 2, zong: 17 }, sancai: ['金', '金', '木'] },
  { input: '欧阳明华', expect: { tian: 32, ren: 25, di: 22, wai: 29, zong: 54 }, sancai: ['木', '土', '木'] },
];

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
}

async function main() {
  const profile = path.join('/tmp', 'chrome-webtry-name-profile');
  fs.rmSync(profile, { recursive: true, force: true });
  const child = spawn(
    CHROME,
    [
      '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
      '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1280,900',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  let version = null;
  for (let i = 0; i < 60; i += 1) {
    try {
      version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
      break;
    } catch (e) {
      await sleep(250);
    }
  }
  if (!version) {
    console.log(JSON.stringify({ error: 'chrome not ready' }));
    child.kill();
    process.exit(2);
  }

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
  const a = await send('Target.attachToTarget', { targetId: t.result.targetId, flatten: true });
  const sid = a.result.sessionId;

  await send('Page.enable', {}, sid);
  await send('Network.enable', {}, sid);
  await send('Network.setCacheDisabled', { cacheDisabled: true }, sid);
  await send('Runtime.enable', {}, sid);
  await send('Log.enable', {}, sid);

  const evalPage = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sid);
    if (r.result && r.result.exceptionDetails) {
      const ex = r.result.exceptionDetails;
      const msg = (ex.exception && ex.exception.description) || ex.text || 'unknown';
      throw new Error('eval failed @' + ex.lineNumber + ':' + ex.columnNumber + ' -> ' + msg +
        '\n  expr: ' + expression.replace(/\s+/g, ' ').slice(0, 220));
    }
    return r.result.result.value;
  };

  events.length = 0;
  await send('Page.navigate', { url: PAGE }, sid);
  await sleep(2800);

  // 1) 初始态：占位提示，不预渲染结论
  const initial = JSON.parse(await evalPage(`JSON.stringify({
    title: document.title,
    desc: (document.querySelector('meta[name=description]')||{}).content || '',
    canonical: (document.querySelector('link[rel=canonical]')||{}).href || '',
    jsonld: document.querySelectorAll('script[type="application/ld+json"]').length,
    hasFaq: !!document.querySelector('#faq'),
    faqItems: document.querySelectorAll('.faq-item').length,
    placeholder: document.querySelectorAll('#nameResult .pending').length,
    grids: document.querySelectorAll('.name-grid').length,
    adSlot: document.querySelectorAll('.ad-slot').length,
    disclaimer: document.querySelectorAll('.disclaimer').length
  })`));
  check('title 含姓名三才且落在 /name/', /姓名/.test(initial.title) && /姓名三才/.test(initial.title), initial.title);
  check('description 非空且含放弃取名的边界', initial.desc.length > 60 && /不做取名推荐/.test(initial.desc), initial.desc.length + ' chars');
  check('canonical 指向 /name/', initial.canonical === 'https://3310zx.github.io/xuanxue-toolkit/name/', initial.canonical);
  check('FAQ 区块与 FAQPage/HowTo 结构化数据都在', initial.hasFaq && initial.faqItems >= 4 && initial.jsonld >= 2,
    'faq=' + initial.faqItems + ' jsonld=' + initial.jsonld);
  check('初始不渲染五格（无占位伪造结论）', initial.grids === 0 && initial.placeholder === 1);
  check('广告位与免责声明各一处', initial.adSlot === 1 && initial.disclaimer === 1,
    'ad=' + initial.adSlot + ' disclaimer=' + initial.disclaimer);

  // 2) 三组算例：真实提交表单后读五格与三才
  for (const c of CASES) {
    const out = JSON.parse(await evalPage(`(() => {
      const input = document.getElementById('nameInput');
      input.value = ${JSON.stringify(c.input)};
      document.getElementById('nameForm').requestSubmit();
      const grids = {};
      const wuxing = {};
      document.querySelectorAll('.name-grid').forEach((el) => {
        const key = el.getAttribute('data-grid');
        const v = el.querySelector('.ng-value');
        const wx = el.querySelector('.ng-wx');
        grids[key] = v ? v.textContent.replace(/\\s+/g, ' ').trim() : '';
        wuxing[key] = wx ? wx.textContent.replace(/\\s+/g, ' ').trim() : '';
      });
      const nodes = [...document.querySelectorAll('.sc-node strong')].map((el) => el.textContent.trim());
      const body = document.getElementById('nameResult');
      return JSON.stringify({
        grids,
        wuxing,
        nodes,
        arrows: document.querySelectorAll('.sc-arrow').length,
        lines: document.querySelectorAll('.sancai-lines li').length,
        tendency: (body.querySelector('.sancai-title .badge')||{}).textContent || '',
        advice: document.body.innerText.indexOf('分段') >= 0 || document.body.innerText.indexOf('取稳') >= 0 || document.body.innerText.indexOf('节奏') >= 0,
        storage: Object.keys(localStorage).length,
        text: body.innerText.replace(/\\s+/g, ' ').slice(0, 600)
      });
    })()`));

    let gridOk = Object.keys(c.expect).length === Object.keys(out.grids).length;
    const detail = [];
    for (const [k, v] of Object.entries(c.expect)) {
      const got = (out.grids[k] || '').trim().replace(/[木火土金水]$/, '');
      detail.push(k + '=' + got);
      if (String(v) !== got) gridOk = false;
    }
    check('五格数值对上 ' + c.input, gridOk, detail.join(' '));
    check(
      '三才轴三格五行对上 ' + c.input,
      out.nodes.length === 3 && c.sancai.every((wx, i) => out.nodes[i] === wx) && out.arrows === 2,
      out.nodes.join('>') + ' arrows=' + out.arrows,
    );
    check(
      '五格五行对上 ' + c.input,
      ['tian', 'ren', 'di'].every((k, i) => out.wuxing[k] === c.sancai[i]),
      ['tian', 'ren', 'di'].map((k) => out.wuxing[k]).join('>'),
    );
    check('结构解读有倾向与两条生克说明 ' + c.input, out.tendency.length > 0 && out.lines === 2,
      'tendency=' + out.tendency + ' lines=' + out.lines);
    check('结果区出现口径或建议文案 ' + c.input, out.advice, out.text.slice(0, 80));
  }

  // 2b) 一生四幕：无出生年份也能出四幕；填年份后标出当前幕
  const lifeNoYear = JSON.parse(await evalPage(`(() => {
    const acts = [...document.querySelectorAll('#nameResult .life-act')];
    const svg = document.querySelector('#nameResult svg.life-curve');
    return JSON.stringify({
      hasBirth: !!document.querySelector('#birthYear'),
      acts: acts.length,
      names: acts.map((a) => (a.querySelector('.la-name') || {}).textContent || ''),
      ages: acts.map((a) => (a.querySelector('.la-age') || {}).textContent || ''),
      hasSvg: !!svg && !!svg.querySelector('polyline'),
      dots: svg ? svg.querySelectorAll('.life-dot').length : 0,
      nowMarks: document.querySelectorAll('#nameResult .life-act .la-now').length,
      cross: document.querySelectorAll('#nameResult .life-h4').length,
      text: (document.getElementById('nameResult') || {}).textContent || '',
    });
  })()`));
  check('姓名页含选填出生年份输入', lifeNoYear.hasBirth);
  check('无出生年份也渲染四幕卡片与折线',
    lifeNoYear.acts === 4 && lifeNoYear.hasSvg && lifeNoYear.dots === 4 && lifeNoYear.cross >= 1,
    'acts=' + lifeNoYear.acts + ' dots=' + lifeNoYear.dots);
  check('四幕为起势/立身/承重/收成且带年龄段',
    lifeNoYear.names.join('|') === '起势|立身|承重|收成' &&
    /0\s*[–-]\s*17/.test(lifeNoYear.ages[0]) && /55/.test(lifeNoYear.ages[3]),
    lifeNoYear.names.join('|') + ' / ' + lifeNoYear.ages.join('|'));
  check('未填年份时不标当前幕', lifeNoYear.nowMarks === 0, 'nowMarks=' + lifeNoYear.nowMarks);
  check('四幕措辞克制、不写吉凶判词与打分',
    /倾向|留意|平缓|偏顺/.test(lifeNoYear.text) && !/必(定|然)|注定|一定会|命定|分数为/.test(lifeNoYear.text),
    lifeNoYear.text.slice(0, 60));

  const lifeWithYear = JSON.parse(await evalPage(`(() => {
    const by = document.getElementById('birthYear');
    by.value = '1990';
    by.dispatchEvent(new Event('change', { bubbles: true }));
    const acts = [...document.querySelectorAll('#nameResult .life-act')];
    const nowAct = acts.find((a) => a.querySelector('.la-now'));
    const svg = document.querySelector('#nameResult svg.life-curve');
    return JSON.stringify({
      acts: acts.length,
      nowAct: nowAct ? (nowAct.querySelector('.la-name') || {}).textContent : '',
      nowLine: svg ? svg.querySelectorAll('.life-now-line').length : 0,
      note: (document.querySelector('#nameResult .life-now-note') || {}).textContent || '',
      url: location.href,
      dump: JSON.stringify(Object.keys(localStorage)),
    });
  })()`));
  check('填出生年份后标出当前幕且不重提表单',
    lifeWithYear.acts === 4 && lifeWithYear.nowAct.length > 0 && lifeWithYear.nowLine === 1 &&
    /1990/.test(lifeWithYear.note) && /岁/.test(lifeWithYear.note),
    'act=' + lifeWithYear.nowAct + ' line=' + lifeWithYear.nowLine);
  check('出生年份不进 URL', lifeWithYear.url === PAGE, lifeWithYear.url);
  // AdSense 会写自有键（google_adsense_settings），不再要求 localStorage 全空，只断言无业务键
  const dumpKeys = (() => { try { return JSON.parse(lifeWithYear.dump || '[]'); } catch (e) { return null; } })();
  const bizKeys = Array.isArray(dumpKeys) ? dumpKeys.filter((k) => !/^google_adsense_settings$/.test(k)) : ['<parse-error>'];
  check('出生年份不用 localStorage 存', bizKeys.length === 0, lifeWithYear.dump);

  // 重置年份，避免影响后续隐私断言
  await evalPage(`(() => { const by = document.getElementById('birthYear'); by.value = ''; by.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);

  // 2b2) 四幕口径：多字名不重复计权、标签与文案同源、边界只披露一次、外格口径
  const lifeFix = JSON.parse(await evalPage(`(() => {
    const input = document.getElementById('nameInput');
    input.value = '王小明';
    document.getElementById('nameForm').requestSubmit();
    const acts = [...document.querySelectorAll('#nameResult .life-act')];
    const body = document.getElementById('nameResult');
    const text = body.innerText.replace(/\\s+/g, ' ');
    const count = (s) => text.split(s).length - 1;
    const build = acts.find((a) => (a.querySelector('.la-name') || {}).textContent === '立身');
    return JSON.stringify({
      buildGrids: build ? [...build.querySelectorAll('.la-grid')].map((p) => p.textContent.replace(/\\s+/g, ' ')) : [],
      dupMark: text.indexOf('不重复计权') >= 0,
      preNote: text.indexOf('多字名：前运取名的各字笔画和') >= 0,
      badges: [...document.querySelectorAll('#nameResult .name-conflict .badge')].map((b) => b.textContent.trim()),
      postCount: count('与后运（36 岁后）'),
      wai: text.indexOf('外格按名末字笔画加 1 计') >= 0,
      acts: acts.map((a) => [
        (a.querySelector('.la-name') || {}).textContent || '',
        ([...a.querySelectorAll('.badge')].map((b) => b.textContent.trim()).filter((t) => t !== '当前')[0]) || '',
        (a.querySelector('p.small') || {}).textContent || '',
      ].join('|')),
    });
  })()`));
  check('多字名立身幕不把前运与地格算两遍',
    lifeFix.buildGrids.length === 2 && /同数/.test(lifeFix.buildGrids[1]) && lifeFix.dupMark && lifeFix.preNote,
    lifeFix.buildGrids.join(' / '));
  check('幕内倾向标签与评语文案同源同向',
    lifeFix.acts.length === 4 && lifeFix.acts.every((s) => {
      const tone = s.split('|')[1];
      const txt = s.split('|')[2];
      if (tone === '偏顺') return /偏顺|偏稳/.test(txt);
      if (tone === '需留意') return /偏紧|反复|减负|守成/.test(txt);
      return tone === '平缓' && /平缓/.test(txt);
    }),
    lifeFix.acts.map((s) => s.split('|').slice(0, 2).join('=')).join(' ; '));
  check('主运与后运重叠的口径说明只出现一次', lifeFix.postCount === 1, 'postCount=' + lifeFix.postCount);
  check('冲突徽标按类型分型展示',
    lifeFix.badges.every((b) => b === '口径不一致' || b === '幕内张力'), lifeFix.badges.join('|') || '(无冲突)');
  check('页面披露外格取法口径', lifeFix.wai);

  // 2c) 移动端：375 宽下四幕与折线不横向溢出
  await send('Emulation.setDeviceMetricsOverride',
    { width: 375, height: 812, deviceScaleFactor: 2, mobile: true }, sid);
  await evalPage(`(() => {
    const i = document.getElementById('nameInput');
    i.value = '欧阳明华';
    document.getElementById('nameForm').requestSubmit();
    const by = document.getElementById('birthYear');
    by.value = '1990';
    by.dispatchEvent(new Event('change', { bubbles: true }));
    return 1;
  })()`);
  const mobileLife = JSON.parse(await evalPage(`(() => {
    const cw = document.documentElement.clientWidth;
    // 站点自身元素（排除 AdSense 注入的第三方节点）不得超出视口
    const offenders = [...document.querySelectorAll('body *')]
      .filter((el) => !el.closest('.ad-slot'))
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > cw + 1; })
      .map((el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className ? '.' + String(el.className).split(' ')[0] : ''));
    // 广告容器自身必须裁掉超宽 iframe，不产生横向滚动
    const adSlots = [...document.querySelectorAll('.ad-slot')];
    const adClipped = adSlots.every((el) => el.scrollWidth <= el.clientWidth + 1);
    return JSON.stringify({
      sw: document.documentElement.scrollWidth,
      cw: cw,
      acts: document.querySelectorAll('#nameResult .life-act').length,
      actsWide: [...document.querySelectorAll('#nameResult .life-act')].filter((a) => a.scrollWidth > a.clientWidth + 1).length,
      offenders: offenders.slice(0, 5),
      adClipped: adClipped,
      adCount: adSlots.length,
    });
  })()`));
  check('375 宽下四幕不横向溢出',
    mobileLife.offenders.length === 0 && mobileLife.acts === 4 && mobileLife.actsWide === 0,
    'offenders=' + mobileLife.offenders.join(',') + ' actsWide=' + mobileLife.actsWide);
  check('375 宽下广告容器裁掉超宽 iframe',
    mobileLife.adCount > 0 && mobileLife.adClipped,
    'adSlots=' + mobileLife.adCount + ' clipped=' + mobileLife.adClipped + ' docSW=' + mobileLife.sw);
  await send('Emulation.clearDeviceMetricsOverride', {}, sid);

  // 3) 表外字：不猜笔画，要求手动补填；补填后能算
  const missing = JSON.parse(await evalPage(`(() => {
    const input = document.getElementById('nameInput');
    input.value = '王𠮷明';
    document.getElementById('nameForm').requestSubmit();
    return JSON.stringify({
      hasMissing: !!document.getElementById('nameMissing'),
      fields: document.querySelectorAll('#nameMissing input[data-missing]').length,
      grids: document.querySelectorAll('.name-grid').length,
      text: document.getElementById('nameResult').innerText.replace(/\\s+/g, ' ').slice(0, 200)
    });
  })()`));
  check('表外字不进结论、改为要求补填笔画', missing.hasMissing && missing.fields >= 1 && missing.grids === 0,
    'fields=' + missing.fields + ' grids=' + missing.grids);

  const afterFill = JSON.parse(await evalPage(`(() => {
    const el = document.querySelector('#nameMissing input[data-missing]');
    el.value = '12';
    document.getElementById('applyMissing').click();
    const grids = {};
    document.querySelectorAll('.name-grid').forEach((n) => {
      grids[n.getAttribute('data-grid')] = n.textContent.replace(/\\s+/g, ' ').trim();
    });
    return JSON.stringify({ grids, clear: !document.getElementById('nameMissing') });
  })()`));
  check('补填笔画后重算成功并清掉补填区',
    afterFill.clear && Object.keys(afterFill.grids).length === 5,
    'grids=' + Object.keys(afterFill.grids).length + ' tian=' + ((afterFill.grids.tian || '').split(' ')[0]));

  // 3.5) 非汉字/超范围字符被清洗时必须显式提示，不能静默按错名字算
  const dropped = JSON.parse(await evalPage(`(() => {
    const input = document.getElementById('nameInput');
    input.value = '王𰻝明';
    document.getElementById('nameForm').requestSubmit();
    const note = document.querySelector('#nameResult .name-dropped');
    return JSON.stringify({
      hasNote: !!note,
      note: note ? note.textContent.replace(/\\s+/g, ' ').trim() : '',
      grids: document.querySelectorAll('.name-grid').length,
      given: (document.querySelector('#nameResult .name-notes') || {}).textContent || ''
    });
  })()`));
  check('非汉字字符被忽略时有显式提示', dropped.hasNote && /已忽略 1 个非汉字字符/.test(dropped.note), dropped.note.slice(0, 80));
  check('忽略后仍按剩余汉字给出五格（不猜笔画）', dropped.grids === 5, 'grids=' + dropped.grids);

  // 4) 隐私：姓名没有落进 localStorage，也没有带进 URL
  const privacy = JSON.parse(await evalPage(`JSON.stringify({
    url: location.href,
    keys: Object.keys(localStorage),
    dump: JSON.stringify(localStorage),
    search: location.search
  })`));
  check('URL 未携带姓名', !/王|明/.test(decodeURIComponent(privacy.search)) && privacy.url === PAGE, privacy.url);
  check('localStorage 未写入姓名', !/王小明|欧阳明华|李刚/.test(privacy.dump), 'keys=' + (privacy.keys.join(',') || '(empty)'));

  // 5) 站内错误与请求
  const origin = new URL(BASE).origin;
  const errors = [];
  const externalErrors = [];
  const requests = [];
  for (const ev of events) {
    if (ev.method === 'Runtime.consoleAPICalled' && ev.params.type === 'error') {
      errors.push('console.error: ' + ev.params.args.map((x) => x.value || x.description || '').join(' '));
    }
    if (ev.method === 'Runtime.exceptionThrown') {
      const d = ev.params.exceptionDetails;
      const where = d.url || '';
      const msg = 'exception: ' + ((d.exception && d.exception.description) || d.text) + ' @' + where;
      // 外站脚本（如 AdSense）自身异常不算站内错误，与 check-pages / check-rules-ui 口径一致
      if (where && !where.startsWith(origin)) externalErrors.push(msg);
      else errors.push(msg);
    }
    if (ev.method === 'Log.entryAdded' && ev.params.entry.level === 'error') {
      errors.push('log: ' + ev.params.entry.text + ' ' + (ev.params.entry.url || ''));
    }
    if (ev.method === 'Network.requestWillBeSent') requests.push(ev.params.request.url);
  }
  const external = requests.filter((u) => !u.startsWith('data:') && !u.startsWith('about:') && !u.startsWith(origin));
  // 外站请求只允许 AdSense 域与 GA4 统计域（G-JCKX59J312）
  const unexpectedExternal = external.filter((u) => !/googlesyndication|googleadservices|doubleclick|adsbygoogle|adtrafficquality\.google|google\.com\/recaptcha|googletagmanager\.com|google-analytics\.com/.test(u));
  check('无站内 JS 异常', errors.length === 0, errors.slice(0, 2).join(' | ') +
    (externalErrors.length ? ' (+外站脚本异常 ' + externalErrors.length + ' 条，归 external)' : ''));
  check('无预期外的外站请求', unexpectedExternal.length === 0, unexpectedExternal.slice(0, 3).join(' | '));
  check('三才内核与文案脚本均已加载', requests.some((u) => /name-engine\.js/.test(u)) &&
    requests.some((u) => /name-rules\.js/.test(u)) && requests.some((u) => /name-life-rules\.js/.test(u)) &&
    requests.some((u) => /kangxi-strokes\.js/.test(u)),
    requests.length + ' requests');

  await send('Target.closeTarget', { targetId: t.result.targetId });
  child.kill();

  const failed = results.filter((r) => !r.ok);
  for (const r of results) {
    console.log((r.ok ? 'ok   ' : 'FAIL ') + r.name + (r.detail ? '  [' + r.detail + ']' : ''));
  }
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length === 0 ? 0 : 1);
}

function dump() {
  const failed = results.filter((r) => !r.ok);
  for (const r of results) {
    console.log((r.ok ? 'ok   ' : 'FAIL ') + r.name + (r.detail ? '  [' + r.detail + ']' : ''));
  }
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  return failed.length;
}

main().catch((e) => {
  console.error('fatal: ' + (e && e.stack || e));
  dump();
  process.exit(3);
});
