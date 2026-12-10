// 测试对象：真实 UI 模块 + 真实引擎 + 真实配置，用最小 DOM/fetch 桩驱动真实 onSubmit 流程
// 目的：验证「配置加载失败」与「用户输入校验失败」两种状态互不混淆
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

const cases = [];
function ok(group, name, cond, note) {
  cases.push({
    group,
    name,
    input: '见预期',
    expected: '通过',
    actual: cond ? '通过' : '未通过',
    pass: !!cond,
    note: note || ''
  });
}
function eq(group, name, expected, actual, note) {
  const pass = JSON.stringify(expected) === JSON.stringify(actual);
  cases.push({ group, name, input: '见预期', expected, actual, pass, note: note || '' });
}

// ---------------- 最小 DOM 桩 ----------------
function makeEl(id) {
  return {
    id,
    value: '',
    disabled: false,
    hidden: false,
    innerHTML: '',
    textContent: '',
    attributes: {},
    listeners: {},
    _input: null,
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    querySelector() { if (!this._input) { this._input = { value: '', disabled: false }; } return this._input; },
    reset() { this.value = ''; }
  };
}

const IDS = ['adForm', 'eventId', 'startDate', 'endDate', 'birthDate', 'birthField', 'birthNote',
  'travelDirection', 'travelDirectionField', 'travelDirectionNote',
  'adSubmit', 'adReset', 'adStatus', 'adErrors', 'adResult', 'adPanel'];

function makeDoc() {
  const map = {};
  IDS.forEach((id) => { map[id] = makeEl(id); });
  return {
    readyState: 'complete',
    getElementById(id) { return map[id] || null; },
    getElementsByTagName() { return [{ getAttribute: () => '../assets/js/auspicious-date-ui.js' }]; },
    addEventListener() {},
    _map: map
  };
}

// ---------------- fetch 桩：可按文件返回 500 ----------------
let failFile = null;
let fetchLog = [];
globalThis.fetch = function (url) {
  fetchLog.push(String(url));
  const rel = String(url).replace(/^\.\.\//, '');
  if (failFile && rel.indexOf(failFile) >= 0) {
    return Promise.resolve({ ok: false, status: 500, json: () => Promise.reject(new Error('no body')) });
  }
  const abs = path.join(repoRoot, rel);
  const body = fs.readFileSync(abs, 'utf8');
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(body)) });
};

globalThis.XuanxueAuspiciousCalendar = cal;
globalThis.XuanxueAuspiciousEngine = engine;
globalThis.XuanxueLunarLoader = { load: () => Promise.resolve(lunarLib) };

const doc = makeDoc();
globalThis.document = doc;
const els = doc._map;
// 短名别名，便于按 UI 内部元素名读取真实 DOM 桩
els.form = doc._map.adForm;
els.status = doc._map.adStatus;
els.errors = doc._map.adErrors;
els.result = doc._map.adResult;
els.panel = doc._map.adPanel;
els.submit = doc._map.adSubmit;

const flush = () => new Promise((r) => setTimeout(r, 0));
async function settle() { for (let i = 0; i < 6; i += 1) { await flush(); } }

function lastSubmitHandler() {
  const list = els.adForm.listeners.submit || [];
  return list[list.length - 1];
}

async function submitWith(input) {
  els.eventId.value = input.eventId;
  els.startDate.value = input.startDate;
  els.endDate.value = input.endDate;
  const handler = lastSubmitHandler();
  handler({ preventDefault() {} });
  await settle();
}

