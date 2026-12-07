---
AIGC:
    Label: "1"
    ContentProducer: 001191440300708461136T1XGW3
    ProduceID: c246678a38a94bf2e839f4ad8865f533_8c651d98eef611f1961f525400f8a581
    ReservedCode1: CmfZTAq1iXX2UhfXCMOquXFWcTsWOgdyqzoViEQt6X1gtgGdUa5jTMKU1E/MKjP7pNREGNoFyrJX/LTFc4IduuLUTMRkeP6q01UjPKOuwwXfn0l0734OhmoGA8Ct5lENBkfCwctqYBmYHuWkAe6uVMpLgjCYX3aELH5ILN0P6gsbal2hC09n/gU3uY0=
    ContentPropagator: 001191440300708461136T1XGW3
    PropagateID: c246678a38a94bf2e839f4ad8865f533_8c651d98eef611f1961f525400f8a581
    ReservedCode2: CmfZTAq1iXX2UhfXCMOquXFWcTsWOgdyqzoViEQt6X1gtgGdUa5jTMKU1E/MKjP7pNREGNoFyrJX/LTFc4IduuLUTMRkeP6q01UjPKOuwwXfn0l0734OhmoGA8Ct5lENBkfCwctqYBmYHuWkAe6uVMpLgjCYX3aELH5ILN0P6gsbal2hC09n/gU3uY0=
---

# 玄学小工具包 · 静态试玩站（web-try）

原生 HTML/CSS/JS 的 KB 级试玩站，**无框架、无构建步骤**，可直接部署到 GitHub Pages 的 `/try` 路径。
Flutter 全量版保留在本地，不对外发布。

## 1. 目录结构

```
web-try/
├── index.html                  首页（入口 + AdSense 预留位）
├── try/index.html              八字四柱排盘（四柱网格 + 五行分布 + 真太阳时明细）
├── palm/index.html             手型图鉴（六型掌型静态自选，不做图像识别）
├── tests/parity.html           口径校验页（浏览器内跑 JS 引擎，与 Dart core 基线逐例对拍）
├── tests/parity-expected.json  Dart core 导出的 14 组对拍基线（自动生成，勿手改）
├── tests/parity.js             Node 侧对拍脚本（CI 用，退出码 0 才算通过）
├── tests/check-pages.js        无头 Chrome 验收：可访问 / 控制台无报错 / 无外链 / 主题 / 溢出
├── tests/check-mobile.js       390×844 移动端横向溢出验收
├── tests/size-report.js        各页面体积与 gzip 体积统计
├── robots.txt
└── assets/
    ├── css/wuxing-tokens.css   五行色 token（浅/深两套，自动生成）
    ├── css/base.css            布局、四柱网格、表单、主题、广告位
    ├── js/wuxing-tokens.js     五行色 JS token（同上来源）
    ├── js/cities.js            42 条城市经纬度与时区（自动生成）
    ├── js/wall.js              墙钟工具（与 Dart DateTime 等价，不受本机时区影响）
    ├── js/dst.js               历史夏令时解析（Intl + 采样，等价 DstResolver）
    ├── js/solar-time.js        真太阳时归一化（经度校正 + 均时差 + 取整）
    ├── js/bazi-engine.js       四柱排盘引擎（与 Dart core 同口径）
    ├── js/lunar-loader.js      lunar vendor 懒加载（本地文件，无 CDN）
    ├── js/rules-config.js      规则库接入开关
    ├── js/rules.js             规则库加载器（读取工程根 assets/rules.json，含匹配与免费额度切分）
    ├── js/theme.js             三态主题（system/light/dark）+ 持久化
    ├── js/app-bazi.js          排盘页交互与渲染（不含命理计算）
    ├── js/palm-types.js        六型掌型观察要点
    ├── js/app-palm.js          图鉴页交互
    ├── js/parity-runner.js     对拍比较器（浏览器与 Node 共用）
    └── vendor/lunar-1.7.8.js   lunar-javascript（本地 vendor，懒加载）
```

