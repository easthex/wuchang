/* ============================================================
 * effects.js : 粒子、刀光拖尾、飘字、预警区绘制、环境落叶
 * ============================================================ */
(function () {
  'use strict';
  const MW = window.MW;
  const { TAU, clamp, lerp, rand, randInt, choice } = MW;

  /* ---------------- 粒子系统（屏幕坐标） ---------------- */
  class Particles {
    constructor() {
      this.list = []; this.max = 700;
      // 预渲染的柔光贴图：替代昂贵的逐粒子 shadowBlur
      this.glowSprite = document.createElement('canvas');
      this.glowSprite.width = 64; this.glowSprite.height = 64;
      const gc = this.glowSprite.getContext('2d');
      const rg = gc.createRadialGradient(32, 32, 0, 32, 32, 32);
      rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.32, 'rgba(255,255,255,0.5)'); rg.addColorStop(0.7, 'rgba(255,255,255,0.12)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
      gc.fillStyle = rg; gc.fillRect(0, 0, 64, 64);
    }
    clear() { this.list.length = 0; }
    add(p) {
      if (this.list.length >= this.max) this.list.shift();
      this.list.push(Object.assign({
        x: 0, y: 0, vx: 0, vy: 0, ax: 0, ay: 0, drag: 0, grav: 0,
        life: 0.5, maxLife: 0.5, size: 3, sizeEnd: 0, color: '#fff', color2: null,
        kind: 'spark', rot: 0, vrot: 0, alpha: 1, glow: true, additive: false, shape: 'circle',
      }, p, { maxLife: p.life || 0.5 }));
    }
    update(dt) {
      const l = this.list;
      for (let i = l.length - 1; i >= 0; i--) {
        const p = l[i];
        p.life -= dt;
        if (p.life <= 0) { l.splice(i, 1); continue; }
        p.vx += p.ax * dt; p.vy += p.ay * dt;
        if (p.grav) p.vy += p.grav * dt;
        if (p.drag) { const d = Math.pow(1 - p.drag, dt * 60); p.vx *= d; p.vy *= d; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.rot += p.vrot * dt;
      }
    }
    draw(ctx) {
      const l = this.list;
      for (let i = 0; i < l.length; i++) {
        const p = l[i];
        const k = clamp(p.life / p.maxLife, 0, 1);
        const a = p.alpha * (p.fade === 'in' ? 1 - k : Math.pow(k, p.kind === 'smoke' ? 1.3 : 0.8));
        if (a <= 0.004) continue;
        const size = lerp(p.sizeEnd, p.size, k);
        ctx.save();
        ctx.globalAlpha = a;
        if (p.additive) ctx.globalCompositeOperation = 'lighter';
        // 用缓存柔光贴图代替 shadowBlur，命中特效不再拖慢帧率
        if (p.glow && this.glowSprite) {
          let gs;
          if (p.kind === 'ring') gs = size * 2.1;
          else if (p.kind === 'slash') gs = (p.radius || 24) * 2.0;
          else if (p.kind === 'feather') gs = Math.max(10, size * 4.2);
          else gs = Math.max(10, size * 5.0);
          gs = Math.min(gs, 320);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = a * (p.kind === 'ring' ? 0.28 : 0.5);
          ctx.drawImage(this.glowSprite, -gs, -gs, gs * 2, gs * 2);
          ctx.restore();
        }
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        if (p.kind === 'petal') {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(-size, 0);
          ctx.quadraticCurveTo(0, -size * 0.85, size, 0);
          ctx.quadraticCurveTo(0, size * 0.55, -size, 0);
          ctx.fill();
          if (p.color2) { ctx.fillStyle = p.color2; ctx.beginPath(); ctx.ellipse(size * 0.25, 0, size * 0.42, size * 0.12, 0, 0, TAU); ctx.fill(); }
        } else if (p.kind === 'feather') {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(-size * 1.5, 0);
          ctx.quadraticCurveTo(-size * 0.2, -size * 0.72, size * 1.6, 0);
          ctx.quadraticCurveTo(-size * 0.2, size * 0.72, -size * 1.5, 0);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = Math.max(0.7, size * 0.16);
          ctx.beginPath(); ctx.moveTo(-size * 1.4, 0); ctx.lineTo(size * 1.5, 0); ctx.stroke();
        } else if (p.kind === 'note') {
          // 琵琶琴音：八分音符
          ctx.fillStyle = p.color; ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1.2, size * 0.22); ctx.lineCap = 'round';
          ctx.beginPath(); ctx.ellipse(-size * 0.35, size * 0.55, size * 0.5, size * 0.38, -0.4, 0, TAU); ctx.fill();
          ctx.beginPath(); ctx.moveTo(size * 0.1, size * 0.45); ctx.lineTo(size * 0.1, -size * 0.75); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(size * 0.1, -size * 0.75); ctx.quadraticCurveTo(size * 0.95, -size * 0.55, size * 0.72, -size * 0.05); ctx.stroke();
        } else if (p.kind === 'streak') {
          ctx.strokeStyle = p.color; ctx.lineWidth = size; ctx.lineCap = 'round';
          const lx = -p.vx * 0.035, ly = -p.vy * 0.035;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(lx, ly); ctx.stroke();
        } else if (p.kind === 'ring') {
          ctx.strokeStyle = p.color; ctx.lineWidth = Math.max(0.6, p.size * 0.16 * k + 0.6);
          ctx.beginPath(); ctx.arc(0, 0, size, 0, TAU); ctx.stroke();
        } else if (p.kind === 'slash') {
          ctx.strokeStyle = p.color; ctx.lineWidth = size * k + 0.5; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(0, 0, p.radius || 20, p.a0 || -0.8, p.a1 || 0.8); ctx.stroke();
        } else {
          ctx.fillStyle = p.color;
          ctx.beginPath(); ctx.arc(0, 0, Math.max(0.2, size), 0, TAU); ctx.fill();
        }
        ctx.restore();
      }
    }
  }

  /* ---------------- 刀光拖尾 ---------------- */
  class Trail {
    constructor(style = 'w') {
      this.style = style;
      this.pts = [];
      this.max = 14;
      this.active = false;
    }
    clear() { this.pts.length = 0; this.active = false; }
    push(wp, life = 0.16) {
      if (!wp) return;
      this.pts.unshift({ bx: wp.bx, by: wp.by, tx: wp.tx, ty: wp.ty, life, maxLife: life });
      if (this.pts.length > this.max) this.pts.length = this.max;
      this.active = true;
    }
    update(dt) {
      for (let i = this.pts.length - 1; i >= 0; i--) {
        this.pts[i].life -= dt;
        if (this.pts[i].life <= 0) this.pts.splice(i, 1);
      }
      if (!this.pts.length) this.active = false;
    }
    draw(ctx) {
      const pts = this.pts;
      if (pts.length < 2) return;
      const isW = this.style === 'w';
      const fillA = isW ? '150,220,255' : '255,72,54';
      const fillB = isW ? '255,255,255' : '255,200,120';
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      // 整条刀光只创建一次渐变，避免每段每帧重复建渐变
      const g = ctx.createLinearGradient(pts[0].bx, pts[0].by, pts[0].tx, pts[0].ty);
      g.addColorStop(0, `rgba(${fillA},0.05)`);
      g.addColorStop(0.55, `rgba(${fillA},0.42)`);
      g.addColorStop(1, `rgba(${fillB},0.78)`);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const k = (1 - i / pts.length) * clamp(a.life / a.maxLife, 0, 1);
        if (k <= 0.01) continue;
        ctx.globalAlpha = k;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(a.bx, a.by); ctx.lineTo(a.tx, a.ty); ctx.lineTo(b.tx, b.ty); ctx.lineTo(b.bx, b.by); ctx.closePath();
        ctx.fill();
        // 外缘亮线
        ctx.globalAlpha = 1;
        ctx.strokeStyle = `rgba(${fillB},${0.7 * k})`;
        ctx.lineWidth = 1.4 + 1.8 * k;
        ctx.beginPath(); ctx.moveTo(a.tx, a.ty); ctx.lineTo(b.tx, b.ty); ctx.stroke();
      }
      ctx.restore();
    }
  }

  /* ---------------- 飘字 ---------------- */
  class FloatTexts {
    constructor() { this.list = []; }
    clear() { this.list.length = 0; }
    add(x, y, text, opt = {}) {
      this.list.push(Object.assign({
        x, y, text, life: 0.9, maxLife: 0.9, vy: -46, vx: rand(-8, 8),
        color: '#fff', stroke: 'rgba(18,10,12,0.9)', size: 22, weight: 800, scale: 1, pop: 0.22,
        font: '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif', glow: null,
      }, opt, { maxLife: opt.life || 0.9 }));
    }
    update(dt) {
      for (let i = this.list.length - 1; i >= 0; i--) {
        const f = this.list[i];
        f.life -= dt; f.x += f.vx * dt; f.y += f.vy * dt; f.vy *= Math.pow(0.94, dt * 60);
        if (f.life <= 0) this.list.splice(i, 1);
      }
    }
    draw(ctx) {
      for (const f of this.list) {
        const age = f.maxLife - f.life;
        const k = clamp(f.life / f.maxLife, 0, 1);
        const a = clamp(k * 2.2, 0, 1);
        let sc = 1;
        if (age < f.pop) sc = 1 + (1 - age / f.pop) * 0.75;
        else sc = 1;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.translate(f.x, f.y);
        ctx.scale(sc, sc);
        ctx.font = `${f.weight} ${f.size}px ${f.font}`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = f.stroke; ctx.lineWidth = Math.max(3, f.size * 0.2);
        ctx.strokeText(f.text, 0, 0);
        // 发光色作为外描边，代替昂贵的逐帧 shadowBlur
        if (f.glow) { ctx.strokeStyle = f.glow; ctx.lineWidth = Math.max(1.5, f.size * 0.09); ctx.strokeText(f.text, 0, 0); }
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, 0, 0);
        ctx.restore();
      }
    }
  }

  /* ---------------- 环境：落叶 / 余烬 ---------------- */
  class Ambient {
    constructor() {
      this.leaves = [];
      this.embers = [];
      this.windT = 0;
      for (let i = 0; i < 26; i++) this.leaves.push(this.newLeaf(true));
      for (let i = 0; i < 34; i++) this.embers.push(this.newEmber(true));
    }
    newLeaf(anywhere) {
      return {
        x: anywhere ? rand(-80, 1360) : rand(900, 1400),
        y: anywhere ? rand(-40, 760) : rand(-60, 300),
        vx: rand(-70, -24), vy: rand(18, 58),
        size: rand(3.2, 7.2), rot: rand(TAU), vrot: rand(-2.4, 2.4),
        sway: rand(0, TAU), swaySpd: rand(1.2, 2.8),
        color: choice(['#c73a2d', '#a82626', '#e0653c', '#8f1d24', '#d98a3c']),
        alpha: rand(0.5, 0.95), depth: rand(0.5, 1),
      };
    }
    newEmber(anywhere) {
      return {
        x: anywhere ? rand(100, 1180) : rand(120, 1160),
        y: anywhere ? rand(100, 720) : rand(560, 730),
        vx: rand(-18, 18), vy: rand(-70, -24), life: rand(1.5, 4.2), maxLife: 4.2,
        size: rand(1.2, 3.0), sway: rand(0, TAU), alpha: rand(0.35, 0.9),
        color: choice(['#ff7a3d', '#ffb054', '#ff4a36', '#ffd27a']),
      };
    }
    update(dt, phase) {
      this.windT += dt;
      const gust = Math.sin(this.windT * 0.4) * 18;
      for (const l of this.leaves) {
        l.x += (l.vx + gust * l.depth) * dt;
        l.y += l.vy * dt;
        l.rot += l.vrot * dt;
        l.sway += l.swaySpd * dt;
        l.x += Math.sin(l.sway) * 22 * dt;
        if (l.y > 760 || l.x < -100) Object.assign(l, this.newLeaf(false));
      }
      for (const e of this.embers) {
        e.life -= dt;
        e.x += (e.vx + Math.sin(this.windT * 2 + e.sway) * 16) * dt;
        e.y += e.vy * dt;
        if (e.life <= 0 || e.y < 70) {
          const n = this.newEmber(false);
          Object.assign(e, n, { life: rand(1.6, 3.6) });
        }
      }
    }
    drawLeaves(ctx) {
      for (const l of this.leaves) {
        ctx.save();
        ctx.globalAlpha = l.alpha;
        ctx.translate(l.x, l.y);
        ctx.rotate(l.rot);
        ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(l.sway * 1.3)));
        ctx.fillStyle = l.color;
        ctx.beginPath();
        ctx.moveTo(-l.size * 1.6, 0);
        ctx.quadraticCurveTo(-l.size * 0.2, -l.size * 0.95, l.size * 1.6, 0);
        ctx.quadraticCurveTo(-l.size * 0.2, l.size * 0.7, -l.size * 1.6, 0);
        ctx.fill();
        ctx.strokeStyle = 'rgba(60,10,14,0.5)'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(-l.size * 1.5, 0); ctx.lineTo(l.size * 1.4, 0); ctx.stroke();
        ctx.restore();
      }
    }
    drawEmbers(ctx, phase, intensity = 1) {
      const count = phase === 2 ? this.embers.length : Math.floor(this.embers.length * 0.45);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < count; i++) {
        const e = this.embers[i];
        const a = clamp(e.life / 1.2, 0, 1) * e.alpha * intensity;
        ctx.fillStyle = e.color;
        ctx.globalAlpha = a * 0.3;
        ctx.beginPath(); ctx.arc(e.x, e.y, e.size * 2.8, 0, TAU); ctx.fill();
        ctx.globalAlpha = a;
        ctx.beginPath(); ctx.arc(e.x, e.y, e.size, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
  }

  /* ============================================================
   * 地面预警区 / 弹道绘制
   * ============================================================ */
  function drawGroundHazards(ctx, game, t) {
    const hz = game.hazards;
    for (const h of hz) {
      if (h.dead || h.shape === 'projectile' || h.shape === 'fan') continue;
      if (h.shape === 'arc') drawArcTelegraph(ctx, h, game, t);
      else if (h.shape === 'circle') drawCircleTelegraph(ctx, h, t);
      else if (h.shape === 'line') drawLineTelegraph(ctx, h, t);
    }
    for (const h of hz) {
      if (h.dead || h.shape !== 'fan') continue;
      drawFanTelegraph(ctx, h, t);
    }
  }

  function drawArcTelegraph(ctx, h, game, t) {
    if (h.t > h.delay + h.activeDur) return;
    let ox = h.x, oy = h.y;
    if (h.follow && h.ownerRef) { ox = h.ownerRef.x; oy = h.ownerRef.y; }
    const sx = MW.ARENA.cx + ox, sy = MW.ARENA.cy + oy;
    const active = h.t >= h.delay;
    const k = active ? 1 : clamp(h.t / Math.max(0.001, h.delay), 0, 1);
    const a0 = h.dir - h.halfArc, a1 = h.dir + h.halfArc;
    ctx.save();
    ctx.translate(sx, sy);
    // 扇形填充
    const g = ctx.createRadialGradient(0, 0, 20, 0, 0, h.radius);
    if (active) {
      g.addColorStop(0, 'rgba(255,235,220,0.55)');
      g.addColorStop(0.45, 'rgba(255,80,60,0.45)');
      g.addColorStop(1, 'rgba(255,60,40,0.08)');
    } else {
      const pulse = 0.5 + 0.5 * Math.sin(t * 20);
      g.addColorStop(0, `rgba(255,60,40,${0.04 + k * 0.1})`);
      g.addColorStop(0.7, `rgba(255,50,35,${0.1 + k * 0.22 + pulse * 0.05})`);
      g.addColorStop(1, `rgba(255,80,50,${0.2 + k * 0.28})`);
    }
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, h.radius, a0, a1);
    ctx.closePath();
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = active ? 'rgba(255,240,220,0.95)' : `rgba(255,110,80,${0.45 + k * 0.45})`;
    ctx.lineWidth = active ? 3 : 2;
    ctx.beginPath(); ctx.arc(0, 0, h.radius, a0, a1); ctx.stroke();
    ctx.strokeStyle = active ? 'rgba(255,160,120,0.9)' : `rgba(255,90,60,${0.3 + k * 0.4})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a0) * h.radius, Math.sin(a0) * h.radius); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a1) * h.radius, Math.sin(a1) * h.radius); ctx.stroke();
    // 内侧收缩弧
    if (!active) {
      ctx.strokeStyle = `rgba(255,200,160,${0.3 + k * 0.35})`; ctx.lineWidth = 1.2;
      ctx.setLineDash([8, 7]); ctx.lineDashOffset = -t * 40;
      ctx.beginPath(); ctx.arc(0, 0, h.radius * (1.15 - k * 0.2), a0 + 0.05, a1 - 0.05); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  function drawCircleTelegraph(ctx, h, t) {
    if (h.t > h.delay + h.activeDur) return;
    const sx = MW.ARENA.cx + h.x, sy = MW.ARENA.cy + h.y;
    const active = h.t >= h.delay;
    const k = active ? 1 : clamp(h.t / Math.max(0.001, h.delay), 0, 1);
    ctx.save();
    ctx.translate(sx, sy);
    // 中心范围
    const g = ctx.createRadialGradient(0, 0, h.radius * 0.1, 0, 0, h.radius);
    if (active) {
      g.addColorStop(0, 'rgba(255,240,220,0.7)'); g.addColorStop(0.5, 'rgba(255,90,60,0.55)'); g.addColorStop(1, 'rgba(255,60,40,0.12)');
    } else {
      g.addColorStop(0, `rgba(255,70,40,${0.05 + k * 0.14})`);
      g.addColorStop(0.7, `rgba(255,55,35,${0.1 + k * 0.2})`);
      g.addColorStop(1, `rgba(255,70,45,${0.22 + k * 0.3})`);
    }
    ctx.beginPath(); ctx.arc(0, 0, h.radius, 0, TAU); ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = active ? 'rgba(255,245,225,0.95)' : `rgba(255,120,85,${0.55 + k * 0.4})`;
    ctx.lineWidth = active ? 3.5 : 2.2;
    ctx.beginPath(); ctx.arc(0, 0, h.radius, 0, TAU); ctx.stroke();
    if (!active) {
      // 收缩内环
      ctx.strokeStyle = `rgba(255,215,170,${0.55 + 0.3 * Math.sin(t * 16)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, h.radius * (1 - k * 0.92), 0, TAU); ctx.stroke();
      // 旋转符纹
      ctx.strokeStyle = 'rgba(255,170,120,0.55)'; ctx.lineWidth = 1.4;
      const n = h.rune ? 8 : 4;
      ctx.save(); ctx.rotate(t * (h.rune ? 0.7 : 1.4));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * h.radius * 0.72, Math.sin(a) * h.radius * 0.72);
        ctx.lineTo(Math.cos(a + 0.2) * h.radius * 0.9, Math.sin(a + 0.2) * h.radius * 0.9);
        ctx.stroke();
      }
      ctx.restore();
      if (h.sword) {
        // 天降剑影预警：中心竖剑
        ctx.strokeStyle = `rgba(255,220,190,${0.35 + k * 0.5})`; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, -h.radius * 0.55); ctx.lineTo(0, h.radius * 0.55); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-6, h.radius * 0.3); ctx.lineTo(6, h.radius * 0.3); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, h.radius * 0.55); ctx.lineTo(-4, h.radius * 0.38); ctx.moveTo(0, h.radius * 0.55); ctx.lineTo(4, h.radius * 0.38); ctx.stroke();
      }
      if (h.rune) {
        ctx.strokeStyle = 'rgba(255,90,65,0.5)'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(0, 0, h.radius * 0.55, 0, TAU); ctx.stroke();
        ctx.save(); ctx.rotate(-t * 0.9);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU;
          ctx.beginPath(); ctx.moveTo(Math.cos(a) * h.radius * 0.55, Math.sin(a) * h.radius * 0.55); ctx.lineTo(Math.cos(a) * h.radius * 0.82, Math.sin(a) * h.radius * 0.82); ctx.stroke();
        }
        ctx.restore();
      }
    } else {
      // 命中闪光
      const kk = clamp((h.t - h.delay) / Math.max(0.001, h.activeDur), 0, 1);
      ctx.strokeStyle = `rgba(255,255,240,${0.9 * (1 - kk)})`; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(0, 0, h.radius * (0.9 + kk * 0.25), 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }

  function drawLineTelegraph(ctx, h, t) {
    if (h.t > h.delay + h.activeDur) return;
    const sx = MW.ARENA.cx + h.x, sy = MW.ARENA.cy + h.y;
    const active = h.t >= h.delay;
    const k = active ? 1 : clamp(h.t / Math.max(0.001, h.delay), 0, 1);
    const len = h.length, w = h.width;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(h.dir);
    const g = ctx.createLinearGradient(0, 0, len, 0);
    if (active) {
      g.addColorStop(0, 'rgba(255,245,230,0.75)'); g.addColorStop(0.6, 'rgba(255,90,60,0.6)'); g.addColorStop(1, 'rgba(255,60,40,0.15)');
    } else {
      g.addColorStop(0, `rgba(255,60,40,${0.12 + k * 0.2})`);
      g.addColorStop(0.75, `rgba(255,55,35,${0.14 + k * 0.26})`);
      g.addColorStop(1, `rgba(255,90,50,${0.3 + k * 0.3})`);
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -w / 2); ctx.lineTo(len - w * 0.8, -w / 2); ctx.lineTo(len, 0); ctx.lineTo(len - w * 0.8, w / 2); ctx.lineTo(0, w / 2); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = active ? 'rgba(255,245,225,0.95)' : `rgba(255,115,80,${0.5 + k * 0.4})`;
    ctx.lineWidth = active ? 3 : 2;
    ctx.beginPath(); ctx.moveTo(0, -w / 2); ctx.lineTo(len - w * 0.8, -w / 2); ctx.lineTo(len, 0); ctx.lineTo(len - w * 0.8, w / 2); ctx.lineTo(0, w / 2); ctx.stroke();
    if (!active) {
      // 流动箭头
      ctx.strokeStyle = `rgba(255,210,170,${0.35 + k * 0.4})`; ctx.lineWidth = 2;
      ctx.setLineDash([14, 18]); ctx.lineDashOffset = -t * 180;
      ctx.beginPath(); ctx.moveTo(w * 0.6, 0); ctx.lineTo(len - w * 1.2, 0); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(0, 0, 8 + 4 * Math.sin(t * 18), 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }

  function drawFanTelegraph(ctx, h, t) {
    if (h.t > h.delay + 0.15) return;
    const sx = MW.ARENA.cx + h.x, sy = MW.ARENA.cy + h.y;
    const k = clamp(h.t / Math.max(0.001, h.delay), 0, 1);
    const alpha = h.t < h.delay ? 0.16 + 0.26 * k + 0.06 * Math.sin(t * 16) : 0.5 * (1 - (h.t - h.delay) / 0.15);
    ctx.save();
    ctx.translate(sx, sy);
    for (const ang of h.angles) {
      ctx.save(); ctx.rotate(ang);
      const g = ctx.createLinearGradient(0, 0, h.length, 0);
      g.addColorStop(0, `rgba(255,80,55,${alpha})`); g.addColorStop(1, 'rgba(255,60,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(10, -8); ctx.lineTo(h.length, -26); ctx.lineTo(h.length, 26); ctx.lineTo(10, 8); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = `rgba(255,150,110,${alpha * 1.5})`; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(h.length, 0); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawProjectile(ctx, h, t) {
    const sx = MW.ARENA.cx + h.x, sy = MW.ARENA.cy + h.y;
    ctx.save();
    // 地面投影
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = '#20080a';
    ctx.beginPath(); ctx.ellipse(sx, MW.ARENA.cy + h.y + 4, 22, 7, 0, 0, TAU); ctx.fill();
    ctx.restore();

    ctx.translate(sx, sy);
    ctx.rotate(h.dir);
    ctx.globalCompositeOperation = 'lighter';
    // 外焰（径向柔光代替 shadowBlur）
    const halo = ctx.createRadialGradient(-4, 0, 2, -4, 0, 52);
    halo.addColorStop(0, 'rgba(255,110,60,0.55)'); halo.addColorStop(0.5, 'rgba(255,70,45,0.22)'); halo.addColorStop(1, 'rgba(255,50,30,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(-4, 0, 52, 0, TAU); ctx.fill();
    const g = ctx.createLinearGradient(-26, 0, 24, 0);
    g.addColorStop(0, 'rgba(255,60,40,0.1)'); g.addColorStop(0.45, 'rgba(255,80,50,0.85)'); g.addColorStop(1, 'rgba(255,235,200,0.98)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(24, 0);
    ctx.quadraticCurveTo(4, -27, -25, -16);
    ctx.quadraticCurveTo(-8, 0, -25, 16);
    ctx.quadraticCurveTo(4, 27, 24, 0);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,235,205,0.95)'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(22, 0); ctx.quadraticCurveTo(2, -23, -21, -14); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(22, 0); ctx.quadraticCurveTo(2, 23, -21, 14); ctx.stroke();
    // 内芯
    ctx.strokeStyle = 'rgba(255,255,240,0.9)'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-14, 0); ctx.quadraticCurveTo(2, -7, 16, 0); ctx.quadraticCurveTo(2, 7, -14, 0); ctx.stroke();
    // 拖尾粒子线
    ctx.strokeStyle = 'rgba(255,110,70,0.5)'; ctx.lineWidth = 1.6;
    for (const off of [-12, 0, 12]) {
      ctx.beginPath(); ctx.moveTo(-20, off * 0.7);
      ctx.quadraticCurveTo(-42, off * 1.1 + Math.sin(t * 24 + off) * 5, -66 - Math.abs(off), off * 0.5 + Math.cos(t * 18 + off) * 6); ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------- 小美火球 ---------------- */
  function drawFireball(ctx, h, t) {
    const sx = MW.ARENA.cx + h.x, sy = MW.ARENA.cy + h.y;
    ctx.save();
    // 地面投影
    ctx.save(); ctx.globalAlpha = 0.3; ctx.fillStyle = '#20080a';
    ctx.beginPath(); ctx.ellipse(sx, sy + 4, 20, 7, 0, 0, TAU); ctx.fill(); ctx.restore();
    ctx.translate(sx, sy);
    ctx.rotate(h.dir);
    ctx.globalCompositeOperation = 'lighter';
    // 外焰光晕
    const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, 46);
    halo.addColorStop(0, 'rgba(255,180,90,0.75)'); halo.addColorStop(0.45, 'rgba(255,110,60,0.34)'); halo.addColorStop(1, 'rgba(255,70,40,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(0, 0, 46, 0, TAU); ctx.fill();
    // 尾焰
    const fl = Math.sin(t * 30) * 3;
    const tail = ctx.createLinearGradient(-52, 0, 6, 0);
    tail.addColorStop(0, 'rgba(255,60,40,0)'); tail.addColorStop(0.55, 'rgba(255,110,55,0.6)'); tail.addColorStop(1, 'rgba(255,210,130,0.9)');
    ctx.fillStyle = tail;
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.quadraticCurveTo(-10, -17, -48 - fl, -8);
    ctx.quadraticCurveTo(-26, 0, -48 - fl, 8);
    ctx.quadraticCurveTo(-10, 17, 8, 0);
    ctx.closePath(); ctx.fill();
    // 火球本体
    const core = ctx.createRadialGradient(2, 0, 1, 2, 0, 20);
    core.addColorStop(0, 'rgba(255,255,235,1)'); core.addColorStop(0.4, 'rgba(255,220,130,0.95)'); core.addColorStop(0.8, 'rgba(255,120,60,0.8)'); core.addColorStop(1, 'rgba(255,70,40,0)');
    ctx.fillStyle = core; ctx.beginPath(); ctx.arc(2, 0, 20, 0, TAU); ctx.fill();
    // 内焰
    ctx.strokeStyle = 'rgba(255,250,220,0.9)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-4, 0); ctx.quadraticCurveTo(4, -6, 12, 0); ctx.quadraticCurveTo(4, 6, -4, 0); ctx.stroke();
    // 飞溅火星
    ctx.strokeStyle = 'rgba(255,160,90,0.6)'; ctx.lineWidth = 1.4;
    for (const off of [-10, 8]) {
      ctx.beginPath(); ctx.moveTo(-16, off * 0.6);
      ctx.quadraticCurveTo(-34, off + Math.sin(t * 26 + off) * 5, -52 - Math.abs(off), off * 0.5 + Math.cos(t * 20 + off) * 6); ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------- 赤羽旋风（暴走跟踪旋风） ---------------- */
  function drawTornado(ctx, h, t) {
    const sx = MW.ARENA.cx + h.x, sy = MW.ARENA.cy + h.y;
    const fade = Math.min(1, h.life / 0.7, h.t / 0.2);
    const H = 76;
    ctx.save();
    // 地面阴影
    ctx.save(); ctx.globalAlpha = 0.32; ctx.fillStyle = '#1a0608';
    ctx.beginPath(); ctx.ellipse(sx, sy + 4, h.radius * 1.15, h.radius * 0.42, 0, 0, TAU); ctx.fill(); ctx.restore();
    // 地面旋转风阵
    ctx.save(); ctx.translate(sx, sy); ctx.scale(1, 0.42);
    ctx.globalAlpha *= fade;
    ctx.strokeStyle = 'rgba(255,90,70,0.6)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, h.radius * 1.15, t * 5, t * 5 + 1.5); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, h.radius * 1.15, t * 5 + Math.PI, t * 5 + Math.PI + 1.5); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,200,170,0.45)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, h.radius * 0.7, -t * 7, -t * 7 + 1.1); ctx.stroke();
    ctx.restore();
    // 旋风柱
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha *= fade;
    const g = ctx.createRadialGradient(sx, sy - H * 0.45, 4, sx, sy - H * 0.45, H * 0.95);
    g.addColorStop(0, 'rgba(255,110,80,0.4)'); g.addColorStop(0.55, 'rgba(200,50,50,0.16)'); g.addColorStop(1, 'rgba(150,20,30,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy - H * 0.45, H * 0.95, 0, TAU); ctx.fill();
    // 螺旋风带（自下而上收窄）
    for (let i = 0; i < 5; i++) {
      const k = i / 4;
      const yy = sy - k * H;
      const rx = h.radius * (1.18 - k * 0.62);
      const ry = rx * 0.34;
      const rot = t * (7 + k * 4) + i * 1.3;
      ctx.strokeStyle = i % 2 ? 'rgba(255,226,206,0.85)' : 'rgba(255,92,72,0.82)';
      ctx.lineWidth = 3.4 - k * 1.4;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.ellipse(sx, yy, rx, ry, 0, rot, rot + Math.PI * 1.25); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(sx, yy, rx * 0.8, ry * 0.8, 0, rot + Math.PI, rot + Math.PI * 1.9); ctx.stroke();
    }
    // 中心风眼
    ctx.strokeStyle = 'rgba(255,255,240,0.85)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i <= 18; i++) {
      const k = i / 18;
      const a = t * 10 + k * 7;
      const r = h.radius * 0.5 * (1 - k * 0.5);
      const px = sx + Math.cos(a) * r, py = sy - k * H * 0.95 + Math.sin(a) * r * 0.28;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
    ctx.restore();
  }

  MW.Particles = Particles; MW.Trail = Trail; MW.FloatTexts = FloatTexts; MW.Ambient = Ambient;
  MW.fx = { drawGroundHazards, drawProjectile, drawFireball, drawTornado, drawArcTelegraph, drawCircleTelegraph, drawLineTelegraph, drawFanTelegraph };
})();
