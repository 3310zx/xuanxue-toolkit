// assets/data/shuli81.js
// 五格 81 数理表（吉 / 半吉 / 凶 三档）。
// 口径说明（页面与文档必须一致引用）：
//   - 本表属近代姓名学通行数理表，非古籍原文，各家口诀略有差异。
//   - 主档（grade）取「瓷都取名网 · 81 数理吉凶」三档划分（吉 31 / 半吉 19 / 凶 31）。
//   - alt 记录「另一通行版本（玄灯命理版：吉 35 / 半吉 18 / 凶 28）」的不同档位，
//     仅该两版不一致时填写，供页面标注「各家不一」用。
//   - 数名（name）为通行 81 数理释义中的常用名。
// 更新时间：2026-12-07 ｜ schema: 1
(function (root) {
  'use strict';

  const META = {
    schemaVersion: 1,
    gradeSet: ['吉', '半吉', '凶'],
    distribution: { 吉: 31, 半吉: 19, 凶: 31 },
    statement: '近代通行数理表，各家口诀略有差异',
    primarySource: '瓷都取名网 · 81 数理吉凶（三档版）',
    altSource: '玄灯命理 · 八十一数理吉凶一览（吉 35 / 半吉 18 / 凶 28）',
    reduceRule: '任一格超过 81 时，先减 80 循环归位再查表',
  };

  // [数, 数名, 主档, 另一通行版档位(不同才写)]
  const RAW = [
    [1, '太极之数', '吉'],
    [2, '两仪之数', '凶'],
    [3, '三才之数', '吉'],
    [4, '四象之数', '凶'],
    [5, '五行之数', '吉'],
    [6, '六爻之数', '吉'],
    [7, '七政之数', '吉'],
    [8, '八卦之数', '吉'],
    [9, '大成之数', '凶'],
    [10, '终结之数', '凶'],
    [11, '旱苗逢雨', '吉'],
    [12, '掘井无泉', '凶'],
    [13, '春日牡丹', '吉'],
    [14, '破兆', '凶'],
    [15, '福寿', '吉'],
    [16, '厚重', '吉'],
    [17, '刚强', '半吉', '吉'],
    [18, '铁镜重磨', '半吉', '吉'],
    [19, '多难', '凶'],
    [20, '屋下藏金', '凶'],
    [21, '明月中天', '吉'],
    [22, '秋草逢霜', '凶'],
    [23, '壮丽', '吉'],
    [24, '掘藏得金', '吉'],
    [25, '荣俊', '半吉', '吉'],
    [26, '变怪', '凶', '半吉'],
    [27, '增长', '半吉'],
    [28, '阔水浮萍', '凶'],
    [29, '智谋', '吉'],
    [30, '非运', '半吉'],
    [31, '春日花开', '吉'],
    [32, '宝马金鞍', '吉'],
    [33, '旭日升天', '吉'],
    [34, '破家', '凶'],
    [35, '高楼望月', '吉'],
    [36, '波澜重叠', '半吉'],
    [37, '猛虎出林', '吉'],
    [38, '磨铁成针', '半吉'],
    [39, '富贵荣华', '半吉', '吉'],
    [40, '退安', '凶'],
    [41, '有德', '吉'],
    [42, '寒蝉在柳', '凶', '半吉'],
    [43, '散财破产', '凶', '半吉'],
    [44, '烦闷', '凶'],
    [45, '顺风', '吉'],
    [46, '浪里淘金', '凶'],
    [47, '点石成金', '吉'],
    [48, '古松立鹤', '吉'],
    [49, '转变', '半吉', '凶'],
    [50, '小舟入海', '半吉'],
    [51, '沉浮', '半吉'],
    [52, '达眼', '吉'],
    [53, '曲卷难星', '半吉', '凶'],
    [54, '石上栽花', '凶'],
    [55, '善恶', '半吉'],
    [56, '浪里行舟', '凶'],
    [57, '日照春松', '吉'],
    [58, '晚行遇月', '半吉'],
    [59, '寒蝉悲风', '凶'],
    [60, '无谋', '凶'],
    [61, '牡丹芙蓉', '吉'],
    [62, '衰败', '凶'],
    [63, '舟归平海', '吉'],
    [64, '非命', '凶'],
    [65, '巨流归海', '吉'],
    [66, '岩头步马', '凶'],
    [67, '顺风通达', '吉'],
    [68, '顺风吹帆', '吉'],
    [69, '非业', '凶'],
    [70, '残菊逢霜', '凶'],
    [71, '石上金花', '半吉'],
    [72, '劳苦', '半吉', '凶'],
    [73, '无勇', '半吉'],
    [74, '残菊经霜', '凶'],
    [75, '退守', '半吉'],
    [76, '离散', '凶'],
    [77, '家庭有悦', '半吉'],
    [78, '晚苦', '凶', '半吉'],
    [79, '云头望月', '凶'],
    [80, '遁吉', '凶'],
    [81, '万物回春', '吉'],
  ];

  const TABLE = RAW.map(function (row) {
    return {
      n: row[0],
      name: row[1],
      grade: row[2],
      alt: row[3] || null,
      disputed: Boolean(row[3]),
    };
  });

  /** 任一格数理归位：超过 81 时循环减 80。 */
  function reduce(value) {
    let v = Math.round(Number(value));
    if (!Number.isFinite(v)) return null;
    if (v < 1) return null;
    while (v > 81) v -= 80;
    return v;
  }

  /** 查数理条目（入参可为任意正整数，内部先归位）。 */
  function get(value) {
    const reduced = reduce(value);
    if (reduced === null) return null;
    const entry = TABLE[reduced - 1];
    return {
      n: entry.n,
      name: entry.name,
      grade: entry.grade,
      alt: entry.alt,
      disputed: entry.disputed,
      raw: Math.round(Number(value)),
      reduced: entry.n,
    };
  }

  const api = {
    META: META,
    TABLE: TABLE,
    reduce: reduce,
    get: get,
    gradeOf: function (value) {
      const e = get(value);
      return e ? e.grade : null;
    },
    assertions: function () {
      const problems = [];
      if (TABLE.length !== 81) problems.push('条目数应为 81，实际 ' + TABLE.length);
      const seen = new Set();
      for (const e of TABLE) {
        if (e.n < 1 || e.n > 81) problems.push('数理越界：' + e.n);
        if (seen.has(e.n)) problems.push('数理重复：' + e.n);
        seen.add(e.n);
        if (META.gradeSet.indexOf(e.grade) < 0) problems.push('档位非法：' + e.n + '=' + e.grade);
        if (e.alt && META.gradeSet.indexOf(e.alt) < 0) problems.push('备档非法：' + e.n + '=' + e.alt);
        if (e.alt && e.alt === e.grade) problems.push('备档与主档相同：' + e.n);
      }
      const dist = { 吉: 0, 半吉: 0, 凶: 0 };
      for (const e of TABLE) dist[e.grade] += 1;
      for (const g of Object.keys(dist)) {
        if (dist[g] !== META.distribution[g]) {
          problems.push('档位分布不符：' + g + ' 期望 ' + META.distribution[g] + ' 实际 ' + dist[g]);
        }
      }
      return { ok: problems.length === 0, problems: problems, distribution: dist };
    },
  };

  root.XuanxueShuli81 = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
