// assets/js/palm-types.js
// 首发六型掌型枚举（wire 与 label 严格对齐 packages/core/lib/src/rules/rule_models.dart 的 PalmType）。
// 此处只放「形态观察要点」，用于对照图鉴自选手型；不放任何解读结论（解读结论一律由工程根 assets/rules.json 的命中条目给出）。
(function (root) {
  'use strict';

  const TYPES = [
    {
      wire: 'SQUARE',
      label: '方形手（土型）',
      shape: '掌形偏方，掌宽与掌长接近，掌边略显棱角',
      points: ['掌宽与掌长比例接近 1:1', '手指偏短、指根较粗', '掌肉厚实，掌边有起棱感'],
    },
    {
      wire: 'RECTANGLE',
      label: '长方形手（水型）',
      shape: '掌长明显大于掌宽，掌指线条修长',
      points: ['掌长比掌宽多出约一成以上', '手指细长、指尖偏圆', '掌背较平顺，掌形整体偏长'],
    },
    {
      wire: 'ROUND',
      label: '圆形手（水土过渡）',
      shape: '掌形圆润，掌指过渡柔和，掌肉偏软',
      points: ['掌形外轮廓接近圆形', '手指粗细均匀、偏圆润', '掌肉按压回弹偏软'],
    },
    {
      wire: 'OVAL',
      label: '椭圆形手（木型）',
      shape: '掌与指呈椭圆过渡，掌背偏薄',
      points: ['掌形从掌根到指尖呈椭圆收窄', '指节平顺、无明显突出', '掌背偏薄，整体偏清秀'],
    },
    {
      wire: 'SPATULATE',
      label: '匙形手（火型）',
      shape: '掌指偏长，指尖略显扁宽如匙',
      points: ['指尖比指根宽，呈匙状', '掌根相对较窄', '手指偏长、指腹饱满'],
    },
    {
      wire: 'KNOTTY',
      label: '结节手（木型）',
      shape: '指节明显突出如结，掌指偏瘦偏长',
      points: ['指关节处明显突起', '手指偏瘦长、指缝较明显', '掌形偏窄，骨感明显'],
    },
  ];

  function byWire(wire) {
    return TYPES.find((t) => t.wire === wire) || null;
  }

  const api = { TYPES, byWire };
  root.XuanxuePalmTypes = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
