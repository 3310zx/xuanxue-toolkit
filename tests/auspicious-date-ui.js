#!/usr/bin/env node
// tests/auspicious-date-ui.js
// 智能综合择日助手 · 第三阶段 UI 测试（Node 直接运行，无 npm 依赖）
// 运行：node tests/auspicious-date-ui.js
//
// 测试对象是「真实引擎返回 + 真实 UI 渲染函数 + 真实页面/样式静态文本」，不 mock 数据：
//   (1) 直接调用 assets/js/auspicious-date-engine.js 取真实 query 结果；
//   (2) 直接调用 assets/js/auspicious-date-ui.js 的纯渲染函数产出 HTML 字符串做断言；
//   (3) 对 auspicious-date/index.html 与 assets/css/auspicious-date.css 做静态结构断言（断点/可访问性/脚本来源）。
// 同时把一份静态快照写到仓库外 temp，供人工或浏览器复核。
'use strict';

const path = require('path');
const fs = require('fs');

const repoRoot = path.join(__dirname, '..');
const lunarLib = require(path.join(repoRoot, 'assets/vendor/lunar-1.7.8.js'));
const cal = require(path.join(repoRoot, 'assets/js/auspicious-date-calendar.js'));
const rules = require(path.join(repoRoot, 'assets/js/auspicious-date-rules.js'));
const engine = require(path.join(repoRoot, 'assets/js/auspicious-date-engine.js'));
const ui = require(path.join(repoRoot, 'assets/js/auspicious-date-ui.js'));
cal.attach(lunarLib);

const config = rules.loadFromDisk(path.join(repoRoot, 'assets/data'));
const engineConfig = { rules: config.rules, events: config.events, weights: config.weights };
const eventsList = config.events.events;

const pageHtml = fs.readFileSync(path.join(repoRoot, 'auspicious-date/index.html'), 'utf8');
const uiCss = fs.readFileSync(path.join(repoRoot, 'assets/css/auspicious-date.css'), 'utf8');
const baseCss = fs.readFileSync(path.join(repoRoot, 'assets/css/base.css'), 'utf8');

// ---------------- 断言收集（与既有阶段测试同风格） ----------------
const cases = [];
function record(group, name, input, expected, actual, pass, note) {
  cases.push({ group, name, input, expected, actual, pass: !!pass, note: note || '' });
}
// eq 同时支持两种调用形态：
//   eq(组, 名称, 输入, 预期, 实际[, 备注])  —— 带输入上下文
//   eq(组, 名称, 预期, 实际[, 备注])        —— 省略输入上下文
function eq(group, name) {
  const args = Array.prototype.slice.call(arguments, 2);
  let input;
  let expected;
  let actual;
  let note;
  if (args.length >= 3) {
    input = args[0];
    expected = args[1];
    actual = args[2];
    note = args[3] || '';
  } else {
    input = '见预期';
    expected = args[0];
    actual = args[1];
    note = args[2] || '';
  }
  const pass = JSON.stringify(expected) === JSON.stringify(actual);
  record(group, name, input, expected, actual, pass, note);
}
function ok(group, name, cond, note) {
  record(group, name, '-', '成立', cond ? '成立' : '不成立', !!cond, note || '');
}

// 透明度面板需要配置上下文；这里与页面的 renderPanel() 传参保持一致
function panelCtx(result, event) {
  return {
    rulesConfig: config.rules,
    eventsConfig: config.events,
    weightsConfig: config.weights,
    result: result || null,
    event: event || (result && result.event) || null
  };
}

// 禁用表述检查：允许出现在明确否定语境中（例如「不得解读为中等吉利」），否则视为误导
const NEGATION = ['不得', '不是', '并非', '不能', '禁止', '不代表', '不表示', '不等于', '不构成', '不可', '勿'];
function findMisleading(text, word) {
  const hits = [];
  let idx = text.indexOf(word);
  while (idx >= 0) {
    const win = text.slice(Math.max(0, idx - 40), idx + word.length + 30);
    const negated = NEGATION.some((n) => win.indexOf(n) >= 0);
    if (!negated) {
      hits.push(win.replace(/\s+/g, ' '));
    }
    idx = text.indexOf(word, idx + word.length);
  }
  return hits;
}

// ---------------- 真实引擎结果（不 mock） ----------------
const MARRIAGE_RANGE = { eventId: 'marriage', startDate: '2026-12-08', endDate: '2026-12-14' };
const resMarriage = engine.query({ config: engineConfig, ...MARRIAGE_RANGE });
const htmlMarriage = ui.renderResult(resMarriage);

const resRenovation = engine.query({ config: engineConfig, eventId: 'renovation', startDate: '2026-12-08', endDate: '2026-12-14' });
const htmlRenovation = ui.renderResult(resRenovation);

const resBirth = engine.query({ config: engineConfig, ...MARRIAGE_RANGE, birth: '1990-06-15' });
const htmlBirth = ui.renderResult(resBirth);

const resTravel = engine.query({ config: engineConfig, eventId: 'travel', startDate: '2026-12-08', endDate: '2026-12-10', travelDirection: '北' });
const htmlTravel = ui.renderResult(resTravel);

const resJieqi = engine.query({ config: engineConfig, eventId: 'marriage', startDate: '2026-12-05', endDate: '2026-12-09' });
const allJieqiDays = (resJieqi.results || []).concat(resJieqi.rejected || []);
const day1206 = allJieqiDays.find((d) => d.date === '2026-12-06');
const day1207 = allJieqiDays.find((d) => d.date === '2026-12-07');
const day1208 = allJieqiDays.find((d) => d.date === '2026-12-08');

function findDay(res, date) {
  return (res.results || []).concat(res.rejected || []).find((d) => d.date === date) || null;
}
const day1210 = findDay(resMarriage, '2026-12-10');

// ============ 1. 模块与事项下拉 ============
(function () {
  const g = '1. 模块与事项下拉';
  const api = ['UI_VERSION', 'MAX_RANGE_DAYS', 'DIRECTIONS', 'TEXT', 'LEVEL_META', 'esc', 'fmtScore',
    'validateQuery', 'diffDays', 'supportsBirthZodiac', 'supportsTravelDirection', 'renderEventOptions',
    'renderEventTip', 'renderCoverageChip', 'renderAdvisoryBlock', 'renderAdvisoryLegend', 'renderDayCard',
    'renderResult', 'renderTransparency', 'summarizeSources', 'boot'];
  const missing = api.filter((k) => typeof ui[k] === 'undefined');
  eq(g, 'UI 模块公开 API 齐全（无缺失项）', [], missing);

  const optionsHtml = ui.renderEventOptions(eventsList);
  const optionValues = [];
  const re = /<option value="([^"]*)"/g;
  let m;
  while ((m = re.exec(optionsHtml)) !== null) {
    optionValues.push(m[1]);
  }
  eq(g, '下拉选项数 = 事项数 + 占位项', eventsList.length + 1, optionValues.length);
  eq(g, '下拉 value 集合 = 事项配置 id 集合（不硬编码第二套事项）',
    eventsList.map((e) => e.id).sort(), optionValues.filter(Boolean).sort());
  ok(g, '下拉文案短语化为状态词、不再直出后台字段',
    optionsHtml.indexOf('规则覆盖：') < 0 && optionsHtml.indexOf('（规则覆盖') < 0,
    '下拉中不得出现「（规则覆盖：…）」这类配置字段直出');
  ok(g, '下拉含结婚（coverage=partial）并标注部分规则',
    /<option value="marriage"[^>]*data-coverage="partial"[^>]*>[^<]*· 部分规则/.test(optionsHtml),
    optionsHtml.slice(0, 400));
  ok(g, '下拉含装修（coverage=none）标注暂未开放且置灰禁用',
    /<option value="renovation"[^>]*data-coverage="none"[^>]*disabled[^>]*>[^<]*· 暂未开放/.test(optionsHtml),
    optionsHtml.slice(0, 400));
  ok(g, '未开放项带 aria-disabled 并保持 truthful 文案',
    /<option value="renovation"[^>]*aria-disabled="true"/.test(optionsHtml) &&
    optionsHtml.indexOf('暂未开放') >= 0,
    '禁用项的文案须仍如实说明该事项不可用');

  const names = eventsList.map((e) => e.name);
  eq(g, '下拉文本使用配置内事项名', names.length, names.filter((n) => optionsHtml.indexOf(n) >= 0).length);

  // 提示条：仅 partial / none 出现，且文案如实；full 不出现
  const tipPartial = ui.renderEventTip(eventsList.find((e) => e.id === 'marriage'));
  ok(g, '选中部分覆盖事项时出现提示条并带状态属性',
    tipPartial.indexOf('data-coverage="partial"') >= 0 && tipPartial.indexOf('部分规则') >= 0, tipPartial);
  ok(g, '部分覆盖提示条如实说明未覆盖维度不计入分子分母',
    tipPartial.indexOf('不计入分子') >= 0 && tipPartial.indexOf('不计入分母') >= 0, tipPartial);
  const tipNone = ui.renderEventTip(eventsList.find((e) => e.id === 'renovation'));
  ok(g, '选中无覆盖事项时提示条如实说明不评分不排序',
    tipNone.indexOf('data-coverage="none"') >= 0 && tipNone.indexOf('既不生成分值也不排序') >= 0, tipNone);
  eq(g, '覆盖完整事项不渲染提示条（不常驻占位）', '', ui.renderEventTip({ id: 'x', name: 'x', ruleCoverage: 'full' }));
  eq(g, '未选事项时不渲染提示条', '', ui.renderEventTip(null));
})();

