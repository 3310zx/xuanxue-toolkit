#!/usr/bin/env node
// tests/name-engine.js
// 姓名五格 / 三才内核算例单测（M1）。
// 运行：node tests/name-engine.js   （在 web-try 目录下）
// 断言全部为固定算例，用于守住康熙笔画口径、五格公式、81 数理归位与吉凶取档。
'use strict';

const path = require('path');
const ROOT = __dirname;
const WEB = path.resolve(ROOT, '..');

require(path.join(WEB, 'assets/data/kangxi-strokes.js'));
require(path.join(WEB, 'assets/data/shuli81.js'));
const Kangxi = require(path.join(WEB, 'assets/data/kangxi-strokes.js'));
const Shuli = require(path.join(WEB, 'assets/data/shuli81.js'));
const Engine = require(path.join(WEB, 'assets/js/name-engine.js'));

let pass = 0;
const failures = [];

function eq(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    pass += 1;
    return;
  }
  failures.push(label + '\n    期望: ' + e + '\n    实际: ' + a);
}

function ok(cond, label, extra) {
  if (cond) {
    pass += 1;
    return;
  }
  failures.push(label + (extra ? '\n    ' + extra : ''));
}

function gridOf(res, key) {
  const g = res.grids[key];
  return { raw: g.raw, n: g.shuli ? g.shuli.n : null, grade: g.shuli ? g.shuli.grade : null, wuxing: g.wuxing };
}

// ---------- 1. 数据表自检 ----------
const kx = Kangxi.assertions();
ok(kx.ok, '康熙笔画表抽样断言应通过', kx.errors.join('; '));
eq(kx.count, 9065, '康熙笔画表收字总数');
const sl = Shuli.assertions();
ok(sl.ok, '81 数理表自检应通过', (sl.problems || []).join('; '));
eq(Shuli.META.statement, '近代通行数理表，各家口诀略有差异', '数理表口径声明');

// ---------- 2. 单姓双名：王小明 ----------
const r1 = Engine.compute('王小明');
ok(r1.ok, '王小明应计算成功', r1.message || '');
eq(r1.chars.map((c) => c.char + c.strokes), ['王5', '小3', '明8'], '王小明 笔画');
eq(gridOf(r1, 'tian'), { raw: 6, n: 6, grade: '吉', wuxing: '土' }, '王小明 天格');
eq(gridOf(r1, 'ren'), { raw: 8, n: 8, grade: '吉', wuxing: '金' }, '王小明 人格');
eq(gridOf(r1, 'di'), { raw: 11, n: 11, grade: '吉', wuxing: '木' }, '王小明 地格');
eq(gridOf(r1, 'wai'), { raw: 9, n: 9, grade: '凶', wuxing: '水' }, '王小明 外格');
eq(gridOf(r1, 'zong'), { raw: 16, n: 16, grade: '吉', wuxing: '土' }, '王小明 总格');
eq(r1.sancai.structure, '土生金 · 金克木', '王小明 三才结构');
eq([r1.sancai.tian, r1.sancai.ren, r1.sancai.di], ['土', '金', '木'], '王小明 三才五行');
eq(r1.surnameType, 'single', '王小明 姓型');
eq(r1.strokeNotes.length, 0, '王小明 无需笔画口径提示');

// ---------- 3. 单姓单名：李刚 ----------
const r2 = Engine.compute('李刚');
ok(r2.ok, '李刚应计算成功', r2.message || '');
eq(r2.chars.map((c) => c.char + c.strokes), ['李7', '刚10'], '李刚 笔画（刚按繁体 剛 10 画）');
eq([gridOf(r2, 'tian').raw, gridOf(r2, 'ren').raw, gridOf(r2, 'di').raw, gridOf(r2, 'wai').raw, gridOf(r2, 'zong').raw], [8, 17, 11, 2, 17], '李刚 五格数');
eq(r2.traditionalChars.length, 1, '李刚 繁体转换提示条数');
eq(r2.traditionalChars[0].trad, '剛', '李刚 繁体字');
eq(r2.sancai.structure, '金金比和 · 金克木', '李刚 三才结构');

// ---------- 4. 复姓双名：欧阳明华 ----------
const r3 = Engine.compute('欧阳明华');
ok(r3.ok, '欧阳明华应计算成功', r3.message || '');
eq(r3.surnameType, 'compound', '欧阳明华 姓型');
eq(r3.chars.map((c) => c.char + c.strokes), ['欧15', '阳17', '明8', '华14'], '欧阳明华 笔画');
eq(
  [gridOf(r3, 'tian').raw, gridOf(r3, 'ren').raw, gridOf(r3, 'di').raw, gridOf(r3, 'wai').raw, gridOf(r3, 'zong').raw],
  [32, 25, 22, 29, 54],
  '欧阳明华 五格数'
);
eq([gridOf(r3, 'tian').grade, gridOf(r3, 'ren').grade, gridOf(r3, 'di').grade, gridOf(r3, 'wai').grade, gridOf(r3, 'zong').grade], ['吉', '半吉', '凶', '吉', '凶'], '欧阳明华 五格吉凶档');
eq(r3.sancai.structure, '木克土 · 木克土', '欧阳明华 三才结构');

