#!/usr/bin/env node
// tests/citation-view.js
// C 方案前端渲染口径自检：rules.js 的 citationView() 决定「渲染摘句」还是「出处待核」。
// 口径（docs/citation-sample.md）：verified 才渲染 quote；pending 只显示「出处待核」，
// 不渲染任何摘句；volume 核不准留空则不出空括号。
// 用法：node tests/citation-view.js
'use strict';

const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'assets/js/rules.js'));

const Rules = globalThis.XuanxueRules;
const failures = [];

function check(name, ok, detail) {
  if (!ok) {
    failures.push(name + (detail ? ' — ' + detail : ''));
  }
}

function view(citation) {
  return Rules.citationView({ citation });
}

// 1) 无 citation / 非对象 → null，不渲染任何引用块
check('无 citation 返回 null', view(undefined) === null);
check('null citation 返回 null', view(null) === null);
check('字符串 citation 返回 null', view('三命通会') === null);

// 2) verified：渲染出处与摘句
const verified = view({
  sourceType: 'public_domain',
  book: '三命通会',
  chapter: '论五行',
  volume: '',
  quote: '木为少阳，性腾上而无所止。',
  gloss: '木取少阳升发之象，性向上舒展而不肯止息。',
  verification: 'verified',
});
check('verified 状态正确', verified && verified.state === 'verified', JSON.stringify(verified));
check('verified 出处含书名与篇名', verified && verified.source === '《三命通会·论五行》', verified && verified.source);
check('verified 渲染摘句', verified && verified.quote === '木为少阳，性腾上而无所止。');
check('verified 渲染今译', verified && verified.gloss.length > 0);

// 3) volume 留空不产生空括号；有卷次时才补括号
check('空 volume 不出空括号', verified && verified.source.indexOf('（）') < 0);
const withVolume = view({
  sourceType: 'public_domain',
  book: '子平真诠',
  chapter: '论用神',
  volume: '卷二',
  quote: '八字用神，专求月令。',
  verification: 'verified',
});
check('有 volume 时带括号卷次', withVolume && withVolume.source === '《子平真诠·论用神》（卷二）', withVolume && withVolume.source);

// 4) pending：只显示「出处待核」，绝不带摘句
const pending = view({
  sourceType: 'public_domain',
  book: '穷通宝鉴',
  chapter: '八月甲木',
  quote: '',
  verification: 'pending',
});
check('pending 状态正确', pending && pending.state === 'pending', JSON.stringify(pending));
check('pending 只给「出处待核」文案', pending && pending.label === '出处待核');
check('pending 不渲染摘句', pending && pending.quote === undefined);
check('pending 不渲染出处书名', pending && pending.source === undefined);

// 5) verification 标 verified 但缺摘句 → 降级为 pending（防脏数据泄漏空引用）
const downgraded = view({
  sourceType: 'public_domain',
  book: '三命通会',
  chapter: '论五行',
  quote: '   ',
  verification: 'verified',
});
check('verified 但摘句为空 → pending', downgraded && downgraded.state === 'pending', JSON.stringify(downgraded));

// 6) 真库抽样：两条样板 citation 的渲染口径
const library = JSON.parse(fs.readFileSync(path.join(ROOT, '..', 'assets', 'rules.json'), 'utf8'));
const byId = new Map(library.rules.map((r) => [r.ruleId, r]));
const a = byId.get('BZ-WX-001');
const aView = a && view(a.citation);
check(
  '真库 BZ-WX-001 渲染《三命通会·论五行》摘句',
  aView && aView.state === 'verified' && aView.quote.indexOf('木为少阳，性腾上而无所止。') === 0,
  JSON.stringify(aView),
);
const b = byId.get('BZ-CB-006');
const bView = b && view(b.citation);
check(
  '真库 BZ-CB-006 渲染《子平真诠·论用神》',
  bView && bView.state === 'verified' && bView.source === '《子平真诠·论用神》',
  JSON.stringify(bView),
);
// alt（备选来源）不参与渲染：pending 的备选不得渗进页面
check('alt 备选来源不参与渲染', bView && !('alt' in bView) && bView.quote.indexOf('丁火为上') < 0);

// 7) 全库一致性：pending 条目一律不得带非空 quote；citation 条目 book/chapter 必须非空
let pendingCount = 0;
let verifiedCount = 0;
for (const rule of library.rules) {
  const c = rule.citation;
  if (!c) continue;
  if (c.verification === 'pending') {
    pendingCount += 1;
    check(rule.ruleId + ' pending 带摘句（C-12 应拦截）', !(typeof c.quote === 'string' && c.quote.trim()));
  } else {
    verifiedCount += 1;
    check(rule.ruleId + ' citation 缺 book', typeof c.book === 'string' && c.book.trim().length > 0);
    check(rule.ruleId + ' citation 缺 chapter', typeof c.chapter === 'string' && c.chapter.trim().length > 0);
    check(rule.ruleId + ' citation 缺 quote', typeof c.quote === 'string' && c.quote.trim().length > 0);
  }
}

if (failures.length) {
  console.log('citation 渲染口径自检 FAILED');
  for (const f of failures) {
    console.log('- ' + f);
  }
  process.exit(1);
}
console.log('citation 渲染口径自检 PASSED');
console.log('真库 citation：verified ' + verifiedCount + ' 条 / pending ' + pendingCount + ' 条');