(async function run() {
  // ============ 场景 A：配置加载失败（auspicious-rules.json 返回 500） ============
  const gA = '场景A 配置加载失败（HTTP 500）';
  failFile = 'auspicious-rules.json';
  fetchLog = [];
  ui.boot();
  await settle();

  ok(gA, '启动后状态提示为配置加载失败', els.adStatus.textContent.indexOf('配置加载失败') >= 0, els.adStatus.textContent);
  ok(gA, '配置失败提示保留具体配置文件',
    els.adStatus.textContent.indexOf('auspicious-rules.json') >= 0, els.adStatus.textContent);
  ok(gA, '配置失败提示保留 HTTP 状态码',
    els.adStatus.textContent.indexOf('HTTP 500') >= 0, els.adStatus.textContent);
  eq(gA, '配置失败使用独立状态值 config-error', 'config-error', els.adStatus.getAttribute('data-state'));
  ok(gA, '配置失败时不显示输入错误列表', els.errors.hidden === true, 'hidden=' + els.errors.hidden);
  ok(gA, '配置失败时不出现「输入有误」文案', els.adStatus.textContent.indexOf('输入有误') < 0, els.adStatus.textContent);

  // 配置失败状态下点击查询（此时事项下拉为空，按旧逻辑会误报输入错误）
  await submitWith({ eventId: '', startDate: '', endDate: '' });
  ok(gA, '配置失败时点查询仍只报配置错误',
    els.adStatus.textContent.indexOf('配置加载失败') >= 0 && els.adStatus.textContent.indexOf('输入有误') < 0,
    els.adStatus.textContent);
  eq(gA, '配置失败时点查询状态值仍为 config-error', 'config-error', els.adStatus.getAttribute('data-state'));
  ok(gA, '配置失败时点查询不产生输入错误条目', els.errors.hidden === true, 'hidden=' + els.errors.hidden);
  ok(gA, '配置失败时点查询不提示「请先修正上方标注的输入问题」',
    els.adResult.innerHTML.indexOf('请先修正上方标注的输入问题') < 0, els.adResult.innerHTML.slice(0, 120));
  ok(gA, '配置失败时点查询不执行计算（无日期卡）',
    els.adResult.innerHTML.indexOf('ad-day') < 0, 'ad-day 出现即代表已计算');
  ok(gA, '配置失败结果区说明不会生成分值与排列',
    els.adResult.innerHTML.indexOf('不会生成任何分值与排列') >= 0, els.adResult.innerHTML.slice(0, 160));

  // ============ 场景 B：配置恢复正常后，输入校验失败 ============
  const gB = '场景B 配置恢复后输入校验失败';
  failFile = null;
  // 与真实用户路径一致：配置故障后直接点查询，ensureConfig 重试读取配置
  await submitWith({ eventId: 'marriage', startDate: '2026-12-14', endDate: '2026-12-08' });
  ok(gB, '配置恢复后不再残留配置错误状态',
    els.adStatus.textContent.indexOf('配置加载失败') < 0, els.adStatus.textContent);
  eq(gB, '输入错误使用状态值 error', 'error', els.adStatus.getAttribute('data-state'));
  ok(gB, '输入错误提示为「输入有误，请按提示修正后重试」',
    els.adStatus.textContent.indexOf('输入有误，请按提示修正后重试') >= 0, els.adStatus.textContent);
  ok(gB, '输入错误不混入配置加载失败文案',
    els.adStatus.textContent.indexOf('配置加载失败') < 0, els.adStatus.textContent);
  ok(gB, '输入错误时显示错误列表', els.errors.hidden === false, 'hidden=' + els.errors.hidden);
  ok(gB, '输入错误条目指出开始晚于结束',
    els.errors.innerHTML.indexOf('不能晚于') >= 0, els.errors.innerHTML.slice(0, 160));
  ok(gB, '输入错误时结果区提示未执行查询',
    els.adResult.innerHTML.indexOf('未执行查询') >= 0, els.adResult.innerHTML.slice(0, 120));
  ok(gB, '输入错误时不执行计算（无日期卡）',
    els.adResult.innerHTML.indexOf('ad-day') < 0, 'ad-day 出现即代表已计算');

  // ============ 场景 C：正常查询不受影响 ============
  const gC = '场景C 正常查询';
  await submitWith({ eventId: 'marriage', startDate: '2026-12-08', endDate: '2026-12-14' });
  ok(gC, '正常查询完成并给出统计', els.adStatus.textContent.indexOf('已完成：') >= 0, els.adStatus.textContent);
  eq(gC, '正常查询状态值为 done', 'done', els.adStatus.getAttribute('data-state'));
  ok(gC, '正常查询统计 7 天参与排列',
    els.adStatus.textContent.indexOf('7 天参与排列') >= 0, els.adStatus.textContent);
  ok(gC, '正常查询结果区标注区间天数',
    els.adResult.innerHTML.indexOf('区间 2026-12-08 ~ 2026-12-14（7 天）') >= 0,
    els.adResult.innerHTML.slice(0, 200));
  ok(gC, '正常查询不出现任何错误提示',
    els.adStatus.textContent.indexOf('配置加载失败') < 0 &&
    els.adStatus.textContent.indexOf('输入有误') < 0 && els.errors.hidden === true,
    els.adStatus.textContent + ' | hidden=' + els.errors.hidden);

  // ============ 场景 D：非配置类真实异常不被吞掉 ============
  const gD = '场景D 非配置真实异常';
  globalThis.XuanxueAuspiciousEngine = undefined;
  await submitWith({ eventId: 'marriage', startDate: '2026-12-08', endDate: '2026-12-14' });
  ok(gD, '引擎缺失时报「计算失败」而非配置失败',
    els.adStatus.textContent.indexOf('计算失败') >= 0 && els.adStatus.textContent.indexOf('配置加载失败') < 0,
    els.adStatus.textContent);
  ok(gD, '计算失败保留原始异常信息',
    els.adStatus.textContent.indexOf('择日引擎未加载') >= 0, els.adStatus.textContent);
  ok(gD, '计算失败不误报为输入错误',
    els.adStatus.textContent.indexOf('输入有误') < 0, els.adStatus.textContent);
  globalThis.XuanxueAuspiciousEngine = engine;

  // ============ 场景 E：状态契约 ============
  const gE = '场景E 状态契约';
  eq(gE, '配置错误前缀固定', '配置加载失败：', ui.CONFIG_ERROR_PREFIX);
  ok(gE, '两种状态值互不相同', 'config-error' !== 'error', 'config-error / error');
  ok(gE, 'configError 打上可识别标记', ui.isConfigError(ui.configError('x')) === true);
  ok(gE, '普通异常不会被误判为配置错误', ui.isConfigError(new Error('普通异常')) === false);
  eq(gE, '描述配置错误时保留文件名与 HTTP 状态',
    '配置加载失败：读取配置失败（HTTP 500）：assets/data/auspicious-rules.json',
    ui.describeConfigError(ui.configError('读取配置失败（HTTP 500）：assets/data/auspicious-rules.json')));
  ok(gE, '样式表为 config-error 提供独立选择器',
    fs.readFileSync(path.join(repoRoot, 'assets/css/auspicious-date.css'), 'utf8')
      .indexOf('.ad-status[data-state="config-error"]') >= 0);

  // ---------------- 输出 ----------------
  let lastGroup = '';
  let passCount = 0;
  cases.forEach((c, i) => {
    if (c.group !== lastGroup) {
      console.log('\n===== ' + c.group + ' =====');
      lastGroup = c.group;
    }
    if (c.pass) { passCount += 1; }
    console.log([
      '[' + (c.pass ? 'PASS' : 'FAIL') + '] #' + (i + 1) + ' ' + c.name,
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
    failed.forEach((c) => console.log(' - [' + c.group + '] ' + c.name +
      ' | 预期 ' + JSON.stringify(c.expected) + ' | 实际 ' + JSON.stringify(c.actual)));
  }
  process.exitCode = failed.length ? 1 : 0;
})();