## 2. 本地预览（必须走 http，不要 file://）

站点根取**工程根**，页面在 `web-try/` 下，规则库在站点根 `assets/rules.json`；这样页面与规则库属于同一个源，`../assets/rules.json` 才解析得到（把 `web-try/` 单独当作站点根会让规则库落在站点外）。

```bash
cd ..            # 工程根 xuanxue-toolkit/
python3 -m http.server 8089 --bind 127.0.0.1
# 打开 http://127.0.0.1:8089/web-try/
```

`8088` 已被 Flutter Web 预览占用，本工程统一用 `8089`。

## 3. 部署到 GitHub Pages

1. 把 `web-try/` 整个目录内容作为站点根（或复制到仓库的子目录，例如 `try/`），并把工程根 `assets/rules.json` 一并发布到站点根的 `assets/rules.json` —— 站点结构与本地预览保持一致，前端只认这一个地址，不做第二份副本。
2. 仓库 Settings → Pages → Source 选分支与目录即可，无需任何构建步骤。
3. 上线后回填两处 SEO 字段（文件内已留注释，**不写占位域名/占位图**）：
   - 各页 `og:url`、`og:image` 改成正式绝对地址；
   - `index.html` 的 JSON-LD 可补 `url`。
4. AdSense：**已接入**，配置如下（三个页面一致，每页 1 个广告位，正文之后投放，不插首屏）。
   - 发布商 ID：`ca-pub-8250844529483545`（与 `3310zx.github.io/mbti-test` 同一账号）
   - 广告位 ID：`5966315493`（自适应响应式单元，复用同账号已有单元）
   - 各页 `<head>` 内已含 `meta name="google-adsense-account"` 与官方 `adsbygoogle.js`
   - 三个容器：`#ad-slot-home`、`#ad-slot-try`、`#ad-slot-palm`，均为 `.ad-slot > .ad-frame > ins.adsbygoogle` + `push({})`
   - 展示策略：`.ad-slot` 默认 `display:none`，仅 `:has(ins[data-ad-status="filled"])` 时显示。实测 unfilled 时 AdSense 仍会让 `ins` 占 100–280px 空白，故改为按填充状态决定显隐，未填充或被拦截器阻断时不留空白；广告上方保留「广告」标签
   - `ads.txt` 位于**域名根** `https://3310zx.github.io/ads.txt`（非本站目录），已由同账号站点提供，`google.com, pub-8250844529483545, DIRECT, f08c47fec0942fa0`；GitHub Pages 项目站共用根域，无需在本仓库重复放置
   - 待办：AdSense 后台需把 `3310zx.github.io` 加入已审核站点（同账号已在 mbti-test 站用过该域，通常沿用根域授权），并在「广告 → 按网站」确认该域未被限制

## 4. 数据与口径来源（单一来源，禁止另存副本）

| 数据 | 来源 | 生成方式 |
| --- | --- | --- |
| 五行色（浅/深） | `packages/core/lib/src/theme/wuxing_colors.dart` | `dart run tool/web_export.dart` |
| 城市经纬度与时区 | `packages/core/lib/src/data/city_table.dart` | 同上 |
| 对拍基线 | `BaziEngine.compute` 真实结果 | 同上 |
| 规则解读库 | 工程根 `assets/rules.json`（116 条：BAZI 99 / PALM 17） | 人工按典籍/通行通则撰写，`dart run tool/validate_rules.dart --strict --require-file` 校验 |

重新生成前端 token 与基线：

```bash
cd packages/core
dart run tool/web_export.dart --out ../../web-try
```

## 5. 排盘口径