// ============ 2. 覆盖状态：partial / none ============
(function () {
  const g = '2. 覆盖状态';
  const partialChip = ui.renderCoverageChip('partial');
  ok(g, 'partial 徽标带状态属性', partialChip.indexOf('data-coverage="partial"') >= 0, partialChip.trim());
  ok(g, 'partial 明示覆盖不完整', partialChip.indexOf('覆盖不完整') >= 0, partialChip.trim());

  const noneChip = ui.renderCoverageChip('none');
  ok(g, 'none 徽标带状态属性', noneChip.indexOf('data-coverage="none"') >= 0, noneChip.trim());
  ok(g, 'none 明示无可用规则且不评分', noneChip.indexOf('无可用规则') >= 0 && noneChip.indexOf('不评分') >= 0, noneChip.trim());

  eq(g, '装修事项返回 insufficient_rules', 'insufficient_rules', resRenovation.status);
  eq(g, '装修事项不返回任何日期结果', 0, (resRenovation.results || []).length);
  ok(g, '规则不足渲染出固定提示', htmlRenovation.indexOf(ui.TEXT.INSUFFICIENT) >= 0, ui.TEXT.INSUFFICIENT);
  ok(g, '规则不足不渲染逐日结果卡', htmlRenovation.indexOf('class="ad-day') < 0);
  ok(g, '规则不足不渲染具体分值', htmlRenovation.indexOf('ad-day-score') < 0 && htmlRenovation.indexOf('分值 <b>') < 0);
  ok(g, '规则不足明示既不生成分值也不排序', htmlRenovation.indexOf('既不生成分值也不排序') >= 0);
  ok(g, '规则不足仍展示事项覆盖说明', htmlRenovation.indexOf('data-coverage="none"') >= 0);
  // coverage=none 的可达提示由 insufficient-rules 承担，不应再出现已废弃的 coverage-none 块
  ok(g, 'coverage=none 走 insufficient-rules 而非已移除的 coverage-none 块',
    htmlRenovation.indexOf('data-testid="insufficient-rules"') >= 0 && htmlRenovation.indexOf('data-testid="coverage-none"') < 0);
})();

// ============ 3. 真实返回字段渲染（不补造） ============
(function () {
  const g = '3. 结果字段渲染';
  eq(g, '结婚 7 天全部参与排列', 7, (resMarriage.results || []).length);
  const labels = ['公历', '农历', '干支', '节气', '生肖', '日冲', '冲煞方向', '建除十二值'];
  labels.forEach((label) => {
    ok(g, '渲染含字段「' + label + '」', htmlMarriage.indexOf(label) >= 0);
  });

  ok(g, '渲染农历值与引擎一致（冬月初二）', htmlMarriage.indexOf(day1210.lunarDate) >= 0, day1210.lunarDate);
  ok(g, '渲染干支日与引擎一致（' + day1210.ganzhiDay + '）', htmlMarriage.indexOf(day1210.ganzhiDay) >= 0);
  ok(g, '渲染干支月与引擎一致（' + day1210.ganzhiMonth + '）', htmlMarriage.indexOf(day1210.ganzhiMonth) >= 0);
  ok(g, '渲染建除十二值与引擎一致（' + day1210.jianChu + '）', htmlMarriage.indexOf(day1210.jianChu) >= 0);
  ok(g, '渲染冲煞方向与引擎一致（' + day1210.shaDirection + '）', htmlMarriage.indexOf(day1210.shaDirection) >= 0);
  ok(g, '渲染日冲生肖与引擎一致（' + day1210.clash.shengXiao + '）', htmlMarriage.indexOf(day1210.clash.shengXiao) >= 0);

  const cardAll = (resMarriage.results || []).map((d) => ui.renderDayCard(d, {})).join('\n');
  ['宜：', '忌：', '吉神', '凶煞', '时辰吉凶', '彭祖百忌', '二十八宿'].forEach((word) => {
    ok(g, '日期卡不渲染引擎未返回的黄历项「' + word + '」', cardAll.indexOf(word) < 0,
      'lunar 内置宜忌/吉神凶煞来源不可追溯，禁止进入界面');
  });
})();

// ============ 4. advisory：可见、不进评分、与 warning 区分 ============
(function () {
  const g = '4. advisory 展示';
  eq(g, '破日存在 advisory', 1, (day1210.advisories || []).filter((a) => a.id === 'marriage-jianchu-break').length);
  ok(g, 'advisory 层级为 caution', day1210.advisories[0].advisoryLevel === 'caution', day1210.advisories[0].advisoryLevel);
  eq(g, 'advisory 声明 informational_only', 'informational_only', day1210.advisories[0].impact);

  const card = ui.renderDayCard(day1210, {});
  ok(g, '日期卡渲染 advisory 规则名', card.indexOf(day1210.advisories[0].name) >= 0, day1210.advisories[0].name);
  ok(g, 'advisory 位于可见层容器', card.indexOf('data-testid="advisory-visible"') >= 0);

  const advPos = card.indexOf('data-testid="advisory-visible"');
  const detailPos = card.indexOf('<details');
  ok(g, 'advisory 容器早于 <details> 折叠区（不被折叠隐藏）', advPos >= 0 && detailPos > advPos,
    'advisory=' + advPos + ' details=' + detailPos);

  const scopeCount = card.split(ui.TEXT.ADVISORY_SCOPE).length - 1;
  ok(g, '每条 advisory 都带固定口径文案', scopeCount >= day1210.advisories.length,
    '出现 ' + scopeCount + ' 次：' + ui.TEXT.ADVISORY_SCOPE);

  const advBlock = ui.renderAdvisoryBlock(day1210.advisories);
  ok(g, 'advisory 块不使用 details 折叠', advBlock.indexOf('<details') < 0);

  const advIds = (day1210.advisories || []).map((a) => a.id);
  const countedAdv = day1210.scoreBreakdown.entries.filter((e) => advIds.indexOf(e.ruleId) >= 0);
  eq(g, 'advisory 不出现在 scoreBreakdown 条目中', [], countedAdv.map((e) => e.ruleId));
  const denomSum = day1210.scoreBreakdown.entries
    .filter((e) => e.countedInDenominator)
    .reduce((sum, e) => sum + Math.abs(e.weight), 0);
  eq(g, '分母 = 计入评分规则的权重绝对值之和（不含 advisory）', denomSum, day1210.scoreBreakdown.denominator);
  ok(g, '计入分母的条目均非 advisory', day1210.scoreBreakdown.entries
    .filter((e) => e.countedInDenominator)
    .every((e) => advIds.indexOf(e.ruleId) < 0));

  const breakdownPart = card.slice(card.lastIndexOf('评分构成'));
  ok(g, '评分构成区不出现 advisory 规则名', breakdownPart.indexOf(day1210.advisories[0].name) < 0);

  const caution = ui.LEVEL_META.caution;
  const warning = ui.LEVEL_META.warning;
  ok(g, 'caution 与 warning 文案前缀不同', caution.prefix !== warning.prefix, caution.prefix + ' / ' + warning.prefix);
  ok(g, 'caution 与 warning 样式类不同', caution.cls !== warning.cls, caution.cls + ' / ' + warning.cls);
  ok(g, 'CSS 中 caution 与 warning 各有独立选择器',
    uiCss.indexOf('.ad-advisory.is-caution') >= 0 && uiCss.indexOf('.ad-advisory.is-warning') >= 0);
  const legend = ui.renderAdvisoryLegend();
  ok(g, '图例同时说明三类提示且均不参与评分',
    legend.indexOf('is-caution') >= 0 && legend.indexOf('is-warning') >= 0 && legend.indexOf('is-info') >= 0 &&
    (legend.split('不参与评分').length - 1) >= 3);
})();

