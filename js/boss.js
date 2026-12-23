/* ============================================================
 * boss.js : 红岚 Boss AI 与招式状态机
 *  招式：流云三/四叠、飞燕突刺、回风落雁、剑气纵横、
 *        惊鸿照影、落英剑雨、镜花水月、血月·归墟
 * ============================================================ */
(function () {
  'use strict';
  const MW = window.MW;
  const {
    TAU, ARENA, clamp, lerp, smooth, easeOutCubic, easeInOut, rand, chance,
    dist, angleDiff, turnToward, ellipseClamp,
  } = MW;

  /* ---------------- 红岚暴走可调参数（支持 URL query 覆盖） ----------------
   * 例：index.html?berserkSpeed=2
   *   berserkSpeed（别名 berserkAtkSpeed / berserkAspd / aspd）
   *     暴走状态下攻速倍率（招式动画与判定速度），默认 2（0.5–5）
   */
  const BERSERK_ATK_SPEED = MW.queryNum(['berserkSpeed', 'berserkAtkSpeed', 'berserkAspd', 'aspd'], 2.0, 0.5, 5);

  function clampArena(x, y, k = 0.97) {
    const nx = x / (ARENA.playRx * k), ny = y / (ARENA.playRy * k);
    const d = Math.hypot(nx, ny);
    if (d > 1) return [x / d, y / d];
    return [x, y];
  }
  function rayToEdge(x, y, dir, margin = 36) {
    // 求从 (x,y) 沿 dir 到可活动椭圆边界的距离
    const rx = ARENA.playRx - margin, ry = ARENA.playRy - margin;
    const cx = Math.cos(dir), cy = Math.sin(dir);
    const A = (cx * cx) / (rx * rx) + (cy * cy) / (ry * ry);
    const B = 2 * ((x * cx) / (rx * rx) + (y * cy) / (ry * ry));
    const C = (x * x) / (rx * rx) + (y * y) / (ry * ry) - 1;
    const disc = B * B - 4 * A * C;
    if (disc <= 0) return 0;
    const t = (-B + Math.sqrt(disc)) / (2 * A);
    return Math.max(0, t);
  }
  function bossHazard(game, castId, data) {
    return game.addHazard(Object.assign({
      owner: 'boss', castId, t: 0, delay: 0, activeDur: 0.1,
      hitPlayer: false, dodged: false, parried: false, dead: false, parryable: true,
      knock: 12, follow: false,
    }, data));
  }
  function dust(game, x, y, count, color = 'rgba(190,160,130,0.5)', speed = 90) {
    const sx = ARENA.cx + x, sy = ARENA.cy + y;
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU), v = rand(speed * 0.3, speed);
      game.particles.add({
        x: sx + rand(-8, 8), y: sy + rand(-4, 4), vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.45 - rand(0, 22),
        drag: 0.08, life: rand(0.35, 0.7), size: rand(5, 12), sizeEnd: rand(1, 3),
        color, kind: 'smoke', glow: false, alpha: 0.55,
      });
    }
  }
  function sparkBurst(game, x, y, count, color = '#ffd08a', speed = 260) {
    const sx = ARENA.cx + x, sy = ARENA.cy + y;
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU), v = rand(speed * 0.25, speed);
      game.particles.add({
        x: sx, y: sy - rand(20, 70), vx: Math.cos(a) * v, vy: Math.sin(a) * v - rand(20, 80),
        drag: 0.05, grav: 180, life: rand(0.25, 0.55), size: rand(1.5, 3.5), sizeEnd: 0,
        color, kind: 'streak', additive: true, glow: true,
      });
    }
  }
  function redMist(game, x, y, count = 12) {
    const sx = ARENA.cx + x, sy = ARENA.cy + y;
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU), r = rand(5, 36);
      game.particles.add({
        x: sx + Math.cos(a) * r, y: sy - rand(10, 80) + Math.sin(a) * r * 0.4,
        vx: Math.cos(a) * rand(10, 45), vy: -rand(10, 55), life: rand(0.4, 0.85),
        size: rand(8, 20), sizeEnd: rand(20, 36), color: chance(0.5) ? 'rgba(220,50,45,0.45)' : 'rgba(90,20,30,0.45)',
        kind: 'smoke', glow: false, additive: false, alpha: 0.6,
      });
    }
  }

  /* ============================================================
   * 招式表
   * ============================================================ */
  const MOVES = {
    /* ---------- 流云三叠 / 四叠 ---------- */
    combo: {
      id: 'combo', name: '流云三叠', phase: 1, cooldown: 2.0,
      dur(b) { return b.phase === 1 ? 2.16 : 2.36; },
      weight(b, d) { return d < 160 ? 3.2 : d < 320 ? 2.0 : 0.55; },
      start(b, game, md, castId, anim) {
        md.hits = b.phase === 1 ? [0.62, 0.98, 1.38] : [0.58, 0.90, 1.22, 1.58];
        md.spawned = md.hits.map(() => false);
        md.lunged = md.hits.map(() => false);
        anim.hits = md.hits;
        anim.moveName = b.phase === 1 ? '流云三叠' : '流云四叠';
        md.aimDir = b.facing;
        b.attackDir = b.facing;
      },
      update(b, game, dt, anim, md, castId) {
        const t = anim.t, p = game.player;
        const hits = md.hits;
        // 起手踏步接近
        if (t < 0.42) {
          const d = dist(b.x, b.y, p.x, p.y);
          if (d > 112) {
            const a = Math.atan2(p.y - b.y, p.x - b.x);
            const sp = 280 * dt;
            b.x += Math.cos(a) * sp; b.y += Math.sin(a) * sp * 0.9;
            [b.x, b.y] = clampArena(b.x, b.y);
            b.facing = turnToward(b.facing, a, 12 * dt);
          }
        }
        for (let i = 0; i < hits.length; i++) {
          const ht = hits[i];
          // 每段出手前 0.25s 锁定方向
          if (t >= ht - 0.25 && t < ht && !md.spawned[i]) {
            if (i === 0 || t < ht - 0.22) {
              // 只在锁定窗口开始时瞄准一次
            }
            if (!md['aimed' + i] && t >= ht - 0.25) {
              md['aimed' + i] = true;
              const a = Math.atan2(p.y - b.y, p.x - b.x);
              md.aimDir = a;
              b.attackDir = a;
              b.facing = a;
            }
          }
          if (t >= ht - 0.25 && t < ht + 0.12) b.facing = md.aimDir;
          if (t >= ht - 0.055 && !md.spawned[i]) {
            md.spawned[i] = true;
            const last = i === hits.length - 1;
            bossHazard(game, castId, {
              shape: 'arc', follow: true, ownerRef: b, x: b.x, y: b.y,
              dir: md.aimDir, radius: last ? 132 : 118, halfArc: last ? 1.28 : 1.02,
              delay: Math.max(0, ht - t), activeDur: 0.11, dmg: last ? 16 : 10, knock: last ? 18 : 10,
              parryable: true, moveId: 'combo', hitIndex: i,
            });
            game.audio.sfx('bossSlash', { vol: last ? 1 : 0.82 });
            sparkBurst(game, b.x + Math.cos(md.aimDir) * 70, b.y + Math.sin(md.aimDir) * 55, 6, '#ff9a6a', 180);
          }
          if (t >= ht - 0.03 && !md.lunged[i]) {
            md.lunged[i] = true;
            b.x += Math.cos(md.aimDir) * 11; b.y += Math.sin(md.aimDir) * 10;
            [b.x, b.y] = clampArena(b.x, b.y);
          }
        }
      },
    },

    /* ---------- 飞燕突刺 ---------- */
    thrust: {
      id: 'thrust', name: '飞燕突刺', phase: 1, cooldown: 3.2,
      dur(b) { return b.phase === 1 ? 1.62 : 1.44; },
      weight(b, d, p) {
        let w = d < 120 ? 1.5 : d < 430 ? 2.9 : 2.2;
        if (p.state === 'heal') w += 2.6;
        return w;
      },
      start(b, game, md, castId, anim) {
        md.dashDur = b.phase === 1 ? 0.22 : 0.2;
        md.dashSpeed = b.phase === 1 ? 1720 : 1820;
        md.dashStart = b.phase === 1 ? 0.52 : 0.44;
        md.dashEnd = md.dashStart + md.dashDur;
        md.aimed = false; md.dashLen = 0; md.actual = 0;
        anim.dashStart = md.dashStart; anim.dashEnd = md.dashEnd;
        b.attackDir = b.facing;
      },
      update(b, game, dt, anim, md, castId) {
        const t = anim.t, p = game.player;
        const lockT = md.dashStart - 0.26;
        if (t < lockT) {
          const a = Math.atan2(p.y - b.y, p.x - b.x);
          b.facing = turnToward(b.facing, a, 9 * dt);
          b.attackDir = b.facing;
        }
        if (!md.aimed && t >= lockT) {
          md.aimed = true;
          const a = Math.atan2(p.y - b.y, p.x - b.x);
          b.attackDir = a; b.facing = a;
          md.dashLen = Math.min(md.dashSpeed * md.dashDur, rayToEdge(b.x, b.y, a, 38));
          bossHazard(game, castId, {
            shape: 'line', x: b.x, y: b.y, dir: a, length: md.dashLen + 34, width: 56,
            delay: Math.max(0.02, md.dashStart - t), activeDur: md.dashDur + 0.035, dmg: 22, knock: 26,
            parryable: true, moveId: 'thrust',
          });
          game.audio.sfx('deny', { vol: 0.7 });
        }
        if (t >= md.dashStart && t < md.dashEnd) {
          if (!md.dashSfx) { md.dashSfx = true; game.audio.sfx('bossDash'); }
          const step = md.dashSpeed * dt;
          const remain = Math.max(0, md.dashLen - md.actual);
          const mv = Math.min(step, remain);
          b.x += Math.cos(b.attackDir) * mv; b.y += Math.sin(b.attackDir) * mv;
          md.actual += mv;
          [b.x, b.y] = clampArena(b.x, b.y);
          dust(game, b.x, b.y, 2, 'rgba(200,60,50,0.4)', 60);
          game.addShake(2.2);
          b.facing = b.attackDir;
        }
      },
    },

    /* ---------- 回风落雁 ---------- */
    leap: {
      id: 'leap', name: '回风落雁', phase: 1, cooldown: 4.2,
      dur(b) { return b.phase === 1 ? 1.95 : 1.74; },
      weight(b, d) { return d < 120 ? 1.0 : d < 470 ? 2.3 : 1.9; },
      start(b, game, md, castId, anim) {
        md.jumpStart = b.phase === 1 ? 0.32 : 0.28;
        md.landT = b.phase === 1 ? 0.78 : 0.7;
        md.lockT = md.jumpStart - 0.16;
        md.locked = false; md.landed = false;
        md.startX = b.x; md.startY = b.y; md.tx = b.x; md.ty = b.y;
        anim.jumpStart = md.jumpStart; anim.landT = md.landT;
      },
      update(b, game, dt, anim, md, castId) {
        const t = anim.t, p = game.player;
        if (!md.locked && t < md.lockT) {
          const a = Math.atan2(p.y - b.y, p.x - b.x);
          b.facing = turnToward(b.facing, a, 8 * dt);
        }
        if (!md.locked && t >= md.lockT) {
          md.locked = true;
          let tx = p.x + (p.vx || 0) * 0.12, ty = p.y + (p.vy || 0) * 0.12;
          [tx, ty] = clampArena(tx, ty, 0.92);
          md.tx = tx; md.ty = ty;
          b.attackDir = Math.atan2(ty - b.y, tx - b.x);
          b.facing = b.attackDir;
          bossHazard(game, castId, {
            shape: 'circle', x: tx, y: ty, radius: 108,
            delay: Math.max(0.05, md.landT - t), activeDur: 0.13, dmg: 26, knock: 30,
            parryable: false, moveId: 'leap',
          });
          game.audio.sfx('bossSlash', { vol: 0.6 });
        }
        if (md.locked && t < md.landT && t >= md.jumpStart) {
          const k = clamp((t - md.jumpStart) / (md.landT - md.jumpStart), 0, 1);
          const ek = easeInOut(k);
          b.x = lerp(md.startX, md.tx, ek);
          b.y = lerp(md.startY, md.ty, ek);
          b.jumpZ = Math.sin(k * Math.PI) * 118;
          b.airborne = true; b.untargetable = true;
          b.facing = Math.atan2(md.ty - md.startY, md.tx - md.startX);
          if (k < 0.3) dust(game, md.startX, md.startY, 2, 'rgba(190,160,130,0.45)', 70);
        }
        if (!md.landed && t >= md.landT) {
          md.landed = true;
          b.x = md.tx; b.y = md.ty; b.jumpZ = 0; b.airborne = false; b.untargetable = false;
          b.facing = b.attackDir;
          game.audio.sfx('slam');
          game.addShake(16);
          game.addHitstop(0.045);
          dust(game, b.x, b.y, 22, 'rgba(200,170,135,0.6)', 260);
          for (let i = 0; i < 3; i++) {
            game.particles.add({
              x: ARENA.cx + b.x, y: ARENA.cy + b.y, vx: 0, vy: 0, life: 0.45 - i * 0.08, size: 30 + i * 24, sizeEnd: 110 + i * 60,
              color: 'rgba(255,120,80,0.85)', kind: 'ring', additive: true, glow: true, glowSize: 16, alpha: 0.8,
            });
          }
        }
      },
    },

    /* ---------- 剑气纵横 ---------- */
    waves: {
      id: 'waves', name: '剑气纵横', phase: 1, cooldown: 3.8,
      dur(b) { return b.phase === 1 ? 1.68 : 1.74; },
      weight(b, d) { return d < 130 ? 1.1 : d < 320 ? 1.8 : 2.5; },
      start(b, game, md, castId, anim) {
        md.waveTimes = b.phase === 1 ? [0.60, 0.77, 0.94] : [0.52, 0.65, 0.78, 0.91, 1.04];
        md.spawned = md.waveTimes.map(() => false);
        md.aimed = false; md.angles = [];
        anim.waveTimes = md.waveTimes;
        b.attackDir = b.facing;
      },
      update(b, game, dt, anim, md, castId) {
        const t = anim.t, p = game.player;
        if (!md.aimed && t < 0.22) {
          const a = Math.atan2(p.y - b.y, p.x - b.x);
          b.facing = turnToward(b.facing, a, 8 * dt);
        }
        if (!md.aimed && t >= 0.22) {
          md.aimed = true;
          const base = Math.atan2(p.y - b.y, p.x - b.x);
          b.attackDir = base; b.facing = base;
          const spread = b.phase === 1 ? [-0.28, 0, 0.28] : [-0.5, -0.25, 0, 0.25, 0.5];
          md.angles = spread.map((s) => base + s);
          bossHazard(game, castId, {
            shape: 'fan', x: b.x, y: b.y, angles: md.angles, length: 560,
            delay: Math.max(0.05, md.waveTimes[0] - t), activeDur: 0, dmg: 0, parryable: false, moveId: 'waves',
          });
        }
        if (md.aimed) {
          b.facing = b.attackDir;
          for (let i = 0; i < md.waveTimes.length; i++) {
            const wt = md.waveTimes[i];
            if (t >= wt - 0.055 && t < wt + 0.1) b.facing = md.angles[i];
            if (t >= wt - 0.02 && !md.spawned[i]) {
              md.spawned[i] = true;
              const ang = md.angles[i];
              bossHazard(game, castId, {
                shape: 'projectile', x: b.x + Math.cos(ang) * 46, y: b.y + Math.sin(ang) * 46,
                dir: ang, speed: b.phase === 1 ? 560 : 600, radius: 24, life: 2.1,
                delay: 0, activeDur: 999, dmg: 12, knock: 12, parryable: true, moveId: 'waves',
              });
              game.audio.sfx('wave', { vol: 0.9 });
              sparkBurst(game, b.x + Math.cos(ang) * 50, b.y + Math.sin(ang) * 40, 6, '#ffb07a', 150);
            }
          }
        }
      },
    },

    /* ---------- 惊鸿照影（后撤反斩） ---------- */
    backstep: {
      id: 'backstep', name: '惊鸿照影', phase: 1, cooldown: 2.8,
      dur() { return 1.05; },
      weight(b, d) { return d < 125 ? 2.4 : 0; },
      start(b, game, md, castId, anim) {
        md.slashT = 0.34; md.spawned = false; md.aimed = false;
        anim.slashT = md.slashT;
        b.attackDir = Math.atan2(game.player.y - b.y, game.player.x - b.x);
        b.facing = b.attackDir;
      },
      update(b, game, dt, anim, md, castId) {
        const t = anim.t, p = game.player;
        if (t < 0.22) {
          // 向后跃开
          const back = b.attackDir + Math.PI;
          b.x += Math.cos(back) * 500 * dt; b.y += Math.sin(back) * 500 * dt * 0.85;
          [b.x, b.y] = clampArena(b.x, b.y);
          b.facing = turnToward(b.facing, Math.atan2(p.y - b.y, p.x - b.x), 10 * dt);
          if (!md.jumpSfx) { md.jumpSfx = true; game.audio.sfx('dodge', { vol: 0.55 }); dust(game, b.x, b.y, 6, 'rgba(200,170,135,0.4)', 80); }
        } else if (t < md.slashT) {
          if (!md.aimed) { md.aimed = true; b.attackDir = Math.atan2(p.y - b.y, p.x - b.x); }
          b.facing = b.attackDir;
        }
        if (t >= md.slashT - 0.055 && !md.spawned) {
          md.spawned = true;
          bossHazard(game, castId, {
            shape: 'arc', follow: true, ownerRef: b, x: b.x, y: b.y,
            dir: b.attackDir, radius: 124, halfArc: 1.08, delay: 0.055, activeDur: 0.11,
            dmg: 10, knock: 16, parryable: true, moveId: 'backstep',
          });
          game.audio.sfx('bossSlash');
        }
        if (t >= md.slashT) b.facing = b.attackDir;
      },
    },

    /* ---------- 落英剑雨（二阶段） ---------- */
    rain: {
      id: 'rain', name: '落英剑雨', phase: 2, cooldown: 8.5,
      dur() { return 2.75; },
      weight(b, d) { return d > 190 ? 1.9 : 1.3; },
      start(b, game, md, castId, anim) {
        md.circleTimes = [0.42, 0.64, 0.86, 1.08, 1.30, 1.52, 1.74];
        md.spawned = md.circleTimes.map(() => false);
        b.attackDir = Math.atan2(game.player.y - b.y, game.player.x - b.x);
        b.facing = b.attackDir;
        game.audio.sfx('bossSlash', { vol: 0.5 });
      },
      update(b, game, dt, anim, md, castId) {
        const t = anim.t, p = game.player;
        for (let i = 0; i < md.circleTimes.length; i++) {
          const ct = md.circleTimes[i];
          if (t >= ct && !md.spawned[i]) {
            md.spawned[i] = true;
            let tx = p.x + (p.vx || 0) * 0.18 + rand(-22, 22);
            let ty = p.y + (p.vy || 0) * 0.18 + rand(-18, 18);
            [tx, ty] = clampArena(tx, ty, 0.93);
            bossHazard(game, castId, {
              shape: 'circle', x: tx, y: ty, radius: 62, delay: 0.84, activeDur: 0.12,
              dmg: 14, knock: 10, parryable: false, moveId: 'rain', sword: true,
            });
            game.audio.sfx('rain', { vol: 0.75 });
            // 空中落剑的预警粒子
            game.particles.add({
              x: ARENA.cx + tx, y: ARENA.cy + ty - 190, vx: 0, vy: 360, life: 0.42, size: 2.4, sizeEnd: 1.2,
              color: '#ffb27a', kind: 'streak', additive: true, glow: true,
            });
          }
        }
      },
    },

    /* ---------- 镜花水月（二阶段幻影四连） ---------- */
    illusion: {
      id: 'illusion', name: '镜花水月', phase: 2, cooldown: 8.0,
      dur() { return 3.0; },
      weight(b, d) { return d > 170 ? 1.9 : 1.6; },
      start(b, game, md, castId, anim) {
        md.strikes = [0.64, 1.14, 1.64, 2.14].map((time) => ({ time, teleported: false, spawned: false, x: 0, y: 0, dir: 0, len: 0, endX: 0, endY: 0 }));
        md.baseAng = rand(0, TAU);
        b.untargetable = true;
        b.visible = false;
        anim.visible = false;
      },
      update(b, game, dt, anim, md, castId) {
        const t = anim.t, p = game.player;
        let visibleNow = false;
        for (let i = 0; i < md.strikes.length; i++) {
          const s = md.strikes[i];
          if (!s.teleported && t >= s.time - 0.32) {
            s.teleported = true;
            const ang = md.baseAng + i * (Math.PI / 2) + rand(-0.22, 0.22);
            let sx = p.x + Math.cos(ang) * 165, sy = p.y + Math.sin(ang) * 165;
            [sx, sy] = clampArena(sx, sy, 0.96);
            const a = Math.atan2(p.y - sy, p.x - sx);
            let ex = p.x + Math.cos(a) * 175, ey = p.y + Math.sin(a) * 175;
            [ex, ey] = clampArena(ex, ey, 0.96);
            s.x = sx; s.y = sy; s.dir = a; s.endX = ex; s.endY = ey; s.len = dist(sx, sy, ex, ey);
            b.x = sx; b.y = sy; b.attackDir = a; b.facing = a;
            bossHazard(game, castId, {
              shape: 'line', x: sx, y: sy, dir: a, length: s.len + 24, width: 52,
              delay: 0.30, activeDur: 0.15, dmg: 11, knock: 14, parryable: true, moveId: 'illusion',
            });
            redMist(game, sx, sy, 8);
            game.audio.sfx('dodge', { vol: 0.55 });
          }
          if (s.teleported) {
            const dashStart = s.time, dashEnd = s.time + 0.14;
            if (t >= s.time - 0.16 && t <= s.time + 0.22) visibleNow = true;
            if (t >= dashStart && t < dashEnd) {
              const k = clamp((t - dashStart) / 0.14, 0, 1);
              b.x = lerp(s.x, s.endX, k); b.y = lerp(s.y, s.endY, k);
              b.facing = s.dir;
              dust(game, b.x, b.y, 1, 'rgba(220,60,50,0.4)', 50);
            } else if (t >= dashEnd && t <= s.time + 0.22) {
              b.x = s.endX; b.y = s.endY; b.facing = s.dir;
            }
            if (t >= dashStart && !s.sfx) { s.sfx = true; game.audio.sfx('bossSlash', { vol: 0.75 }); }
          }
        }
        if (!anim._vanishSfx) { anim._vanishSfx = true; game.audio.sfx('bossDash', { vol: 0.8 }); redMist(game, b.x, b.y, 18); }
        anim.visible = visibleNow;
        b.visible = visibleNow;
        const last = md.strikes[md.strikes.length - 1];
        if (t >= last.time + 0.22) {
          b.untargetable = false; b.visible = true; anim.visible = true;
          b.attackDir = last.dir; b.facing = last.dir;
          b.x = last.endX; b.y = last.endY;
        }
      },
    },

    /* ---------- 血月·归墟（二阶段大招） ---------- */
    bloodMoon: {
      id: 'bloodMoon', name: '血月·归墟', phase: 2, cooldown: 11.0,
      dur() { return 3.15; },
      weight(b, d) { return b.bloodMoonUses === 0 ? 5 : 0.9; },
      start(b, game, md, castId, anim) {
        md.chargeEnd = 1.15; md.novaEnd = 1.44;
        md.centered = false; md.circleSpawned = false; md.nova = false;
        md.sx = b.x; md.sy = b.y;
        b.bloodMoonUses = (b.bloodMoonUses || 0) + 1;
        anim.chargeEnd = md.chargeEnd; anim.novaEnd = md.novaEnd;
        game.audio.sfx('phase', { vol: 0.55 });
      },
      update(b, game, dt, anim, md, castId) {
        const t = anim.t, p = game.player;
        // 0 ~ 0.3s：化作红雾移到场地中央
        if (t < 0.3) {
          b.untargetable = true;
          const k = easeOutCubic(clamp(t / 0.3, 0, 1));
          b.x = lerp(md.sx, 0, k); b.y = lerp(md.sy, 0, k);
          if (t > 0.02 && !md.mist) { md.mist = true; redMist(game, md.sx, md.sy, 16); }
          b.facing = Math.atan2(p.y - b.y, p.x - b.x);
        } else {
          b.untargetable = false;
          b.x = 0; b.y = 0;
          if (!md.centered) {
            md.centered = true;
            md.aimDir = Math.atan2(p.y - b.y, p.x - b.x);
            b.attackDir = md.aimDir; b.facing = md.aimDir;
            b.untargetable = false;
          }
        }
        if (t >= 0.3 && t < md.chargeEnd) {
          const k = clamp((t - 0.3) / (md.chargeEnd - 0.3), 0, 1);
          b.levitate = Math.sin(k * Math.PI * 0.9) * 24;
          b.facing = b.attackDir;
        } else {
          b.levitate = 0;
        }
        if (t >= 0.28 && !md.circleSpawned) {
          md.circleSpawned = true;
          bossHazard(game, castId, {
            shape: 'circle', x: 0, y: 0, radius: 236, delay: md.chargeEnd - t + 0.02, activeDur: 0.16,
            dmg: 30, knock: 34, parryable: false, moveId: 'bloodMoon', rune: true, sword: false,
          });
        }
        if (t >= md.chargeEnd && !md.nova) {
          md.nova = true;
          b.facing = b.attackDir;
          game.audio.sfx('slam', { vol: 0.85 });
          game.audio.sfx('bossDash', { vol: 0.7 });
          game.addShake(24);
          game.flashScreen('rgba(255,70,50,0.35)', 0.32);
          // 环形冲击
          for (let i = 0; i < 3; i++) {
            game.particles.add({
              x: ARENA.cx, y: ARENA.cy, vx: 0, vy: 0, life: 0.55 - i * 0.1, size: 40 + i * 30, sizeEnd: 250 + i * 80,
              color: 'rgba(255,110,70,0.9)', kind: 'ring', additive: true, glow: true, glowSize: 20, alpha: 0.9,
            });
          }
          sparkBurst(game, 0, 0, 40, '#ffb070', 520);
          // 八方向月牙剑气
          const n = 8, off = rand(0, TAU);
          for (let i = 0; i < n; i++) {
            const a = off + (i / n) * TAU;
            bossHazard(game, castId, {
              shape: 'projectile', x: Math.cos(a) * 54, y: Math.sin(a) * 54, dir: a,
              speed: 470, radius: 24, life: 2.1, delay: 0.16, activeDur: 999,
              dmg: 12, knock: 14, parryable: true, moveId: 'bloodMoon',
            });
          }
        }
        if (t >= md.novaEnd) {
          if (!md.turned) {
            md.turned = true;
            b.attackDir = b.attackDir + Math.PI;
            b.facing = b.attackDir;
          }
          b.facing = b.attackDir;
        }
      },
    },

    /* ---------- 赤羽旋风（暴走专属：扇翅放出跟踪旋风） ---------- */
    gale: {
      id: 'gale', name: '赤羽旋风', phase: 2, berserkOnly: true, cooldown: 7.0,
      dur() { return 2.0; },
      weight(b) { return b.berserk ? 2.2 : 0; },
      start(b, game, md, castId, anim) {
        md.spawnTimes = [0.42, 0.82, 1.22];
        md.spawned = md.spawnTimes.map(() => false);
        b.attackDir = Math.atan2(game.player.y - b.y, game.player.x - b.x);
        b.facing = b.attackDir;
        anim.spawnTimes = md.spawnTimes;
        anim.flap = true;
        game.audio.sfx('wingFlap', { vol: 0.95 });
      },
      update(b, game, dt, anim, md, castId) {
        const t = anim.t, p = game.player;
        if (t < 1.5) {
          const a = Math.atan2(p.y - b.y, p.x - b.x);
          b.facing = turnToward(b.facing, a, 2.6 * dt);
          b.attackDir = b.facing;
        }
        for (let i = 0; i < md.spawnTimes.length; i++) {
          if (md.spawned[i] || t < md.spawnTimes[i] - 0.02) continue;
          md.spawned[i] = true;
          // 左右交替生成，第 3 个从红岚前方
          const perp = b.facing + Math.PI / 2;
          const off = i === 0 ? 52 : i === 1 ? -52 : 0;
          const fwd = i === 2 ? 42 : -8;
          const obj = {
            x: b.x + Math.cos(perp) * off + Math.cos(b.facing) * fwd,
            y: b.y + Math.sin(perp) * off + Math.sin(b.facing) * fwd,
          };
          ellipseClamp(obj, ARENA.playRx, ARENA.playRy);
          bossHazard(game, castId, {
            shape: 'tornado', x: obj.x, y: obj.y,
            dir: Math.atan2(p.y - obj.y, p.x - obj.x),
            speed: 195, turnRate: 1.25, radius: 27, life: 4.6,
            delay: 0, activeDur: 999, dmg: 16, knock: 18, parryable: false, moveId: 'gale',
          });
          game.audio.sfx('tornado', { vol: 0.85 });
          const sx = ARENA.cx + obj.x, sy = ARENA.cy + obj.y;
          for (let k = 0; k < 12; k++) {
            const a = rand(0, TAU), v = rand(60, 230);
            game.particles.add({
              x: sx + rand(-14, 14), y: sy - rand(6, 64), vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.5 - rand(20, 80),
              drag: 0.05, life: rand(0.3, 0.7), size: rand(1.6, 3.6), sizeEnd: 0,
              color: chance(0.5) ? '#ff9a6a' : '#ffe0c0', kind: 'streak', additive: true, glow: true, glowSize: 12,
            });
          }
          game.addShake(4);
        }
      },
    },
  };

  const PHASE2_CD = { combo: 1.55, thrust: 2.5, leap: 3.2, waves: 3.0, backstep: 2.2, rain: 7.2, illusion: 6.8, bloodMoon: 9.5, gale: 7.0 };

  /* ============================================================
   * Boss 类
   * ============================================================ */
  class Boss {
    constructor(game) {
      this.game = game;
      this.x = 0; this.y = -168; this.facing = Math.PI / 2;
      this.radius = 32;
      this.maxHp = 720; this.hp = 720;
      this.posture = 0; this.maxPosture = 100; this.lastPostureT = -10;
      this.phase = 1; this.pendingPhase = false; this.phaseDone = false;
      this.state = 'intro'; this.stateT = 0; this.stateDur = 2.2;
      this.anim = { id: 'none', t: 0, dur: 1 };
      this.currentMove = null; this.moveData = {};
      this.think = 0.8; this.lastMove = ''; this.castId = 0;
      this.cooldowns = { combo: 0.5, thrust: 1.6, leap: 2.2, waves: 2.8, backstep: 0.8, rain: 0, illusion: 0, bloodMoon: 0, gale: 0 };
      this.attackDir = this.facing;
      this.walkPhase = 0; this.moving = false;
      this.targetable = true; this.untargetable = false; this.visible = true;
      this.airborne = false; this.jumpZ = 0; this.levitate = 0;
      this.hitFlash = 0; this.executing = false;
      this.seed = 1.37;
      this.bloodMoonUses = 0; this.justTransitioned = false;
      this.kneelLock = 0;
      this.berserk = false;
      this.cutsceneShout = false;
      this.dead = false; this.defeated = false;
      this.stats = { moves: 0, parried: 0, postureBreaks: 0 };
      this.p2Triggered = false;
    }

    reset() {
      this.x = 0; this.y = -168; this.facing = Math.PI / 2;
      this.hp = this.maxHp; this.posture = 0; this.phase = 1;
      this.pendingPhase = false; this.phaseDone = false;
      this.state = 'intro'; this.stateT = 0; this.stateDur = 2.2;
      this.anim = { id: 'none', t: 0, dur: 1 };
      this.currentMove = null; this.moveData = {}; this.think = 0.5; this.lastMove = '';
      this.cooldowns = { combo: 0.5, thrust: 1.6, leap: 2.2, waves: 2.8, backstep: 0.8, rain: 0, illusion: 0, bloodMoon: 0, gale: 0 };
      this.attackDir = this.facing; this.walkPhase = 0; this.moving = false;
      this.targetable = true; this.untargetable = false; this.visible = true;
      this.airborne = false; this.jumpZ = 0; this.levitate = 0; this.hitFlash = 0; this.executing = false;
      this.bloodMoonUses = 0; this.justTransitioned = false; this.kneelLock = 0;
      this.berserk = false;
      this.cutsceneShout = false;
      this.dead = false; this.defeated = false; this.p2Triggered = false;
      this.stats = { moves: 0, parried: 0, postureBreaks: 0 };
    }

    get phase2() { return this.phase === 2; }

    skipIntro() {
      if (this.state === 'intro') {
        this.state = 'idle'; this.stateT = 0; this.think = 0.75;
      }
    }

    /* ---------------- 状态更新 ---------------- */
    update(dt) {
      if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt * 5.5);
      if (this.kneelLock > 0) this.kneelLock = Math.max(0, this.kneelLock - dt);
      this.stateT += dt;
      switch (this.state) {
        case 'intro':
          if (this.stateT >= this.stateDur) { this.state = 'idle'; this.stateT = 0; this.think = 0.75; }
          break;
        case 'idle': this.updateIdle(dt); break;
        case 'attack': this.updateAttack(dt); break;
        case 'stagger':
          if (this.stateT >= this.stateDur) this.finishStagger();
          break;
        case 'kneel':
          if (this.executing) { this.stateT -= dt; break; }
          if (this.stateT >= this.stateDur) {
            this.posture = 0; this.kneelLock = this.berserk ? 3.2 : 5.0;
            if (this.pendingPhase) this.startPhaseTransition();
            else { this.state = 'idle'; this.stateT = 0; this.think = this.berserk ? 0.08 : 0.3; }
          }
          break;
        case 'recover':
          if (this.stateT >= this.stateDur) {
            this.untargetable = false;
            if (this.pendingPhase) this.startPhaseTransition();
            else { this.state = 'idle'; this.stateT = 0; this.think = 0.3; }
          }
          break;
        case 'phaseTransition': this.updatePhaseTransition(dt); break;
        case 'dead':
          if (this.stateT >= this.stateDur && !this.defeated) {
            this.defeated = true;
            this.game.onBossDefeated();
          }
          break;
        default: break;
      }
      // 架势条自然衰减
      if (this.posture > 0 && this.game.time - this.lastPostureT > 2.2 && this.state !== 'stagger' && this.state !== 'kneel') {
        this.posture = Math.max(0, this.posture - 9 * dt);
      }
      // 身体朝向镜头时的轻微视觉处理
    }

    updateIdle(dt) {
      const p = this.game.player;
      for (const k in this.cooldowns) if (this.cooldowns[k] > 0) this.cooldowns[k] = Math.max(0, this.cooldowns[k] - dt);
      this.think -= dt;
      this.moving = false;
      const dx = p.x - this.x, dy = p.y - this.y;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      this.facing = turnToward(this.facing, ang, 6.8 * dt);
      const speed = this.berserk ? 272 : (this.phase === 2 ? 190 : 162);
      if (d > (this.berserk ? 96 : 126)) {
        // 接近时略微绕行，避免直线呆板；暴走时几乎直线狂追
        const strafe = Math.sin(this.game.time * 1.1 + this.seed) * (this.berserk ? 0.13 : 0.32);
        const moveAng = ang + strafe * (d > 230 ? 0.8 : 0.35);
        const sp = speed * (d > 340 ? 1.18 : 1);
        this.x += Math.cos(moveAng) * sp * dt;
        this.y += Math.sin(moveAng) * sp * dt * 0.86;
        [this.x, this.y] = clampArena(this.x, this.y, 0.94);
        this.walkPhase += dt * (this.berserk ? 10.6 : 8.2);
        this.moving = true;
      } else if (d < (this.berserk ? 54 : 86)) {
        // 太近时缓缓后撤保持剑距
        this.x -= Math.cos(ang) * speed * 0.32 * dt;
        this.y -= Math.sin(ang) * speed * 0.32 * dt;
        [this.x, this.y] = clampArena(this.x, this.y, 0.94);
        this.walkPhase += dt * 5;
        this.moving = true;
      }
      if (this.think <= 0) {
        const id = this.pickMove(d, p);
        if (id) this.startMove(id);
        else this.think = this.berserk ? 0.08 : 0.12;
      }
      if (d > 430) this.think = Math.min(this.think, 0.12);
    }

    pickMove(d, p) {
      if (this.justTransitioned) { this.justTransitioned = false; if ((this.cooldowns.bloodMoon || 0) <= 0.5) return 'bloodMoon'; }
      const list = [];
      for (const id in MOVES) {
        const m = MOVES[id];
        if (m.phase === 2 && this.phase < 2) continue;
        if (m.berserkOnly && !this.berserk) continue;
        if ((this.cooldowns[id] || 0) > 0) continue;
        if (id === 'bloodMoon' && this.bloodMoonUses >= 2 && this.hp > this.maxHp * 0.22) continue;
        let w = m.weight(this, d, p);
        if (w <= 0) continue;
        if (id === this.lastMove) w *= id === 'combo' ? (this.berserk ? 0.7 : 0.55) : 0.28;
        if (p.state === 'heal' && (id === 'thrust' || id === 'waves' || id === 'leap')) w *= 1.4;
        if (this.phase === 2 && id === 'rain' && d < 110) w *= 0.4;
        if (this.berserk) {
          // 暴走：疯狂贴身近战，偶尔放旋风 / 跃击
          if (id === 'combo') w *= 1.9;
          else if (id === 'thrust') w *= 1.5;
          else if (id === 'backstep') w *= 1.5;
          else if (id === 'leap') w *= 1.15;
          else if (id === 'gale') w *= 1.25;
          else if (id === 'rain' || id === 'illusion') w *= 0.42;
          else if (id === 'waves') w *= 0.65;
          if (d > 280 && (id === 'thrust' || id === 'leap')) w *= 1.4;
        }
        list.push({ id, w });
      }
      if (!list.length) return null;
      let total = 0; for (const c of list) total += c.w;
      let r = Math.random() * total;
      for (const c of list) { r -= c.w; if (r <= 0) return c.id; }
      return list[list.length - 1].id;
    }

    startMove(id) {
      const move = MOVES[id];
      if (!move) return;
      this.state = 'attack'; this.stateT = 0;
      this.currentMove = move;
      this.moveData = {};
      this.castId++;
      this.attackDir = this.facing;
      this.untargetable = false; this.visible = true; this.airborne = false; this.jumpZ = 0; this.levitate = 0;
      this.moving = false;
      const dur = move.dur(this);
      this.stateDur = dur;
      this.anim = { id, t: 0, dur, hits: [], waveTimes: [], visible: true };
      move.start(this, this.game, this.moveData, this.castId, this.anim);
      this.lastMove = id;
      this.stats.moves++;
      this.game.onBossMoveStart(id, this.anim.moveName || move.name);
    }

    updateAttack(dt) {
      const move = this.currentMove;
      if (!move) { this.state = 'idle'; return; }
      const spd = this.berserk ? BERSERK_ATK_SPEED : 1;
      this.anim.t += dt * spd;
      this.stateT += dt;
      move.update(this, this.game, dt * spd, this.anim, this.moveData, this.castId);
      if (this.anim.t >= this.anim.dur) this.endMove();
    }

    endMove() {
      const move = this.currentMove;
      if (move) {
        let base = this.phase === 2 ? (PHASE2_CD[move.id] || move.cooldown) : move.cooldown;
        if (this.berserk) base *= 0.5;
        this.cooldowns[move.id] = base;
      }
      this.untargetable = false; this.visible = true; this.airborne = false; this.jumpZ = 0; this.levitate = 0;
      this.anim = { id: 'none', t: 0, dur: 1 };
      this.currentMove = null; this.moveData = {};
      if (this.hp <= 0) { this.die(); return; }
      if (this.pendingPhase && !this.phaseDone) { this.startPhaseTransition(); return; }
      this.state = 'idle'; this.stateT = 0;
      this.think = this.berserk ? rand(0.04, 0.16) : (this.phase === 2 ? rand(0.14, 0.38) : rand(0.28, 0.6));
    }

    /* ---------------- 阶段转换 ---------------- */
    startPhaseTransition() {
      if (this.phaseDone || this.hp <= 0) return;
      this.clearAllHazards();
      this.state = 'phaseTransition'; this.stateT = 0; this.stateDur = 2.6;
      this.untargetable = true; this.airborne = false; this.jumpZ = 0; this.levitate = 0;
      this.executing = false; this.moving = false; this.visible = true;
      this.currentMove = null; this.anim = { id: 'none', t: 0, dur: 1 };
      this.pendingPhase = false; this.p2Triggered = false;
      this.x = clamp(this.x, -200, 200) * 0.5; this.y = clamp(this.y, -120, 80) * 0.5;
      this.game.audio.sfx('phase');
      this.game.onPhaseTransitionStart();
    }

    updatePhaseTransition(dt) {
      const t = this.stateT;
      const k = clamp(t / this.stateDur, 0, 1);
      this.levitate = Math.sin(clamp(k, 0, 1) * Math.PI) * 30;
      if (t > 1.15 && !this.p2Triggered) {
        this.p2Triggered = true;
        this.phase = 2; this.phaseDone = true;
        this.justTransitioned = true;
        this.cooldowns = { combo: 0.5, thrust: 1.4, leap: 2.2, waves: 2.0, backstep: 1.2, rain: 2.8, illusion: 2.8, bloodMoon: 0.12, gale: 3.0 };
        this.think = 0.2;
        this.game.audio.setMode('phase2');
        this.game.onPhase2();
      }
      if (t >= this.stateDur) {
        this.levitate = 0; this.untargetable = false;
        this.state = 'idle'; this.stateT = 0; this.think = 0.16;
        this.facing = Math.atan2(this.game.player.y - this.y, this.game.player.x - this.x);
      }
    }

    finishStagger() {
      this.posture = 0;
      this.untargetable = false;
      if (this.pendingPhase && !this.phaseDone) { this.startPhaseTransition(); return; }
      this.state = 'idle'; this.stateT = 0; this.think = 0.22;
      this.anim = { id: 'none', t: 0, dur: 1 };
    }

    /* ---------------- 暴走（瑜夏倒地触发） ---------------- */
    startBerserk() {
      if (this.berserk || this.state === 'dead' || this.phase !== 2) return false;
      this.berserk = true;
      this.cutsceneShout = false;
      this.clearCastHazards(this.castId);
      this.currentMove = null; this.moveData = {}; this.anim = { id: 'none', t: 0, dur: 1 };
      this.state = 'idle'; this.stateT = 0; this.think = 0.12;
      this.untargetable = false; this.visible = true; this.airborne = false; this.jumpZ = 0; this.levitate = 0; this.executing = false;
      this.cooldowns = { combo: 0.25, thrust: 0.7, leap: 1.0, waves: 1.4, backstep: 0.35, rain: 4.2, illusion: 4.2, bloodMoon: 4.5, gale: 0.7 };
      this.kneelLock = Math.max(this.kneelLock, 1.6);
      this.lastMove = '';
      if (this.game.onBossBerserk) this.game.onBossBerserk();
      return true;
    }

    /* ---------------- 受击 / 破势 / 跪倒 ---------------- */
    takeDamage(amount, opts = {}) {
      if (this.state === 'dead' || this.state === 'phaseTransition' || this.state === 'intro') return 0;
      if (this.untargetable) return 0;
      let dmg = Math.round(amount * (opts.mult || 1));
      this.hp = Math.max(0, this.hp - dmg);
      this.hitFlash = 1;
      if (this.hp <= 0) { this.die(); return dmg; }
      if (this.phase === 1 && !this.phaseDone && this.hp <= this.maxHp * 0.55) {
        this.pendingPhase = true;
        if (!['attack', 'kneel', 'stagger', 'recover'].includes(this.state)) this.startPhaseTransition();
      }
      if (opts.posture) this.addPosture(opts.posture);
      return dmg;
    }

    addPosture(n) {
      if (this.state === 'dead' || this.state === 'phaseTransition' || this.state === 'kneel' || this.state === 'stagger' || this.state === 'recover' || this.untargetable) return;
      this.posture = Math.min(this.maxPosture, this.posture + n);
      this.lastPostureT = this.game.time;
      if (this.posture >= this.maxPosture) this.breakPosture();
    }

    breakPosture() {
      if (!['idle', 'attack'].includes(this.state)) return;
      this.cancelCurrentAttack(false);
      this.state = 'stagger'; this.stateT = 0;
      this.stateDur = (this.phase === 2 ? 1.4 : 1.6) * (this.berserk ? 0.78 : 1);
      this.posture = 0; this.untargetable = false; this.visible = true;
      this.airborne = false; this.jumpZ = 0; this.levitate = 0;
      this.stats.postureBreaks++;
      this.game.audio.sfx('postureBreak');
      this.game.onBossStagger('posture');
    }

    cancelCurrentAttack(setCooldown = true) {
      const move = this.currentMove;
      this.clearCastHazards(this.castId);
      if (move && setCooldown) {
        let base = this.phase === 2 ? (PHASE2_CD[move.id] || move.cooldown) : move.cooldown;
        if (this.berserk) base *= 0.5;
        this.cooldowns[move.id] = base * 0.9;
      }
      this.currentMove = null; this.moveData = {};
      this.anim = { id: 'none', t: 0, dur: 1 };
      this.untargetable = false; this.visible = true; this.airborne = false; this.jumpZ = 0; this.levitate = 0;
    }

    onParried(h) {
      if (this.state === 'dead' || this.state === 'phaseTransition' || this.state === 'intro') return;
      const game = this.game;
      if (h.shape === 'projectile') {
        h.dead = true;
        game.audio.sfx('reflect');
        this.addPosture(34);
        return;
      }
      if (['attack', 'idle', 'recover'].includes(this.state)) {
        this.cancelCurrentAttack(true);
        this.state = 'stagger'; this.stateT = 0;
        this.stateDur = (this.phase === 2 ? 1.42 : 1.62) * (this.berserk ? 0.8 : 1);
        this.posture = 0;
        this.stats.parried++;
        game.audio.sfx('postureBreak');
        game.onBossStagger('parry');
      }
    }

    kneel() {
      if (!['idle', 'attack'].includes(this.state) || this.untargetable || this.kneelLock > 0) return false;
      this.cancelCurrentAttack(true);
      this.state = 'kneel'; this.stateT = 0; this.stateDur = this.berserk ? 2.0 : 2.7;
      this.posture = 0; this.executing = false; this.untargetable = false; this.visible = true;
      this.airborne = false; this.jumpZ = 0; this.levitate = 0;
      this.game.onBossKneel();
      return true;
    }

    afterExecution() {
      this.executing = false;
      this.kneelLock = this.berserk ? 4.0 : 6.5;
      if (this.hp <= 0) { this.die(); return; }
      if (this.pendingPhase && !this.phaseDone) { this.startPhaseTransition(); return; }
      this.state = 'recover'; this.stateT = 0; this.stateDur = this.berserk ? 0.55 : 0.9;
      this.untargetable = true;
      this.think = 0.3;
    }

    die() {
      if (this.state === 'dead') return;
      this.hp = 0; this.dead = true;
      this.clearAllHazards();
      this.state = 'dead'; this.stateT = 0; this.stateDur = 3.1;
      this.currentMove = null; this.anim = { id: 'none', t: 0, dur: 1 };
      this.untargetable = true; this.visible = true; this.airborne = false; this.jumpZ = 0; this.levitate = 0;
      this.executing = false;
      this.game.onBossDeath();
    }

    /* ---------------- 预警区管理 ---------------- */
    clearCastHazards(castId, onlyShapes = null) {
      for (const h of this.game.hazards) {
        if (h.owner === 'boss' && h.castId === castId && !h.dead) {
          if (!onlyShapes || onlyShapes.includes(h.shape)) h.dead = true;
        }
      }
    }
    clearAllHazards() {
      for (const h of this.game.hazards) if (h.owner === 'boss') h.dead = true;
    }

    isVulnerableToBack() {
      return this.kneelLock <= 0 && ['idle', 'attack'].includes(this.state) && !this.untargetable && this.visible && !this.airborne;
    }
  }

  MW.Boss = Boss;
  MW.BOSS_MOVES = MOVES;
  MW.BERSERK_ATK_SPEED = BERSERK_ATK_SPEED;
})();