// ---------- 5. 一简对多繁：余 / 范 按本字计 ----------
const r4 = Engine.compute('余华');
ok(r4.ok, '余华应计算成功', r4.message || '');
eq(r4.chars[0].strokes, 7, '余 按本字 7 画计');
eq(r4.strokeNotes.length, 1, '余华 应给出 1 条笔画口径提示');
ok(/按本字 7 画计/.test(r4.strokeNotes[0].message), '笔画口径提示文案应说明按本字计', r4.strokeNotes[0].message);
eq(r4.strokeNotes[0].altStrokes, 16, '笔画口径提示应给出繁体 餘 16 画');
eq(gridOf(r4, 'tian').raw, 8, '余华 天格');

const r5 = Engine.compute('范明');
ok(r5.ok, '范明应计算成功', r5.message || '');
eq(r5.chars[0].strokes, 9, '范 按本字 9 画计');
eq(gridOf(r5, 'tian').raw, 10, '范明 天格');
eq(r5.chars[1].strokes, 8, '明 8 画');

// ---------- 6. 繁体输入与常见姓氏 ----------
const r6 = Engine.compute('張三');
ok(r6.ok, '繁体姓名应可直接计算', r6.message || '');
eq(r6.chars.map((c) => c.char + c.strokes), ['張11', '三3'], '繁体输入 張三 笔画');
const surnameProbe = { 王: 5, 李: 7, 张: 11, 刘: 15, 陈: 16, 杨: 13, 黄: 12, 周: 8, 吴: 7, 徐: 10, 孙: 10, 马: 10, 闫: 16, 覃: 12, 万: 15, 叶: 15 };
const badSurname = Object.keys(surnameProbe).filter((c) => {
  const hit = Kangxi.lookup(c);
  return !hit || hit.strokes !== surnameProbe[c];
});
eq(badSurname, [], '常见姓氏康熙笔画抽查');

// ---------- 7. 表外字与手动补填 ----------
const OUTSIDE = '龘';
ok(!Kangxi.has(OUTSIDE), '龘 应不在康熙笔画表内（用于验证表外提示）');
const r7 = Engine.compute(OUTSIDE + '明');
ok(!r7.ok && r7.code === 'missing-strokes', '表外字应返回 missing-strokes', r7.code);
eq(r7.missing, [OUTSIDE], '表外字应列入 missing');
ok(/手动补填/.test(r7.message), '表外字提示应含手动补填引导', r7.message);
const manual = {};
manual[OUTSIDE] = 48;
const r8 = Engine.compute(OUTSIDE + '明', { manualStrokes: manual });
ok(r8.ok, '手动补填后应可计算', r8.message || '');
eq(r8.chars[0].strokes, 48, '手动补填笔画生效');
eq(r8.manualChars, [{ char: OUTSIDE, strokes: 48 }], '手动补填字应记录在 manualChars');
eq(r8.strokeNotes[0].basis, 'manual', '手动补填应产生笔画口径提示');
eq(gridOf(r8, 'tian').raw, 49, '手动补填后天格');

// ---------- 8. 入参与边界 ----------
eq(Engine.normalizeName(' 王 小·明 '), '王小明', '输入清洗');
eq(Engine.compute('').code, 'empty-name', '空输入');
eq(Engine.compute('王').code, 'too-short', '单字输入');
eq(Engine.compute('12').code, 'empty-name', '非汉字输入');
eq(Engine.compute('王小').warnings.length, 0, '三字姓名不产生额外警告');
const r9 = Engine.compute('王小明', { compoundSurnames: ['王小'] });
eq(r9.surnameType, 'compound', '可通过 opts 追加复姓');
eq(Engine.splitName('万俟明').surname, '万俟', '内置复姓 万俟 识别');

// ---------- 9. 数理归位与五行映射 ----------
eq([Shuli.reduce(81), Shuli.reduce(82), Shuli.reduce(161), Shuli.reduce(162)], [81, 2, 81, 2], '81 数理循环归位');
eq(Shuli.reduce(0), null, '非正数归位返回 null');
eq(
  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => Engine.wuxingOf(n)),
  ['木', '木', '火', '火', '土', '土', '金', '金', '水', '水'],
  '数理尾数五行映射'
);
eq([Engine.wuxingOf(11), Engine.wuxingOf(30), Engine.wuxingOf(32)], ['木', '水', '木'], '两位以上数理五行');

// ---------- 10. 说明文案口径 ----------
ok(/各家口诀略有差异/.test(Engine.NOTES.shuli), '引擎说明应含「各家口诀略有差异」', Engine.NOTES.shuli);
ok(/非中国古籍原文/.test(Engine.NOTES.algorithm), '引擎说明应声明非古籍原文');
ok(/不做取名推荐/.test(Engine.NOTES.boundary), '引擎说明应声明不做取名推荐');
eq(Engine.META === undefined, true, '引擎不暴露未定义字段');

// ---------- 汇总 ----------
const total = pass + failures.length;
if (failures.length === 0) {
  console.log('name-engine 算例单测：通过 ' + pass + '/' + total);
  process.exit(0);
}
console.log('name-engine 算例单测：失败 ' + failures.length + '/' + total);
for (const f of failures) console.log('  ✗ ' + f);
process.exit(1);