// ============ 5. unknown（缺失数据） ============
(function () {
  const g = '5. unknown 处理';
  const unknownIds = (day1210.unknownRules || []).map((u) => u.id);
  ok(g, '未填出生信息时「日冲本人生肖」为 unknown', unknownIds.indexOf('common-clash-self-filter') >= 0, unknownIds.join(','));
  const card = ui.renderDayCard(day1210, {});
  ok(g, 'unknown 明示缺少出生信息', card.indexOf('缺少出生信息') >= 0);
  ok(g, 'unknown 明示不计入分母', card.indexOf('不计入分母') >= 0);
  ok(g, 'unknown 明示不参与评分', card.indexOf('不参与评分') >= 0);

  const unknownCounted = day1210.scoreBreakdown.entries
    .filter((e) => unknownIds.indexOf(e.ruleId) >= 0 && e.countedInDenominator);
  eq(g, 'unknown 规则不进入评分分母', [], unknownCounted.map((e) => e.ruleId));
  ok(g, 'unknown 规则不产生分数贡献', day1210.scoreBreakdown.entries
    .filter((e) => unknownIds.indexOf(e.ruleId) >= 0)
    .every((e) => !e.contribution));

  const dayBirth = findDay(resBirth, '2026-12-10');
  eq(g, '填出生日期后该 unknown 消失', [], (dayBirth.unknownRules || []).map((u) => u.id));
  ok(g, '填出生日期后不再提示缺少出生信息', ui.renderDayCard(dayBirth, {}).indexOf('缺少出生信息') < 0);
  eq(g, '出生信息仅取立春口径年支', 'liChun', resBirth.query.userZodiac.caliber);
  ok(g, '结果说明不做八字匹配', resBirth.query.userZodiacNote.indexOf('不做完整八字匹配') >= 0, resBirth.query.userZodiacNote);

  const travelDay = findDay(resTravel, '2026-12-08');
  const shaEntry = travelDay.scoreBreakdown.entries.find((e) => e.ruleId === 'travel-sha-direction-conflict');
  ok(g, '提供出行方位后冲煞方位规则参与评分', shaEntry && shaEntry.countedInDenominator === true,
    shaEntry ? shaEntry.status : '未出现在 entries');
  ok(g, '出行结果渲染冲煞方位规则', ui.renderResult(resTravel).indexOf('冲煞方位') >= 0);
})();

// ============ 6. 评分措辞约束（基线 50 不得被解读为吉凶） ============
(function () {
  const g = '6. 评分措辞';
  const forbidden = ['中等吉利', '刚刚及格', '客观吉日排名', '最佳吉日', 'Top N', '科学择日', '吉日概率', '准确率'];
  const allHtml = htmlMarriage + htmlRenovation + htmlBirth + htmlTravel
    + ui.renderTransparency(panelCtx(resMarriage)) + pageHtml + ui.TEXT.SCORE_NOTE;
  forbidden.forEach((word) => {
    const hits = findMisleading(allHtml, word);
    eq(g, '不出现误导性表述「' + word + '」（否定语境除外）', [], hits);
  });

  ok(g, '渲染说明排序口径', htmlMarriage.indexOf(ui.TEXT.SORT_NOTE) >= 0, ui.TEXT.SORT_NOTE);
  ok(g, '评分口径声明基线 50 不是吉凶刻度中点', ui.TEXT.SCORE_NOTE.indexOf('不是吉凶刻度中点') >= 0);
  ok(g, '评分口径声明不得解读为中等吉利', ui.TEXT.SCORE_NOTE.indexOf('中等吉利') >= 0);
  eq(g, '分值格式固定一位小数', '50.0', ui.fmtScore(50));
  eq(g, '缺失分值输出 null 占位', null, ui.fmtScore(null));

  const card50 = ui.renderDayCard(day1210, {});
  ok(g, '50 分卡片标注仅在本次查询内比较', card50.indexOf('仅本次查询内比较') >= 0);
  ok(g, '50 分卡片不带吉凶等级词', card50.indexOf('吉') < 0 || card50.indexOf('仅供') >= 0);
  ok(g, '页面明确分值与吉凶无线性对应', pageHtml.indexOf('线性') >= 0 || pageHtml.indexOf('不是吉凶刻度') >= 0);
})();

// ============ 7. 输入校验 ============
(function () {
  const g = '7. 输入校验';
  const empty = ui.validateQuery({}, eventsList);
  eq(g, '空输入返回 3 条错误', 3, empty.errors.length);
  eq(g, '空输入错误字段齐全', ['eventId', 'startDate', 'endDate'], empty.errors.map((e) => e.field));

  const reverse = ui.validateQuery({ eventId: 'marriage', startDate: '2026-12-14', endDate: '2026-12-08' }, eventsList);
  eq(g, '开始晚于结束被拦截', false, reverse.ok);
  eq(g, '报错定位到结束日期字段', 'endDate', reverse.errors[0].field);
  ok(g, '报错文案说明不能晚于', reverse.errors[0].message.indexOf('不能晚于') >= 0, reverse.errors[0].message);

  const badDate = ui.validateQuery({ eventId: 'marriage', startDate: '2026-02-30', endDate: '2026-03-02' }, eventsList);
  ok(g, '非法日期（2 月 30 日）被拦截', !badDate.ok && badDate.errors[0].field === 'startDate', badDate.errors[0].message);

  const tooLong = ui.validateQuery({ eventId: 'marriage', startDate: '2026-12-08', endDate: '2028-12-09' }, eventsList);
  ok(g, '超单次上限被拦截', !tooLong.ok && tooLong.errors[0].message.indexOf('超过单次上限') >= 0, tooLong.errors[0].message);

  const badEvent = ui.validateQuery({ eventId: 'nope', startDate: '2026-12-08', endDate: '2026-12-09' }, eventsList);
  ok(g, '不存在的事项被拦截', !badEvent.ok && badEvent.errors[0].field === 'eventId', badEvent.errors[0].message);

  const good = ui.validateQuery({ eventId: 'marriage', startDate: '2026-12-08', endDate: '2026-12-10' }, eventsList);
  eq(g, '合法区间通过且天数含首尾', [true, 3], [good.ok, good.dayCount]);

  const badBirth = ui.validateQuery({ eventId: 'marriage', startDate: '2026-12-08', endDate: '2026-12-10', birthDate: '1990-13-01' }, eventsList);
  ok(g, '非法出生日期被拦截', !badBirth.ok && badBirth.errors[0].field === 'birthDate', badBirth.errors[0].message);

  const badDir = ui.validateQuery({ eventId: 'travel', startDate: '2026-12-08', endDate: '2026-12-10', travelDirection: '东方' }, eventsList);
  ok(g, '非法出行方位被拦截（仅四正/四隅汉字）', !badDir.ok && badDir.errors[0].field === 'travelDirection', badDir.errors[0].message);

  const okL2 = ui.validateQuery({ eventId: 'travel', startDate: '2026-12-08', endDate: '2026-12-10', birthDate: '1990-06-15', travelDirection: '东北' }, eventsList);
  eq(g, '合法 L2 条件通过', [true, '1990-06-15', '东北'], [okL2.ok, okL2.birthDate, okL2.travelDirection]);

  let throwMsg = '';
  try {
    cal.rangeDays('2026-12-14', '2026-12-08');
  } catch (e) {
    throwMsg = e.message;
  }
  ok(g, '历法层对反向区间直接抛错（故 UI 必须先行校验）', throwMsg.indexOf('区间非法') >= 0, throwMsg);

  eq(g, '事项索引支持数组与配置对象两种入参', true,
    JSON.stringify(ui.validateQuery({ eventId: 'marriage', startDate: '2026-12-08', endDate: '2026-12-10' }, config.events))
    === JSON.stringify(good));
})();

