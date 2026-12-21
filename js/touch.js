/* ============================================================
 * touch.js : 移动端虚拟摇杆 + 虚拟按键（U I O J K L）
 *   - 仅在检测到触屏设备时启用（可用 URL 参数 ?touch=1 / ?touch=0 强制）
 *   - 摇杆：左下角，模拟 WASD 方向输入（支持力度，轻推慢走）
 *   - 按键：右下角两排，上排 U I O，下排 J K L，对应原有键位
 *   - 同时提供触屏用的「暂停」按钮与点击跳过开场字幕
 * ============================================================ */
(function () {
  'use strict';
  const MW = window.MW;

  function setupTouchControls(game) {
    if (!MW.IS_TOUCH) return false;
    const stage = document.getElementById('stage');
    const controls = document.getElementById('touchControls');
    if (!stage || !controls) return false;

    stage.classList.add('touch-mode');
    controls.removeAttribute('aria-hidden');

    const input = game.input;
    const joyZone = document.getElementById('joyZone');
    const joyBase = document.getElementById('joyBase');
    const joyKnob = document.getElementById('joyKnob');
    const buttons = Array.from(controls.querySelectorAll('.tbtn'));

    /* ---------------- 虚拟摇杆 ---------------- */
    const JOY_DEAD = 0.14; // 死区
    let joyId = null;
    let joyCx = 0, joyCy = 0, joyR = 1;

    function joyStart(e) {
      if (joyId !== null) return;
      const rect = joyBase.getBoundingClientRect();
      joyCx = rect.left + rect.width / 2;
      joyCy = rect.top + rect.height / 2;
      joyR = Math.max(24, rect.width * 0.46);
      joyId = e.pointerId;
      try { joyZone.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      joyMove(e);
      e.preventDefault();
    }
    function joyMove(e) {
      if (e.pointerId !== joyId) return;
      let dx = e.clientX - joyCx, dy = e.clientY - joyCy;
      const d = Math.hypot(dx, dy);
      if (d > joyR) { dx = (dx / d) * joyR; dy = (dy / d) * joyR; }
      const kx = dx / joyR, ky = dy / joyR;
      const mag = Math.hypot(kx, ky);
      if (mag < JOY_DEAD) input.setVirtualAxis(0, 0);
      else input.setVirtualAxis(kx, ky);
      if (joyKnob) joyKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      e.preventDefault();
    }
    function joyEnd(e) {
      if (e.pointerId !== joyId) return;
      joyId = null;
      input.setVirtualAxis(0, 0);
      if (joyKnob) joyKnob.style.transform = 'translate(0px, 0px)';
      try { joyZone.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    }
    if (joyZone) {
      joyZone.addEventListener('pointerdown', joyStart);
      joyZone.addEventListener('pointermove', joyMove);
      joyZone.addEventListener('pointerup', joyEnd);
      joyZone.addEventListener('pointercancel', joyEnd);
      joyZone.addEventListener('lostpointercapture', joyEnd);
      joyZone.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    /* ---------------- 虚拟按键 U I O J K L ---------------- */
    const active = new Map(); // pointerId -> key
    function keyStillHeld(key) {
      for (const k of active.values()) if (k === key) return true;
      return false;
    }
    function pressBtn(btn, key, pointerId) {
      active.set(pointerId, key);
      btn.classList.add('pressed');
      input.pressVirtual(key);
    }
    function releasePointer(pointerId) {
      const key = active.get(pointerId);
      if (!key) return;
      active.delete(pointerId);
      if (!keyStillHeld(key)) {
        input.releaseVirtual(key);
        const btn = buttons.find((b) => b.dataset.key === key);
        if (btn) btn.classList.remove('pressed');
      }
    }
    for (const btn of buttons) {
      const key = btn.dataset.key;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        pressBtn(btn, key, e.pointerId);
      });
      btn.addEventListener('pointerup', (e) => { e.preventDefault(); releasePointer(e.pointerId); });
      btn.addEventListener('pointercancel', (e) => releasePointer(e.pointerId));
      btn.addEventListener('lostpointercapture', (e) => releasePointer(e.pointerId));
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    controls.addEventListener('contextmenu', (e) => e.preventDefault());

    /* ---------------- 触屏暂停按钮 ---------------- */
    const pauseBtn = document.getElementById('pauseBtn');
    if (pauseBtn) {
      pauseBtn.classList.remove('hidden');
      pauseBtn.addEventListener('click', (e) => {
        e.preventDefault();
        game.audio.resume();
        game.togglePause();
        if (pauseBtn.blur) pauseBtn.blur();
      });
    }

    /* ---------------- 触屏点击跳过开场字幕 ---------------- */
    stage.addEventListener('pointerdown', (e) => {
      if (e.target && e.target.closest && e.target.closest('button')) return;
      if (game.mode === 'playing' && game.introActive && game.introT > 0.3) {
        game.boss.skipIntro();
        game.introCardHidden = true;
        game.hideOverlay('intro');
      }
    }, { passive: true });

    /* ---------------- 失焦 / 切后台时清理虚拟输入 ---------------- */
    const clearAll = () => {
      joyId = null;
      active.clear();
      for (const b of buttons) b.classList.remove('pressed');
      if (joyKnob) joyKnob.style.transform = 'translate(0px, 0px)';
      input.clearVirtual();
    };
    window.addEventListener('blur', clearAll);
    document.addEventListener('visibilitychange', () => { if (document.hidden) clearAll(); });

    return true;
  }

  MW.setupTouchControls = setupTouchControls;
})();