- 年柱/月柱以**节气**为界（`Lunar.getYearInGanZhiExact()` / `getMonthInGanZhiExact()`）。
- 日柱流派：`ziStart` 用 `getDayInGanZhiExact()`，`midnight` 用 `getDayInGanZhiExact2()`。
- 时柱：时支 `((hour + 1) % 24) ~/ 2`，时干五鼠遁 `(dayIdx % 5) * 2 + zhiIndex`。
- 真太阳时：先扣历史夏令时得标准时，再叠加经度校正 `(lon − 120) × 4` 分/度与均时差 EoT（±16 分钟），按 `round` 取整；默认只作用于时辰语义（`trueSolarTimeApplyToHourOnly = true`）。
- 夏令时：浏览器侧用 `Intl` 真实偏移 + 与 `DstResolver` 等价的采样算法（±48h 每 6h + 1/15、7/15 baseline，标准偏移取最小），覆盖 1986–1991 中国大陆 DST 及港澳台历史夏令时。
- 引擎版本 `1.3.1+lunar.1.7.9`，`schemaVersion = 1`。

### 必须成立的边界锚点

| 输入 | 口径 | 期望 |
| --- | --- | --- |
| 1990-12-15 23:30 | `ziStart` | 日 乙卯 / 时 丙子 |
| 1990-12-15 23:30 | `midnight` | 日 甲寅 / 时 甲子 |
| 1990-12-16 00:30 | 两流派 | 均 乙卯 / 丙子 |
| 1986-05-29 00:00 上海 | DST 扣减 + `midnight` | 日 壬申 / 时 庚子（最终取 1986-05-28T23:00:00+08:00） |

## 6. 验收

```bash
# 1) Node 对拍（CI 可用，退出码即结果）
node tests/parity.js

# 2) 体积统计
node tests/size-report.js

# 3) 规则匹配对拍（计数 + 六型覆盖 + 免费额度 + 与 Dart 命中逐例比对）
node tests/rules-match.js

# 4) 浏览器实测（需先起 8089 服务，站点根为工程根）
node tests/check-pages.js      # 桌面 1280，控制台/外链/主题/溢出
node tests/check-mobile.js     # 移动 390×844
node tests/citation-view.js    # 引用块渲染口径：verified 出摘句 / pending 只显示「出处待核」
node tests/check-rules-ui.js   # 真点排盘 / 真选掌型，读回解读区文本（含引用块实测）
```

当前实测结果：

- 对拍 14/14 一致（含 4 组锚点用例），引擎版本与 Dart core 相同。
- 规则匹配对拍 PASSED：规则库 `{"total":60,"bazi":43,"palm":17,"free":34}`（方案 A：月支 12 + 月干 10 由 PAID 降为 FREE），六型各命中 7 条（专属 2 + 通用 5）、其中 FREE 5 条全部免费展示；八字 14 组对拍每例免费 4 条（日主五行 + 日主阴阳 + 月支 + 月干），与 Dart `RuleEngine.evaluate` 逐例一致。
- 解读区实测 PASSED（方案 A 生效后）：排盘页命中 5 条（免费 4 / 锁定 1），掌型页命中 7 条（免费 5 / 锁定 2）；页面统计行按实际结果输出「本次命中 N 条，其中免费展示 X 条、待解锁 Y 条」，不再出现固定的「免费额度 12 条」；锁定项均只显示标题 +「待解锁」+ 首句摘要，锁定区内无「出处」、无占位空话；两页均无「待接入」字样。
- 四页控制台 0 报错，无任何外部网络请求（lunar 为本地 vendor）。
- 首屏关键资源 gzip：首页 8.1 KB、排盘页 31.7 KB、图鉴页 14.7 KB、校验页 26.2 KB，均远低于 100 KB 预算；lunar 426.4 KB（gzip 109.4 KB）为懒加载，不计入首屏；规则库 38.8 KB（gzip 8.6 KB）为运行时异步加载，同样不计入首屏。
- 移动端 390×844 无横向溢出，四柱网格保持 4 等分不裁切。

## 7. 规则库接入

规则库为工程根 `assets/rules.json`，当前 116 条（BAZI 99 / PALM 17），Web 与 Flutter App 读的是**同一个物理文件**，不存在 Web 专用副本或裁剪子集。

