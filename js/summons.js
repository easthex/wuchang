/* ============================================================
 * summons.js : 红岚二阶段「琴音召灵」
 *   - 瑜夏：每隔 YUXIA_INTERVAL 秒现身抚琴，召唤小美后消散
 *           可被攻击：一击即倒地 → 场上所有小美消失 → 红岚暴走
 *   - 小美：无敌，每 XIAOMEI_FIRE_INTERVAL 秒喷火球，场上最多 XIAOMEI_MAX 只
 *   - 所有数值均可在 URL query 中临时覆盖，见下方说明
 * ============================================================ */
(function () {
  'use strict';
  const MW = window.MW;
  const { TAU, ARENA, clamp, lerp, easeOutBack, rand, chance, choice, dist, hitArc } = MW;

  /* ---------------- URL query 覆盖（不写参数时用默认值） ----------------
   * 例：index.html?yuxiaInterval=10&xiaomeiMax=5&fireInterval=3&fireDmg=14
   * 参数名不区分大小写；非法值 / 越界值自动忽略或限制到合法范围。
   *   yuxiaInterval（别名 yuxia）  瑜夏出现间隔（秒）   默认 10
   *   yuxiaAppear                 现身淡入（秒）       默认 0.55
   *   yuxiaPlay                   抚琴时长（秒）       默认 2.4
   *   yuxiaVanish                 消散淡出（秒）       默认 0.8
   *   xiaomeiMax（别名 xiaomei）   小美数量上限         默认 5（0 = 禁用召唤）
   *   fireInterval（别名 fire）    小美喷火间隔（秒）   默认 3
   *   charge                      喷火前摇（秒）       默认 0.55
   *   xiaomeiRadius               小美受击判定半径     默认 26
   *   fireSpeed                   火球速度             默认 400
   *   fireDmg                     火球伤害             默认 14
   *   fireKnock                   火球击退             默认 14
   *   fireLife                    火球存活（秒）       默认 2.6
   *   fireRadius                  火球判定半径         默认 20
   */
  const qNum = MW.queryNum;

  const YUXIA_INTERVAL = qNum(['yuxiaInterval', 'yuxia', 'yuxia_interval'], 10, 1, 600);        // 二阶段每隔多少秒瑜夏现身一次
  const YUXIA_APPEAR = qNum(['yuxiaAppear', 'yuxia_appear'], 0.55, 0, 5);                      // 现身淡入
  const YUXIA_PLAY = qNum(['yuxiaPlay', 'yuxia_play'], 2.4, 0, 30);                           // 抚琴时长（结束时召唤小美）
  const YUXIA_VANISH = qNum(['yuxiaVanish', 'yuxia_vanish'], 0.8, 0, 5);                      // 消散淡出
  const YUXIA_DOWN = qNum(['yuxiaDown', 'yuxia_down'], 1.25, 0.2, 5);                         // 被击倒后倒地消散时长
  const XIAOMEI_MAX = Math.round(qNum(['xiaomeiMax', 'xiaomei', 'xiaomei_max', 'maxXiaomei'], 5, 0, 12)); // 场上最多几只小美
  const XIAOMEI_FIRE_INTERVAL = qNum(['fireInterval', 'fire', 'fire_interval', 'xiaomeiFire'], 3, 0.2, 60); // 每几秒喷一次火球
  const XIAOMEI_CHARGE = qNum(['charge', 'fireCharge', 'xiaomeiCharge'], 0.55, 0, 5);         // 喷火前摇（鼻尖蓄光）
  const XIAOMEI_RADIUS = qNum(['xiaomeiRadius', 'xiaomei_radius'], 26, 6, 80);
  const FIREBALL_SPEED = qNum(['fireSpeed', 'fireballSpeed', 'fire_speed'], 400, 40, 2000);
  const FIREBALL_DMG = Math.round(qNum(['fireDmg', 'fireballDmg', 'fire_dmg'], 14, 0, 999));
  const FIREBALL_KNOCK = qNum(['fireKnock', 'fireballKnock', 'fire_knock'], 14, 0, 100);
  const FIREBALL_LIFE = qNum(['fireLife', 'fireballLife', 'fire_life'], 2.6, 0.2, 20);
  const FIREBALL_RADIUS = qNum(['fireRadius', 'fireballRadius', 'fire_radius'], 20, 4, 120);

  const YUXIA_SPOTS = [[-430, -62], [430, -62], [-300, -150], [300, -150], [0, -178]];
  const S = (x, y) => [ARENA.cx + x, ARENA.cy + y];

  /* ============================================================
   * 调度器：计时、生成、更新、绘制入口
   * ============================================================ */
  class SummonDirector {
    constructor(game) {
      this.game = game;
      this.reset();
    }

    reset() {
      this.timer = 0;
      this.yuxia = null;
      this.xiaomei = [];
      this.castSeq = 0;
      this.noteT = 0;
    }

    get phaseActive() {
      const b = this.game.boss;
      return this.game.phase2 && !!b && b.state !== 'dead' && b.state !== 'phaseTransition' && !b.berserk && this.game.player.state !== 'dead';
    }

    update(dt) {
      const g = this.game;

      /* ---------- 瑜夏 ---------- */
      const y = this.yuxia;
      if (y) {
        y.t += dt;
        if (y.state === 'appear') {
          y.alpha = clamp(y.t / YUXIA_APPEAR, 0, 1);
          if (y.t >= YUXIA_APPEAR) { y.state = 'play'; y.t = 0; y.alpha = 1; }
        } else if (y.state === 'play') {
          y.alpha = 1;
          this.noteT -= dt;
          if (this.noteT <= 0) { this.noteT = 0.13; this.spawnNote(y); }
          if (y.t >= YUXIA_PLAY) {
            y.state = 'vanish'; y.t = 0;
            if (!y.summoned) { y.summoned = true; this.trySummon(y); }
          }
        } else if (y.state === 'down') {
          // 被击倒：倒地一段时间后消散
          y.alpha = clamp(1 - Math.max(0, y.t - YUXIA_DOWN * 0.45) / (YUXIA_DOWN * 0.55), 0, 1);
          if (chance(0.4)) {
            const sp = S(y.x + rand(-20, 20), y.y);
            g.particles.add({
              x: sp[0], y: sp[1] - rand(4, 46), vx: rand(-18, 18), vy: -rand(14, 46),
              drag: 0.02, life: rand(0.4, 0.8), size: rand(2, 4), sizeEnd: 0,
              color: choice(['#cfe9ff', '#ffffff', '#9fd0ff']), kind: 'spark', additive: true, glow: true, glowSize: 10,
            });
          }
          if (y.t >= YUXIA_DOWN) this.yuxia = null;
        } else if (y.state === 'vanish') {
          y.alpha = clamp(1 - y.t / YUXIA_VANISH, 0, 1);
          if (chance(0.45)) {
            const sp = S(y.x + rand(-24, 24), y.y);
            g.particles.add({
              x: sp[0], y: sp[1] - rand(10, 110), vx: rand(-14, 14), vy: -rand(20, 60),
              drag: 0.02, life: rand(0.4, 0.8), size: rand(2, 4), sizeEnd: 0,
              color: choice(['#cfe9ff', '#ffffff', '#9fd0ff']), kind: 'spark', additive: true, glow: true, glowSize: 10,
            });
          }
          if (y.t >= YUXIA_VANISH) this.yuxia = null;
        }
      }

      /* ---------- 每隔 YUXIA_INTERVAL 秒一次的召唤计时（仅二阶段） ---------- */
      if (XIAOMEI_MAX > 0 && this.phaseActive && !this.game.cutscene) {
        this.timer += dt;
        if (this.timer >= YUXIA_INTERVAL && !this.yuxia) {
          this.timer -= YUXIA_INTERVAL;
          this.spawnYuxia();
        }
      }

      /* ---------- 小美 ---------- */
      for (let i = this.xiaomei.length - 1; i >= 0; i--) {
        this.updateXiaomei(this.xiaomei[i], dt);
      }
    }

    /* ---------------- 瑜夏 ---------------- */
    spawnYuxia() {
      const g = this.game, p = g.player;
      let best = YUXIA_SPOTS[0], bestScore = -Infinity;
      for (const spot of YUXIA_SPOTS) {
        let score = dist(spot[0], spot[1], p.x, p.y);
        for (const s of this.xiaomei) if (dist(spot[0], spot[1], s.ax, s.ay) < 150) score -= 220;
        if (score > bestScore) { bestScore = score; best = spot; }
      }
      this.yuxia = { x: best[0], y: best[1], state: 'appear', t: 0, alpha: 0, summoned: false, seed: rand(0, TAU) };
      this.noteT = 0.15;
      g.audio.sfx('pipa', { vol: 0.85 });
      g.moveCallout = { text: '瑜夏 · 琴音召灵', tag: '小美 · 无敌', t: 0, dur: 1.5, id: 'yuxia' };
      // 现身灵光
      const sp = S(best[0], best[1]);
      for (let i = 0; i < 16; i++) {
        const a = rand(0, TAU), r = rand(6, 42);
        g.particles.add({
          x: sp[0] + Math.cos(a) * r, y: sp[1] - rand(8, 100), vx: Math.cos(a) * rand(10, 40), vy: -rand(10, 50),
          drag: 0.04, life: rand(0.4, 0.9), size: rand(2, 4.5), sizeEnd: 0,
          color: choice(['#cfe9ff', '#ffffff', '#9fd0ff', '#ffe9c0']), kind: 'spark', additive: true, glow: true, glowSize: 12,
        });
      }
      g.ringBurst(best[0], best[1], 'rgba(170,215,255,0.85)', 2);
    }

    spawnNote(y) {
      const g = this.game, sp = S(y.x, y.y);
      g.particles.add({
        x: sp[0] + rand(-16, 24), y: sp[1] - rand(58, 96), vx: rand(-16, 22), vy: -rand(26, 48),
        drag: 0.01, life: rand(0.7, 1.1), size: rand(6, 8.5), sizeEnd: rand(4, 6),
        color: chance(0.5) ? '#cfe9ff' : '#ffe6b8', kind: 'note', additive: true, glow: true, glowSize: 10,
        rot: rand(-0.3, 0.3), vrot: rand(-0.6, 0.6), alpha: 0.95,
      });
      if (chance(0.55)) g.audio.sfx('pipaNote', { vol: 0.5 });
    }

    trySummon(y) {
      const g = this.game;
      if (this.xiaomei.length >= XIAOMEI_MAX) {
        const sp = S(y.x, y.y);
        g.floatTexts.add(sp[0], sp[1] - 150, `场上已满 · ${XIAOMEI_MAX}/${XIAOMEI_MAX}`, { color: '#cfe0f0', size: 18, life: 0.9, stroke: 'rgba(16,12,20,0.95)' });
        return;
      }
      // 在瑜夏周围找一个不与现有小美重叠的落点
      let sx = y.x, sy = y.y;
      for (let attempt = 0; attempt < 10; attempt++) {
        const a = rand(0, TAU), r = rand(58, 98);
        const obj = { x: y.x + Math.cos(a) * r, y: y.y + Math.sin(a) * r * 0.72 };
        MW.ellipseClamp(obj, ARENA.playRx - 46, ARENA.playRy - 34);
        sx = obj.x; sy = obj.y;
        let ok = true;
        for (const s of this.xiaomei) if (dist(sx, sy, s.ax, s.ay) < 86) { ok = false; break; }
        if (ok) break;
      }
      const s = {
        ax: sx, ay: sy, x: sx, y: sy, seed: rand(0, TAU), age: 0,
        spawnT: 0, spawnDur: 0.62, fireT: rand(1.4, 2.4), charging: false,
        facing: 1, flash: 0, flashCd: 0,
      };
      this.xiaomei.push(s);
      g.audio.sfx('summon', { vol: 0.9 });
      const sp = S(sx, sy);
      g.floatTexts.add(sp[0], sp[1] - 116, '小 美', { color: '#ffe1ef', size: 26, life: 1.1, glow: '#ff9ec8', stroke: 'rgba(40,16,28,0.95)', pop: 0.3 });
      g.ringBurst(sx, sy, 'rgba(255,190,225,0.9)', 2);
      for (let i = 0; i < 16; i++) {
        const a = rand(0, TAU), r = rand(4, 26);
        g.particles.add({
          x: sp[0] + Math.cos(a) * r, y: sp[1] - rand(6, 44), vx: Math.cos(a) * rand(20, 70), vy: -rand(10, 60),
          drag: 0.05, life: rand(0.4, 0.8), size: rand(5, 11), sizeEnd: rand(12, 22),
          color: chance(0.5) ? 'rgba(255,190,220,0.55)' : 'rgba(255,230,240,0.5)', kind: 'smoke', glow: false, alpha: 0.7,
        });
      }
      g.addShake(3);
    }

    /* ---------------- 小美 ---------------- */
    updateXiaomei(s, dt) {
      const g = this.game, p = g.player;
      s.age += dt;
      if (s.spawnT < s.spawnDur) s.spawnT += dt;
      if (s.flash > 0) s.flash = Math.max(0, s.flash - dt * 4);
      if (s.flashCd > 0) s.flashCd -= dt;
      // 原地缓慢盘旋
      s.x = s.ax + Math.cos(s.age * 0.7 + s.seed) * 16;
      s.y = s.ay + Math.sin(s.age * 0.9 + s.seed) * 9;
      s.facing = p.x < s.x ? -1 : 1;
      if (s.spawnT < s.spawnDur) { s.charging = false; return; }
      if (!this.phaseActive) { s.charging = false; return; }
      s.fireT -= dt;
      s.charging = s.fireT <= XIAOMEI_CHARGE;
      if (s.charging && chance(0.55)) {
        const sp = S(s.x + s.facing * 14, s.y);
        g.particles.add({
          x: sp[0] + rand(-8, 8), y: sp[1] - rand(34, 50), vx: rand(-18, 18), vy: -rand(20, 60),
          life: rand(0.25, 0.5), size: rand(2, 4), sizeEnd: 0,
          color: choice(['#ffd27a', '#ff9a4a', '#ff6a4a']), kind: 'spark', additive: true, glow: true, glowSize: 10,
        });
      }
      if (s.fireT <= 0) {
        s.fireT = XIAOMEI_FIRE_INTERVAL;
        s.charging = false;
        this.shootFireball(s);
      }
    }

    shootFireball(s) {
      const g = this.game, p = g.player;
      if (p.state === 'dead') return;
      const sx = s.x + s.facing * 16, sy = s.y - 6;
      const a = Math.atan2(p.y - sy, p.x - sx);
      g.addHazard({
        owner: 'summon', castId: 'xm' + (++this.castSeq), shape: 'projectile', style: 'fireball',
        x: sx + Math.cos(a) * 14, y: sy + Math.sin(a) * 14, dir: a, speed: FIREBALL_SPEED,
        radius: FIREBALL_RADIUS, life: FIREBALL_LIFE, delay: 0, activeDur: 999,
        dmg: FIREBALL_DMG, knock: FIREBALL_KNOCK, parryable: true, moveId: 'xiaomei',
        t: 0, hitPlayer: false, dodged: false, parried: false, dead: false, follow: false,
      });
      g.audio.sfx('fireball', { vol: 0.8 });
      const sp = S(sx, sy);
      for (let i = 0; i < 6; i++) {
        const aa = a + rand(-0.5, 0.5), v = rand(60, 180);
        g.particles.add({
          x: sp[0] + Math.cos(a) * 18, y: sp[1] - 40, vx: Math.cos(aa) * v, vy: Math.sin(aa) * v * 0.5 - rand(10, 40),
          drag: 0.06, life: rand(0.2, 0.4), size: rand(2, 4.5), sizeEnd: 0,
          color: choice(['#ffd27a', '#ff9a4a', '#ff5a3a']), kind: 'streak', additive: true, glow: true, glowSize: 12,
        });
      }
    }

    /* ---------------- 瑜夏被击倒 ---------------- */
    tryHitYuxia(x, y, facing, range, half) {
      const yy = this.yuxia;
      if (!yy || (yy.state !== 'appear' && yy.state !== 'play')) return false;
      if (yy.alpha < 0.35) return false;
      if (!hitArc(x, y, facing, range, half, yy.x, yy.y, 28)) return false;
      return this.hitYuxia();
    }

    hitYuxia() {
      const y = this.yuxia;
      if (!y || y.state === 'down' || y.state === 'vanish') return false;
      const g = this.game;
      y.state = 'down'; y.t = 0; y.alpha = 1;
      g.audio.sfx('yuxiaDown', { vol: 0.95 });
      const sp = S(y.x, y.y);
      g.floatTexts.add(sp[0], sp[1] - 150, '倒 地', { color: '#e8f4ff', size: 30, life: 1.15, glow: '#9fd0ff', stroke: 'rgba(14,20,34,0.95)', pop: 0.3 });
      g.ringBurst(y.x, y.y, 'rgba(180,220,255,0.9)', 2);
      for (let i = 0; i < 22; i++) {
        const a = rand(0, TAU), r = rand(6, 46), v = rand(40, 220);
        g.particles.add({
          x: sp[0] + Math.cos(a) * r, y: sp[1] - rand(10, 110), vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6 - rand(20, 90),
          drag: 0.04, grav: 120, life: rand(0.4, 0.9), size: rand(2, 4.5), sizeEnd: 0,
          color: choice(['#cfe9ff', '#ffffff', '#9fd0ff', '#ffe9c0']), kind: 'spark', additive: true, glow: true, glowSize: 12,
        });
      }
      // 所有小美消失（含未命中的火球）
      this.clearXiaomei(true);
      // 触发红岚暴走
      if (g.onYuxiaDown) g.onYuxiaDown();
      return true;
    }

    /* 清除场上所有小美（poof=true 时带消散特效） */
    clearXiaomei(poof) {
      const g = this.game;
      for (const s of this.xiaomei) {
        if (!poof) continue;
        const sp = S(s.x, s.y);
        g.ringBurst(s.x, s.y, 'rgba(255,190,225,0.85)', 2);
        for (let i = 0; i < 14; i++) {
          const a = rand(0, TAU), r = rand(4, 26), v = rand(30, 130);
          g.particles.add({
            x: sp[0] + Math.cos(a) * r, y: sp[1] - rand(8, 56), vx: Math.cos(a) * v, vy: -rand(20, 90),
            drag: 0.05, grav: 60, life: rand(0.4, 0.9), size: rand(3, 6), sizeEnd: 1,
            color: choice(['#ffd9e8', '#ffb8d0', '#ffffff', '#ffe2f0']), kind: 'feather', rot: rand(TAU), vrot: rand(-4, 4), additive: true, glow: true, glowSize: 10,
          });
        }
      }
      if (poof && this.xiaomei.length) g.audio.sfx('summonPop', { vol: 0.8 });
      for (const h of g.hazards) if (h.owner === 'summon') h.dead = true;
      this.xiaomei.length = 0;
    }

    /* ---------------- 玩家攻击命中无敌小美时的反馈 ---------------- */
    tryBlockFeedback(x, y, facing, range, half) {
      const g = this.game;
      for (const s of this.xiaomei) {
        if (s.flashCd > 0) continue;
        if (!hitArc(x, y, facing, range, half, s.x, s.y, XIAOMEI_RADIUS)) continue;
        s.flashCd = 0.5; s.flash = 1;
        const sp = S(s.x, s.y);
        g.floatTexts.add(sp[0] + rand(-10, 10), sp[1] - 108, '无 敌', { color: '#ffe9b8', size: 22, life: 0.7, glow: '#ffcf6a', stroke: 'rgba(30,18,10,0.95)' });
        g.hitBurst(s.x, s.y, '#ffe2a0', 6, 140, false);
        g.audio.sfx('blocked', { vol: 0.7 });
      }
    }

    /* ---------------- 蓄力瞄准线（在预警区之后绘制） ---------------- */
    drawTelegraphs(ctx) {
      const g = this.game, p = g.player;
      if (p.state === 'dead') return;
      for (const s of this.xiaomei) {
        if (!s.charging) continue;
        const sx = ARENA.cx + s.x, sy = ARENA.cy + s.y - 36;
        const px = ARENA.cx + p.x, py = ARENA.cy + p.y - 36;
        ctx.save();
        ctx.strokeStyle = `rgba(255,150,90,${0.26 + 0.18 * Math.sin(g.t * 22)})`;
        ctx.lineWidth = 2; ctx.setLineDash([10, 10]); ctx.lineDashOffset = -g.t * 90;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(px, py); ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(255,185,125,0.55)'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(px, py, 16 + 3 * Math.sin(g.t * 18), 0, TAU); ctx.stroke();
        ctx.restore();
      }
    }

    /* ---------------- 清场（Boss 死亡 / 玩家死亡 / 重开） ---------------- */
    clearAll() {
      this.clearXiaomei(false);
      this.yuxia = null;
      this.timer = 0;
    }
  }

  /* ============================================================
   * 绘制：瑜夏 / 小美（程序化矢量，与主角同一套 Q 版国风风格）
   * ============================================================ */
  /* ---------------- 瑜夏：蓝白襦裙 · 抱琵琶的琴灵 ---------------- */
  function drawYuxia(ctx, ox, oy, t, opts = {}) {
    const alpha = opts.alpha === undefined ? 1 : opts.alpha;
    if (alpha <= 0.01) return;
    const seed = opts.seed || 0;
    const play = opts.play || 0;
    const down = clamp(opts.down || 0, 0, 1);
    const sc = 0.88;
    const sway = Math.sin(t * 2.1 + seed);
    const bob = Math.sin(t * 2.7 + seed) * 2.0;

    ctx.save();
    ctx.globalAlpha *= alpha;
    // 被击倒：整个人向后倒地
    if (down > 0) {
      ctx.translate(ox, oy);
      ctx.rotate(-1.18 * down);
      ctx.translate(-ox, -oy);
    }

    // 地面灵光
    let g = ctx.createRadialGradient(ox, oy, 2, ox, oy, 46);
    g.addColorStop(0, 'rgba(150,200,255,0.34)'); g.addColorStop(0.55, 'rgba(100,150,255,0.14)'); g.addColorStop(1, 'rgba(80,120,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(ox, oy, 44, 14, 0, 0, TAU); ctx.fill();

    // 背后灵光
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    g = ctx.createRadialGradient(ox, oy - 66, 8, ox, oy - 66, 104);
    g.addColorStop(0, `rgba(180,220,255,${0.24 + 0.06 * Math.sin(t * 3 + seed)})`);
    g.addColorStop(0.55, 'rgba(120,170,255,0.1)'); g.addColorStop(1, 'rgba(90,140,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(ox, oy - 66, 84, 108, 0, 0, TAU); ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(sc, sc);
    const ink = '#1c2130';
    const outline = (w = 2.2) => { ctx.strokeStyle = ink; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; };

    // ---------- 后发（黑色长发垂到腰下） ----------
    ctx.save();
    ctx.translate(sway * 1.6, bob * 0.3);
    ctx.fillStyle = '#18161f';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 17, -108);
      ctx.quadraticCurveTo(s * 36, -78, s * (30 + sway * 3), -32);
      ctx.quadraticCurveTo(s * 24, -40, s * 19, -56);
      ctx.lineTo(s * 14, -96);
      ctx.closePath(); ctx.fill(); outline(2);
      ctx.strokeStyle = 'rgba(130,140,190,0.35)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(s * 24, -96); ctx.quadraticCurveTo(s * 31, -70, s * 28, -46); ctx.stroke();
    }
    ctx.restore();

    ctx.translate(0, bob);

    // ---------- 长裙 ----------
    const skirtG = ctx.createLinearGradient(0, -60, 0, -4);
    skirtG.addColorStop(0, '#e8f1fb'); skirtG.addColorStop(0.5, '#c2d8ee'); skirtG.addColorStop(1, '#8fb0d2');
    ctx.beginPath();
    ctx.moveTo(-17, -58);
    ctx.quadraticCurveTo(-26, -36, -34 + sway * 2, -8);
    ctx.quadraticCurveTo(-18, -3, 0, -6);
    ctx.quadraticCurveTo(18, -3, 34 + sway * 2, -8);
    ctx.quadraticCurveTo(26, -36, 17, -58);
    ctx.closePath();
    ctx.fillStyle = skirtG; ctx.fill(); outline(2.2);
    // 裙摆白纱层
    ctx.beginPath();
    ctx.moveTo(-13, -56); ctx.quadraticCurveTo(-20, -34, -25 + sway * 2, -12);
    ctx.quadraticCurveTo(-12, -8, 0, -10); ctx.quadraticCurveTo(12, -8, 25 + sway * 2, -12);
    ctx.quadraticCurveTo(20, -34, 13, -56); ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fill();
    // 深蓝镶边
    ctx.strokeStyle = '#3f5f8a'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(-33 + sway * 2, -9); ctx.quadraticCurveTo(-18, -4, 0, -7); ctx.quadraticCurveTo(18, -4, 33 + sway * 2, -9); ctx.stroke();
    // 白色花纹
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.3;
    for (const [fx, fy, fs] of [[-16, -26, 1], [12, -30, 0.9], [2, -16, 0.8]]) {
      ctx.beginPath(); ctx.arc(fx, fy, 4 * fs, 0.2, Math.PI * 1.5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(fx - 2 * fs, fy + 3 * fs); ctx.lineTo(fx - 6 * fs, fy + 8 * fs); ctx.stroke();
    }
    // 鞋
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#2a2836'; outline(1.6);
      ctx.beginPath(); ctx.ellipse(s * 10, -3, 7.5, 4.2, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e9eef8'; ctx.beginPath(); ctx.ellipse(s * 10, -4.4, 4.6, 2.0, 0, 0, TAU); ctx.fill();
    }

    // ---------- 上身 ----------
    const topG = ctx.createLinearGradient(0, -84, 0, -54);
    topG.addColorStop(0, '#f2f7fd'); topG.addColorStop(1, '#c9dcf0');
    ctx.beginPath();
    ctx.moveTo(-16, -78); ctx.quadraticCurveTo(0, -84, 16, -78);
    ctx.quadraticCurveTo(20, -66, 17, -54); ctx.lineTo(-17, -54);
    ctx.quadraticCurveTo(-20, -66, -16, -78); ctx.closePath();
    ctx.fillStyle = topG; ctx.fill(); outline(2.2);
    // 白色交领 + 蓝色领边
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(-7, -80); ctx.lineTo(0, -70); ctx.lineTo(7, -80); ctx.lineTo(2, -82); ctx.lineTo(0, -78); ctx.lineTo(-2, -82); ctx.closePath(); ctx.fill();
    outline(1.6);
    ctx.strokeStyle = '#4a6f9e'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-8, -79); ctx.lineTo(0, -69); ctx.lineTo(8, -79); ctx.stroke();
    // 腰带
    ctx.fillStyle = '#3f5f8a'; ctx.strokeStyle = ink; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.rect(-17, -58, 34, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f2d18a'; ctx.beginPath(); ctx.arc(0, -55, 3.2, 0, TAU); ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = 1.2; ctx.stroke();
    // 金项链与长命锁
    ctx.strokeStyle = '#e2b869'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-9, -79); ctx.quadraticCurveTo(0, -68, 9, -79); ctx.stroke();
    ctx.fillStyle = '#f6d98f'; ctx.strokeStyle = ink; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(0, -67, 5.2, 4.4, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff6d8'; ctx.beginPath(); ctx.arc(-1.4, -68.4, 1.4, 0, TAU); ctx.fill();

    // ---------- 宽袖 ----------
    const drawSleeve = (s, handX, handY) => {
      ctx.save();
      const shX = s * 16, shY = -78;
      const g2 = ctx.createLinearGradient(shX, shY, s * 30, -36);
      g2.addColorStop(0, '#eef5fd'); g2.addColorStop(1, '#a9c5e2');
      ctx.beginPath();
      ctx.moveTo(shX, shY);
      ctx.quadraticCurveTo(s * 30, shY + 8, s * 32, -42);
      ctx.quadraticCurveTo(s * 24, -34, s * 14, -40);
      ctx.quadraticCurveTo(s * 12, -58, shX, shY);
      ctx.closePath();
      ctx.fillStyle = g2; ctx.fill(); outline(2.1);
      ctx.strokeStyle = '#3f5f8a'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(s * 32, -43); ctx.quadraticCurveTo(s * 24, -35, s * 14, -41); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(s * 24, -58, 4, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#fbe6d8'; ctx.strokeStyle = ink; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(handX, handY, 4.4, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.restore();
    };
    drawSleeve(-1, -10, -58);

    // ---------- 琵琶 ----------
    ctx.save();
    ctx.translate(2, -58);
    ctx.rotate(0.42 + Math.sin(t * 2.2 + seed) * 0.025);
    const woodG = ctx.createLinearGradient(-16, -8, 16, 16);
    woodG.addColorStop(0, '#9a5a34'); woodG.addColorStop(0.5, '#7a4226'); woodG.addColorStop(1, '#5c2f1c');
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.bezierCurveTo(11, -14, 20, 0, 18, 12);
    ctx.bezierCurveTo(16, 24, -16, 24, -18, 12);
    ctx.bezierCurveTo(-20, 0, -11, -14, 0, -16);
    ctx.closePath();
    ctx.fillStyle = woodG; ctx.fill(); outline(2.2);
    ctx.fillStyle = 'rgba(255,210,150,0.18)';
    ctx.beginPath(); ctx.ellipse(-5, 6, 7, 12, 0.2, 0, TAU); ctx.fill();
    // 琴颈
    ctx.fillStyle = '#6b3a22'; ctx.strokeStyle = ink; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-4.2, -15); ctx.lineTo(-3.2, -52); ctx.lineTo(3.2, -52); ctx.lineTo(4.2, -15); ctx.closePath(); ctx.fill(); ctx.stroke();
    // 琴头
    ctx.fillStyle = '#7a4226';
    ctx.beginPath(); ctx.moveTo(-5, -52); ctx.lineTo(-4, -66); ctx.quadraticCurveTo(0, -70, 4, -66); ctx.lineTo(5, -52); ctx.closePath(); ctx.fill(); ctx.stroke();
    // 弦轴
    ctx.strokeStyle = '#4a2416'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    for (const [py, ps] of [[-57, 1], [-61, -1], [-65, 1], [-69, -1]]) {
      ctx.beginPath(); ctx.moveTo(ps * 3, py); ctx.lineTo(ps * 11, py - 1.5); ctx.stroke();
    }
    ctx.fillStyle = '#f0d58f'; ctx.beginPath(); ctx.arc(0, -63, 2.6, 0, TAU); ctx.fill();
    // 品位
    ctx.strokeStyle = 'rgba(240,214,150,0.85)'; ctx.lineWidth = 1.1;
    for (let i = 0; i < 7; i++) {
      const yy = -44 + i * 5.4;
      ctx.beginPath(); ctx.moveTo(-3.4, yy); ctx.lineTo(3.4, yy); ctx.stroke();
    }
    // 四根弦
    ctx.strokeStyle = 'rgba(255,245,220,0.85)'; ctx.lineWidth = 0.9;
    for (const dx of [-2.4, -0.8, 0.8, 2.4]) {
      ctx.beginPath(); ctx.moveTo(dx, -62); ctx.lineTo(dx * 1.5, 16); ctx.stroke();
    }
    ctx.strokeStyle = '#3a1c10'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-7, 15); ctx.lineTo(7, 15); ctx.stroke();
    // 拨弦的手（右手）
    const strum = Math.sin(t * (6 + play * 6)) * 3.2;
    ctx.fillStyle = '#fbe6d8'; ctx.strokeStyle = ink; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(-1 + strum, 3 + strum * 0.4, 4.6, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.restore();

    // 右袖（琴前）
    drawSleeve(1, 13, -66);

    // ---------- 头 ----------
    ctx.fillStyle = '#f7e2d4'; ctx.strokeStyle = ink; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.rect(-5, -88, 10, 9); ctx.fill(); ctx.stroke();
    // 侧发
    ctx.fillStyle = '#191722';
    ctx.beginPath(); ctx.ellipse(0, -102, 23, 22, 0, 0, TAU); ctx.fill();
    // 脸
    const faceG = ctx.createLinearGradient(0, -116, 0, -84);
    faceG.addColorStop(0, '#fdeee2'); faceG.addColorStop(1, '#f6d9c8');
    ctx.beginPath(); ctx.ellipse(0, -101, 17.5, 18.5, 0, 0, TAU);
    ctx.fillStyle = faceG; ctx.fill(); outline(2);
    // 刘海
    ctx.fillStyle = '#191722';
    ctx.beginPath();
    ctx.moveTo(-19, -104);
    ctx.quadraticCurveTo(-17, -122, 0, -122);
    ctx.quadraticCurveTo(17, -122, 19, -104);
    ctx.quadraticCurveTo(12, -112, 4, -110);
    ctx.quadraticCurveTo(-2, -106, -8, -111);
    ctx.quadraticCurveTo(-13, -108, -19, -104);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(130,140,190,0.4)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-10, -116); ctx.quadraticCurveTo(0, -120, 11, -115); ctx.stroke();
    // 双髻
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#191722'; outline(2);
      ctx.beginPath(); ctx.arc(s * 14, -122, 10.5, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(130,140,190,0.4)';
      ctx.beginPath(); ctx.arc(s * 14 - 2, -125, 4, 0, TAU); ctx.fill();
    }
    // 花钿发饰
    const flower = (fx, fy, r) => {
      ctx.fillStyle = '#f7fbff'; ctx.strokeStyle = '#7fa2c8'; ctx.lineWidth = 1;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU - Math.PI / 2;
        ctx.beginPath(); ctx.ellipse(fx + Math.cos(a) * r * 0.7, fy + Math.sin(a) * r * 0.7, r * 0.55, r * 0.42, a, 0, TAU); ctx.fill(); ctx.stroke();
      }
      ctx.fillStyle = '#ffe9b0'; ctx.beginPath(); ctx.arc(fx, fy, r * 0.38, 0, TAU); ctx.fill();
    };
    flower(0, -120, 5.6);
    // 垂珠流苏
    ctx.strokeStyle = 'rgba(230,240,255,0.85)'; ctx.lineWidth = 1.2;
    for (const s of [-1, 1]) {
      const bx = s * 22, by = -116 + Math.sin(t * 3 + seed + s) * 1.5;
      ctx.beginPath(); ctx.moveTo(s * 19, -118); ctx.lineTo(bx, by + 16); ctx.stroke();
      ctx.fillStyle = '#eaf4ff'; ctx.beginPath(); ctx.arc(bx, by + 18, 2.2, 0, TAU); ctx.fill();
    }
    // 眼睛
    for (const s of [-1, 1]) {
      const ex = s * 7.6, ey = -100;
      ctx.fillStyle = '#fffdf8'; ctx.beginPath(); ctx.ellipse(ex, ey, 4.6, 5.2, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#6e2228'; ctx.beginPath(); ctx.ellipse(ex, ey + 0.4, 3.4, 4.2, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#2a0d12'; ctx.beginPath(); ctx.arc(ex, ey + 0.4, 1.9, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.arc(ex - 1.2, ey - 1.6, 1.3, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#241820'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(ex - 5, ey - 3.4); ctx.quadraticCurveTo(ex, ey - 6.2, ex + 5, ey - 3.8); ctx.stroke();
      ctx.strokeStyle = '#3a2a30'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(ex - 4.4, ey - 8.6); ctx.quadraticCurveTo(ex, ey - 10, ex + 4.4, ey - 8.6); ctx.stroke();
      ctx.fillStyle = 'rgba(255,150,160,0.35)';
      ctx.beginPath(); ctx.ellipse(s * 12.6, -93, 3.6, 2.2, 0, 0, TAU); ctx.fill();
    }
    // 鼻与唇
    ctx.strokeStyle = 'rgba(150,90,90,0.5)'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(0, -96); ctx.lineTo(0.8, -94); ctx.stroke();
    ctx.fillStyle = '#c4525c';
    ctx.beginPath(); ctx.ellipse(0, -89.6, 2.6, 1.7, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(-1.2, -90.2); ctx.lineTo(1.2, -90.2); ctx.stroke();

    // 弹琴灵光
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(160,210,255,${0.16 + 0.1 * Math.sin(t * 4)})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(0, -70, 34, 56, 0, 0, TAU); ctx.stroke();

    ctx.restore(); // translate/scale
    ctx.restore(); // alpha
  }

  /* ---------------- 小美：无敌的粉色飞天小猪 ---------------- */
  function drawXiaomei(ctx, ox, oy, t, opts = {}) {
    const seed = opts.seed || 0;
    const facing = opts.facing || 1;
    const charge = opts.charge || 0;
    const flash = opts.flash || 0;
    const scale = opts.scale === undefined ? 1 : opts.scale;
    const alpha = opts.alpha === undefined ? 1 : opts.alpha;
    if (alpha <= 0.01 || scale <= 0.01) return;
    const sc = 0.8;
    const hover = 30 + Math.sin(t * 2.4 + seed) * 4;
    const flap = Math.sin(t * 9 + seed) * 0.4;

    ctx.save();
    ctx.globalAlpha *= alpha;

    // 地面影子
    ctx.save();
    const sh = ctx.createRadialGradient(ox, oy + 2, 2, ox, oy + 2, 30);
    sh.addColorStop(0, 'rgba(0,0,0,0.42)'); sh.addColorStop(0.6, 'rgba(0,0,0,0.2)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sh; ctx.beginPath(); ctx.ellipse(ox, oy + 2, 28, 9, 0, 0, TAU); ctx.fill();
    ctx.restore();

    // 无敌金光（常驻柔和）
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const pulse = 0.16 + 0.06 * Math.sin(t * 4 + seed) + flash * 0.5;
    const au = ctx.createRadialGradient(ox, oy - hover - 26, 4, ox, oy - hover - 26, 62);
    au.addColorStop(0, `rgba(255,226,150,${pulse})`); au.addColorStop(0.55, `rgba(255,190,110,${pulse * 0.45})`); au.addColorStop(1, 'rgba(255,170,90,0)');
    ctx.fillStyle = au; ctx.beginPath(); ctx.arc(ox, oy - hover - 26, 62, 0, TAU); ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(facing * sc * scale, sc * scale);
    const ink = '#5a3540';
    const outline = (w = 2) => { ctx.strokeStyle = ink; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; };
    const H = -hover;

    // ---------- 翅膀（身后） ----------
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(s * 26, H - 30);
      ctx.rotate(s * (0.35 - flap * 0.6));
      const wg = ctx.createLinearGradient(0, 0, s * 26, -18);
      wg.addColorStop(0, '#ffffff'); wg.addColorStop(1, '#e8dfe6');
      ctx.fillStyle = wg; ctx.strokeStyle = ink; ctx.lineWidth = 1.8; ctx.lineJoin = 'round';
      for (let i = 0; i < 3; i++) {
        const a = -0.45 - i * 0.42;
        ctx.save(); ctx.rotate(s * a * 0.55);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(s * 16, -6, s * 30, -2 + i * 5);
        ctx.quadraticCurveTo(s * 18, 5 + i * 3, 0, 4);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(170,140,150,0.55)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(s * 6, 0); ctx.quadraticCurveTo(s * 18, -2, s * 26, 1); ctx.stroke();
      ctx.restore();
    }

    // ---------- 卷尾 ----------
    ctx.strokeStyle = '#f2a8be'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i <= 14; i++) {
      const a = i * 0.55, r = 2.4 + i * 0.52;
      const px = -30 + Math.cos(a) * r, py = H - 16 + Math.sin(a) * r * 0.9;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // ---------- 身体 ----------
    const bodyG = ctx.createLinearGradient(0, H - 38, 0, H + 4);
    bodyG.addColorStop(0, '#ffe6ee'); bodyG.addColorStop(0.55, '#ffcfdd'); bodyG.addColorStop(1, '#f0a6bd');
    ctx.beginPath(); ctx.ellipse(-2, H - 16, 30, 20, 0, 0, TAU);
    ctx.fillStyle = bodyG; ctx.fill(); outline(2.2);
    ctx.fillStyle = 'rgba(255,246,238,0.75)';
    ctx.beginPath(); ctx.ellipse(-2, H - 12, 18, 12, 0, 0, TAU); ctx.fill();

    // ---------- 四肢 ----------
    for (const [lx, ly, rot] of [[-16, H + 2, 0.15], [16, H + 2, -0.15], [-27, H - 6, 0.5], [27, H - 6, -0.5]]) {
      ctx.save(); ctx.translate(lx, ly); ctx.rotate(rot);
      ctx.fillStyle = '#ffd5e0'; ctx.strokeStyle = ink; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.ellipse(0, 2, 7.5, 8.5, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f28fae';
      ctx.beginPath(); ctx.ellipse(0, 6.4, 5.4, 3.6, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }

    // ---------- 头 ----------
    const hy = H - 40;
    for (const s of [-1, 1]) {
      ctx.save(); ctx.translate(s * 19, hy - 19); ctx.rotate(s * 0.42);
      ctx.fillStyle = '#ffd3df'; ctx.strokeStyle = ink; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, 0, 8.5, 11, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffb0c4';
      ctx.beginPath(); ctx.ellipse(s * 0.8, 1, 4.6, 6.6, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    const headG = ctx.createRadialGradient(-6, hy - 8, 4, 0, hy, 30);
    headG.addColorStop(0, '#fff7ef'); headG.addColorStop(0.55, '#ffe4ea'); headG.addColorStop(1, '#f8bfd0');
    ctx.beginPath(); ctx.ellipse(0, hy, 26, 24, 0, 0, TAU);
    ctx.fillStyle = headG; ctx.fill(); outline(2.2);
    ctx.fillStyle = 'rgba(255,248,236,0.85)';
    ctx.beginPath(); ctx.ellipse(0, hy + 4, 19, 16, 0, 0, TAU); ctx.fill();

    // 棕色卷毛刘海
    ctx.fillStyle = '#6b3a2a';
    for (let i = 0; i < 7; i++) {
      const a = -2.45 + i * 0.4;
      ctx.beginPath(); ctx.arc(Math.cos(a) * 22, hy - 17 + Math.sin(a) * 5, 5.4, 0, TAU); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,200,150,0.35)'; ctx.lineWidth = 1.2;
    for (let i = 0; i < 5; i++) {
      const a = -2.1 + i * 0.42;
      ctx.beginPath(); ctx.arc(Math.cos(a) * 21, hy - 17 + Math.sin(a) * 5, 3, Math.PI, Math.PI * 1.8); ctx.stroke();
    }

    // 眼睛 / 腮红
    for (const s of [-1, 1]) {
      const ex = s * 11, ey = hy - 1;
      ctx.fillStyle = '#3a2228';
      ctx.beginPath(); ctx.arc(ex, ey, 4.6, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath(); ctx.arc(ex - 1.4, ey - 1.5, 1.5, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.beginPath(); ctx.arc(ex + 1.4, ey + 1.3, 0.8, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,130,155,0.5)';
      ctx.beginPath(); ctx.ellipse(s * 17, hy + 7, 4.4, 2.8, 0, 0, TAU); ctx.fill();
    }

    // 猪鼻
    const snoutY = hy + 8;
    const snoutG = ctx.createLinearGradient(0, snoutY - 7, 0, snoutY + 7);
    snoutG.addColorStop(0, '#ffb8ca'); snoutG.addColorStop(1, '#ff8fae');
    ctx.fillStyle = snoutG; ctx.strokeStyle = ink; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, snoutY, 10.5, 8.2, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#c95a78';
    ctx.beginPath(); ctx.ellipse(-3.8, snoutY, 1.8, 2.6, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(3.8, snoutY, 1.8, 2.6, 0, 0, TAU); ctx.fill();
    // 嘴
    ctx.strokeStyle = ink; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0, snoutY + 10, 4.2, 0.25, Math.PI - 0.25); ctx.stroke();

    // 蓄力：鼻尖火焰蓄光
    if (charge > 0.01) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const flick = 0.8 + 0.2 * Math.sin(t * 26 + seed);
      const cg = ctx.createRadialGradient(0, snoutY - 1, 1, 0, snoutY - 1, 22 + charge * 10);
      cg.addColorStop(0, `rgba(255,245,200,${0.9 * charge})`);
      cg.addColorStop(0.4, `rgba(255,170,80,${0.65 * charge * flick})`);
      cg.addColorStop(1, 'rgba(255,90,40,0)');
      ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(0, snoutY - 1, 24 + charge * 10, 0, TAU); ctx.fill();
      ctx.fillStyle = `rgba(255,150,70,${0.7 * charge})`;
      ctx.beginPath();
      ctx.moveTo(-5, snoutY - 6);
      ctx.quadraticCurveTo(-7, snoutY - 16 - charge * 6, 0, snoutY - 22 - charge * 8 - Math.sin(t * 30) * 2);
      ctx.quadraticCurveTo(7, snoutY - 15 - charge * 6, 5, snoutY - 6);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }

    // 受击无敌闪光
    if (flash > 0.01) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha *= flash;
      const fg = ctx.createRadialGradient(0, hy, 4, 0, hy, 46);
      fg.addColorStop(0, 'rgba(255,250,220,0.9)'); fg.addColorStop(0.6, 'rgba(255,220,140,0.5)'); fg.addColorStop(1, 'rgba(255,200,120,0)');
      ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(0, hy, 46, 0, TAU); ctx.fill();
      ctx.restore();
    }

    ctx.restore(); // translate/scale
    ctx.restore(); // alpha
  }

  MW.summons = {
    SummonDirector, drawYuxia, drawXiaomei,
    YUXIA_INTERVAL, YUXIA_APPEAR, YUXIA_PLAY, YUXIA_VANISH, YUXIA_DOWN,
    XIAOMEI_MAX, XIAOMEI_FIRE_INTERVAL, XIAOMEI_CHARGE, XIAOMEI_RADIUS,
    FIREBALL_SPEED, FIREBALL_DMG, FIREBALL_KNOCK, FIREBALL_LIFE, FIREBALL_RADIUS,
  };
})();
