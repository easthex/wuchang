/* ============================================================
 * characters.js : 无常 / 红岚 程序化骨骼贴图（8方向 · 多动作）
 *  - 以角色脚底为原点，局部坐标 (s=右, d=前, h=上) 投影到屏幕
 *  - 走位时 8 个方向（含斜向）均自动补全，无需外部图片
 * ============================================================ */
(function () {
  'use strict';
  const MW = window.MW;
  const { TAU, clamp, lerp, smooth, easeOutCubic, easeOutQuint, easeInOut } = MW;

  const FLAT = 0.6;
  const C = {
    ink: '#17131c', ink2: '#2a1a1d',
    skin: '#fbe7d8', skinShade: '#ecc4b2', skinLine: '#5a3a3e',
    red: '#b2312b', redHi: '#d94d3d', redLo: '#741b1e', redDark: '#3f0e14',
    gold: '#d8aa58', goldHi: '#f8dc96', goldLo: '#96672b',
    iron: '#2a2832', ironHi: '#5c5768', ironLo: '#15131a',
    hair: '#23212b', hairHi: '#6a647a', blue: '#d8aa58', blueHi: '#f8dc96',
    white: '#f6f2ea', whiteShade: '#c7c2d2', crimson: '#b92d28', crimsonLo: '#5a1018',
  };

  /* ============================================================
   * 姿态工具
   * ============================================================ */
  function mixPose(a, b, k) {
    const out = {};
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      const av = a[key] !== undefined ? a[key] : b[key];
      const bv = b[key] !== undefined ? b[key] : a[key];
      if (typeof av === 'number' && typeof bv === 'number') out[key] = lerp(av, bv, k);
      else if (Array.isArray(av) && Array.isArray(bv)) out[key] = av.map((v, i) => lerp(v, bv[i], k));
      else out[key] = k < 0.5 ? av : bv;
    }
    return out;
  }
  function baseW() {
    return {
      crouch: 0, lean: 0, leanS: 0, bob: 0, headTilt: 0, bodySpin: 0, fall: 0, lift: 0,
      alpha: 1, glow: 0, guardGlow: 0,
      footL: [-6, 0, 0], footR: [6, 0, 0],
      hr: [10, 10, -19], hl: [-8, 6, -21],
      blade: [0.48, 0.72, -0.5],
      hair: 0, cape: 0,
    };
  }
  function baseB() {
    return {
      crouch: 0, lean: 0, leanS: 0, bob: 0, headTilt: 0, bodySpin: 0, fall: 0, lift: 0,
      alpha: 1, glow: 0, aura: 0,
      footL: [-6.5, 0, 0], footR: [6.5, 0, 0],
      hr: [13, 12, -15], hl: [-11, 5, -18],
      blade: [0.48, 0.75, -0.32],
      hair: 0, cape: 0,
    };
  }
  const wP = (o) => Object.assign(baseW(), o || {});
  const bP = (o) => Object.assign(baseB(), o || {});

  /* ---------------- 无常五连斩姿态 ---------------- */
  const W_READY = wP();
  const W_ATK = [
    { // 1 横斩：右 → 左
      wind: wP({ crouch: 3, lean: -1, hr: [15, -9, -2], hl: [-3, 9, -14], blade: [0.95, -0.38, 0.12] }),
      hit: wP({ crouch: 6, lean: 2, hr: [-3, 16, -3], hl: [-9, 10, -17], blade: [-0.96, 0.38, 0.02] }),
      follow: wP({ crouch: 4, lean: 1, hr: [-9, 11, -9], hl: [-8, 6, -20], blade: [-0.84, 0.16, -0.36] }),
    },
    { // 2 反手横斩：左 → 右（回 1 羽毛）
      wind: wP({ crouch: 3, lean: 1, hr: [-9, 5, -3], hl: [-13, 5, -13], blade: [-0.93, -0.34, 0.14] }),
      hit: wP({ crouch: 6, lean: 2, hr: [16, 15, -5], hl: [-3, 12, -16], blade: [0.96, 0.36, -0.04] }),
      follow: wP({ crouch: 4, lean: 1, hr: [14, 8, -13], hl: [-8, 7, -20], blade: [0.8, 0.12, -0.45] }),
    },
    { // 3 斜劈
      wind: wP({ crouch: 2, lean: -1, hr: [9, -7, 11], hl: [-3, 4, -8], blade: [0.42, -0.5, 0.78] }),
      hit: wP({ crouch: 7, lean: 3, hr: [-4, 16, -12], hl: [-10, 9, -15], blade: [-0.56, 0.74, -0.45] }),
      follow: wP({ crouch: 5, lean: 1, hr: [-7, 13, -17], hl: [-9, 6, -20], blade: [-0.62, 0.48, -0.66] }),
    },
    { // 4 上挑
      wind: wP({ crouch: 9, lean: 1, hr: [-4, 10, -22], hl: [-12, 5, -18], blade: [-0.55, 0.66, -0.56] }),
      hit: wP({ crouch: -2, lean: 2, hr: [10, 14, 7], hl: [-2, 11, -8], blade: [0.4, 0.55, 0.82] }),
      follow: wP({ crouch: 1, lean: 1, hr: [12, 10, 3], hl: [-7, 6, -17], blade: [0.46, 0.34, 0.82] }),
    },
  ];
  const W_SPIN = {
    wind: wP({ crouch: 9, lean: -1, hr: [15, -8, -4], hl: [-4, 6, -12], blade: [0.92, -0.32, 0.08] }),
    hit: wP({ crouch: 5, lean: 2, hr: [17, 8, -2], hl: [-4, 8, -10], blade: [0.66, 0.66, 0.14] }),
    follow: wP({ crouch: 4, lean: 1, hr: [15, 8, -11], hl: [-8, 6, -19], blade: [0.76, 0.42, -0.34] }),
  };
  const W_HEAVY = {
    wind: wP({ crouch: 9, lean: -1, hr: [3, -8, 14], hl: [28, -8, 14], blade: [0.12, -0.48, 0.88], hair: -2 }),
    hit: wP({ crouch: 12, lean: 3, hr: [0, 18, -13], hl: [24, 18, -12], blade: [0, 0.85, -0.56] }),
    follow: wP({ crouch: 9, lean: 2, hr: [2, 15, -17], hl: [23, 15, -16], blade: [0.06, 0.78, -0.64] }),
  };
  const W_PARRY = wP({ crouch: 6, lean: 0, hr: [-10, 15, 3], hl: [11, 16, 5], blade: [0.08, 0.18, 0.98], footL: [-7, -3, 0], footR: [7, 4, 0] });
  const W_DODGE = wP({ crouch: 14, lean: 4, hr: [12, -8, -12], hl: [-6, -10, -14], blade: [0.5, -0.75, -0.3], footL: [-7, -3, 5], footR: [7, 4, 3], hair: 4, cape: 5 });
  const W_SKILL1 = wP({ crouch: 10, lean: 5, hr: [14, 15, 0], hl: [-4, -6, -8], blade: [0.15, 0.95, 0.05], footL: [-7, -7, 0], footR: [7, 9, 2], hair: 5, cape: 6 });
  const W_SKILL2 = wP({ crouch: 6, lean: 2, hr: [-5, 14, 5], hl: [-13, 7, -6], blade: [-0.75, 0.55, 0.36], footL: [-7, 5, 0], footR: [7, -5, 0], hair: 3, cape: 5 });
  const W_HEAL = wP({ crouch: 2, lean: -1, hr: [-9, 9, 9], hl: [-9, 3, -18], blade: [0.45, -0.3, -0.84], headTilt: -0.15 });
  const W_HURT = wP({ crouch: 4, lean: -4, hr: [14, -4, -10], hl: [-12, -6, -10], blade: [0.7, -0.3, -0.6], headTilt: 0.12 });
  const W_DEAD = wP({ crouch: 10, lean: -2, hr: [12, 4, -14], hl: [-10, 2, -16], blade: [0.6, 0.4, -0.7], headTilt: 0.2 });

  function swingPose(keys, ready, u, hitStart, hitEnd, power) {
    const ws = Math.max(0.02, hitStart - 0.14);
    if (u < ws) return mixPose(ready, keys.wind, easeOutCubic(clamp(u / ws, 0, 1)));
    if (u < hitStart) {
      const k = clamp((u - ws) / Math.max(0.01, hitStart - ws), 0, 1);
      return mixPose(keys.wind, keys.hit, -0.06 * Math.sin(k * Math.PI)); // 蓄势微回拉
    }
    const he = Math.min(0.94, hitEnd + 0.015);
    if (u < he) {
      const k = clamp((u - hitStart) / Math.max(0.01, he - hitStart), 0, 1);
      return mixPose(keys.wind, keys.hit, easeOutQuint(k));
    }
    const fe = Math.min(1, he + 0.17);
    if (u < fe) return mixPose(keys.hit, keys.follow, smooth(clamp((u - he) / (fe - he), 0, 1)));
    return mixPose(keys.follow, ready, smooth(clamp((u - fe) / Math.max(0.01, 1 - fe), 0, 1)) * 0.55);
  }

  const ATTACKS = [
    { name: '横斩', dur: 0.34, hitStart: 0.26, hitEnd: 0.46, dmg: 10, range: 102, arc: 150, kind: 'r2l' },
    { name: '反手斩', dur: 0.35, hitStart: 0.26, hitEnd: 0.46, dmg: 11, range: 104, arc: 150, kind: 'l2r', feather: 1 },
    { name: '斜劈', dur: 0.40, hitStart: 0.28, hitEnd: 0.48, dmg: 13, range: 108, arc: 170, kind: 'diag' },
    { name: '上挑', dur: 0.37, hitStart: 0.26, hitEnd: 0.46, dmg: 12, range: 104, arc: 155, kind: 'upper' },
    { name: '回雪', dur: 0.58, hitStart: 0.34, hitEnd: 0.58, dmg: 24, range: 126, arc: 360, kind: 'spin', feather: 2 },
  ];
  const HEAVY_CFG = { dur: 0.78, hitStart: 0.58, hitEnd: 0.68, dmg: 20, range: 112, arc: 130 };

  /* ============================================================
   * 无常姿态
   * ============================================================ */
  function wuchangPose(p, t) {
    let pose;
    const st = p.state || 'idle';
    if (st === 'walk') {
      const ph = p.walkPhase || 0;
      const s = Math.sin(ph), c = Math.cos(ph);
      pose = wP({
        bob: Math.abs(s) * 2.2, crouch: 2, lean: 1.2,
        footL: [-6, s * 9, Math.max(0, c) * 4.5],
        footR: [6, -s * 9, Math.max(0, -c) * 4.5],
        hr: [10, 10 + c * 2.5, -19], hl: [-8, 6 - c * 4, -21],
        blade: [0.46 + s * 0.04, 0.72, -0.5], hair: -s * 2.4 - 1.5, cape: 2 + Math.abs(s) * 1.5,
      });
    } else if (st === 'attack') {
      const idx = p.attackIndex || 0;
      const u = clamp((p.attackT || 0) / (p.attackDur || ATTACKS[idx].dur), 0, 1);
      const cfg = ATTACKS[idx];
      if (cfg.kind === 'spin') {
        const ws = cfg.hitStart - 0.12;
        const spinStart = cfg.hitStart - 0.10, spinEnd = cfg.hitEnd + 0.14;
        if (u < ws) pose = mixPose(W_READY, W_SPIN.wind, easeOutCubic(clamp(u / ws, 0, 1)));
        else if (u < spinEnd) {
          const k = clamp((u - spinStart) / (spinEnd - spinStart), 0, 1);
          pose = mixPose(W_SPIN.wind, W_SPIN.hit, smooth(clamp(k * 3.2, 0, 1)));
          pose.bodySpin = TAU * easeInOut(k);
          pose.crouch = 5 + Math.sin(k * Math.PI) * 3;
        } else {
          const k = clamp((u - spinEnd) / (1 - spinEnd), 0, 1);
          pose = mixPose(W_SPIN.hit, W_SPIN.follow, easeOutCubic(clamp(k * 2.2, 0, 1)));
          pose = mixPose(pose, W_READY, smooth(clamp((k - 0.55) / 0.45, 0, 1)) * 0.6);
          pose.bodySpin = TAU;
        }
      } else {
        let keys;
        if (cfg.kind === 'r2l') keys = W_ATK[0];
        else if (cfg.kind === 'l2r') keys = W_ATK[1];
        else if (cfg.kind === 'diag') keys = W_ATK[2];
        else keys = W_ATK[3];
        pose = swingPose(keys, W_READY, u, cfg.hitStart, cfg.hitEnd);
      }
    } else if (st === 'heavy') {
      const u = clamp((p.heavyT || 0) / (p.heavyDur || HEAVY_CFG.dur), 0, 1);
      const windEnd = HEAVY_CFG.hitStart - 0.06, hitEnd = HEAVY_CFG.hitEnd + 0.02;
      if (u < windEnd) {
        pose = mixPose(W_READY, W_HEAVY.wind, easeOutCubic(clamp(u / windEnd, 0, 1)));
        pose.crouch += Math.sin(u * 28) * 0.6 * (u > 0.45 ? 1 : 0);
      } else if (u < hitEnd) {
        pose = mixPose(W_HEAVY.wind, W_HEAVY.hit, easeOutQuint(clamp((u - windEnd) / (hitEnd - windEnd), 0, 1)));
      } else {
        pose = mixPose(W_HEAVY.hit, W_HEAVY.follow, smooth(clamp((u - hitEnd) / 0.16, 0, 1)));
        pose = mixPose(pose, W_READY, smooth(clamp((u - 0.86) / 0.14, 0, 1)) * 0.65);
      }
      pose.glow = clamp(1 - Math.abs(u - 0.48) / 0.24, 0, 1) * 0.8;
    } else if (st === 'parry') {
      const k = clamp((p.stateT || 0) / 0.07, 0, 1);
      pose = mixPose(W_READY, W_PARRY, easeOutCubic(k));
      pose.guardGlow = p.parryPerfect ? 1 : clamp(1 - (p.parryT || 0) / 0.24, 0, 1) * 0.8;
      pose.crouch += Math.sin((p.stateT || 0) * 30) * 0.25;
    } else if (st === 'dodge') {
      const k = clamp((p.dodgeT || 0) / (p.dodgeDur || 0.28), 0, 1);
      pose = mixPose(W_READY, W_DODGE, easeOutCubic(clamp(k / 0.25, 0, 1)));
      pose.lean += 2 * Math.sin(k * Math.PI);
    } else if (st === 'skill') {
      const ph = p.skillPhase || 0;
      const target = ph === 0 ? W_SKILL1 : W_SKILL2;
      pose = mixPose(W_READY, target, easeOutCubic(clamp((p.skillPhaseT || 0) / 0.07, 0, 1)));
      pose.crouch += Math.sin((p.stateT || 0) * 40) * 0.4;
    } else if (st === 'heal') {
      const k = clamp((p.healT || 0) / (p.healDur || 0.8), 0, 1);
      const up = smooth(clamp(k / 0.3, 0, 1)) * (1 - smooth(clamp((k - 0.72) / 0.28, 0, 1)));
      pose = mixPose(W_READY, W_HEAL, up);
      pose.headTilt = -0.15 * up;
    } else if (st === 'execute') {
      const u = clamp((p.executeT || 0) / (p.executeDur || 0.95), 0, 1);
      if (u < 0.22) {
        pose = mixPose(W_READY, W_SKILL1, easeOutCubic(u / 0.22));
        pose.blade = [0.45, -0.45, 0.65];
      } else if (u < 0.42) {
        pose = mixPose(W_SKILL1, W_ATK[0].wind, smooth((u - 0.22) / 0.2));
      } else if (u < 0.56) {
        pose = mixPose(W_ATK[0].wind, W_ATK[0].hit, easeOutQuint((u - 0.42) / 0.14));
      } else if (u < 0.8) {
        pose = mixPose(W_ATK[0].hit, W_ATK[0].follow, smooth((u - 0.56) / 0.24));
      } else {
        pose = mixPose(W_ATK[0].follow, W_READY, smooth((u - 0.8) / 0.2) * 0.8);
      }
    } else if (st === 'hurt') {
      const k = clamp((p.stateT || 0) / 0.24, 0, 1);
      pose = mixPose(W_HURT, W_READY, smooth(clamp((k - 0.35) / 0.65, 0, 1)));
    } else if (st === 'dead') {
      const k = clamp((p.stateT || 0) / 0.9, 0, 1);
      pose = mixPose(W_DEAD, W_DODGE, smooth(clamp((p.stateT || 0) / 0.35, 0, 1)) * 0.6);
      pose.fall = -easeOutCubic(k) * 1.38;
      pose.alpha = 1 - clamp(((p.stateT || 0) - 1.4) / 1.4, 0, 0.55);
    } else {
      // idle
      const br = Math.sin(t * 2.2 + (p.seed || 0));
      pose = wP({
        bob: br * 0.9, crouch: 0.6 + br * 0.3,
        hr: [10, 10, -19 + br * 0.7], hl: [-8, 6, -21 - br * 0.5],
        blade: [0.48, 0.72, -0.5 + br * 0.02],
      });
    }
    // 环境风与动态
    const wind = Math.sin(t * 2.1 + (p.seed || 0.7)) * 2.2 + Math.sin(t * 3.7) * 0.8;
    if (pose.hair === 0 || pose.hair === undefined) pose.hair = wind;
    else pose.hair += wind * 0.45;
    if (!pose.cape) pose.cape = Math.sin(t * 1.7 + 1.2) * 1.6;
    if (p.moving && (st === 'idle')) pose.lean += 1;
    pose.alpha *= 1;
    return pose;
  }

  /* ============================================================
   * 红岚姿态
   * ============================================================ */
  const B_READY = bP();
  const B_COMBO = [
    { wind: bP({ crouch: 4, lean: -1, hr: [17, -10, 0], hl: [-2, 10, -12], blade: [0.96, -0.36, 0.1] }),
      hit: bP({ crouch: 7, lean: 3, hr: [-4, 18, -2], hl: [-12, 11, -14], blade: [-0.96, 0.36, 0.0] }),
      follow: bP({ crouch: 5, lean: 2, hr: [-11, 12, -8], hl: [-11, 6, -18], blade: [-0.84, 0.14, -0.36] }) },
    { wind: bP({ crouch: 4, lean: 1, hr: [-11, 5, -2], hl: [-13, 5, -12], blade: [-0.94, -0.34, 0.12] }),
      hit: bP({ crouch: 7, lean: 3, hr: [18, 17, -4], hl: [-2, 12, -15], blade: [0.96, 0.36, -0.04] }),
      follow: bP({ crouch: 5, lean: 2, hr: [16, 9, -12], hl: [-10, 7, -18], blade: [0.8, 0.12, -0.45] }) },
    { wind: bP({ crouch: 2, lean: -1, hr: [10, -8, 12], hl: [-2, 4, -8], blade: [0.42, -0.5, 0.78] }),
      hit: bP({ crouch: 8, lean: 3, hr: [-5, 18, -12], hl: [-12, 9, -14], blade: [-0.56, 0.74, -0.45] }),
      follow: bP({ crouch: 5, lean: 2, hr: [-9, 14, -17], hl: [-10, 6, -19], blade: [-0.62, 0.48, -0.66] }) },
  ];
  const B_THRUST_WIND = bP({ crouch: 11, lean: -4, hr: [14, -13, -2], hl: [-1, 11, -10], blade: [0.72, -0.68, 0.05], footL: [-7, -7, 0], footR: [7, 8, 0], hair: -3, cape: 3 });
  const B_THRUST_DASH = bP({ crouch: 8, lean: 6, hr: [15, 18, 0], hl: [12, 17, -3], blade: [0.06, 0.99, 0.02], footL: [-7, -9, 2], footR: [7, 10, 0], hair: 7, cape: 8 });
  const B_THRUST_REC = bP({ crouch: 6, lean: 3, hr: [12, 15, -10], hl: [-8, 4, -16], blade: [0.35, 0.9, -0.25], footL: [-7, 5, 0], footR: [7, -4, 0], hair: 3, cape: 4 });
  const B_LEAP_CROUCH = bP({ crouch: 15, lean: 1, hr: [10, -8, 8], hl: [16, -4, 8], blade: [0.2, -0.4, 0.9], hair: -3, cape: 4 });
  const B_LEAP_AIR = bP({ crouch: 4, lean: 2, hr: [4, -5, 15], hl: [23, -5, 14], blade: [0.1, 0.3, 0.95], footL: [-7, 5, 7], footR: [7, -3, 5], hair: 8, cape: 9 });
  const B_LEAP_SLAM = bP({ crouch: 15, lean: 4, hr: [0, 19, -13], hl: [22, 19, -12], blade: [0.05, 0.72, -0.7], footL: [-9, -5, 0], footR: [9, 6, 0], hair: 4, cape: 6 });
  const B_LEAP_REC = bP({ crouch: 9, lean: 2, hr: [11, 13, -12], hl: [-8, 4, -16], blade: [0.22, 0.56, -0.8], hair: 2, cape: 3 });
  const B_RAIN_UP = bP({ crouch: -2, lean: -1, hr: [3, -4, 16], hl: [22, 4, 14], blade: [0.08, -0.2, 0.98], headTilt: -0.16, hair: 1, cape: 5 });
  const B_MOON_CHARGE = bP({ crouch: -3, lean: -1, hr: [8, -2, 14], hl: [-16, 0, 6], blade: [0.05, -0.1, 0.99], headTilt: -0.12, hair: 3, cape: 8, footL: [-7, 2, 3], footR: [7, -2, 3] });
  const B_MOON_NOVA = bP({ crouch: 7, lean: 3, hr: [-6, 17, -1], hl: [-15, 10, -8], blade: [-0.96, 0.28, 0.0], hair: 6, cape: 9 });
  const B_MOON_EXH = bP({ crouch: 10, lean: 3, hr: [12, 14, -13], hl: [-10, 4, -15], blade: [0.25, 0.5, -0.83], headTilt: 0.12, hair: 2, cape: 3 });
  const B_STAGGER = bP({ crouch: 9, lean: -5, hr: [15, 1, -16], hl: [-14, -6, -13], blade: [0.72, -0.25, -0.65], headTilt: 0.14, hair: -4, cape: -3 });
  const B_KNEEL = bP({ crouch: 27, lean: 5, hr: [12, 9, -22], hl: [-12, 2, -13], blade: [0.2, 0.45, -0.87], footL: [-9, -7, 0], footR: [10, 7, 0], headTilt: 0.18, hair: 2, cape: 2 });
  const B_PHASE = bP({ crouch: -2, lean: -1, hr: [9, -2, 14], hl: [-16, 0, 6], blade: [0.05, -0.1, 0.99], headTilt: -0.12, hair: 5, cape: 10, footL: [-7, 2, 2], footR: [7, -2, 2] });
  const B_BACK_LEAP = bP({ crouch: 8, lean: -3, hr: [12, 8, 0], hl: [-8, 2, -10], blade: [0.55, 0.72, 0.1], footL: [-7, -5, 5], footR: [7, 3, 4], hair: -3, cape: 5 });

  function comboPose(b, t, hits) {
    // 每段斩击的预备与收势
    const lastIdx = hits.length - 1;
    const firstWind = hits[0] - 0.26;
    if (t < firstWind) {
      const k = clamp(t / Math.max(0.01, firstWind), 0, 1);
      return mixPose(B_READY, B_COMBO[0].wind, easeOutCubic(k));
    }
    for (let i = 0; i < hits.length; i++) {
      const keys = B_COMBO[i % B_COMBO.length];
      const start = hits[i] - 0.24, hitT = hits[i], end = hits[i] + 0.11;
      if (t < start) {
        // 上一段的收势 → 本段预备
        const prev = i === 0 ? B_READY : B_COMBO[(i - 1) % B_COMBO.length].follow;
        const prevEnd = i === 0 ? firstWind : hits[i - 1] + 0.11;
        const k = smooth(clamp((t - prevEnd) / Math.max(0.01, start - prevEnd), 0, 1));
        return mixPose(prev, keys.wind, k);
      }
      if (t < hitT) {
        const k = clamp((t - start) / (hitT - start), 0, 1);
        return mixPose(keys.wind, keys.hit, -0.05 * Math.sin(k * Math.PI));
      }
      if (t < end) {
        const k = clamp((t - hitT) / (end - hitT), 0, 1);
        return mixPose(keys.wind, keys.hit, easeOutQuint(k));
      }
    }
    // 收招：保持剑势，露出背部破绽
    const lastEnd = hits[lastIdx] + 0.11;
    const k = smooth(clamp((t - lastEnd) / 0.2, 0, 1));
    const base = mixPose(B_COMBO[lastIdx % B_COMBO.length].follow, B_THRUST_REC, k);
    base.crouch += Math.sin(t * 9) * 0.4;
    return base;
  }

  function honglanPose(b, t) {
    let pose;
    const st = b.state || 'idle';
    const anim = b.anim || { id: 'none', t: 0, dur: 1 };
    if (b.cutsceneShout) {
      // 暴走演出：仰头大叫「找死」
      const cs = Math.sin(t * 28) * 1.6;
      return bP({
        crouch: -3, lean: -3,
        hr: [16, 4, 8 + cs], hl: [-15, 3, 6 - cs],
        blade: [0.2, 0.35, 0.9],
        hair: 7 + cs * 2, cape: 10,
        glow: 0.9, aura: 1,
      });
    }
    if (st === 'walk') {
      const ph = b.walkPhase || 0;
      const s = Math.sin(ph), c = Math.cos(ph);
      pose = bP({
        bob: Math.abs(s) * 2.2, crouch: 2, lean: 1.2,
        footL: [-6.5, s * 9, Math.max(0, c) * 4.2], footR: [6.5, -s * 9, Math.max(0, -c) * 4.2],
        hr: [13, 12 + c * 2.4, -15], hl: [-11, 5 - c * 4, -18],
        blade: [0.46 + s * 0.04, 0.75, -0.32], hair: -s * 2.8 - 2.2, cape: 3 + Math.abs(s) * 1.6,
      });
    } else if (st === 'attack') {
      const at = anim.t || 0;
      const id = anim.id;
      const hits = anim.hits || [];
      if (id === 'combo') {
        pose = comboPose(b, at, hits);
        pose.hair = 2 + Math.sin(t * 8) * 1.4;
        pose.cape = 3 + Math.sin(t * 6) * 1.5;
      } else if (id === 'thrust') {
        const dashStart = anim.dashStart || 0.48, dashEnd = anim.dashEnd || 0.7;
        if (at < dashStart) pose = mixPose(B_READY, B_THRUST_WIND, easeOutCubic(clamp(at / (dashStart * 0.8), 0, 1)));
        else if (at < dashEnd) pose = mixPose(B_THRUST_WIND, B_THRUST_DASH, easeOutQuint(clamp((at - dashStart) / 0.07, 0, 1)));
        else {
          pose = mixPose(B_THRUST_DASH, B_THRUST_REC, smooth(clamp((at - dashEnd) / 0.22, 0, 1)));
          pose.crouch += Math.sin(at * 7) * 0.4;
        }
      } else if (id === 'leap') {
        const jumpStart = anim.jumpStart || 0.3, landT = anim.landT || 0.74;
        if (at < jumpStart) pose = mixPose(B_READY, B_LEAP_CROUCH, easeOutCubic(clamp(at / jumpStart, 0, 1)));
        else if (at < landT) pose = mixPose(B_LEAP_CROUCH, B_LEAP_AIR, easeOutCubic(clamp((at - jumpStart) / 0.16, 0, 1)));
        else if (at < landT + 0.14) pose = mixPose(B_LEAP_AIR, B_LEAP_SLAM, easeOutQuint(clamp((at - landT) / 0.1, 0, 1)));
        else {
          pose = mixPose(B_LEAP_SLAM, B_LEAP_REC, smooth(clamp((at - landT - 0.14) / 0.2, 0, 1)));
          pose.crouch += Math.sin(at * 7) * 0.4;
        }
      } else if (id === 'waves') {
        const wtimes = anim.waveTimes || [];
        if (at < wtimes[0] - 0.2) {
          pose = mixPose(B_READY, B_COMBO[0].wind, easeOutCubic(clamp(at / Math.max(0.01, wtimes[0] - 0.2), 0, 1)));
        } else {
          let done = false;
          for (let i = 0; i < wtimes.length; i++) {
            const wt = wtimes[i];
            if (at >= wt - 0.2 && at < wt + 0.11) {
              const keys = B_COMBO[i % B_COMBO.length];
              if (at < wt - 0.05) pose = mixPose(keys.wind, keys.wind, 0);
              else if (at < wt + 0.03) pose = mixPose(keys.wind, keys.hit, easeOutQuint(clamp((at - (wt - 0.05)) / 0.08, 0, 1)));
              else pose = mixPose(keys.hit, keys.follow, smooth(clamp((at - (wt + 0.03)) / 0.08, 0, 1)));
              done = true; break;
            }
          }
          if (!done) {
            const lastW = wtimes[wtimes.length - 1] + 0.11;
            if (at >= lastW) pose = mixPose(B_COMBO[(wtimes.length - 1) % B_COMBO.length].follow, B_THRUST_REC, smooth(clamp((at - lastW) / 0.25, 0, 1)));
            else {
              // 两段之间的过渡
              let ni = 0;
              for (let i = 0; i < wtimes.length; i++) if (at >= wtimes[i] + 0.11) ni = i + 1;
              const prev = B_COMBO[(ni - 1 + B_COMBO.length) % B_COMBO.length].follow;
              const next = B_COMBO[ni % B_COMBO.length].wind;
              pose = mixPose(prev, next, smooth(clamp((at - (wtimes[ni - 1] + 0.11)) / Math.max(0.01, wtimes[ni] - 0.2 - (wtimes[ni - 1] + 0.11)), 0, 1)));
            }
          }
        }
        pose.hair = 3 + Math.sin(t * 7) * 1.6; pose.cape = 4 + Math.sin(t * 5) * 1.6;
      } else if (id === 'rain') {
        const dur = anim.dur || 2.6;
        if (at < 0.4) pose = mixPose(B_READY, B_RAIN_UP, easeOutCubic(clamp(at / 0.4, 0, 1)));
        else if (at < dur - 0.4) {
          pose = mixPose(B_RAIN_UP, B_RAIN_UP, 0);
          pose.crouch += Math.sin(at * 4) * 0.8;
          pose.hair = 2 + Math.sin(t * 5) * 2.2; pose.cape = 6 + Math.sin(t * 4) * 2.5;
          pose.glow = 0.6 + 0.4 * Math.sin(at * 8);
        } else {
          pose = mixPose(B_RAIN_UP, B_READY, smooth(clamp((at - (dur - 0.4)) / 0.4, 0, 1)));
        }
      } else if (id === 'illusion') {
        pose = b.anim.visible ? B_THRUST_DASH : B_READY;
        if (b.anim.visible) { pose.hair = 7; pose.cape = 8; }
      } else if (id === 'bloodMoon') {
        const chargeEnd = anim.chargeEnd || 1.15, novaEnd = anim.novaEnd || 1.4, dur = anim.dur || 3.0;
        if (at < chargeEnd) {
          pose = mixPose(B_READY, B_MOON_CHARGE, easeOutCubic(clamp(at / 0.5, 0, 1)));
          pose.lift = (b.levitate || 0);
          pose.glow = 0.6 + 0.4 * Math.sin(at * 9);
          pose.hair = 3 + Math.sin(t * 6) * 2.5; pose.cape = 8 + Math.sin(t * 5) * 2.5;
        } else if (at < novaEnd) {
          pose = mixPose(B_MOON_CHARGE, B_MOON_NOVA, easeOutQuint(clamp((at - chargeEnd) / 0.1, 0, 1)));
          pose.bodySpin = easeInOut(clamp((at - chargeEnd) / 0.25, 0, 1)) * Math.PI;
          pose.lift = (b.levitate || 0) * 0.5;
        } else {
          pose = mixPose(B_MOON_NOVA, B_MOON_EXH, smooth(clamp((at - novaEnd) / 0.3, 0, 1)));
          pose.bodySpin = 0;
          pose.crouch += Math.sin(at * 7) * 0.4;
        }
      } else if (id === 'gale') {
        // 暴走新招「赤羽旋风」：展翅扇动
        const dur = anim.dur || 2.0;
        const flap = Math.sin(at * 12);
        pose = mixPose(B_READY, B_RAIN_UP, easeOutCubic(clamp(at / 0.25, 0, 1)));
        pose.crouch = (pose.crouch || 0) + 4 + flap * 1.6;
        pose.lean = (pose.lean || 0) - 2;
        pose.hr = [18, -4 + flap * 3, 8];
        pose.hl = [-16, 2 - flap * 3, 6];
        pose.hair = 6 + Math.sin(t * 9) * 3;
        pose.cape = 10 + Math.sin(t * 7) * 4;
        pose.glow = 0.7 + 0.3 * Math.sin(t * 12);
        if (at > dur - 0.35) {
          pose = mixPose(pose, B_READY, smooth(clamp((at - (dur - 0.35)) / 0.35, 0, 1)) * 0.7);
        }
      } else if (id === 'backstep') {
        const slashT = anim.slashT || 0.32;
        if (at < 0.22) pose = mixPose(B_READY, B_BACK_LEAP, easeOutCubic(at / 0.22));
        else if (at < slashT + 0.12) pose = mixPose(B_BACK_LEAP, B_COMBO[0].hit, easeOutQuint(clamp((at - (slashT - 0.08)) / 0.14, 0, 1)));
        else pose = mixPose(B_COMBO[0].hit, B_READY, smooth(clamp((at - slashT - 0.12) / 0.3, 0, 1)));
      } else {
        pose = mixPose(B_READY, B_READY, 0);
      }
    } else if (st === 'stagger') {
      const k = clamp((b.stateT || 0) / 0.12, 0, 1);
      pose = mixPose(B_READY, B_STAGGER, easeOutCubic(k));
      pose.leanS = Math.sin(t * 26) * 1.3 * (1 - clamp((b.stateT || 0) / 1.4, 0, 1));
      pose.crouch += Math.sin(t * 15) * 0.6;
      pose.hair = -4 + Math.sin(t * 9) * 2; pose.cape = -3 + Math.sin(t * 7) * 2;
      if ((b.stateT || 0) > (b.stateDur || 1.5) - 0.25) {
        pose = mixPose(pose, B_READY, smooth(clamp(((b.stateT || 0) - (b.stateDur - 0.25)) / 0.25, 0, 1)) * 0.7);
      }
    } else if (st === 'kneel') {
      const k = clamp((b.stateT || 0) / 0.2, 0, 1);
      pose = mixPose(B_STAGGER, B_KNEEL, easeOutCubic(k));
      pose.bob = Math.sin(t * 4) * 0.7;
      pose.crouch += Math.sin(t * 4) * 0.5;
      pose.hair = 2 + Math.sin(t * 2.2) * 1.5; pose.cape = 2;
    } else if (st === 'phaseTransition') {
      pose = mixPose(B_KNEEL, B_PHASE, smooth(clamp((b.stateT || 0) / 0.8, 0, 1)));
      pose.lift = b.levitate || 0;
      pose.hair = 5 + Math.sin(t * 5) * 3.5; pose.cape = 10 + Math.sin(t * 4) * 3;
      pose.glow = 1; pose.aura = 1;
      if ((b.stateT || 0) > (b.stateDur || 2.6) - 0.5) {
        pose = mixPose(pose, B_READY, smooth(clamp(((b.stateT || 0) - (b.stateDur - 0.5)) / 0.5, 0, 1)) * 0.7);
        pose.lift = (b.levitate || 0) * (1 - clamp(((b.stateT || 0) - (b.stateDur - 0.5)) / 0.5, 0, 1));
      }
    } else if (st === 'recover') {
      const k = clamp((b.stateT || 0) / (b.stateDur || 0.9), 0, 1);
      pose = mixPose(B_KNEEL, B_READY, smooth(clamp(k * 1.25, 0, 1)));
      pose.crouch += Math.sin(t * 5) * 0.4;
      pose.hair = 2 + Math.sin(t * 3) * 1.4; pose.cape = 2;
    } else if (st === 'dead') {
      const k = clamp((b.stateT || 0) / 1.4, 0, 1);
      pose = mixPose(B_KNEEL, B_MOON_EXH, smooth(k));
      pose.alpha = 1 - clamp(((b.stateT || 0) - 1.2) / 1.4, 0, 1);
      pose.hair = 2 + Math.sin(t * 2) * 1.5; pose.cape = 2;
    } else if (st === 'intro') {
      pose = bP({ hr: [12, 10, -6], blade: [0.3, 0.35, 0.88], hair: Math.sin(t * 2) * 2, cape: Math.sin(t * 1.5) * 2 });
    } else {
      const br = Math.sin(t * 2 + (b.seed || 1.3));
      pose = bP({
        bob: br * 0.9, crouch: 0.5 + br * 0.3,
        hr: [13, 12, -15 + br * 0.7], hl: [-11, 5, -18 - br * 0.5],
        blade: [0.48, 0.75, -0.32 + br * 0.02],
      });
    }
    const wind = Math.sin(t * 1.9 + (b.seed || 1.4)) * 2.4 + Math.sin(t * 3.3) * 1.0;
    if (pose.hair === 0 || pose.hair === undefined) pose.hair = wind;
    else if (!['combo', 'thrust', 'leap', 'waves', 'rain', 'illusion', 'bloodMoon', 'gale', 'backstep', 'stagger', 'kneel', 'phaseTransition', 'dead'].includes(st === 'attack' ? anim.id : '__')) pose.hair += wind * 0.4;
    if (!pose.cape) pose.cape = Math.sin(t * 1.6 + 0.8) * 1.8;
    if (b.phase === 2) { pose.glow = Math.max(pose.glow || 0, 0.25 + 0.15 * Math.sin(t * 4)); pose.aura = 1; }
    if (b.berserk) { pose.glow = Math.max(pose.glow || 0, 0.7 + 0.2 * Math.sin(t * 6)); pose.aura = 1; }
    return pose;
  }

  /* ============================================================
   * 绘制基础工具
   * ============================================================ */
  // Q版比例：大头（头高约占全身 37%）、短身短腿、长兵器
  const W_CFG = { kind: 'w', scale: 1.0, hipH: 34, shoulderH: 61, neckH: 65.5, headH: 79, headR: 18.2, shoulderW: 12.2, hipW: 7.0, kneeH: 17.5, bladeLen: 78 };
  const B_CFG = { kind: 'b', scale: 1.12, hipH: 35, shoulderH: 63, neckH: 67.5, headH: 81, headR: 18.4, shoulderW: 13.6, hipW: 7.6, kneeH: 18.0, bladeLen: 88 };

  function stroke(ctx, a, b, color, width, outline, extra = 3.2) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (outline) {
      ctx.strokeStyle = outline; ctx.lineWidth = width + extra * 2;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
  }
  function poly(ctx, pts, fill, outline, lw = 2) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (outline) { ctx.strokeStyle = outline; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke(); }
  }
  function drawTapered(ctx, pts, widths, fill, outline, extra = 3.5) {
    if (pts.length < 2) return;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (outline) {
      ctx.strokeStyle = outline;
      for (let i = 0; i < pts.length - 1; i++) {
        ctx.lineWidth = widths[i] + extra * 2;
        ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[i + 1][0], pts[i + 1][1]); ctx.stroke();
      }
    }
    ctx.strokeStyle = fill;
    for (let i = 0; i < pts.length - 1; i++) {
      ctx.lineWidth = widths[i];
      ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[i + 1][0], pts[i + 1][1]); ctx.stroke();
    }
  }
  function drawFlameEmblem(ctx, cx, cy, r, color, alpha = 1) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha *= alpha;
    ctx.strokeStyle = color; ctx.fillStyle = color;
    ctx.lineWidth = Math.max(1.1, r * 0.16); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // 三瓣火焰 / 凤羽纹
    for (const s of [-1, 0, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * r * 0.32, r * 0.55);
      ctx.bezierCurveTo(s * r * 0.9, r * 0.1, s * r * 0.55 + (s === 0 ? 0 : s * r * 0.25), -r * 0.6, s * r * 0.15, -r * 0.95);
      ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(0, r * 0.15, r * 0.3, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, r * 0.2, r * 0.1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function drawDragonMotif(ctx, cx, cy, r, color, alpha = 0.9) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha *= alpha;
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.2, r * 0.14); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.9, r * 0.5);
    ctx.bezierCurveTo(-r * 0.6, -r * 0.5, -r * 0.05, r * 0.65, r * 0.3, -r * 0.05);
    ctx.bezierCurveTo(r * 0.55, -r * 0.55, r * 0.95, -r * 0.2, r * 0.85, r * 0.35);
    ctx.stroke();
    // 龙首
    ctx.beginPath();
    ctx.moveTo(r * 0.85, r * 0.35);
    ctx.quadraticCurveTo(r * 1.15, r * 0.1, r * 1.02, -r * 0.22);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(r * 0.92, r * 0.02, r * 0.09, 0, Math.PI * 2); ctx.fill();
    // 云纹
    ctx.lineWidth *= 0.75;
    ctx.beginPath(); ctx.arc(-r * 0.65, -r * 0.35, r * 0.24, 0.4, Math.PI * 1.8); ctx.stroke();
    ctx.beginPath(); ctx.arc(r * 0.15, r * 0.6, r * 0.2, 0.1, Math.PI * 1.5); ctx.stroke();
    ctx.beginPath(); ctx.arc(r * 0.62, -r * 0.55, r * 0.18, 0.4, Math.PI * 1.9); ctx.stroke();
    ctx.restore();
  }

  /* ---------------- 披风 / 衣摆 ---------------- */
  function drawCapeW(ctx, P, pose, sc, t, hipH) {
    // Q版无常：红色短战裙后摆（不再拖地），黑红内衬
    const sw = pose.cape || 0;
    const wave = Math.sin(t * 3.1 + 0.5) * 1.4, wave2 = Math.cos(t * 2.7) * 1.4;
    const a = P(-7, -1, hipH + 2), b = P(-13.5 - sw * 0.5, -8, hipH - 14 + wave);
    const m = P(0, -11, hipH - 18 + wave * 0.5), c = P(13.5 + sw * 0.6, -8, hipH - 14 + wave2);
    const d = P(7, -1, hipH + 2);
    const grad = ctx.createLinearGradient(0, a[1], 0, b[1] + 4 * sc);
    grad.addColorStop(0, '#7c1d20'); grad.addColorStop(0.55, '#571319'); grad.addColorStop(1, '#320b12');
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.quadraticCurveTo(b[0] - 4 * sc, (a[1] + b[1]) * 0.5, b[0], b[1]);
    ctx.quadraticCurveTo(m[0] - 3 * sc, m[1] + 4 * sc, m[0], m[1]);
    ctx.quadraticCurveTo(c[0] + 3 * sc, c[1] + 3 * sc, c[0], c[1]);
    ctx.quadraticCurveTo(d[0] + 3 * sc, (c[1] + d[1]) * 0.5, d[0], d[1]);
    ctx.closePath();
    ctx.fillStyle = grad; ctx.fill();
    ctx.strokeStyle = C.ink; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();
    // 金色下摆纹
    ctx.strokeStyle = 'rgba(232,190,108,0.85)'; ctx.lineWidth = 1.5 * sc;
    ctx.beginPath(); ctx.moveTo(b[0] + 2 * sc, b[1] - 2 * sc);
    ctx.quadraticCurveTo(m[0] - 3 * sc, m[1] + 2 * sc, m[0], m[1] - 1 * sc);
    ctx.quadraticCurveTo(c[0] + 3 * sc, c[1] + 2 * sc, c[0] - 2 * sc, c[1] - 2 * sc);
    ctx.stroke();
    // 亮面
    ctx.strokeStyle = 'rgba(216,86,66,0.55)'; ctx.lineWidth = 1.7 * sc;
    ctx.beginPath(); ctx.moveTo(a[0] + 2 * sc, a[1] + 3 * sc);
    ctx.quadraticCurveTo(b[0] + 3 * sc, (a[1] + b[1]) * 0.55, b[0] + 4 * sc, b[1] - 5 * sc);
    ctx.stroke();
  }

  function capeBPoints(P, pose, sc, t, shH) {
    const sw = pose.cape || 0;
    const w1 = Math.sin(t * 2.8 + 0.4) * 2.4, w2 = Math.sin(t * 3.3) * 2.0;
    const a = P(-14.5, -2, shH + 2), b = P(-36 - sw * 0.9, -24, 4 + w1);
    const m1 = P(-14, -29, 2 + w2), m2 = P(8, -30, 2 + w1);
    const c = P(37 + sw * 0.9, -25, 4 + w2), d = P(14.5, -2, shH + 2);
    return { a, b, m1, m2, c, d };
  }
  function drawCapeB(ctx, P, pose, sc, t, shH) {
    const { a, b, m1, m2, c, d } = capeBPoints(P, pose, sc, t, shH);
    const grad = ctx.createLinearGradient(0, a[1], 0, b[1] + 10 * sc);
    grad.addColorStop(0, '#bd332c'); grad.addColorStop(0.5, '#8a1e22'); grad.addColorStop(1, '#4c0e17');
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.bezierCurveTo(a[0] - 14 * sc, a[1] + 30 * sc, b[0] - 4 * sc, b[1] - 34 * sc, b[0], b[1]);
    ctx.bezierCurveTo(b[0] + 10 * sc, b[1] + 7 * sc, m1[0] - 5 * sc, m1[1] - 2 * sc, m1[0], m1[1]);
    ctx.quadraticCurveTo((m1[0] + m2[0]) * 0.5, m1[1] + 8 * sc, m2[0], m2[1]);
    ctx.bezierCurveTo(m2[0] + 6 * sc, m2[1] - 2 * sc, c[0] - 8 * sc, c[1] + 6 * sc, c[0], c[1]);
    ctx.bezierCurveTo(c[0] + 4 * sc, c[1] - 34 * sc, d[0] + 14 * sc, d[1] + 30 * sc, d[0], d[1]);
    ctx.closePath();
    ctx.fillStyle = grad; ctx.fill();
    ctx.strokeStyle = C.ink; ctx.lineWidth = 2.3; ctx.lineJoin = 'round'; ctx.stroke();
    // 金色滚边
    ctx.strokeStyle = 'rgba(236,196,110,0.85)'; ctx.lineWidth = 1.8 * sc; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(b[0] + 2 * sc, b[1] - 1 * sc);
    ctx.bezierCurveTo(b[0] + 11 * sc, b[1] + 4 * sc, m1[0] - 4 * sc, m1[1] - 4 * sc, m1[0], m1[1] - 1.5 * sc);
    ctx.quadraticCurveTo((m1[0] + m2[0]) * 0.5, m1[1] + 5 * sc, m2[0], m2[1] - 1.5 * sc);
    ctx.bezierCurveTo(m2[0] + 6 * sc, m2[1] - 4 * sc, c[0] - 9 * sc, c[1] + 3 * sc, c[0] - 2 * sc, c[1] - 1 * sc);
    ctx.stroke();
    // 暗纹
    ctx.strokeStyle = 'rgba(60,8,14,0.55)'; ctx.lineWidth = 2.4 * sc;
    for (const k of [0.35, 0.55, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(lerp(a[0], b[0], k * 0.8), lerp(a[1], b[1], k));
      ctx.quadraticCurveTo(lerp(a[0], b[0], k) - 4 * sc, lerp(a[1], b[1], k) + 12 * sc, lerp(b[0], m1[0], 0.4), lerp(b[1], m1[1], k * 0.7));
      ctx.stroke();
    }
    // 高光
    ctx.strokeStyle = 'rgba(226,92,70,0.5)'; ctx.lineWidth = 2 * sc;
    ctx.beginPath(); ctx.moveTo(a[0] - 4 * sc, a[1] + 6 * sc);
    ctx.bezierCurveTo(a[0] - 12 * sc, a[1] + 28 * sc, b[0] + 4 * sc, b[1] - 30 * sc, b[0] + 9 * sc, b[1] - 8 * sc);
    ctx.stroke();
  }
  function drawCapeBOverlay(ctx, P, pose, sc, t, shH, hipH) {
    // 背对镜头时覆盖在背部的披风
    const sw = pose.cape || 0;
    const w = Math.sin(t * 2.9) * 1.8;
    const a = P(-14.5, -2, shH + 2), b = P(14.5, -2, shH + 2);
    const c = P(13 + sw * 0.5, -5, hipH - 26 + w), m = P(0, -6, hipH - 31 - w), d = P(-13 + sw * 0.5, -5, hipH - 26 + w);
    const grad = ctx.createLinearGradient(0, a[1], 0, m[1]);
    grad.addColorStop(0, '#b62a28'); grad.addColorStop(0.6, '#861a20'); grad.addColorStop(1, '#5a1018');
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.quadraticCurveTo((a[0] + b[0]) / 2, a[1] - 7 * sc, b[0], b[1]);
    ctx.quadraticCurveTo(b[0] + 5 * sc, (b[1] + c[1]) * 0.5, c[0], c[1]);
    ctx.quadraticCurveTo(c[0] - 6 * sc, c[1] + 6 * sc, m[0], m[1]);
    ctx.quadraticCurveTo(d[0] + 6 * sc, d[1] + 6 * sc, d[0], d[1]);
    ctx.quadraticCurveTo(a[0] - 5 * sc, (a[1] + d[1]) * 0.5, a[0], a[1]);
    ctx.closePath();
    ctx.fillStyle = grad; ctx.fill();
    ctx.strokeStyle = C.ink; ctx.lineWidth = 2.2; ctx.lineJoin = 'round'; ctx.stroke();
    // 背部金龙
    const mid = P(0, -5, shH - 17);
    drawDragonMotif(ctx, mid[0], mid[1], 10.5 * sc, 'rgba(246,206,120,0.92)', 0.95);
    // 下摆金边
    ctx.strokeStyle = 'rgba(240,200,112,0.8)'; ctx.lineWidth = 1.6 * sc;
    ctx.beginPath(); ctx.moveTo(c[0] - 1 * sc, c[1] - 1 * sc); ctx.quadraticCurveTo(c[0] - 6 * sc, c[1] + 4 * sc, m[0], m[1] - 1 * sc);
    ctx.quadraticCurveTo(d[0] + 6 * sc, d[1] + 4 * sc, d[0] + 1 * sc, d[1] - 1 * sc); ctx.stroke();
  }

  /* ---------------- 腿 / 靴 ---------------- */
  function drawLeg(ctx, P, cfg, pose, side, hipH, c, isW, far) {
    const sc = cfg.scale;
    const foot = side < 0 ? pose.footL : pose.footR;
    const hip = P(side * cfg.hipW * 0.82, 0, hipH);
    const knee = P(foot[0] * 0.86, foot[1] * 0.42 + 2.0, cfg.kneeH - c * 0.28 + foot[2] * 0.5);
    const ankle = P(foot[0] * 0.94, foot[1], foot[2] + 7.6);
    const heel = P(foot[0] * 0.94 - 1.2, foot[1] - 3.8, foot[2]);
    const toe = P(foot[0] * 0.94 + 1.4, foot[1] + 8.2, foot[2]);
    const toeTop = P(foot[0] * 0.94 + 1.4, foot[1] + 6.6, foot[2] + 6.0);

    // 大腿（黑色劲装长裤）
    stroke(ctx, hip, knee, isW ? '#1e1d27' : '#221920', 8.8 * sc, C.ink, 2.8 * sc);
    ctx.strokeStyle = isW ? 'rgba(104,98,124,0.55)' : 'rgba(150,74,66,0.45)';
    ctx.lineWidth = 1.6 * sc; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(lerp(hip[0], knee[0], 0.15) - 0.8 * sc, lerp(hip[1], knee[1], 0.15)); ctx.lineTo(lerp(hip[0], knee[0], 0.78) - 0.8 * sc, lerp(hip[1], knee[1], 0.78)); ctx.stroke();

    // 小腿护胫（黑甲 + 红袜口 + 金云纹）
    stroke(ctx, knee, ankle, isW ? '#27252f' : '#241f29', 7.8 * sc, C.ink, 2.6 * sc);
    const sockA = [lerp(knee[0], ankle[0], 0.7), lerp(knee[1], ankle[1], 0.7)];
    const sockB = [lerp(knee[0], ankle[0], 0.95), lerp(knee[1], ankle[1], 0.95)];
    stroke(ctx, sockA, sockB, isW ? '#b9322c' : '#a62729', 7.4 * sc, null, 0);
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 1.2 * sc;
    ctx.beginPath(); ctx.moveTo(sockA[0] - 2.6 * sc, sockA[1] + 1 * sc); ctx.lineTo(sockB[0] - 2.6 * sc, sockB[1] - 0.5 * sc); ctx.stroke();
    // 护胫高光
    ctx.strokeStyle = isW ? 'rgba(120,112,140,0.7)' : 'rgba(246,204,120,0.65)'; ctx.lineWidth = 1.4 * sc;
    ctx.beginPath(); ctx.moveTo(lerp(knee[0], ankle[0], 0.12) - 1.2 * sc, lerp(knee[1], ankle[1], 0.12)); ctx.lineTo(lerp(knee[0], ankle[0], 0.58) - 1.2 * sc, lerp(knee[1], ankle[1], 0.58)); ctx.stroke();
    // 金云纹
    const gm = [lerp(knee[0], ankle[0], 0.36), lerp(knee[1], ankle[1], 0.36)];
    ctx.strokeStyle = C.goldHi; ctx.lineWidth = 1.6 * sc; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(gm[0], gm[1], 2.2 * sc, 0.5, 4.9); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(gm[0] - 3.0 * sc, gm[1] + 1.6 * sc); ctx.quadraticCurveTo(gm[0], gm[1] + 3.4 * sc, gm[0] + 3.0 * sc, gm[1] + 0.9 * sc); ctx.stroke();
    ctx.fillStyle = C.goldHi; ctx.beginPath(); ctx.arc(gm[0] + 0.2 * sc, gm[1] - 0.4 * sc, 1.0 * sc, 0, TAU); ctx.fill();

    // 护膝（Q版大护膝）
    ctx.save();
    ctx.translate(knee[0], knee[1]);
    ctx.rotate(foot[1] * 0.012);
    const krx = isW ? 7.4 * sc : 5.8 * sc, kry = isW ? 5.7 * sc : 4.5 * sc;
    ctx.fillStyle = isW ? '#2b2934' : '#7f1a21'; ctx.strokeStyle = C.ink; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.ellipse(0, 0, krx, kry, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = C.gold; ctx.lineWidth = 1.7 * sc;
    ctx.beginPath(); ctx.ellipse(0, 0, krx * 0.72, kry * 0.68, 0, 0, TAU); ctx.stroke();
    // 高光与铆钉
    ctx.strokeStyle = 'rgba(170,164,190,0.55)'; ctx.lineWidth = 1.5 * sc; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.ellipse(-krx * 0.12, -kry * 0.12, krx * 0.48, kry * 0.42, 0, Math.PI * 1.05, Math.PI * 1.6); ctx.stroke();
    ctx.fillStyle = C.goldHi;
    for (const [dx, dy] of [[-0.55, 0.25], [0.55, 0.25], [-0.42, -0.38], [0.42, -0.38]]) {
      ctx.beginPath(); ctx.arc(dx * krx, dy * kry, 1.05 * sc, 0, TAU); ctx.fill();
    }
    ctx.restore();

    // 战靴：黑靴 + 白鞋头
    ctx.beginPath();
    ctx.moveTo(ankle[0] - 4.9 * sc, ankle[1] - 1 * sc);
    ctx.lineTo(ankle[0] + 4.9 * sc, ankle[1] - 1 * sc);
    ctx.lineTo(toeTop[0] + 3.5 * sc, toeTop[1]);
    ctx.lineTo(toe[0] + 5.2 * sc, toe[1] - 1.6 * sc);
    ctx.quadraticCurveTo(toe[0] + 3.4 * sc, toe[1] + 3.6 * sc, toe[0] - 1.2 * sc, toe[1] + 3.0 * sc);
    ctx.lineTo(heel[0] - 2.8 * sc, heel[1] + 2.4 * sc);
    ctx.quadraticCurveTo(heel[0] - 4.8 * sc, heel[1], ankle[0] - 4.9 * sc, ankle[1] - 1 * sc);
    ctx.closePath();
    ctx.fillStyle = isW ? '#1c1b24' : '#211c26'; ctx.fill();
    ctx.strokeStyle = C.ink; ctx.lineWidth = 2.2; ctx.stroke();
    // 靴面红线 / 金线
    ctx.strokeStyle = isW ? '#b9322c' : C.gold; ctx.lineWidth = 2.0 * sc; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(ankle[0] - 0.5 * sc, ankle[1] + 2.2 * sc); ctx.lineTo(toeTop[0], toeTop[1] + 0.6 * sc); ctx.lineTo(toe[0] + 1.2 * sc, toe[1] - 0.8 * sc); ctx.stroke();
    // 白色鞋头
    ctx.save();
    ctx.translate(toe[0] + 1.2 * sc, toe[1] - 0.2 * sc);
    ctx.rotate(0.06);
    ctx.fillStyle = '#f2eee6'; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(0, 0, 4.1 * sc, 2.8 * sc, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(180,172,160,0.45)'; ctx.beginPath(); ctx.ellipse(0.8 * sc, 1.2 * sc, 2.4 * sc, 0.9 * sc, 0, 0, TAU); ctx.fill();
    ctx.restore();
    // 白色鞋底
    ctx.strokeStyle = 'rgba(240,236,228,0.9)'; ctx.lineWidth = 1.8 * sc; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(heel[0] - 2.2 * sc, heel[1] + 2.7 * sc); ctx.lineTo(toe[0] - 1.2 * sc, toe[1] + 3.2 * sc); ctx.stroke();
    // 靴口金边
    ctx.strokeStyle = isW ? C.goldHi : '#f1cc82'; ctx.lineWidth = 1.7 * sc;
    ctx.beginPath(); ctx.moveTo(ankle[0] - 4.6 * sc, ankle[1] + 0.4 * sc); ctx.lineTo(ankle[0] + 4.6 * sc, ankle[1] + 0.4 * sc); ctx.stroke();
  }

  /* ---------------- 手臂 ---------------- */
  function drawArm(ctx, sh, el, hand, sideSign, cfg, isW, far) {
    const sc = cfg.scale;
    const dx = hand[0] - el[0], dy = hand[1] - el[1], l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l, ny = dx / l;
    if (isW) {
      // 红色上袖
      stroke(ctx, sh, el, far ? '#8b221f' : C.red, 8.2 * sc, C.ink, 2.8 * sc);
      ctx.strokeStyle = far ? 'rgba(196,70,54,0.45)' : 'rgba(232,104,80,0.75)'; ctx.lineWidth = 1.8 * sc; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(lerp(sh[0], el[0], 0.15), lerp(sh[1], el[1], 0.15) - 1.3 * sc); ctx.lineTo(lerp(sh[0], el[0], 0.8), lerp(sh[1], el[1], 0.8) - 1.3 * sc); ctx.stroke();
      // 黑甲护腕
      stroke(ctx, el, hand, far ? '#23212a' : '#2e2b36', 7.3 * sc, C.ink, 2.6 * sc);
      ctx.strokeStyle = 'rgba(134,126,152,0.6)'; ctx.lineWidth = 1.4 * sc;
      ctx.beginPath(); ctx.moveTo(lerp(el[0], hand[0], 0.2) - 0.9 * sc, lerp(el[1], hand[1], 0.2)); ctx.lineTo(lerp(el[0], hand[0], 0.78) - 0.9 * sc, lerp(el[1], hand[1], 0.78)); ctx.stroke();
      // 护腕金饰
      const gx = lerp(el[0], hand[0], 0.46), gy = lerp(el[1], hand[1], 0.46);
      ctx.save(); ctx.translate(gx, gy); ctx.rotate(Math.atan2(dy, dx));
      ctx.fillStyle = C.gold; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(0, -3.2 * sc); ctx.lineTo(2.6 * sc, 0); ctx.lineTo(0, 3.2 * sc); ctx.lineTo(-2.6 * sc, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.goldHi; ctx.beginPath(); ctx.arc(0, 0, 1.0 * sc, 0, TAU); ctx.fill();
      ctx.restore();
      // 金腕环
      const cx = lerp(el[0], hand[0], 0.84), cy = lerp(el[1], hand[1], 0.84);
      ctx.strokeStyle = C.goldHi; ctx.lineWidth = 2.4 * sc;
      ctx.beginPath(); ctx.moveTo(cx + nx * 4.2 * sc, cy + ny * 4.2 * sc); ctx.lineTo(cx - nx * 4.2 * sc, cy - ny * 4.2 * sc); ctx.stroke();
      // 手
      ctx.fillStyle = C.skin; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.7;
      ctx.beginPath(); ctx.arc(hand[0], hand[1], 4.4 * sc, 0, TAU); ctx.fill(); ctx.stroke();
    } else {
      // 红岚：红色宽袖
      stroke(ctx, sh, el, far ? '#8b1c20' : '#b52c27', 12.0 * sc, C.ink, 3.0 * sc);
      ctx.strokeStyle = far ? 'rgba(205,80,60,0.4)' : 'rgba(236,108,82,0.72)'; ctx.lineWidth = 2.2 * sc; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(lerp(sh[0], el[0], 0.12), lerp(sh[1], el[1], 0.12) - 1.5 * sc); ctx.lineTo(lerp(sh[0], el[0], 0.82), lerp(sh[1], el[1], 0.82) - 1.5 * sc); ctx.stroke();
      // 垂袖
      const mid = [(el[0] + hand[0]) / 2, (el[1] + hand[1]) / 2];
      const drape = [
        [el[0] - 2 * sc, el[1] + 3 * sc],
        [hand[0] + 2 * sc, hand[1] + 1 * sc],
        [hand[0] + 2 * sc, hand[1] + 9 * sc],
        [mid[0] + 2 * sc, mid[1] + 17 * sc],
        [el[0] - 5 * sc, el[1] + 12 * sc],
      ];
      const grad = ctx.createLinearGradient(0, el[1], 0, mid[1] + 18 * sc);
      grad.addColorStop(0, far ? '#7f191e' : '#ab2726'); grad.addColorStop(1, '#5a1018');
      ctx.beginPath(); ctx.moveTo(drape[0][0], drape[0][1]);
      ctx.quadraticCurveTo(drape[1][0], drape[1][1], drape[2][0], drape[2][1]);
      ctx.quadraticCurveTo(drape[3][0] + 3 * sc, drape[3][1] - 4 * sc, drape[3][0], drape[3][1]);
      ctx.quadraticCurveTo(drape[4][0] - 2 * sc, drape[4][1] - 2 * sc, drape[0][0], drape[0][1]);
      ctx.closePath(); ctx.fillStyle = grad; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.strokeStyle = 'rgba(244,204,116,0.9)'; ctx.lineWidth = 1.6 * sc;
      ctx.beginPath(); ctx.moveTo(drape[2][0] - 1 * sc, drape[2][1] - 1.5 * sc); ctx.quadraticCurveTo(drape[3][0] + 1 * sc, drape[3][1] - 5 * sc, drape[3][0] + 1 * sc, drape[3][1] - 2 * sc); ctx.stroke();
      // 前臂袖
      stroke(ctx, el, hand, far ? '#8d1c21' : '#b72d29', 9.0 * sc, C.ink, 2.9 * sc);
      ctx.strokeStyle = 'rgba(238,112,86,0.68)'; ctx.lineWidth = 1.8 * sc;
      ctx.beginPath(); ctx.moveTo(lerp(el[0], hand[0], 0.2) - 1 * sc, lerp(el[1], hand[1], 0.2)); ctx.lineTo(lerp(el[0], hand[0], 0.82) - 1 * sc, lerp(el[1], hand[1], 0.82)); ctx.stroke();
      // 黑金袖口
      const cx = lerp(el[0], hand[0], 0.84), cy = lerp(el[1], hand[1], 0.84);
      ctx.strokeStyle = '#2a1f2a'; ctx.lineWidth = 4.2 * sc;
      ctx.beginPath(); ctx.moveTo(cx + nx * 4.8 * sc, cy + ny * 4.8 * sc); ctx.lineTo(cx - nx * 4.8 * sc, cy - ny * 4.8 * sc); ctx.stroke();
      ctx.strokeStyle = C.goldHi; ctx.lineWidth = 2.0 * sc;
      ctx.beginPath(); ctx.moveTo(cx + nx * 5.0 * sc, cy + ny * 5.0 * sc); ctx.lineTo(cx - nx * 5.0 * sc, cy - ny * 5.0 * sc); ctx.stroke();
      ctx.fillStyle = '#fbe7d8'; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.7;
      ctx.beginPath(); ctx.arc(hand[0], hand[1], 4.4 * sc, 0, TAU); ctx.fill(); ctx.stroke();
    }
  }

  /* ---------------- 肩甲 ---------------- */
  function drawPauldron(ctx, pt, outSign, cfg, isW) {
    const sc = cfg.scale;
    const layers = isW
      ? [[0, 0, 9.2, 6.6, C.iron, C.gold], [outSign * 2.4 * sc, 3.6 * sc, 8.2, 5.4, '#25222c', C.goldLo], [outSign * 4.4 * sc, 6.8 * sc, 6.4, 4.2, '#1b1920', C.goldLo]]
      : [[0, 0, 10.8, 7.0, '#b82e28', C.goldHi], [outSign * 2.8 * sc, 4.0 * sc, 9.4, 5.8, '#982123', C.gold], [outSign * 5.0 * sc, 7.4 * sc, 7.4, 4.6, '#7c191e', C.goldLo]];
    for (let i = 0; i < layers.length; i++) {
      const [dx, dy, rx, ry, fill, rim] = layers[i];
      ctx.save();
      ctx.translate(pt[0] + dx * sc, pt[1] + dy);
      ctx.rotate(outSign * 0.28);
      ctx.beginPath(); ctx.ellipse(0, 0, rx * sc, ry * sc, 0, 0, TAU);
      ctx.fillStyle = fill; ctx.fill();
      ctx.strokeStyle = C.ink; ctx.lineWidth = 2.4; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, -0.6 * sc, rx * 0.82 * sc, ry * 0.72 * sc, 0, Math.PI * 1.05, Math.PI * 1.95);
      ctx.strokeStyle = rim; ctx.lineWidth = 1.9 * sc; ctx.lineCap = 'round'; ctx.stroke();
      if (isW && i === 0) {
        // 玄铁肩甲 + 金色护板
        ctx.fillStyle = 'rgba(170,164,190,0.6)';
        ctx.beginPath(); ctx.arc(-3.2 * sc, -2.2 * sc, 1.2 * sc, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(3.4 * sc, -1.8 * sc, 1.1 * sc, 0, TAU); ctx.fill();
        const gg = ctx.createLinearGradient(0, -5 * sc, 0, 0);
        gg.addColorStop(0, C.goldHi); gg.addColorStop(1, C.goldLo);
        ctx.fillStyle = gg; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-4.2 * sc, -4.6 * sc, 8.4 * sc, 4.2 * sc, 1.4 * sc) : ctx.rect(-4.2 * sc, -4.6 * sc, 8.4 * sc, 4.2 * sc); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(110,64,20,0.75)'; ctx.beginPath(); ctx.arc(0, -2.5 * sc, 1.0 * sc, 0, TAU); ctx.fill();
      } else if (!isW && i === 0) {
        drawDragonMotif(ctx, 0, -0.5 * sc, 4.8 * sc, C.goldHi, 0.92);
      }
      ctx.restore();
    }
  }

  /* ---------------- 头发 / 头饰 ---------------- */
  function drawPonytail(ctx, cfg, P, pose, t, topP) {
    const isW = cfg.kind === 'w', sc = cfg.scale;
    const sw = pose.hair || 0, c = (pose.crouch || 0) * 0.82, bob = pose.bob || 0, lean = pose.lean || 0, H = cfg.headH;
    if (isW) {
      // Q版无常：超粗高马尾，从发髻向上拱起再垂落到身侧
      const pts = [
        topP,
        P(sw * 0.15 - 3.2, lean - 6, H + 17 - c + bob),
        P(sw * 0.42 - 8.2, lean - 12, H + 12 - c + bob),
        P(sw * 0.78 - 11.6, lean - 16, H - 5 - c + bob),
        P(sw * 1.08 - 13.2, lean - 17, H - 27 - c + bob),
        P(sw * 1.30 - 12.6, lean - 16, H - 48 - c + bob),
      ];
      drawTapered(ctx, pts, [11.2 * sc, 12.6 * sc, 11.4 * sc, 9.2 * sc, 6.6 * sc, 2.8 * sc], C.hair, C.ink, 3.2 * sc);
      // 大块发丝高光
      ctx.strokeStyle = C.hairHi; ctx.lineWidth = 3.0 * sc; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(pts[1][0] - 2.4 * sc, pts[1][1] + 0.5 * sc);
      ctx.quadraticCurveTo(pts[2][0] - 2.8 * sc, pts[2][1] + 1 * sc, pts[3][0] - 2.4 * sc, pts[3][1] + 2 * sc); ctx.stroke();
      ctx.strokeStyle = 'rgba(196,190,214,0.75)'; ctx.lineWidth = 1.8 * sc;
      ctx.beginPath(); ctx.moveTo(pts[1][0] - 4.2 * sc, pts[1][1] + 0.2 * sc);
      ctx.quadraticCurveTo(pts[2][0] - 4.8 * sc, pts[2][1] + 0.5 * sc, pts[3][0] - 4.2 * sc, pts[3][1] + 1.5 * sc); ctx.stroke();
      ctx.strokeStyle = 'rgba(128,120,148,0.8)'; ctx.lineWidth = 1.8 * sc;
      ctx.beginPath(); ctx.moveTo(pts[2][0] + 2.8 * sc, pts[2][1] + 1.5 * sc); ctx.quadraticCurveTo(pts[3][0] + 3.2 * sc, pts[3][1], pts[4][0] + 1.6 * sc, pts[4][1] - 2 * sc); ctx.stroke();
      ctx.strokeStyle = 'rgba(12,10,16,0.85)'; ctx.lineWidth = 1.4 * sc;
      ctx.beginPath(); ctx.moveTo(pts[2][0] + 0.2 * sc, pts[2][1] + 2 * sc); ctx.quadraticCurveTo(pts[3][0] + 0.4 * sc, pts[3][1], pts[4][0] + 0.2 * sc, pts[4][1] - 1 * sc); ctx.stroke();
    } else {
      // Q版红岚：长白发垂落至脚边
      const pts = [
        topP,
        P(sw * 0.3, lean - 8, H + 15 - c + bob),
        P(sw * 0.8 + 3, lean - 19, H + 3 - c + bob),
        P(sw * 1.2 + 5, lean - 27, H - 22 - c + bob),
        P(sw * 1.5 + 7, lean - 31, H - 48 - c + bob),
        P(sw * 1.7 + 8, lean - 30, H - 69 - c + bob),
      ];
      const widths = [11.6 * sc, 12.4 * sc, 11.6 * sc, 10.2 * sc, 8.0 * sc, 3.4 * sc];
      drawTapered(ctx, pts, widths, '#f4f2ed', '#6d6878', 3.0 * sc);
      // 阴影发束
      ctx.strokeStyle = '#c7c2d2'; ctx.lineCap = 'round';
      for (let i = 1; i < pts.length - 1; i++) {
        ctx.lineWidth = (2.8 - i * 0.25) * sc;
        ctx.beginPath(); ctx.moveTo(pts[i][0] + 2.6 * sc, pts[i][1] + 0.8 * sc); ctx.lineTo(pts[i + 1][0] + 2.2 * sc, pts[i + 1][1] + 0.6 * sc); ctx.stroke();
      }
      // 高光
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.2 * sc;
      ctx.beginPath(); ctx.moveTo(pts[1][0] - 2.0 * sc, pts[1][1] - 1 * sc);
      ctx.quadraticCurveTo(pts[2][0] - 2.6 * sc, pts[2][1] - 1.5 * sc, pts[3][0] - 2.2 * sc, pts[3][1] + 2 * sc); ctx.stroke();
      // 分股细发丝
      ctx.strokeStyle = 'rgba(246,244,238,0.9)'; ctx.lineWidth = 2.4 * sc;
      ctx.beginPath(); ctx.moveTo(pts[2][0] + 4.4 * sc, pts[2][1] + 2 * sc);
      ctx.quadraticCurveTo(pts[3][0] + 9 * sc + sw, pts[3][1] - 2 * sc, pts[4][0] + 8 * sc + sw * 0.5, pts[4][1] - 6 * sc); ctx.stroke();
      ctx.strokeStyle = '#777284'; ctx.lineWidth = 1.4 * sc;
      ctx.beginPath(); ctx.moveTo(pts[3][0] + 2 * sc, pts[3][1] + 2 * sc); ctx.quadraticCurveTo(pts[4][0] + 2 * sc, pts[4][1], pts[5][0], pts[5][1] + 1 * sc); ctx.stroke();
    }
  }

  function drawCrown(ctx, cfg, P, pose, topP) {
    const isW = cfg.kind === 'w', sc = cfg.scale;
    const c = (pose.crouch || 0) * 0.82, bob = pose.bob || 0, lean = pose.lean || 0;
    const cx = topP[0], cy = topP[1];
    if (isW) {
      // 黑色高发髻 + 金色发环 + 金簪
      ctx.fillStyle = C.hair; ctx.strokeStyle = C.ink; ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.ellipse(cx, cy - 2.6 * sc, 6.9 * sc, 6.3 * sc, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = C.hairHi; ctx.lineWidth = 2.2 * sc; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(cx, cy - 2.6 * sc, 4.6 * sc, Math.PI * 1.05, Math.PI * 1.62); ctx.stroke();
      ctx.strokeStyle = 'rgba(196,190,214,0.7)'; ctx.lineWidth = 1.2 * sc;
      ctx.beginPath(); ctx.arc(cx, cy - 2.6 * sc, 3.4 * sc, Math.PI * 1.12, Math.PI * 1.5); ctx.stroke();
      // 金色发环
      const rg = ctx.createLinearGradient(cx - 7 * sc, 0, cx + 7 * sc, 0);
      rg.addColorStop(0, C.goldHi); rg.addColorStop(0.5, C.gold); rg.addColorStop(1, C.goldLo);
      ctx.strokeStyle = C.ink; ctx.lineWidth = 6.0 * sc;
      ctx.beginPath(); ctx.moveTo(cx - 6.6 * sc, cy + 2.4 * sc); ctx.quadraticCurveTo(cx, cy + 5.8 * sc, cx + 6.6 * sc, cy + 2.4 * sc); ctx.stroke();
      ctx.strokeStyle = rg; ctx.lineWidth = 3.8 * sc;
      ctx.beginPath(); ctx.moveTo(cx - 6.4 * sc, cy + 2.2 * sc); ctx.quadraticCurveTo(cx, cy + 5.4 * sc, cx + 6.4 * sc, cy + 2.2 * sc); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,246,214,0.85)'; ctx.lineWidth = 1.2 * sc;
      ctx.beginPath(); ctx.moveTo(cx - 5.2 * sc, cy + 2.4 * sc); ctx.quadraticCurveTo(cx, cy + 4.6 * sc, cx + 5.2 * sc, cy + 2.4 * sc); ctx.stroke();
      // 金簪
      ctx.strokeStyle = C.goldHi; ctx.lineWidth = 2.2 * sc; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx - 8.5 * sc, cy - 3.2 * sc); ctx.lineTo(cx + 8.5 * sc, cy - 5.2 * sc); ctx.stroke();
      ctx.fillStyle = C.gold; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(cx - 8.8 * sc, cy - 3.1 * sc, 1.8 * sc, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx + 8.8 * sc, cy - 5.2 * sc, 1.8 * sc, 0, TAU); ctx.fill(); ctx.stroke();
    } else {
      // 白发发髻
      ctx.fillStyle = '#f5f3ee'; ctx.strokeStyle = '#6d6878'; ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.ellipse(cx, cy - 1.6 * sc, 7.1 * sc, 6.2 * sc, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.0 * sc; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(cx, cy - 1.6 * sc, 4.7 * sc, Math.PI * 1.05, Math.PI * 1.6); ctx.stroke();
      // 长金簪
      ctx.strokeStyle = C.ink; ctx.lineWidth = 5.0 * sc;
      ctx.beginPath(); ctx.moveTo(cx - 17 * sc, cy - 2.4 * sc); ctx.lineTo(cx + 17 * sc, cy - 5.0 * sc); ctx.stroke();
      const pg = ctx.createLinearGradient(cx - 17 * sc, 0, cx + 17 * sc, 0);
      pg.addColorStop(0, C.goldHi); pg.addColorStop(0.5, C.gold); pg.addColorStop(1, C.goldLo);
      ctx.strokeStyle = pg; ctx.lineWidth = 2.6 * sc;
      ctx.beginPath(); ctx.moveTo(cx - 17 * sc, cy - 2.4 * sc); ctx.lineTo(cx + 17 * sc, cy - 5.0 * sc); ctx.stroke();
      ctx.fillStyle = C.gold; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(cx - 17.5 * sc, cy - 2.3 * sc, 2.2 * sc, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(cx + 17.5 * sc, cy - 5.2 * sc, 2.6 * sc, 1.8 * sc, -0.2, 0, TAU); ctx.fill(); ctx.stroke();
      // 冠座
      const bg = ctx.createLinearGradient(0, cy - 8 * sc, 0, cy - 2 * sc);
      bg.addColorStop(0, C.goldHi); bg.addColorStop(1, C.goldLo);
      ctx.fillStyle = bg; ctx.strokeStyle = C.ink; ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(cx - 8.8 * sc, cy - 7.6 * sc, 17.6 * sc, 4.2 * sc, 1.8 * sc) : ctx.rect(cx - 8.8 * sc, cy - 7.6 * sc, 17.6 * sc, 4.2 * sc); ctx.fill(); ctx.stroke();
      // 五瓣金冠叶
      const leaves = [[-8.4, 6.4, 3.1], [-4.4, 9.4, 3.5], [0, 12.2, 4.3], [4.4, 9.4, 3.5], [8.4, 6.4, 3.1]];
      for (const [dx, hh, ww] of leaves) {
        const x = cx + dx * sc, y = cy - 6.2 * sc;
        ctx.beginPath();
        ctx.moveTo(x, y + 1.6 * sc);
        ctx.quadraticCurveTo(x - ww * sc, y - hh * 0.42 * sc, x + dx * 0.24 * sc, y - hh * sc);
        ctx.quadraticCurveTo(x + ww * sc, y - hh * 0.42 * sc, x, y + 1.6 * sc);
        ctx.closePath();
        const g = ctx.createLinearGradient(x, y - hh * sc, x, y + 2 * sc);
        g.addColorStop(0, C.goldHi); g.addColorStop(0.55, C.gold); g.addColorStop(1, C.goldLo);
        ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.9; ctx.stroke();
        ctx.strokeStyle = 'rgba(255,244,206,0.75)'; ctx.lineWidth = 1.1 * sc;
        ctx.beginPath(); ctx.moveTo(x, y + 0.4 * sc); ctx.lineTo(x + dx * 0.16 * sc, y - hh * 0.72 * sc); ctx.stroke();
      }
      // 中央红宝石
      ctx.fillStyle = '#c02f2c'; ctx.strokeStyle = C.goldHi; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.ellipse(cx, cy - 8.6 * sc, 2.7 * sc, 3.1 * sc, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,220,200,0.85)'; ctx.beginPath(); ctx.ellipse(cx - 0.8 * sc, cy - 9.6 * sc, 0.8 * sc, 1.0 * sc, -0.4, 0, TAU); ctx.fill();
    }
  }

  function drawHead(ctx, cfg, P, pose, t, fx, fy, head, neck, topP, mode) {
    const isW = cfg.kind === 'w', sc = cfg.scale, R = cfg.headR * sc;
    const hx = head[0], hy = head[1];
    const tilt = pose.headTilt || 0;
    const skinTop = isW ? '#fdece0' : '#fef2e8', skinBot = isW ? '#f3cfbf' : '#f2d6c6';
    const hairCol = isW ? C.hair : '#f4f2ed', hairLine = isW ? C.ink : '#6d6878';
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(tilt);
    ctx.translate(-hx, -hy);

    // 脖颈
    stroke(ctx, neck, [hx, hy + R * 0.6], isW ? C.skin : '#f8e6d8', 6.6 * sc, C.ink, 2.8 * sc);

    // 大眼（Q版深红瞳）
    const drawFrontEye = (s) => {
      const ex = hx + s * 0.37 * R, ey = hy + 0.10 * R;
      ctx.save();
      ctx.fillStyle = '#fffaf5';
      ctx.beginPath(); ctx.ellipse(ex, ey, 0.275 * R, 0.19 * R, s * 0.05, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(40,22,28,0.28)'; ctx.lineWidth = 1.0 * sc; ctx.stroke();
      const ig = ctx.createLinearGradient(0, ey - 0.2 * R, 0, ey + 0.2 * R);
      ig.addColorStop(0, '#3a1118'); ig.addColorStop(0.42, isW ? '#7c2128' : '#8f2428'); ig.addColorStop(0.8, isW ? '#b23a37' : '#bf4039'); ig.addColorStop(1, '#6b1920');
      ctx.fillStyle = ig; ctx.beginPath(); ctx.ellipse(ex + s * 0.015 * R, ey + 0.02 * R, 0.17 * R, 0.19 * R, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(28,8,12,0.5)'; ctx.lineWidth = 0.9 * sc; ctx.stroke();
      ctx.fillStyle = '#1b090d'; ctx.beginPath(); ctx.ellipse(ex + s * 0.015 * R, ey + 0.035 * R, 0.082 * R, 0.1 * R, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.96)'; ctx.beginPath(); ctx.arc(ex - s * 0.055 * R, ey - 0.075 * R, 0.062 * R, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(ex + s * 0.07 * R, ey + 0.09 * R, 0.03 * R, 0, TAU); ctx.fill();
      // 上眼线 + 眼尾
      ctx.strokeStyle = '#120e16'; ctx.lineWidth = 2.8 * sc; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(ex - s * 0.3 * R, ey - 0.09 * R);
      ctx.quadraticCurveTo(ex - s * 0.04 * R, ey - 0.27 * R, ex + s * 0.27 * R, ey - 0.12 * R);
      ctx.quadraticCurveTo(ex + s * 0.35 * R, ey - 0.16 * R, ex + s * 0.42 * R, ey - 0.25 * R); ctx.stroke();
      // 下眼线
      ctx.lineWidth = 1.4 * sc; ctx.strokeStyle = 'rgba(40,20,26,0.75)';
      ctx.beginPath(); ctx.moveTo(ex - s * 0.16 * R, ey + 0.2 * R); ctx.quadraticCurveTo(ex, ey + 0.245 * R, ex + s * 0.16 * R, ey + 0.2 * R); ctx.stroke();
      // 赤色眼影
      ctx.strokeStyle = 'rgba(196,74,70,0.55)'; ctx.lineWidth = 2.0 * sc;
      ctx.beginPath(); ctx.moveTo(ex + s * 0.24 * R, ey + 0.03 * R); ctx.lineTo(ex + s * 0.4 * R, ey - 0.05 * R); ctx.stroke();
      // 眉
      ctx.strokeStyle = isW ? '#221b26' : '#4c3539'; ctx.lineWidth = 2.5 * sc;
      ctx.beginPath(); ctx.moveTo(ex - s * 0.28 * R, ey - 0.43 * R); ctx.quadraticCurveTo(ex, ey - 0.53 * R, ex + s * 0.28 * R, ey - 0.4 * R); ctx.stroke();
      ctx.restore();
    };

    if (mode === 'front') {
      // 大耳朵
      for (const s of [-1, 1]) {
        ctx.fillStyle = isW ? '#fbe3d3' : '#fbe9dc'; ctx.strokeStyle = C.ink; ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.ellipse(hx + s * 0.93 * R, hy + 0.14 * R, 0.22 * R, 0.34 * R, s * 0.1, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = 'rgba(170,100,96,0.55)'; ctx.lineWidth = 1.4 * sc;
        ctx.beginPath(); ctx.arc(hx + s * 0.95 * R, hy + 0.15 * R, 0.12 * R, Math.PI * 0.5, Math.PI * 1.5, s < 0); ctx.stroke();
      }
      // 脸
      const g = ctx.createLinearGradient(0, hy - R, 0, hy + R);
      g.addColorStop(0, skinTop); g.addColorStop(1, skinBot);
      ctx.beginPath();
      ctx.moveTo(hx - 0.88 * R, hy - 0.1 * R);
      ctx.quadraticCurveTo(hx - 0.95 * R, hy + 0.45 * R, hx - 0.46 * R, hy + 0.82 * R);
      ctx.quadraticCurveTo(hx, hy + 1.09 * R, hx + 0.46 * R, hy + 0.82 * R);
      ctx.quadraticCurveTo(hx + 0.95 * R, hy + 0.45 * R, hx + 0.88 * R, hy - 0.1 * R);
      ctx.quadraticCurveTo(hx + 0.72 * R, hy - 0.98 * R, hx, hy - 1.03 * R);
      ctx.quadraticCurveTo(hx - 0.72 * R, hy - 0.98 * R, hx - 0.88 * R, hy - 0.1 * R);
      ctx.closePath(); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2.2; ctx.stroke();
      // 腮红
      ctx.fillStyle = 'rgba(244,138,138,0.3)';
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(hx + s * 0.54 * R, hy + 0.48 * R, 0.27 * R, 0.15 * R, 0, 0, TAU); ctx.fill(); }
      // 红岚：白色额带（在刘海之下）
      if (!isW) {
        const by = hy - 0.34 * R;
        ctx.fillStyle = '#f8f4ec'; ctx.strokeStyle = '#4f3430'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(hx - 0.82 * R, by - 0.09 * R, 1.64 * R, 0.19 * R, 0.05 * R) : ctx.rect(hx - 0.82 * R, by - 0.09 * R, 1.64 * R, 0.19 * R); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#6b3a2e'; ctx.lineWidth = 2.0 * sc;
        ctx.beginPath(); ctx.moveTo(hx - 0.8 * R, by + 0.085 * R); ctx.lineTo(hx + 0.8 * R, by + 0.085 * R); ctx.stroke();
      }
      // 眼睛
      drawFrontEye(-1); drawFrontEye(1);
      // 鼻
      ctx.strokeStyle = 'rgba(120,74,78,0.65)'; ctx.lineWidth = 1.5 * sc; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(hx - 0.02 * R, hy + 0.35 * R); ctx.quadraticCurveTo(hx + 0.03 * R, hy + 0.41 * R, hx + 0.08 * R, hy + 0.37 * R); ctx.stroke();
      // 小嘴（认真、微微抿起）
      ctx.strokeStyle = '#7c2c34'; ctx.lineWidth = 2.0 * sc; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(hx - 0.14 * R, hy + 0.64 * R); ctx.quadraticCurveTo(hx, hy + 0.59 * R, hx + 0.14 * R, hy + 0.64 * R); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,220,210,0.5)'; ctx.lineWidth = 1.2 * sc;
      ctx.beginPath(); ctx.moveTo(hx - 0.06 * R, hy + 0.69 * R); ctx.quadraticCurveTo(hx, hy + 0.71 * R, hx + 0.06 * R, hy + 0.69 * R); ctx.stroke();
      // 头发
      drawHairFront(ctx, cfg, hx, hy, R, isW, topP);
      // 红岚：棕色发带（压在白发上）
      if (!isW) {
        ctx.strokeStyle = '#6b3a2e'; ctx.lineWidth = 3.0 * sc; ctx.lineCap = 'round';
        for (const [yy, a0, a1] of [[-0.5, -0.98, 0.98], [-0.68, -0.92, 0.92]]) {
          ctx.beginPath(); ctx.moveTo(hx + a0 * R, hy + (yy + 0.08) * R);
          ctx.quadraticCurveTo(hx, hy + (yy - 0.1) * R, hx + a1 * R, hy + (yy + 0.08) * R); ctx.stroke();
        }
      }
    } else if (mode === 'back') {
      // 后脑头发
      ctx.fillStyle = hairCol; ctx.strokeStyle = hairLine; ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.ellipse(hx, hy, 1.0 * R, 1.06 * R, 0, 0, TAU); ctx.fill(); ctx.stroke();
      // 耳朵
      ctx.fillStyle = isW ? '#f6dccb' : '#f6e2d4'; ctx.strokeStyle = C.ink; ctx.lineWidth = 2.0;
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(hx + s * 0.97 * R, hy + 0.16 * R, 0.2 * R, 0.32 * R, 0, 0, TAU); ctx.fill(); ctx.stroke(); }
      // 发丝
      ctx.strokeStyle = isW ? 'rgba(112,104,130,0.8)' : '#c9c4d2'; ctx.lineWidth = 2.0 * sc; ctx.lineCap = 'round';
      for (const dx of [-0.5, 0, 0.5]) {
        ctx.beginPath(); ctx.moveTo(hx + dx * R, hy - 0.78 * R); ctx.quadraticCurveTo(hx + dx * 1.25 * R, hy - 0.1 * R, hx + dx * 0.9 * R, hy + 0.78 * R); ctx.stroke();
      }
      ctx.strokeStyle = isW ? 'rgba(206,200,224,0.75)' : '#ffffff'; ctx.lineWidth = 1.8 * sc;
      ctx.beginPath(); ctx.moveTo(hx - 0.35 * R, hy - 0.66 * R); ctx.quadraticCurveTo(hx - 0.58 * R, hy, hx - 0.38 * R, hy + 0.5 * R); ctx.stroke();
      // 红岚后脑发带
      if (!isW) {
        ctx.strokeStyle = '#6b3a2e'; ctx.lineWidth = 3.0 * sc; ctx.lineCap = 'round';
        for (const yy of [-0.42, -0.62]) {
          ctx.beginPath(); ctx.moveTo(hx - 0.96 * R, hy + (yy + 0.08) * R);
          ctx.quadraticCurveTo(hx, hy + (yy - 0.1) * R, hx + 0.96 * R, hy + (yy + 0.08) * R); ctx.stroke();
        }
      }
    } else {
      // 侧脸
      const dir = fx >= 0 ? 1 : -1;
      const faceX = hx + dir * 0.16 * R;
      // 后耳
      ctx.fillStyle = isW ? '#fbe3d3' : '#fbe9dc'; ctx.strokeStyle = C.ink; ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.ellipse(hx - dir * 0.42 * R, hy + 0.15 * R, 0.2 * R, 0.32 * R, 0, 0, TAU); ctx.fill(); ctx.stroke();
      // 脸
      const g = ctx.createLinearGradient(0, hy - R, 0, hy + R);
      g.addColorStop(0, skinTop); g.addColorStop(1, skinBot);
      ctx.beginPath(); ctx.ellipse(faceX, hy + 0.06 * R, 0.8 * R, 1.0 * R, 0, 0, TAU); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2.2; ctx.stroke();
      // 鼻尖
      ctx.beginPath(); ctx.moveTo(faceX + dir * 0.74 * R, hy + 0.14 * R); ctx.lineTo(faceX + dir * 0.96 * R, hy + 0.32 * R); ctx.lineTo(faceX + dir * 0.7 * R, hy + 0.38 * R); ctx.closePath(); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.8; ctx.stroke();
      // 腮红
      ctx.fillStyle = 'rgba(244,138,138,0.28)';
      ctx.beginPath(); ctx.ellipse(faceX + dir * 0.28 * R, hy + 0.5 * R, 0.25 * R, 0.14 * R, 0, 0, TAU); ctx.fill();
      // 红岚侧脸额带
      if (!isW) {
        const by = hy - 0.34 * R;
        ctx.fillStyle = '#f8f4ec'; ctx.strokeStyle = '#4f3430'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(faceX - 0.72 * R + dir * 0.06 * R, by - 0.09 * R, 1.44 * R, 0.19 * R, 0.05 * R) : ctx.rect(faceX - 0.72 * R, by - 0.09 * R, 1.44 * R, 0.19 * R); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#6b3a2e'; ctx.lineWidth = 2.0 * sc;
        ctx.beginPath(); ctx.moveTo(faceX - 0.7 * R + dir * 0.06 * R, by + 0.085 * R); ctx.lineTo(faceX + 0.7 * R + dir * 0.06 * R, by + 0.085 * R); ctx.stroke();
      }
      // 大眼（侧）
      const ex = faceX + dir * 0.34 * R, ey = hy + 0.1 * R;
      ctx.fillStyle = '#fffaf5';
      ctx.beginPath(); ctx.ellipse(ex, ey, 0.23 * R, 0.185 * R, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(40,22,28,0.28)'; ctx.lineWidth = 1.0 * sc; ctx.stroke();
      const ig = ctx.createLinearGradient(0, ey - 0.2 * R, 0, ey + 0.2 * R);
      ig.addColorStop(0, '#3a1118'); ig.addColorStop(0.45, isW ? '#7c2128' : '#8f2428'); ig.addColorStop(0.85, '#b63c38'); ig.addColorStop(1, '#6b1920');
      ctx.fillStyle = ig; ctx.beginPath(); ctx.ellipse(ex + dir * 0.05 * R, ey + 0.02 * R, 0.15 * R, 0.185 * R, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(28,8,12,0.5)'; ctx.lineWidth = 0.9 * sc; ctx.stroke();
      ctx.fillStyle = '#1b090d'; ctx.beginPath(); ctx.ellipse(ex + dir * 0.06 * R, ey + 0.035 * R, 0.075 * R, 0.1 * R, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.arc(ex - dir * 0.045 * R, ey - 0.075 * R, 0.058 * R, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#120e16'; ctx.lineWidth = 2.8 * sc; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(ex - dir * 0.24 * R, ey - 0.09 * R); ctx.quadraticCurveTo(ex - dir * 0.02 * R, ey - 0.27 * R, ex + dir * 0.25 * R, ey - 0.1 * R);
      ctx.quadraticCurveTo(ex + dir * 0.34 * R, ey - 0.13 * R, ex + dir * 0.42 * R, ey - 0.22 * R); ctx.stroke();
      ctx.strokeStyle = isW ? '#221b26' : '#4c3539'; ctx.lineWidth = 2.5 * sc;
      ctx.beginPath(); ctx.moveTo(ex - dir * 0.24 * R, ey - 0.43 * R); ctx.quadraticCurveTo(ex, ey - 0.53 * R, ex + dir * 0.27 * R, ey - 0.41 * R); ctx.stroke();
      // 唇
      ctx.strokeStyle = '#7c2c34'; ctx.lineWidth = 2.0 * sc;
      ctx.beginPath(); ctx.moveTo(faceX + dir * 0.42 * R, hy + 0.63 * R); ctx.quadraticCurveTo(faceX + dir * 0.56 * R, hy + 0.6 * R, faceX + dir * 0.7 * R, hy + 0.63 * R); ctx.stroke();
      // 头发：后脑 + 刘海 + 鬓发
      ctx.fillStyle = hairCol; ctx.strokeStyle = hairLine; ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(hx - dir * 0.05 * R, hy - 1.14 * R);
      ctx.quadraticCurveTo(hx - dir * 1.18 * R, hy - 0.95 * R, hx - dir * 1.08 * R, hy + 0.05 * R);
      ctx.quadraticCurveTo(hx - dir * 1.02 * R, hy + 0.82 * R, hx - dir * 0.36 * R, hy + 1.02 * R);
      ctx.quadraticCurveTo(hx - dir * 0.26 * R, hy + 0.2 * R, hx - dir * 0.02 * R, hy - 0.2 * R);
      ctx.quadraticCurveTo(hx + dir * 0.35 * R, hy - 0.85 * R, hx - dir * 0.05 * R, hy - 1.14 * R);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // 刘海
      ctx.beginPath();
      ctx.moveTo(hx - dir * 0.05 * R, hy - 1.12 * R);
      ctx.quadraticCurveTo(hx + dir * 0.68 * R, hy - 0.95 * R, hx + dir * 0.82 * R, hy - 0.32 * R);
      ctx.quadraticCurveTo(hx + dir * 0.46 * R, hy - 0.66 * R, hx + dir * 0.1 * R, hy - 0.5 * R);
      ctx.quadraticCurveTo(hx + dir * 0.15 * R, hy - 0.86 * R, hx - dir * 0.05 * R, hy - 1.12 * R);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // 鬓发垂落
      ctx.strokeStyle = hairLine; ctx.lineWidth = 5.4 * sc; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(hx + dir * 0.72 * R, hy - 0.18 * R); ctx.quadraticCurveTo(hx + dir * 0.92 * R, hy + 0.62 * R, hx + dir * 0.6 * R, hy + 1.36 * R); ctx.stroke();
      ctx.strokeStyle = hairCol; ctx.lineWidth = 3.2 * sc;
      ctx.beginPath(); ctx.moveTo(hx + dir * 0.72 * R, hy - 0.18 * R); ctx.quadraticCurveTo(hx + dir * 0.9 * R, hy + 0.62 * R, hx + dir * 0.6 * R, hy + 1.36 * R); ctx.stroke();
      ctx.strokeStyle = isW ? C.hairHi : '#ffffff'; ctx.lineWidth = 1.8 * sc;
      ctx.beginPath(); ctx.moveTo(hx - dir * 0.55 * R, hy - 0.55 * R); ctx.quadraticCurveTo(hx - dir * 0.8 * R, hy + 0.1 * R, hx - dir * 0.58 * R, hy + 0.62 * R); ctx.stroke();
      // 红岚侧脸发带
      if (!isW) {
        ctx.strokeStyle = '#6b3a2e'; ctx.lineWidth = 3.0 * sc; ctx.lineCap = 'round';
        for (const yy of [-0.5, -0.68]) {
          ctx.beginPath(); ctx.moveTo(hx - dir * 0.98 * R, hy + (yy + 0.12) * R);
          ctx.quadraticCurveTo(hx - dir * 0.2 * R, hy + (yy - 0.08) * R, hx + dir * 0.82 * R, hy + (yy + 0.04) * R); ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  function drawHairFront(ctx, cfg, hx, hy, R, isW, topP) {
    const sc = cfg.scale;
    const hairCol = isW ? C.hair : '#f5f3ee';
    const hairLine = isW ? C.ink : '#6d6878';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = hairLine; ctx.lineWidth = 2.8; ctx.fillStyle = hairCol;
    // 头顶发盖
    ctx.beginPath();
    ctx.moveTo(hx - 1.0 * R, hy - 0.02 * R);
    ctx.quadraticCurveTo(hx - 1.02 * R, hy - 1.05 * R, hx, hy - 1.2 * R);
    ctx.quadraticCurveTo(hx + 1.02 * R, hy - 1.05 * R, hx + 1.0 * R, hy - 0.02 * R);
    ctx.quadraticCurveTo(hx + 0.76 * R, hy - 0.5 * R, hx + 0.5 * R, hy - 0.68 * R);
    ctx.quadraticCurveTo(hx + 0.26 * R, hy - 0.48 * R, hx + 0.06 * R, hy - 0.56 * R);
    ctx.quadraticCurveTo(hx - 0.26 * R, hy - 0.48 * R, hx - 0.5 * R, hy - 0.68 * R);
    ctx.quadraticCurveTo(hx - 0.76 * R, hy - 0.5 * R, hx - 1.0 * R, hy - 0.02 * R);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // 两侧长鬓发（垂至下颌以下）
    for (const s of [-1, 1]) {
      // 外侧长发
      ctx.strokeStyle = hairLine; ctx.lineWidth = 7.6 * sc;
      ctx.beginPath(); ctx.moveTo(hx + s * 0.94 * R, hy - 0.18 * R);
      ctx.quadraticCurveTo(hx + s * 1.16 * R, hy + 0.55 * R, hx + s * 0.82 * R, hy + 1.34 * R); ctx.stroke();
      ctx.strokeStyle = hairCol; ctx.lineWidth = 4.6 * sc;
      ctx.beginPath(); ctx.moveTo(hx + s * 0.94 * R, hy - 0.18 * R);
      ctx.quadraticCurveTo(hx + s * 1.13 * R, hy + 0.55 * R, hx + s * 0.82 * R, hy + 1.34 * R); ctx.stroke();
      // 内侧细发
      ctx.strokeStyle = hairLine; ctx.lineWidth = 5.6 * sc;
      ctx.beginPath(); ctx.moveTo(hx + s * 0.82 * R, hy - 0.2 * R);
      ctx.quadraticCurveTo(hx + s * 0.96 * R, hy + 0.42 * R, hx + s * 0.66 * R, hy + 1.06 * R); ctx.stroke();
      ctx.strokeStyle = hairCol; ctx.lineWidth = 3.2 * sc;
      ctx.beginPath(); ctx.moveTo(hx + s * 0.82 * R, hy - 0.2 * R);
      ctx.quadraticCurveTo(hx + s * 0.94 * R, hy + 0.42 * R, hx + s * 0.66 * R, hy + 1.06 * R); ctx.stroke();
      // 鬓发高光
      ctx.strokeStyle = isW ? 'rgba(148,140,170,0.7)' : '#ffffff'; ctx.lineWidth = 1.8 * sc;
      ctx.beginPath(); ctx.moveTo(hx + s * 0.98 * R, hy + 0.02 * R); ctx.quadraticCurveTo(hx + s * 1.08 * R, hy + 0.5 * R, hx + s * 0.92 * R, hy + 0.98 * R); ctx.stroke();
    }
    // 中分刘海两束
    for (const s of [-1, 1]) {
      ctx.strokeStyle = hairLine; ctx.lineWidth = 8.4 * sc;
      ctx.beginPath(); ctx.moveTo(hx + s * 0.06 * R, hy - 0.98 * R);
      ctx.quadraticCurveTo(hx + s * 0.5 * R, hy - 0.72 * R, hx + s * 0.62 * R, hy - 0.12 * R); ctx.stroke();
      ctx.strokeStyle = hairCol; ctx.lineWidth = 5.2 * sc;
      ctx.beginPath(); ctx.moveTo(hx + s * 0.06 * R, hy - 0.98 * R);
      ctx.quadraticCurveTo(hx + s * 0.5 * R, hy - 0.72 * R, hx + s * 0.62 * R, hy - 0.12 * R); ctx.stroke();
    }
    // 头顶高光
    if (isW) {
      ctx.strokeStyle = C.hairHi; ctx.lineWidth = 3.4 * sc;
      ctx.beginPath(); ctx.moveTo(hx - 0.62 * R, hy - 0.84 * R); ctx.quadraticCurveTo(hx - 0.22 * R, hy - 1.06 * R, hx + 0.16 * R, hy - 1.0 * R); ctx.stroke();
      ctx.strokeStyle = 'rgba(206,200,226,0.8)'; ctx.lineWidth = 2.0 * sc;
      ctx.beginPath(); ctx.moveTo(hx - 0.5 * R, hy - 0.94 * R); ctx.quadraticCurveTo(hx - 0.2 * R, hy - 1.09 * R, hx + 0.05 * R, hy - 1.06 * R); ctx.stroke();
      ctx.strokeStyle = 'rgba(128,120,150,0.6)'; ctx.lineWidth = 1.8 * sc;
      ctx.beginPath(); ctx.moveTo(hx + 0.28 * R, hy - 0.92 * R); ctx.quadraticCurveTo(hx + 0.6 * R, hy - 0.8 * R, hx + 0.76 * R, hy - 0.56 * R); ctx.stroke();
    } else {
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3.2 * sc;
      ctx.beginPath(); ctx.moveTo(hx - 0.62 * R, hy - 0.84 * R); ctx.quadraticCurveTo(hx - 0.22 * R, hy - 1.06 * R, hx + 0.1 * R, hy - 1.0 * R); ctx.stroke();
      ctx.strokeStyle = '#c8c3d1'; ctx.lineWidth = 2.2 * sc;
      ctx.beginPath(); ctx.moveTo(hx + 0.25 * R, hy - 0.92 * R); ctx.quadraticCurveTo(hx + 0.58 * R, hy - 0.82 * R, hx + 0.76 * R, hy - 0.58 * R); ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6 * sc;
      ctx.beginPath(); ctx.moveTo(hx - 0.4 * R, hy - 0.98 * R); ctx.quadraticCurveTo(hx - 0.15 * R, hy - 1.1 * R, hx + 0.06 * R, hy - 1.07 * R); ctx.stroke();
    }
  }

  /* ---------------- 武器 ---------------- */
  function drawWeapon(ctx, cfg, hand, pose, t, facing, fy, phase) {
    const isW = cfg.kind === 'w', sc = cfg.scale;
    const fx = Math.cos(facing), fyv = Math.sin(facing), rx = -fyv, ry = fx;
    // 屏幕方向：由局部刀向 (s,d,h) 投影
    let vx = pose.blade[0] * rx + pose.blade[1] * fx * FLAT;
    let vy = pose.blade[0] * ry + pose.blade[1] * fyv * FLAT - pose.blade[2];
    const vl = Math.hypot(vx, vy) || 1;
    const dx = vx / vl, dy = vy / vl;
    const nx = -dy, ny = dx;
    const len = cfg.bladeLen * sc;
    const hx = hand[0], hy = hand[1];
    const base = [hx + dx * 5 * sc, hy + dy * 5 * sc];
    const tip = [hx + dx * len, hy + dy * len];
    const glow = Math.max(pose.glow || 0, pose.guardGlow || 0, pose.aura ? 0.5 : 0);
    const ang = Math.atan2(dy, dx);

    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    // ---- 握柄 ----
    const pommel = [hx - dx * 12 * sc, hy - dy * 12 * sc];
    stroke(ctx, pommel, [hx + dx * 5 * sc, hy + dy * 5 * sc], isW ? '#241d22' : '#4a1720', 4.4 * sc, C.ink, 2.2 * sc);
    // 缠绳
    ctx.strokeStyle = isW ? '#b8362f' : C.gold; ctx.lineWidth = 1.4 * sc;
    for (const k of [-0.7, -0.25, 0.2]) {
      const px = hx + dx * 5 * sc * k, py = hy + dy * 5 * sc * k;
      ctx.beginPath(); ctx.moveTo(px + nx * 3 * sc, py + ny * 3 * sc); ctx.lineTo(px - nx * 3 * sc, py - ny * 3 * sc); ctx.stroke();
    }

    if (isW) {
      // ---- 齐云初雪：弧刃长刀 ----
      const w = 5.2 * sc, curve = 3.0 * sc;
      const p1 = [base[0] + nx * w * 0.45, base[1] + ny * w * 0.45];
      const p2 = [base[0] + dx * len * 0.55 + nx * (w * 0.56 + curve), base[1] + dy * len * 0.55 + ny * (w * 0.56 + curve)];
      const p4 = [base[0] + dx * len * 0.55 - nx * (w * 0.16 + curve * 0.35), base[1] + dy * len * 0.55 - ny * (w * 0.16 + curve * 0.35)];
      const p5 = [base[0] - nx * w * 0.45, base[1] - ny * w * 0.45];
      if (glow > 0.02) {
        // 两层半透明宽描边模拟寒光，避免 shadowBlur
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.strokeStyle = `rgba(140,215,255,${0.18 * glow})`; ctx.lineWidth = 20 * sc;
        ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(tip[0], tip[1]); ctx.stroke();
        ctx.strokeStyle = `rgba(170,228,255,${0.4 * glow})`; ctx.lineWidth = 9 * sc;
        ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(tip[0], tip[1]); ctx.stroke();
      }
      const g = ctx.createLinearGradient(base[0], base[1], tip[0], tip[1]);
      g.addColorStop(0, '#f6fcff'); g.addColorStop(0.35, '#c8ddec'); g.addColorStop(0.7, '#8fa9c3'); g.addColorStop(1, '#e9f6ff');
      ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(tip[0], tip[1]); ctx.lineTo(p4[0], p4[1]); ctx.lineTo(p5[0], p5[1]); ctx.closePath();
      ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#252b36'; ctx.lineWidth = 1.4; ctx.stroke();
      // 刃口寒光
      ctx.strokeStyle = '#f8feff'; ctx.lineWidth = 1.5 * sc;
      ctx.beginPath(); ctx.moveTo(p1[0] + nx * 1.1 * sc, p1[1] + ny * 1.1 * sc); ctx.lineTo(p2[0] + nx * 1.0 * sc, p2[1] + ny * 1.0 * sc); ctx.lineTo(tip[0] - dx * 3 * sc, tip[1] - dy * 3 * sc); ctx.stroke();
      // 血槽
      ctx.strokeStyle = 'rgba(84,110,140,0.8)'; ctx.lineWidth = 1.0 * sc;
      ctx.beginPath(); ctx.moveTo(base[0] + dx * 8 * sc - nx * 1 * sc, base[1] + dy * 8 * sc - ny * 1 * sc); ctx.lineTo(base[0] + dx * len * 0.68 - nx * 1.5 * sc, base[1] + dy * len * 0.68 - ny * 1.5 * sc); ctx.stroke();
      // 圆形银护手（Q版参考）
      ctx.save(); ctx.translate(base[0] - dx * 1.2 * sc, base[1] - dy * 1.2 * sc); ctx.rotate(ang);
      const gg = ctx.createLinearGradient(0, -7 * sc, 0, 7 * sc);
      gg.addColorStop(0, '#fbfdff'); gg.addColorStop(0.45, '#c9d1dc'); gg.addColorStop(1, '#7c8797');
      ctx.fillStyle = gg; ctx.strokeStyle = C.ink; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(0, 0, 6.8 * sc, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = C.goldLo; ctx.lineWidth = 1.6 * sc;
      ctx.beginPath(); ctx.arc(0, 0, 4.4 * sc, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#3a3a46'; ctx.beginPath(); ctx.arc(0, 0, 1.8 * sc, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.4 * sc;
      ctx.beginPath(); ctx.arc(0, 0, 5.6 * sc, Math.PI * 1.05, Math.PI * 1.55); ctx.stroke();
      ctx.restore();
      // 刀身吞口（金）
      ctx.fillStyle = C.gold; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(base[0] + dx * 2 * sc + nx * 3.2 * sc, base[1] + dy * 2 * sc + ny * 3.2 * sc);
      ctx.lineTo(base[0] + dx * 10 * sc + nx * 3.0 * sc, base[1] + dy * 10 * sc + ny * 3.0 * sc);
      ctx.lineTo(base[0] + dx * 10 * sc - nx * 2.0 * sc, base[1] + dy * 10 * sc - ny * 2.0 * sc);
      ctx.lineTo(base[0] + dx * 2 * sc - nx * 2.0 * sc, base[1] + dy * 2 * sc - ny * 2.0 * sc); ctx.closePath(); ctx.fill(); ctx.stroke();
      // 银色刀首
      const pg = ctx.createLinearGradient(pommel[0], pommel[1] - 3 * sc, pommel[0], pommel[1] + 3 * sc);
      pg.addColorStop(0, '#f4f7fb'); pg.addColorStop(0.5, '#c2cad6'); pg.addColorStop(1, '#7c8797');
      ctx.fillStyle = pg; ctx.strokeStyle = C.ink; ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.arc(pommel[0], pommel[1], 3.2 * sc, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.gold; ctx.beginPath(); ctx.arc(pommel[0], pommel[1], 1.2 * sc, 0, TAU); ctx.fill();
    } else {
      // ---- 红岚：金装长剑 ----
      const w = 5.4 * sc;
      const p1 = [base[0] + nx * w, base[1] + ny * w];
      const p2 = [base[0] + dx * len * 0.56 + nx * w * 0.82, base[1] + dy * len * 0.56 + ny * w * 0.82];
      const p3 = [base[0] + dx * len * 0.56 - nx * w * 0.82, base[1] + dy * len * 0.56 - ny * w * 0.82];
      const p4 = [base[0] - nx * w, base[1] - ny * w];
      const isP2 = phase === 2 || pose.aura;
      if (glow > 0.02 || isP2) {
        // 两层半透明宽描边模拟血焰剑光，避免 shadowBlur
        const ga = Math.min(1, 0.3 + glow * 0.35 + (isP2 ? 0.15 : 0));
        ctx.lineCap = 'round';
        ctx.strokeStyle = `rgba(255,72,52,${0.2 * ga})`; ctx.lineWidth = 22 * sc;
        ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(tip[0], tip[1]); ctx.stroke();
        ctx.strokeStyle = `rgba(255,92,62,${0.5 * ga})`; ctx.lineWidth = 9 * sc;
        ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(tip[0], tip[1]); ctx.stroke();
      }
      const g = ctx.createLinearGradient(base[0], base[1], tip[0], tip[1]);
      g.addColorStop(0, '#fbf8ef'); g.addColorStop(0.3, '#e4ded2'); g.addColorStop(0.65, '#a9a4a8'); g.addColorStop(1, '#f7f2e6');
      ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(tip[0], tip[1]); ctx.lineTo(p3[0], p3[1]); ctx.lineTo(p4[0], p4[1]); ctx.closePath();
      ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#28222c'; ctx.lineWidth = 1.4; ctx.stroke();
      // 剑脊
      ctx.strokeStyle = isP2 ? 'rgba(255,120,90,0.95)' : 'rgba(190,142,70,0.9)'; ctx.lineWidth = 1.6 * sc;
      ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(tip[0] - dx * 6 * sc, tip[1] - dy * 6 * sc); ctx.stroke();
      // 双刃寒光
      ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 1.1 * sc;
      ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(tip[0], tip[1]); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p4[0], p4[1]); ctx.lineTo(p3[0], p3[1]); ctx.lineTo(tip[0], tip[1]); ctx.stroke();
      // 剑格：金龙圆盘护手（Q版参考）
      ctx.save(); ctx.translate(base[0] - dx * 3.2 * sc, base[1] - dy * 3.2 * sc); ctx.rotate(ang);
      const gg = ctx.createLinearGradient(0, -9 * sc, 0, 9 * sc);
      gg.addColorStop(0, '#f0c874'); gg.addColorStop(0.45, '#c9964a'); gg.addColorStop(1, '#7a4c1c');
      ctx.fillStyle = gg; ctx.strokeStyle = C.ink; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(0, 0, 8.4 * sc, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#5c3814'; ctx.lineWidth = 2.0 * sc;
      ctx.beginPath(); ctx.arc(0, 0, 6.2 * sc, 0, TAU); ctx.stroke();
      // 盘龙浮雕
      ctx.strokeStyle = '#6e4518'; ctx.lineWidth = 2.0 * sc; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0, 3.9 * sc, 0.5, 5.2); ctx.stroke();
      ctx.beginPath(); ctx.arc(1.2 * sc, -1.2 * sc, 1.8 * sc, 3.4, 6.0); ctx.stroke();
      ctx.fillStyle = '#5a3512'; ctx.beginPath(); ctx.arc(-0.6 * sc, 0.6 * sc, 1.2 * sc, 0, TAU); ctx.fill();
      ctx.fillStyle = '#a82424'; ctx.beginPath(); ctx.arc(0, 0, 2.1 * sc, 0, TAU); ctx.fill();
      ctx.strokeStyle = C.goldHi; ctx.lineWidth = 1.2 * sc; ctx.beginPath(); ctx.arc(0, 0, 2.1 * sc, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,246,214,0.85)'; ctx.lineWidth = 1.4 * sc;
      ctx.beginPath(); ctx.arc(0, 0, 7.1 * sc, Math.PI * 1.08, Math.PI * 1.55); ctx.stroke();
      ctx.restore();
      // 剑身金龙吞口
      ctx.fillStyle = C.gold; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(base[0] + dx * 2 * sc + nx * 3.6 * sc, base[1] + dy * 2 * sc + ny * 3.6 * sc);
      ctx.lineTo(base[0] + dx * 13 * sc + nx * 3.0 * sc, base[1] + dy * 13 * sc + ny * 3.0 * sc);
      ctx.lineTo(base[0] + dx * 13 * sc - nx * 3.0 * sc, base[1] + dy * 13 * sc - ny * 3.0 * sc);
      ctx.lineTo(base[0] + dx * 2 * sc - nx * 3.6 * sc, base[1] + dy * 2 * sc - ny * 3.6 * sc); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.goldHi; ctx.beginPath(); ctx.arc(base[0] + dx * 6.5 * sc, base[1] + dy * 6.5 * sc, 1.4 * sc, 0, TAU); ctx.fill();
      // 剑首
      ctx.fillStyle = C.gold; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(pommel[0], pommel[1], 3.0 * sc, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#b52626'; ctx.beginPath(); ctx.arc(pommel[0], pommel[1], 1.3 * sc, 0, TAU); ctx.fill();
    }
    ctx.restore();
    return { bx: base[0], by: base[1], tx: tip[0], ty: tip[1], hx, hy, ang };
  }

  /* ---------------- 红岚血色羽翼（二阶段长出，暴走时更盛） ---------------- */
  function drawBerserkWings(ctx, P, pose, sc, t, shH, strong) {
    const flap = Math.sin(t * (strong ? 5.6 : 4.0));
    const lift = (strong ? 20 : 14) + flap * (strong ? 13 : 9);
    const span = strong ? 1 : 0.84;
    for (const s of [-1, 1]) {
      const root = P(s * 9, -1, shH + 3);
      const top = P(s * 46 * span, -2, shH + 24 + lift * 0.55);
      const tip = P(s * 88 * span, -2, shH + 36 + lift);
      const f1 = P(s * 68 * span, 2, shH - 4 + lift * 0.5);
      const f2 = P(s * 52 * span, 3, shH - 18 + lift * 0.15);
      const f3 = P(s * 34 * span, 3, shH - 25);
      const low = P(s * 26, 2, shH - 14);
      ctx.save();
      const g = ctx.createLinearGradient(root[0], root[1], tip[0], tip[1]);
      g.addColorStop(0, 'rgba(92,14,20,0.97)');
      g.addColorStop(0.5, 'rgba(170,32,32,0.95)');
      g.addColorStop(1, 'rgba(255,116,88,0.92)');
      ctx.fillStyle = g; ctx.strokeStyle = '#180a0e'; ctx.lineWidth = 2.4; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(root[0], root[1]);
      ctx.quadraticCurveTo(top[0], top[1], tip[0], tip[1]);
      ctx.quadraticCurveTo((tip[0] + f1[0]) / 2 + s * 6 * sc, (tip[1] + f1[1]) / 2 - 4 * sc, f1[0], f1[1]);
      ctx.quadraticCurveTo(f2[0], f2[1], f3[0], f3[1]);
      ctx.quadraticCurveTo(low[0], low[1], root[0], root[1]);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      // 羽骨高光
      ctx.strokeStyle = 'rgba(255,214,180,0.6)'; ctx.lineWidth = 1.5 * sc; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(root[0], root[1]); ctx.quadraticCurveTo(top[0], top[1], tip[0], tip[1]); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(root[0], root[1]); ctx.quadraticCurveTo((top[0] + f1[0]) / 2, (top[1] + f1[1]) / 2, f1[0], f1[1]); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(root[0], root[1]); ctx.quadraticCurveTo(low[0], low[1], f3[0], f3[1]); ctx.stroke();
      // 翼尖羽缘
      ctx.strokeStyle = 'rgba(30,8,12,0.65)'; ctx.lineWidth = 1.4 * sc;
      ctx.beginPath(); ctx.moveTo(tip[0], tip[1]); ctx.lineTo(f1[0], f1[1]); ctx.stroke();
      ctx.restore();
    }
  }

  /* ============================================================
   * 总绘制：无常 / 红岚
   * ============================================================ */
  function drawHumanoid(ctx, cfg, pose, facing, ox, oy, t, opts = {}) {
    const isW = cfg.kind === 'w', sc = cfg.scale;
    ctx.save();
    if (pose.alpha !== undefined) ctx.globalAlpha *= pose.alpha;
    if (pose.fall) { ctx.translate(ox, oy); ctx.rotate(pose.fall); ctx.translate(-ox, -oy); }
    const lift = pose.lift || 0;
    oy -= lift;

    const ang = facing + (pose.bodySpin || 0);
    const fx = Math.cos(ang), fy = Math.sin(ang), rx = -fy, ry = fx;
    const P = (s, d, h = 0) => [ox + (s * rx + d * fx * FLAT) * sc, oy + (s * ry + d * fy * FLAT - h) * sc];
    const V = (s, d, h = 0) => [(s * rx + d * fx * FLAT) * sc, (s * ry + d * fy * FLAT - h) * sc];

    const c = pose.crouch || 0, lean = pose.lean || 0, leanS = pose.leanS || 0, bob = pose.bob || 0;
    const hipH = cfg.hipH - c + bob * 0.35;
    const shH = cfg.shoulderH - c * 0.82 + bob;
    const topH = cfg.shoulderH - c * 0.82 + bob;
    const hipL = P(-cfg.hipW, 0, hipH), hipR = P(cfg.hipW, 0, hipH);
    const shL = P(-cfg.shoulderW + leanS, lean, shH), shR = P(cfg.shoulderW + leanS, lean, shH);
    const neck = P(leanS * 0.85, lean * 0.95 + 1, cfg.neckH - c * 0.82 + bob);
    const head = P(leanS, lean + 2, cfg.headH - c * 0.82 + bob);
    const topP = P(0, lean - 1, cfg.headH + cfg.headR * 0.86 - c * 0.82 + bob);
    const mode = fy > 0.28 ? 'front' : fy < -0.28 ? 'back' : 'side';
    const near = ry >= 0 ? 1 : -1;
    const sway = pose.cape || 0;

    // ---- 1. 披风 / 后摆（最底层） ----
    if (isW) drawCapeW(ctx, P, pose, sc, t, hipH);
    else {
      if (opts.berserk || opts.wings) drawBerserkWings(ctx, P, pose, sc, t, shH, !!opts.berserk);
      drawCapeB(ctx, P, pose, sc, t, shH);
    }

    // ---- 2. 马尾（正面时在身后） ----
    if (mode === 'front') drawPonytail(ctx, cfg, P, pose, t, topP);

    // ---- 3. 双腿 ----
    const order = [-near, near];
    for (const s of order) drawLeg(ctx, P, cfg, pose, s, hipH, c, isW, s !== near);

    // ---- 4. 躯干 ----
    const midTop = [(shL[0] + shR[0]) / 2, Math.min(shL[1], shR[1]) - 5.5 * sc];
    const sideR = [lerp(shR[0], hipR[0], 0.5) + 3.6 * sc, lerp(shR[1], hipR[1], 0.52)];
    const sideL = [lerp(shL[0], hipL[0], 0.5) - 3.6 * sc, lerp(shL[1], hipL[1], 0.52)];
    const torsoGrad = ctx.createLinearGradient(0, midTop[1], 0, hipL[1] + 4 * sc);
    if (isW) { torsoGrad.addColorStop(0, '#b93a30'); torsoGrad.addColorStop(0.45, '#9a2824'); torsoGrad.addColorStop(1, '#69161a'); }
    else { torsoGrad.addColorStop(0, '#c83b2d'); torsoGrad.addColorStop(0.45, '#a62525'); torsoGrad.addColorStop(1, '#6e141a'); }
    ctx.beginPath();
    ctx.moveTo(shL[0], shL[1]);
    ctx.quadraticCurveTo(midTop[0], midTop[1], shR[0], shR[1]);
    ctx.quadraticCurveTo(sideR[0], sideR[1], hipR[0], hipR[1]);
    ctx.lineTo(hipL[0], hipL[1]);
    ctx.quadraticCurveTo(sideL[0], sideL[1], shL[0], shL[1]);
    ctx.closePath();
    ctx.fillStyle = torsoGrad; ctx.fill();
    ctx.strokeStyle = C.ink; ctx.lineWidth = 2.3; ctx.lineJoin = 'round'; ctx.stroke();

    // ---- 5. 躯干细节 ----
    const fwd = 2.4; // 前襟相对躯干的局部前移
    if (isW) {
      if (mode !== 'back') {
        // Q版无常：红色团花战衣 + 白色内领 + 黑皮斜挎带 + 金龙云纹
        // 白色内领
        const cL = P(-4.6, lean + fwd, topH - 1.2), cR = P(4.6, lean + fwd, topH - 1.2), cM = P(0, lean + fwd + 0.3, topH - 7.6);
        ctx.beginPath(); ctx.moveTo(cL[0], cL[1]); ctx.lineTo(cM[0], cM[1]); ctx.lineTo(cR[0], cR[1]); ctx.closePath();
        ctx.fillStyle = '#f7f2ea'; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.8; ctx.stroke();
        // 黑色交领边
        const l1 = P(-7.6, lean + fwd + 0.4, topH - 0.8), l2 = P(0.6, lean + fwd + 0.5, topH - 9.6);
        const r1 = P(7.6, lean + fwd + 0.4, topH - 0.8), r2 = P(-0.6, lean + fwd + 0.5, topH - 9.6);
        stroke(ctx, l1, l2, '#2a2630', 3.2 * sc, C.ink, 1.8 * sc);
        stroke(ctx, r1, r2, '#34303a', 3.2 * sc, C.ink, 1.8 * sc);
        ctx.strokeStyle = C.goldHi; ctx.lineWidth = 1.1 * sc;
        ctx.beginPath(); ctx.moveTo(lerp(l1[0], l2[0], 0.2), lerp(l1[1], l2[1], 0.2)); ctx.lineTo(lerp(l1[0], l2[0], 0.86), lerp(l1[1], l2[1], 0.86)); ctx.stroke();
        // 胸前金龙纹
        const emb1 = P(-4.4, lean + fwd + 0.6, topH - 15.5);
        drawDragonMotif(ctx, emb1[0], emb1[1], 5.2 * sc, 'rgba(248,208,122,0.95)', 0.95);
        const emb2 = P(4.2, lean + fwd + 0.6, topH - 21);
        drawFlameEmblem(ctx, emb2[0], emb2[1], 3.6 * sc, 'rgba(248,208,122,0.85)', 0.9);
        // 黑色斜挎皮带
        const s1 = P(8.2, lean + fwd + 0.8, topH - 2.5), s2 = P(-6.6, 1.2, topH - 23);
        stroke(ctx, s1, s2, '#25212a', 4.6 * sc, C.ink, 2.2 * sc);
        ctx.strokeStyle = 'rgba(255,220,160,0.2)'; ctx.lineWidth = 1.0 * sc;
        ctx.beginPath(); ctx.moveTo(s1[0] - 0.8 * sc, s1[1] + 2 * sc); ctx.lineTo(s2[0] - 0.8 * sc, s2[1] - 2 * sc); ctx.stroke();
        ctx.fillStyle = C.gold;
        for (const k of [0.24, 0.54, 0.82]) { ctx.beginPath(); ctx.arc(lerp(s1[0], s2[0], k), lerp(s1[1], s2[1], k), 1.35 * sc, 0, TAU); ctx.fill(); }
        // 第二根细皮带
        const t1 = P(-7.2, lean + fwd + 0.7, topH - 4), t2 = P(5.8, 1.4, topH - 22);
        stroke(ctx, t1, t2, '#312c36', 2.6 * sc, C.ink, 1.6 * sc);
      }
      if (mode === 'back') {
        const s1 = P(7.5, lean - 1.6, topH - 3), s2 = P(-6.5, 1.4, topH - 24);
        stroke(ctx, s1, s2, '#25212a', 4.6 * sc, C.ink, 2.2 * sc);
        ctx.fillStyle = C.gold;
        for (const k of [0.25, 0.55, 0.82]) { ctx.beginPath(); ctx.arc(lerp(s1[0], s2[0], k), lerp(s1[1], s2[1], k), 1.35 * sc, 0, TAU); ctx.fill(); }
        const emb = P(0, lean - 1.8, topH - 15.5);
        drawDragonMotif(ctx, emb[0], emb[1], 8.8 * sc, 'rgba(248,208,122,0.95)', 0.95);
      }
    } else {
      // 红岚：白交领、珠链、金龙纹
      if (mode === 'back') {
        drawCapeBOverlay(ctx, P, pose, sc, t, shH, hipH);
      } else {
        const l1 = P(-7.8, lean + fwd, topH - 0.8), l2 = P(1.0, lean + fwd + 0.3, topH - 13.5);
        const r1 = P(7.8, lean + fwd, topH - 0.8), r2 = P(2.8, lean + fwd + 0.3, topH - 10.5);
        stroke(ctx, l1, l2, '#f8f4ec', 5.0 * sc, C.ink, 2.4 * sc);
        stroke(ctx, r1, r2, '#ece6dc', 5.0 * sc, C.ink, 2.4 * sc);
        // 红里襟
        stroke(ctx, P(-5.5, lean + fwd + 0.5, topH - 2.6), P(1.6, lean + fwd + 0.6, topH - 12.8), '#b52b27', 2.0 * sc, null, 0);
        // 胸前龙纹
        if (mode === 'front') {
          const emb = P(-3.2, lean + fwd + 0.6, topH - 17.5);
          drawDragonMotif(ctx, emb[0], emb[1], 8.8 * sc, 'rgba(248,208,122,0.95)', 0.95);
        }
        // 念珠
        if (mode === 'front') {
          const beads = [];
          for (let i = 0; i <= 8; i++) {
            const k = i / 8;
            const bs = lerp(-9.2, 9.2, k);
            const bh = topH - 3.2 - Math.sin(k * Math.PI) * 8.2;
            beads.push(P(bs, lean + fwd + 1.2, bh));
          }
          ctx.strokeStyle = 'rgba(60,20,18,0.75)'; ctx.lineWidth = 1.4 * sc;
          ctx.beginPath(); ctx.moveTo(beads[0][0], beads[0][1]); for (let i = 1; i < beads.length; i++) ctx.lineTo(beads[i][0], beads[i][1]); ctx.stroke();
          for (const b of beads) {
            ctx.fillStyle = '#8e3a2a'; ctx.strokeStyle = '#3a1414'; ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.arc(b[0], b[1], 2.0 * sc, 0, TAU); ctx.fill(); ctx.stroke();
            ctx.fillStyle = 'rgba(255,190,150,0.6)'; ctx.beginPath(); ctx.arc(b[0] - 0.6 * sc, b[1] - 0.6 * sc, 0.7 * sc, 0, TAU); ctx.fill();
          }
        }
      }
    }

    // 腰带
    const beltFwd = mode === 'back' ? 0 : (isW ? 1.6 : 2.2);
    const bL = P(-cfg.hipW - 0.8, beltFwd, hipH + 2), bR = P(cfg.hipW + 0.8, beltFwd, hipH + 2);
    stroke(ctx, bL, bR, isW ? '#241e25' : '#2a1b1e', 6.4 * sc, C.ink, 2.2 * sc);
    const bc = [(bL[0] + bR[0]) / 2, (bL[1] + bR[1]) / 2];
    ctx.save(); ctx.translate(bc[0], bc[1]); ctx.rotate(Math.atan2(bR[1] - bL[1], bR[0] - bL[0]));
    if (isW) {
      ctx.fillStyle = C.gold; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(0, -4.6 * sc); ctx.lineTo(5.2 * sc, 0); ctx.lineTo(0, 4.6 * sc); ctx.lineTo(-5.2 * sc, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.goldHi; ctx.beginPath(); ctx.arc(0, 0, 1.8 * sc, 0, TAU); ctx.fill();
    } else {
      // 红岚：深棕腰带 + 四枚方形金扣 + 中央圆扣
      ctx.fillStyle = '#3a2422'; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-9.2 * sc, -4.0 * sc, 18.4 * sc, 8.0 * sc, 1.6 * sc) : ctx.rect(-9.2 * sc, -4.0 * sc, 18.4 * sc, 8.0 * sc); ctx.fill(); ctx.stroke();
      for (const dx of [-6.6, -2.2, 2.2, 6.6]) {
        if (Math.abs(dx) < 1) continue;
        ctx.fillStyle = C.gold; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect((dx - 1.55) * sc, -2.9 * sc, 3.1 * sc, 5.8 * sc, 0.8 * sc) : ctx.rect((dx - 1.55) * sc, -2.9 * sc, 3.1 * sc, 5.8 * sc); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(255,240,200,0.55)'; ctx.fillRect((dx - 0.9) * sc, -2.1 * sc, 1.8 * sc, 1.0 * sc);
      }
      ctx.fillStyle = C.gold; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(0, 0, 3.3 * sc, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#7e1c20'; ctx.beginPath(); ctx.arc(0, 0, 1.8 * sc, 0, TAU); ctx.fill();
      ctx.strokeStyle = C.goldHi; ctx.lineWidth = 1.0 * sc; ctx.beginPath(); ctx.arc(0, 0, 1.8 * sc, 0, TAU); ctx.stroke();
    }
    ctx.restore();

    // 无常：腰间黑色小皮囊（正面 / 侧面）
    if (isW && mode !== 'back') {
      const pq = P(cfg.hipW + 2.6, beltFwd + 0.6, hipH - 3.2);
      ctx.save(); ctx.translate(pq[0], pq[1]); ctx.rotate(-0.12);
      ctx.fillStyle = '#24202a'; ctx.strokeStyle = C.ink; ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-4.2 * sc, -2.0 * sc, 8.4 * sc, 10.5 * sc, 2.2 * sc) : ctx.rect(-4.2 * sc, -2.0 * sc, 8.4 * sc, 10.5 * sc); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = C.gold; ctx.lineWidth = 1.6 * sc; ctx.beginPath(); ctx.moveTo(-3.6 * sc, 1.6 * sc); ctx.lineTo(3.6 * sc, 1.6 * sc); ctx.stroke();
      ctx.fillStyle = C.goldHi; ctx.beginPath(); ctx.arc(0, 3.6 * sc, 1.2 * sc, 0, TAU); ctx.fill();
      ctx.restore();
    }

    // 前摆 / 战裙
    if (isW) {
      if (mode !== 'back') {
        const sw = sway * 0.5;
        const t1 = P(-5.8, fwd + 0.6, hipH + 2), t2 = P(5.8, fwd + 0.6, hipH + 2);
        const b1 = P(-7.8 - sw, fwd + 2.2, hipH - 17), b2 = P(0.6, fwd + 2.8, hipH - 22), b3 = P(7.8 + sw, fwd + 2.2, hipH - 17);
        const g = ctx.createLinearGradient(0, t1[1], 0, b2[1]);
        g.addColorStop(0, '#b2332c'); g.addColorStop(1, '#70171b');
        ctx.beginPath(); ctx.moveTo(t1[0], t1[1]); ctx.lineTo(t2[0], t2[1]); ctx.quadraticCurveTo(b3[0] + 2 * sc, (t2[1] + b3[1]) * 0.5, b3[0], b3[1]); ctx.quadraticCurveTo((b3[0] + b1[0]) / 2, b2[1] + 2 * sc, b2[0], b2[1]); ctx.quadraticCurveTo((b1[0] + b3[0]) / 2, b2[1] + 2 * sc, b1[0], b1[1]); ctx.quadraticCurveTo(t1[0] - 2 * sc, (t1[1] + b1[1]) * 0.5, t1[0], t1[1]); ctx.closePath();
        ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2.1; ctx.stroke();
        // 金色中缘
        ctx.strokeStyle = 'rgba(240,205,130,0.9)'; ctx.lineWidth = 1.5 * sc;
        ctx.beginPath(); ctx.moveTo(b1[0] + 2 * sc, b1[1] - 1.5 * sc); ctx.quadraticCurveTo((b1[0] + b3[0]) / 2, b2[1] - 1 * sc, b3[0] - 2 * sc, b3[1] - 1.5 * sc); ctx.stroke();
        const emb = P(0, fwd + 3.0, hipH - 9.5);
        drawDragonMotif(ctx, emb[0], emb[1], 5.0 * sc, 'rgba(248,210,126,0.95)', 0.95);
      }
    } else {
      if (mode !== 'back') {
        const sw = sway * 0.6;
        // 左右两片长袍摆，中开衩
        for (const s of [-1, 1]) {
          const t1 = P(s * 1.2, fwd + 0.8, hipH + 2), t2 = P(s * 8.2, fwd + 0.8, hipH + 2);
          const bOut = P(s * (12.8 + sw), fwd + 2.8, hipH - 27);
          const bIn = P(s * 2.8, fwd + 3.4, hipH - 33);
          const g = ctx.createLinearGradient(0, t1[1], 0, bIn[1]);
          g.addColorStop(0, '#b62c28'); g.addColorStop(0.6, '#8b1b21'); g.addColorStop(1, '#621219');
          ctx.beginPath(); ctx.moveTo(t1[0], t1[1]); ctx.lineTo(t2[0], t2[1]);
          ctx.quadraticCurveTo(bOut[0] + s * 2 * sc, (t2[1] + bOut[1]) * 0.5, bOut[0], bOut[1]);
          ctx.quadraticCurveTo(lerp(bOut[0], bIn[0], 0.55), bIn[1] + 4 * sc, bIn[0], bIn[1]);
          ctx.quadraticCurveTo(lerp(bIn[0], t1[0], 0.6), (bIn[1] + t1[1]) * 0.5, t1[0], t1[1]); ctx.closePath();
          ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2.1; ctx.stroke();
          // 金边
          ctx.strokeStyle = 'rgba(244,204,116,0.9)'; ctx.lineWidth = 1.7 * sc;
          ctx.beginPath(); ctx.moveTo(bOut[0] - s * 2 * sc, bOut[1] - 1 * sc); ctx.quadraticCurveTo(lerp(bOut[0], bIn[0], 0.55), bIn[1] + 1.5 * sc, bIn[0], bIn[1] + 2 * sc); ctx.stroke();
          // 袍摆龙纹
          if (mode === 'front') {
            const d = P(s * 6.4, fwd + 3.2, hipH - 16);
            drawDragonMotif(ctx, d[0], d[1], 5.6 * sc, 'rgba(248,208,122,0.9)', 0.92);
          }
        }
        // 腰侧甲片
        for (const s of [-1, 1]) {
          const q = P(s * (cfg.hipW + 4.2), fwd - 0.6, hipH - 1);
          ctx.save(); ctx.translate(q[0], q[1]); ctx.rotate(s * 0.15);
          ctx.fillStyle = '#8e1f22'; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.7;
          ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-4.4 * sc, 0, 8.8 * sc, 13 * sc, 2.4 * sc) : ctx.rect(-4.4 * sc, 0, 8.8 * sc, 13 * sc); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = C.goldHi; ctx.lineWidth = 1.2 * sc;
          ctx.beginPath(); ctx.moveTo(-3.2 * sc, 3.5 * sc); ctx.lineTo(3.2 * sc, 3.5 * sc); ctx.moveTo(-3.2 * sc, 8 * sc); ctx.lineTo(3.2 * sc, 8 * sc); ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 红岚：腰间棕色剑鞘（正面 / 侧面可见）
    if (!isW && mode !== 'back') {
      const q1 = P(-(cfg.hipW + 2.6), fwd + 1.4, hipH + 4.0), q2 = P(-(cfg.hipW + 9.0), fwd + 3.2, hipH - 13.0);
      stroke(ctx, q1, q2, '#5c3528', 4.8 * sc, C.ink, 2.4 * sc);
      const dqx = q2[0] - q1[0], dqy = q2[1] - q1[1], dql = Math.hypot(dqx, dqy) || 1;
      const nqx = -dqy / dql, nqy = dqx / dql;
      ctx.strokeStyle = C.gold; ctx.lineWidth = 2.2 * sc; ctx.lineCap = 'round';
      for (const k of [0.18, 0.52, 0.82]) {
        const px = lerp(q1[0], q2[0], k), py = lerp(q1[1], q2[1], k);
        ctx.beginPath(); ctx.moveTo(px + nqx * 3.4 * sc, py + nqy * 3.4 * sc); ctx.lineTo(px - nqx * 3.4 * sc, py - nqy * 3.4 * sc); ctx.stroke();
      }
      ctx.fillStyle = C.goldHi; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(q2[0], q2[1], 2.8 * sc, 0, TAU); ctx.fill(); ctx.stroke();
    }

    // ---- 6. 马尾（背面 / 侧面时在躯干之上） ----
    if (mode !== 'front') drawPonytail(ctx, cfg, P, pose, t, topP);

    // ---- 7. 手臂 ----
    const shLR = [cfg.shoulderW + leanS, lean, shH];
    const shLL = [-cfg.shoulderW + leanS, lean, shH];
    const armR = pose.hr, armL = pose.hl;
    const handRLocal = [shLR[0] + armR[0], shLR[1] + armR[1], shLR[2] + armR[2]];
    const handLLocal = [shLL[0] + armL[0], shLL[1] + armL[1], shLL[2] + armL[2]];
    const elRLocal = [shLR[0] + armR[0] * 0.5 + 4.6, shLR[1] + armR[1] * 0.5 - 1.2, shLR[2] + armR[2] * 0.5 - 3.2];
    const elLLocal = [shLL[0] + armL[0] * 0.5 - 4.6, shLL[1] + armL[1] * 0.5 - 1.2, shLL[2] + armL[2] * 0.5 - 3.2];
    const handR = P(handRLocal[0], handRLocal[1], handRLocal[2]);
    const handL = P(handLLocal[0], handLLocal[1], handLLocal[2]);
    const elR = P(elRLocal[0], elRLocal[1], elRLocal[2]);
    const elL = P(elLLocal[0], elLLocal[1], elLLocal[2]);

    const drawRightArm = () => drawArm(ctx, shR, elR, handR, 1, cfg, isW, near < 0);
    const drawLeftArm = () => drawArm(ctx, shL, elL, handL, -1, cfg, isW, near > 0);
    if (near > 0) { drawLeftArm(); drawRightArm(); } else { drawRightArm(); drawLeftArm(); }

    // ---- 8. 肩甲（覆盖在手臂之上，避免被袖子挡住） ----
    const shoulderOutL = V(-1, 0, 0), shoulderOutR = V(1, 0, 0);
    const outL = Math.abs(shoulderOutL[0]) > 1.5 ? Math.sign(shoulderOutL[0]) : -1;
    const outR = Math.abs(shoulderOutR[0]) > 1.5 ? Math.sign(shoulderOutR[0]) : 1;
    if (near > 0) { drawPauldron(ctx, shL, outL, cfg, isW); drawPauldron(ctx, shR, outR, cfg, isW); }
    else { drawPauldron(ctx, shR, outR, cfg, isW); drawPauldron(ctx, shL, outL, cfg, isW); }

    // ---- 9. 头 ----
    const hs = pose.headScale || 1;
    if (hs !== 1) {
      ctx.save();
      ctx.translate(head[0], head[1]);
      ctx.scale(hs, hs);
      ctx.translate(-head[0], -head[1]);
    }
    drawHead(ctx, cfg, P, pose, t, fx, fy, head, neck, topP, mode);
    drawCrown(ctx, cfg, P, pose, topP);
    if (hs !== 1) ctx.restore();

    // ---- 10. 武器 + 握持手 ----
    const wp = drawWeapon(ctx, cfg, handR, pose, t, ang, fy, opts.phase || 1);
    // 重新画右手，盖住剑柄
    ctx.fillStyle = isW ? C.skin : '#f3e3d5'; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(handR[0], handR[1], (isW ? 4.0 : 4.2) * sc, 0, TAU); ctx.fill(); ctx.stroke();
    // 指节线
    ctx.strokeStyle = 'rgba(124,77,69,0.6)'; ctx.lineWidth = 1 * sc;
    ctx.beginPath(); ctx.moveTo(handR[0] - 1.5 * sc, handR[1] - 1 * sc); ctx.lineTo(handR[0] + 1.5 * sc, handR[1] + 1 * sc); ctx.stroke();

    ctx.restore();
    return wp;
  }

  function drawWuchang(ctx, ox, oy, facing, pose, t) {
    return drawHumanoid(ctx, W_CFG, pose, facing, ox, oy, t, {});
  }
  function drawHongLan(ctx, ox, oy, facing, pose, t, phase, berserk) {
    return drawHumanoid(ctx, B_CFG, pose, facing, ox, oy, t, { phase, berserk, wings: berserk || phase === 2 });
  }

  MW.characters = {
    ATTACKS, HEAVY_CFG,
    wuchangPose, honglanPose,
    drawWuchang, drawHongLan,
    W_CFG, B_CFG,
  };
})();
