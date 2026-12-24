/* ============================================================
 * game.js : 主循环、玩家、战斗判定、渲染、HUD 与流程
 * ============================================================ */
(function () {
  'use strict';
  const MW = window.MW;
  const {
    TAU, W, H, ARENA, clamp, lerp, smooth, easeOutCubic, easeOutQuint, easeInOut,
    angleDiff, turnToward, dist, rand, randInt, choice, chance, roundRect, ellipseClamp,
    hitArc, hitCircle, hitCapsule, formatTime,
  } = MW;
  const { ATTACKS, HEAVY_CFG } = MW.characters;

  const PARRY_WINDOW = 0.22;
  const PARRY_MAX = 0.95;
  const DODGE_DUR = 0.28;
  const DODGE_IFRAME = 0.20;
  const DODGE_CD = 0.42;
  const HEAL_AMT = 36;
  const HEAL_DUR = 0.82;
  const SKILL_COST = 2;
  const EXECUTE_DMG = 110;
  const EXECUTE_DUR = 0.95;

  /* ---------------- 无常可调参数（支持 URL query 覆盖，不写参数时用默认值） ----------------
   * 例：index.html?flasks=8&dmgMult=1.5&hurtMult=0.5
   *   flasks（别名 flask / bottles / healFlasks）   血瓶数量             默认 5（1–20）
   *   dmgMult（别名 damageMult / dmg）              无常造成伤害倍率     默认 1.0（0.05–20）
   *   hurtMult（别名 hurt / damageTakenMult）       无常受伤倍率         默认 1.0（0.05–20）
   */
  const FLASKS = Math.round(MW.queryNum(['flasks', 'flask', 'bottles', 'healFlasks'], 5, 1, 20));
  const DMG_MULT = MW.queryNum(['dmgMult', 'damageMult', 'dmg', 'dmg_mult'], 1.0, 0.05, 20);
  const HURT_MULT = MW.queryNum(['hurtMult', 'hurt', 'damageTakenMult', 'hurt_mult'], 1.0, 0.05, 20);

  /* ---------------- 红岚暴走演出「找死」（支持 URL query 覆盖） ----------------
   *   musicSpeed（别名 berserkMusicSpeed / bgmSpeed / berserkBgmSpeed）
   *     暴走演出结束后音乐加速倍率，默认 1.5（0.5–3）
   */
  const BERSERK_CUT_PAUSE = 1.0;      // 瑜夏倒地后的停顿（秒）
  const BERSERK_CUT_DUR = 1.85;       // 停顿结束后的演出时长（头大 + 找死 + 恢复）
  const BERSERK_CUT_GROW = 0.22;      // 头变大用时
  const BERSERK_CUT_HOLD_END = 1.35;  // 相对停顿结束，开始恢复原状的时间点
  const BERSERK_MUSIC_SPEED = MW.queryNum(['musicSpeed', 'berserkMusicSpeed', 'bgmSpeed', 'berserkBgmSpeed'], 1.5, 0.5, 3);

  const SCREEN = (x, y) => [ARENA.cx + x, ARENA.cy + y];

  /* ============================================================
   * 玩家：无常
   * ============================================================ */
  class Player {
    constructor(game) {
      this.game = game;
      this.maxHp = 120;
      this.maxFeathers = 5;
      this.maxFlasks = FLASKS;
      this.radius = 20;
      this.seed = 0.7;
      this.trail = new MW.Trail('w');
      this.reset();
    }

    reset() {
      this.x = 0; this.y = 156; this.vx = 0; this.vy = 0;
      this.facing = -Math.PI / 2;
      this.hp = this.maxHp; this.hpDelay = this.maxHp; this.hpDelayWait = 0;
      this.feathers = 3; this.flasks = this.maxFlasks;
      this.state = 'idle'; this.stateT = 0;
      this.walkPhase = 0; this.moving = false;
      this.attackIndex = 0; this.attackT = 0; this.attackDur = 0; this.attackCfg = null;
      this.attackHitDone = false; this.attackLunge = false; this.attackNext = false; this.attackSfx = false;
      this.comboNext = 0; this.comboResetTimer = 0;
      this.heavyT = 0; this.heavyDur = HEAVY_CFG.dur; this.heavyHitDone = false; this.heavySfx = false;
      this.parryT = 0; this.guardT = 0; this.parryPerfect = false; this.parryPerfectTimer = 0; this.parryCooldown = 0;
      this.dodgeT = 0; this.dodgeDur = DODGE_DUR; this.dodgeCd = 0; this.dodgeDir = [0, 1]; this.ghostT = 0;
      this.skillT = 0; this.skillPhase = 0; this.skillPhaseT = 0; this.skillHit = [false, false];
      this.skillDir = 0; this.skillDashTotal = 0; this.skillDashDone = 0; this.skillInvuln = 0; this.skillCooldown = 0; this.skillPhaseSfx = false;
      this.healT = 0; this.healDur = HEAL_DUR; this.healApplied = false;
      this.executeT = 0; this.executeDur = EXECUTE_DUR; this.executeHit = false; this.executeDone = false; this.executeDir = 0;
      this.hurtVx = 0; this.hurtVy = 0;
      this.invuln = 0; this.hitFlash = 0;
      this.attackBuf = 0; this.heavyBuf = 0; this.dodgeBuf = 0; this.parryBuf = 0; this.skillBuf = 0; this.healBuf = 0;
      this.trailActive = false; this.trail.clear();
      this.ghosts = [];
      this.comboCount = 0; this.comboTimer = 0;
      this.lastDodgeCast = -1;
    }

    get invulnKind() {
      if (this.state === 'dead') return 'dead';
      if (this.state === 'dodge' && this.dodgeT <= DODGE_IFRAME) return 'dodge';
      if (this.state === 'skill' && this.skillInvuln > 0) return 'skill';
      if (this.state === 'execute') return 'execute';
      if (this.invuln > 0) return 'invuln';
      return null;
    }
    get guarding() { return this.state === 'parry' && this.guardT <= PARRY_MAX; }

    faceBoss() {
      const b = this.game.boss;
      if (b && b.state !== 'dead' && !b.untargetable) {
        this.facing = Math.atan2(b.y - this.y, b.x - this.x);
      }
    }
    addFeather(n) {
      const before = this.feathers;
      this.feathers = Math.min(this.maxFeathers, this.feathers + n);
      return this.feathers - before;
    }
    inputDir() {
      const m = this.game.input.moveVector();
      const l = Math.hypot(m.x, m.y);
      return l > 0.01 ? [m.x / l, m.y / l] : null;
    }

    spawnGhost(life = 0.26, alpha = 0.32) {
      if (this.ghosts.length > 14) this.ghosts.shift();
      const pose = MW.characters.wuchangPose(this, this.game.t);
      pose.alpha = 1;
      this.ghosts.push({ x: this.x, y: this.y, facing: this.facing, pose, life, maxLife: life, alpha });
    }

    update(dt) {
      const g = this.game, input = g.input;
      // 计时器
      this.invuln = Math.max(0, this.invuln - dt);
      this.parryCooldown = Math.max(0, this.parryCooldown - dt);
      this.dodgeCd = Math.max(0, this.dodgeCd - dt);
      this.skillCooldown = Math.max(0, this.skillCooldown - dt);
      this.hitFlash = Math.max(0, this.hitFlash - dt * 5);
      if (this.hpDelay > this.hp) {
        this.hpDelayWait -= dt;
        if (this.hpDelayWait <= 0) this.hpDelay = Math.max(this.hp, this.hpDelay - dt * 42);
      } else this.hpDelay = this.hp;
      if (this.comboTimer > 0) { this.comboTimer -= dt; if (this.comboTimer <= 0) this.comboCount = 0; }
      if (this.comboResetTimer > 0 && this.state !== 'attack') {
        this.comboResetTimer -= dt;
        if (this.comboResetTimer <= 0) this.comboNext = 0;
      }
      // 输入缓冲
      if (input.consume('KeyJ')) this.attackBuf = 0.36;
      if (input.consume('KeyK')) this.heavyBuf = 0.4;
      if (input.consume('KeyI')) this.dodgeBuf = 0.18;
      if (input.consume('KeyL')) this.parryBuf = 0.18;
      if (input.consume('KeyU')) this.skillBuf = 0.22;
      if (input.consume('KeyO')) this.healBuf = 0.2;
      for (const k of ['attackBuf', 'heavyBuf', 'dodgeBuf', 'parryBuf', 'skillBuf', 'healBuf']) {
        if (this[k] > 0) this[k] = Math.max(0, this[k] - dt);
      }
      this.stateT += dt;
      this.trailActive = false;

      switch (this.state) {
        case 'dead': {
          this.x += this.hurtVx * dt; this.y += this.hurtVy * dt;
          this.hurtVx *= Math.pow(0.03, dt); this.hurtVy *= Math.pow(0.03, dt);
          ellipseClamp(this, ARENA.playRx, ARENA.playRy);
          break;
        }
        case 'execute': this.updateExecute(dt); break;
        case 'hurt': this.updateHurt(dt); break;
        case 'dodge': this.updateDodge(dt); break;
        case 'skill': this.updateSkill(dt); break;
        case 'parry': this.updateParry(dt); break;
        case 'heavy': this.updateHeavy(dt); break;
        case 'attack': this.updateAttack(dt); break;
        case 'heal': this.updateHeal(dt); break;
        default: this.updateFree(dt); break;
      }
    }

    updateFree(dt) {
      const g = this.game, input = g.input;
      // 行动优先级：闪避 > 弹反 > 技能 > 饮血 > 重击 > 轻击
      if (this.dodgeBuf > 0 && this.tryDodge()) return;
      if (this.parryBuf > 0 && this.tryParry()) return;
      if (this.skillBuf > 0 && this.trySkill()) return;
      if (this.healBuf > 0 && this.tryHeal()) return;
      if (this.heavyBuf > 0 && this.tryHeavy()) return;
      if (this.attackBuf > 0) {
        this.attackBuf = 0;
        const idx = this.comboResetTimer > 0 ? this.comboNext : 0;
        this.startAttack(idx);
        return;
      }
      // 移动
      const m = input.moveVector();
      const moving = Math.hypot(m.x, m.y) > 0.01;
      this.moving = moving;
      if (moving) {
        const speed = 258;
        this.x += m.x * speed * dt; this.y += m.y * speed * dt;
        ellipseClamp(this, ARENA.playRx, ARENA.playRy);
        this.walkPhase += dt * 11.5;
        this.facing = turnToward(this.facing, Math.atan2(m.y, m.x), 16 * dt);
        if (this.state !== 'walk') { this.state = 'walk'; this.stateT = 0; }
      } else if (this.state !== 'idle') {
        this.state = 'idle'; this.stateT = 0;
      }
    }

    /* ---------------- 五连斩 ---------------- */
    startAttack(idx) {
      const cfg = ATTACKS[idx];
      this.state = 'attack'; this.stateT = 0;
      this.attackIndex = idx; this.attackT = 0; this.attackDur = cfg.dur; this.attackCfg = cfg;
      this.attackHitDone = false; this.attackLunge = false; this.attackSfx = false; this.attackNext = false;
      this.comboNext = (idx + 1) % ATTACKS.length;
      this.attackBuf = 0;
      const b = this.game.boss;
      if (b && b.state !== 'dead' && !b.untargetable && dist(this.x, this.y, b.x, b.y) < 235) this.faceBoss();
      else { const d = this.inputDir(); if (d) this.facing = Math.atan2(d[1], d[0]); }
    }
    updateAttack(dt) {
      const g = this.game, cfg = this.attackCfg, b = g.boss;
      // 可取消窗口
      if (this.dodgeBuf > 0 && this.attackT > 0.03 && this.tryDodge()) return;
      if (this.parryBuf > 0 && this.attackT > 0.03 && this.tryParry()) return;
      if (this.skillBuf > 0 && this.attackT > 0.06 && this.trySkill()) return;
      this.attackT += dt;
      const u = clamp(this.attackT / this.attackDur, 0, 1);
      if (!this.attackSfx && u >= cfg.hitStart - 0.1) {
        this.attackSfx = true;
        g.audio.sfx('slash', { vol: 0.8 });
      }
      if (!this.attackLunge && u >= cfg.hitStart - 0.03) {
        this.attackLunge = true;
        const lunge = cfg.kind === 'spin' ? 8 : 16;
        this.x += Math.cos(this.facing) * lunge; this.y += Math.sin(this.facing) * lunge;
        ellipseClamp(this, ARENA.playRx, ARENA.playRy);
      }
      this.trailActive = u >= cfg.hitStart - 0.15 && u <= cfg.hitEnd + 0.1;
      if (!this.attackHitDone && u >= cfg.hitStart) {
        this.attackHitDone = true;
        g.playerHit(cfg.dmg, {
          range: cfg.range, arc: cfg.arc, kind: cfg.kind === 'spin' ? 'spin' : 'light',
          posture: cfg.kind === 'spin' ? 8 : 3, knock: cfg.kind === 'spin' ? 20 : 6,
          feather: cfg.feather || 0, label: cfg.name,
        });
      }
      if (this.attackBuf > 0 && u > 0.4) { this.attackNext = true; }
      if (this.heavyBuf > 0 && u > 0.55) { this.heavyBuf = 0; this.attackBuf = 0; this.startHeavy(); return; }
      if (u >= 1) {
        if (this.attackNext || this.attackBuf > 0) {
          this.attackNext = false; this.attackBuf = 0;
          this.startAttack(this.comboNext);
        } else {
          this.state = 'idle'; this.stateT = 0;
          this.comboResetTimer = 0.42;
        }
      }
    }

    /* ---------------- 重击 / 处决 ---------------- */
    tryHeavy() {
      const b = this.game.boss;
      this.heavyBuf = 0;
      if (b && b.state === 'kneel' && !b.executing && dist(this.x, this.y, b.x, b.y) <= 150) {
        this.startExecution();
        return true;
      }
      this.startHeavy();
      return true;
    }
    startHeavy() {
      this.state = 'heavy'; this.stateT = 0;
      this.heavyT = 0; this.heavyDur = HEAVY_CFG.dur; this.heavyHitDone = false; this.heavySfx = false;
      this.comboNext = 0; this.comboResetTimer = 0;
      const b = this.game.boss;
      if (b && b.state !== 'dead' && !b.untargetable && dist(this.x, this.y, b.x, b.y) < 210) this.faceBoss();
      else { const d = this.inputDir(); if (d) this.facing = Math.atan2(d[1], d[0]); }
      this.game.audio.sfx('dodge', { vol: 0.3 });
    }
    updateHeavy(dt) {
      const g = this.game, u = this.heavyT / this.heavyDur;
      if (this.dodgeBuf > 0 && this.tryDodge()) return;
      if (this.parryBuf > 0 && this.tryParry()) return;
      if (this.skillBuf > 0 && this.trySkill()) return;
      this.heavyT += dt;
      const k = clamp(this.heavyT / this.heavyDur, 0, 1);
      if (this.heavyHitDone && this.heavyBuf > 0 && k > 0.78) {
        const kb = g.boss;
        if (kb && kb.state === 'kneel' && !kb.executing && dist(this.x, this.y, kb.x, kb.y) <= 150) {
          this.heavyBuf = 0; this.startExecution(); return;
        }
      }
      this.trailActive = k >= HEAVY_CFG.hitStart - 0.08 && k <= HEAVY_CFG.hitEnd + 0.1;
      if (!this.heavySfx && k >= HEAVY_CFG.hitStart - 0.1) { this.heavySfx = true; g.audio.sfx('slashHeavy'); }
      if (!this.heavyHitDone && k >= HEAVY_CFG.hitStart) {
        this.heavyHitDone = true;
        this.x += Math.cos(this.facing) * 14; this.y += Math.sin(this.facing) * 14;
        ellipseClamp(this, ARENA.playRx, ARENA.playRy);
        g.playerHeavyHit();
      }
      if (k >= 1) { this.state = 'idle'; this.stateT = 0; }
    }

    startExecution() {
      const g = this.game, b = g.boss;
      this.state = 'execute'; this.stateT = 0;
      this.executeT = 0; this.executeDur = EXECUTE_DUR; this.executeHit = false; this.executeDone = false;
      this.trailActive = false;
      b.executing = true;
      b.stateT = Math.min(b.stateT, 0.1);
      this.faceBoss();
      this.executeDir = this.facing;
      g.stats.executions++;
      g.slowmo = Math.max(g.slowmo, 0.14);
      g.addHitstop(0.02);
      g.audio.sfx('dodge', { vol: 0.7 });
      g.flashScreen('rgba(255,210,150,0.12)', 0.14);
      g.ringBurst(b.x, b.y, 'rgba(255,215,150,0.9)', 1);
    }
    updateExecute(dt) {
      const g = this.game, b = g.boss;
      this.executeT += dt;
      const t = this.executeT;
      // 贴近目标
      const dx = b.x - this.x, dy = b.y - this.y, d = Math.hypot(dx, dy);
      if (t < 0.3 && d > 66) {
        const a = Math.atan2(dy, dx), step = Math.min(d - 64, 760 * dt);
        this.x += Math.cos(a) * step; this.y += Math.sin(a) * step;
        ellipseClamp(this, ARENA.playRx, ARENA.playRy);
      }
      this.faceBoss();
      this.trailActive = t > 0.36 && t < 0.62;
      if (!this.executeHit && t >= 0.44) {
        this.executeHit = true;
        const dealt = b.takeDamage(EXECUTE_DMG * DMG_MULT, { posture: 0, kind: 'execute' });
        const sp = SCREEN(b.x, b.y);
        g.floatTexts.add(sp[0] + rand(-10, 10), sp[1] - 166, '-' + dealt, { color: '#ffd27a', size: 40, life: 1.2, glow: '#ff7a3a', stroke: 'rgba(40,8,8,0.95)' });
        g.floatTexts.add(sp[0], sp[1] - 214, '处 决', { color: '#fff0cf', size: 34, life: 1.1, glow: '#ff5a3a', stroke: 'rgba(40,8,8,0.95)', pop: 0.3 });
        g.audio.sfx('execute');
        g.addHitstop(0.04); g.addShake(12);
        g.flashScreen('rgba(255,220,180,0.36)', 0.26);
        g.hitBurst(b.x, b.y, '#ffb36b', 34, 420, true);
        g.stats.damageDealt += dealt;
        g.stats.combo = 0;
      }
      if (!this.executeDone && t >= 0.8) {
        this.executeDone = true;
        b.afterExecution();
      }
      if (t >= this.executeDur) {
        this.state = 'idle'; this.stateT = 0; this.comboNext = 0; this.comboResetTimer = 0;
      }
    }

    /* ---------------- 打剑式 ---------------- */
    tryParry() {
      if (this.parryCooldown > 0) return false;
      if (['dodge', 'skill', 'execute', 'hurt', 'dead', 'heal'].includes(this.state)) return false;
      this.parryBuf = 0;
      // 取消攻击/重击后摇
      if (this.state === 'attack') { this.comboNext = (this.attackIndex + 1) % ATTACKS.length; this.comboResetTimer = 0.4; }
      if (this.state === 'heavy') { this.comboNext = 0; }
      this.state = 'parry'; this.stateT = 0;
      this.parryT = 0; this.guardT = 0; this.parryPerfect = false; this.parryPerfectTimer = 0;
      this.parryCooldown = 0;
      this.faceBoss();
      this.game.audio.sfx('dodge', { vol: 0.3 });
      return true;
    }
    updateParry(dt) {
      const g = this.game, input = g.input;
      this.parryT += dt; this.guardT += dt;
      if (this.dodgeBuf > 0 && this.parryT > 0.04 && this.tryDodge()) return;
      if (this.parryPerfect) {
        this.parryPerfectTimer -= dt;
        if (this.parryPerfectTimer <= 0) this.endParry();
        return;
      }
      if (this.parryT < 0.16) this.faceBoss();
      if (this.guardT >= PARRY_MAX || (!input.isDown('KeyL') && this.parryT > 0.18)) this.endParry();
    }
    endParry() {
      this.parryPerfect = false;
      this.parryCooldown = 0.2;
      this.state = 'idle'; this.stateT = 0; this.parryT = 0; this.guardT = 0;
    }

    /* ---------------- 闪避 ---------------- */
    tryDodge() {
      if (this.dodgeCd > 0) return false;
      if (['dodge', 'execute', 'hurt', 'dead'].includes(this.state)) return false;
      this.dodgeBuf = 0;
      let dir = this.inputDir();
      if (!dir) {
        const b = this.game.boss;
        if (b && b.state !== 'dead') {
          const a = Math.atan2(this.y - b.y, this.x - b.x);
          dir = [Math.cos(a), Math.sin(a)];
        } else dir = [Math.cos(this.facing), Math.sin(this.facing)];
      } else {
        this.facing = Math.atan2(dir[1], dir[0]);
      }
      this.state = 'dodge'; this.stateT = 0;
      this.dodgeT = 0; this.dodgeDur = DODGE_DUR; this.dodgeDir = dir; this.dodgeCd = DODGE_CD; this.ghostT = 0;
      this.comboNext = 0; this.comboResetTimer = 0;
      this.game.audio.sfx('dodge');
      const sp = SCREEN(this.x, this.y);
      this.game.particles.add({ x: sp[0], y: sp[1] + 2, vx: 0, vy: 0, life: 0.32, size: 16, sizeEnd: 44, color: 'rgba(200,230,255,0.55)', kind: 'ring', additive: true, glow: true, alpha: 0.6 });
      this.spawnGhost(0.24, 0.3);
      return true;
    }
    updateDodge(dt) {
      this.dodgeT += dt;
      const k = clamp(this.dodgeT / this.dodgeDur, 0, 1);
      const sp = lerp(790, 250, smooth(k));
      this.x += this.dodgeDir[0] * sp * dt; this.y += this.dodgeDir[1] * sp * dt;
      ellipseClamp(this, ARENA.playRx, ARENA.playRy);
      this.ghostT -= dt;
      if (this.ghostT <= 0 && k < 0.85) { this.ghostT = 0.032; this.spawnGhost(0.24, 0.28); }
      if (this.dodgeT >= this.dodgeDur) { this.state = 'idle'; this.stateT = 0; }
    }

    /* ---------------- 闪身斩 ---------------- */
    trySkill() {
      if (this.skillCooldown > 0) return false;
      if (['skill', 'execute', 'hurt', 'dead', 'heal', 'dodge'].includes(this.state)) return false;
      if (this.feathers < SKILL_COST) {
        this.skillBuf = 0;
        this.game.audio.sfx('deny');
        this.game.floatAtPlayer('羽毛不足', { color: '#c8d4e8', size: 20, life: 0.8 });
        return false;
      }
      this.skillBuf = 0;
      this.feathers -= SKILL_COST;
      this.comboNext = 0; this.comboResetTimer = 0;
      this.state = 'skill'; this.stateT = 0;
      this.skillT = 0; this.skillInvuln = 0.58; this.skillCooldown = 0.68;
      this.game.stats.skills++;
      this.startSkillPhase(0);
      this.game.audio.sfx('skill');
      this.game.slowmo = Math.max(this.game.slowmo, 0.05);
      this.game.addHitstop(0.008);
      this.game.flashScreen('rgba(170,230,255,0.1)', 0.12);
      return true;
    }
    startSkillPhase(ph) {
      const g = this.game, b = g.boss;
      this.skillPhase = ph; this.skillPhaseT = 0; this.skillHit[ph] = false; this.skillPhaseSfx = false;
      let aimed = false;
      if (b && b.state !== 'dead' && !b.untargetable && dist(this.x, this.y, b.x, b.y) < 620) {
        const a = Math.atan2(b.y - this.y, b.x - this.x);
        this.skillDir = a; this.facing = a;
        const d = dist(this.x, this.y, b.x, b.y);
        this.skillDashTotal = clamp(d - 58, 36, ph === 0 ? 205 : 185);
        aimed = true;
      }
      if (!aimed) {
        this.skillDashTotal = ph === 0 ? 185 : 165;
        this.facing = this.skillDir;
      }
      this.skillDashDone = 0;
      this.spawnGhost(0.28, 0.38);
      if (ph === 1) { g.audio.sfx('slashHeavy', { vol: 0.7 }); g.addShake(5); }
    }
    updateSkill(dt) {
      const g = this.game;
      this.skillT += dt; this.skillPhaseT += dt;
      this.skillInvuln = Math.max(0, this.skillInvuln - dt);
      const ph = this.skillPhase, t = this.skillPhaseT;
      const dashWin = ph === 0 ? 0.14 : 0.13;
      if (t <= dashWin) {
        const sp = this.skillDashTotal / dashWin;
        const step = Math.min(sp * dt, Math.max(0, this.skillDashTotal - this.skillDashDone));
        this.x += Math.cos(this.skillDir) * step; this.y += Math.sin(this.skillDir) * step;
        this.skillDashDone += step;
        ellipseClamp(this, ARENA.playRx, ARENA.playRy);
        this.ghostT -= dt;
        if (this.ghostT <= 0) { this.ghostT = 0.028; this.spawnGhost(0.3, 0.4); }
        // 拖尾粒子
        const sp2 = SCREEN(this.x, this.y);
        if (chance(0.7)) g.particles.add({ x: sp2[0] + rand(-12, 12), y: sp2[1] - rand(15, 85), vx: -Math.cos(this.skillDir) * rand(40, 120), vy: -Math.sin(this.skillDir) * rand(30, 80) - 20, life: rand(0.18, 0.34), size: rand(1.2, 2.8), sizeEnd: 0, color: ph === 0 ? '#c8f0ff' : '#ffe0d0', kind: 'streak', additive: true, glow: true });
      }
      this.trailActive = true;
      const hitTime = ph === 0 ? 0.125 : 0.115;
      if (!this.skillHit[ph] && t >= hitTime) {
        this.skillHit[ph] = true;
        g.playerHit(ph === 0 ? 22 : 34, {
          range: ph === 0 ? 110 : 120, arc: 195, kind: 'skill',
          posture: ph === 0 ? 10 : 15, knock: ph === 0 ? 8 : 20, label: ph === 0 ? '闪身斩·壹' : '闪身斩·贰',
        });
      }
      const dur = ph === 0 ? 0.25 : 0.32;
      if (t >= dur) {
        if (ph === 0) this.startSkillPhase(1);
        else { this.state = 'idle'; this.stateT = 0; this.skillCooldown = 0.55; this.trailActive = false; }
      }
    }

    /* ---------------- 饮血 ---------------- */
    tryHeal() {
      this.healBuf = 0;
      if (this.flasks <= 0) {
        this.game.audio.sfx('deny');
        this.game.floatAtPlayer('血已饮尽', { color: '#c8c0b8', size: 20, life: 0.8 });
        return false;
      }
      if (this.hp >= this.maxHp) {
        this.game.floatAtPlayer('气血充盈', { color: '#d8d0b8', size: 20, life: 0.8 });
        return false;
      }
      this.state = 'heal'; this.stateT = 0; this.healT = 0; this.healDur = HEAL_DUR; this.healApplied = false;
      this.comboNext = 0; this.comboResetTimer = 0;
      this.faceBoss();
      return true;
    }
    updateHeal(dt) {
      const g = this.game, input = g.input;
      this.healT += dt;
      this.faceBoss();
      const m = input.moveVector();
      if (Math.hypot(m.x, m.y) > 0.01) {
        this.x += m.x * 72 * dt; this.y += m.y * 72 * dt;
        ellipseClamp(this, ARENA.playRx, ARENA.playRy);
        this.walkPhase += dt * 4;
      }
      if (!this.healApplied && this.healT >= 0.34) {
        this.healApplied = true;
        this.flasks--;
        const before = this.hp;
        this.hp = Math.min(this.maxHp, this.hp + HEAL_AMT);
        g.stats.healed += this.hp - before;
        g.audio.sfx('heal');
        g.floatAtPlayer('+' + (this.hp - before), { color: '#b9f2b0', size: 26, life: 1.0, glow: '#5fd06a' });
        g.healBurst(this.x, this.y);
      }
      if (this.healT >= this.healDur) { this.state = 'idle'; this.stateT = 0; }
    }

    /* ---------------- 受击 ---------------- */
    hurt(dmg, knock, angle) {
      const g = this.game;
      if (this.state === 'dead' || this.invulnKind) return false;
      dmg = Math.round(dmg);
      this.hp = Math.max(0, this.hp - dmg);
      this.hpDelayWait = 0.35;
      this.invuln = 0.5;
      this.hitFlash = 1;
      this.comboNext = 0; this.comboResetTimer = 0; this.comboCount = 0; this.comboTimer = 0;
      this.attackNext = false; this.attackHitDone = true; this.heavyHitDone = true; this.skillHit = [true, true];
      const sp = SCREEN(this.x, this.y);
      g.particles.add({ x: sp[0], y: sp[1] - 52, vx: 0, vy: 0, life: 0.3, size: 18, sizeEnd: 52, color: 'rgba(255,90,70,0.8)', kind: 'ring', additive: true, glow: true });
      g.hitBurst(this.x, this.y, '#ff6a52', 12, 240, false);
      if (this.hp <= 0) {
        this.state = 'dead'; this.stateT = 0;
        this.hurtVx = Math.cos(angle) * 170; this.hurtVy = Math.sin(angle) * 170;
        g.onPlayerDeath();
        return true;
      }
      this.state = 'hurt'; this.stateT = 0;
      const k = knock * 9 + 150;
      this.hurtVx = Math.cos(angle) * k; this.hurtVy = Math.sin(angle) * k;
      return true;
    }
    updateHurt(dt) {
      this.x += this.hurtVx * dt; this.y += this.hurtVy * dt;
      this.hurtVx *= Math.pow(0.02, dt); this.hurtVy *= Math.pow(0.02, dt);
      ellipseClamp(this, ARENA.playRx, ARENA.playRy);
      if (this.stateT >= 0.3) { this.state = 'idle'; this.stateT = 0; }
    }
  }

  /* ============================================================
   * 游戏主体
   * ============================================================ */
  class Game {
    constructor() {
      this.canvas = document.getElementById('game');
      this.ctx = this.canvas.getContext('2d');
      this.canvas.width = W; this.canvas.height = H;
      this.input = new MW.Input();
      this.audio = new MW.AudioEngine();
      this.particles = new MW.Particles();
      this.floatTexts = new MW.FloatTexts();
      this.ambient = new MW.Ambient();
      this.trailW = new MW.Trail('w');
      this.trailB = new MW.Trail('b');
      this.boss = new MW.Boss(this);
      this.player = new Player(this);
      this.summons = new MW.summons.SummonDirector(this);
      this.cutscene = null;
      this.hazards = [];
      this.ghosts = [];
      this.dodgedCasts = new Set();
      this.mode = 'title';
      this.t = 0; this.time = 0; this.fightTime = 0; this.titleT = 0;
      this.slowmo = 0; this.hitstop = 0; this.shakeMag = 0; this.shakeX = 0; this.shakeY = 0;
      this.flash = null; this.banner = null; this.moveCallout = null;
      this.phase2 = false; this.resultShown = false; this.resultWin = false;
      this.introActive = false; this.introT = 0; this.introCardHidden = false;
      this.deathDelay = 0; this.bossHpDelay = 720; this.bossHpDelayWait = 0;
      this.stats = this.newStats();
      this.ui = {
        title: document.getElementById('titleScreen'),
        intro: document.getElementById('introCard'),
        pause: document.getElementById('pauseScreen'),
        result: document.getElementById('resultScreen'),
        resultSeal: document.getElementById('resultSeal'),
        resultTitle: document.getElementById('resultTitle'),
        resultSub: document.getElementById('resultSub'),
        resultStats: document.getElementById('resultStats'),
        muteBtn: document.getElementById('muteBtn'),
        gate: document.getElementById('audioGate'),
        startBtn: document.getElementById('startBtn'),
        retryBtn: document.getElementById('retryBtn'),
        titleBtn: document.getElementById('titleBtn'),
        resumeBtn: document.getElementById('resumeBtn'),
      };
      this.bgCanvas = document.createElement('canvas');
      this.bgCanvas.width = W; this.bgCanvas.height = H;
      this.buildBackground();
      this.audioGateOpen = true;
      // 在加载界面 / 主界面显示当前版本号
      const verText = "v" + (window.__ASSET_V || "1");
      const lvEl = document.getElementById("loadingVer"); if (lvEl) lvEl.textContent = verText;
      const tvEl = document.getElementById("titleVer"); if (tvEl) tvEl.textContent = verText;
      this.loading = true; // 资源预加载中：禁止开始/播放
      this.bindUI();
      this.touchMode = !!MW.IS_TOUCH;
      if (this.touchMode && MW.setupTouchControls) MW.setupTouchControls(this);
      this.last = 0;
      this.loop = this.loop.bind(this);
      requestAnimationFrame(this.loop);
    }

    newStats() {
      return { damageDealt: 0, damageTaken: 0, parries: 0, dodges: 0, executions: 0, kneels: 0, staggers: 0, skills: 0, healed: 0, maxCombo: 0, combo: 0, comboTimer: 0, hits: 0, swings: 0 };
    }

    /* ---------------- UI / 流程 ---------------- */
    bindUI() {
      const click = (el, fn) => {
        if (!el) return;
        el.addEventListener('click', (e) => {
          e.preventDefault();
          this.audio.resume();
          fn();
          if (el.blur) el.blur();
        });
      };
      click(this.ui.startBtn, () => this.startGame());
      click(this.ui.retryBtn, () => this.startGame());
      click(this.ui.titleBtn, () => this.returnToTitle());
      click(this.ui.resumeBtn, () => this.togglePause(false));
      click(this.ui.muteBtn, () => this.toggleMute());
      // 点击任意位置继续：解除浏览器自动播放限制并开始播放标题音乐
      const gate = this.ui.gate;
      const enterGate = (e) => {
        if (e && e.cancelable) e.preventDefault();
        this.dismissAudioGate();
      };
      if (gate) {
        gate.addEventListener('pointerdown', enterGate);
        gate.addEventListener('click', enterGate);
      }
    }

    dismissAudioGate() {
      if (this.loading) return;
      if (!this.audioGateOpen) return;
      this.audioGateOpen = false;
      if (this.ui.gate) { this.ui.gate.classList.add('hidden'); this.ui.gate.classList.remove('show'); }
      this.audio.resume();
      if (this.mode === 'title') this.audio.playMusic('title');
    }
    showOverlay(name) {
      const el = this.ui[name];
      if (el) { el.classList.remove('hidden'); el.classList.add('show'); }
    }
    hideOverlay(name) {
      const el = this.ui[name];
      if (el) { el.classList.remove('show'); el.classList.add('hidden'); }
    }
    toggleMute() {
      const m = this.audio.toggleMute();
      if (this.ui.muteBtn) {
        this.ui.muteBtn.textContent = m ? '声音：关' : '声音：开';
        this.ui.muteBtn.classList.toggle('muted', m);
      }
      return m;
    }

    startGame() {
      this.input.clearVirtual();
      this.audio.resume();
      this.audio.duck(false);
      this.audio.playMusic('fight');
      this.resetFight();
      this.mode = 'playing';
      this.hideOverlay('title'); this.hideOverlay('result'); this.hideOverlay('pause');
      this.showOverlay('intro');
      this.introCardHidden = false;
    }

    resetFight() {
      this.hazards.length = 0;
      this.particles.clear(); this.floatTexts.clear();
      this.trailW.clear(); this.trailB.clear();
      this.player.reset(); this.boss.reset();
      this.summons.reset();
      this.cutscene = null;
      this.ghosts.length = 0; this.dodgedCasts = new Set();
      this.time = 0; this.fightTime = 0; this.phase2 = false;
      this.slowmo = 0; this.hitstop = 0; this.shakeMag = 0; this.flash = null; this.banner = null; this.moveCallout = null;
      this.stats = this.newStats();
      this.resultShown = false; this.resultWin = false; this.deathDelay = 0;
      this.bossHpDelay = this.boss.maxHp; this.bossHpDelayWait = 0;
      this.introActive = true; this.introT = 0; this.introCardHidden = false;
      this.audio.setMode('fight');
    }

    returnToTitle() {
      this.mode = 'title';
      this.hideOverlay('result'); this.hideOverlay('pause'); this.hideOverlay('intro');
      this.showOverlay('title');
      this.input.clearVirtual();
      this.audio.duck(false);
      this.audio.playMusic('title');
      this.titleT = 0;
      this.player.invuln = 0;
      this.hitstop = 0; this.slowmo = 0; this.shakeMag = 0;
      this.summons.clearAll();
      this.cutscene = null; this.boss.cutsceneShout = false;
    }

    togglePause(force) {
      if (this.cutscene) return;
      if (force === false || this.mode === 'paused') {
        if (this.mode !== 'paused') return;
        this.mode = 'playing'; this.hideOverlay('pause'); this.audio.duck(false);
        return;
      }
      if (this.mode !== 'playing' || this.introActive) return;
      this.mode = 'paused'; this.showOverlay('pause'); this.audio.duck(true);
      this.input.clearVirtual();
    }

    showResult(win) {
      if (this.resultShown) return;
      this.resultShown = true; this.resultWin = win; this.mode = 'result';
      this.audio.setMode(win ? 'victory' : 'defeat');
      this.audio.playMusic(win ? 'victory' : 'defeat');
      this.audio.duck(false);
      const st = this.stats;
      if (this.ui.resultSeal) this.ui.resultSeal.textContent = win ? '胜' : '败';
      if (this.ui.resultTitle) this.ui.resultTitle.textContent = win ? '血月已寂' : '魂归渊虚';
      if (this.ui.resultSub) {
        this.ui.resultSub.textContent = win
          ? '红岚跪倒于齐云初雪之下，佛源镇的血月终于沉落。'
          : '红岚的剑快过风雪。稳住呼吸，看准剑势，再战一场。';
      }
      const result = this.ui.result;
      if (result) { result.classList.toggle('win', win); result.classList.toggle('lose', !win); }
      const rows = [
        ['用时', formatTime(this.fightTime)],
        ['造成伤害', Math.round(st.damageDealt)],
        ['精准格挡', st.parries + ' 次'],
        ['无敌闪避', st.dodges + ' 次'],
        ['处决', st.executions + ' 次'],
        ['最高连斩', st.maxCombo + ' 击'],
        ['承受伤害', Math.round(st.damageTaken)],
        ['剩余血瓶', this.player.flasks + ' / ' + this.player.maxFlasks],
      ];
      if (this.ui.resultStats) {
        this.ui.resultStats.innerHTML = rows.map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join('');
      }
      this.showOverlay('result');
      if (this.ui.retryBtn) this.ui.retryBtn.textContent = win ? '再战红岚' : '重整旗鼓';
    }

    /* ---------------- 主循环 ---------------- */
    loop(ts) {
      requestAnimationFrame(this.loop);
      if (!this.last) this.last = ts;
      let rawDt = (ts - this.last) / 1000;
      this.last = ts;
      if (rawDt > 0.05) rawDt = 0.05; // 防止切后台后大步长
      if (rawDt <= 0) rawDt = 0.001;
      if (this.mode !== 'paused') this.t += rawDt;
      this.update(rawDt);
      this.draw();
      this.input.endFrame();
    }

    update(rawDt) {
      const input = this.input;
      // 全局静音
      if (input.wasPressed('KeyM')) this.toggleMute();
      // 震屏 / 闪白衰减
      if (this.shakeMag > 0) {
        this.shakeMag = Math.max(0, this.shakeMag - rawDt * 46);
        this.shakeX = (Math.random() * 2 - 1) * this.shakeMag;
        this.shakeY = (Math.random() * 2 - 1) * this.shakeMag * 0.7;
      } else { this.shakeX = 0; this.shakeY = 0; }
      if (this.flash) { this.flash.t += rawDt; if (this.flash.t >= this.flash.dur) this.flash = null; }

      if (this.mode === 'title') {
        this.titleT += rawDt;
        this.ambient.update(rawDt, 1);
        if (input.wasPressed('Enter') || input.wasPressed('Space')) {
          if (this.audioGateOpen) this.dismissAudioGate();
          else { this.audio.resume(); this.startGame(); }
        }
        return;
      }
      if (this.mode === 'paused') {
        if (input.wasPressed('Escape') || input.wasPressed('KeyP')) this.togglePause(false);
        return;
      }
      if (this.mode === 'result') {
        this.ambient.update(rawDt, this.phase2 ? 2 : 1);
        this.particles.update(rawDt * 0.7); this.floatTexts.update(rawDt);
        this.trailW.update(rawDt); this.trailB.update(rawDt);
        this.ghosts.forEach(g => g.life -= rawDt); this.ghosts = this.ghosts.filter(g => g.life > 0);
        if (input.wasPressed('KeyR') || input.wasPressed('Enter') || input.wasPressed('Space')) this.startGame();
        else if (input.wasPressed('Escape')) this.returnToTitle();
        return;
      }

      // mode === 'playing'
      if (this.introActive) {
        this.introT += rawDt;
        this.boss.update(rawDt);
        this.ambient.update(rawDt, 1);
        this.particles.update(rawDt * 0.5); this.floatTexts.update(rawDt);
        if (this.introT > 1.65 && !this.introCardHidden) { this.introCardHidden = true; this.hideOverlay('intro'); }
        const skipKeys = ['Enter', 'Space', 'KeyJ', 'KeyK', 'KeyL', 'KeyI', 'KeyU', 'KeyO', 'KeyW', 'KeyA', 'KeyS', 'KeyD'];
        if (this.introT > 0.3 && skipKeys.some(k => input.wasPressed(k))) {
          this.boss.skipIntro();
          this.introCardHidden = true; this.hideOverlay('intro');
        }
        if (this.boss.state !== 'intro') {
          this.introActive = false;
          if (!this.introCardHidden) { this.introCardHidden = true; this.hideOverlay('intro'); }
          this.introT = 0;
        }
        return;
      }
      if (input.wasPressed('Escape') || input.wasPressed('KeyP')) { if (!this.cutscene) { this.togglePause(true); return; } }

      if (this.hitstop > 0) {
        this.hitstop -= rawDt;
        this.updateAmbientOnly(rawDt);
        return;
      }
      let dt = rawDt;
      if (this.slowmo > 0) { this.slowmo -= rawDt; dt *= 0.55; }
      this.time += dt;
      if (this.player.state !== 'dead' && this.boss.state !== 'dead') this.fightTime += dt;

      // 红岚暴走演出：所有操作失效，等待叫喊结束
      if (this.cutscene) { this.updateCutscene(dt, rawDt); return; }

      // 更新角色与判定
      this.player.update(dt);
      this.boss.update(dt);
      this.summons.update(dt);
      this.resolveBodies(dt);
      this.updateHazards(dt);
      this.updateGhosts(dt);
      this.particles.update(dt);
      this.floatTexts.update(dt);
      this.trailW.update(dt); this.trailB.update(dt);
      this.ambient.update(dt, this.phase2 ? 2 : 1);
      this.updateBossHpDelay(rawDt);

      // 提示计时
      if (this.moveCallout) { this.moveCallout.t += rawDt; if (this.moveCallout.t >= this.moveCallout.dur) this.moveCallout = null; }
      if (this.banner) { this.banner.t += rawDt; if (this.banner.t >= this.banner.dur) this.banner = null; }
      if (this.stats.comboTimer > 0) {
        this.stats.comboTimer -= dt;
        if (this.stats.comboTimer <= 0) this.stats.combo = 0;
      }
      // 玩家死亡后的结算延时
      if (this.player.state === 'dead') {
        this.deathDelay -= rawDt;
        if (this.deathDelay <= 0 && !this.resultShown) this.showResult(false);
      }
    }

    /* ---------------- 暴走演出：「找死」 ---------------- */
    updateCutscene(dt, rawDt) {
      const cs = this.cutscene, p = this.player, b = this.boss;
      cs.t += dt;
      // 所有操作失效：强制保持站立并面向红岚
      p.vx = 0; p.vy = 0; p.moving = false; p.trailActive = false;
      if (p.state !== 'idle' && p.state !== 'dead') { p.state = 'idle'; p.stateT = 0; }
      p.faceBoss();
      // 世界演出继续（瑜夏倒地 / 粒子 / 飘字）
      this.summons.update(dt);
      this.updateGhosts(dt);
      this.particles.update(dt);
      this.floatTexts.update(dt);
      this.trailW.update(dt); this.trailB.update(dt);
      this.ambient.update(dt, 2);
      this.updateBossHpDelay(rawDt);
      if (this.moveCallout) { this.moveCallout.t += rawDt; if (this.moveCallout.t >= this.moveCallout.dur) this.moveCallout = null; }
      if (this.banner) { this.banner.t += rawDt; if (this.banner.t >= this.banner.dur) this.banner = null; }
      // 大叫「找死」
      if (cs.t >= cs.shoutAt && !cs.shouted) {
        cs.shouted = true;
        this.addShake(18);
        this.flashScreen('rgba(255,50,35,0.34)', 0.34);
        this.audio.sfx('berserkShout', { vol: 1 });
        this.ringBurst(b.x, b.y, 'rgba(255,90,70,0.95)', 3);
        const sp = SCREEN(b.x, b.y);
        for (let i = 0; i < 20; i++) {
          const a = rand(0, TAU), v = rand(80, 380);
          this.particles.add({
            x: sp[0] + rand(-14, 14), y: sp[1] - rand(40, 120), vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6 - rand(20, 120),
            drag: 0.05, life: rand(0.3, 0.7), size: rand(1.8, 4), sizeEnd: 0,
            color: choice(['#ff9a6a', '#ffe0c0', '#ff5a3a']), kind: 'streak', additive: true, glow: true, glowSize: 12,
          });
        }
      }
      if (cs.t >= cs.dur) {
        this.cutscene = null;
        b.cutsceneShout = false;
        b.startBerserk();
        this.audio.resumeMusic(BERSERK_MUSIC_SPEED);
      }
    }

    cutsceneHeadScale() {
      const cs = this.cutscene;
      if (!cs) return 1;
      const t = cs.t - (cs.pause || 0);
      if (t <= 0) return 1;
      if (t < cs.growT) return 1 + easeOutCubic(clamp(t / cs.growT, 0, 1));
      if (t < cs.holdEnd) return 2 + Math.sin(t * 38) * 0.035;
      return 2 - easeInOut(clamp((t - cs.holdEnd) / Math.max(0.01, cs.dur - cs.holdEnd), 0, 1));
    }

    drawCutsceneShout(ctx) {
      const cs = this.cutscene;
      if (!cs || cs.t < cs.shoutAt) return;
      const b = this.boss;
      const t = cs.t - cs.shoutAt;
      const holdEnd = cs.holdEnd - cs.shoutAt;
      const fade = t > holdEnd ? clamp(1 - (t - holdEnd) / Math.max(0.01, cs.dur - cs.holdEnd), 0, 1) : 1;
      const pop = t < 0.16 ? 1 + (1 - easeOutCubic(clamp(t / 0.16, 0, 1))) * 1.1 : 1;
      const shakeX = Math.sin(t * 46) * 3.5 * clamp(t / 0.1, 0, 1) * fade;
      const sx = ARENA.cx + b.x;
      const sy = Math.max(150, ARENA.cy + b.y - 172);
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(sx + shakeX, sy);
      ctx.scale(pop, pop);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '900 96px "KaiTi","STKaiti","FangSong","Microsoft YaHei",serif';
      ctx.lineJoin = 'round';
      ctx.save(); ctx.globalAlpha = fade * 0.32; ctx.lineWidth = 28; ctx.strokeStyle = '#ff3a2a'; ctx.strokeText('找 死', 0, 0); ctx.restore();
      ctx.lineWidth = 12; ctx.strokeStyle = 'rgba(24,4,6,0.95)'; ctx.strokeText('找 死', 0, 0);
      const g = ctx.createLinearGradient(0, -48, 0, 48);
      g.addColorStop(0, '#fff2e0'); g.addColorStop(0.45, '#ff7a5a'); g.addColorStop(1, '#c41f1a');
      ctx.fillStyle = g; ctx.fillText('找 死', 0, 0);
      ctx.restore();
    }

    updateAmbientOnly(rawDt) {
      // 命中顿帧只冻结角色/判定，粒子、刀光与飘字继续运动，避免整屏“卡死”感
      this.ambient.update(rawDt, this.phase2 ? 2 : 1);
      this.particles.update(rawDt);
      this.floatTexts.update(rawDt);
      this.trailW.update(rawDt); this.trailB.update(rawDt);
      this.updateGhosts(rawDt);
      if (this.moveCallout) { this.moveCallout.t += rawDt; if (this.moveCallout.t >= this.moveCallout.dur) this.moveCallout = null; }
      if (this.banner) { this.banner.t += rawDt; if (this.banner.t >= this.banner.dur) this.banner = null; }
    }

    updateBossHpDelay(rawDt) {
      if (this.bossHpDelay > this.boss.hp) {
        this.bossHpDelayWait -= rawDt;
        if (this.bossHpDelayWait <= 0) this.bossHpDelay = Math.max(this.boss.hp, this.bossHpDelay - rawDt * 36);
      } else this.bossHpDelay = this.boss.hp;
    }

    resolveBodies(dt) {
      const p = this.player, b = this.boss;
      if (b.state === 'dead' || b.state === 'phaseTransition' || !b.visible) return;
      if (['dodge', 'skill', 'execute', 'dead'].includes(p.state)) return;
      const dx = p.x - b.x, dy = p.y - b.y;
      const d = Math.hypot(dx, dy) || 1;
      const minD = p.radius + b.radius + 2;
      if (d < minD) {
        const push = minD - d;
        const nx = dx / d, ny = dy / d;
        p.x += nx * push; p.y += ny * push;
        if (b.state === 'idle' || b.state === 'stagger' || b.state === 'kneel') { b.x -= nx * push * 0.25; b.y -= ny * push * 0.25; }
        ellipseClamp(p, ARENA.playRx, ARENA.playRy);
        ellipseClamp(b, ARENA.playRx, ARENA.playRy);
      }
    }

    updateGhosts(dt) {
      for (let i = this.ghosts.length - 1; i >= 0; i--) {
        const g = this.ghosts[i]; g.life -= dt; if (g.life <= 0) this.ghosts.splice(i, 1);
      }
      for (const gh of this.player.ghosts) gh.life -= dt;
      this.player.ghosts = this.player.ghosts.filter(g => g.life > 0);
    }

    /* ---------------- 预警区与弹道 ---------------- */
    addHazard(h) {
      this.hazards.push(h);
      return h;
    }

    updateHazards(dt) {
      const p = this.player;
      const arr = this.hazards;
      for (let i = arr.length - 1; i >= 0; i--) {
        const h = arr[i];
        if (h.dead) { arr.splice(i, 1); continue; }
        h.t += dt;
        if (h.shape === 'fan') {
          if (h.t > h.delay + 0.25) { h.dead = true; arr.splice(i, 1); }
          continue;
        }
        if (h.shape === 'tornado') {
          // 跟踪旋风：限制转向速率追向无常
          if (h.t < h.delay) continue;
          const target = Math.atan2(p.y - h.y, p.x - h.x);
          const diff = angleDiff(target, h.dir);
          const maxTurn = (h.turnRate || 1.25) * dt;
          h.dir += clamp(diff, -maxTurn, maxTurn);
          h.x += Math.cos(h.dir) * h.speed * dt;
          h.y += Math.sin(h.dir) * h.speed * dt;
          const tobj = { x: h.x, y: h.y };
          ellipseClamp(tobj, ARENA.playRx * 0.98, ARENA.playRy * 0.98);
          h.x = tobj.x; h.y = tobj.y;
          h.life -= dt;
          if (h.life <= 0) { h.dead = true; arr.splice(i, 1); continue; }
          if (!h.hitPlayer && p.state !== 'dead' && dist(h.x, h.y, p.x, p.y) <= h.radius + p.radius * 0.5) {
            this.resolveHazard(h);
            if (h.hitPlayer || h.dead) { h.dead = true; arr.splice(i, 1); continue; }
          }
          continue;
        }
        if (h.shape === 'projectile') {
          if (h.t < h.delay) continue;
          const moveDt = Math.min(dt, h.t - h.delay);
          h.x += Math.cos(h.dir) * h.speed * moveDt;
          h.y += Math.sin(h.dir) * h.speed * moveDt;
          h.life -= moveDt;
          const nx = h.x / (ARENA.rx * 1.04), ny = h.y / (ARENA.ry * 1.08);
          if (h.life <= 0 || nx * nx + ny * ny > 1.25) { h.dead = true; arr.splice(i, 1); continue; }
          if (!h.hitPlayer && p.state !== 'dead' && dist(h.x, h.y, p.x, p.y) <= h.radius + p.radius * 0.45) {
            this.resolveHazard(h);
            if (h.dead) { arr.splice(i, 1); continue; }
          }
          continue;
        }
        // 近战 / 地面范围
        const endT = h.delay + h.activeDur;
        if (h.t > endT + 0.22) { h.dead = true; arr.splice(i, 1); continue; }
        if (h.t >= h.delay && h.t <= endT && !h.hitPlayer && p.state !== 'dead') {
          let hit = false;
          if (h.shape === 'arc') {
            const ox = h.follow ? this.boss.x : h.x, oy = h.follow ? this.boss.y : h.y;
            hit = hitArc(ox, oy, h.dir, h.radius, h.halfArc, p.x, p.y, p.radius);
          } else if (h.shape === 'circle') {
            hit = hitCircle(h.x, h.y, h.radius, p.x, p.y, p.radius);
          } else if (h.shape === 'line') {
            const x2 = h.x + Math.cos(h.dir) * h.length, y2 = h.y + Math.sin(h.dir) * h.length;
            hit = hitCapsule(h.x, h.y, x2, y2, h.width, p.x, p.y, p.radius);
          }
          if (hit) this.resolveHazard(h);
        }
      }
    }

    resolveHazard(h) {
      const p = this.player, g = this;
      if (h.hitPlayer || h.dead || p.state === 'dead') return;
      const inv = p.invulnKind;
      if (inv) {
        if (inv === 'dodge') {
          h.dodged = true;
          if (!this.dodgedCasts.has(h.castId)) {
            this.dodgedCasts.add(h.castId);
            this.stats.dodges++;
            const gained = p.addFeather(1);
            this.slowmo = Math.max(this.slowmo, 0.08);
            this.addHitstop(0.012);
            this.flashScreen('rgba(190,235,255,0.12)', 0.14);
            this.audio.sfx('dodgePerfect');
            const sp = SCREEN(p.x, p.y);
            this.floatTexts.add(sp[0], sp[1] - 138, '闪 身', { color: '#e8f7ff', size: 26, life: 0.8, glow: '#8fd8ff', stroke: 'rgba(10,24,40,0.95)' });
            this.floatTexts.add(sp[0] + 46, sp[1] - 170, gained > 0 ? '+1 羽' : '羽满', { color: '#ffe2a0', size: 22, life: 0.95, glow: '#ffb84a', stroke: 'rgba(40,20,10,0.95)' });
            this.ringBurst(p.x, p.y, 'rgba(170,230,255,0.9)', 2);
            this.spawnFeathers(p.x, p.y, gained > 0 ? 3 : 1, true);
            this.stats.damageDealt = this.stats.damageDealt;
          }
          return;
        }
        // 技能 / 处决 / 受击后无敌
        return;
      }
      if (p.guarding) {
        if (h.parryable && p.parryT <= PARRY_WINDOW) {
          // 精准格挡
          p.parryPerfect = true; p.parryPerfectTimer = 0.28;
          this.audio.sfx('parry');
          this.stats.parries++;
          if (h.shape === 'projectile') {
            const px = h.x, py = h.y;
            h.dead = true; h.parried = true;
            this.parryFx(px, py, true);
            if (h.owner !== 'summon') this.boss.onParried(h);
          } else {
            h.parried = true; h.dead = true;
            this.parryFx(p.x + Math.cos(p.facing) * 46, p.y + Math.sin(p.facing) * 40, false);
            this.boss.onParried(h);
          }
          this.onParry(h, h.shape === 'projectile');
          return;
        }
        // 普通格挡
        h.hitPlayer = true;
        if (h.shape === 'projectile') h.dead = true;
        const chip = h.dmg > 0 ? Math.max(1, Math.round(h.dmg * (h.parryable ? 0.35 : 0.65) * HURT_MULT)) : 0;
        p.hp = Math.max(0, p.hp - chip);
        p.hpDelayWait = 0.35; p.hitFlash = 0.7;
        this.stats.damageTaken += chip;
        const a = Math.atan2(p.y - (h.follow ? this.boss.y : h.y), p.x - (h.follow ? this.boss.x : h.x));
        const kb = h.knock * 2.2;
        p.x += Math.cos(a) * kb; p.y += Math.sin(a) * kb; ellipseClamp(p, ARENA.playRx, ARENA.playRy);
        this.audio.sfx('guard');
        this.addShake(2.5); this.addHitstop(0.008);
        this.flashScreen('rgba(255,220,170,0.1)', 0.12);
        const sp = SCREEN(p.x, p.y);
        this.floatTexts.add(sp[0] + rand(-8, 8), sp[1] - 136, '-' + chip, { color: '#ffd8b0', size: 20, life: 0.75 });
        this.hitBurst(p.x, p.y, '#ffd890', 8, 180, false);
        if (p.hp <= 0) { p.state = 'dead'; p.stateT = 0; p.hurtVx = Math.cos(a) * 120; p.hurtVy = Math.sin(a) * 120; this.onPlayerDeath(); }
        return;
      }
      // 命中玩家
      h.hitPlayer = true;
      if (h.shape === 'projectile') h.dead = true;
      const srcX = h.follow ? this.boss.x : (h.shape === 'projectile' ? h.x - Math.cos(h.dir) * 20 : h.x);
      const srcY = h.follow ? this.boss.y : (h.shape === 'projectile' ? h.y - Math.sin(h.dir) * 20 : h.y);
      const ang = Math.atan2(p.y - srcY, p.x - srcX);
      const taken = h.dmg > 0 ? Math.max(1, Math.round(h.dmg * HURT_MULT)) : 0;
      const ok = p.hurt(taken, h.knock, ang);
      if (ok) {
        this.stats.damageTaken += taken;
        if (p.state !== 'dead') this.onPlayerHurt(h, taken);
      }
    }

    parryFx(x, y, isProjectile) {
      const sp = SCREEN(x, y);
      const sx = sp[0], sy = sp[1] - 52;
      this.slowmo = Math.max(this.slowmo, 0.1);
      this.addHitstop(0.025); this.addShake(6);
      this.flashScreen('rgba(255,245,220,0.22)', 0.2);
      // 火花
      for (let i = 0; i < 20; i++) {
        const a = rand(0, TAU), v = rand(140, 520);
        this.particles.add({
          x: sx, y: sy, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.8 - 40, drag: 0.06, grav: 380,
          life: rand(0.25, 0.6), size: rand(1.6, 3.8), sizeEnd: 0, color: choice(['#fff6d8', '#ffd27a', '#ffb05a', '#ffffff']),
          kind: 'streak', additive: true, glow: true, glowSize: 14,
        });
      }
      for (let i = 0; i < 2; i++) {
        this.particles.add({ x: sx, y: sy, vx: 0, vy: 0, life: 0.34 - i * 0.08, size: 12 + i * 10, sizeEnd: 74 + i * 46, color: 'rgba(255,236,190,0.95)', kind: 'ring', additive: true, glow: true, glowSize: 16 });
      }
      // 交叉剑光
      this.particles.add({ x: sx, y: sy, vx: 0, vy: 0, life: 0.22, size: 5, sizeEnd: 1, color: 'rgba(255,250,230,0.95)', kind: 'slash', radius: 42, a0: -2.4, a1: 0.5, additive: true, glow: true, glowSize: 18, rot: 0.2 });
      this.particles.add({ x: sx, y: sy, vx: 0, vy: 0, life: 0.22, size: 4, sizeEnd: 1, color: 'rgba(255,220,170,0.9)', kind: 'slash', radius: 38, a0: 2.6, a1: 5.4, additive: true, glow: true, glowSize: 16, rot: -0.3 });
    }

    onParry(h, isProjectile) {
      const sub = h && h.style === 'fireball' ? '烈焰反震' : (isProjectile ? '剑气反震' : '打剑式 · 破势');
      this.showBanner('精 准 格 挡', sub, { dur: 0.85, color: '#ffe4a6', style: 'parry' });
    }

    onPlayerHurt(h, dmg) {
      this.audio.sfx('hurt');
      this.addShake(6); this.addHitstop(0.02);
      this.flashScreen('rgba(180,24,24,0.22)', 0.22);
      const sp = SCREEN(this.player.x, this.player.y);
      this.floatTexts.add(sp[0] + rand(-8, 8), sp[1] - 140, '-' + dmg, { color: '#ff6a58', size: 30, life: 1.0, glow: '#ff2a1a', stroke: 'rgba(30,6,6,0.95)' });
      this.particles.add({ x: sp[0], y: sp[1] - 50, vx: 0, vy: 0, life: 0.32, size: 22, sizeEnd: 80, color: 'rgba(255,70,50,0.8)', kind: 'ring', additive: true, glow: true });
    }

    onPlayerDeath() {
      this.audio.sfx('death');
      this.boss.clearAllHazards();
      this.summons.clearAll();
      if (this.boss.state === 'attack') this.boss.cancelCurrentAttack(false);
      this.boss.state = 'idle'; this.boss.think = 999; this.boss.untargetable = false; this.boss.visible = true; this.boss.jumpZ = 0; this.boss.levitate = 0; this.boss.airborne = false;
      this.slowmo = 0.4; this.addShake(11); this.addHitstop(0.035);
      this.flashScreen('rgba(150,20,20,0.3)', 0.4);
      this.deathDelay = 1.65;
      const sp = SCREEN(this.player.x, this.player.y);
      for (let i = 0; i < 18; i++) {
        const a = rand(0, TAU), v = rand(30, 160);
        this.particles.add({ x: sp[0], y: sp[1] - rand(10, 90), vx: Math.cos(a) * v, vy: -rand(20, 110), grav: 60, drag: 0.04, life: rand(0.9, 2.2), size: rand(4, 8), sizeEnd: 1, color: choice(['#c5342e', '#8e1d24', '#e0653c']), kind: 'petal', rot: rand(TAU), vrot: rand(-2.5, 2.5), glow: false, alpha: 0.9 });
      }
    }

    onBossMoveStart(id, name) {
      let tag = '';
      if (['leap', 'rain', 'bloodMoon', 'gale'].includes(id)) tag = '闪避';
      else if (['combo', 'thrust', 'backstep', 'illusion'].includes(id)) tag = '可格挡';
      else if (id === 'waves') tag = '剑气可格挡';
      this.moveCallout = { text: name, tag, t: 0, dur: 1.1, id };
    }

    onBossStagger(kind) {
      this.stats.staggers++;
      this.slowmo = Math.max(this.slowmo, 0.1);
      this.addHitstop(0.025); this.addShake(7);
      this.flashScreen('rgba(255,230,180,0.2)', 0.22);
      const b = this.boss, sp = SCREEN(b.x, b.y);
      // 精准格挡由中央横幅提示，不再叠加飘字，避免文字重叠
      if (kind !== 'parry') {
        this.floatTexts.add(sp[0], sp[1] - 188, '破 势', { color: '#ffe8b0', size: 34, life: 1.15, glow: '#ffae3a', stroke: 'rgba(40,16,8,0.95)', pop: 0.3 });
        this.floatTexts.add(sp[0], sp[1] - 154, '架势崩溃 · 反击良机', { color: '#ffd27a', size: 17, life: 1.2, stroke: 'rgba(30,12,8,0.95)' });
      }
      this.ringBurst(b.x, b.y, 'rgba(255,210,130,0.9)', 2);
      this.spawnFeathers(b.x, b.y, 5, false);
    }

    onBossKneel() {
      this.stats.kneels++;
      this.slowmo = Math.max(this.slowmo, 0.1);
      this.addHitstop(0.03); this.addShake(8);
      this.flashScreen('rgba(255,220,150,0.2)', 0.24);
      this.audio.sfx('postureBreak');
      const b = this.boss, sp = SCREEN(b.x, b.y);
      this.floatTexts.add(sp[0] + 112, sp[1] - 146, '跪 倒', { color: '#ffe9b8', size: 30, life: 1.2, glow: '#ffb13a', stroke: 'rgba(40,16,8,0.95)', pop: 0.3 });
      this.floatTexts.add(sp[0] + 112, sp[1] - 118, '背击破势', { color: '#ffd27a', size: 16, life: 1.3, stroke: 'rgba(30,12,8,0.95)' });
      this.ringBurst(b.x, b.y, 'rgba(255,210,130,0.9)', 2);
      this.spawnFeathers(b.x, b.y, 6, false);
    }

    onPhaseTransitionStart() {
      this.slowmo = Math.max(this.slowmo, 0.2);
      this.addShake(9);
      this.flashScreen('rgba(170,20,20,0.28)', 0.36);
      const b = this.boss, sp = SCREEN(b.x, b.y);
      for (let i = 0; i < 26; i++) {
        const a = rand(0, TAU), r = rand(10, 90);
        this.particles.add({ x: sp[0] + Math.cos(a) * r, y: sp[1] - rand(10, 90), vx: Math.cos(a) * rand(20, 90), vy: -rand(20, 100), life: rand(0.5, 1.2), size: rand(8, 22), sizeEnd: rand(24, 46), color: chance(0.5) ? 'rgba(220,50,45,0.45)' : 'rgba(70,15,25,0.5)', kind: 'smoke', glow: false, alpha: 0.6 });
      }
      this.showBanner('羽 化', '血月将倾 · 红岚苏醒', { dur: 2.35, color: '#ff6a58', style: 'phase' });
    }

    onPhase2() {
      this.phase2 = true;
      this.summons.timer = 0;
      this.slowmo = Math.max(this.slowmo, 0.1);
      this.addShake(11);
      this.flashScreen('rgba(255,90,70,0.3)', 0.4);
      this.audio.sfx('phase', { vol: 0.55 });
      const sp = SCREEN(this.boss.x, this.boss.y);
      this.ringBurst(this.boss.x, this.boss.y, 'rgba(255,100,80,0.95)', 2);
      this.spawnPetals(24);
      // 红岚羽化：玩家也获得一次喘息与 1 根羽毛
      const gained = this.player.addFeather(1);
      if (gained > 0) this.floatAtPlayer('+1 羽', { color: '#ffe2a0', size: 24, life: 1.1, glow: '#ffb84a' });
    }

    /* 瑜夏被击倒：小美已清，进入「找死」演出 → 演出结束后红岚暴走、音乐加速 */
    onYuxiaDown() {
      const p = this.player, b = this.boss;
      // 音乐停止
      this.audio.pauseMusic();
      // 所有操作失效
      this.input.clearVirtual();
      for (const k of ['attackBuf', 'heavyBuf', 'dodgeBuf', 'parryBuf', 'skillBuf', 'healBuf']) p[k] = 0;
      p.state = 'idle'; p.stateT = 0; p.vx = 0; p.vy = 0; p.moving = false; p.trailActive = false;
      p.ghosts.length = 0;
      // 红岚停下当前动作，进入叫喊演出
      b.cancelCurrentAttack(false);
      b.clearAllHazards();
      b.state = 'idle'; b.stateT = 0; b.currentMove = null; b.moveData = {};
      b.anim = { id: 'none', t: 0, dur: 1 };
      b.untargetable = false; b.visible = true; b.airborne = false; b.jumpZ = 0; b.levitate = 0; b.executing = false;
      b.cutsceneShout = true;
      this.cutscene = {
        t: 0, pause: BERSERK_CUT_PAUSE,
        dur: BERSERK_CUT_PAUSE + BERSERK_CUT_DUR,
        growT: BERSERK_CUT_GROW,
        shoutAt: BERSERK_CUT_PAUSE + BERSERK_CUT_GROW,
        holdEnd: BERSERK_CUT_PAUSE + BERSERK_CUT_HOLD_END,
        shouted: false,
      };
      this.slowmo = 0;
      this.moveCallout = null;
      this.addShake(8);
      this.flashScreen('rgba(190,225,255,0.26)', 0.28);
    }

    /* 红岚暴走演出：长翅、咆哮、血色羽爆 */
    onBossBerserk() {
      this.slowmo = Math.max(this.slowmo, 0.22);
      this.addHitstop(0.035); this.addShake(15);
      this.flashScreen('rgba(255,60,40,0.34)', 0.44);
      this.audio.sfx('berserk', { vol: 0.95 });
      const b = this.boss, sp = SCREEN(b.x, b.y);
      this.ringBurst(b.x, b.y, 'rgba(255,80,60,0.95)', 3);
      for (let i = 0; i < 34; i++) {
        const a = rand(0, TAU), v = rand(60, 320);
        this.particles.add({
          x: sp[0] + rand(-16, 16), y: sp[1] - rand(20, 110), vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6 - rand(20, 140),
          drag: 0.04, grav: 90, life: rand(0.5, 1.3), size: rand(3.5, 7), sizeEnd: 1,
          color: choice(['#c5342e', '#8e1d24', '#e0653c', '#ffb0a0']), kind: 'feather', rot: rand(TAU), vrot: rand(-5, 5), additive: true, glow: true, glowSize: 12,
        });
      }
      this.showBanner('暴 走', '赤羽狂岚 · 红岚失控', { dur: 2.4, color: '#ff5a48', style: 'phase' });
    }

    onBossDeath() {
      this.summons.clearAll();
      this.slowmo = 0.35;
      this.addHitstop(0.045); this.addShake(14);
      this.flashScreen('rgba(255,235,215,0.38)', 0.4);
      this.audio.sfx('death');
      this.player.invuln = 99;
      const b = this.boss, sp = SCREEN(b.x, b.y);
      this.ringBurst(b.x, b.y, 'rgba(255,210,160,0.95)', 3);
      this.hitBurst(b.x, b.y, '#ffb36b', 28, 420, true);
      for (let i = 0; i < 26; i++) {
        const a = rand(0, TAU), v = rand(40, 230);
        this.particles.add({ x: sp[0], y: sp[1] - rand(10, 120), vx: Math.cos(a) * v, vy: -rand(20, 160), grav: 70, drag: 0.03, life: rand(1.2, 2.8), size: rand(5, 10), sizeEnd: 1, color: choice(['#c5342e', '#e0653c', '#f0c0a0', '#8e1d24']), kind: 'petal', rot: rand(TAU), vrot: rand(-2.4, 2.4), glow: false, alpha: 0.9 });
      }
      this.showBanner('血 月 已 寂', '红岚 · 败', { dur: 2.2, color: '#ffe2a8', style: 'victory' });
    }

    onBossDefeated() {
      if (this.mode === 'playing') this.showResult(true);
    }

    /* ---------------- 视觉辅助方法 ---------------- */
    addHitstop(t) { this.hitstop = Math.max(this.hitstop, t); }
    addShake(n) { this.shakeMag = Math.min(36, Math.max(this.shakeMag, n)); }
    flashScreen(color, alpha, dur = 0.28) { this.flash = { color, alpha, t: 0, dur }; }
    showBanner(title, sub, opts = {}) {
      if (this.banner && this.banner.style === 'phase' && opts.style !== 'phase' && this.banner.t < 1.2) return;
      this.banner = Object.assign({ title, sub: sub || '', t: 0, dur: 1.8, color: '#ffe4a6', style: 'normal' }, opts);
    }
    floatAtPlayer(text, opts = {}) {
      const sp = SCREEN(this.player.x, this.player.y);
      this.floatTexts.add(sp[0] + rand(-6, 6), sp[1] - 138, text, opts);
    }
    ringBurst(x, y, color, n = 2) {
      const sp = SCREEN(x, y);
      for (let i = 0; i < n; i++) {
        this.particles.add({ x: sp[0], y: sp[1], vx: 0, vy: 0, life: 0.4 + i * 0.1, size: 18 + i * 18, sizeEnd: 90 + i * 55, color, kind: 'ring', additive: true, glow: true, glowSize: 14, alpha: 0.85 });
      }
    }
    hitBurst(x, y, color, count, speed, big) {
      const sp = SCREEN(x, y);
      const cx = sp[0], cy = sp[1] - (big ? 58 : 48);
      for (let i = 0; i < count; i++) {
        const a = rand(0, TAU), v = rand(speed * 0.25, speed);
        this.particles.add({
          x: cx + rand(-8, 8), y: cy + rand(-14, 14), vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.8 - rand(20, 80),
          drag: 0.05, grav: 260, life: rand(0.25, 0.6), size: rand(1.6, 3.8), sizeEnd: 0,
          color: chance(0.35) ? '#ffffff' : color, kind: 'streak', additive: true, glow: true, glowSize: 12,
        });
      }
      for (let i = 0; i < Math.ceil(count / 3); i++) {
        const a = rand(0, TAU), v = rand(50, speed * 0.7);
        this.particles.add({
          x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - rand(20, 70), drag: 0.04, grav: 180,
          life: rand(0.45, 0.95), size: rand(3.5, 7), sizeEnd: 1.5, color: choice(['#c5342e', '#8e1d24', '#e0653c', '#f2c6a0']),
          kind: 'petal', rot: rand(TAU), vrot: rand(-5, 5), glow: false, alpha: 0.95,
        });
      }
    }
    healBurst(x, y) {
      const sp = SCREEN(x, y);
      for (let i = 0; i < 16; i++) {
        const a = rand(0, TAU), r = rand(10, 44);
        this.particles.add({ x: sp[0] + Math.cos(a) * r, y: sp[1] - rand(10, 80), vx: rand(-18, 18), vy: -rand(40, 110), drag: 0.02, life: rand(0.5, 1.0), size: rand(2, 4.5), sizeEnd: 0, color: choice(['#b9f2b0', '#ffe6a0', '#8fe0a0']), kind: 'spark', additive: true, glow: true, glowSize: 12 });
      }
      this.particles.add({ x: sp[0], y: sp[1] - 44, vx: 0, vy: 0, life: 0.55, size: 20, sizeEnd: 86, color: 'rgba(150,235,160,0.8)', kind: 'ring', additive: true, glow: true, glowSize: 14 });
    }
    spawnFeathers(x, y, count, atPlayer) {
      const sp = SCREEN(x, y);
      for (let i = 0; i < count; i++) {
        this.particles.add({
          x: sp[0] + rand(-26, 26), y: sp[1] - rand(30, 90), vx: rand(-28, 28), vy: -rand(50, 110), drag: 0.02, grav: -16,
          life: rand(0.6, 1.1), size: rand(4, 6.5), sizeEnd: 2, color: choice(['#ffe2a0', '#ffcf70', '#fff0c8', '#ffd27a']),
          kind: 'feather', rot: rand(-0.8, 0.8), vrot: rand(-1.8, 1.8), additive: true, glow: true, glowSize: 12, alpha: 0.95,
        });
      }
    }
    spawnPetals(count) {
      for (let i = 0; i < count; i++) {
        this.particles.add({
          x: rand(80, 1200), y: rand(-30, 260), vx: rand(-70, -15), vy: rand(50, 120), drag: 0.01,
          life: rand(2.2, 4.2), size: rand(4, 8.5), sizeEnd: 2, color: choice(['#c5342e', '#8e1d24', '#e0653c', '#f0a070']),
          kind: 'petal', rot: rand(TAU), vrot: rand(-2.6, 2.6), glow: false, alpha: 0.92,
        });
      }
    }

    /* ============================================================
     * 玩家命中判定
     * ============================================================ */
    playerHit(dmg, opts) {
      const b = this.boss, p = this.player;
      const half = (opts.arc * Math.PI / 180) / 2;
      this.summons.tryHitYuxia(p.x, p.y, p.facing, opts.range, half);
      this.summons.tryBlockFeedback(p.x, p.y, p.facing, opts.range, half);
      if (!b || b.state === 'dead' || b.state === 'intro' || b.untargetable) return false;
      if (!hitArc(p.x, p.y, p.facing, opts.range, half, b.x, b.y, b.radius)) return false;
      const dealt = b.takeDamage(dmg * DMG_MULT, { posture: opts.posture || 0 });
      if (dealt <= 0) return false;
      const kind = opts.kind || 'light';
      this.registerHit(dealt, kind, opts);
      return true;
    }

    registerHit(dealt, kind, opts = {}) {
      const b = this.boss, p = this.player;
      const sp = SCREEN(b.x, b.y);
      const heavy = kind === 'heavy' || kind === 'execute';
      const skill = kind === 'skill';
      const color = kind === 'heavy' ? '#ffe0a0' : kind === 'execute' ? '#ffd27a' : skill ? '#d6f4ff' : (opts.index === 4 ? '#ffe0a0' : '#fff6e8');
      const size = kind === 'execute' ? 40 : kind === 'heavy' ? 34 : skill ? 28 : (opts.index === 4 ? 30 : 23);
      this.floatTexts.add(sp[0] + rand(-22, 22), sp[1] - 156 - rand(0, 14), '-' + dealt, { color, size, life: 0.9, glow: kind === 'heavy' || kind === 'execute' ? '#ff7a3a' : skill ? '#7fd8ff' : null, stroke: 'rgba(24,10,12,0.95)' });
      if (opts.label && (kind === 'heavy' || kind === 'execute' || opts.index === 4)) {
        this.floatTexts.add(sp[0], sp[1] - 190, opts.label, { color: '#ffe4b0', size: 17, life: 0.8, stroke: 'rgba(24,10,12,0.95)' });
      }
      const burstColor = kind === 'heavy' || kind === 'execute' ? '#ffb060' : skill ? '#a8e8ff' : '#ffd08a';
      this.hitBurst(b.x, b.y, burstColor, heavy ? 18 : skill ? 10 : 7, heavy ? 300 : 220, heavy);
      this.ringBurst(b.x, b.y, kind === 'heavy' ? 'rgba(255,190,110,0.9)' : skill ? 'rgba(170,230,255,0.85)' : 'rgba(255,225,180,0.7)', heavy ? 2 : 1);
      const stop = kind === 'heavy' ? 0.03 : kind === 'execute' ? 0.04 : skill ? 0.01 : (opts.index === 4 ? 0.015 : 0);
      if (stop > 0) this.addHitstop(stop);
      this.addShake(kind === 'heavy' ? 7 : skill ? 3.5 : (opts.index === 4 ? 3.5 : 1.4));
      this.audio.sfx(kind === 'heavy' ? 'hitHeavy' : 'hit', { vol: skill ? 0.9 : 1 });
      if (kind === 'heavy') this.flashScreen('rgba(255,220,170,0.1)', 0.12);
      if (skill) this.flashScreen('rgba(180,230,255,0.06)', 0.1);
      this.bossHpDelayWait = 0.45;
      // 统计
      this.stats.damageDealt += dealt;
      this.stats.hits++;
      this.stats.combo++;
      this.stats.comboTimer = 2.2;
      if (this.stats.combo > this.stats.maxCombo) this.stats.maxCombo = this.stats.combo;
      p.comboCount = this.stats.combo; p.comboTimer = 2.2;
      // 羽毛回复（第二击 +1，第五击 +2）
      if (opts.feather) {
        const gained = p.addFeather(opts.feather);
        if (gained > 0) {
          this.floatAtPlayer('+' + gained + ' 羽', { color: '#ffe2a0', size: 24, life: 1.0, glow: '#ffb84a', stroke: 'rgba(40,20,10,0.95)' });
          this.spawnFeathers(p.x, p.y, gained === 2 ? 4 : 2, true);
          this.audio.sfx('feather', { vol: 0.8 });
        } else if (opts.feather > 0) {
          this.floatAtPlayer('羽满', { color: '#ffe9b8', size: 18, life: 0.7, stroke: 'rgba(40,20,10,0.95)' });
        }
      }
    }

    playerHeavyHit() {
      const b = this.boss, p = this.player;
      const half = (HEAVY_CFG.arc * Math.PI / 180) / 2;
      this.summons.tryHitYuxia(p.x, p.y, p.facing, HEAVY_CFG.range, half);
      this.summons.tryBlockFeedback(p.x, p.y, p.facing, HEAVY_CFG.range, half);
      if (!b || b.state === 'dead' || b.state === 'intro' || b.untargetable) return false;
      if (!hitArc(p.x, p.y, p.facing, HEAVY_CFG.range, half, b.x, b.y, b.radius)) return false;
      const toPlayer = Math.atan2(p.y - b.y, p.x - b.x);
      const behind = b.isVulnerableToBack() && Math.abs(angleDiff(toPlayer, b.facing)) > 1.82;
      if (behind) {
        // 背击：先造成伤害，再令其跪倒
        const dealt = b.takeDamage(HEAVY_CFG.dmg * DMG_MULT, { posture: 0 });
        if (dealt <= 0) return false;
        this.registerHit(dealt, 'heavy', {});
        if (b.state !== 'dead' && b.state !== 'phaseTransition') b.kneel();
      } else {
        const dealt = b.takeDamage(HEAVY_CFG.dmg * DMG_MULT, { posture: 32 });
        if (dealt <= 0) return false;
        this.registerHit(dealt, 'heavy', { label: '重斩 · 架势冲击' });
      }
      return true;
    }

    /* ============================================================
     * 静态背景绘制（离屏缓存）
     * ============================================================ */
    buildBackground() {
      const ctx = this.bgCanvas.getContext('2d');
      const { cx, cy, rx, ry } = ARENA;
      ctx.clearRect(0, 0, W, H);
      // 夜空
      let g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#060913'); g.addColorStop(0.28, '#111425'); g.addColorStop(0.52, '#261a2c'); g.addColorStop(0.72, '#3b2029'); g.addColorStop(1, '#0e0b13');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      // 星
      let seed = 20241207;
      const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      for (let i = 0; i < 170; i++) {
        const x = rnd() * W, y = rnd() * 320, r = 0.4 + rnd() * 1.3;
        ctx.globalAlpha = 0.25 + rnd() * 0.65;
        ctx.fillStyle = rnd() < 0.2 ? '#ffd7c2' : '#dce6ff';
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
      // 血月
      const mx = 640, my = 131, mr = 46;
      let mg = ctx.createRadialGradient(mx, my, mr * 0.5, mx, my, mr * 5.2);
      mg.addColorStop(0, 'rgba(255,224,188,0.32)'); mg.addColorStop(0.35, 'rgba(255,170,130,0.12)'); mg.addColorStop(1, 'rgba(255,120,100,0)');
      ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, mr * 5.2, 0, TAU); ctx.fill();
      let moonG = ctx.createRadialGradient(mx - 14, my - 16, 4, mx, my, mr);
      moonG.addColorStop(0, '#fff6e2'); moonG.addColorStop(0.55, '#f7d7b4'); moonG.addColorStop(0.86, '#e9b48e'); moonG.addColorStop(1, '#cf8d70');
      ctx.fillStyle = moonG; ctx.beginPath(); ctx.arc(mx, my, mr, 0, TAU); ctx.fill();
      ctx.save(); ctx.beginPath(); ctx.arc(mx, my, mr, 0, TAU); ctx.clip();
      ctx.fillStyle = 'rgba(190,130,110,0.22)';
      for (const [dx, dy, r] of [[-16, -10, 10], [10, 6, 14], [-8, 18, 7], [20, -18, 6], [4, -22, 5], [-24, 10, 5]]) {
        ctx.beginPath(); ctx.ellipse(mx + dx, my + dy, r, r * 0.72, 0.4, 0, TAU); ctx.fill();
      }
      // 月面红晕
      const redG = ctx.createLinearGradient(mx - mr, my, mx + mr, my + 20);
      redG.addColorStop(0, 'rgba(255,100,80,0.0)'); redG.addColorStop(0.55, 'rgba(200,60,50,0.18)'); redG.addColorStop(1, 'rgba(120,20,30,0.32)');
      ctx.fillStyle = redG; ctx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,236,205,0.5)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(mx, my, mr, 0, TAU); ctx.stroke();
      // 流云
      const cloud = (x, y, w, h, a, col) => {
        ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = col;
        ctx.beginPath(); ctx.ellipse(x, y, w, h, 0, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.ellipse(x + w * 0.5, y + h * 0.2, w * 0.6, h * 0.7, 0, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.ellipse(x - w * 0.55, y + h * 0.25, w * 0.5, h * 0.55, 0, 0, TAU); ctx.fill();
        ctx.restore();
      };
      cloud(560, 152, 110, 12, 0.55, '#1a1526'); cloud(740, 142, 90, 9, 0.4, '#1c1628'); cloud(660, 166, 130, 8, 0.5, '#261a2a');
      cloud(160, 90, 150, 16, 0.3, '#1a1830'); cloud(1080, 110, 170, 18, 0.28, '#1a1830');

      // 远山
      const mountain = (baseY, amp, color, shift) => {
        ctx.beginPath(); ctx.moveTo(0, 400);
        ctx.lineTo(0, baseY);
        let x = 0; let i = 0;
        while (x < W + 60) {
          const w = 80 + ((i * 37 + shift) % 70);
          const peak = baseY - amp * (0.35 + 0.65 * Math.abs(Math.sin(i * 1.7 + shift)));
          ctx.lineTo(x + w * 0.5, peak);
          ctx.lineTo(x + w, baseY - amp * 0.12 * Math.abs(Math.sin(i * 2.3 + shift)));
          x += w; i++;
        }
        ctx.lineTo(W, 400); ctx.closePath(); ctx.fillStyle = color; ctx.fill();
      };
      mountain(272, 92, '#141726', 1.2);
      mountain(292, 64, '#0e111c', 3.4);
      mountain(312, 44, '#090b13', 5.7);

      // 楼阁 / 佛塔剪影
      const pagoda = (px, baseY, sc, tiers, flip = 1) => {
        ctx.save(); ctx.translate(px, baseY); ctx.scale(sc * flip, sc);
        ctx.fillStyle = '#0b0c15'; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 2;
        // 台基
        ctx.fillRect(-44, -8, 88, 14);
        ctx.fillRect(-34, -18, 68, 12);
        let y = -18, w = 46;
        for (let t = 0; t < tiers; t++) {
          const bodyH = 26 - t * 1.5;
          ctx.fillStyle = '#0c0d17'; ctx.fillRect(-w * 0.36, y - bodyH, w * 0.72, bodyH);
          // 窗
          ctx.fillStyle = t % 2 === 0 ? 'rgba(255,170,90,0.75)' : 'rgba(255,140,70,0.45)';
          ctx.fillRect(-w * 0.12, y - bodyH + 8, w * 0.24, bodyH - 12);
          ctx.fillStyle = 'rgba(255,120,70,0.22)'; ctx.fillRect(-w * 0.24, y - bodyH + 8, w * 0.48, bodyH - 12);
          // 飞檐
          ctx.fillStyle = '#0a0b13';
          ctx.beginPath();
          ctx.moveTo(-w * 0.72, y - bodyH + 2);
          ctx.quadraticCurveTo(-w * 0.4, y - bodyH - 2, -w * 0.26, y - bodyH - 9);
          ctx.lineTo(w * 0.26, y - bodyH - 9);
          ctx.quadraticCurveTo(w * 0.4, y - bodyH - 2, w * 0.72, y - bodyH + 2);
          ctx.quadraticCurveTo(w * 0.5, y - bodyH + 5, w * 0.36, y - bodyH + 6);
          ctx.lineTo(-w * 0.36, y - bodyH + 6);
          ctx.quadraticCurveTo(-w * 0.5, y - bodyH + 5, -w * 0.72, y - bodyH + 2);
          ctx.closePath(); ctx.fill();
          // 檐角风铃 / 灯笼
          if (t < 2) {
            ctx.fillStyle = 'rgba(255,110,60,0.9)'; ctx.beginPath(); ctx.arc(-w * 0.66, y - bodyH + 8, 3.2, 0, TAU); ctx.fill();
            ctx.beginPath(); ctx.arc(w * 0.66, y - bodyH + 8, 3.2, 0, TAU); ctx.fill();
          }
          y -= bodyH + 8; w *= 0.84;
        }
        // 塔刹
        ctx.fillStyle = '#0a0b13'; ctx.fillRect(-2.5, y - 26, 5, 28);
        ctx.beginPath(); ctx.arc(0, y - 28, 4.5, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,180,100,0.8)'; ctx.beginPath(); ctx.arc(0, y - 28, 1.8, 0, TAU); ctx.fill();
        ctx.restore();
      };
      pagoda(74, 336, 1.05, 5, 1);
      pagoda(1206, 332, 1.12, 6, -1);
      pagoda(184, 318, 0.62, 3, 1);
      pagoda(1100, 322, 0.7, 4, -1);

      // 城墙 / 山门剪影
      ctx.fillStyle = '#0a0b14';
      ctx.fillRect(0, 300, W, 40);
      for (let x = 0; x < W; x += 36) { ctx.fillRect(x, 288, 22, 14); }
      // 中间牌楼
      ctx.fillStyle = '#0c0b14';
      ctx.fillRect(604, 230, 72, 110);
      ctx.fillStyle = '#0a0911';
      ctx.beginPath(); ctx.moveTo(580, 236); ctx.quadraticCurveTo(640, 214, 700, 236); ctx.lineTo(688, 244); ctx.lineTo(592, 244); ctx.closePath(); ctx.fill();
      ctx.fillRect(612, 250, 56, 90);
      ctx.fillStyle = 'rgba(255,130,70,0.55)'; ctx.fillRect(628, 262, 24, 70);
      // 红色牌匾
      ctx.fillStyle = '#5e1418'; ctx.fillRect(620, 240, 40, 13); ctx.strokeStyle = 'rgba(216,170,88,0.6)'; ctx.lineWidth = 1; ctx.strokeRect(620, 240, 40, 13);
      ctx.fillStyle = 'rgba(240,205,130,0.8)'; ctx.font = '700 9px "KaiTi","STKaiti",serif'; ctx.textAlign = 'center'; ctx.fillText('佛 源', 640, 250);

      // 雾气
      const fog = ctx.createLinearGradient(0, 250, 0, 430);
      fog.addColorStop(0, 'rgba(120,100,140,0)'); fog.addColorStop(0.45, 'rgba(150,110,130,0.16)'); fog.addColorStop(1, 'rgba(80,60,90,0)');
      ctx.fillStyle = fog; ctx.fillRect(0, 240, W, 220);

      /* ---------------- 竞技场地面 ---------------- */
      // 外层阴影与石台
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.beginPath(); ctx.ellipse(cx, cy + 14, rx + 30, ry + 26, 0, 0, TAU); ctx.fill();
      const rimG = ctx.createLinearGradient(0, cy - ry - 20, 0, cy + ry + 20);
      rimG.addColorStop(0, '#4a4654'); rimG.addColorStop(0.45, '#2d2b37'); rimG.addColorStop(1, '#17161f');
      ctx.fillStyle = rimG;
      ctx.beginPath(); ctx.ellipse(cx, cy + 4, rx + 16, ry + 14, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#0c0b12'; ctx.lineWidth = 5; ctx.stroke();
      ctx.strokeStyle = 'rgba(216,176,106,0.38)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(cx, cy + 4, rx + 11, ry + 10, 0, 0, TAU); ctx.stroke();
      ctx.restore();

      // 地面主体（裁剪到椭圆）
      ctx.save();
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU); ctx.clip();
      let fg = ctx.createRadialGradient(cx, cy - 30, 40, cx, cy, rx);
      fg.addColorStop(0, '#3a3b4e'); fg.addColorStop(0.45, '#2a2b3c'); fg.addColorStop(0.82, '#1c1d2b'); fg.addColorStop(1, '#10111a');
      ctx.fillStyle = fg; ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
      // 暖光中心
      let wg = ctx.createRadialGradient(cx, cy, 10, cx, cy, 300);
      wg.addColorStop(0, 'rgba(210,130,80,0.16)'); wg.addColorStop(0.55, 'rgba(150,70,60,0.07)'); wg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = wg; ctx.fillRect(cx - 400, cy - 300, 800, 600);

      // 45° 菱形石砖
      const tile = 46, tileH = 23;
      for (let u = -16; u <= 16; u++) {
        for (let v = -16; v <= 16; v++) {
          const tx = cx + (u - v) * tile, ty = cy + (u + v) * tileH;
          if (Math.abs(tx - cx) > rx + tile || Math.abs(ty - cy) > ry + tile) continue;
          const even = (u + v) & 1;
          ctx.fillStyle = even ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.085)';
          ctx.beginPath();
          ctx.moveTo(tx, ty - tileH); ctx.lineTo(tx + tile, ty); ctx.lineTo(tx, ty + tileH); ctx.lineTo(tx - tile, ty); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = 'rgba(8,9,15,0.55)'; ctx.lineWidth = 1.2; ctx.stroke();
        }
      }
      // 石板高光与裂纹
      ctx.strokeStyle = 'rgba(170,180,220,0.06)'; ctx.lineWidth = 1;
      for (let i = 0; i < 26; i++) {
        const x = cx + (rnd() * 2 - 1) * rx * 0.9, y = cy + (rnd() * 2 - 1) * ry * 0.9;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 20 + rnd() * 40, y + rnd() * 8 - 4); ctx.stroke();
      }
      // 中央法阵
      ctx.save();
      ctx.translate(cx, cy); ctx.scale(1, ry / rx);
      const gold = (a) => `rgba(222,182,110,${a})`;
      ctx.strokeStyle = gold(0.26); ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, 0, 238, 0, TAU); ctx.stroke();
      ctx.strokeStyle = gold(0.18); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, 222, 0, TAU); ctx.stroke();
      ctx.strokeStyle = gold(0.16); ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 156, 0, TAU); ctx.stroke();
      ctx.strokeStyle = gold(0.2); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, 86, 0, TAU); ctx.stroke();
      // 八卦纹
      for (let i = 0; i < 8; i++) {
        ctx.save(); ctx.rotate((i / 8) * TAU + Math.PI / 8);
        const rr = 174;
        ctx.translate(rr, 0);
        for (let b = 0; b < 3; b++) {
          const yy = (b - 1) * 11;
          ctx.strokeStyle = gold(0.28); ctx.lineWidth = 5;
          if ((i + b) % 2 === 0) { ctx.beginPath(); ctx.moveTo(-14, yy); ctx.lineTo(14, yy); ctx.stroke(); }
          else { ctx.beginPath(); ctx.moveTo(-14, yy); ctx.lineTo(-3, yy); ctx.moveTo(3, yy); ctx.lineTo(14, yy); ctx.stroke(); }
        }
        ctx.restore();
      }
      // 中心凤凰 / 火焰纹
      ctx.strokeStyle = gold(0.22); ctx.lineWidth = 7; ctx.lineCap = 'round';
      for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(0, 54);
        ctx.bezierCurveTo(s * 60, 30, s * 96, -20, s * 46, -58);
        ctx.bezierCurveTo(s * 40, -20, s * 16, -4, 0, -34);
        ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 20, 20); ctx.quadraticCurveTo(s * 96, 16, s * 130, -10); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 24, 0); ctx.quadraticCurveTo(s * 80, -14, s * 108, -44); ctx.stroke();
      }
      ctx.beginPath(); ctx.ellipse(0, 24, 16, 30, 0, 0, TAU); ctx.stroke();
      ctx.strokeStyle = gold(0.14); ctx.lineWidth = 2;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * TAU;
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * 90, Math.sin(a) * 90); ctx.lineTo(Math.cos(a) * 150, Math.sin(a) * 150); ctx.stroke();
      }
      ctx.restore();
      // 裂纹
      ctx.strokeStyle = 'rgba(6,7,12,0.6)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      for (const [sx0, sy0, segs] of [[-380, 60, 5], [350, -90, 4], [220, 150, 4], [-300, -130, 4]]) {
        let px = cx + sx0, py = cy + sy0, ang = rnd() * TAU;
        ctx.beginPath(); ctx.moveTo(px, py);
        for (let i = 0; i < segs; i++) { ang += (rnd() - 0.5) * 1.2; const l = 18 + rnd() * 34; px += Math.cos(ang) * l; py += Math.sin(ang) * l * 0.6; ctx.lineTo(px, py); }
        ctx.stroke();
      }
      // 边缘暗角
      let vg = ctx.createRadialGradient(cx, cy, rx * 0.45, cx, cy, rx * 1.02);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(0.75, 'rgba(4,5,10,0.34)'); vg.addColorStop(1, 'rgba(2,3,7,0.82)');
      ctx.fillStyle = vg; ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
      ctx.restore();
      // 内缘描边
      ctx.strokeStyle = 'rgba(10,9,15,0.9)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(216,176,106,0.22)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.ellipse(cx, cy, rx - 5, ry - 5, 0, 0, TAU); ctx.stroke();

      // 顶部前景枯枝与红叶
      const branch = (x0, y0, dir, len, ang, depth, width) => {
        if (depth <= 0) return;
        const x1 = x0 + Math.cos(ang) * len * dir, y1 = y0 + Math.sin(ang) * len;
        ctx.strokeStyle = '#08070d'; ctx.lineWidth = width; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 - 8, x1, y1); ctx.stroke();
        if (depth <= 2) {
          for (let k = 0; k < 5; k++) {
            const lx = x1 + rand(-22, 22), ly = y1 + rand(-16, 16), s = rand(3, 6.5);
            ctx.fillStyle = choice(['rgba(190,48,40,0.85)', 'rgba(150,28,34,0.85)', 'rgba(220,96,58,0.8)', 'rgba(110,20,28,0.85)']);
            ctx.beginPath(); ctx.ellipse(lx, ly, s, s * 0.55, rand(TAU), 0, TAU); ctx.fill();
          }
        }
        branch(x1, y1, dir, len * 0.72, ang - 0.45 + rand(-0.15, 0.15), depth - 1, width * 0.68);
        branch(x1, y1, dir, len * 0.66, ang + 0.5 + rand(-0.15, 0.15), depth - 1, width * 0.64);
      };
      branch(-10, 30, 1, 105, 0.35, 5, 10);
      branch(30, -10, 1, 92, 0.85, 4, 8);
      branch(1290, 26, -1, 110, 0.38, 5, 10);
      branch(1250, -8, -1, 86, 0.8, 4, 8);
    }

    /* ============================================================
     * 渲染
     * ============================================================ */
    draw() {
      const ctx = this.ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (this.mode === 'title') { this.drawTitle(ctx); return; }

      ctx.save();
      ctx.translate(this.shakeX, this.shakeY);
      ctx.drawImage(this.bgCanvas, 0, 0);
      this.drawDynamicBg(ctx);
      this.drawBraziers(ctx);
      this.ambient.drawLeaves(ctx);
      MW.fx.drawGroundHazards(ctx, this, this.t);
      this.summons.drawTelegraphs(ctx);
      this.drawGhosts(ctx);
      this.drawShadows(ctx);
      this.drawCharactersWorld(ctx);
      this.drawProjectiles(ctx);
      this.trailB.draw(ctx);
      this.trailW.draw(ctx);
      this.particles.draw(ctx);
      this.floatTexts.draw(ctx);
      this.drawWorldPrompts(ctx);
      if (this.cutscene) this.drawCutsceneShout(ctx);
      this.ambient.drawEmbers(ctx, this.phase2 ? 2 : 1, 1);
      ctx.restore();

      this.drawScreenFx(ctx);
      if (this.mode !== 'title') this.drawHUD(ctx);
      this.drawBanner(ctx);
    }

    drawDynamicBg(ctx) {
      const t = this.t;
      // 薄雾贴地
      const fog = ctx.createLinearGradient(0, 620, 0, 720);
      fog.addColorStop(0, 'rgba(150,130,170,0)'); fog.addColorStop(0.6, 'rgba(140,120,165,0.10)'); fog.addColorStop(1, 'rgba(90,80,110,0.2)');
      ctx.fillStyle = fog; ctx.fillRect(0, 600, W, 120);
      // 血月阶段：场地泛红
      if (this.phase2) {
        const a = 0.1 + 0.035 * Math.sin(t * 2.2);
        const g = ctx.createRadialGradient(ARENA.cx, ARENA.cy, 80, ARENA.cx, ARENA.cy, 560);
        g.addColorStop(0, `rgba(170,24,26,${a * 1.3})`); g.addColorStop(0.6, `rgba(120,12,22,${a})`); g.addColorStop(1, 'rgba(70,5,16,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        // 飘动的红雾
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 4; i++) {
          const px = ((t * (12 + i * 5) + i * 340) % 1500) - 100;
          const py = 520 + i * 38 + Math.sin(t * 0.8 + i) * 14;
          const gg = ctx.createRadialGradient(px, py, 10, px, py, 220);
          gg.addColorStop(0, 'rgba(190,40,40,0.055)'); gg.addColorStop(1, 'rgba(120,20,30,0)');
          ctx.fillStyle = gg; ctx.beginPath(); ctx.ellipse(px, py, 240, 70, 0, 0, TAU); ctx.fill();
        }
        ctx.restore();
      }
    }

    drawBraziers(ctx) {
      const t = this.t, p2 = this.phase2;
      const list = [[-540, 20], [540, 20], [-432, -166], [432, -166]];
      for (const [wx, wy] of list) {
        const x = ARENA.cx + wx, y = ARENA.cy + wy;
        // 地面光晕
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        const glow = ctx.createRadialGradient(x, y - 54, 4, x, y - 54, 150);
        glow.addColorStop(0, p2 ? 'rgba(255,90,60,0.3)' : 'rgba(255,160,80,0.26)');
        glow.addColorStop(0.45, p2 ? 'rgba(220,50,50,0.1)' : 'rgba(255,120,60,0.08)');
        glow.addColorStop(1, 'rgba(255,100,50,0)');
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y - 54, 150, 0, TAU); ctx.fill();
        ctx.restore();
        // 基座
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(x, y + 2, 26, 9, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#2a2833'; ctx.strokeStyle = '#0d0c13'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x - 16, y); ctx.lineTo(x - 11, y - 40); ctx.lineTo(x + 11, y - 40); ctx.lineTo(x + 16, y); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#3b3744'; ctx.fillRect(x - 15, y - 46, 30, 8); ctx.strokeRect(x - 15, y - 46, 30, 8);
        // 火盆
        ctx.fillStyle = p2 ? '#4b2a2e' : '#3d3338'; ctx.strokeStyle = '#0d0c13'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x - 24, y - 62); ctx.lineTo(x + 24, y - 62); ctx.lineTo(x + 17, y - 46); ctx.lineTo(x - 17, y - 46); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = 'rgba(216,170,88,0.7)'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x - 23, y - 60); ctx.lineTo(x + 23, y - 60); ctx.stroke();
        // 火焰
        const fl = Math.sin(t * 9 + wx) * 2.2, fl2 = Math.sin(t * 13 + wy) * 1.8;
        ctx.globalCompositeOperation = 'lighter';
        const flame = (ox, w, h, col, a) => {
          ctx.fillStyle = col; ctx.globalAlpha = a;
          ctx.beginPath();
          ctx.moveTo(x + ox - w, y - 62);
          ctx.bezierCurveTo(x + ox - w * 1.3, y - 62 - h * 0.45, x + ox - w * 0.2 + fl, y - 62 - h * 0.7, x + ox + fl2 + ox * 0.3, y - 62 - h);
          ctx.bezierCurveTo(x + ox + w * 0.5 + fl, y - 62 - h * 0.62, x + ox + w * 1.2, y - 62 - h * 0.4, x + ox + w, y - 62);
          ctx.closePath(); ctx.fill();
        };
        flame(0, 15, 36 + Math.sin(t * 7 + wx) * 4, p2 ? '#ff3a2a' : '#ff5a2a', 0.85);
        flame(-6, 9, 28 + Math.sin(t * 11) * 4, '#ff9a3a', 0.9);
        flame(6, 8, 24 + Math.cos(t * 10) * 3, '#ffb04a', 0.85);
        flame(0, 5, 17 + Math.sin(t * 15) * 3, '#ffe9a0', 0.95);
        ctx.restore();
      }
    }

    drawGhosts(ctx) {
      for (const g of this.ghosts) {
        ctx.save();
        ctx.globalAlpha = g.alpha * (g.life / g.maxLife);
        MW.characters.drawWuchang(ctx, ARENA.cx + g.x, ARENA.cy + g.y, g.facing, g.pose, this.t);
        ctx.restore();
      }
      for (const g of this.player.ghosts) {
        ctx.save();
        ctx.globalAlpha = g.alpha * (g.life / g.maxLife);
        MW.characters.drawWuchang(ctx, ARENA.cx + g.x, ARENA.cy + g.y, g.facing, g.pose, this.t);
        ctx.restore();
      }
    }

    drawShadows(ctx) {
      const p = this.player, b = this.boss;
      ctx.save();
      // 玩家
      if (p.state !== 'dead' || p.stateT < 1.2) {
        const x = ARENA.cx + p.x, y = ARENA.cy + p.y + 2;
        const g = ctx.createRadialGradient(x, y, 2, x, y, 28);
        g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.65, 'rgba(0,0,0,0.3)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, 27, 9, 0, 0, TAU); ctx.fill();
      }
      // 红岚
      if (b.state !== 'dead' || b.stateT < 1.5) {
        const x = ARENA.cx + b.x, y = ARENA.cy + b.y + 3;
        const lift = (b.jumpZ || 0) + (b.levitate || 0);
        const k = clamp(1 - lift / 260, 0.35, 1);
        const g = ctx.createRadialGradient(x, y, 3, x, y, 42);
        g.addColorStop(0, 'rgba(0,0,0,0.6)'); g.addColorStop(0.6, 'rgba(0,0,0,0.32)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, 40 * k, 12 * k, 0, 0, TAU); ctx.fill();
        if (this.phase2 && b.visible) {
          ctx.save(); ctx.globalCompositeOperation = 'lighter';
          const bers = b.berserk;
          const gg = ctx.createRadialGradient(x, y, 5, x, y, bers ? 86 : 66);
          gg.addColorStop(0, bers ? `rgba(255,60,40,${0.36 + 0.1 * Math.sin(this.t * 7)})` : `rgba(255,70,50,${0.24 + 0.07 * Math.sin(this.t * 4)})`);
          gg.addColorStop(1, 'rgba(255,50,40,0)');
          ctx.fillStyle = gg; ctx.beginPath(); ctx.ellipse(x, y, bers ? 82 : 62, bers ? 28 : 22, 0, 0, TAU); ctx.fill(); ctx.restore();
        }
      }
      ctx.restore();
    }

    bossTrailActive(b) {
      if (b.state !== 'attack' || !b.visible) return false;
      const id = b.anim.id, t = b.anim.t;
      if (id === 'combo') return (b.anim.hits || []).some(h => t >= h - 0.2 && t <= h + 0.14);
      if (id === 'thrust') return t >= b.anim.dashStart - 0.1 && t <= b.anim.dashEnd + 0.14;
      if (id === 'leap') return t >= b.anim.landT - 0.1 && t <= b.anim.landT + 0.24;
      if (id === 'waves') return (b.anim.waveTimes || []).some(w => t >= w - 0.12 && t <= w + 0.12);
      if (id === 'rain') return false;
      if (id === 'illusion') return !!b.anim.visible;
      if (id === 'bloodMoon') return t >= b.anim.chargeEnd - 0.1 && t <= b.anim.novaEnd + 0.22;
      if (id === 'backstep') return t >= b.anim.slashT - 0.1 && t <= b.anim.slashT + 0.2;
      return false;
    }

    drawCharactersWorld(ctx) {
      const p = this.player, b = this.boss, t = this.t;
      const playerOnTop = ['kneel', 'recover'].includes(b.state) || p.state === 'execute';
      const list = [];
      if (b.visible) list.push({ y: b.y, kind: 'b' });
      list.push({ y: p.y, kind: 'p' });
      for (const s of this.summons.xiaomei) list.push({ y: s.y, kind: 'x', s });
      if (this.summons.yuxia) list.push({ y: this.summons.yuxia.y, kind: 'y', s: this.summons.yuxia });
      list.sort((a, c) => a.y - c.y);
      if (playerOnTop) {
        const i = list.findIndex((it) => it.kind === 'p');
        if (i >= 0) list.push(list.splice(i, 1)[0]);
      }
      for (const it of list) {
        if (it.kind === 'p') {
          const pose = MW.characters.wuchangPose(p, t);
          const px = ARENA.cx + p.x, py = ARENA.cy + p.y;
          const wp = MW.characters.drawWuchang(ctx, px, py, p.facing, pose, t);
          if (p.hitFlash > 0.04) this.drawHitFlash(ctx, px, py - 64, 58, p.hitFlash, '255,236,206', '255,160,110');
          if (p.trailActive && p.state !== 'dead') {
            const life = p.state === 'heavy' ? 0.2 : p.state === 'skill' ? 0.19 : p.state === 'execute' ? 0.22 : (p.attackIndex === 4 ? 0.22 : 0.16);
            this.trailW.push(wp, life);
          }
        } else if (it.kind === 'b') {
          // 二阶段 / 转阶段的红焰气场（暴走时更盛）
          if ((this.phase2 || b.state === 'phaseTransition') && b.state !== 'dead') {
            const bers = b.berserk;
            const sx = ARENA.cx + b.x, sy = ARENA.cy + b.y - 58 - (b.levitate || 0);
            ctx.save(); ctx.globalCompositeOperation = 'lighter';
            const pulse = 0.55 + 0.25 * Math.sin(t * (bers ? 8 : 5));
            const rad = bers ? 136 : 110;
            const rg = ctx.createRadialGradient(sx, sy, 10, sx, sy, rad);
            if (bers) {
              rg.addColorStop(0, `rgba(255,70,45,${0.32 * pulse})`); rg.addColorStop(0.55, `rgba(230,30,35,${0.16 * pulse})`); rg.addColorStop(1, 'rgba(200,20,30,0)');
            } else {
              rg.addColorStop(0, `rgba(255,80,50,${0.2 * pulse})`); rg.addColorStop(0.55, `rgba(220,40,40,${0.1 * pulse})`); rg.addColorStop(1, 'rgba(200,20,30,0)');
            }
            ctx.fillStyle = rg; ctx.beginPath(); ctx.ellipse(sx, sy, bers ? 112 : 92, bers ? 140 : 118, 0, 0, TAU); ctx.fill();
            ctx.restore();
          }
          const pose = MW.characters.honglanPose(b, t);
          if (this.cutscene) pose.headScale = this.cutsceneHeadScale();
          const bx = ARENA.cx + b.x, by = ARENA.cy + b.y;
          const wp = MW.characters.drawHongLan(ctx, bx, by, b.facing, pose, t, b.phase, b.berserk);
          if (b.hitFlash > 0.04) this.drawHitFlash(ctx, bx, by - 78, 70, b.hitFlash, '255,230,196', '255,96,70');
          if (this.bossTrailActive(b)) this.trailB.push(wp, b.phase === 2 ? 0.17 : 0.15);
        } else if (it.kind === 'x') {
          const s = it.s;
          const chargeDur = MW.summons.XIAOMEI_CHARGE;
          const charge = (s.charging && chargeDur > 0) ? clamp(1 - s.fireT / chargeDur, 0, 1) : 0;
          const scale = s.spawnT >= s.spawnDur ? 1 : MW.easeOutBack(clamp(s.spawnT / s.spawnDur, 0, 1));
          MW.summons.drawXiaomei(ctx, ARENA.cx + s.x, ARENA.cy + s.y, t, {
            facing: s.facing, seed: s.seed, charge, flash: s.flash, scale,
          });
        } else if (it.kind === 'y') {
          const yy = it.s;
          const play = yy.state === 'play' ? clamp(yy.t / 2.4, 0, 1) : (yy.state === 'vanish' ? 1 : 0);
          MW.summons.drawYuxia(ctx, ARENA.cx + yy.x, ARENA.cy + yy.y, t, {
            alpha: yy.alpha, play, seed: yy.seed,
            down: yy.state === 'down' ? clamp(yy.t / 0.32, 0, 1) : 0,
          });
        }
      }
    }

    // 廉价命中受击闪光：加色柔光代替昂贵的 ctx.filter / shadowBlur
    drawHitFlash(ctx, sx, sy, radius, flash, rgbA, rgbB) {
      const g = ctx.createRadialGradient(sx, sy, 2, sx, sy, radius);
      g.addColorStop(0, `rgba(${rgbA},${0.42 * flash})`);
      g.addColorStop(0.5, `rgba(${rgbB},${0.2 * flash})`);
      g.addColorStop(1, `rgba(${rgbB},0)`);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sx, sy, radius, 0, TAU); ctx.fill();
      ctx.restore();
    }

    drawProjectiles(ctx) {
      for (const h of this.hazards) {
        if (h.dead) continue;
        if (h.shape === 'tornado') {
          const tk = clamp(h.t / 0.2, 0.2, 1);
          ctx.save(); ctx.globalAlpha = tk;
          MW.fx.drawTornado(ctx, h, this.t);
          ctx.restore();
          continue;
        }
        if (h.shape !== 'projectile') continue;
        if (h.t < h.delay - 0.02) continue;
        const k = clamp((h.t - (h.delay - 0.02)) / 0.08, 0.2, 1);
        ctx.save(); ctx.globalAlpha = k;
        if (h.style === 'fireball') MW.fx.drawFireball(ctx, h, this.t);
        else MW.fx.drawProjectile(ctx, h, this.t);
        ctx.restore();
      }
    }

    drawWorldPrompts(ctx) {
      const b = this.boss, p = this.player, t = this.t;
      if (b.state === 'dead' || b.state === 'phaseTransition') return;
      const sp = SCREEN(b.x, b.y);
      // 跪倒处决提示
      if (b.state === 'kneel' && !b.executing && p.state !== 'execute') {
        const d = dist(p.x, p.y, b.x, b.y);
        const py = Math.max(158, sp[1] - 236 + Math.sin(t * 5) * 4);
        ctx.save();
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const pulse = 0.7 + 0.3 * Math.sin(t * 7);
        // 菱形徽记
        ctx.fillStyle = '#ffdf9a'; ctx.strokeStyle = '#3a160c'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(sp[0], py - 34); ctx.lineTo(sp[0] + 13, py - 21); ctx.lineTo(sp[0], py - 8); ctx.lineTo(sp[0] - 13, py - 21); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#3a160c'; ctx.font = '900 16px "Microsoft YaHei",sans-serif'; ctx.fillText('K', sp[0], py - 20);
        ctx.font = '900 30px "KaiTi","STKaiti","FangSong",serif';
        ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(30,10,8,0.95)'; ctx.lineJoin = 'round';
        ctx.strokeText('处 决', sp[0], py + 14); ctx.fillStyle = '#ffe4a8'; ctx.fillText('处 决', sp[0], py + 14);
        if (d > 150) {
          ctx.font = '600 14px "Microsoft YaHei",sans-serif'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(20,8,8,0.9)';
          ctx.strokeText('靠近红岚 · 按 K 处决', sp[0], py + 40); ctx.fillStyle = '#ffd9a0'; ctx.fillText('靠近红岚 · 按 K 处决', sp[0], py + 40);
        }
        ctx.restore();
      }
      // 背部破绽提示
      if (b.isVulnerableToBack()) {
        const d = dist(p.x, p.y, b.x, b.y);
        const toPlayer = Math.atan2(p.y - b.y, p.x - b.x);
        const behind = Math.abs(angleDiff(toPlayer, b.facing)) > 1.82;
        if (behind && d < 290) {
          const bx = sp[0] - Math.cos(b.facing) * 34, by = sp[1] - Math.sin(b.facing) * 20 - 78 + Math.sin(t * 6) * 3;
          ctx.save();
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const pulse = 0.65 + 0.35 * Math.sin(t * 8);
          ctx.globalAlpha = pulse;
          ctx.fillStyle = '#ffe2a0'; ctx.strokeStyle = '#3a160c'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(bx, by - 12); ctx.lineTo(bx + 9, by); ctx.lineTo(bx, by + 12); ctx.lineTo(bx - 9, by); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.font = '700 15px "Microsoft YaHei",sans-serif'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(24,10,8,0.92)';
          ctx.strokeText('背 · 破绽', bx, by - 22); ctx.fillStyle = '#ffe4b0'; ctx.fillText('背 · 破绽', bx, by - 22);
          ctx.restore();
        }
      }
    }

    drawScreenFx(ctx) {
      const p = this.player;
      if (this.phase2 && this.mode !== 'title') {
        ctx.save();
        const g = ctx.createRadialGradient(640, 360, 240, 640, 360, 760);
        g.addColorStop(0, 'rgba(120,0,10,0)'); g.addColorStop(1, 'rgba(130,8,18,0.34)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
      // 濒死红边
      if (p.hp > 0 && p.hp / p.maxHp < 0.3 && this.mode === 'playing') {
        const a = 0.2 + 0.12 * Math.sin(this.t * 5.5);
        const g = ctx.createRadialGradient(640, 360, 280, 640, 360, 760);
        g.addColorStop(0, 'rgba(160,0,0,0)'); g.addColorStop(1, `rgba(180,10,10,${a})`);
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      }
      if (this.flash) {
        const k = 1 - clamp(this.flash.t / this.flash.dur, 0, 1);
        ctx.save(); ctx.globalAlpha = clamp(k, 0, 1); ctx.fillStyle = this.flash.color; ctx.fillRect(0, 0, W, H); ctx.restore();
      }
      // 暗角
      const vg = ctx.createRadialGradient(640, 380, 330, 640, 380, 800);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.5)');
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    }

    /* ============================================================
     * HUD
     * ============================================================ */
    drawFeatherIcon(ctx, x, y, s, filled, glow) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(-0.55);
      ctx.beginPath();
      ctx.moveTo(-s * 0.18, s * 0.95);
      ctx.quadraticCurveTo(-s * 1.05, s * 0.05, -s * 0.08, -s * 1.12);
      ctx.quadraticCurveTo(s * 0.35, -s * 0.55, s * 0.32, -s * 0.12);
      ctx.quadraticCurveTo(s * 0.62, s * 0.35, s * 0.18, s * 0.95);
      ctx.closePath();
      if (filled) {
        const g = ctx.createLinearGradient(0, -s, 0, s);
        g.addColorStop(0, '#fff3d0'); g.addColorStop(0.45, '#ffd687'); g.addColorStop(1, '#d9933f');
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = '#6e4018'; ctx.lineWidth = 1.3; ctx.stroke();
        ctx.strokeStyle = 'rgba(255,250,235,0.9)'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-s * 0.06, s * 0.82); ctx.quadraticCurveTo(s * 0.12, s * 0.1, s * 0.02, -s * 0.86); ctx.stroke();
        ctx.strokeStyle = 'rgba(130,76,26,0.5)'; ctx.lineWidth = 0.9;
        for (const k of [0.3, 0.52]) { ctx.beginPath(); ctx.moveTo(s * 0.06, -s * 0.5 + k * s * 0.9); ctx.lineTo(s * 0.42, -s * 0.42 + k * s * 0.9); ctx.stroke(); }
      } else {
        ctx.fillStyle = 'rgba(18,18,28,0.72)'; ctx.fill();
        ctx.strokeStyle = 'rgba(210,186,150,0.34)'; ctx.lineWidth = 1.3; ctx.stroke();
        ctx.strokeStyle = 'rgba(210,186,150,0.22)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, s * 0.8); ctx.lineTo(0, -s * 0.82); ctx.stroke();
      }
      ctx.restore();
    }

    drawGourdIcon(ctx, x, y, s, filled) {
      ctx.save(); ctx.translate(x, y);
      ctx.beginPath(); ctx.moveTo(0, -s * 0.95); ctx.lineTo(0, -s * 0.72);
      ctx.strokeStyle = filled ? '#8fbf6a' : 'rgba(200,180,150,0.3)'; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, s * 0.3, s * 0.68, s * 0.66, 0, 0, TAU);
      ctx.ellipse(0, -s * 0.38, s * 0.4, s * 0.38, 0, 0, TAU);
      if (filled) {
        const g = ctx.createLinearGradient(0, -s, 0, s);
        g.addColorStop(0, '#ffe4a6'); g.addColorStop(0.45, '#e8a552'); g.addColorStop(1, '#a44a2a');
        ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#3a1812'; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.strokeStyle = '#c7352d'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(-s * 0.42, -s * 0.06); ctx.quadraticCurveTo(0, s * 0.1, s * 0.42, -s * 0.06); ctx.stroke();
        ctx.fillStyle = 'rgba(255,245,220,0.65)'; ctx.beginPath(); ctx.ellipse(-s * 0.25, s * 0.18, s * 0.13, s * 0.24, 0.3, 0, TAU); ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(18,18,28,0.7)'; ctx.fill(); ctx.strokeStyle = 'rgba(210,186,150,0.32)'; ctx.lineWidth = 1.4; ctx.stroke();
      }
      ctx.restore();
    }

    drawBar(ctx, x, y, w, h, ratio, delayRatio, colA, colB, glowColor) {
      ctx.save();
      roundRect(ctx, x, y, w, h, h / 2); ctx.fillStyle = 'rgba(7,7,13,0.86)'; ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.save();
      roundRect(ctx, x + 1, y + 1, w - 2, h - 2, (h - 2) / 2); ctx.clip();
      // 延迟白条
      const dr = clamp(delayRatio, 0, 1);
      if (dr > ratio) { ctx.fillStyle = 'rgba(255,238,210,0.78)'; ctx.fillRect(x + 1, y + 1, (w - 2) * dr, h - 2); }
      const rr = clamp(ratio, 0, 1);
      if (rr > 0) {
        const g = ctx.createLinearGradient(x, y, x + w, y);
        g.addColorStop(0, colA); g.addColorStop(1, colB);
        ctx.fillStyle = g;
        ctx.fillRect(x + 1, y + 1, (w - 2) * rr, h - 2);
        ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x + 1, y + 1.5, (w - 2) * rr, Math.max(1, (h - 2) * 0.35));
      }
      ctx.restore();
      ctx.restore();
    }

    drawHUD(ctx) {
      const p = this.player, b = this.boss, t = this.t, st = this.stats;
      const serif = '"KaiTi","STKaiti","FangSong","Microsoft YaHei",serif';
      const sans = '"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif';
      ctx.save();
      ctx.textBaseline = 'middle';

      /* ---------- 玩家面板 ---------- */
      roundRect(ctx, 22, 16, 404, 102, 12);
      let pg = ctx.createLinearGradient(0, 16, 0, 118);
      pg.addColorStop(0, 'rgba(18,14,24,0.82)'); pg.addColorStop(1, 'rgba(8,8,14,0.66)');
      ctx.fillStyle = pg; ctx.fill();
      ctx.strokeStyle = 'rgba(216,170,88,0.4)'; ctx.lineWidth = 1.5; ctx.stroke();
      // 印章
      ctx.save();
      const sg = ctx.createLinearGradient(36, 30, 76, 72); sg.addColorStop(0, '#b02a25'); sg.addColorStop(1, '#6e1418');
      ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(55, 51, 22, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(244,214,160,0.85)'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.strokeStyle = 'rgba(244,214,160,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(55, 51, 17.5, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#ffe9c8'; ctx.font = `700 23px ${serif}`; ctx.textAlign = 'center'; ctx.fillText('无', 55, 52);
      ctx.restore();
      // 名称
      ctx.textAlign = 'left';
      ctx.font = `700 23px ${serif}`; ctx.fillStyle = '#fff1da';
      ctx.fillText('无 常', 88, 38);
      ctx.font = `500 12px ${sans}`; ctx.fillStyle = 'rgba(230,206,170,0.72)';
      ctx.fillText('齐云初雪 · 执刀者', 156, 39);
      ctx.textAlign = 'right'; ctx.font = `600 12px ${sans}`; ctx.fillStyle = '#f1dfc4';
      ctx.fillText(`${Math.ceil(p.hp)} / ${p.maxHp}`, 414, 39);
      // 气血
      this.drawBar(ctx, 88, 49, 326, 13, p.hp / p.maxHp, p.hpDelay / p.maxHp, '#8f1e22', '#ef5a48', '#ff5a40');
      // 羽毛
      ctx.textAlign = 'left';
      ctx.font = `600 12px ${sans}`; ctx.fillStyle = '#d9c39c'; ctx.fillText('羽', 88, 84);
      const canCast = p.feathers >= SKILL_COST;
      for (let i = 0; i < p.maxFeathers; i++) {
        this.drawFeatherIcon(ctx, 113 + i * 24, 83, 8.6, i < p.feathers, canCast);
      }
      // 血瓶
      ctx.font = `600 12px ${sans}`; ctx.fillStyle = '#d9c39c'; ctx.fillText('血', 258, 84);
      if (p.maxFlasks <= 8) {
        const fSp = Math.min(22, 124 / Math.max(1, p.maxFlasks - 1));
        const fS = Math.min(8.2, fSp * 0.42);
        for (let i = 0; i < p.maxFlasks; i++) {
          this.drawGourdIcon(ctx, 281 + i * fSp, 84, fS, i < p.flasks);
        }
      } else {
        ctx.font = `700 14px ${sans}`; ctx.fillStyle = '#f1dfc4'; ctx.textAlign = 'left';
        ctx.fillText(`${p.flasks} / ${p.maxFlasks}`, 281, 84);
      }
      // 技能状态徽章
      const ready = canCast && p.skillCooldown <= 0 && !['dead', 'execute', 'hurt'].includes(p.state);
      roundRect(ctx, 22, 124, 190, 27, 13.5);
      ctx.fillStyle = ready ? 'rgba(62,40,22,0.86)' : 'rgba(14,14,22,0.72)'; ctx.fill();
      ctx.strokeStyle = ready ? `rgba(255,214,130,${0.65 + 0.3 * Math.sin(t * 5)})` : 'rgba(190,170,140,0.25)'; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.font = `700 12.5px ${sans}`; ctx.textAlign = 'center';
      ctx.fillStyle = ready ? '#ffe6b0' : 'rgba(210,196,174,0.62)';
      ctx.fillText(ready ? 'U · 闪身斩  已就绪' : `U · 闪身斩  需 2 羽（${p.feathers}/2）`, 117, 138.5);

      /* ---------- 红岚面板 ---------- */
      roundRect(ctx, 452, 12, 608, 96, 12);
      let bg = ctx.createLinearGradient(0, 12, 0, 108);
      bg.addColorStop(0, 'rgba(24,12,18,0.84)'); bg.addColorStop(1, 'rgba(10,7,12,0.68)');
      ctx.fillStyle = bg; ctx.fill();
      ctx.strokeStyle = this.phase2 ? 'rgba(255,110,88,0.6)' : 'rgba(216,170,88,0.4)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.textAlign = 'left';
      ctx.font = `700 25px ${serif}`; ctx.fillStyle = '#ffe9d2'; ctx.fillText('红 岚', 468, 36);
      ctx.font = `500 12px ${sans}`; ctx.fillStyle = 'rgba(238,196,164,0.7)'; ctx.fillText('赤羽剑主', 532, 38);
      if (this.phase2) {
        roundRect(ctx, 596, 25, 84, 20, 10);
        ctx.fillStyle = b.berserk ? 'rgba(206,32,26,0.95)' : 'rgba(150,26,26,0.9)'; ctx.fill();
        ctx.strokeStyle = b.berserk ? 'rgba(255,200,140,0.95)' : 'rgba(255,180,120,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.font = `700 11.5px ${sans}`; ctx.fillStyle = '#ffe0b8'; ctx.textAlign = 'center';
        ctx.fillText(b.berserk ? '暴 走 · 狂' : '羽 化 · 二', 638, 35.5);
      }
      ctx.textAlign = 'right'; ctx.font = `600 12px ${sans}`; ctx.fillStyle = '#f1dfc4';
      ctx.fillText(`${Math.ceil(b.hp)} / ${b.maxHp}`, 1046, 37);
      // 血条
      this.drawBar(ctx, 468, 48, 578, 15, b.hp / b.maxHp, this.bossHpDelay / b.maxHp, '#7f1420', '#e8433c', this.phase2 ? '#ff4a3a' : '#ff6a50');
      // 阶段刻度
      ctx.save();
      const tx = 468 + 578 * 0.55;
      ctx.strokeStyle = 'rgba(255,235,200,0.75)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(tx, 48); ctx.lineTo(tx, 63); ctx.stroke();
      ctx.fillStyle = this.phase2 ? 'rgba(255,180,140,0.85)' : 'rgba(255,235,200,0.8)';
      ctx.beginPath(); ctx.moveTo(tx, 45); ctx.lineTo(tx + 4, 49); ctx.lineTo(tx, 53); ctx.lineTo(tx - 4, 49); ctx.closePath(); ctx.fill();
      const tx2 = 468 + 578 * 0.25;
      ctx.strokeStyle = 'rgba(255,210,160,0.35)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(tx2, 50); ctx.lineTo(tx2, 61); ctx.stroke();
      ctx.restore();
      // 架势条
      const pr = clamp(b.posture / b.maxPosture, 0, 1);
      ctx.save();
      roundRect(ctx, 468, 69, 578, 6, 3); ctx.fillStyle = 'rgba(6,6,12,0.82)'; ctx.fill();
      if (pr > 0) {
        ctx.save(); roundRect(ctx, 468.5, 69.5, 577, 5, 2.5); ctx.clip();
        const g = ctx.createLinearGradient(468, 0, 1046, 0);
        g.addColorStop(0, '#d9b46a'); g.addColorStop(0.6, '#ffe6a8'); g.addColorStop(1, '#ffffff');
        ctx.fillStyle = g; ctx.fillRect(468, 69, 578 * pr, 6);
        ctx.restore();
        if (pr > 0.75) { ctx.strokeStyle = `rgba(255,230,170,${0.5 + 0.4 * Math.sin(t * 12)})`; ctx.lineWidth = 1.2; roundRect(ctx, 468, 69, 578, 6, 3); ctx.stroke(); }
      }
      ctx.restore();
      ctx.textAlign = 'left'; ctx.font = `500 11px ${sans}`; ctx.fillStyle = 'rgba(224,198,160,0.65)';
      ctx.fillText('架势', 468, 88);
      ctx.fillStyle = 'rgba(224,198,160,0.5)'; ctx.fillText('重击正面 / 精准格挡可削减架势', 500, 88);
      ctx.textAlign = 'right'; ctx.fillStyle = b.berserk ? '#ff8d70' : (this.phase2 ? '#ffb39a' : 'rgba(224,198,160,0.65)');
      ctx.fillText(b.berserk ? '暴走 · 赤羽狂岚' : (this.phase2 ? '第二阶段 · 血月羽化' : '第一阶段 · 剑心通明'), 1046, 88);

      /* ---------- 招式名播报 ---------- */
      const hideCallout = (this.banner && (this.banner.style === 'parry' || this.banner.style === 'phase' || this.banner.style === 'victory') && this.banner.t < this.banner.dur - 0.25) || ['kneel', 'stagger', 'recover'].includes(b.state);
      if (this.moveCallout && !hideCallout) {
        const mc = this.moveCallout;
        const a = Math.min(1, mc.t / 0.12) * Math.min(1, (mc.dur - mc.t) / 0.25);
        const y = 128 - (1 - easeOutCubic(clamp(mc.t / 0.25, 0, 1))) * 8;
        ctx.save(); ctx.globalAlpha = clamp(a, 0, 1);
        ctx.font = `700 27px ${serif}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const tw = ctx.measureText(mc.text).width;
        const cx = 756;
        ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(22,8,10,0.92)'; ctx.lineJoin = 'round';
        ctx.strokeText('「' + mc.text + '」', cx, y);
        ctx.fillStyle = mc.tag === '闪避' ? '#ff8d70' : '#ffe0b0';
        ctx.fillText('「' + mc.text + '」', cx, y);
        if (mc.tag) {
          const pillW = 34 + mc.tag.length * 12;
          const px = cx + tw / 2 + 16;
          roundRect(ctx, px, y - 11, pillW, 22, 11);
          ctx.fillStyle = mc.tag === '闪避' ? 'rgba(170,34,28,0.92)' : 'rgba(60,44,30,0.9)'; ctx.fill();
          ctx.strokeStyle = mc.tag === '闪避' ? 'rgba(255,160,120,0.9)' : 'rgba(255,214,140,0.65)'; ctx.lineWidth = 1.2; ctx.stroke();
          ctx.font = `700 12px ${sans}`; ctx.fillStyle = '#fff0d8'; ctx.textAlign = 'left';
          ctx.fillText(mc.tag, px + 10, y + 0.5);
        }
        ctx.restore();
      }

      /* ---------- 连斩计数 ---------- */
      if (p.comboCount >= 2 && p.comboTimer > 0) {
        const a = clamp(p.comboTimer / 0.5, 0, 1);
        const pop = 1 + Math.max(0, 1 - (2.2 - p.comboTimer) / 0.16) * 0.25;
        ctx.save(); ctx.globalAlpha = a;
        ctx.translate(38, 190); ctx.scale(pop, pop);
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.font = `900 46px ${serif}`; ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(20,8,8,0.9)'; ctx.lineJoin = 'round';
        ctx.strokeText('×' + p.comboCount, 0, 0); ctx.fillStyle = '#ffe0a0'; ctx.fillText('×' + p.comboCount, 0, 0);
        ctx.font = `700 15px ${sans}`; ctx.lineWidth = 4; ctx.strokeText('连 斩', 4, 32); ctx.fillStyle = '#f1d5ad'; ctx.fillText('连 斩', 4, 32);
        ctx.restore();
      }

      /* ---------- 右上角：计时 / 静音 ---------- */
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.font = `700 23px ${serif}`; ctx.fillStyle = '#f4e2c6';
      ctx.fillText(formatTime(this.fightTime), 1256, 36);
      ctx.font = `500 12px ${sans}`; ctx.fillStyle = this.audio.muted ? '#ff9a8a' : 'rgba(230,208,178,0.7)';
      ctx.fillText(this.audio.muted ? 'M · 声音已关' : 'M · 声音开', 1256, 59);
      ctx.fillStyle = 'rgba(230,208,178,0.5)'; ctx.font = `500 11.5px ${sans}`;
      ctx.fillText('佛源镇 · 唐王行宫', 1256, 79);
      if (this.phase2 && !b.berserk) {
        const sm = this.summons;
        const max = MW.summons.XIAOMEI_MAX;
        ctx.font = `600 11.5px ${sans}`;
        if (max <= 0) {
          ctx.fillStyle = 'rgba(200,196,190,0.6)';
          ctx.fillText('琴音召唤 · 已关闭', 1256, 99);
        } else {
          const next = Math.max(0, Math.ceil(MW.summons.YUXIA_INTERVAL - sm.timer));
          ctx.fillStyle = sm.xiaomei.length >= max ? '#ff9a86' : 'rgba(255,196,170,0.85)';
          ctx.fillText(sm.yuxia ? `瑜夏抚琴 · 小美 ${sm.xiaomei.length}/${max}` : `小美 ${sm.xiaomei.length}/${max} · 琴音 ${next}s`, 1256, 99);
        }
      }

      /* ---------- 底部按键提示（触屏模式由虚拟按键代替，不绘制） ---------- */
      if (!this.touchMode) {
        const items = [['WASD', '移动'], ['J', '五连斩'], ['K', '重击 / 处决'], ['L', '打剑式'], ['U', '闪身斩 · 2羽'], ['I', '闪避'], ['O', '饮血'], ['Esc', '暂停']];
        const hy = 704;
        ctx.font = `700 11.5px ${sans}`;
        let total = 0; const metrics = [];
        for (const [k, label] of items) {
          const kw = Math.max(22, ctx.measureText(k).width + 13);
          ctx.font = `500 12px ${sans}`;
          const lw = ctx.measureText(label).width;
          metrics.push({ k, label, kw, lw, w: kw + 5 + lw });
          total += kw + 5 + lw;
          ctx.font = `700 11.5px ${sans}`;
        }
        const gap = 15; total += gap * (items.length - 1);
        let x = (W - total) / 2;
        const hg = ctx.createLinearGradient(0, 684, 0, 720);
        hg.addColorStop(0, 'rgba(5,5,10,0)'); hg.addColorStop(0.45, 'rgba(5,5,10,0.72)'); hg.addColorStop(1, 'rgba(5,5,10,0.92)');
        ctx.fillStyle = hg; ctx.fillRect(0, 684, W, 36);
        for (const m of metrics) {
          roundRect(ctx, x, hy - 10, m.kw, 20, 5);
          ctx.fillStyle = 'rgba(24,20,28,0.9)'; ctx.fill();
          ctx.strokeStyle = 'rgba(216,170,88,0.6)'; ctx.lineWidth = 1.2; ctx.stroke();
          ctx.textAlign = 'center'; ctx.font = `700 11.5px ${sans}`; ctx.fillStyle = '#ffe3b0';
          ctx.fillText(m.k, x + m.kw / 2, hy + 0.5);
          ctx.textAlign = 'left'; ctx.font = `500 12px ${sans}`; ctx.fillStyle = 'rgba(240,226,206,0.9)';
          ctx.fillText(m.label, x + m.kw + 5, hy + 0.5);
          x += m.w + gap;
        }
      }
      ctx.restore();
    }

    drawBanner(ctx) {
      if (!this.banner) return;
      const b = this.banner, t = b.t;
      const a = Math.min(1, t / 0.16) * Math.min(1, (b.dur - t) / 0.3);
      if (a <= 0) return;
      const isParry = b.style === 'parry', isPhase = b.style === 'phase';
      const y = isParry ? 232 : 236;
      const sc = 1 + (1 - easeOutCubic(clamp(t / 0.32, 0, 1))) * (isParry ? 0.22 : 0.14);
      const serif = '"KaiTi","STKaiti","FangSong","Microsoft YaHei",serif';
      const sans = '"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif';
      ctx.save();
      ctx.globalAlpha = clamp(a, 0, 1);
      ctx.translate(640, y); ctx.scale(sc, sc);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      // 背景横光
      const g = ctx.createLinearGradient(-420, 0, 420, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.25, isPhase ? 'rgba(120,14,18,0.5)' : 'rgba(30,16,14,0.5)'); g.addColorStop(0.75, isPhase ? 'rgba(120,14,18,0.5)' : 'rgba(30,16,14,0.5)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(-430, -46, 860, 104);
      // 装饰线
      ctx.strokeStyle = isPhase ? 'rgba(255,140,110,0.7)' : 'rgba(240,204,140,0.7)'; ctx.lineWidth = 1.5;
      for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(s * 180, 0); ctx.lineTo(s * 360, 0); ctx.stroke();
        ctx.fillStyle = isPhase ? '#ff8a70' : '#f1cd8a';
        ctx.beginPath(); ctx.moveTo(s * 172, 0); ctx.lineTo(s * 180, -5); ctx.lineTo(s * 188, 0); ctx.lineTo(s * 180, 5); ctx.closePath(); ctx.fill();
      }
      const fs = isPhase ? 76 : isParry ? 58 : 64;
      ctx.font = `900 ${fs}px ${serif}`;
      ctx.lineJoin = 'round';
      // 用彩色外描边模拟辉光，避免 shadowBlur 在大字号上的开销
      ctx.save(); ctx.globalAlpha *= 0.28; ctx.lineWidth = 18; ctx.strokeStyle = b.color; ctx.strokeText(b.title, 0, 0); ctx.restore();
      ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(18,6,8,0.92)'; ctx.strokeText(b.title, 0, 0);
      ctx.fillStyle = b.color; ctx.fillText(b.title, 0, 0);
      if (b.sub) {
        ctx.font = `600 19px ${sans}`; ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(16,8,8,0.9)';
        ctx.strokeText(b.sub, 0, 56); ctx.fillStyle = '#f3dfc0'; ctx.fillText(b.sub, 0, 56);
      }
      ctx.restore();
    }

    /* ============================================================
     * 标题画面（Canvas 场景 + HTML 覆盖层）
     * ============================================================ */
    drawTitle(ctx) {
      const t = this.t;
      ctx.drawImage(this.bgCanvas, 0, 0);
      this.drawDynamicBg(ctx);
      this.drawBraziers(ctx);
      this.ambient.drawLeaves(ctx);

      const bx = ARENA.cx + 292, by = ARENA.cy - 104;
      const px = ARENA.cx + 72, py = ARENA.cy + 110;
      const bf = Math.atan2(py - by, px - bx);
      const pf = Math.atan2(by - py, bx - px);
      // 影子
      ctx.save();
      for (const [x, y, rx0, ry0] of [[px, py + 2, 30, 10], [bx, by + 3, 44, 14]]) {
        const g = ctx.createRadialGradient(x, y, 2, x, y, rx0 * 1.2);
        g.addColorStop(0, 'rgba(0,0,0,0.6)'); g.addColorStop(0.6, 'rgba(0,0,0,0.32)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, rx0, ry0, 0, 0, TAU); ctx.fill();
      }
      ctx.restore();
      // 红岚（气场所）
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const rg = ctx.createRadialGradient(bx, by - 64, 10, bx, by - 64, 120);
      rg.addColorStop(0, `rgba(255,80,50,${0.16 + 0.05 * Math.sin(t * 2.4)})`); rg.addColorStop(1, 'rgba(255,50,40,0)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.ellipse(bx, by - 64, 100, 130, 0, 0, TAU); ctx.fill();
      ctx.restore();

      const bPose = MW.characters.honglanPose({ state: 'idle', phase: 1, seed: 1.4 }, t);
      bPose.blade = [0.38, 0.72, 0.32]; bPose.hr = [14, 14, -7]; bPose.hl = [-10, 7, -15];
      bPose.glow = 0.35; bPose.cape = 3 + Math.sin(t * 1.4) * 2.2; bPose.hair = Math.sin(t * 1.6) * 2.6;
      const pPose = MW.characters.wuchangPose({ state: 'idle', seed: 0.7 }, t);
      pPose.blade = [0.34, 0.72, 0.22]; pPose.hr = [12, 14, -9]; pPose.hl = [-7, 8, -16];
      pPose.glow = 0.28; pPose.hair = Math.sin(t * 1.8 + 0.5) * 2.6; pPose.cape = 2 + Math.sin(t * 1.5) * 1.8;
      // 先画红岚，再画无常（无常在前景）
      MW.characters.drawHongLan(ctx, bx, by, bf, bPose, t, 1);
      MW.characters.drawWuchang(ctx, px, py, pf, pPose, t);
      // 前景飘叶与余烬
      this.ambient.drawEmbers(ctx, 1, 0.6);
      this.ambient.drawLeaves(ctx);

      // 左侧阅读渐变
      let g = ctx.createLinearGradient(0, 0, 760, 0);
      g.addColorStop(0, 'rgba(6,7,13,0.95)'); g.addColorStop(0.5, 'rgba(6,7,13,0.8)'); g.addColorStop(0.82, 'rgba(6,7,13,0.32)'); g.addColorStop(1, 'rgba(6,7,13,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 760, H);
      let bg2 = ctx.createLinearGradient(0, 560, 0, 720);
      bg2.addColorStop(0, 'rgba(5,5,10,0)'); bg2.addColorStop(1, 'rgba(5,5,10,0.9)');
      ctx.fillStyle = bg2; ctx.fillRect(0, 560, W, 160);
      const vg = ctx.createRadialGradient(640, 380, 340, 640, 380, 800);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    }
  }

  /* ============================================================
   * 启动
   * ============================================================ */
  function boot() {
    if (window.__game) return;
    const setLoading = (pct, label) => { if (typeof window.__setLoading === 'function') window.__setLoading(pct, label); };
    const finishLoading = () => { if (typeof window.__finishLoading === 'function') window.__finishLoading(); };
    try {
      window.__game = new Game();
      const g = window.__game;
      // 资源预加载：全部加载完才关闭载入界面、允许开始
      // 可选：放入 assets/honglan.mp3（或 .ogg）替换配乐；assets/victory.mp3 / assets/failure.mp3 为结算音乐
      // 标题循环 1 ~ 27s，战斗（含二阶段）循环 27s ~ 结尾；音乐在玩家点击「点击屏幕任意位置继续」后才开始播放
      // URL 均带时间戳版本号，避免更换文件后浏览器仍读旧缓存
      const assetV = window.__ASSET_V || '1';
      const av = encodeURIComponent(assetV);
      const tasks = [
        { label: '音乐 · 红岚战曲', run: () => g.audio.tryExternal('assets/honglan.mp3?v=' + av).then((ok) => ok ? true : g.audio.tryExternal('assets/honglan.ogg?v=' + av)) },
        { label: '音乐 · 胜利', run: () => g.audio.tryEndMusicOne('victory', 'assets/victory.mp3', assetV) },
        { label: '音乐 · 失败', run: () => g.audio.tryEndMusicOne('defeat', 'assets/failure.mp3', assetV) },
      ];
      const total = tasks.length;
      let done = 0;
      let finished = false;
      const finishAll = () => {
        if (finished) return;
        finished = true;
        g.loading = false;
        setLoading(100, '载入完成');
        finishLoading();
        // 若音频门已被关闭，按当前模式开始播放
        if (!g.audioGateOpen) {
          if (g.audio.mode === 'title' && g.mode === 'title') g.audio.playMusic('title');
          else if (['fight', 'phase2'].includes(g.audio.mode) && g.mode === 'playing') g.audio.playMusic(g.audio.mode);
        }
      };
      setLoading(40, '载入资源…');
      tasks.forEach((t) => {
        let p;
        try { p = Promise.resolve(t.run()); } catch (e) { p = Promise.resolve(false); }
        p.catch(() => false).then(() => {
          done++;
          setLoading(40 + (done / total) * 58, t.label);
          if (done >= total) finishAll();
        });
      });
      // 兜底：最多等 20 秒，避免某个资源异常导致卡在载入界面
      setTimeout(finishAll, 20000);
    } catch (e) {
      console.error(e);
      finishLoading();
      const el = document.getElementById('fatal');
      if (el) { el.classList.remove('hidden'); el.textContent = '游戏初始化失败：' + (e && e.message ? e.message : e); }
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  MW.Game = Game; MW.Player = Player;
})();
