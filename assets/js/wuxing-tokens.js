// 自动生成，请勿手改。来源：packages/core/lib/src/theme/wuxing_colors.dart
// 重新导出：cd packages/core && dart run tool/web_export.dart
(function (root) {
  "use strict";
  const light = { "木": {"hex":"#2E7D46"}, "火": {"hex":"#C0392B"}, "土": {"hex":"#A67C00"}, "金": {"hex":"#5F6B7A"}, "水": {"hex":"#1F4E79"} };
  const dark = { "木": {"hex":"#7BD98B"}, "火": {"hex":"#FF7A6B"}, "土": {"hex":"#E3B84A"}, "金": {"hex":"#C3CBD6"}, "水": {"hex":"#6BB6EE"} };
  const api = {
    order: ["木","火","土","金","水"],
    light,
    dark,
    cssVar: (wx) => "var(--wx-" + ({ 木: "wood", 火: "fire", 土: "earth", 金: "metal", 水: "water" }[wx] || "none") + ")",
    of: (wx, theme) => { const set = theme === "dark" ? dark : light; return set[wx] ? set[wx].hex : null; },
  };
  root.XuanxueWuXing = api;
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
})(typeof globalThis !== "undefined" ? globalThis : this);
