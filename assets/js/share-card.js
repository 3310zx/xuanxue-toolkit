// assets/js/share-card.js
// 玄学小工具包 · 分享图直出（纯 Canvas 2D，无第三方库、无网络请求）
// 三页复用：八字排盘 / 掌型图鉴 / 名字五行。
// 隐私口径：图内不绘制出生年月日时、城市、经纬度；姓名可选打码。
(function (root) {
  'use strict';

  const WX = root.XuanxueWuXing || {
    order: ['木', '火', '土', '金', '水'],
    of: () => null,
  };

  const SIZES = {
    portrait: { w: 1080, h: 1440, label: '竖版 3:4' },
    square: { w: 1080, h: 1080, label: '方图 1:1' },
  };

  const C = {
    paper: '#FBF7EF',
    ink: '#1F1B16',
    muted: '#6F6555',
    line: '#E4DAC7',
    seal: '#A52929',
    sealDark: '#7C1D1D',
    gold: '#B08A3E',
  };

  const KAITI = "'Kaiti SC','STKaiti','KaiTi','Songti SC',serif";
  const SERIF = "'Songti SC','SimSun','Noto Serif CJK SC',serif";
  const SANS = "-apple-system,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif";

  const URL_TEXT = '3310zx.github.io/xuanxue-toolkit';
  const DISCLAIMER = '仅供传统文化参考 · 全部在本机计算，不上传任何数据';

  function wxColor(wx) {
    return WX.of(wx, 'light') || C.muted;
  }

  function font(size, family, weight) {
    return (weight || '400') + ' ' + size + 'px ' + (family || SANS);
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function drawText(ctx, str, x, y, opt) {
    const o = opt || {};
    ctx.save();
    ctx.font = font(o.size || 28, o.family || SANS, o.weight || '400');
    ctx.fillStyle = o.color || C.ink;
    ctx.textAlign = o.align || 'left';
    ctx.textBaseline = o.baseline || 'alphabetic';
    if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
    ctx.fillText(String(str), x, y);
    ctx.restore();
  }

  function wrapText(ctx, str, maxWidth, size, family, weight) {
    ctx.save();
    ctx.font = font(size, family, weight);
    const chars = Array.from(String(str || ''));
    const lines = [];
    let cur = '';
    for (const ch of chars) {
      if (ch === '\n') {
        lines.push(cur);
        cur = '';
        continue;
      }
      if (ctx.measureText(cur + ch).width > maxWidth && cur) {
        lines.push(cur);
        cur = ch;
      } else {
        cur += ch;
      }
    }
    if (cur) lines.push(cur);
    ctx.restore();
    return lines;
  }

  function drawParagraph(ctx, str, x, y, opt) {
    const o = opt || {};
    const size = o.size || 30;
    const lh = o.lineHeight || Math.round(size * 1.6);
    const lines = wrapText(ctx, str, o.width || 800, size, o.family || SERIF, o.weight || '400');
    const max = o.maxLines || 3;
    for (let i = 0; i < lines.length && i < max; i += 1) {
      let line = lines[i];
      if (i === max - 1 && lines.length > max) line = line.slice(0, Math.max(1, line.length - 1)) + '…';
      drawText(ctx, line, x, y + i * lh, { size, family: o.family || SERIF, color: o.color || C.ink, weight: o.weight });
    }
    return y + Math.min(lines.length, max) * lh;
  }

  // ---------- 背景 ----------
  function drawBackground(ctx, w, h) {
    ctx.fillStyle = C.paper;
    ctx.fillRect(0, 0, w, h);

    // 右上角同心环（金/水淡色）
    ctx.save();
    ctx.translate(w * 0.86, h * 0.1);
    for (let i = 0; i < 4; i += 1) {
      ctx.beginPath();
      ctx.arc(0, 0, 120 + i * 46, 0, Math.PI * 2);
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(176,138,62,0.18)' : 'rgba(31,78,121,0.14)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();

    // 底部五行细条
    const order = WX.order;
    const barW = w / order.length;
    ctx.save();
    ctx.globalAlpha = 0.85;
    for (let i = 0; i < order.length; i += 1) {
      ctx.fillStyle = wxColor(order[i]);
      ctx.globalAlpha = 0.12;
      ctx.fillRect(i * barW, h - 10, barW, 10);
    }
    ctx.restore();
  }

  // ---------- 朱砂方印 ----------
  function drawSeal(ctx, text, cx, cy, size) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-7 * Math.PI) / 180);
    ctx.fillStyle = C.seal;
    roundRect(ctx, -size / 2, -size / 2, size, size, 6);
    ctx.fill();
    ctx.strokeStyle = C.sealDark;
    ctx.lineWidth = 3;
    roundRect(ctx, -size / 2 + 6, -size / 2 + 6, size - 12, size - 12, 3);
    ctx.stroke();

    const chars = Array.from(text || '本地排盘');
    ctx.fillStyle = '#F6EAD2';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(Math.round(size * 0.3), KAITI, '700');
    // 两列竖排（先右列后左列）
    const colX = [size * 0.19, -size * 0.19];
    for (let i = 0; i < chars.length && i < 4; i += 1) {
      const col = i < 2 ? 0 : 1;
      const row = i % 2;
      ctx.fillText(chars[i], colX[col], row === 0 ? -size * 0.2 : size * 0.2);
    }
    ctx.restore();
  }

  // ---------- 头部 ----------
  function drawHeader(ctx, data, w, M, S) {
    drawText(ctx, '玄学小工具包', M, M + 26, { size: 26, family: KAITI, color: C.muted, weight: '700' });
    drawText(ctx, data.title || '', M, M + 30 + Math.round(54 * S), {
      size: Math.round(54 * S),
      family: KAITI,
      weight: '700',
      color: C.ink,
    });
    if (data.subtitle) {
      drawText(ctx, data.subtitle, M, M + 30 + Math.round(54 * S) + Math.round(36 * S), {
        size: Math.round(26 * S),
        family: SANS,
        color: C.muted,
      });
    }
    drawSeal(ctx, data.seal || '本地排盘', w - M - 58 * S, M + 52 * S, Math.round(116 * S));

    const lineY = M + 30 + Math.round(54 * S) + Math.round((data.subtitle ? 60 : 28) * S);
    ctx.save();
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(M, lineY);
    ctx.lineTo(w - M, lineY);
    ctx.stroke();
    ctx.restore();
    return lineY + Math.round(56 * S);
  }

  function drawFooter(ctx, w, h, M, S) {
    const y = h - M - Math.round(30 * S);
    ctx.save();
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(M, y - Math.round(64 * S));
    ctx.lineTo(w - M, y - Math.round(64 * S));
    ctx.stroke();
    ctx.restore();
    drawText(ctx, DISCLAIMER, M, y - Math.round(24 * S), { size: Math.round(24 * S), color: C.muted });
    drawText(ctx, URL_TEXT, w - M, y - Math.round(24 * S), {
      size: Math.round(24 * S),
      color: C.gold,
      align: 'right',
      family: SERIF,
    });
    drawText(ctx, '长按识别网址 · 打开即用，无需注册', M, y + Math.round(6 * S), {
      size: Math.round(22 * S),
      color: C.muted,
      alpha: 0.85,
    });
  }

  // ---------- 八字：四柱 + 五行 ----------
  function drawBazi(ctx, d, x, y, w, S) {
    const cols = d.pillars || [];
    const colW = w / cols.length;
    const boxH = Math.round(300 * S);
    for (let i = 0; i < cols.length; i += 1) {
      const p = cols[i];
      const cx = x + colW * i + colW / 2;
      const isDay = p.key === 'day';
      if (isDay) {
        ctx.save();
        ctx.fillStyle = 'rgba(165,41,41,0.055)';
        roundRect(ctx, cx - colW / 2 + 8, y - Math.round(18 * S), colW - 16, boxH, 14);
        ctx.fill();
        ctx.strokeStyle = 'rgba(165,41,41,0.38)';
        ctx.lineWidth = 2;
        roundRect(ctx, cx - colW / 2 + 8, y - Math.round(18 * S), colW - 16, boxH, 14);
        ctx.stroke();
        ctx.restore();
      }
      drawText(ctx, p.label, cx, y + Math.round(14 * S), {
        size: Math.round(26 * S),
        color: C.muted,
        align: 'center',
      });
      drawText(ctx, p.gan, cx, y + Math.round(140 * S), {
        size: Math.round(104 * S),
        family: KAITI,
        weight: '700',
        color: wxColor(p.ganWx),
        align: 'center',
      });
      drawText(ctx, p.zhi, cx, y + Math.round(244 * S), {
        size: Math.round(104 * S),
        family: KAITI,
        weight: '700',
        color: wxColor(p.zhiWx),
        align: 'center',
      });
      drawText(ctx, p.shiShen || '', cx, y + Math.round(288 * S), {
        size: Math.round(24 * S),
        color: C.muted,
        align: 'center',
      });
    }

    y += boxH + Math.round(46 * S);

    // 五行分布
    const order = WX.order;
    const count = d.wuxing || {};
    let total = 0;
    for (const wx of order) total += count[wx] || 0;
    if (!total) total = 1;

    drawText(ctx, '五行分布（四柱天干地支共 8 位，藏干不计）', x, y, {
      size: Math.round(26 * S),
      color: C.muted,
    });
    y += Math.round(38 * S);

    const labelW = Math.round(64 * S);
    const numW = Math.round(64 * S);
    const trackW = w - labelW - numW - Math.round(24 * S);
    const rowH = Math.round(52 * S);
    for (const wx of order) {
      const n = count[wx] || 0;
      const pct = Math.max(n === 0 ? 0 : 8, Math.round((n / total) * 100));
      drawText(ctx, wx, x, y + Math.round(30 * S), {
        size: Math.round(34 * S),
        family: KAITI,
        weight: '700',
        color: wxColor(wx),
      });
      const tx = x + labelW;
      const ty = y + Math.round(12 * S);
      const th = Math.round(16 * S);
      ctx.save();
      ctx.fillStyle = '#EDE5D4';
      roundRect(ctx, tx, ty, trackW, th, th / 2);
      ctx.fill();
      if (pct > 0) {
        ctx.fillStyle = wxColor(wx);
        roundRect(ctx, tx, ty, Math.max(th, (trackW * pct) / 100), th, th / 2);
        ctx.fill();
      }
      ctx.restore();
      drawText(ctx, String(n), x + w, y + Math.round(30 * S), {
        size: Math.round(28 * S),
        color: C.muted,
        align: 'right',
        family: SANS,
      });
      y += rowH;
    }

    y += Math.round(16 * S);
    if (d.conclusion) {
      y = drawParagraph(ctx, d.conclusion, x, y + Math.round(30 * S), {
        size: Math.round(32 * S),
        width: w,
        color: C.ink,
        maxLines: 2,
      });
    }
    return y;
  }

  // ---------- 掌型 ----------
  function drawPalm(ctx, d, x, y, w, S) {
    drawText(ctx, d.label || '', x, y + Math.round(64 * S), {
      size: Math.round(66 * S),
      family: KAITI,
      weight: '700',
      color: C.ink,
    });
    y += Math.round(96 * S);

    if (d.shape) {
      y = drawParagraph(ctx, d.shape, x, y + Math.round(28 * S), {
        size: Math.round(30 * S),
        width: w,
        color: C.muted,
        maxLines: 2,
      });
    }
    y += Math.round(24 * S);

    const points = d.points || [];
    for (const pt of points) {
      ctx.save();
      ctx.fillStyle = C.gold;
      ctx.beginPath();
      ctx.arc(x + Math.round(8 * S), y - Math.round(10 * S), Math.round(6 * S), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      y = drawParagraph(ctx, pt, x + Math.round(30 * S), y, {
        size: Math.round(30 * S),
        width: w - Math.round(30 * S),
        color: C.ink,
        maxLines: 2,
      });
      y += Math.round(12 * S);
    }

    if (d.stats) {
      y += Math.round(16 * S);
      drawText(ctx, d.stats, x, y + Math.round(24 * S), {
        size: Math.round(26 * S),
        color: C.muted,
      });
      y += Math.round(40 * S);
    }

    // 六型对照：短内容页补信息密度，同时标明用户选的是哪一型
    const types = d.types || [];
    if (types.length) {
      y += Math.round(30 * S);
      drawText(ctx, '六型对照', x, y + Math.round(24 * S), { size: Math.round(26 * S), color: C.muted });
      y += Math.round(46 * S);
      const gap = Math.round(14 * S);
      const cw = (w - gap) / 2;
      const chh = Math.round(60 * S);
      for (let i = 0; i < types.length; i += 1) {
        const t = types[i];
        const cx = x + (i % 2) * (cw + gap);
        const cy = y + Math.floor(i / 2) * (chh + gap);
        roundRect(ctx, cx, cy, cw, chh, 10);
        ctx.fillStyle = t.on ? 'rgba(165,41,41,0.08)' : 'rgba(31,27,22,0.03)';
        ctx.fill();
        roundRect(ctx, cx, cy, cw, chh, 10);
        ctx.strokeStyle = t.on ? 'rgba(165,41,41,0.5)' : C.line;
        ctx.lineWidth = t.on ? 2 : 1.5;
        ctx.stroke();
        drawText(ctx, t.label, cx + Math.round(18 * S), cy + Math.round(38 * S), {
          size: Math.round(25 * S),
          color: t.on ? C.seal : C.muted,
          weight: t.on ? '700' : '400',
        });
        if (t.on) {
          drawText(ctx, '你', cx + cw - Math.round(18 * S), cy + Math.round(38 * S), {
            size: Math.round(23 * S),
            color: C.seal,
            align: 'right',
            weight: '700',
          });
        }
      }
      y += Math.ceil(types.length / 2) * (chh + gap);
    }
    return y;
  }

  // ---------- 姓名五格 ----------
  function drawName(ctx, d, x, y, w, S) {
    drawText(ctx, d.name || '', x, y + Math.round(70 * S), {
      size: Math.round(72 * S),
      family: KAITI,
      weight: '700',
      color: C.ink,
    });
    if (d.nameNote) {
      drawText(ctx, d.nameNote, x + w, y + Math.round(96 * S), {
        size: Math.round(22 * S),
        color: C.muted,
        align: 'right',
      });
    }
    y += Math.round(124 * S);

    const cells = d.grids || [];
    const gap = Math.round(16 * S);
    const cw = (w - gap * (cells.length - 1)) / (cells.length || 1);
    const ch = Math.round(180 * S);
    for (let i = 0; i < cells.length; i += 1) {
      const g = cells[i];
      const cx = x + (cw + gap) * i;
      ctx.save();
      ctx.fillStyle = 'rgba(31,27,22,0.035)';
      roundRect(ctx, cx, y, cw, ch, 12);
      ctx.fill();
      ctx.strokeStyle = C.line;
      ctx.lineWidth = 1.5;
      roundRect(ctx, cx, y, cw, ch, 12);
      ctx.stroke();
      ctx.restore();

      drawText(ctx, g.label, cx + cw / 2, y + Math.round(38 * S), {
        size: Math.round(24 * S),
        color: C.muted,
        align: 'center',
      });
      drawText(ctx, String(g.value), cx + cw / 2, y + Math.round(104 * S), {
        size: Math.round(52 * S),
        family: SERIF,
        weight: '700',
        color: wxColor(g.wuxing),
        align: 'center',
      });
      drawText(ctx, (g.wuxing || '—') + (g.grade ? ' · ' + g.grade : ''), cx + cw / 2, y + Math.round(146 * S), {
        size: Math.round(23 * S),
        color: C.muted,
        align: 'center',
      });
    }
    y += ch + Math.round(46 * S);

    if (d.sancai) {
      drawText(ctx, '三才结构', x, y + Math.round(28 * S), { size: Math.round(26 * S), color: C.muted });
      y += Math.round(50 * S);
      drawText(ctx, d.sancai, x, y + Math.round(34 * S), {
        size: Math.round(40 * S),
        family: KAITI,
        weight: '700',
        color: C.ink,
      });
      y += Math.round(56 * S);
    }
    if (d.summary) {
      y = drawParagraph(ctx, d.summary, x, y + Math.round(28 * S), {
        size: Math.round(30 * S),
        width: w,
        color: C.muted,
        maxLines: 2,
      });
    }
    return y;
  }

  const BODY = { bazi: drawBazi, palm: drawPalm, name: drawName };

  function render(data, sizeKey) {
    const size = SIZES[sizeKey] ? sizeKey : 'portrait';
    const { w, h } = SIZES[size];
    const S = size === 'square' ? 0.82 : 1;
    const M = size === 'square' ? 64 : 72;

    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    if (!ctx) return cv;

    drawBackground(ctx, w, h);
    const y = drawHeader(ctx, data, w, M, S);
    const fn = BODY[data.kind] || drawBazi;
    const bodyW = w - M * 2;
    const bodyTop = y + Math.round(20 * S);

    // 先画到透明暂存层，测量正文实际高度，再把整块正文垂直居中于页脚上方的空白区，
    // 避免掌型/姓名这类短内容在竖版里下半页大段留白。
    const scratch = document.createElement('canvas');
    scratch.width = w;
    scratch.height = h;
    const sctx = scratch.getContext('2d');
    let bodyEnd = bodyTop;
    if (sctx) bodyEnd = fn(sctx, data, M, bodyTop, bodyW, S);

    const footerTop = h - M - Math.round(150 * S);
    const slack = footerTop - bodyEnd;
    const dy = slack > 0 ? Math.min(Math.round(slack * 0.45), Math.round(260 * S)) : 0;
    if (dy > 0) ctx.drawImage(scratch, 0, dy);
    else fn(ctx, data, M, bodyTop, bodyW, S);

    drawFooter(ctx, w, h, M, S);
    return cv;
  }

  function toBlob(canvas) {
    return new Promise((resolve) => {
      if (canvas.toBlob) canvas.toBlob((b) => resolve(b), 'image/png');
      else resolve(null);
    });
  }

  function fileName(data, sizeKey) {
    const suffix = sizeKey === 'square' ? 'square' : 'portrait';
    return 'xuanxue-' + (data.kind || 'card') + '-' + suffix + '.png';
  }

  function toast(msg) {
    let el = document.getElementById('shareToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'shareToast';
      el.className = 'share-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('is-on');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('is-on'), 2600);
  }

  function download(canvas, data, sizeKey) {
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName(data, sizeKey);
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function share(data, sizeKey) {
    if (!data || !BODY[data.kind]) {
      toast('还没有结果，先完成一次计算');
      return;
    }
    const canvas = render(data, sizeKey);
    const blob = await toBlob(canvas);
    const file =
      blob && typeof File !== 'undefined'
        ? new File([blob], fileName(data, sizeKey), { type: 'image/png' })
        : null;

    if (file && navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
      try {
        await navigator.share({
          files: [file],
          title: data.title || '玄学小工具包',
          text: DISCLAIMER,
        });
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    download(canvas, data, sizeKey);
    toast('已保存图片，可直接发到相册或群聊');
  }

  async function copyLink() {
    const url = 'https://' + URL_TEXT + '/';
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
        toast('链接已复制');
        return;
      }
      throw new Error('no clipboard');
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        toast('链接已复制');
      } catch (err) {
        toast('复制失败，请手动复制：' + url);
      }
      ta.remove();
    }
  }

  /** 结果就绪后调用：显示分享动作条。 */
  function mount(hostId, data) {
    const host = document.getElementById(hostId);
    if (!host) return;
    root.__shareData = data;
    host.innerHTML =
      '<div class="share-row">' +
      '<button type="button" class="btn" data-share="portrait">生成分享图 · 竖版</button>' +
      '<button type="button" class="btn ghost" data-share="square">方图</button>' +
      '<button type="button" class="btn ghost" data-share="link">复制链接</button>' +
      '<span class="tiny muted">图内不含出生时间、城市等个人信息</span>' +
      '</div>';
    host.classList.remove('hidden');
    host.querySelectorAll('[data-share]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-share');
        if (mode === 'link') copyLink();
        else share(root.__shareData, mode);
      });
    });
  }

  root.XuanxueShareCard = {
    SIZES: SIZES,
    render: render,
    share: share,
    download: download,
    copyLink: copyLink,
    mount: mount,
    toast: toast,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