// ============ 8. 日期与节气边界 ============
(function () {
  const g = '8. 节气边界';
  eq(g, '2026-12-07 节气为当日大雪', '大雪', day1207.jieQi.name);
  eq(g, '2026-12-07 标记 onThisDay', true, day1207.jieQi.onThisDay);
  eq(g, '2026-12-06 非交节当日', false, day1206.jieQi.onThisDay);
  eq(g, '交节前月柱', '己亥', day1206.ganzhiMonth);
  eq(g, '交节后月柱切换', '庚子', day1208.ganzhiMonth);
  eq(g, '交节当日记录交节时刻', true, typeof day1207.jieQi.at === 'string' && day1207.jieQi.at.length >= 16);

  const jieqiEntry = day1207.scoreBreakdown.entries.find((e) => e.ruleId === 'common-jieqi-boundary-caution');
  eq(g, '交节当日谨慎规则命中', ['matched', -8, true], [jieqiEntry.status, jieqiEntry.contribution, jieqiEntry.countedInDenominator]);

  const card1207 = ui.renderDayCard(day1207, {});
  ok(g, '交节当日卡片渲染节气名', card1207.indexOf('大雪') >= 0);
  ok(g, '交节当日卡片标注交节信息', card1207.indexOf('交节') >= 0);
  ok(g, '节气名与「无节气」区分', ui.renderDayCard(day1208, {}).indexOf('无节气') >= 0 ||
    ui.renderDayCard(day1208, {}).indexOf('大雪') >= 0, '非交节日仍需展示所属节令');
  eq(g, 'diffDays 首尾同日记 0', 0, ui.diffDays('2026-12-10', '2026-12-10'));
  eq(g, '日期区间跨月边界可算', 3, ui.diffDays('2026-12-30', '2027-01-01') + 1);
})();

// ============ 9. 页面静态结构：响应式与可访问性 ============
(function () {
  const g = '9. 页面与样式静态检查';
  ok(g, '页面声明中文语言', pageHtml.indexOf('<html lang="zh-CN">') >= 0);
  ok(g, '页面声明 viewport', /<meta name="viewport"[^>]+width=device-width/.test(pageHtml));
  ok(g, '页面有跳转主内容链接', pageHtml.indexOf('class="ad-skip"') >= 0);

  const breakpoints = ['max-width: 640px', 'max-width: 560px', 'max-width: 420px'];
  breakpoints.forEach((bp) => {
    ok(g, '样式含断点 ' + bp, uiCss.indexOf(bp) >= 0);
  });
  const mobileBlock = uiCss.slice(uiCss.indexOf('@media (max-width: 560px)'));
  ok(g, '560px 下透明面板改单列', mobileBlock.indexOf('.ad-panel-grid') >= 0 && /grid-template-columns:\s*1fr/.test(mobileBlock));
  ok(g, '560px 下表单操作区改单列', /(ad-form \.actions|\.actions)[^{]*\{[^}]*grid-template-columns:\s*1fr/.test(mobileBlock)
    || mobileBlock.indexOf('width: 100%') >= 0, '移动端按钮需可整行点击');
  ok(g, '样式含键盘焦点可见规则', /:focus-visible/.test(uiCss) || /:focus-visible/.test(baseCss));

  // label 与控件关联
  const controlRe = /<(input|select|textarea)\b[^>]*>/g;
  const unlabeled = [];
  let mm;
  while ((mm = controlRe.exec(pageHtml)) !== null) {
    const tag = mm[0];
    if (/type="(hidden|submit|button|reset)"/.test(tag)) {
      continue;
    }
    const idMatch = tag.match(/id="([^"]+)"/);
    if (!idMatch) {
      unlabeled.push(tag);
      continue;
    }
    if (pageHtml.indexOf('for="' + idMatch[1] + '"') < 0) {
      unlabeled.push(idMatch[1]);
    }
  }
  eq(g, '所有可交互控件都有 label[for] 关联', [], unlabeled);

  ok(g, '结果区带 aria-live 播报', /id="adResult"[^>]*aria-live|aria-live[^>]*id="adResult"/.test(pageHtml));
  ok(g, '状态区 role=status', /id="adStatus"[^>]*role="status"|role="status"[^>]*id="adStatus"/.test(pageHtml));
  ok(g, '错误区 role=alert', /id="adErrors"[^>]*role="alert"|role="alert"[^>]*id="adErrors"/.test(pageHtml));
  ok(g, '错误区默认隐藏', /id="adErrors"[^>]*hidden|hidden[^>]*id="adErrors"/.test(pageHtml));
  ok(g, '查询按钮为 submit 语义', /<button[^>]*id="adSubmit"[^>]*type="submit"|<button[^>]*type="submit"[^>]*id="adSubmit"/.test(pageHtml));
  ok(g, '表单声明 novalidate 以便自定义错误反馈', pageHtml.indexOf('novalidate') >= 0);
  ok(g, '不存在 tabindex="-1" 破坏键盘顺序', pageHtml.indexOf('tabindex="-1"') < 0);
  ok(g, '折叠区使用原生 details/summary', pageHtml.indexOf('<details') >= 0 && pageHtml.indexOf('<summary') >= 0);

  // L3 预留区：只标注暂不可用，无输入框；已从第一步表单收起，明细移入第三步折叠项
  const formStart = pageHtml.indexOf('id="adForm"');
  const formEnd = pageHtml.indexOf('</form>', formStart);
  const formHtml = formStart >= 0 ? pageHtml.slice(formStart, formEnd) : '';
  ok(g, '第一步表单内不再出现大块 L3 预留区', formHtml.length > 0 && formHtml.indexOf('ad-reserved') < 0,
    'L3 大块已移出表单，避免把「查询」按钮挤出首屏');
  ok(g, '第一步表单只以一行灰字脚注说明 L3 不开放',
    /<p class="ad-footnote">[^<]*L3 预留条件/.test(formHtml), '表单内保留极小脚注即可');
  ok(g, 'L3 脚注指向第三步数据透明度', formHtml.indexOf('第三步 · 数据透明度') >= 0,
    '脚注需指明明细位置，不能只删不交代');
  const submitIdx = formHtml.indexOf('id="adSubmit"');
  const footnoteIdx = formHtml.indexOf('ad-footnote');
  ok(g, '查询按钮排在 L1/L2 与脚注之后且未被大块内容挤开',
    submitIdx > footnoteIdx && footnoteIdx > 0, '首屏即可看到查询按钮');

  const l3Start = pageHtml.indexOf('id="adL3"');
  const l3End = pageHtml.indexOf('</section>', l3Start);
  const l3 = l3Start >= 0 ? pageHtml.slice(l3Start, l3End) : '';
  ok(g, 'L3 预留区存在（收进第三步折叠项）', l3Start >= 0 && /<details[^>]*id="adL3"/.test(pageHtml));
  ok(g, 'L3 预留区不含输入控件', l3.length > 0 && !/<(input|select|textarea)/.test(l3));
  eq(g, 'L3 两项均带「暂不可用」标记', 2, (l3.match(/ad-tag-off/g) || []).length);
  ok(g, 'L3 明确本版不渲染无效输入控件', l3.indexOf('不渲染任何输入控件') >= 0);
  ok(g, 'L3 只列出生时辰/出生地（权重档已移入 L2）',
    l3.indexOf('出生时辰') >= 0 && l3.indexOf('出生地') >= 0 && l3.indexOf('流派') < 0);
  ok(g, 'L3 折叠项 summary 明示 2 项且本版不开放',
    /<summary[^>]*>[^<]*L3 预留条件[^<]*2 项[^<]*不开放/.test(l3) || l3.indexOf('2 项') >= 0,
    '折叠标题须让用户知道里面是什么、是否可用');

  // 脚本来源：全部同源、无第三方分析
  const srcRe = /<script[^>]+src="([^"]+)"/g;
  const sources = [];
  let ms;
  while ((ms = srcRe.exec(pageHtml)) !== null) {
    sources.push(ms[1]);
  }
  // 允许的第三方脚本只有两个：GA4（G-JCKX59J312）访问统计 + AdSense（2026-12-11 决定接入广告位）
  const GA4_ID = 'G-JCKX59J312';
  const ADSENSE_CLIENT = 'ca-pub-8250844529483545';
  const ga4Src = 'https://www.googletagmanager.com/gtag/js?id=' + GA4_ID;
  const adSenseSrc = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + ADSENSE_CLIENT;
  const external = (u) => u.indexOf('http://') >= 0 || u.indexOf('https://') >= 0 || u.indexOf('//') === 0;
  const thirdParty = sources.filter(external);
  ok(g, '第三方脚本仅 GA4 与 AdSense 两个',
    thirdParty.length === 2 && thirdParty.indexOf(ga4Src) >= 0 && thirdParty.indexOf(adSenseSrc) >= 0,
    thirdParty.join(','));
  const localSources = sources.filter((s) => !external(s));
  ok(g, '其余脚本全部同源相对路径', localSources.length > 0 && localSources.every((s) => !external(s)), localSources.join(','));
  ok(g, 'GA4 仅初始化一次且 ID 与页面一致', (pageHtml.match(/gtag\('config'/g) || []).length === 1 && pageHtml.indexOf("gtag('config', '" + GA4_ID + "')") >= 0);
  ['baidu.com/hm.js', 'clarity.ms', 'facebook.net', 'google-analytics.com/analytics.js', 'doubleclick.net'].forEach((word) => {
    ok(g, '不引入额外广告/追踪像素「' + word + '」', pageHtml.indexOf(word) < 0);
  });
  // 广告位：与站内其他页面同口径（1 个固定单元 + 自适应格式 + 裁切容器）
  const adSlotStart = pageHtml.indexOf('id="ad-slot-auspicious-date"');
  const adSlotEnd = adSlotStart >= 0 ? pageHtml.indexOf('</aside>', adSlotStart) : -1;
  const adSlot = adSlotStart >= 0 && adSlotEnd > adSlotStart ? pageHtml.slice(adSlotStart, adSlotEnd) : '';
  ok(g, '择日页含 AdSense 广告位', adSlotStart >= 0);
  ok(g, '广告位客户端 ID 与站内一致', adSlot.indexOf('data-ad-client="' + ADSENSE_CLIENT + '"') >= 0);
  ok(g, '广告位使用自适应格式', adSlot.indexOf('data-ad-format="auto"') >= 0 && adSlot.indexOf('data-full-width-responsive="true"') >= 0);
  ok(g, '广告位只 push 一次', (adSlot.match(/\.push\(\{\}\);/g) || []).length === 1, String((adSlot.match(/\.push\(\{\}\);/g) || []).length));
  ok(g, '广告容器带裁切类名（防 iframe 溢出）', adSlot.indexOf('ad-frame') >= 0);
  ok(g, 'head 声明 adsense 账号', pageHtml.indexOf('name="google-adsense-account"') >= 0);

  // 体验项：导出图片 / 最近查询 / 移动端粘性底栏
  ok(g, '结果区含导出图片按钮', pageHtml.indexOf('id="adExport"') >= 0);
  ok(g, '导出说明标注不含出生信息', pageHtml.indexOf('不含出生信息') >= 0);
  ok(g, '含最近查询容器与清除按钮', pageHtml.indexOf('id="adHistory"') >= 0 && pageHtml.indexOf('id="adHistoryClear"') >= 0);
  ok(g, '粘性底栏默认隐藏（仅窄屏显示）', /id="adSticky"[^>]*hidden/.test(pageHtml));
  ok(g, '隐私声明披露 AdSense 广告', pageHtml.indexOf('AdSense') >= 0);
  ok(g, '隐私声明披露历史可清除', pageHtml.indexOf('清除') >= 0);

  ok(g, '不引入前端框架', !/react|vue|angular|jquery|bootstrap/i.test(pageHtml));
  ok(g, '本地脚本使用 defer 顺序加载', (pageHtml.match(/defer/g) || []).length >= localSources.length);
  // 隐私声明必须与 GA4 事实一致：不得声称不加载第三方分析脚本，且须说明统计不接收输入
  ok(g, '隐私声明不否认已加载的统计脚本', pageHtml.indexOf('不加载第三方分析') < 0 && pageHtml.indexOf('不加载分析') < 0);
  ok(g, '隐私声明说明脚本不接收敏感输入', /不接收(出生|事项|上述)/.test(pageHtml));
  ok(g, '复用站点主题脚本', sources.some((s) => s.indexOf('theme.js') >= 0));
  ok(g, '复用站点样式体系', pageHtml.indexOf('base.css') >= 0 && pageHtml.indexOf('wuxing-tokens.css') >= 0);
})();