- 加载：`assets/js/rules.js` 以脚本自身 URL 反推站点根，再取 `../assets/rules.json`，因此首页、`try/`、`palm/` 三个层级都能命中同一文件（实测请求落在 `/assets/rules.json`）；`rules-config.js` 中 `enabled: true`、`expectedTotal: 116 / expectedBazi: 99 / expectedPalm: 17` 作为结构自检。
- 体积：`assets/rules.json` 38.8 KB、gzip 8.6 KB，异步加载不阻塞首屏。
- 匹配：`Rules.evaluate(input, {chart} | {palmType})` 按 `scope` 与 `condition` 逐条求值，PALM 通用条目（`condition` 为空）对任一掌型生效；草稿排序与 Dart `RuleEngine` 一致（confidence 降序、ruleId 升序）。
- 展示：命中条目渲染 `ruleId`、标题、置信度百分比（confidence）与命中依据（matchedBy）；分层按规则库 `tier` 决定——FREE 条目渲染正文（text）与出处（evidence），PAID 条目锁定；`rules-config.js` 的 `freeQuota: 12` 仅作兜底上限（FREE 池 34 条、单次命中最多 5 条，实际不触发）；锁定条目标题保留并加「待解锁」角标，正文只显示 `Rules.summary(text)` 生成的首句摘要（首个句末标点截断、最长 40 字、超出加省略号），不下发全文与出处。
- 分层现状（v1.3 方案 C）：116 条中 FREE 58 条 / PAID 58 条。八字 99 条内 FREE 53 条（日主五行 5 + 日主阴阳 2 + 月支 12 + 月干 10 + 年支 12 + 时支 12）、PAID 46 条（组合规则 40 条）；手相 17 条内 FREE 5 条、PAID 12 条。年支、月支、时支均为单维条件规则且各自 12 支全覆盖，日主阴阳 2 条与日主五行 5 条必中，因此任意有效四柱都能命中 6 条 FREE（未填时辰时为 5 条，12 条时支规则不命中）。
- 出处：`evidence` 只引用真实典籍（《渊海子平》《三命通会》《滴天髓》《子平真诠》《麻衣神相》《神相全编》《相理衡真》，最多到「书名·篇/卷/类」），无法可靠归属时写「通行子平法通则（无单一典籍出处）」/「通行相法通则（无单一典籍出处）」并下调 confidence；不写逐字原文、页码、版本与作者生卒。
- 对拍：`node tests/rules-match.js` 校验 60/43/17 计数、六型各命中 7 条（专属 2 + 通用 5）、免费展示不超兜底额度 12 条、八字每组免费命中不少于 4 条（并自检 `Rules.summary` 的首句截断与 40 字上限），并与 `tests/rules-expected.json`（由 Dart core `tool/export_rule_baseline.dart` 以 `freeQuota: 12` 同口径导出）逐项比对 14 组排盘的命中数与免费命中数。
- 神煞：当前 lunar 包无四柱逐柱神煞 API，页面只展示纳音，**不编造神煞**。

## 8. 产品边界

娱乐向传统文化解读，非科学非医疗；不推断寿命、疾病、婚育与财运金额；免责声明不可关闭；页面无外部收款链接与二维码；手相不做图像识别、不申请相机、不采集/上传/落盘照片；输入仅存本机 `localStorage`（`try_bazi_form_v1`、`try_palm_type`、`app_theme_mode`）。

## 9. 许可

本仓库采用**代码与内容分开授权**：

| 范围 | 许可 | 文件 |
|---|---|---|
| 代码（HTML / CSS / JavaScript / Dart / 构建与对拍脚本） | MIT | [`LICENSE`](./LICENSE) |
| 内容（`assets/rules.json` 规则库、页面文案、典籍出处整理、文档） | CC BY-SA 4.0 | [`LICENSE-CONTENT.md`](./LICENSE-CONTENT.md) |

引用或改编内容时须署名「玄学小工具包 · 静态试玩站」并附许可链接；基于内容创作的衍生作品须以相同许可发布。第三方依赖遵循其原始许可（如 `lunar` 为 MIT）。

*（内容由AI生成，仅供参考）*
