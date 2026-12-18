// assets/js/app-solar-time.js
// 真太阳时计算器（B 线 P0）页面控制器。
// 依赖（须按顺序先加载）：cities.js → wall.js → dst.js → solar-time.js
// 本文件不依赖 bazi-engine.js 与 lunar vendor：本页只做出生时刻的时间口径换算，
// 不做四柱排盘，也不读写任何本地存储。
(function (root) {
  'use strict';

  const ZHIS = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
  const YEAR_MIN = 1900;
  const YEAR_MAX = 2100;

  // 口径指纹参与计算的键：只纳入会改变时间口径结果的配置项。
  const FP_KEYS = [
    'solarTimeFormula',
    'applyHistoricalDst',
    'dstScope',
    'trueSolarTimeApplyToHourOnly',
    'minuteRounding',
    'solarTimeDayBoundary',
    'earlyEraWarningYear',
  ];

  function pad2(v) { return String(v).padStart(2, '0'); }

  /* ============================ 纯计算工具 ============================ */

  /** 时支序号：与 bazi-engine.js 的 timeZhiOf 同式（floor(((h+1)%24)/2)）。 */
  function zhiIndexOfHour(hour) { return Math.floor(((hour + 1) % 24) / 2); }

  function timeZhiOf(hour) { return ZHIS[zhiIndexOfHour(hour)]; }

  /** 时支区间文本，如「未时 13:00–15:00」。 */
  function zhiRangeOf(zhi) {
    const i = ZHIS.indexOf(zhi);
    const start = (i * 2 + 23) % 24;
    return pad2(start) + ':00–' + pad2((start + 2) % 24) + ':00';
  }

  /** 时支边界：01:00、03:00 …… 23:00（共 12 个整点，单位分钟）。 */
  const BOUNDARIES = (function () {
    const out = [];
    for (let i = 0; i < 12; i += 1) out.push(((i * 2 + 1) % 24) * 60);
    return out.sort(function (a, b) { return a - b; });
  })();

  /** 距最近时支边界的距离，供口径明细第 11 行使用。 */
  function boundaryDistance(hour, minute) {
    const t = hour * 60 + minute;
    let best = null;
    for (let i = 0; i < BOUNDARIES.length; i += 1) {
      const b = BOUNDARIES[i];
      const d = Math.abs(t - b);
      if (!best || d < best.distance) {
        best = { distance: d, boundaryMinutes: b, afterBoundary: t > b, onBoundary: t === b };
      }
    }
    return best;
  }

  function parseDateText(text) {
    if (typeof text !== 'string') return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const probe = new Date(Date.UTC(year, month - 1, day));
    if (probe.getUTCFullYear() !== year || probe.getUTCMonth() + 1 !== month || probe.getUTCDate() !== day) return null;
    return { year: year, month: month, day: day };
  }

  function parseTimeText(text) {
    if (typeof text !== 'string') return null;
    const m = /^(\d{2}):(\d{2})$/.exec(text.trim());
    if (!m) return null;
    const hour = Number(m[1]);
    const minute = Number(m[2]);
    if (hour > 23 || minute > 59) return null;
    return { hour: hour, minute: minute };
  }

  /** 与 bazi-engine.js DEFAULT_CONFIG 对齐的最小子集（本页只用到时间口径相关项）。 */
  function buildConfig(minuteRounding) {
    return {
      solarTimeMode: 'on',
      useTrueSolarTime: true,
      solarTimeFormula: 'longitudePlusEoT',
      applyHistoricalDst: true,
      dstScope: 'ianaTimeZone',
      trueSolarTimeApplyToHourOnly: true,
      minuteRounding: minuteRounding === 'trunc' ? 'trunc' : 'round',
      solarTimeDayBoundary: 'correctionApplied',
      earlyEraWarningYear: 1950,
    };
  }

  function configCanonical(config) {
    return FP_KEYS.map(function (k) { return k + '=' + String(config[k]); }).join('&');
  }

  function fnv1a(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8);
  }

  /**
   * 口径指纹：配置规范化串的 SHA-256 前 8 位十六进制。
   * 无 WebCrypto（如 file:// 直开）时降级为 FNV-1a，并以 fnv- 前缀标注。
   */
  async function fingerprintOf(config) {
    const text = configCanonical(config);
    const subtle = root.crypto && root.crypto.subtle;
    if (subtle && typeof root.TextEncoder === 'function') {
      try {
        const digest = await subtle.digest('SHA-256', new root.TextEncoder().encode(text));
        const bytes = new Uint8Array(digest);
        let hex = '';
        for (let i = 0; i < bytes.length; i += 1) hex += bytes[i].toString(16).padStart(2, '0');
        return hex.slice(0, 8);
      } catch (err) { /* 降级到 FNV-1a */ }
    }
    return 'fnv-' + fnv1a(text);
  }

  /* ============================ 主计算 ============================ */

  /**
   * @param {{date:string,time:string,cityId:string,longitudeText:string,minuteRounding:string}} raw
   * @returns {object} ok=false 时含 errors[{field,message}]；ok=true 时含全部中间量
   */
  function compute(raw) {
    const Wall = root.XuanxueWall;
    const SolarTime = root.XuanxueSolarTime;
    const Cities = root.XuanxueCities;
    if (!Wall || !SolarTime || !Cities) {
      return { ok: false, errors: [{ field: 'runtime', message: '时间计算模块未加载，请刷新页面重试' }] };
    }

    const errors = [];
    const date = parseDateText(raw && raw.date);
    const time = parseTimeText(raw && raw.time);
    if (!date) errors.push({ field: 'date', message: '请填写出生日期（公历 YYYY-MM-DD）' });
    if (date && (date.year < YEAR_MIN || date.year > YEAR_MAX)) {
      errors.push({ field: 'date', message: '出生年份需在 ' + YEAR_MIN + ' 至 ' + YEAR_MAX + ' 年之间' });
    }
    if (!time) errors.push({ field: 'time', message: '请填写出生时间（24 小时制 HH:MM）' });

    const city = raw && raw.cityId ? Cities.byId(raw.cityId) : null;
    if (!city) errors.push({ field: 'city', message: '请选择出生地城市' });

    let longitude = city ? city.longitude : null;
    let longitudeSource = 'builtinCityTable';
    const lonText = ((raw && raw.longitudeText) || '').trim();
    if (lonText !== '') {
      const lon = Number(lonText);
      if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
        errors.push({ field: 'longitude', message: '自定义经度需为 -180 至 180 之间的数值' });
      } else {
        longitude = lon;
        longitudeSource = 'manualInputOnly';
      }
    }

    if (errors.length) return { ok: false, errors: errors };

    const config = buildConfig(raw.minuteRounding);
    const solarInput = {
      year: date.year,
      month: date.month,
      day: date.day,
      hour: time.hour,
      minute: time.minute,
      second: 0,
      hourKnown: true,
      timeZone: city.timeZone,
    };

    const norm = SolarTime.normalize(solarInput, config, longitude);
    const solarParts = Wall.parts(norm.solarLocal);
    const zhi = timeZhiOf(solarParts.hour);
    const boundary = boundaryDistance(solarParts.hour, solarParts.minute);

    // 取整口径对照：同一输入换另一种取整再解一次时支，仅用于披露取整影响。
    const altRounding = config.minuteRounding === 'round' ? 'trunc' : 'round';
    const altNorm = SolarTime.normalize(solarInput, buildConfig(altRounding), longitude);
    const altParts = Wall.parts(altNorm.solarLocal);
    const altZhi = timeZhiOf(altParts.hour);

    const crossedDay = solarParts.year !== date.year || solarParts.month !== date.month || solarParts.day !== date.day;
    const crossedMonth = solarParts.year !== date.year || solarParts.month !== date.month;
    const crossedYear = solarParts.year !== date.year;

    return {
      ok: true,
      errors: [],
      city: city,
      longitude: longitude,
      longitudeSource: longitudeSource,
      config: config,
      altRounding: altRounding,
      norm: norm,
      altNorm: altNorm,
      inputParts: { year: date.year, month: date.month, day: date.day, hour: time.hour, minute: time.minute },
      solarParts: solarParts,
      altSolarParts: altParts,
      zhi: zhi,
      altZhi: altZhi,
      boundary: boundary,
      crossedDay: crossedDay,
      crossedMonth: crossedMonth,
      crossedYear: crossedYear,
      roundingDiffers: zhi !== altZhi,
    };
  }

  /* ============================ 口径明细（13 行） ============================ */

  function fmtWallParts(p) {
    return p.year + '-' + pad2(p.month) + '-' + pad2(p.day) + ' ' + pad2(p.hour) + ':' + pad2(p.minute);
  }

  function signedMinutes(v) {
    const n = Number(v) || 0;
    return (n >= 0 ? '+' : '-') + Math.abs(n).toFixed(1) + ' 分钟';
  }

  function roundingText(mode) {
    return mode === 'trunc' ? '截断取整（直接捨去小数）' : '四舍五入取整（.5 远离零）';
  }

  function dstRowText(norm) {
    const dst = norm.dst || {};
    if (!dst.resolved) return '无法判定：时区数据不可用或该时刻无法解析（已按零偏移处理）';
    if (dst.inGap) return '该墙钟时刻在时区规则中不存在（夏令时空档），已顺延至夏令时侧';
    if (dst.ambiguous) return '该墙钟时刻出现两次（夏令时回拨重叠），已取较早一次（夏令时侧）';
    if (dst.dstOffsetMinutes > 0) {
      return '已扣减 ' + dst.dstOffsetMinutes + ' 分钟（' + (dst.abbreviation || 'DST') + '）';
    }
    return '未涉及：该时刻不在出生地历史夏令时区间';
  }

  function boundaryRowText(boundary, solarParts) {
    const hhmm = pad2(Math.floor(boundary.boundaryMinutes / 60)) + ':' + pad2(boundary.boundaryMinutes % 60);
    if (boundary.onBoundary) return '正好落在 ' + hhmm + ' 时支边界上（上下两个时支都需核对）';
    if (boundary.distance === 1) {
      return boundary.afterBoundary
        ? '刚过 ' + hhmm + ' 边界 1 分钟，再往前 1 分钟即换时支'
        : '距 ' + hhmm + ' 边界仅 1 分钟，跨过即换时支';
    }
    return boundary.afterBoundary
      ? '已过 ' + hhmm + ' 边界 ' + boundary.distance + ' 分钟'
      : '距 ' + hhmm + ' 边界还有 ' + boundary.distance + ' 分钟';
  }

  /**
   * 生成 13 行口径明细。
   * @param {object} result compute() 的返回值
   * @param {string} fingerprint 口径指纹（未就绪时传空串）
   */
  function buildRows(result, fingerprint) {
    const norm = result.norm;
    const cfg = result.config;
    const rows = [];

    rows.push({
      key: 'place',
      term: '出生地',
      value: result.city.name + '（' + result.city.province + '）',
    });
    rows.push({
      key: 'longitude',
      term: '经度 / 时区',
      value: Number(result.longitude).toFixed(3) + '°E / ' + result.city.timeZone,
      note: result.longitudeSource === 'manualInputOnly'
        ? '自定义经度（城市代表点 ' + Number(result.city.longitude).toFixed(3) + '°E）'
        : '城市代表点经度',
    });
    rows.push({
      key: 'input',
      term: '输入时刻',
      value: fmtWallParts(result.inputParts) + '（标准时，即钟表时间）',
    });
    rows.push({
      key: 'dst',
      term: '历史夏令时',
      value: dstRowText(norm),
    });
    rows.push({
      key: 'standard',
      term: '扣减夏令时后',
      value: fmtWallParts(root.XuanxueWall.parts(norm.standardLocal)) + '（标准时）',
    });
    rows.push({
      key: 'lon',
      term: '经度校正',
      value: signedMinutes(norm.longitudeCorrectionMinutes),
      note: '（经度 − 120°）× 4 分钟',
    });
    rows.push({
      key: 'eot',
      term: '均时差',
      value: signedMinutes(norm.equationOfTimeMinutes),
      note: '真太阳时与平太阳时的季节性偏差',
    });
    rows.push({
      key: 'total',
      term: '合计校正',
      value: signedMinutes(norm.totalCorrectionMinutes) + '（' + (cfg.minuteRounding === 'trunc' ? '截断' : '四舍五入') + '取整）',
      note: '经度校正 + 均时差 = ' + signedMinutes(Number(norm.longitudeCorrectionMinutes) + Number(norm.equationOfTimeMinutes)),
    });
    rows.push({
      key: 'solar',
      term: '真太阳时',
      value: fmtWallParts(result.solarParts),
    });
    rows.push({
      key: 'zhi',
      term: '对应时支',
      value: result.zhi + '时（' + zhiRangeOf(result.zhi) + '）',
    });
    rows.push({
      key: 'boundary',
      term: '距最近时支边界',
      value: boundaryRowText(result.boundary, result.solarParts),
    });
    rows.push({
      key: 'cross',
      term: '是否跨日 / 月 / 年',
      value: (result.crossedDay ? '跨日（真太阳时落到 ' + result.solarParts.year + '-' + pad2(result.solarParts.month) + '-' + pad2(result.solarParts.day) + '）' : '未跨日')
        + ' / ' + (result.crossedMonth ? '跨月' : '未跨月')
        + ' / ' + (result.crossedYear ? '跨年' : '未跨年'),
    });
    rows.push({
      key: 'fingerprint',
      term: '引擎口径指纹',
      value: fingerprint || '计算中…',
      note: '参与计算的配置项规范化后取 SHA-256 前 8 位',
    });

    return rows;
  }

  /** 计算依据：本次实际使用的公式与取值（供「计算依据与公式」折叠区）。 */
  function buildFormulaLines(result) {
    const cfg = result.config;
    const norm = result.norm;
    return [
      '经度校正 =（' + Number(result.longitude).toFixed(3) + ' − 120）× 4 = ' + signedMinutes(norm.longitudeCorrectionMinutes),
      '均时差 = 9.87·sin(2b) − 7.53·cos(b) − 1.5·sin(b)，b = 2π(年积日 − 81)/365 = ' + signedMinutes(norm.equationOfTimeMinutes),
      '合计校正取整口径：' + roundingText(cfg.minuteRounding),
      '真太阳时 = 扣减夏令时后标准时 + 合计校正',
      '取整后合计校正 = ' + signedMinutes(norm.totalCorrectionMinutes),
      '时支判定：真太阳时小时数 h → 时支序号 floor(((h + 1) mod 24) / 2)',
      '夏令时判定：按出生地 IANA 时区（' + result.city.timeZone + '）与历史规则回放，不是按当前是否实行夏令时推断',
    ];
  }

  /* ============================ 浏览器装配 ============================ */

  function init() {
    const doc = root.document;
    const Wall = root.XuanxueWall;
    const SolarTime = root.XuanxueSolarTime;
    const Cities = root.XuanxueCities;

    const form = doc.getElementById('stForm');
    if (!form) return;

    const dateEl = doc.getElementById('stDate');
    const timeEl = doc.getElementById('stTime');
    const cityEl = doc.getElementById('stCity');
    const lonEl = doc.getElementById('stLongitude');
    const statusEl = doc.getElementById('stStatus');
    const resultEl = doc.getElementById('stResult');
    const conclEl = doc.getElementById('stConclMain');
    const chipsEl = doc.getElementById('stChips');
    const warnEl = doc.getElementById('stRoundingWarn');
    const noticesEl = doc.getElementById('stNotices');
    const kvEl = doc.getElementById('stKv');
    const noteEl = doc.getElementById('stNote');
    const formulaEl = doc.getElementById('stFormula');
    const cityHintEl = doc.getElementById('stCityHint');

    if (!Wall || !SolarTime || !Cities) {
      if (statusEl) {
        statusEl.textContent = '计算模块未加载完整，请刷新页面；若持续失败请反馈。';
        statusEl.classList.add('error');
      }
      return;
    }

    // 城市下拉：按现有城市表渲染，不新增城市、不改表。
    const entries = Cities.entries.slice().sort(function (a, b) {
      return a.id === '110000' ? -1 : b.id === '110000' ? 1 : 0;
    });
    for (let i = 0; i < entries.length; i += 1) {
      const c = entries[i];
      const opt = doc.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name + '（' + c.province + '）';
      cityEl.appendChild(opt);
    }

    const EXAMPLES = [
      { label: '上海 1990-12-15 14:58', date: '1990-12-15', time: '14:58', cityId: '310000', rounding: 'round' },
      { label: '乌鲁木齐 1990-06-01 13:00', date: '1990-06-01', time: '13:00', cityId: '650100', rounding: 'round' },
      { label: '哈尔滨 2000-07-01 12:00', date: '2000-07-01', time: '12:00', cityId: '230100', rounding: 'round' },
    ];

    const examplesWrap = doc.getElementById('stExamples');
    if (examplesWrap) {
      EXAMPLES.forEach(function (ex) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'st-chip-btn';
        btn.textContent = ex.label;
        btn.addEventListener('click', function () {
          dateEl.value = ex.date;
          timeEl.value = ex.time;
          cityEl.value = ex.cityId;
          lonEl.value = '';
          setRounding(ex.rounding);
          run();
        });
        examplesWrap.appendChild(btn);
      });
    }

    function setRounding(mode) {
      const radios = form.querySelectorAll('input[name="stRounding"]');
      for (let i = 0; i < radios.length; i += 1) {
        radios[i].checked = radios[i].value === mode;
      }
    }

    function currentRounding() {
      const checked = form.querySelector('input[name="stRounding"]:checked');
      return checked && checked.value === 'trunc' ? 'trunc' : 'round';
    }

    function setStatus(text, isError) {
      if (!statusEl) return;
      statusEl.textContent = text || '';
      statusEl.classList.toggle('error', !!isError);
    }

    function updateCityHint() {
      if (!cityHintEl) return;
      const city = cityEl.value ? Cities.byId(cityEl.value) : null;
      cityHintEl.textContent = city
        ? '城市代表点经度 ' + city.longitude.toFixed(3) + '°E，时区 ' + city.timeZone
        : '选择城市后自动带入该城市代表点经度';
    }

    function buildChips(result) {
      if (!chipsEl) return;
      chipsEl.textContent = '';
      const items = [
        ['真太阳时', fmtWallParts(result.solarParts)],
        ['时支', result.zhi + '时 ' + zhiRangeOf(result.zhi)],
        ['合计校正', signedMinutes(result.norm.totalCorrectionMinutes)],
      ];
      items.forEach(function (pair) {
        const span = doc.createElement('span');
        span.className = 'st-chip';
        const k = doc.createElement('b');
        k.textContent = pair[0];
        span.appendChild(k);
        span.appendChild(doc.createTextNode(pair[1]));
        chipsEl.appendChild(span);
      });
    }

    function renderError(errors) {
      resultEl.classList.add('hidden');
      setStatus(errors[0].message + (errors.length > 1 ? '（共 ' + errors.length + ' 项待修正）' : ''), true);
      const fieldMap = { date: dateEl, time: timeEl, city: cityEl, longitude: lonEl };
      Object.keys(fieldMap).forEach(function (k) { fieldMap[k].removeAttribute('aria-invalid'); });
      errors.forEach(function (e) {
        const el = fieldMap[e.field];
        if (el) el.setAttribute('aria-invalid', 'true');
      });
      if (errors[0].field && fieldMap[errors[0].field]) fieldMap[errors[0].field].focus();
    }

    function renderResult(result, fingerprint) {
      resultEl.classList.remove('hidden');
      setStatus('');

      const concl = '输入 ' + fmtWallParts(result.inputParts) + '（' + result.city.name + '）'
        + '，真太阳时为 ' + fmtWallParts(result.solarParts)
        + '，属' + result.zhi + '时（' + zhiRangeOf(result.zhi) + '）。';
      conclEl.textContent = concl;

      buildChips(result);

      const rows = buildRows(result, fingerprint);
      kvEl.textContent = '';
      rows.forEach(function (row) {
        const dt = doc.createElement('dt');
        dt.textContent = row.term;
        const dd = doc.createElement('dd');
        dd.textContent = row.value;
        if (row.key === 'solar' || row.key === 'zhi') dd.className = 'st-strong';
        if (row.key === 'fingerprint') dd.classList.add('mono');
        if (row.note) {
          const em = doc.createElement('em');
          em.className = 'st-row-note';
          em.textContent = row.note;
          dd.appendChild(em);
        }
        kvEl.appendChild(dt);
        kvEl.appendChild(dd);
      });

      // 取整口径影响（D2）：只有真的换了时支才报警，避免噪声。
      if (warnEl) {
        if (result.roundingDiffers) {
          warnEl.classList.remove('hidden');
          warnEl.textContent = '取整口径会影响结论：同一输入在「四舍五入」下为 '
            + result.zhi + '时，在「截断」下为 ' + result.altZhi + '时'
            + '（真太阳时 ' + fmtWallParts(result.altSolarParts) + '）。本站不替你选择口径，请核对与你所用排盘工具一致的那一种。';
        } else {
          warnEl.classList.add('hidden');
          warnEl.textContent = '';
        }
      }

      if (noticesEl) {
        noticesEl.textContent = '';
        const notices = (result.norm.notices || []).slice();
        if (notices.length) {
          notices.forEach(function (n) {
            const li = doc.createElement('li');
            li.textContent = n;
            noticesEl.appendChild(li);
          });
          noticesEl.classList.remove('hidden');
        } else {
          noticesEl.classList.add('hidden');
        }
      }

      if (noteEl) {
        const cfg = result.config;
        noteEl.textContent = '本次口径：真太阳时开启 · 公式=' + cfg.solarTimeFormula
          + ' · 取整=' + roundingText(cfg.minuteRounding)
          + ' · 历史夏令时=' + (cfg.applyHistoricalDst ? '扣减' : '不扣减')
          + ' · 经度来源=' + (result.longitudeSource === 'manualInputOnly' ? '自定义经度' : '城市代表点');
      }

      if (formulaEl) {
        formulaEl.textContent = '';
        buildFormulaLines(result).forEach(function (line) {
          const li = doc.createElement('li');
          li.textContent = line;
          formulaEl.appendChild(li);
        });
      }
    }

    let seq = 0;
    function run() {
      const raw = {
        date: dateEl.value,
        time: timeEl.value,
        cityId: cityEl.value,
        longitudeText: lonEl.value,
        minuteRounding: currentRounding(),
      };
      const result = compute(raw);
      if (!result.ok) { renderError(result.errors); return; }

      const mySeq = (seq += 1);
      renderResult(result, '');
      fingerprintOf(result.config).then(function (fp) {
        if (mySeq !== seq) return; // 期间又算了一次，丢弃旧指纹
        const dd = kvEl.querySelector('dd.mono');
        if (dd && dd.parentNode) {
          const noteElInRow = dd.querySelector('.st-row-note');
          dd.textContent = fp;
          if (noteElInRow) dd.appendChild(noteElInRow);
        }
      });
    }

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      run();
    });

    cityEl.addEventListener('change', function () {
      updateCityHint();
      if (!resultEl.classList.contains('hidden')) run();
    });

    form.querySelectorAll('input[name="stRounding"]').forEach(function (el) {
      el.addEventListener('change', function () {
        if (!resultEl.classList.contains('hidden')) run();
      });
    });

    updateCityHint();

    // 首屏只在表单已预填（浏览器自动填充）时才计算，不主动写入任何存储。
    if (dateEl.value && timeEl.value && cityEl.value) run();
  }

  const api = {
    ZHIS: ZHIS,
    timeZhiOf: timeZhiOf,
    zhiRangeOf: zhiRangeOf,
    boundaryDistance: boundaryDistance,
    parseDateText: parseDateText,
    parseTimeText: parseTimeText,
    buildConfig: buildConfig,
    configCanonical: configCanonical,
    fingerprintOf: fingerprintOf,
    compute: compute,
    buildRows: buildRows,
    buildFormulaLines: buildFormulaLines,
  };

  root.XuanxueSolarTimeApp = api;
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }

  if (typeof root.document !== 'undefined' && root.document.getElementById) {
    if (root.document.readyState === 'loading') {
      root.document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