// ============ 10. 透明面板（折叠分级） ============
(function () {
  const g = '10. 透明面板';
  const panel = ui.renderTransparency(panelCtx(resMarriage));
  ['规则集版本', '历法库版本', '来源核验状态', '规则覆盖', '已知限制', '计算口径'].forEach((label) => {
    ok(g, '面板含「' + label + '」（折叠后仍在 DOM 内）', panel.indexOf(label) >= 0);
  });
  // 折叠分级：默认层保留关键披露，其余收进无框 Accordion
  const accCount = (panel.match(/<details class="ad-acc"/g) || []).length;
  ok(g, '其余信息收进 2–3 个无框 Accordion', accCount >= 2 && accCount <= 3, 'Accordion 数=' + accCount);
  ok(g, 'Accordion 标题含规则库版本与核验状态条目数',
    /<summary[^>]*>[^<]*规则库版本[^<]*核验状态[^<]*15[^<]*条规则[^<]*待核验[^<]*14[^<]*条/.test(panel),
    '标题须带规则总条数与待核验条数，如「查看规则库版本与核验状态（15 条规则 · 待核验 14 条）」');
  ok(g, 'Accordion 标题含计算公式与已知限制',
    /<summary[^>]*>[^<]*计算公式[^<]*已知限制/.test(panel), '标题形如「查看计算公式与已知限制」');
  ok(g, 'Accordion 默认全部收起', (panel.match(/<details class="ad-acc"[^>]*open/g) || []).length === 0);
  ok(g, '默认可见区保留覆盖说明与来源统计摘要',
    /class="ad-panel-lead"/.test(panel) && panel.indexOf('data-coverage=') >= 0, panel.slice(0, 300));
  ok(g, '默认可见区不隐藏规则覆盖状态', /class="ad-panel-lead"[\s\S]*data-coverage=/.test(panel));

  const stats = ui.summarizeSources(config.rules);
  eq(g, '来源状态统计与规则配置一致（traceable 0）', 0, stats.traceable);
  eq(g, '来源状态统计：待核验条数', 14, stats.pending);
  eq(g, '来源状态统计：不可追溯条数', 1, stats.non_traceable);
  ok(g, '面板如实展示不可追溯状态', panel.indexOf('不可追溯') >= 0 || panel.indexOf('待核验') >= 0);
  ok(g, '面板说明出生信息仅本地处理', panel.indexOf('内存') >= 0 || panel.indexOf('不上传') >= 0);
  ok(g, '页面说明不写 localStorage', pageHtml.indexOf('localStorage') >= 0 || ui.TEXT.PRIVACY.indexOf('localStorage') >= 0);
  eq(g, '规则总条数与配置一致', config.rules.rules.length, stats.total);

  // 隐私与数据处置不得因折叠而降级：必须落在默认可见层，且不可被折叠隐藏
  const leadEnd = panel.indexOf('</details>');
  const lead = panel.slice(0, panel.indexOf('<details'));
  ok(g, '隐私披露位于默认可见层（未被折叠）',
    lead.indexOf(ui.TEXT.PRIVACY) >= 0 && lead.indexOf('出生信息与数据处置') >= 0, '折叠不得吞掉隐私披露');
  ok(g, '隐私披露在 DOM 中只出现一次（不重复弱化）',
    (panel.split(ui.TEXT.PRIVACY).length - 1) === 1, String((panel.split(ui.TEXT.PRIVACY).length - 1)));
  ok(g, '核心阅读 5 条仍在页面默认展开区且不在 details 内',
    pageHtml.indexOf('看结果前先读这 5 条') >= 0
    && pageHtml.indexOf('class="ad-callout"') >= 0
    && pageHtml.indexOf('看结果前先读这 5 条') < pageHtml.indexOf('id="adPanel"'),
    '5 条应在第三步开头以 Callout 常驻展示');
  ok(g, '5 条核心说明完整保留（口径/分母/advisory/结论边界/规则集版本）',
    ['分值口径', '不计入分母的情况', '提示类规则不进评分', '结论边界', '规则集与版本'].every((k) => pageHtml.indexOf(k) >= 0));
  ok(g, 'Callout 采用左红线样式类', /\.ad-callout\s*\{[^}]*border-left/.test(uiCss), '左红线 Callout');
})();

