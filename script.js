(() => {
  'use strict';

  /* =====================================================================
     Утилиты
     ===================================================================== */
  const NS = 'http://www.w3.org/2000/svg';
  const $ = (s) => document.querySelector(s);
  const rand = (a, b) => a + Math.random() * (b - a);
  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function plural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
    return many;
  }
  const f1 = (n) => n.toFixed(1);

  const params = new URLSearchParams(location.search);
  const PREVIEW = params.has('preview');

  /* =====================================================================
     Состояние (хранится в браузере посетителя)
     ===================================================================== */
  const STORE = 'ny-advent-v1';
  const seasonOf = (d) => (d.getMonth() === 0 ? d.getFullYear() - 1 : d.getFullYear());
  function newSeed() {
    try { const a = new Uint32Array(1); crypto.getRandomValues(a); if (a[0]) return a[0]; } catch (e) { /* ignore */ }
    return (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
  }
  let state = null;
  try { state = JSON.parse(localStorage.getItem(STORE)); } catch (e) { state = null; }
  const now0 = new Date();
  if (!state || typeof state.seed !== 'number' || state.season !== seasonOf(now0)) {
    // Новый посетитель или новый сезон — новый уникальный набор фактов
    state = {
      seed: newSeed(),
      season: seasonOf(now0),
      opened: [],
      sound: state && typeof state.sound === 'boolean' ? state.sound : true,
      mode: 'auto'
    };
  }
  if (!Array.isArray(state.opened)) state.opened = [];
  function save() { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* ignore */ } }
  save();

  // Личный набор из 31 факта: перемешивание по "зерну" посетителя
  const ORDER = (() => {
    const r = mulberry32(state.seed);
    const idx = FACTS.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    return idx.slice(0, 31);
  })();
  const SEED_TAG = state.seed.toString(36).toUpperCase().slice(-5);

  function unlockedCount(d = new Date()) {
    if (PREVIEW) return 31;
    const m = d.getMonth();
    if (m === 11) return d.getDate(); // декабрь: шар №N открывается N декабря
    if (m === 0) return 31;           // январь: календарь полностью открыт
    return 0;                         // февраль–ноябрь: ждём декабря
  }

  /* =====================================================================
     Звуки (WebAudio, без файлов)
     ===================================================================== */
  let actx = null;
  function ac() {
    if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
    if (actx.state === 'suspended') actx.resume();
    return actx;
  }
  function tone(freq, start, dur, vol, type = 'sine') {
    const a = ac(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.value = freq;
    const t = a.currentTime + start;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination);
    o.start(t); o.stop(t + dur + 0.05);
  }
  const sfx = {
    chime() {
      if (!state.sound) return;
      [1046.5, 1318.5, 1568, 2093, 2637].forEach((f, i) => { tone(f, i * 0.08, 1.4, 0.12); tone(f * 2, i * 0.08, 0.6, 0.03); });
    },
    pop() {
      if (!state.sound) return;
      const a = ac(); if (!a) return;
      const len = a.sampleRate * 0.25, buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
      const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
      f.type = 'highpass'; f.frequency.value = 1800; g.gain.value = 0.35;
      src.buffer = buf; src.connect(f).connect(g).connect(a.destination); src.start();
      tone(2400, 0, 0.25, 0.08, 'triangle');
    },
    tick() { if (state.sound) { tone(520, 0, 0.12, 0.08, 'triangle'); tone(390, 0.07, 0.15, 0.06, 'triangle'); } },
    jingle() { if (state.sound) [1568, 1760, 1568, 2093].forEach((f, i) => tone(f, i * 0.06, 0.35, 0.05, 'triangle')); }
  };

  /* =====================================================================
     Toast
     ===================================================================== */
  let toastTimer = null;
  function toast(msg, ms = 3200) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  /* =====================================================================
     Лес на заднем плане
     ===================================================================== */
  function buildForest() {
    const svg = $('#forest');
    svg.setAttribute('viewBox', '0 0 1600 600');
    const r = mulberry32(20261231);
    const R = (a, b) => a + r() * (b - a);

    function pine(g, x, base, h, cls, withLights) {
      const pg = el('g', null, g);
      el('rect', { x: f1(x - h * 0.03), y: f1(base - h * 0.12), width: f1(h * 0.06), height: f1(h * 0.16), class: 'ptrunk' }, pg);
      for (let k = 0; k < 4; k++) {
        const top = base - h + k * h * 0.2, bot = top + h * 0.36, hw = h * (0.12 + k * 0.07);
        el('path', {
          class: 'pine ' + cls,
          d: `M${f1(x)},${f1(top)} L${f1(x + hw)},${f1(bot)} L${f1(x + hw * 0.5)},${f1(bot - h * 0.03)} L${f1(x)},${f1(bot + h * 0.012)} L${f1(x - hw * 0.5)},${f1(bot - h * 0.03)} L${f1(x - hw)},${f1(bot)} Z`
        }, pg);
        const sb = top + (bot - top) * 0.42, shw = hw * 0.42;
        el('path', {
          class: 'pcap ' + cls,
          d: `M${f1(x)},${f1(top)} L${f1(x + shw)},${f1(sb)} L${f1(x + shw * 0.35)},${f1(sb - h * 0.02)} L${f1(x)},${f1(sb + h * 0.015)} L${f1(x - shw * 0.4)},${f1(sb - h * 0.025)} L${f1(x - shw)},${f1(sb)} Z`
        }, pg);
      }
      if (withLights) {
        const cols = ['#ffd27a', '#ff6b6b', '#7ad7ff', '#b6ff7a'];
        for (let i = 0; i < 7; i++) {
          const yy = base - h * R(0.12, 0.75), spread = h * (0.04 + (yy - (base - h)) / h * 0.25);
          el('circle', {
            cx: f1(x + R(-spread, spread)), cy: f1(yy), r: f1(R(1.6, 2.6)), fill: cols[i % 4], class: 'flight',
            style: `animation-delay:${(-R(0, 2.4)).toFixed(2)}s`
          }, pg);
        }
      }
    }
    function hill(g, cls, y, amp, seed) {
      let d = `M-20,600 L-20,${y}`;
      for (let x = 0; x <= 1640; x += 80) d += ` Q${x + 40},${f1(y - amp * Math.sin(x * 0.004 + seed) - R(0, amp * 0.6))} ${x + 80},${f1(y + R(-amp * 0.3, amp * 0.3))}`;
      d += ' L1640,600 Z';
      el('path', { d, class: 'hill ' + cls }, g);
    }

    const layers = [
      { cls: 'far', n: 48, base: 420, hmin: 100, hmax: 180, hillY: 425, amp: 14 },
      { cls: 'mid', n: 30, base: 475, hmin: 170, hmax: 270, hillY: 482, amp: 16 },
      { cls: 'near', n: 14, base: 548, hmin: 300, hmax: 440, hillY: 552, amp: 10, avoid: [520, 1080] }
    ];
    layers.forEach((L, li) => {
      const g = el('g', null, svg);
      const xs = [];
      for (let i = 0; i < L.n; i++) {
        let x = R(-40, 1640);
        if (L.avoid && x > L.avoid[0] && x < L.avoid[1]) x = r() < 0.5 ? R(-40, L.avoid[0]) : R(L.avoid[1], 1640);
        xs.push(x);
      }
      xs.sort((a, b) => a - b).forEach((x) => pine(g, x, L.base + R(-8, 8), R(L.hmin, L.hmax), L.cls, li === 1 && r() < 0.18));
      hill(g, L.cls, L.hillY, L.amp, li * 2);
    });
  }

  /* =====================================================================
     Ёлка
     ===================================================================== */
  const CX = 300;
  const TIERS = [
    { T: 60, B: 215, H: 100 },
    { T: 135, B: 320, H: 150 },
    { T: 225, B: 435, H: 200 },
    { T: 330, B: 560, H: 245 },
    { T: 445, B: 690, H: 290 }
  ];
  // Полуширина яруса (вогнутый край) на относительной высоте frac (0 — макушка, 1 — низ)
  function edgeX(t, frac) {
    const f = Math.min(1, Math.max(0, frac));
    const s = (1.2 - Math.sqrt(1.44 - 0.8 * f)) / 0.4;
    return (0.8 * s * (1 - s) + s * s) * t.H;
  }
  const yAt = (t, frac) => t.T + (t.B - t.T) * frac;

  const BALL_COLORS = [
    ['#ff9a9a', '#e01b24', '#6e000e'], // красный
    ['#a6d8ff', '#1e78ff', '#0a2a7a'], // синий
    ['#fff4b0', '#f2b705', '#7a4e00'], // золотой
    ['#bfffd3', '#18b85a', '#044a26'], // зелёный
    ['#f3c2ff', '#a43cf0', '#40086e'], // фиолетовый
    ['#ffd6ea', '#ff4fa3', '#7d0b47'], // розовый
    ['#ffffff', '#c3d2e8', '#5f7190'], // серебряный
    ['#ffd0aa', '#ff7a1a', '#7a2c00']  // оранжевый
  ];
  const LIGHT_COLORS = ['#ff3b3b', '#ffd93b', '#3bff6a', '#3bb8ff', '#ff5bd6', '#ffffff', '#ff9a3b', '#b06bff'];
  // Ряды шаров: [ярус, высота в ярусе, количество] — снизу вверх
  const ROWS = [[4, .86, 6], [4, .6, 4], [3, .86, 5], [3, .6, 3], [2, .86, 4], [2, .6, 2], [1, .86, 3], [1, .55, 1], [0, .85, 2], [0, .55, 1]];

  const balls = [];
  const swingers = [];
  let treeDefs;

  function scallops(t) {
    const n = Math.max(4, Math.round(t.H / 24));
    let d = '';
    for (let i = 1; i <= n; i++) {
      const x0 = CX + t.H - 2 * t.H * (i - 1) / n, x1 = CX + t.H - 2 * t.H * i / n;
      d += ` Q${f1((x0 + x1) / 2)},${t.B + 20} ${f1(x1)},${i === n ? t.B : t.B - 2}`;
    }
    return d;
  }
  const tierPath = (t) => `M${CX},${t.T} Q${f1(CX + t.H * 0.4)},${f1(yAt(t, 0.6))} ${CX + t.H},${t.B}` + scallops(t) + ` Q${f1(CX - t.H * 0.4)},${f1(yAt(t, 0.6))} ${CX},${t.T} Z`;
  const snowEdgePath = (t) => `M${CX + t.H},${t.B}` + scallops(t);

  function starPath(R, r, n = 5) {
    let d = '';
    for (let i = 0; i < n * 2; i++) {
      const rad = i % 2 ? r : R, a = -Math.PI / 2 + i * Math.PI / n;
      d += (i ? 'L' : 'M') + f1(Math.cos(a) * rad) + ',' + f1(Math.sin(a) * rad);
    }
    return d + 'Z';
  }

  function gradient(defs, type, id, stops, attrs) {
    const g = el(type, Object.assign({ id }, attrs || {}), defs);
    stops.forEach(([o, c, op]) => {
      const s = el('stop', { offset: o }, g);
      if (c.startsWith('.')) s.setAttribute('class', c.slice(1)); else s.setAttribute('stop-color', c);
      if (op !== undefined) s.setAttribute('stop-opacity', op);
    });
    return g;
  }

  function buildTree() {
    const svg = $('#tree');
    const defs = treeDefs = el('defs', null, svg);
    gradient(defs, 'linearGradient', 'gTier', [[0, '.st1'], [0.55, '.st2'], [1, '.st3']], { x1: 0, y1: 0, x2: 1, y2: 0.3 });
    gradient(defs, 'linearGradient', 'gTrunk', [[0, '#4a2e1a'], [0.4, '#7a5230'], [1, '#3a2212']], { x1: 0, y1: 0, x2: 1, y2: 0 });
    gradient(defs, 'linearGradient', 'gGold', [[0, '#fff4b0'], [0.5, '#f5c542'], [1, '#a8770b']], { x1: 0, y1: 0, x2: 1, y2: 1 });
    gradient(defs, 'radialGradient', 'gStar', [[0, '#fffbe0'], [0.5, '#ffd84a'], [1, '#e08a00']], { cx: 0.4, cy: 0.35, r: 0.7 });
    gradient(defs, 'radialGradient', 'gStarGlow', [[0, '#fff6b0', 0.95], [0.4, '#ffd24a', 0.4], [1, '#ffb000', 0]]);
    gradient(defs, 'radialGradient', 'gAura', [[0, '.aura-stop', 0.9], [0.5, '.aura-stop', 0.25], [1, '.aura-stop', 0]]);
    gradient(defs, 'radialGradient', 'gMoundShade', [[0, '#000', 0.28], [1, '#000', 0]]);
    BALL_COLORS.forEach((c, i) => gradient(defs, 'radialGradient', 'b' + i, [[0, c[0]], [0.45, c[1]], [1, c[2]]], { cx: 0.35, cy: 0.3, r: 0.8 }));
    const sf = el('filter', { id: 'starGlow', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
    el('feGaussianBlur', { stdDeviation: 3, result: 'b' }, sf);
    const m = el('feMerge', null, sf); el('feMergeNode', { in: 'b' }, m); el('feMergeNode', { in: 'SourceGraphic' }, m);

    // Свечение вокруг ёлки
    el('ellipse', { cx: CX, cy: 420, rx: 400, ry: 430, fill: 'url(#gAura)', class: 'aura' }, svg);

    // Ствол и ярусы
    const body = el('g', { id: 'treeBody' }, svg);
    el('rect', { x: 274, y: 660, width: 52, height: 84, rx: 6, fill: 'url(#gTrunk)' }, body);
    const nr = mulberry32(42);
    for (let k = TIERS.length - 1; k >= 0; k--) {
      const t = TIERS[k], d = tierPath(t);
      if (k < TIERS.length - 1) el('path', { d, transform: 'translate(0,12)', fill: 'rgba(0,0,0,.3)' }, body);
      el('path', { d, fill: 'url(#gTier)' }, body);
      let nd = '';
      const yMin = k > 0 ? TIERS[k - 1].B - 10 : t.T + 22;
      for (let i = 0; i < 80; i++) {
        const y = yMin + nr() * (t.B - 4 - yMin);
        const w = edgeX(t, (y - t.T) / (t.B - t.T)) * 0.85;
        const x = CX + (nr() * 2 - 1) * w;
        nd += `M${f1(x)},${f1(y)}l-5,7M${f1(x)},${f1(y)}l5,7`;
      }
      el('path', { d: nd, class: 'needle' }, body);
      el('path', { d: snowEdgePath(t), class: 'snow-edge' }, body);
      // снежные шапки на концах лап
      [-1, 1].forEach((s) => el('ellipse', { cx: f1(CX + s * t.H * 0.93), cy: t.B - 3, rx: 11, ry: 4.5, class: 'snow-blob' }, body));
    }

    // Мишура и гирлянды
    const tinsel = el('g', { id: 'tinsel' }, svg);
    const lights = el('g', { id: 'lights', class: 'twinkle' }, svg);
    let li = 0;
    function addLight(x, y, s, tierIdx) {
      const c = LIGHT_COLORS[li % LIGHT_COLORS.length];
      const g = el('g', {
        class: 'light', transform: `translate(${f1(x)},${f1(y)}) scale(${s})`,
        style: `--c:${c};--i:${li};--r:${Math.random().toFixed(3)};--t:${tierIdx}`
      }, lights);
      el('circle', { r: 11, class: 'h1' }, g);
      el('circle', { r: 6.5, class: 'h2' }, g);
      el('circle', { r: 3.4 }, g);
      el('circle', { r: 1.2, cx: -1, cy: -1, fill: '#fff', opacity: 0.85 }, g);
      li++;
    }
    const quad = (p0, p1, p2, s) => {
      const u = 1 - s;
      return [u * u * p0[0] + 2 * u * s * p1[0] + s * s * p2[0], u * u * p0[1] + 2 * u * s * p1[1] + s * s * p2[1]];
    };
    TIERS.forEach((t, k) => {
      const flip = k % 2 === 0;
      // гирлянда
      let [fa, fb] = flip ? [0.88, 0.55] : [0.55, 0.88];
      let p0 = [CX - edgeX(t, fa) * 0.95, yAt(t, fa)], p2 = [CX + edgeX(t, fb) * 0.95, yAt(t, fb)];
      let p1 = [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2 + 30];
      el('path', { d: `M${f1(p0[0])},${f1(p0[1])} Q${f1(p1[0])},${f1(p1[1])} ${f1(p2[0])},${f1(p2[1])}`, class: 'wire' }, lights);
      const len = Math.hypot(p2[0] - p0[0], p2[1] - p0[1]);
      const n = Math.max(4, Math.round(len / 22));
      for (let i = 0; i <= n; i++) { const p = quad(p0, p1, p2, i / n); addLight(p[0], p[1], 1, k); }
      // мишура (бусы)
      [fa, fb] = flip ? [0.55, 0.92] : [0.92, 0.55];
      p0 = [CX - edgeX(t, fa) * 0.93, yAt(t, fa)]; p2 = [CX + edgeX(t, fb) * 0.93, yAt(t, fb)];
      p1 = [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2 + 18];
      el('path', { d: `M${f1(p0[0])},${f1(p0[1])} Q${f1(p1[0])},${f1(p1[1])} ${f1(p2[0])},${f1(p2[1])}`, class: 'tinsel-line' }, tinsel);
      const bn = Math.round(Math.hypot(p2[0] - p0[0], p2[1] - p0[1]) / 7);
      for (let i = 0; i <= bn; i++) {
        const p = quad(p0, p1, p2, i / bn);
        el('circle', { cx: f1(p[0]), cy: f1(p[1]), r: i % 3 === 0 ? 2.8 : 2.1, class: 'tinsel-bead' + (i % 2 ? ' alt' : '') }, tinsel);
      }
    });
    // Россыпь огоньков по всей ёлке
    const fr = mulberry32(7);
    for (let i = 0; i < 46; i++) {
      const k = Math.floor(fr() * TIERS.length), t = TIERS[k];
      const frac = 0.5 + fr() * 0.42;
      const w = edgeX(t, frac) * 0.85;
      addLight(CX + (fr() * 2 - 1) * w, yAt(t, frac), 0.7, k);
    }

    // Украшения
    const decor = el('g', { id: 'decor' }, svg);
    buildDecor(decor);

    // Шары
    const ballsG = el('g', { id: 'balls' }, svg);
    buildBalls(ballsG);

    // Звезда
    buildStar(svg);

    // Сугроб, подарки, игрушки
    buildGround(svg);
  }

  function buildDecor(g) {
    // Леденцы, банты и колокольчики на концах лап
    TIERS.forEach((t, k) => {
      [-1, 1].forEach((s) => {
        const x = CX + s * edgeX(t, 0.97) * 0.9, y = t.B - 8;
        const dg = el('g', null, g);
        if (k === 4 || k === 2) {
          // леденец-тросточка
          const d = 'M6,34 L6,6 A6,6 0 0 0 -6,6 L-6,10';
          el('path', { d, fill: 'none', stroke: '#fff', 'stroke-width': 4.6, 'stroke-linecap': 'round' }, dg);
          el('path', { d, fill: 'none', stroke: '#e3132c', 'stroke-width': 4.6, 'stroke-dasharray': '3.5 3.5', 'stroke-linecap': 'butt' }, dg);
          swingers.push({ el: dg, x, y: y - 4, base: s * 8, ph: Math.random() * 6, amp: 0.8 });
        } else if (k === 3 || k === 1) {
          // бант
          el('path', { d: 'M0,0 C-14,-12 -18,6 0,0 Z', fill: '#d81f35' }, dg);
          el('path', { d: 'M0,0 C14,-12 18,6 0,0 Z', fill: '#d81f35' }, dg);
          el('path', { d: 'M0,0 L-6,14 L-2,13 Z M0,0 L6,14 L2,13 Z', fill: '#b5122a' }, dg);
          el('circle', { r: 3.4, fill: '#ff3a52' }, dg);
          dg.setAttribute('transform', `translate(${f1(x)},${f1(y + 4)})`);
        } else {
          // колокольчик
          el('circle', { cy: 1, r: 2.2, fill: 'none', stroke: '#e0b23a', 'stroke-width': 1.2 }, dg);
          el('path', { d: 'M-7,16 Q-7,3 0,3 Q7,3 7,16 L9,18 L-9,18 Z', fill: 'url(#gGold)' }, dg);
          el('circle', { cy: 19.5, r: 2.2, fill: '#b8860b' }, dg);
          swingers.push({ el: dg, x, y: y - 2, base: 0, ph: Math.random() * 6, amp: 1.4 });
        }
      });
    });
    // Маленькие золотые звёздочки
    const r = mulberry32(99);
    for (let i = 0; i < 18; i++) {
      const t = TIERS[Math.floor(r() * TIERS.length)], frac = 0.5 + r() * 0.4;
      const x = CX + (r() * 2 - 1) * edgeX(t, frac) * 0.8, y = yAt(t, frac);
      el('path', {
        d: starPath(5.5, 2.3), fill: '#ffe066', class: 'mini-star',
        transform: `translate(${f1(x)},${f1(y)}) rotate(${Math.floor(r() * 70)})`,
        style: `animation-delay:${(-r() * 2.6).toFixed(2)}s`
      }, g);
    }
  }

  function drawPattern(g, pat, r) {
    const gold = '#ffe48a';
    if (pat === 0) {
      el('path', { d: `M${-r},${f1(-r * 0.5)} Q0,${f1(-r * 0.25)} ${r},${f1(-r * 0.5)}`, stroke: gold, 'stroke-width': f1(r * 0.13), fill: 'none', opacity: 0.85 }, g);
      el('path', { d: `M${-r},${f1(r * 0.62)} Q0,${f1(r * 0.85)} ${r},${f1(r * 0.62)}`, stroke: gold, 'stroke-width': f1(r * 0.13), fill: 'none', opacity: 0.85 }, g);
    } else if (pat === 1) {
      for (let yy = -0.7; yy <= 0.8; yy += 0.5)
        for (let xx = -0.9; xx <= 0.9; xx += 0.45)
          el('circle', { cx: f1((xx + (Math.round(yy * 2) % 2 ? 0.22 : 0)) * r), cy: f1(yy * r), r: f1(r * 0.07), fill: '#fff', opacity: 0.45 }, g);
    } else if (pat === 2) {
      let d = `M${-r},${f1(-r * 0.55)}`;
      for (let i = 1; i <= 8; i++) d += ` L${f1(-r + i * r / 4)},${f1(-r * (i % 2 ? 0.35 : 0.55))}`;
      el('path', { d, stroke: '#fff', 'stroke-width': f1(r * 0.09), fill: 'none', opacity: 0.7, 'stroke-linejoin': 'round' }, g);
      el('path', { d: d.replace(/-?\d+(\.\d+)?,(-?\d+(\.\d+)?)/g, (m0, a, b) => `${m0.split(',')[0]},${f1(-parseFloat(b) + r * 0.15)}`), stroke: gold, 'stroke-width': f1(r * 0.09), fill: 'none', opacity: 0.7 }, g);
    } else if (pat === 3) {
      for (let i = -2; i <= 2; i++)
        el('path', { d: `M${f1(i * r * 0.42)},${-r} Q${f1(i * r * 0.62)},0 ${f1(i * r * 0.42)},${r}`, stroke: '#fff', 'stroke-width': f1(r * 0.08), fill: 'none', opacity: 0.28 }, g);
    } else {
      const rr = mulberry32(Math.round(r * 1000));
      for (let i = 0; i < 18; i++) {
        const a = rr() * 6.283, d = Math.sqrt(rr()) * r;
        el('circle', { cx: f1(Math.cos(a) * d), cy: f1(Math.sin(a) * d), r: f1(r * (0.03 + rr() * 0.04)), fill: i % 2 ? gold : '#fff', opacity: 0.75 }, g);
      }
    }
  }

  function buildBalls(g) {
    const jr = mulberry32(777);
    const list = [];
    ROWS.forEach(([k, frac, count]) => {
      const t = TIERS[k], y0 = yAt(t, frac);
      const r = Math.max(15, Math.min(21, 15 + 6 * (y0 - 145) / (656 - 145)));
      const mx = edgeX(t, frac) * 0.96 - r - 4;
      for (let i = 0; i < count; i++) {
        const x = count === 1 ? 0 : -mx + (2 * mx * i) / (count - 1);
        list.push({ x: CX + x + (jr() - 0.5) * 6, y: y0 + (jr() - 0.5) * 10, r });
      }
    });
    list.forEach((b, i) => {
      const day = i + 1, ci = (i * 5 + 2) % 8, pat = (i * 3) % 5, r = b.r;
      const outer = el('g', { class: 'ball locked', tabindex: 0, role: 'button', 'data-day': day }, g);
      const ay = -r - 14;
      el('line', { x1: 0, y1: ay - 2, x2: 0, y2: -r - 4, class: 'thread' }, outer);
      const body = el('g', { class: 'ball-body' }, outer);
      el('circle', { r: r + 7, class: 'halo' }, body);
      el('circle', { r: r + 9, fill: 'transparent' }, body); // увеличенная зона нажатия
      el('circle', { cy: f1(-r - 6.5), r: 2.6, fill: 'none', stroke: '#e0b23a', 'stroke-width': 1.3 }, body);
      el('rect', { x: f1(-r * 0.3), y: f1(-r - 4.5), width: f1(r * 0.6), height: 6, rx: 1.5, fill: 'url(#gGold)' }, body);
      el('circle', { r, fill: `url(#b${ci})` }, body);
      const cp = el('clipPath', { id: 'bc' + day }, treeDefs);
      el('circle', { r }, cp);
      const pg = el('g', { 'clip-path': `url(#bc${day})` }, body);
      drawPattern(pg, pat, r);
      el('ellipse', { cx: f1(-r * 0.36), cy: f1(-r * 0.4), rx: f1(r * 0.28), ry: f1(r * 0.16), fill: '#fff', opacity: 0.6, transform: `rotate(-35 ${f1(-r * 0.36)} ${f1(-r * 0.4)})` }, body);
      const tx = el('text', { y: f1(r * 0.33), class: 'num', 'font-size': f1(r * 0.92) }, body);
      tx.textContent = day;
      const ck = el('g', { class: 'check', transform: `translate(${f1(r * 0.72)},${f1(r * 0.68)})` }, body);
      el('circle', { r: 6.5, fill: '#ffd34d', stroke: '#fff', 'stroke-width': 1.2 }, ck);
      el('path', { d: 'M-3,0 L-0.8,2.4 L3.2,-2.4', stroke: '#6b4a00', 'stroke-width': 1.8, fill: 'none', 'stroke-linecap': 'round' }, ck);
      const title = el('title', null, outer);
      balls.push({ day, el: outer, x: b.x, y: b.y, r, ay, ph: Math.random() * 6.283, f: 1.3 + Math.random() * 0.7, ci, title });
    });
    g.addEventListener('click', (e) => {
      const node = e.target.closest('.ball');
      if (node) onBallClick(balls[+node.dataset.day - 1]);
    });
    g.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const node = e.target.closest('.ball');
      if (node) { e.preventDefault(); onBallClick(balls[+node.dataset.day - 1]); }
    });
  }

  function buildStar(svg) {
    const sg = el('g', { id: 'star', transform: `translate(${CX},46)` }, svg);
    el('circle', { r: 72, fill: 'url(#gStarGlow)', class: 'star-glow' }, sg);
    const rays = el('g', { class: 'rays' }, sg);
    for (let i = 0; i < 12; i++) {
      const len = i % 2 ? 58 : 82;
      el('polygon', { points: `0,0 -3.5,-${len} 3.5,-${len}`, fill: '#fff6c0', opacity: i % 2 ? 0.25 : 0.38, transform: `rotate(${i * 30})` }, rays);
    }
    const core = el('g', { class: 'star-core' }, sg);
    el('path', { d: starPath(36, 15), fill: 'url(#gStar)', stroke: '#fff3a8', 'stroke-width': 1.6, 'stroke-linejoin': 'round', filter: 'url(#starGlow)' }, core);
    el('path', { d: starPath(19, 8), fill: '#fffbe6', opacity: 0.55 }, core);
    sg.addEventListener('click', () => { nextLights(true); sfx.jingle(); });
  }

  function gift(g, x, y, w, h, color, rib, pattern) {
    const gg = el('g', { class: 'gift' }, g);
    const left = x - w / 2, top = y - h, lidH = h * 0.2;
    el('ellipse', { cx: x, cy: y + 2, rx: w * 0.62, ry: 6, fill: 'url(#gMoundShade)' }, gg);
    el('rect', { x: f1(left), y: f1(top), width: w, height: h, rx: 3, fill: color }, gg);
    if (pattern === 'dots') {
      for (let yy = top + 10; yy < y - 4; yy += 13)
        for (let xx = left + 8; xx < left + w - 4; xx += 13) el('circle', { cx: f1(xx), cy: f1(yy), r: 2.2, fill: '#fff', opacity: 0.45 }, gg);
    } else if (pattern === 'stripes') {
      for (let xx = left + 6; xx < left + w; xx += 12) el('rect', { x: f1(xx), y: f1(top), width: 4, height: h, fill: '#fff', opacity: 0.22 }, gg);
    } else if (pattern === 'stars') {
      for (let yy = top + 12; yy < y - 6; yy += 18)
        for (let xx = left + 10; xx < left + w - 6; xx += 18) el('path', { d: starPath(4, 1.8), fill: '#fff3b0', opacity: 0.8, transform: `translate(${f1(xx)},${f1(yy)})` }, gg);
    }
    el('rect', { x: f1(left + w * 0.62), y: f1(top), width: f1(w * 0.38), height: h, fill: 'rgba(0,0,0,.16)' }, gg);
    el('rect', { x: f1(left - 4), y: f1(top - lidH), width: w + 8, height: f1(lidH), rx: 3, fill: color }, gg);
    el('rect', { x: f1(left - 4), y: f1(top - lidH), width: w + 8, height: f1(lidH), rx: 3, fill: 'rgba(255,255,255,.14)' }, gg);
    el('rect', { x: f1(left - 4), y: f1(top - 2), width: w + 8, height: 3, fill: 'rgba(0,0,0,.18)' }, gg);
    el('rect', { x: f1(x - w * 0.07), y: f1(top - lidH), width: f1(w * 0.14), height: f1(h + lidH), fill: rib }, gg);
    el('rect', { x: f1(left), y: f1(top + h * 0.42), width: w, height: f1(h * 0.12), fill: rib }, gg);
    const by = top - lidH;
    el('path', { d: `M${x},${f1(by)} C${f1(x - w * 0.38)},${f1(by - h * 0.5)} ${f1(x - w * 0.42)},${f1(by + h * 0.06)} ${x},${f1(by)} Z`, fill: rib, stroke: 'rgba(0,0,0,.15)' }, gg);
    el('path', { d: `M${x},${f1(by)} C${f1(x + w * 0.38)},${f1(by - h * 0.5)} ${f1(x + w * 0.42)},${f1(by + h * 0.06)} ${x},${f1(by)} Z`, fill: rib, stroke: 'rgba(0,0,0,.15)' }, gg);
    el('circle', { cx: x, cy: f1(by), r: f1(Math.max(3.5, w * 0.06)), fill: rib, stroke: 'rgba(0,0,0,.2)' }, gg);
    return gg;
  }

  function teddy(g, x, y, s) {
    const t = el('g', { class: 'toy' }, g);
    const b = el('g', { transform: `translate(${x},${y}) scale(${s})` }, t);
    const fur = '#a8693a', light = '#e0ad74', dark = '#2a170b';
    el('ellipse', { cx: 0, cy: 2, rx: 34, ry: 6, fill: 'url(#gMoundShade)' }, b);
    el('ellipse', { cx: -15, cy: -9, rx: 11, ry: 9, fill: fur }, b);
    el('ellipse', { cx: 15, cy: -9, rx: 11, ry: 9, fill: fur }, b);
    el('ellipse', { cx: -15, cy: -8, rx: 6, ry: 5, fill: light }, b);
    el('ellipse', { cx: 15, cy: -8, rx: 6, ry: 5, fill: light }, b);
    el('ellipse', { cx: 0, cy: -32, rx: 21, ry: 25, fill: fur }, b);
    el('ellipse', { cx: 0, cy: -28, rx: 13, ry: 15, fill: light }, b);
    el('ellipse', { cx: -21, cy: -38, rx: 7, ry: 13, fill: fur, transform: 'rotate(28 -21 -38)' }, b);
    el('ellipse', { cx: 21, cy: -38, rx: 7, ry: 13, fill: fur, transform: 'rotate(-28 21 -38)' }, b);
    el('circle', { cx: -13, cy: -80, r: 7.5, fill: fur }, b);
    el('circle', { cx: 13, cy: -80, r: 7.5, fill: fur }, b);
    el('circle', { cx: -13, cy: -80, r: 4, fill: light }, b);
    el('circle', { cx: 13, cy: -80, r: 4, fill: light }, b);
    el('circle', { cx: 0, cy: -66, r: 18, fill: fur }, b);
    el('ellipse', { cx: 0, cy: -60, rx: 8.5, ry: 6.5, fill: light }, b);
    el('ellipse', { cx: 0, cy: -62.5, rx: 3.2, ry: 2.3, fill: dark }, b);
    el('path', { d: 'M0,-60 Q-3,-56 -5,-57 M0,-60 Q3,-56 5,-57', stroke: dark, 'stroke-width': 1.2, fill: 'none' }, b);
    el('circle', { cx: -6.5, cy: -70, r: 2.3, fill: dark }, b);
    el('circle', { cx: 6.5, cy: -70, r: 2.3, fill: dark }, b);
    el('circle', { cx: -5.8, cy: -70.8, r: 0.8, fill: '#fff' }, b);
    el('circle', { cx: 7.2, cy: -70.8, r: 0.8, fill: '#fff' }, b);
    el('path', { d: 'M0,-49 L-11,-55 L-11,-43 Z M0,-49 L11,-55 L11,-43 Z', fill: '#d81f35' }, b);
    el('circle', { cx: 0, cy: -49, r: 3, fill: '#ff4a5e' }, b);
    return t;
  }

  function snowman(g, x, y, s) {
    const t = el('g', { class: 'toy' }, g);
    const b = el('g', { transform: `translate(${x},${y}) scale(${s})` }, t);
    el('ellipse', { cx: 0, cy: 2, rx: 32, ry: 6, fill: 'url(#gMoundShade)' }, b);
    el('path', { d: 'M-17,-70 L-42,-86 M-34,-81 L-38,-92 M17,-70 L42,-90 M34,-85 L42,-96', stroke: '#5a3a1e', 'stroke-width': 2.6, 'stroke-linecap': 'round', fill: 'none' }, b);
    el('circle', { cx: 0, cy: -26, r: 27, class: 'snowfill', stroke: 'rgba(0,0,40,.12)', 'stroke-width': 2 }, b);
    el('circle', { cx: 0, cy: -66, r: 19, class: 'snowfill', stroke: 'rgba(0,0,40,.12)', 'stroke-width': 2 }, b);
    el('circle', { cx: 0, cy: -97, r: 14, class: 'snowfill', stroke: 'rgba(0,0,40,.12)', 'stroke-width': 2 }, b);
    [-73, -63, -53, -32, -20].forEach((cy) => el('circle', { cx: 0, cy, r: 2.3, fill: '#1d1d2b' }, b));
    el('circle', { cx: -5, cy: -100, r: 1.9, fill: '#1d1d2b' }, b);
    el('circle', { cx: 5, cy: -100, r: 1.9, fill: '#1d1d2b' }, b);
    el('path', { d: 'M0,-96 L16,-93 L0,-91 Z', fill: '#ff7a1a' }, b);
    el('path', { d: 'M-5,-90 Q0,-87 5,-90', stroke: '#1d1d2b', 'stroke-width': 1.3, fill: 'none' }, b);
    el('rect', { x: -17, y: -86, width: 34, height: 7, rx: 3, fill: '#d81f35' }, b);
    el('rect', { x: 6, y: -82, width: 7, height: 18, rx: 2, fill: '#d81f35', transform: 'rotate(12 9 -82)' }, b);
    el('rect', { x: -16, y: -112, width: 32, height: 4, rx: 1, fill: '#1d1d2b' }, b);
    el('rect', { x: -10, y: -130, width: 20, height: 19, rx: 2, fill: '#1d1d2b' }, b);
    el('rect', { x: -10, y: -116, width: 20, height: 4, fill: '#18a34a' }, b);
    return t;
  }

  function drum(g, x, y, s) {
    const t = el('g', { class: 'toy' }, g);
    const b = el('g', { transform: `translate(${x},${y}) scale(${s})` }, t);
    el('ellipse', { cx: 0, cy: 2, rx: 30, ry: 6, fill: 'url(#gMoundShade)' }, b);
    el('path', { d: 'M-24,-30 L-24,-4 A24,7 0 0 0 24,-4 L24,-30 Z', fill: '#d81f35' }, b);
    el('path', { d: 'M-24,-27 L-16,-7 L-8,-27 L0,-7 L8,-27 L16,-7 L24,-27', stroke: '#ffd34d', 'stroke-width': 2, fill: 'none' }, b);
    el('path', { d: 'M-24,-6 A24,7 0 0 0 24,-6', stroke: '#ffd34d', 'stroke-width': 3, fill: 'none' }, b);
    el('ellipse', { cx: 0, cy: -30, rx: 24, ry: 7, fill: '#f5ecd5', stroke: '#ffd34d', 'stroke-width': 3 }, b);
    el('path', { d: 'M-18,-48 L8,-30 M18,-50 L-6,-31', stroke: '#c58a4a', 'stroke-width': 3, 'stroke-linecap': 'round' }, b);
    el('circle', { cx: -18, cy: -48, r: 3.5, fill: '#f5ecd5' }, b);
    el('circle', { cx: 18, cy: -50, r: 3.5, fill: '#f5ecd5' }, b);
    return t;
  }

  function buildGround(svg) {
    const g = el('g', { id: 'ground' }, svg);
    // сугроб
    el('path', { d: 'M-900,900 L-900,830 Q-400,815 -150,790 Q-60,770 40,742 Q90,718 150,728 Q230,700 300,708 Q380,700 450,726 Q510,716 560,742 Q660,770 750,790 Q1000,815 1500,830 L1500,900 Z', class: 'snowfill' }, g);
    el('path', { d: 'M-900,900 L-900,860 Q-300,845 -40,830 Q100,780 220,798 Q330,815 430,796 Q540,778 640,830 Q900,845 1500,860 L1500,900 Z', class: 'snowshade', opacity: 0.3 }, g);
    el('ellipse', { cx: CX, cy: 724, rx: 120, ry: 14, fill: 'url(#gMoundShade)' }, g);
    // блёстки на снегу
    const r = mulberry32(5);
    for (let i = 0; i < 26; i++) {
      el('path', {
        d: 'M0,-3 L0.7,-0.7 L3,0 L0.7,0.7 L0,3 L-0.7,0.7 L-3,0 L-0.7,-0.7 Z', class: 'sparkle',
        transform: `translate(${f1(r() * 600)},${f1(735 + r() * 120)}) scale(${(0.6 + r() * 0.9).toFixed(2)})`,
        style: `animation-delay:${(-r() * 2).toFixed(2)}s`
      }, g);
    }
    const items = el('g', { id: 'gifts' }, svg);
    gift(items, 112, 786, 92, 72, '#d81f35', '#ffd34d', 'dots');
    gift(items, 486, 782, 98, 86, '#7b2cbf', '#ffd34d', 'stars');
    gift(items, 192, 816, 66, 50, '#1e78ff', '#f2f6ff', 'stripes');
    gift(items, 408, 812, 78, 60, '#18a34a', '#e3132c', 'dots');
    drum(items, 52, 852, 1);
    teddy(items, 262, 852, 0.85);
    gift(items, 334, 853, 58, 42, '#f2b705', '#d81f35', 'stripes');
    gift(items, 466, 854, 52, 38, '#ff4fa3', '#ffffff', 'dots');
    snowman(items, 556, 852, 0.95);

    const msgs = [
      '🎁 Не подглядывай! Подарки — 31 декабря 😉',
      '🎁 Там что-то звенит…',
      '🧸 Мишка тоже ждёт Новый год!',
      '☃️ Снеговику не холодно, не переживай!',
      '🎁 Тяжёленький… интересно, что там?',
      '🥁 Бум-бум! Праздник скоро!',
      '🎁 Кажется, там что-то шуршит…'
    ];
    items.addEventListener('click', (e) => {
      const node = e.target.closest('.gift, .toy');
      if (!node) return;
      node.classList.remove('wiggle'); void node.getBBox(); node.classList.add('wiggle');
      setTimeout(() => node.classList.remove('wiggle'), 750);
      sfx.jingle();
      toast(msgs[Math.floor(Math.random() * msgs.length)], 2200);
    });
  }

  /* =====================================================================
     Большой шар в окне открытия
     ===================================================================== */
  function buildBigBall() {
    const svg = $('#bigBall');
    svg.setAttribute('viewBox', '0 0 300 340');
    const defs = el('defs', null, svg);
    const bg = el('radialGradient', { id: 'bigGrad', cx: 0.35, cy: 0.3, r: 0.8 }, defs);
    ['0', '0.45', '1'].forEach((o, i) => el('stop', { offset: o, id: 'bs' + i }, bg));
    gradient(defs, 'linearGradient', 'bigGold', [[0, '#fff4b0'], [0.5, '#f5c542'], [1, '#a8770b']], { x1: 0, y1: 0, x2: 1, y2: 1 });
    const cf = el('filter', { id: 'crackGlow', x: '-20%', y: '-50%', width: '140%', height: '200%' }, defs);
    el('feGaussianBlur', { stdDeviation: 3, result: 'b' }, cf);
    const m = el('feMerge', null, cf); el('feMergeNode', { in: 'b' }, m); el('feMergeNode', { in: 'SourceGraphic' }, m);

    const pts = [];
    for (let x = 20, i = 0; x <= 280; x += 20, i++) pts.push([x, 200 + (i % 2 ? -12 : 12)]);
    const z = pts.map((p) => p.join(',')).join(' ');
    const yF = pts[0][1], yL = pts[pts.length - 1][1];
    const cTop = el('clipPath', { id: 'clipTop' }, defs);
    el('polygon', { points: `0,0 300,0 300,${yL} ${pts.slice().reverse().map((p) => p.join(',')).join(' ')} 0,${yF}` }, cTop);
    const cBot = el('clipPath', { id: 'clipBot' }, defs);
    el('polygon', { points: `0,${yF} ${z} 300,${yL} 300,340 0,340` }, cBot);

    function content(g) {
      el('circle', { cx: 150, cy: 200, r: 115, fill: 'url(#bigGrad)' }, g);
      el('path', { d: 'M35,150 Q150,185 265,150', stroke: '#ffe48a', 'stroke-width': 10, fill: 'none', opacity: 0.85 }, g);
      el('path', { d: 'M38,262 Q150,295 262,262', stroke: '#ffe48a', 'stroke-width': 10, fill: 'none', opacity: 0.85 }, g);
      for (let i = 0; i < 9; i++) {
        const x = 55 + i * 24;
        el('path', { d: starPath(5, 2.2), fill: '#fff', opacity: 0.8, transform: `translate(${x},${i % 2 ? 175 : 285 - Math.abs(4 - i) * 3})` }, g);
      }
      el('ellipse', { cx: 108, cy: 140, rx: 30, ry: 17, fill: '#fff', opacity: 0.55, transform: 'rotate(-35 108 140)' }, g);
      const t = el('text', { x: 150, y: 232, 'text-anchor': 'middle', 'font-size': 86, 'font-weight': 800, 'font-family': 'Nunito, sans-serif', fill: '#fff', stroke: 'rgba(0,0,0,.35)', 'stroke-width': 4, 'paint-order': 'stroke', class: 'bigNum' }, g);
      t.textContent = '1';
    }
    const hb = el('g', { id: 'halfBottom', class: 'half' }, svg);
    content(el('g', { 'clip-path': 'url(#clipBot)' }, hb));
    const ht = el('g', { id: 'halfTop', class: 'half' }, svg);
    const htIn = el('g', { 'clip-path': 'url(#clipTop)' }, ht);
    el('circle', { cx: 150, cy: 64, r: 9, fill: 'none', stroke: '#e0b23a', 'stroke-width': 4 }, htIn);
    el('rect', { x: 124, y: 72, width: 52, height: 22, rx: 4, fill: 'url(#bigGold)' }, htIn);
    content(htIn);
    el('polyline', { id: 'crack', points: z, filter: 'url(#crackGlow)' }, svg);
  }

  /* =====================================================================
     Открытие шаров
     ===================================================================== */
  const modal = $('#modal'), stage = $('.stage');
  let timers = [];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));

  function ballStatus(b, unlocked) {
    if (state.opened.includes(b.day)) return 'opened';
    return b.day <= unlocked ? 'ready' : 'locked';
  }
  function updateBalls() {
    const u = unlockedCount();
    balls.forEach((b) => {
      const st = ballStatus(b, u);
      b.el.classList.remove('opened', 'ready', 'locked');
      b.el.classList.add(st);
      b.title.textContent = st === 'opened' ? `Шар №${b.day} — открыт. Нажми, чтобы перечитать факт`
        : st === 'ready' ? `Шар №${b.day} — можно открыть!`
          : `Шар №${b.day} — откроется ${b.day} декабря`;
    });
    $('#progress').textContent = `🎄 Открыто ${state.opened.length}/31`;
  }

  function onBallClick(b) {
    ac();
    const u = unlockedCount();
    if (state.opened.includes(b.day) || b.day <= u) { openBall(b); return; }
    b.el.classList.remove('nope'); void b.el.getBBox(); b.el.classList.add('nope');
    setTimeout(() => b.el.classList.remove('nope'), 550);
    sfx.tick();
    const d = new Date();
    if (d.getMonth() !== 11) {
      const start = new Date(d.getFullYear(), 11, 1);
      const days = Math.ceil((start - d) / 86400000);
      toast(`🔒 Календарь начнётся 1 декабря — через ${days} ${plural(days, 'день', 'дня', 'дней')} ⏳`);
    } else {
      const left = b.day - u;
      toast(`🔒 Шар №${b.day} откроется ${b.day} декабря — ещё ${left} ${plural(left, 'день', 'дня', 'дней')} ⏳`);
    }
  }

  function openBall(b) {
    timers.forEach(clearTimeout); timers = [];
    const already = state.opened.includes(b.day);
    const fi = ORDER[b.day - 1], fact = FACTS[fi];
    const c = BALL_COLORS[b.ci];
    c.forEach((col, i) => document.getElementById('bs' + i).setAttribute('stop-color', col));
    document.querySelectorAll('.bigNum').forEach((t) => (t.textContent = b.day));
    $('#noteDay').textContent = `${b.day} декабря`;
    $('#noteBall').textContent = `Шар №${b.day}`;
    $('#noteEmoji').textContent = fact.e;
    $('#noteText').textContent = fact.t;
    $('#noteMeta').textContent = `Факт №${fi + 1} из ${FACTS.length} · твой личный набор #${SEED_TAG}`;
    modal.dataset.day = b.day;

    if (!already) {
      state.opened.push(b.day);
      state.opened.sort((a, z) => a - z);
      save(); updateBalls(); updateGreeting();
    }

    stage.className = 'stage';
    modal.classList.add('show');
    void modal.offsetWidth;
    modal.classList.add('visible');
    later(() => stage.classList.add('in'), 30);
    const tSplit = already ? 650 : 1850;
    if (!already) later(() => stage.classList.add('shake'), 820);
    later(() => { stage.classList.add('split'); burst(c[1]); sfx.pop(); }, tSplit);
    later(() => { stage.classList.add('reveal'); sfx.chime(); $('#noteClose').focus({ preventScroll: true }); }, tSplit + 300);
    if (!already && state.opened.length === 31) {
      later(() => { fireworks(9000); toast('🎉 Ты открыл все 31 шар! С наступающим Новым годом!', 5000); }, tSplit + 1500);
    }
  }

  function closeModal() {
    if (!modal.classList.contains('show')) return;
    timers.forEach(clearTimeout); timers = [];
    modal.classList.remove('visible');
    stage.classList.remove('reveal');
    setTimeout(() => { if (!modal.classList.contains('visible')) { modal.classList.remove('show'); stage.className = 'stage'; } }, 420);
  }

  function burst(color) {
    const box = $('.burst');
    box.innerHTML = '';
    const cols = ['#ffe27a', '#ffffff', color, '#ff8ad1', '#8ad8ff', '#a6ff8a'];
    for (let i = 0; i < 54; i++) {
      const s = document.createElement('span');
      const a = Math.random() * Math.PI * 2, d = rand(100, 300);
      s.style.setProperty('--dx', (Math.cos(a) * d).toFixed(0) + 'px');
      s.style.setProperty('--dy', (Math.sin(a) * d).toFixed(0) + 'px');
      s.style.animationDelay = rand(0, 0.15).toFixed(2) + 's';
      if (i % 4 === 0) {
        s.className = 'st'; s.textContent = i % 8 ? '✦' : '❄';
        s.style.color = cols[i % cols.length];
      } else {
        const sz = rand(4, 11).toFixed(0) + 'px';
        s.style.width = sz; s.style.height = sz;
        s.style.background = cols[i % cols.length];
        s.style.boxShadow = `0 0 8px ${cols[i % cols.length]}`;
      }
      box.appendChild(s);
    }
  }

  $('#noteClose').addEventListener('click', closeModal);
  $('.modal-bg').addEventListener('click', closeModal);
  $('#noteShare').addEventListener('click', async () => {
    const day = modal.dataset.day, fact = FACTS[ORDER[day - 1]];
    const text = `🎄 Мой новогодний факт на ${day} декабря:\n${fact.e} ${fact.t}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Новогодний календарь', text, url: location.href.split('?')[0] });
      else { await navigator.clipboard.writeText(text + '\n' + location.href.split('?')[0]); toast('📋 Факт скопирован — отправь его друзьям!'); }
    } catch (e) { /* пользователь отменил */ }
  });

  /* =====================================================================
     Время суток
     ===================================================================== */
  const MODES = ['morning', 'day', 'evening', 'night'];
  const MODE_LABEL = { auto: '🕰️ Авто', morning: '🌅 Утро', day: '☀️ День', evening: '🌆 Вечер', night: '🌙 Ночь' };
  const GREET = { morning: 'Доброе утро', day: 'Добрый день', evening: 'Добрый вечер', night: 'Доброй ночи' };
  let currentMode = null;
  function autoMode(d = new Date()) {
    const h = d.getHours();
    if (h >= 5 && h < 11) return 'morning';
    if (h >= 11 && h < 17) return 'day';
    if (h >= 17 && h < 22) return 'evening';
    return 'night';
  }
  function applyMode() {
    const m = state.mode === 'auto' ? autoMode() : state.mode;
    if (m !== currentMode) {
      document.body.classList.remove(...MODES);
      document.body.classList.add(m);
      currentMode = m;
      updateGreeting();
    }
    $('#btnTime').title = `Время суток: ${MODE_LABEL[m]}${state.mode === 'auto' ? ' (авто)' : ''}`;
  }
  function updateGreeting() {
    const d = new Date(), m = d.getMonth();
    const g = GREET[currentMode || autoMode()];
    let s;
    if (PREVIEW) s = `${g}! Предпросмотр: можно открыть любой шар 🎁`;
    else if (m === 11) {
      const day = d.getDate();
      s = state.opened.includes(day)
        ? `${g}! Шар на ${day} декабря уже открыт ✨ Приходи завтра за новым фактом`
        : `${g}! Сегодня ${day} декабря — найди и открой шар №${day} 🎁`;
    } else if (m === 0) s = `${g}! С Новым годом! 🎉 Все шары открыты — перечитывай факты`;
    else s = `${g}! Календарь откроется 1 декабря ❄️`;
    $('#greeting').textContent = s;
  }

  /* =====================================================================
     Обратный отсчёт до Нового года
     ===================================================================== */
  let celebrated = false;
  function updateCountdown() {
    const d = new Date();
    if (d.getMonth() === 0 && d.getDate() <= 14) {
      $('#countdown').textContent = '🎉 С Новым годом!';
      return;
    }
    const target = new Date(d.getFullYear() + 1, 0, 1);
    const diff = target - d;
    if (diff <= 1000 && !celebrated) {
      celebrated = true; fireworks(20000); toast('🎆 С НОВЫМ ГОДОМ! 🎆', 8000);
    }
    const s = Math.max(0, Math.floor(diff / 1000));
    const dd = Math.floor(s / 86400), hh = Math.floor(s / 3600) % 24, mm = Math.floor(s / 60) % 60, ss = s % 60;
    const p = (n) => String(n).padStart(2, '0');
    $('#countdown').textContent = `🎆 До Нового года: ${dd} ${plural(dd, 'день', 'дня', 'дней')} ${p(hh)}:${p(mm)}:${p(ss)}`;
  }

  /* =====================================================================
     Гирлянда
     ===================================================================== */
  const LIGHT_MODES = [['twinkle', '✨ Мерцание'], ['chase', '🏃 Бегущие огни'], ['rainbow', '🌈 Радуга'], ['warm', '🕯️ Тёплый свет'], ['pulse', '💓 Волна']];
  let lightIdx = 0, lastManualLights = -1e9;
  function setLights(i) {
    lightIdx = (i + LIGHT_MODES.length) % LIGHT_MODES.length;
    $('#lights').setAttribute('class', LIGHT_MODES[lightIdx][0]);
    $('#btnLights').title = 'Гирлянда: ' + LIGHT_MODES[lightIdx][1];
  }
  function nextLights(manual) {
    setLights(lightIdx + 1);
    if (manual) { lastManualLights = performance.now(); toast('Гирлянда: ' + LIGHT_MODES[lightIdx][1], 1800); }
  }

  /* =====================================================================
     Ветер, снег, звёзды, салют
     ===================================================================== */
  const snowC = $('#snow'), sctx = snowC.getContext('2d');
  const starC = $('#stars'), stx = starC.getContext('2d');
  let W = 0, H = 0, DPR = 1;
  const flakes = [], streaks = [], stars = [];
  const fw = { rockets: [], parts: [], until: 0 };
  const wind = { v: 0.3, target: 0.3, gustUntil: 0 };
  let snowBoost = 1, boostUntil = 0;

  function makeSprite(size, fancy) {
    const c = document.createElement('canvas');
    c.width = c.height = size * 2;
    const x = c.getContext('2d');
    x.translate(size, size);
    if (!fancy) {
      const g = x.createRadialGradient(0, 0, 0, 0, 0, size);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,.85)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.beginPath(); x.arc(0, 0, size, 0, Math.PI * 2); x.fill();
    } else {
      x.strokeStyle = '#fff'; x.lineWidth = Math.max(1, size / 7); x.lineCap = 'round';
      x.shadowColor = 'rgba(255,255,255,.9)'; x.shadowBlur = size / 3;
      const L = size * 0.82;
      for (let i = 0; i < 6; i++) {
        x.save(); x.rotate(i * Math.PI / 3);
        x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -L);
        x.moveTo(0, -L * 0.55); x.lineTo(-L * 0.25, -L * 0.75); x.moveTo(0, -L * 0.55); x.lineTo(L * 0.25, -L * 0.75);
        x.stroke(); x.restore();
      }
    }
    return c;
  }
  const SPR_DOT = makeSprite(8, false), SPR_FLAKE = makeSprite(16, true);

  function newFlake(anyY) {
    const z = rand(0.35, 1);
    const fancy = Math.random() < 0.22;
    return {
      x: rand(-50, W + 50), y: anyY ? rand(-H, H) : rand(-60, -10), z,
      r: fancy ? rand(4, 8) * z + 2 : rand(1.2, 3.4) * z + 0.6,
      vy: 25 + z * 55 + Math.random() * 15, ph: Math.random() * 6.283, fancy,
      rot: Math.random() * 6.283, vr: rand(-1, 1)
    };
  }
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    [snowC, starC].forEach((c) => { c.width = Math.round(W * DPR); c.height = Math.round(H * DPR); });
    sctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    stx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const target = Math.round(Math.min(420, Math.max(90, (W * H) / 5200)) * 2);
    while (flakes.length < target) flakes.push(newFlake(true));
    flakes.length = target;
    stars.length = 0;
    const n = Math.round(Math.min(260, (W * H) / 5000));
    for (let i = 0; i < n; i++) stars.push({ x: Math.random() * W, y: Math.random() * H * 0.7, r: rand(0.4, 1.6), ph: Math.random() * 6.283, sp: rand(0.8, 3) });
  }

  function gust(manual) {
    const dir = Math.random() < 0.65 ? 1 : -1;
    wind.target = dir * rand(2.4, 4.6);
    wind.gustUntil = performance.now() + rand(2500, 5500);
    if (manual || Math.random() < 0.4) toast(dir > 0 ? '🌬️ Подул ветер — шары закачались!' : '🌬️ Ветер подул в другую сторону!', 2200);
    if (state.sound) {
      const a = ac(); if (!a) return;
      const len = a.sampleRate * 3, buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / len);
      const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
      f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = 0.6; g.gain.value = 0.06;
      src.buffer = buf; src.connect(f).connect(g).connect(a.destination); src.start();
    }
  }

  function fireworks(ms) { fw.until = Math.max(fw.until, performance.now() + ms); }

  let last = performance.now(), lastStars = 0, windLabel = '';
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;

    // ветер
    if (now > wind.gustUntil) wind.target = 0.25 + 0.35 * Math.sin(t * 0.13) + 0.15 * Math.sin(t * 0.37);
    wind.v += (wind.target - wind.v) * Math.min(1, dt * 1.3);
    if (now > boostUntil) snowBoost += (1 - snowBoost) * Math.min(1, dt * 0.5);
    const aw = Math.abs(wind.v);
    const wl = aw < 0.8 ? '🌬️ Ветер: лёгкий' : aw < 2 ? '🌬️ Ветер: ветрено' : '🌬️ Ветер: сильный порыв!';
    if (wl !== windLabel) { windLabel = wl; const c = $('#windChip'); c.textContent = wl; c.classList.toggle('gusty', aw >= 2); }

    // качание шаров и украшений
    for (const b of balls) {
      const a = -wind.v * 4 + Math.sin(t * b.f + b.ph) * (1.8 + aw * 3.4) + Math.sin(t * b.f * 2.3 + b.ph) * aw * 0.8;
      b.el.setAttribute('transform', `translate(${f1(b.x)},${f1(b.y)}) rotate(${a.toFixed(2)} 0 ${f1(b.ay)})`);
    }
    for (const s of swingers) {
      const a = s.base - wind.v * 3 * s.amp + Math.sin(t * 1.5 + s.ph) * (1.5 + aw * 2.5) * s.amp;
      s.el.setAttribute('transform', `translate(${f1(s.x)},${f1(s.y)}) rotate(${a.toFixed(2)})`);
    }

    // снег
    sctx.clearRect(0, 0, W, H);
    const active = Math.round(flakes.length / 2 * snowBoost);
    for (let i = 0; i < active; i++) {
      const f = flakes[i];
      f.y += f.vy * dt * (0.9 + snowBoost * 0.1);
      f.x += (Math.sin(t * 0.9 + f.ph) * 14 * f.z + wind.v * 70 * f.z) * dt;
      f.rot += f.vr * dt * (1 + aw);
      if (f.y > H + 12) { Object.assign(f, newFlake(false)); }
      if (f.x > W + 60) f.x = -50; else if (f.x < -60) f.x = W + 50;
      sctx.globalAlpha = 0.35 + f.z * 0.6;
      if (f.fancy) {
        sctx.save(); sctx.translate(f.x, f.y); sctx.rotate(f.rot);
        sctx.drawImage(SPR_FLAKE, -f.r, -f.r, f.r * 2, f.r * 2); sctx.restore();
      } else sctx.drawImage(SPR_DOT, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
    }
    sctx.globalAlpha = 1;

    // полосы ветра
    if (aw > 1.3 && Math.random() < dt * 14) {
      streaks.push({ x: wind.v > 0 ? rand(-200, W * 0.6) : rand(W * 0.4, W + 200), y: rand(H * 0.05, H * 0.9), len: rand(80, 220), life: 1 });
    }
    sctx.lineCap = 'round';
    for (let i = streaks.length - 1; i >= 0; i--) {
      const s = streaks[i];
      s.x += wind.v * 380 * dt; s.life -= dt * 0.9;
      if (s.life <= 0) { streaks.splice(i, 1); continue; }
      const dir = Math.sign(wind.v) || 1;
      const g = sctx.createLinearGradient(s.x - dir * s.len, s.y, s.x, s.y);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, `rgba(255,255,255,${(0.35 * Math.sin(s.life * Math.PI)).toFixed(3)})`);
      sctx.strokeStyle = g; sctx.lineWidth = 1.4;
      sctx.beginPath(); sctx.moveTo(s.x - dir * s.len, s.y); sctx.quadraticCurveTo(s.x - dir * s.len / 2, s.y - 6, s.x, s.y); sctx.stroke();
    }

    // салют
    if (now < fw.until && Math.random() < dt * 2.4) {
      const g = 320, h = H * rand(0.55, 0.85);
      fw.rockets.push({ x: rand(0.1, 0.9) * W, y: H, vx: rand(-25, 25), vy: -Math.sqrt(2 * g * h), hue: Math.floor(rand(0, 360)) });
    }
    if (fw.rockets.length || fw.parts.length) {
      sctx.globalCompositeOperation = 'lighter';
      for (let i = fw.rockets.length - 1; i >= 0; i--) {
        const r = fw.rockets[i];
        r.x += r.vx * dt; r.y += r.vy * dt; r.vy += 320 * dt;
        sctx.fillStyle = `hsl(${r.hue},100%,80%)`;
        sctx.beginPath(); sctx.arc(r.x, r.y, 2.2, 0, Math.PI * 2); sctx.fill();
        if (r.vy >= -20) {
          fw.rockets.splice(i, 1);
          const n = 70 + Math.floor(Math.random() * 40);
          for (let k = 0; k < n; k++) {
            const a = Math.random() * Math.PI * 2, sp = rand(50, 230);
            fw.parts.push({ x: r.x, y: r.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(1.1, 2), max: 2, hue: r.hue + rand(-25, 25) });
          }
        }
      }
      for (let i = fw.parts.length - 1; i >= 0; i--) {
        const p = fw.parts[i];
        p.vx *= 1 - dt * 1.2; p.vy *= 1 - dt * 1.2; p.vy += 70 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
        if (p.life <= 0) { fw.parts.splice(i, 1); continue; }
        sctx.fillStyle = `hsla(${p.hue},100%,65%,${Math.min(1, p.life).toFixed(2)})`;
        sctx.beginPath(); sctx.arc(p.x, p.y, 1.9, 0, Math.PI * 2); sctx.fill();
      }
      sctx.globalCompositeOperation = 'source-over';
    }

    // звёзды (только вечером и ночью)
    if ((currentMode === 'night' || currentMode === 'evening') && now - lastStars > 50) {
      lastStars = now;
      stx.clearRect(0, 0, W, H);
      stx.fillStyle = '#fff';
      for (const s of stars) {
        stx.globalAlpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * s.sp + s.ph));
        stx.beginPath(); stx.arc(s.x, s.y, s.r, 0, Math.PI * 2); stx.fill();
      }
      stx.globalAlpha = 1;
    }

    requestAnimationFrame(frame);
  }

  /* =====================================================================
     События
     ===================================================================== */
  function shootingStar() {
    const s = document.createElement('div');
    s.className = 'shoot';
    const ang = rand(15, 35), dist = rand(260, 420);
    s.style.left = rand(5, 70) + 'vw';
    s.style.top = rand(3, 30) + 'vh';
    s.style.setProperty('--ang', ang + 'deg');
    s.style.setProperty('--dx', (Math.cos(ang * Math.PI / 180) * dist).toFixed(0) + 'px');
    s.style.setProperty('--dy', (Math.sin(ang * Math.PI / 180) * dist).toFixed(0) + 'px');
    $('#sky').appendChild(s);
    setTimeout(() => s.remove(), 1500);
  }
  function sleigh() {
    if (document.hidden) return;
    const s = $('#sleigh');
    s.classList.remove('fly'); void s.offsetWidth;
    s.style.top = rand(6, 20) + 'vh';
    s.classList.add('fly');
  }
  function blizzard() {
    if (document.hidden) return;
    snowBoost = 2; boostUntil = performance.now() + 15000;
    toast('❄️ Начался снегопад!', 2500);
    setTimeout(() => gust(false), 1500);
  }
  function every(minS, maxS, fn, firstS) {
    const go = () => { try { fn(); } catch (e) { console.error(e); } setTimeout(go, rand(minS, maxS) * 1000); };
    setTimeout(go, (firstS !== undefined ? firstS : rand(minS, maxS)) * 1000);
  }

  /* =====================================================================
     Кнопки
     ===================================================================== */
  function updateSoundBtn() { $('#btnSound').textContent = state.sound ? '🔔' : '🔕'; $('#btnSound').title = state.sound ? 'Звук включён' : 'Звук выключен'; }
  $('#btnTime').addEventListener('click', () => {
    const order = ['auto', ...MODES];
    state.mode = order[(order.indexOf(state.mode) + 1) % order.length];
    save(); applyMode();
    toast('Время суток: ' + (state.mode === 'auto' ? `${MODE_LABEL.auto} (сейчас ${MODE_LABEL[currentMode]})` : MODE_LABEL[state.mode]), 2000);
  });
  $('#btnLights').addEventListener('click', () => { nextLights(true); sfx.jingle(); });
  $('#btnWind').addEventListener('click', () => { ac(); gust(true); });
  $('#btnSound').addEventListener('click', () => { state.sound = !state.sound; save(); updateSoundBtn(); if (state.sound) sfx.jingle(); });
  const help = $('#help');
  $('#btnHelp').addEventListener('click', () => { help.hidden = !help.hidden; });
  $('#helpClose').addEventListener('click', () => { help.hidden = true; });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeModal(); help.hidden = true; }
  });

  /* =====================================================================
     Запуск
     ===================================================================== */
  buildForest();
  buildTree();
  buildBigBall();
  resize();
  window.addEventListener('resize', resize);
  applyMode();
  setLights(0);
  updateBalls();
  updateGreeting();
  updateSoundBtn();
  updateCountdown();
  if (PREVIEW) $('#previewBadge').hidden = false;
  setInterval(updateCountdown, 1000);
  setInterval(() => { applyMode(); updateBalls(); updateGreeting(); }, 30000);
  setInterval(() => { if (performance.now() - lastManualLights > 60000) nextLights(false); }, 20000);
  requestAnimationFrame(frame);

  every(10, 24, () => gust(false), 7);
  every(5, 12, () => { if (currentMode === 'night' || currentMode === 'evening') shootingStar(); }, 3);
  every(50, 95, sleigh, 14);
  every(130, 230, blizzard, 75);

  // Приветствие
  setTimeout(() => {
    const d = new Date();
    if (d.getMonth() === 0 && d.getDate() === 1) { fireworks(15000); toast('🎆 С Новым годом! 🎆', 5000); return; }
    const u = unlockedCount(d);
    const ready = balls.filter((b) => b.day <= u && !state.opened.includes(b.day));
    if (ready.length === 1) toast(`🎁 Сегодня можно открыть шар №${ready[0].day} — он светится золотым!`, 4500);
    else if (ready.length > 1) toast(`🎁 Тебя ждут неоткрытые шары: ${ready.length}. Они светятся золотым!`, 4500);
    else if (u === 0) toast('❄️ Календарь откроется 1 декабря. Загляни позже!', 4500);
  }, 1300);
})();
