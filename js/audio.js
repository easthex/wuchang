/* ============================================================
 * audio.js : 全程序化音频（WebAudio）
 *  - 原创国风 Boss 战配乐：战鼓、铜锣、琵琶轮指、二胡主旋律、低音弦
 *  - 无需任何外部音频文件，双击 index.html 即可发声
 *  - 支持放入 assets/honglan.mp3 作为可选替换曲（见 README）
 * ============================================================ */
(function () {
  'use strict';
  const MW = (window.MW = window.MW || {});
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  /* 外部音乐分段循环点（秒）：
   *   标题界面循环 LOOP_START ~ LOOP_SPLIT（默认 1 ~ 27）
   *   战斗循环 LOOP_SPLIT ~ 结尾（默认 27 ~ 结尾）
   * 可用 URL 参数覆盖：?loopStart=1&loopSplit=27（别名 musicSplit / titleLoopEnd） */
  const LOOP_START = MW.queryNum(['loopStart', 'titleLoopStart'], 1, 0, 3600);
  const LOOP_SPLIT = MW.queryNum(['loopSplit', 'musicSplit', 'titleLoopEnd'], 27, 1, 3600);

  // ---- 乐谱（A 羽调式五声音阶：A C D E G） ----
  // [step, 时值(16分音符), midi, 力度]
  const MELODY = [
    [0, 4, 69, 0.9], [4, 2, 72, 0.8], [6, 2, 74, 0.85], [8, 4, 76, 0.95], [12, 2, 74, 0.8], [14, 2, 72, 0.8],
    [16, 4, 69, 0.9], [20, 2, 67, 0.75], [22, 2, 69, 0.8], [24, 4, 72, 0.9], [28, 2, 69, 0.8], [30, 2, 67, 0.75],
    [32, 4, 64, 0.85], [36, 2, 67, 0.75], [38, 2, 69, 0.8], [40, 4, 72, 0.9], [44, 2, 74, 0.85], [46, 2, 76, 0.9],
    [48, 4, 81, 1.0], [52, 2, 79, 0.85], [54, 2, 76, 0.85], [56, 2, 74, 0.8], [58, 2, 76, 0.85], [60, 2, 72, 0.8], [62, 2, 69, 0.8],
  ];
  // 琵琶轮指/分解和弦，每小节 16 步
  const PIPA_PAT = [
    [0, 57], [2, 64], [3, 69], [5, 72], [6, 76], [8, 72], [10, 69], [11, 64], [13, 67], [14, 72], [15, 76],
  ];
  const BASS_PAT = [[0, 45], [3, 45], [6, 52], [8, 45], [11, 43], [12, 45], [14, 40]];
  const BASS_ROOTS = [45, 45, 43, 45];
  const TAIKO_A = [0, 3, 6, 8, 11, 14];
  const TAIKO_B = [2, 5, 7, 10, 13, 15];
  const RIM_A = [4, 12];
  const RIM_B = [2, 6, 10, 14];

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.mode = 'title';
      this.playing = false;
      this.step = 0;
      this.nextTime = 0;
      this.timer = null;
      this.volume = 0.85;
      this.ducked = false;
      this.musicSpeed = 1; // 音乐速度倍率（暴走演出后加速）
      this.extTimer = null; // 外部音乐分段循环监视器
      this.external = null; // 可选外部音频
      this.endAudio = {};   // 胜利 / 失败结算音乐（assets/victory.mp3、assets/failure.mp3）
      this.activeEnd = null; // 当前正在播放的结算音乐模式（'victory' / 'defeat'）
    }

    init() {
      if (this.ctx) return true;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try {
        this.ctx = new AC();
      } catch (e) {
        console.warn('WebAudio 不可用', e);
        return false;
      }
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.comp = ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14;
      this.comp.knee.value = 22;
      this.comp.ratio.value = 5;
      this.comp.attack.value = 0.003;
      this.comp.release.value = 0.22;
      this.master.connect(this.comp);
      this.comp.connect(ctx.destination);

      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = 0.42;
      this.musicBus.connect(this.master);
      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = 0.72;
      this.sfxBus.connect(this.master);

      // 简易空间延迟，给琵琶/二胡一点殿堂感
      this.delay = ctx.createDelay(0.6);
      this.delay.delayTime.value = 0.27;
      this.delayFb = ctx.createGain();
      this.delayFb.gain.value = 0.26;
      this.delayWet = ctx.createGain();
      this.delayWet.gain.value = 0.22;
      this.delay.connect(this.delayFb);
      this.delayFb.connect(this.delay);
      this.delay.connect(this.delayWet);
      this.delayWet.connect(this.musicBus);

      // 白噪声缓冲
      const len = Math.floor(ctx.sampleRate * 2);
      this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

      return true;
    }

    resume() {
      if (!this.ctx) this.init();
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    }

    setMuted(m) {
      this.muted = m;
      if (this.master && this.ctx) {
        this.master.gain.cancelScheduledValues(this.ctx.currentTime);
        this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.04);
      }
      if (this.external) this.external.muted = m;
      for (const k in this.endAudio) { const a = this.endAudio[k]; if (a) a.muted = m; }
    }
    toggleMute() { this.setMuted(!this.muted); return this.muted; }

    duck(on) {
      this.ducked = on;
      if (this.external) { this.external.volume = this.muted ? 0 : (on ? 0.15 : 0.55); }
      for (const k in this.endAudio) { const a = this.endAudio[k]; if (a) a.volume = this.muted ? 0 : (on ? 0.15 : 0.55); }
      if (!this.ctx) return;
      const target = on ? 0.11 : 0.42;
      this.musicBus.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    }

    /* ---------------- 音乐调度 ---------------- */
    stopEndAudio() {
      this.activeEnd = null;
      for (const k in this.endAudio) {
        const a = this.endAudio[k];
        if (a) { try { a.pause(); } catch (e) { /* ignore */ } }
      }
    }

    playMusic(mode) {
      if (!this.init()) return;
      this.resume();
      this.mode = mode;
      this.musicSpeed = 1;
      this.stopEndAudio();
      // 胜利 / 失败：播放 assets/victory.mp3 / assets/failure.mp3；没有对应文件则静音
      if (mode === 'victory' || mode === 'defeat') {
        if (this.external) { try { this.external.pause(); } catch (e) { /* ignore */ } }
        this.stopExtWatch();
        this.playing = false;
        if (this.timer) { clearInterval(this.timer); this.timer = null; }
        const ea = this.endAudio[mode];
        if (ea) {
          this.activeEnd = mode;
          try {
            ea.currentTime = 0;
            ea.loop = true;
            ea.playbackRate = 1;
            ea.volume = this.muted ? 0 : (this.ducked ? 0.15 : 0.55);
            const pr = ea.play();
            if (pr && pr.catch) pr.catch(() => {});
          } catch (e) { /* ignore */ }
        }
        return;
      }
      // 若放置了外部曲目（assets/honglan.mp3 / .ogg）：
      //   标题界面循环 LOOP_START ~ LOOP_SPLIT；战斗 / 二阶段循环 LOOP_SPLIT ~ 结尾
      if (this.external) {
        if (mode === 'title' || mode === 'fight' || mode === 'phase2') {
          try {
            const a = this.external;
            const seg = this.externalSeg();
            a.loop = false;
            a.playbackRate = 1;
            a.volume = this.muted ? 0 : (this.ducked ? 0.15 : 0.55);
            a.currentTime = seg ? seg.start : 0;
            const pr = a.play();
            if (pr && pr.catch) pr.catch((err) => {
              // 自动播放被浏览器拦截：保留音频对象，等待用户手势后再播
              if (err && err.name === 'NotAllowedError') return;
              this.external = null;
              if (this.mode === mode) this.playMusic(mode);
            });
          } catch (e) { /* ignore */ }
          this.playing = false;
          if (this.timer) { clearInterval(this.timer); this.timer = null; }
          this.startExtWatch();
          return;
        } else {
          try { this.external.pause(); } catch (e) { /* ignore */ }
          this.stopExtWatch();
        }
      }
      this.step = 0;
      this.nextTime = this.ctx.currentTime + 0.08;
      if (this.playing) return;
      this.playing = true;
      if (this.timer) clearInterval(this.timer);
      this.timer = setInterval(() => this.scheduler(), 25);
    }

    stopMusic() {
      this.playing = false;
      if (this.timer) { clearInterval(this.timer); this.timer = null; }
      this.stopExtWatch();
      this.stopEndAudio();
      if (this.external) { try { this.external.pause(); } catch (e) { /* ignore */ } }
    }

    /* ---------------- 外部音乐分段循环 ---------------- */
    externalSeg() {
      const a = this.external;
      const dur = (a && isFinite(a.duration) && a.duration > 0) ? a.duration : null;
      if (this.mode === 'title') {
        const end = dur ? Math.min(LOOP_SPLIT, dur) : LOOP_SPLIT;
        const start = Math.min(LOOP_START, Math.max(0, end - 0.5));
        return { start, end };
      }
      if (this.mode === 'fight' || this.mode === 'phase2') {
        let start = LOOP_SPLIT;
        if (dur && start >= dur - 0.5) start = 0;
        return { start, end: dur };
      }
      return null;
    }

    startExtWatch() {
      this.stopExtWatch();
      this.extTimer = setInterval(() => this.extWatch(), 60);
    }

    stopExtWatch() {
      if (this.extTimer) { clearInterval(this.extTimer); this.extTimer = null; }
    }

    extWatch() {
      const a = this.external;
      if (!a || a.paused || a.ended) return;
      const seg = this.externalSeg();
      if (!seg) return;
      if (a.currentTime < seg.start - 0.35) {
        a.currentTime = seg.start;
      } else if (seg.end != null && a.currentTime >= seg.end - 0.02) {
        a.currentTime = seg.start;
      }
    }

    onExternalEnded() {
      const a = this.external;
      if (!a) return;
      const seg = this.externalSeg();
      if (!seg) return;
      try { a.currentTime = seg.start; } catch (e) { /* ignore */ }
      const pr = a.play();
      if (pr && pr.catch) pr.catch(() => {});
    }

    /* ---------------- 音乐暂停 / 恢复（保留当前进度与速度） ---------------- */
    pauseMusic() {
      this.playing = false;
      if (this.timer) { clearInterval(this.timer); this.timer = null; }
      this.stopExtWatch();
      if (this.external) { try { this.external.pause(); } catch (e) { /* ignore */ } }
      if (this.activeEnd && this.endAudio[this.activeEnd]) { try { this.endAudio[this.activeEnd].pause(); } catch (e) { /* ignore */ } }
    }

    resumeMusic(speed) {
      if (speed !== undefined) this.setMusicSpeed(speed);
      // 结算音乐暂停后恢复
      if (this.activeEnd && this.endAudio[this.activeEnd]) {
        try {
          const a = this.endAudio[this.activeEnd];
          a.loop = true;
          a.playbackRate = 1;
          a.volume = this.muted ? 0 : (this.ducked ? 0.15 : 0.55);
          const pr = a.play();
          if (pr && pr.catch) pr.catch(() => {});
        } catch (e) { /* ignore */ }
        return;
      }
      if (this.external) {
        try {
          const a = this.external;
          const seg = this.externalSeg();
          if (seg && (a.currentTime < seg.start || (seg.end != null && a.currentTime >= seg.end - 0.05))) a.currentTime = seg.start;
          a.loop = false;
          a.playbackRate = this.musicSpeed || 1;
          a.volume = this.muted ? 0 : (this.ducked ? 0.15 : 0.55);
          const pr = a.play();
          if (pr && pr.catch) pr.catch(() => {});
        } catch (e) { /* ignore */ }
        this.startExtWatch();
        return;
      }
      if (!this.ctx) return;
      this.resume();
      if (this.playing) return;
      this.nextTime = this.ctx.currentTime + 0.06;
      this.playing = true;
      if (this.timer) clearInterval(this.timer);
      this.timer = setInterval(() => this.scheduler(), 25);
    }

    setMusicSpeed(speed) {
      this.musicSpeed = Math.max(0.25, speed || 1);
      if (this.external) { try { this.external.playbackRate = this.musicSpeed; } catch (e) { /* ignore */ } }
    }

    setMode(mode) {
      this.mode = mode;
    }

    bpm() {
      let base;
      if (this.mode === 'title') base = 72;
      else if (this.mode === 'phase2') base = 158;
      else if (this.mode === 'victory' || this.mode === 'defeat') base = 96;
      else base = 148;
      return base * (this.musicSpeed || 1);
    }

    scheduler() {
      if (!this.playing || !this.ctx) return;
      const ctx = this.ctx;
      if (ctx.state !== 'running') return;
      if (this.nextTime < ctx.currentTime - 0.25) this.nextTime = ctx.currentTime + 0.06;
      while (this.nextTime < ctx.currentTime + 0.13) {
        this.scheduleStep(this.step, this.nextTime);
        this.nextTime += 60 / this.bpm() / 4;
        this.step = (this.step + 1) % 64;
      }
    }

    scheduleStep(step, t) {
      const mode = this.mode;
      if (mode === 'title') return this.scheduleTitle(step, t);
      if (mode === 'victory' || mode === 'defeat') return this.scheduleEnd(step, t, mode);
      const p2 = mode === 'phase2';
      const bar = Math.floor(step / 16);
      const s = step % 16;

      // 战鼓
      if (TAIKO_A.includes(s)) this.drum(t, s === 0 ? 1.0 : 0.62, s === 0 ? 0.85 : 1.05, s === 0);
      if (p2 && TAIKO_B.includes(s)) this.drum(t, 0.34, 1.25, false);
      // 鼓边 / 木鱼
      if (RIM_A.includes(s) || (p2 && RIM_B.includes(s))) this.rim(t, p2 ? 0.42 : 0.34);
      // 镲片
      if (p2 && s % 2 === 1) this.noise(t, 0.035, 7200, 0.8, 0.07, 'highpass');
      if (p2 && s % 4 === 2) this.noise(t, 0.09, 5200, 0.7, 0.09, 'highpass');
      // 铜锣：每两小节
      if (s === 0 && bar % 2 === 0) this.gong(t, bar === 0 ? 0.5 : 0.36);

      // 低音弦
      for (const [bs, bm] of BASS_PAT) {
        if (bs === s) {
          const note = bar === 2 && bm === 45 ? 43 : bm;
          this.bass(note, t, 0.34, 0.7);
        }
      }
      // 琵琶
      for (const [ps, pm] of PIPA_PAT) {
        if (ps === s) {
          const shift = bar === 2 ? -2 : 0;
          this.pluck(pm + shift, t, 0.32, p2 ? 0.2 : 0.16, 1.0);
          if (p2 && (s === 3 || s === 11 || s === 15)) this.pluck(pm + 12 + shift, t + 0.045, 0.18, 0.1, 1.3);
        }
      }
      // 二胡主旋律
      for (const [ms, ml, mm, mv] of MELODY) {
        if (ms === s) {
          const dur = (ml * 60 / this.bpm() / 4) * 0.94;
          this.erhu(mm, t, dur, (p2 ? 0.17 : 0.14) * mv);
          if (p2 && ml >= 4) this.erhu(mm - 12, t, dur, 0.06);
        }
      }
    }

    scheduleTitle(step, t) {
      const s = step % 64;
      // 长音铺底 + 稀疏箫/琵琶
      if (s % 32 === 0) {
        this.pad([45, 52, 57, 64], t, 8.5, 0.12);
        this.gong(t, 0.22);
      }
      if (s === 8 || s === 40) this.erhu(69, t, 1.3, 0.11);
      if (s === 12 || s === 44) this.erhu(72, t, 1.0, 0.1);
      if (s === 20 || s === 52) this.erhu(76, t, 1.6, 0.12);
      if (s === 28 || s === 60) this.erhu(74, t, 0.9, 0.1);
      if (s === 32) this.erhu(64, t, 1.6, 0.11);
      if (s % 4 === 0) this.pluck([57, 64, 69, 72, 76, 72, 69, 64][(s / 4) % 8], t, 0.55, 0.08, 0.8);
      if (s === 0 || s === 32) this.drum(t, 0.35, 0.7, true);
    }

    scheduleEnd(step, t, mode) {
      const s = step % 64;
      if (mode === 'victory') {
        if (s === 0) this.gong(t, 0.4);
        const arp = [[0, 57], [4, 60], [8, 62], [12, 64], [16, 69], [24, 76], [32, 81]];
        for (const [as, am] of arp) if (s === as) { this.pluck(am, t, 0.7, 0.24, 1.2); this.bell(am + 12, t, 0.12); }
        if (s === 0) { this.pad([45, 52, 57, 64, 69], t, 6.5, 0.1); this.erhu(69, t + 0.1, 2.4, 0.13); this.erhu(76, t + 2.5, 2.8, 0.12); }
      } else {
        if (s === 0) { this.gong(t, 0.36); this.pad([45, 52, 57, 60], t, 7, 0.1); }
        const mel = [[0, 69, 2.2], [24, 67, 1.6], [40, 64, 1.6], [56, 62, 2.8]];
        for (const [ms, mm, md] of mel) if (s === ms) this.erhu(mm, t, md, 0.14);
      }
    }

    /* ---------------- 乐器 ---------------- */
    env(g, t, a, d, peak, sustain = 0.0001, hold = 0) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
      if (hold > 0) {
        g.gain.setValueAtTime(Math.max(peak, 0.0002), t + a + hold);
      }
      g.gain.exponentialRampToValueAtTime(Math.max(sustain, 0.0001), t + a + hold + d);
    }

    noise(t, dur, freq, q, gain, type = 'bandpass', dest = null, sweepTo = null) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.setValueAtTime(freq, t);
      if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), t + dur);
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + Math.min(0.012, dur * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(dest || this.sfxBus);
      src.start(t, Math.random() * 1.5);
      src.stop(t + dur + 0.03);
    }

    drum(t, vel = 0.8, pitch = 1, big = false) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(150 * pitch, t);
      o.frequency.exponentialRampToValueAtTime(43 * pitch, t + (big ? 0.24 : 0.14));
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.75 * vel, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (big ? 0.52 : 0.3));
      o.connect(g); g.connect(this.musicBus);
      o.start(t); o.stop(t + 0.6);
      this.noise(t, big ? 0.16 : 0.08, 520, 0.7, 0.24 * vel, 'lowpass', this.musicBus);
      if (big) {
        const o2 = ctx.createOscillator();
        o2.type = 'triangle';
        o2.frequency.setValueAtTime(82, t);
        o2.frequency.exponentialRampToValueAtTime(32, t + 0.35);
        const g2 = ctx.createGain();
        g2.gain.setValueAtTime(0.0001, t);
        g2.gain.exponentialRampToValueAtTime(0.5 * vel, t + 0.01);
        g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
        o2.connect(g2); g2.connect(this.musicBus);
        o2.start(t); o2.stop(t + 0.65);
      }
    }

    rim(t, vel = 0.35) {
      this.noise(t, 0.035, 2300, 2.2, 0.24 * vel, 'bandpass', this.musicBus);
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      o.type = 'square';
      o.frequency.setValueAtTime(760, t);
      const g = this.ctx.createGain();
      this.env(g, t, 0.002, 0.045, 0.07 * vel);
      o.connect(g); g.connect(this.musicBus);
      o.start(t); o.stop(t + 0.07);
    }

    gong(t, vel = 0.4) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      const partials = [[82, 0.9], [123.5, 0.55], [171, 0.4], [238, 0.28], [327, 0.18], [466, 0.1]];
      for (const [freq, amp] of partials) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq * 1.006, t);
        o.frequency.exponentialRampToValueAtTime(freq, t + 0.35);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.36 * vel * amp, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
        o.connect(g); g.connect(this.musicBus);
        o.start(t); o.stop(t + 2.5);
      }
      this.noise(t, 0.5, 600, 0.6, 0.16 * vel, 'lowpass', this.musicBus, 180);
    }

    bass(midi, t, dur, vel = 0.7) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = mtof(midi);
      const o2 = ctx.createOscillator();
      o2.type = 'sawtooth';
      o2.frequency.value = mtof(midi);
      o2.detune.value = -6;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(260, t);
      f.frequency.exponentialRampToValueAtTime(110, t + dur);
      f.Q.value = 1.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.34 * vel, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(f); o2.connect(f); f.connect(g); g.connect(this.musicBus);
      o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
    }

    pluck(midi, t, dur = 0.35, vel = 0.16, bright = 1) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(mtof(midi) * 1.008, t);
      o.frequency.exponentialRampToValueAtTime(mtof(midi), t + 0.035);
      const o2 = ctx.createOscillator();
      o2.type = 'triangle';
      o2.frequency.value = mtof(midi) * 2.003;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(2700 * bright, t);
      f.frequency.exponentialRampToValueAtTime(700, t + dur);
      f.Q.value = 1.1;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vel, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      const g2 = ctx.createGain();
      g2.gain.value = 0.25;
      o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(this.musicBus);
      if (this.delay) g.connect(this.delay);
      o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
      this.noise(t, 0.03, 4200 * bright, 1.2, vel * 0.35, 'bandpass', this.musicBus);
    }

    erhu(midi, t, dur, vel = 0.14) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      const freq = mtof(midi);
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(freq * 0.985, t);
      o.frequency.exponentialRampToValueAtTime(freq, t + 0.085);
      const o2 = ctx.createOscillator();
      o2.type = 'sawtooth';
      o2.frequency.setValueAtTime(freq * 1.004, t);
      o2.frequency.exponentialRampToValueAtTime(freq, t + 0.085);
      o2.detune.value = 7;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1750;
      f.Q.value = 2.4;
      const f2 = ctx.createBiquadFilter();
      f2.type = 'peaking';
      f2.frequency.value = 900;
      f2.gain.value = 5;
      f2.Q.value = 1;
      const g = ctx.createGain();
      const a = 0.075, rel = 0.16;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vel, t + a);
      g.gain.setValueAtTime(vel * 0.86, t + Math.max(a + 0.01, dur - rel));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
      // 颤音
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.4;
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(freq * 0.008, t + Math.min(dur, 0.4));
      lfo.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency);
      o.connect(f); o2.connect(f); f.connect(f2); f2.connect(g); g.connect(this.musicBus);
      if (this.delay) g.connect(this.delay);
      o.start(t); o2.start(t); lfo.start(t);
      const end = t + dur + 0.2;
      o.stop(end); o2.stop(end); lfo.stop(end);
    }

    pad(midis, t, dur, vel = 0.1) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      for (const m of midis) {
        const o = ctx.createOscillator();
        o.type = m < 50 ? 'triangle' : 'sine';
        o.frequency.value = mtof(m);
        o.detune.value = (Math.random() - 0.5) * 8;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(vel * (m < 50 ? 0.85 : 0.5), t + 1.6);
        g.gain.setValueAtTime(vel * (m < 50 ? 0.85 : 0.5), t + dur - 1.8);
        g.gain.linearRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(this.musicBus);
        o.start(t); o.stop(t + dur + 0.1);
      }
    }

    bell(midi, t, vel = 0.15) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      for (const [mult, amp] of [[1, 1], [2.01, 0.32], [2.76, 0.18]]) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = mtof(midi) * mult;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vel * amp, t + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
        o.connect(g); g.connect(this.sfxBus);
        o.start(t); o.stop(t + 1.4);
      }
    }

    /* ---------------- 音效 ---------------- */
    sfx(name, opt = {}) {
      if (!this.init()) return;
      this.resume();
      const ctx = this.ctx, t = ctx.currentTime + 0.005;
      const vol = opt.vol === undefined ? 1 : opt.vol;
      const tone = (type, f0, f1, dur, gain, delay = 0) => {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.setValueAtTime(f0, t + delay);
        if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + delay + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t + delay);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * vol), t + delay + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + delay + dur);
        o.connect(g); g.connect(this.sfxBus);
        o.start(t + delay); o.stop(t + delay + dur + 0.04);
      };
      switch (name) {
        case 'slash':
          this.noise(t, 0.16, 1400, 1.3, 0.38 * vol, 'bandpass', this.sfxBus, 3600);
          this.noise(t + 0.02, 0.1, 5200, 0.8, 0.12 * vol, 'highpass');
          break;
        case 'slashHeavy':
          this.noise(t, 0.28, 500, 1.1, 0.5 * vol, 'bandpass', this.sfxBus, 1900);
          tone('sine', 110, 48, 0.22, 0.25);
          break;
        case 'bossSlash':
          this.noise(t, 0.2, 700, 1.2, 0.42 * vol, 'bandpass', this.sfxBus, 2400);
          tone('sawtooth', 180, 70, 0.16, 0.08);
          break;
        case 'hit':
          this.noise(t, 0.1, 1500, 0.9, 0.5 * vol, 'bandpass', this.sfxBus, 500);
          tone('sine', 170, 55, 0.15, 0.42);
          tone('triangle', 420, 180, 0.06, 0.18);
          break;
        case 'hitHeavy':
          this.noise(t, 0.2, 900, 0.8, 0.65 * vol, 'lowpass', this.sfxBus, 200);
          tone('sine', 140, 38, 0.3, 0.65);
          tone('triangle', 90, 42, 0.36, 0.4);
          break;
        case 'parry':
          // 清亮金属交击
          for (const [f, d, g] of [[1180, 0.5, 0.32], [1760, 0.42, 0.26], [2637, 0.32, 0.2], [3520, 0.24, 0.14], [4698, 0.18, 0.08]]) {
            tone('sine', f, f * 0.992, d, g);
            tone('triangle', f * 1.004, f * 0.99, d * 0.6, g * 0.35);
          }
          this.noise(t, 0.06, 5200, 0.7, 0.5 * vol, 'highpass');
          tone('sine', 130, 50, 0.2, 0.45);
          break;
        case 'guard':
          this.noise(t, 0.08, 900, 1.4, 0.36 * vol, 'bandpass');
          tone('square', 260, 140, 0.09, 0.12);
          tone('sine', 120, 60, 0.12, 0.25);
          break;
        case 'guardBreak':
          this.noise(t, 0.24, 700, 0.8, 0.5 * vol, 'lowpass', this.sfxBus, 200);
          tone('sawtooth', 240, 60, 0.22, 0.2);
          break;
        case 'dodge':
          this.noise(t, 0.2, 650, 1.0, 0.28 * vol, 'bandpass', this.sfxBus, 3200);
          break;
        case 'dodgePerfect':
          this.noise(t, 0.26, 500, 1.0, 0.32 * vol, 'bandpass', this.sfxBus, 3600);
          tone('sine', 1318.5, 1318.5, 0.35, 0.12, 0.04);
          tone('sine', 1760, 1760, 0.4, 0.1, 0.09);
          break;
        case 'feather':
          tone('sine', 1046.5, 1046.5, 0.25, 0.16);
          tone('sine', 1568, 1568, 0.32, 0.13, 0.06);
          this.noise(t, 0.16, 6500, 1.2, 0.08, 'bandpass', this.sfxBus, 9000);
          break;
        case 'heal':
          tone('sine', 260, 130, 0.16, 0.2);
          tone('sine', 190, 100, 0.18, 0.18, 0.16);
          tone('sine', 880, 1320, 0.5, 0.1, 0.28);
          tone('sine', 1320, 1760, 0.5, 0.07, 0.34);
          break;
        case 'skill':
          this.noise(t, 0.22, 900, 1.0, 0.45 * vol, 'bandpass', this.sfxBus, 4800);
          tone('sawtooth', 420, 1100, 0.18, 0.08);
          this.noise(t + 0.22, 0.26, 600, 1.0, 0.5 * vol, 'bandpass', this.sfxBus, 3800);
          tone('sine', 900, 220, 0.3, 0.14, 0.24);
          break;
        case 'skillReady':
          tone('sine', 660, 990, 0.18, 0.12);
          break;
        case 'bossDash':
          this.noise(t, 0.3, 380, 1.0, 0.55 * vol, 'bandpass', this.sfxBus, 2800);
          tone('sawtooth', 140, 70, 0.24, 0.12);
          break;
        case 'slam':
          this.noise(t, 0.4, 420, 0.7, 0.75 * vol, 'lowpass', this.sfxBus, 120);
          tone('sine', 120, 30, 0.5, 0.8);
          tone('triangle', 70, 28, 0.55, 0.5);
          break;
        case 'wave':
          this.noise(t, 0.35, 800, 1.4, 0.36 * vol, 'bandpass', this.sfxBus, 3000);
          tone('sine', 620, 260, 0.3, 0.14);
          break;
        case 'rain':
          this.noise(t, 0.16, 1600, 2.0, 0.25 * vol, 'bandpass', this.sfxBus, 5200);
          tone('sine', 2400, 900, 0.14, 0.12);
          break;
        case 'rainHit':
          this.noise(t, 0.18, 1200, 0.8, 0.42 * vol, 'bandpass', this.sfxBus, 300);
          tone('sine', 150, 55, 0.2, 0.4);
          break;
        case 'phase':
          this.gong(t, 0.9);
          this.noise(t, 1.2, 200, 0.7, 0.55 * vol, 'bandpass', this.sfxBus, 3200);
          tone('sine', 70, 34, 1.3, 0.8);
          tone('sawtooth', 220, 440, 0.8, 0.1);
          this.bell(81, t + 0.15, 0.25);
          break;
        case 'execute':
          this.drum(t, 1.0, 0.7, true);
          this.noise(t, 0.55, 2600, 0.9, 0.65 * vol, 'bandpass', this.sfxBus, 300);
          tone('sine', 95, 30, 0.7, 0.8);
          this.noise(t + 0.04, 0.25, 5200, 0.8, 0.3, 'highpass');
          this.bell(69, t + 0.1, 0.2);
          break;
        case 'hurt':
          this.noise(t, 0.14, 800, 0.9, 0.45 * vol, 'bandpass');
          tone('sawtooth', 210, 90, 0.2, 0.18);
          tone('sine', 130, 55, 0.22, 0.4);
          break;
        case 'death':
          this.gong(t, 0.85);
          tone('sine', 80, 30, 1.6, 0.7);
          this.noise(t, 1.2, 300, 0.7, 0.4 * vol, 'lowpass', this.sfxBus, 90);
          break;
        case 'ui':
          tone('sine', 720, 880, 0.08, 0.1);
          break;
        case 'start':
          this.gong(t, 0.55);
          this.noise(t, 0.7, 500, 0.8, 0.35 * vol, 'bandpass', this.sfxBus, 2600);
          tone('sine', 70, 36, 0.8, 0.5);
          break;
        case 'postureBreak':
          tone('sine', 180, 50, 0.35, 0.55);
          this.noise(t, 0.25, 2000, 0.8, 0.4 * vol, 'bandpass', this.sfxBus, 400);
          break;
        case 'deny':
          tone('square', 190, 150, 0.12, 0.07);
          break;
        case 'reflect':
          for (const [f, d, g] of [[1480, 0.4, 0.25], [2220, 0.3, 0.18], [3330, 0.22, 0.1]]) tone('sine', f, f * 0.99, d, g);
          this.noise(t, 0.05, 5000, 0.8, 0.35, 'highpass');
          break;
        case 'pipa':
          // 琵琶轮指：短促明亮的拨弦
          for (const [d2, f, g] of [[0, 659.25, 0.16], [0.11, 783.99, 0.14], [0.22, 880, 0.15], [0.33, 987.77, 0.13], [0.46, 880, 0.12], [0.6, 783.99, 0.11]]) {
            tone('triangle', f, f * 0.995, 0.55, g, d2);
            tone('sawtooth', f * 2, f * 2, 0.22, g * 0.28, d2);
            this.noise(t + d2, 0.03, 4600, 1.4, 0.12 * vol, 'bandpass');
          }
          break;
        case 'pipaNote':
          tone('triangle', 880, 876, 0.45, 0.1);
          tone('sawtooth', 1760, 1755, 0.18, 0.03);
          this.noise(t, 0.025, 4800, 1.4, 0.05 * vol, 'bandpass');
          break;
        case 'summon':
          for (const [d2, f, g] of [[0, 523.25, 0.14], [0.08, 659.25, 0.13], [0.16, 783.99, 0.12], [0.26, 1046.5, 0.11]]) {
            tone('sine', f, f, 0.5, g, d2);
            tone('triangle', f * 1.5, f * 1.5, 0.3, g * 0.3, d2);
          }
          this.noise(t, 0.4, 3000, 0.8, 0.1 * vol, 'bandpass', this.sfxBus, 6000);
          break;
        case 'fireball':
          this.noise(t, 0.34, 900, 1.1, 0.42 * vol, 'bandpass', this.sfxBus, 260);
          tone('sawtooth', 320, 90, 0.3, 0.16);
          tone('sine', 190, 70, 0.26, 0.34);
          break;
        case 'blocked':
          tone('sine', 1320, 1100, 0.1, 0.1);
          tone('sine', 1760, 1500, 0.08, 0.07);
          this.noise(t, 0.05, 3800, 1.2, 0.14 * vol, 'bandpass');
          break;
        case 'berserkShout':
          // 红岚大叫「找死」
          this.gong(t, 0.7);
          tone('sawtooth', 260, 70, 0.55, 0.3);
          tone('sawtooth', 520, 140, 0.45, 0.16, 0.04);
          this.noise(t, 0.6, 900, 0.8, 0.55 * vol, 'bandpass', this.sfxBus, 180);
          this.noise(t + 0.05, 0.4, 2600, 1.0, 0.3 * vol, 'bandpass', this.sfxBus, 500);
          tone('sine', 90, 34, 0.9, 0.65);
          break;
        case 'berserk':
          // 红岚暴走：低沉咆哮 + 翅膀扑击 + 弦音爆裂
          this.gong(t, 0.95);
          tone('sawtooth', 180, 42, 1.1, 0.28);
          tone('sawtooth', 90, 30, 1.4, 0.3);
          tone('triangle', 420, 120, 0.8, 0.14);
          this.noise(t, 0.9, 600, 0.7, 0.55 * vol, 'bandpass', this.sfxBus, 120);
          this.noise(t + 0.06, 0.5, 2400, 1.0, 0.3 * vol, 'bandpass', this.sfxBus, 600);
          tone('sine', 70, 34, 1.5, 0.7);
          break;
        case 'wingFlap':
          this.noise(t, 0.22, 380, 0.9, 0.5 * vol, 'lowpass', this.sfxBus, 140);
          this.noise(t + 0.16, 0.26, 520, 0.9, 0.42 * vol, 'lowpass', this.sfxBus, 180);
          tone('sine', 120, 60, 0.18, 0.22);
          break;
        case 'tornado':
          this.noise(t, 0.9, 420, 1.6, 0.34 * vol, 'bandpass', this.sfxBus, 900);
          tone('sawtooth', 140, 260, 0.6, 0.08);
          tone('sine', 90, 150, 0.7, 0.12);
          break;
        case 'yuxiaDown':
          tone('sine', 880, 520, 0.35, 0.16);
          tone('triangle', 1320, 660, 0.5, 0.12, 0.04);
          this.noise(t, 0.18, 1800, 0.9, 0.3 * vol, 'bandpass', this.sfxBus, 300);
          tone('sine', 120, 55, 0.22, 0.4);
          break;
        case 'summonPop':
          for (const [d2, f, g] of [[0, 1318.5, 0.12], [0.05, 987.77, 0.1], [0.1, 659.25, 0.09]]) tone('sine', f, f * 0.85, 0.3, g, d2);
          this.noise(t, 0.22, 3200, 0.8, 0.14 * vol, 'bandpass', this.sfxBus, 5200);
          break;
        default:
          break;
      }
    }

    // 可选：加载外部音乐文件（标题循环 LOOP_START~LOOP_SPLIT，战斗循环 LOOP_SPLIT~结尾）
    tryExternal(url) {
      return new Promise((resolve) => {
        let settled = false;
        const finish = (ok) => { if (settled) return; settled = true; clearTimeout(timer); resolve(ok); };
        const timer = setTimeout(() => finish(false), 15000);
        const a = new Audio(url);
        a.loop = false;
        a.preload = 'auto';
        a.volume = 0.6;
        a.addEventListener('ended', () => this.onExternalEnded());
        a.addEventListener('canplaythrough', () => { this.external = a; finish(true); }, { once: true });
        a.addEventListener('error', () => finish(false), { once: true });
        a.load();
      });
    }

    // 可选：加载单个结算音乐（assets/victory.mp3 或 assets/failure.mp3）
    tryEndMusicOne(mode, url, v) {
      const q = v ? ('?v=' + encodeURIComponent(v)) : '';
      return new Promise((resolve) => {
        let settled = false;
        const finish = (ok) => { if (settled) return; settled = true; clearTimeout(timer); resolve(ok); };
        const timer = setTimeout(() => finish(false), 15000);
        const a = new Audio(url + q);
        a.loop = true;
        a.preload = 'auto';
        a.volume = 0.6;
        a.addEventListener('canplaythrough', () => { this.endAudio[mode] = a; finish(true); }, { once: true });
        a.addEventListener('error', () => finish(false), { once: true });
        a.load();
      });
    }

    // 可选：预加载结算音乐 assets/victory.mp3、assets/failure.mp3（不存在则保持静音）
    tryEndMusic(v) {
      return Promise.all([
        this.tryEndMusicOne('victory', 'assets/victory.mp3', v),
        this.tryEndMusicOne('defeat', 'assets/failure.mp3', v),
      ]);
    }
  }

  MW.AudioEngine = AudioEngine;
})();