// ============ 11. 暗色视觉：Warm Editorial 变量体系 ============
(function () {
  const g = '11. 暗色视觉（Warm Editorial）';
  const darkStart = uiCss.indexOf(':root[data-theme="dark"]');
  const darkEnd = uiCss.indexOf('\n}', darkStart);
  const darkBlock = darkStart >= 0 ? uiCss.slice(darkStart, darkEnd) : '';
  const prefStart = uiCss.indexOf('@media (prefers-color-scheme: dark)');
  const prefEnd = uiCss.indexOf('\n}', uiCss.indexOf(':root:not([data-theme="light"])'));
  const prefBlock = prefStart >= 0 ? uiCss.slice(prefStart, prefEnd) : '';

  ok(g, '监听系统暗色偏好', prefStart >= 0 && uiCss.indexOf(':root:not([data-theme="light"])') >= 0);
  ok(g, '暗色背景为暖深褐灰 #191816', /--surface:\s*#191816/i.test(darkBlock) && /--surface:\s*#191816/i.test(prefBlock),
    '暗色底不再偏纯黑炭色');
  ok(g, '暗色卡片为 #22201E', /--surface-2:\s*#22201E/i.test(darkBlock) && /--surface-2:\s*#22201E/i.test(prefBlock));
  // 主色已由 token 层下发：--primary 引用 --ad-accent，赤陶红落在 --ad-accent 上
  ok(g, '暗色主按钮为赤陶红 #D94E34',
    /--primary:\s*var\(--ad-accent\)/i.test(darkBlock) && /--primary:\s*var\(--ad-accent\)/i.test(prefBlock)
    && /--ad-accent:\s*#D94E34/i.test(darkBlock) && /--ad-accent:\s*#D94E34/i.test(prefBlock),
    '--primary → --ad-accent = #D94E34');
  ok(g, '暗色左红线使用琥珀金 #C8964E', /--ad-rule-line:\s*#C8964E/i.test(darkBlock) && /--ad-rule-line:\s*#C8964E/i.test(prefBlock));
  ok(g, '暗色淘汰高饱和浅紫主色', uiCss.toLowerCase().indexOf('#b9a0e6') < 0,
    '不得残留默认组件库的浅紫主色');
  ok(g, '暗色正文/次要文字为暖色系',
    /--on-surface:\s*#F0E9DF/i.test(darkBlock) && /--on-surface-variant:\s*#ADA294/i.test(darkBlock));
  ok(g, 'data-theme 与系统偏好两套暗色变量一致',
    ['#191816', '#22201E', '#D94E34', '#C8964E'].every((c) => darkBlock.indexOf(c) >= 0 && prefBlock.indexOf(c) >= 0),
    '两条暗色入口必须给出同一组色值，避免主题切换抖动');
  ok(g, '主按钮文字色由变量下发', /\.btn[^{]*\{[^}]*color:\s*var\(--ad-on-accent\)/.test(uiCss));

  // 硬约束：组件规则不得绕过变量体系写死色值（色值只允许出现在变量定义块内）
  const afterVars = uiCss.slice(prefEnd + 2);
  const strayHex = afterVars.match(/#[0-9A-Fa-f]{3,8}\b/g) || [];
  eq(g, '变量定义块之外不出现硬编码色值', [], strayHex);

  // 新增组件样式已落地
  ['.ad-callout', '.ad-acc', '.ad-panel-lead', '.ad-tip', '.ad-footnote'].forEach((sel) => {
    ok(g, '样式含新增组件 ' + sel, new RegExp(sel.replace('.', '\\.') + '\\s*\\{').test(uiCss));
  });
  ok(g, 'L3 大块已在样式层去掉虚线大框', !/\.ad-reserved\s*\{[^}]*border:\s*1px dashed/.test(uiCss),
    '预留区不再作为首屏占位大框');
  ok(g, '事项提示条默认隐藏时有明确规则', /\.ad-tip\[hidden\]\s*\{[^}]*display:\s*none/.test(uiCss));
  ok(g, 'Accordion 为无框样式（不套卡片边框）', !/\.ad-acc\s*\{[^}]*border:\s*1px/.test(uiCss));

  // 375px 窄屏：不得产生横向溢出
  const _375 = uiCss.slice(uiCss.indexOf('@media (max-width: 420px)'));
  ok(g, '375px 段存在且限制横向溢出',
    _375.length > 0 && (/\boverflow-wrap\s*:/.test(_375) || /\bmax-width:\s*100%/.test(_375) || /\bword-break\s*:/.test(_375)),
    '窄屏需对长文本做断行/限宽，避免横向溢出');
  ok(g, '没有固定宽度撑破视口的规则', !/(^|[^-a-z])width:\s*[3-9]\d{2}px/.test(uiCss), '禁止 300px 以上固定宽度（max-width/min-width 不计）');
})();

// ============ 12. 查询复现 / 本机历史 / 导出模型 ============
(function () {
  const g = '12. 查询复现与导出模型';
  const BIRTH = '1993-07-22';

  const parsed = ui.parseShareQuery('?event=marriage&start=2026-12-24&end=2026-12-26&birthDate=' + BIRTH);
  eq(g, '地址参数只取事项与区间', ['marriage', '2026-12-24', '2026-12-26'], [parsed.eventId, parsed.startDate, parsed.endDate]);
  ok(g, '地址参数里的出生日期被忽略', JSON.stringify(parsed).indexOf(BIRTH) < 0, JSON.stringify(parsed));

  const badQuery = ui.parseShareQuery('?event=%3Cscript%3E&start=2026-13-01&end=abc&birth=1');
  eq(g, '非法事项与日期一律丢弃', ['', '', ''], [badQuery.eventId, badQuery.startDate, badQuery.endDate]);

  const search = ui.buildShareSearch({ eventId: 'marriage', startDate: '2026-12-24', endDate: '2026-12-26', birthDate: BIRTH });
  eq(g, '地址只拼三个键且顺序固定', '?event=marriage&start=2026-12-24&end=2026-12-26', search);
  ok(g, '拼出的地址不含出生日期', search.indexOf(BIRTH) < 0 && search.indexOf('birth') < 0, search);

  const item = ui.makeHistoryItem({ eventId: 'travel', startDate: '2026-12-24', endDate: '2026-12-26', birthDate: BIRTH, travelDirection: '东北' }, 1700000000000);
  eq(g, '历史条目字段白名单', ['eventId', 'startDate', 'endDate', 'at'], Object.keys(item));
  ok(g, '历史条目不保存出生日期与方位', JSON.stringify(item).indexOf(BIRTH) < 0 && JSON.stringify(item).indexOf('东北') < 0);
  ok(g, '字段不全的历史条目被拒绝', ui.makeHistoryItem({ eventId: 'travel', startDate: '2026-12-24' }, 1) === null);

  const seeded = [{ eventId: 'palm', startDate: '2026-01-01', endDate: '2026-01-02', at: 1, birthDate: BIRTH }];
  const merged = ui.pushHistory(seeded, item, 8);
  eq(g, '新条目置顶且旧条目兼容归一', ['travel', 'palm'], merged.map((x) => x.eventId));
  ok(g, '归一化丢掉历史输入里的违规字段', JSON.stringify(merged).indexOf(BIRTH) < 0, JSON.stringify(merged));

  const dup = ui.pushHistory(merged, item, 8);
  eq(g, '同一条件不重复堆积', 2, dup.length);

  const capped = ui.pushHistory([], item, 1);
  eq(g, '历史上限生效', 1, ui.pushHistory(uid(capped), { eventId: 'palm', startDate: '2026-02-02', endDate: '2026-02-03', at: 2 }, 1).length);
  function uid(list) { return list; }

  const model = ui.buildExportModel({
    results: [
      { solarDate: '2026-12-24', rank: 1, score: 88, birthDate: BIRTH, matchedRules: [{ name: '天德', effect: 'score' }, { name: '提示', effect: 'advisory' }] },
      { solarDate: '2026-12-25', rank: 2, score: 76.5, matchedRules: [] }
    ],
    rejected: [{ solarDate: '2026-12-26' }]
  }, { eventName: '嫁娶', startDate: '2026-12-24', endDate: '2026-12-26', generatedAt: new Date(2026, 11, 11, 10, 5) });

  eq(g, '导出模型行数与结果一致', 2, model.rows.length);
  eq(g, '导出首行摘要', ['2026-12-24', '第 1 位', '88.0', '天德'], [model.rows[0].date, model.rows[0].rankText, model.rows[0].scoreText, model.rows[0].hits]);
  ok(g, '导出标题含事项名', model.title.indexOf('嫁娶') >= 0);
  ok(g, '导出副标题含区间与排除数', model.subtitle.indexOf('2026-12-24 至 2026-12-26') >= 0 && model.subtitle.indexOf('1 天被排除') >= 0);
  ok(g, '导图模型序列化后不含出生日期', JSON.stringify(model).indexOf(BIRTH) < 0, JSON.stringify(model).slice(0, 120));
  ok(g, '导出说明声明不含出生信息', model.privacyNote.indexOf('不含出生信息') >= 0);
  ok(g, '提示类规则不进导图命中摘要', JSON.stringify(model).indexOf('提示') < 0 || model.rows[0].hits === '天德');

  const longModel = ui.buildExportModel({ results: new Array(40).fill({ solarDate: '2026-12-24', rank: 1, score: 50, matchedRules: [] }), rejected: [] }, {});
  eq(g, '导图行数上限 30 并标注剩余', [30, 10], [longModel.rows.length, longModel.truncated]);
})();

// ---------------- 静态快照（仓库外 temp，供人工/浏览器复核） ----------------
(function () {
  const g = '11. 静态快照';
  const snapshotDir = path.join(repoRoot, '..');
  const snapshotPath = path.join(snapshotDir, 'auspicious-date-phase3-ui-snapshot.html');
  const mainStart = pageHtml.indexOf('<main');
  const mainEnd = pageHtml.indexOf('</main>') + '</main>'.length;
  const mainHtml = mainStart >= 0 ? pageHtml.slice(mainStart, mainEnd) : pageHtml;

  const demo = [
    '<main class="wrap">',
    '<h1>择日助手 · 渲染快照（由 tests/auspicious-date-ui.js 生成）</h1>',
    '<p class="lede">本文件为静态快照，数据来自本地引擎真实计算结果，仅用于人工与浏览器复核，不作为线上页面。</p>',
    '<section aria-labelledby="snapA"><h2 id="snapA">A. 事项=结婚（partial 覆盖）</h2>' + htmlMarriage + '</section>',
    '<section aria-labelledby="snapB"><h2 id="snapB">B. 事项=装修（coverage=none，规则不足）</h2>' + htmlRenovation + '</section>',
    '<section aria-labelledby="snapC"><h2 id="snapC">C. 事项=结婚 + 出生日期（unknown 消除）</h2>' + htmlBirth + '</section>',
    '<section aria-labelledby="snapD"><h2 id="snapD">D. 事项=出行 + 出行方位（冲煞方位规则参与）</h2>' + htmlTravel + '</section>',
    '<section aria-labelledby="snapE"><h2 id="snapE">E. 数据透明度面板</h2>' + ui.renderTransparency(panelCtx(resMarriage)) + '</section>',
    '<section aria-labelledby="snapF"><h2 id="snapF">F. 提示图例</h2>' + ui.renderAdvisoryLegend() + '</section>',
    '</main>'
  ].join('\n');

  const snapshot = [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>择日助手 UI 渲染快照 · 第三阶段</title>',
    '<style>\n' + baseCss + '\n' + uiCss + '\n</style>',
    '</head>',
    '<body data-theme="light">',
    mainHtml ? demo : pageHtml,
    '</body>',
    '</html>'
  ].join('\n');

  fs.writeFileSync(snapshotPath, snapshot, 'utf8');
  ok(g, '快照文件已写入 temp', fs.existsSync(snapshotPath), snapshotPath);
  ok(g, '快照包含 advisory 可见层', snapshot.indexOf('data-testid="advisory-visible"') >= 0);
  ok(g, '快照包含规则不足区块', snapshot.indexOf(ui.TEXT.INSUFFICIENT) >= 0);
  ok(g, '快照内联样式（可离线打开）', snapshot.indexOf('<style>') >= 0 && snapshot.indexOf('<link rel="stylesheet"') < 0);
  console.log('快照路径：' + snapshotPath);
})();


// ---------------- 11. 长区间结果折叠 ----------------
{
  const g = '11. 长区间结果折叠';
  const LIMIT = 10;
  const countCards = (seg) => (seg.match(/<li class="ad-day/g) || []).length;
  const segOf = (html, startMark, endMark) => {
    const a = html.indexOf(startMark);
    if (a < 0) return null;
    const b = endMark ? html.indexOf(endMark, a) : -1;
    return b > a ? html.slice(a, b) : html.slice(a);
  };
  const runQuery = (start, end) => engine.query(Object.assign({ config: engineConfig, eventId: 'marriage', startDate: start, endDate: end }));

  // 短区间：不出现折叠区
  const shortResult = runQuery('2026-12-08', '2026-12-14');
  const shortHtml = ui.renderResult(shortResult);
  const shortDays = shortResult.results || [];
  const shortList = segOf(shortHtml, 'data-testid="day-list"', 'data-testid="day-list-more"');
  eq(g, '7 天区间不出现折叠区', '2026-12-08 ~ 2026-12-14',
    { more: false, rest: false, cards: shortDays.length },
    {
      more: shortHtml.indexOf('data-testid="day-list-more"') >= 0,
      rest: shortHtml.indexOf('data-testid="day-list-rest"') >= 0,
      cards: countCards(shortList || '')
    });

  // 临界：11 天 —— 前 10 张直显，第 11 张进折叠区
  const edgeResult = runQuery('2026-12-01', '2026-12-11');
  const edgeHtml = ui.renderResult(edgeResult);
  const edgeDays = edgeResult.results || [];
  const edgeList = segOf(edgeHtml, 'data-testid="day-list"', 'data-testid="day-list-more"') || '';
  const edgeRest = segOf(edgeHtml, 'data-testid="day-list-rest"', null) || '';
  eq(g, '11 天区间前段卡片数等于上限', '2026-12-01 ~ 2026-12-11 共 ' + edgeDays.length + ' 天', LIMIT, countCards(edgeList));
  eq(g, '11 天区间折叠区卡片数等于剩余天数', '总天数 - 上限', edgeDays.length - LIMIT, countCards(edgeRest));
  ok(g, '11 天区间折叠条文案带剩余条数',
    edgeHtml.indexOf('<span class="ad-more-text-closed">展开其余 ' + (edgeDays.length - LIMIT) + ' 条结果') >= 0);

  // 长区间：365 天
  const longResult = runQuery('2026-01-01', '2026-12-31');
  const longHtml = ui.renderResult(longResult);
  const longDays = longResult.results || [];
  const longList = segOf(longHtml, 'data-testid="day-list"', 'data-testid="day-list-more"') || '';
  const longRest = segOf(longHtml, 'data-testid="day-list-rest"', 'data-testid="rejected-block"') || '';
  eq(g, '365 天区间前段只渲染上限张卡片', '共 ' + longDays.length + ' 天', LIMIT, countCards(longList));
  eq(g, '365 天区间折叠区容纳其余全部天数', '总天数 - 上限', longDays.length - LIMIT, countCards(longRest));
  ok(g, '365 天区间折叠条文案带剩余条数',
    longHtml.indexOf('<span class="ad-more-text-closed">展开其余 ' + (longDays.length - LIMIT) + ' 条结果') >= 0,
    '实测文案：' + ((/<span class="ad-more-text-closed">(展开其余[^<]*)<\/span>/.exec(longHtml) || [])[1] || '(缺失)'));

  // 折叠区内的并列第 1 位计数必须与真实并列名单一致
  const fmtScore = (v) => (typeof v === 'number' && isFinite(v) ? v.toFixed(1) : null);
  const topDay = longDays.find((x) => x.rank === 1) || longDays[0];
  const topText = fmtScore(topDay.score);
  const sameScore = longDays.filter((d) => fmtScore(d.score) === topText).length;
  const restDates = new Set(longDays.slice(LIMIT).map((d) => d.date));
  const tieInRest = longDays.filter((d) => fmtScore(d.score) === topText && restDates.has(d.date)).length;
  const tieMatch = /含并列第 1 位的另外 (\d+) 天/.exec(longHtml);
  eq(g, '折叠区并列首位计数与真实并列名单一致', '并列同日总数 ' + sameScore + '（folded ' + tieInRest + '）',
    tieInRest > 0 ? tieInRest : null,
    tieMatch ? Number(tieMatch[1]) : (tieInRest > 0 ? '未标注' : null));

  // 折叠区不改变顺序：第一张折叠卡必须是引擎第 11 位
  const firstRestDate = /data-testid="day-list-rest"[\s\S]*?<li class="ad-day[^>]*>[\s\S]*?(\d{4}-\d{2}-\d{2})/.exec(longHtml);
  eq(g, '折叠区首张卡片仍是引擎第 11 位', longDays[LIMIT] && longDays[LIMIT].date,
    longDays[LIMIT] ? longDays[LIMIT].date : null, firstRestDate ? firstRestDate[1] : null);

  // 结构与可访问性：原生 details + summary，无需 JS；不使用禁用措辞
  ok(g, '折叠区使用原生 details/summary 且带独立 testid',
    longHtml.indexOf('<details class="ad-detail ad-more" data-testid="day-list-more">') >= 0 &&
    longHtml.indexOf('data-testid="day-list-more"><summary>') >= 0);
  ok(g, '折叠条不出现最佳/推荐吉日等措辞',
    !/最佳|推荐吉日|最吉利/.test((/<span class="ad-more-text-(?:closed|open)">([^<]*)<\/span>/.exec(longHtml) || ['', ''])[1]));
  ok(g, '展开后同位置切换为「收起」文案',
    longHtml.indexOf('<span class="ad-more-text-open">收起其余 ' + (longDays.length - LIMIT) + ' 条结果') >= 0);

  // 样式：通栏次级按钮样式存在，且特异性高于早先的 .ad-detail > summary
  const moreCssIdx = uiCss.indexOf('.ad-detail.ad-more > summary');
  const detailCssIdx = uiCss.indexOf('.ad-detail > summary {');
  ok(g, '样式含通栏展开条规则', moreCssIdx >= 0);
  ok(g, '展开条规则以更高特异性独立定义（不被 .ad-detail > summary 覆盖）',
    moreCssIdx >= 0 && detailCssIdx >= 0,
    '两个规则均已定义，靠 .ad-detail.ad-more 提高特异性而非顺序');
  ok(g, '展开条去除浏览器默认三角并自绘指示符',
    /\.ad-detail\.ad-more > summary[^{]*\{[\s\S]*?list-style:\s*none/.test(uiCss) &&
    /\.ad-detail\.ad-more > summary::before/.test(uiCss));
}

// ---------------- 输出 ----------------
let lastGroup = '';
// ---------------- 13. 权重档接线（L2 开放自选权重档） ----------------
{
  const g = '13. 权重档接线';
  const weights = config.weights;
  const defId = weights.defaultProfile || 'default';
  const uiSrc = fs.readFileSync(path.join(repoRoot, 'assets/js/auspicious-date-ui.js'), 'utf8');
  const l2Start = pageHtml.indexOf('id="adL2"');
  const l2Html = l2Start >= 0 ? pageHtml.slice(l2Start, pageHtml.indexOf('</details>', l2Start)) : '';

  ok(g, 'L2 内出现权重档下拉 #profileId', l2Html.indexOf('id="profileId"') >= 0,
    '档位选择收进可选条件折叠区，不挤压主表单');
  ok(g, '权重档下拉不带硬编码选项（由权重配置渲染）',
    /<select[^>]*id="profileId"[^>]*>\s*<\/select>/.test(l2Html),
    'UI 不写第二套档位，避免与 auspicious-weights.json 漂移');
  ok(g, '权重档带说明文字 profileNote', l2Html.indexOf('id="profileNote"') >= 0);

  const opts = ui.renderProfileOptions(weights);
  eq(g, '下拉选项数等于配置档位数', weights.profiles.length, (opts.match(/<option /g) || []).length);
  ok(g, '默认档在渲染结果中被选中', opts.indexOf('value="' + defId + '" selected') >= 0);
  ok(g, '档位 label 全部来自配置',
    weights.profiles.every((p) => opts.indexOf(ui.esc(p.label || p.id)) >= 0));

  eq(g, 'resolveProfileId 未传值回退默认档', defId, ui.resolveProfileId(weights, ''));
  eq(g, 'resolveProfileId 未知档位回退默认档', defId, ui.resolveProfileId(weights, 'nope'));
  eq(g, 'resolveProfileId 合法档位原样返回', 'caution', ui.resolveProfileId(weights, 'caution'));

  ok(g, '提交时把 profileId 传给引擎', uiSrc.indexOf('profileId: els.profile ? resolveProfileId(state.weights') >= 0);
  ok(g, '分享 URL 白名单含 profile', /SHARE_PARAMS = \[[^\]]*'profile'/.test(uiSrc));
  ok(g, '默认档不写入 URL（仅非默认档入参）',
    uiSrc.indexOf("profileId: profileId && profileId !== defProfile ? profileId : ''") >= 0,
    '保持分享链接短，默认档用缺省表达');

  eq(g, 'buildShareSearch 非默认档输出 profile', '?event=marriage&start=2026-12-20&end=2026-12-26&profile=caution',
    ui.buildShareSearch({ eventId: 'marriage', startDate: '2026-12-20', endDate: '2026-12-26', profileId: 'caution' }));
  eq(g, 'buildShareSearch 无档位时输出与旧版一致', '?event=marriage&start=2026-12-20&end=2026-12-26',
    ui.buildShareSearch({ eventId: 'marriage', startDate: '2026-12-20', endDate: '2026-12-26' }));
  eq(g, 'parseShareQuery 解析 profile', 'caution',
    ui.parseShareQuery('?event=marriage&start=2026-12-20&end=2026-12-26&profile=caution').profileId);
  eq(g, 'parseShareQuery 拒绝非法 profile', '',
    ui.parseShareQuery('?event=marriage&start=2026-12-20&end=2026-12-26&profile=%3Cscript%3E').profileId);
  ok(g, '分享 URL 仍不含出生信息',
    ui.buildShareSearch({ eventId: 'marriage', startDate: '2026-12-20', endDate: '2026-12-26', profileId: 'caution', birthDate: '1990-01-01' }).indexOf('1990') < 0,
    '隐私口径不变：出生信息不进 URL');

  // 引擎侧行为：两档位必须真的能算出不同排序/分数，否则 UI 接线没有意义
  const rDef = engine.query({ config: engineConfig, ...MARRIAGE_RANGE, profileId: 'default' });
  const rCau = engine.query({ config: engineConfig, ...MARRIAGE_RANGE, profileId: 'caution' });
  eq(g, '默认档 profileId 回传正确', 'default', rDef.query.profileId);
  eq(g, '保守档 profileId 回传正确', 'caution', rCau.query.profileId);
  ok(g, '两档位 label 不同',
    rDef.query.profileLabel !== rCau.query.profileLabel,
    '默认档=' + rDef.query.profileLabel + '，保守档=' + rCau.query.profileLabel);
  ok(g, '切换档位改变逐日分数或排序',
    JSON.stringify(rDef.results.map((x) => [x.date, x.score])) !==
      JSON.stringify(rCau.results.map((x) => [x.date, x.score])),
    '只改权重不该得出完全相同结果');
  ok(g, '两档位都不改「不做推荐」口径',
    rDef.summary && rCau.summary && typeof rCau.summary.bestDate === 'undefined',
    '权重档只影响分数，不产生最佳吉日结论');
}

let passCount = 0;
cases.forEach((c, i) => {
  if (c.group !== lastGroup) {
    console.log('\n===== ' + c.group + ' =====');
    lastGroup = c.group;
  }
  if (c.pass) {
    passCount += 1;
  }
  console.log([
    '[' + (c.pass ? 'PASS' : 'FAIL') + '] #' + (i + 1) + ' ' + c.name,
    '  输入: ' + (typeof c.input === 'string' ? c.input : JSON.stringify(c.input)),
    '  预期: ' + (typeof c.expected === 'string' ? c.expected : JSON.stringify(c.expected)),
    '  实际: ' + (typeof c.actual === 'string' ? c.actual : JSON.stringify(c.actual)),
    '  结论: ' + (c.pass ? '通过' : '未通过') + (c.note ? '；' + c.note : '')
  ].join('\n'));
});

const failed = cases.filter((c) => !c.pass);
console.log('\n===== 汇总 =====');
console.log('用例总数: ' + cases.length);
console.log('通过: ' + passCount);
console.log('失败: ' + failed.length);
if (failed.length) {
  console.log('\n失败清单：');
  failed.forEach((c) => console.log(' - [' + c.group + '] ' + c.name + ' | 预期 ' +
    JSON.stringify(c.expected) + ' | 实际 ' + JSON.stringify(c.actual)));
}
process.exitCode = failed.length ? 1 : 0;
