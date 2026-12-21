/* ============================================================
 * 明末：渊虚之羽 — 无常 VS 红岚
 * utils.js : 数学、输入、通用工具
 * ============================================================ */
(function () {
  'use strict';

  const MW = (window.MW = window.MW || {});

  const TAU = Math.PI * 2;
  const W = 1280;
  const H = 720;

  // 竞技场：世界坐标以中心为原点，x 向右、y 向下（越靠下越靠近镜头）
  const ARENA = {
    cx: 640,
    cy: 438,
    rx: 574,
    ry: 258,
    playRx: 512,
    playRy: 216,
  };

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const invLerp = (a, b, v) => clamp((v - a) / (b - a), 0, 1);
  const smooth = (t) => t * t * (3 - 2 * t);
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const easeInCubic = (t) => t * t * t;
  const easeOutQuint = (t) => 1 - Math.pow(1 - t, 5);
  const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const easeOutBack = (t) => {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };

  function angleDiff(a, b) {
    let d = (a - b) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  }
  function angleLerp(a, b, t) {
    return a + angleDiff(b, a) * t;
  }
  function turnToward(a, b, maxStep) {
    const d = angleDiff(b, a);
    if (Math.abs(d) <= maxStep) return b;
    return a + Math.sign(d) * maxStep;
  }
  function dist(x1, y1, x2, y2) {
    return Math.hypot(x2 - x1, y2 - y1);
  }
  function norm(x, y) {
    const l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  }
  function rand(a = 1, b) {
    if (b === undefined) return Math.random() * a;
    return a + Math.random() * (b - a);
  }
  function randInt(a, b) { return Math.floor(rand(a, b + 1)); }
  function choice(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function chance(p) { return Math.random() < p; }
  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function ellipseClamp(obj, rx, ry) {
    const nx = obj.x / rx, ny = obj.y / ry;
    const d = Math.hypot(nx, ny);
    if (d > 1) {
      obj.x = (nx / d) * rx;
      obj.y = (ny / d) * ry;
      return true;
    }
    return false;
  }
  function worldToScreen(x, y) { return [ARENA.cx + x, ARENA.cy + y]; }

  // 命中检测：以 origin 为圆心、dir 为中线的扇形；target 带半径 tr
  function hitArc(ox, oy, dir, radius, halfArc, tx, ty, tr = 0) {
    const dx = tx - ox, dy = ty - oy;
    const d = Math.hypot(dx, dy);
    if (d > radius + tr * 0.65) return false;
    if (d < 1) return true;
    const ang = Math.atan2(dy, dx);
    const slack = Math.atan2(tr * 0.6, Math.max(d, 1));
    return Math.abs(angleDiff(ang, dir)) <= halfArc + slack;
  }
  function hitCircle(ox, oy, radius, tx, ty, tr = 0) {
    return Math.hypot(tx - ox, ty - oy) <= radius + tr * 0.55;
  }
  function hitCapsule(x1, y1, x2, y2, width, tx, ty, tr = 0) {
    const dx = x2 - x1, dy = y2 - y1;
    const l2 = dx * dx + dy * dy || 1;
    let t = ((tx - x1) * dx + (ty - y1) * dy) / l2;
    t = clamp(t, 0, 1);
    const px = x1 + dx * t, py = y1 + dy * t;
    return Math.hypot(tx - px, ty - py) <= width / 2 + tr * 0.55;
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    return String(m).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }

  /* ---------------- URL query 参数工具 ----------------
   * queryNum(keys, def, min, max)：从 location.search 读取数字参数，
   * 支持多个别名；缺失 / 非数字时回退 def，越界时夹到 [min, max]。
   */
  const QUERY = (() => {
    try { return new URLSearchParams(window.location.search || ''); } catch (e) { return new URLSearchParams(''); }
  })();
  function queryNum(keys, def, min, max) {
    if (typeof keys === 'string') keys = [keys];
    for (const k of keys) {
      if (!QUERY.has(k)) continue;
      const raw = QUERY.get(k);
      if (raw === null || raw === '') continue;
      const v = Number(raw);
      if (!Number.isFinite(v)) continue;
      return clamp(v, min, max);
    }
    return def;
  }

  /* ---------------- 输入 ---------------- */
  const GAME_KEYS = new Set([
    'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyJ', 'KeyK', 'KeyL', 'KeyU', 'KeyI', 'KeyO',
    'KeyP', 'KeyR', 'KeyM', 'KeyH', 'Escape', 'Enter', 'Space', 'ArrowUp', 'ArrowDown',
    'ArrowLeft', 'ArrowRight', 'KeyF',
  ]);

  class Input {
    constructor() {
      this.down = new Set();
      this.pressed = new Set();
      this.released = new Set();
      // 虚拟摇杆 / 虚拟按键状态
      this.virtual = new Set();
      this.vAxis = { x: 0, y: 0 };
      window.addEventListener('keydown', (e) => {
        if (GAME_KEYS.has(e.code)) e.preventDefault();
        if (e.repeat) return;
        this.down.add(e.code);
        this.pressed.add(e.code);
      });
      window.addEventListener('keyup', (e) => {
        if (GAME_KEYS.has(e.code)) e.preventDefault();
        this.down.delete(e.code);
        this.released.add(e.code);
      });
      window.addEventListener('blur', () => {
        this.down.clear();
      });
    }
    isDown(code) { return this.down.has(code) || this.virtual.has(code); }
    wasPressed(code) { return this.pressed.has(code); }
    wasReleased(code) { return this.released.has(code); }
    consume(code) {
      if (this.pressed.has(code)) { this.pressed.delete(code); return true; }
      return false;
    }
    endFrame() { this.pressed.clear(); this.released.clear(); }
    /* ---------------- 虚拟输入（触屏） ---------------- */
    pressVirtual(code) { this.virtual.add(code); this.pressed.add(code); }
    releaseVirtual(code) { this.virtual.delete(code); this.released.add(code); }
    setVirtualAxis(x, y) { this.vAxis.x = x || 0; this.vAxis.y = y || 0; }
    clearVirtual() { this.virtual.clear(); this.vAxis.x = 0; this.vAxis.y = 0; }
    moveVector() {
      let x = 0, y = 0;
      if (this.isDown('KeyA') || this.isDown('ArrowLeft')) x -= 1;
      if (this.isDown('KeyD') || this.isDown('ArrowRight')) x += 1;
      if (this.isDown('KeyW') || this.isDown('ArrowUp')) y -= 1;
      if (this.isDown('KeyS') || this.isDown('ArrowDown')) y += 1;
      x += this.vAxis.x; y += this.vAxis.y;
      const l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      return { x, y };
    }
  }

  MW.TAU = TAU; MW.W = W; MW.H = H; MW.ARENA = ARENA;
  MW.clamp = clamp; MW.lerp = lerp; MW.invLerp = invLerp; MW.smooth = smooth;
  MW.easeOutCubic = easeOutCubic; MW.easeInCubic = easeInCubic; MW.easeOutQuint = easeOutQuint;
  MW.easeInOut = easeInOut; MW.easeOutBack = easeOutBack;
  MW.angleDiff = angleDiff; MW.angleLerp = angleLerp; MW.turnToward = turnToward;
  MW.dist = dist; MW.norm = norm; MW.rand = rand; MW.randInt = randInt; MW.choice = choice;
  MW.chance = chance; MW.roundRect = roundRect; MW.ellipseClamp = ellipseClamp;
  MW.worldToScreen = worldToScreen; MW.hitArc = hitArc; MW.hitCircle = hitCircle;
  MW.hitCapsule = hitCapsule; MW.formatTime = formatTime; MW.Input = Input;
  MW.QUERY = QUERY; MW.queryNum = queryNum;

  /* ---------------- 触屏设备检测 ----------------
   * 默认根据 UA / 指针类型自动判定；可用 URL 参数强制覆盖：
   *   ?touch=1  强制启用虚拟摇杆与按键（桌面调试用）
   *   ?touch=0  强制关闭
   */
  const IS_TOUCH = (() => {
    try {
      if (QUERY.has('touch')) {
        const v = (QUERY.get('touch') || '').toLowerCase();
        if (v === '1' || v === 'true' || v === 'on' || v === 'yes' || v === '') return true;
        if (v === '0' || v === 'false' || v === 'off' || v === 'no') return false;
      }
      const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
      if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|HarmonyOS|Windows Phone/i.test(ua)) return true;
      const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      const touch = ('ontouchstart' in window) || ((typeof navigator !== 'undefined' && navigator.maxTouchPoints) || 0) > 0;
      return coarse && touch;
    } catch (e) { return false; }
  })();
  MW.IS_TOUCH = IS_TOUCH;
})();
