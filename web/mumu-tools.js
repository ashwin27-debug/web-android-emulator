/* MuMu-style Multi-Instance, Keymapping, Macro Recorder, and Display Tuner for CloudDroid. */
(function () {
  const STORE_KEY = 'clouddroid_mumu_v2';

  const PRESETS = {
    ig: [
      { key: 'ArrowDown', label: '↓', x: 50, y: 74, type: 'swipe', x2: 50, y2: 24, dur: 220 },
      { key: 'j', label: 'J', x: 50, y: 66, type: 'swipe', x2: 50, y2: 22, dur: 220 },
      { key: 'ArrowUp', label: '↑', x: 50, y: 26, type: 'swipe', x2: 50, y2: 76, dur: 220 },
      { key: 'k', label: 'K', x: 50, y: 34, type: 'swipe', x2: 50, y2: 78, dur: 220 },
      { key: ' ', label: 'Space', x: 50, y: 50, type: 'tap' },
      { key: 'l', label: 'L ♥', x: 50, y: 44, type: 'doubletap' },
    ],
    game: [
      { key: 'w', label: 'W', x: 20, y: 64, type: 'tap' },
      { key: 'a', label: 'A', x: 11, y: 75, type: 'tap' },
      { key: 's', label: 'S', x: 20, y: 86, type: 'tap' },
      { key: 'd', label: 'D', x: 29, y: 75, type: 'tap' },
      { key: ' ', label: 'Space', x: 78, y: 80, type: 'tap' },
      { key: 'j', label: 'J', x: 85, y: 64, type: 'tap' },
      { key: 'k', label: 'K', x: 72, y: 62, type: 'tap' },
    ],
  };

  function defaultInstance(idx) {
    return {
      id: `inst-${Date.now()}-${idx}`,
      name: `Android-${idx}`,
      mode: 'game',
      width: 1280,
      height: 720,
      dpi: 240,
      fps: 15,
      keymaps: [],
      macro: [],
    };
  }

  class MuMuTools {
    constructor(hooks) {
      this.hooks = hooks; // { sendTap, sendSwipe, ripple, applyDisplay, setFps, setMode, toast, isConnected, isPreview }
      this.data = this.load();
      this.kmVisible = false;
      this.kmEditing = false;
      this.pendingSpot = null;
      this.macroRec = false;
      this.macroLastT = 0;
      this.macroTimer = null;
      this.macroLoop = false;
      this.macroPlaying = false;
      this.bindUI();
      this.renderInstances();
      this.renderKeymaps();
      this.updateMacroInfo();
      this.syncActiveSettings();
    }

    load() {
      try {
        const parsed = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
        if (parsed && Array.isArray(parsed.instances) && parsed.instances.length) return parsed;
      } catch {}
      const first = defaultInstance(1);
      return { activeId: first.id, instances: [first] };
    }

    save() {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(this.data)); } catch {}
    }

    get active() {
      return this.data.instances.find((i) => i.id === this.data.activeId) || this.data.instances[0];
    }

    // ---- Multi-Instance ----
    renderInstances() {
      const wrap = document.getElementById('instance-tabs');
      if (!wrap) return;
      wrap.innerHTML = '';
      for (const inst of this.data.instances) {
        const btn = document.createElement('button');
        btn.className = `inst-tab ${inst.id === this.active.id ? 'active' : ''}`;
        btn.innerHTML = `<span>${inst.name}</span>${this.data.instances.length > 1 ? '<span class="inst-x" title="Close instance">×</span>' : ''}`;
        btn.addEventListener('click', (e) => {
          if (e.target.classList.contains('inst-x')) {
            e.stopPropagation();
            this.removeInstance(inst.id);
            return;
          }
          this.switchInstance(inst.id);
        });
        wrap.appendChild(btn);
      }
    }

    addInstance() {
      if (this.data.instances.length >= 4) {
        this.hooks.toast('Free tier keeps up to 4 instances open in tabs', 'warn');
        return;
      }
      const nextNum = this.data.instances.length + 1;
      const inst = defaultInstance(nextNum);
      this.data.instances.push(inst);
      this.data.activeId = inst.id;
      this.save();
      this.renderInstances();
      this.syncActiveSettings();
      this.renderKeymaps();
      this.updateMacroInfo();
      this.hooks.toast(`Created ${inst.name} (tip: assign separate ADB serials in Connect)`, 'ok');
    }

    removeInstance(id) {
      if (this.data.instances.length <= 1) return;
      this.data.instances = this.data.instances.filter((i) => i.id !== id);
      if (this.data.activeId === id) this.data.activeId = this.data.instances[0].id;
      this.save();
      this.renderInstances();
      this.syncActiveSettings();
      this.renderKeymaps();
      this.updateMacroInfo();
    }

    switchInstance(id) {
      this.stopMacro();
      this.data.activeId = id;
      this.save();
      this.renderInstances();
      this.syncActiveSettings();
      this.renderKeymaps();
      this.updateMacroInfo();
      this.hooks.toast(`Switched to ${this.active.name}`, 'info');
    }

    syncActiveSettings() {
      const a = this.active;
      this.hooks.setMode(a.mode, a.width, a.height, a.dpi);
      this.hooks.setFps(a.fps);
      const resLabel = document.getElementById('res-label');
      if (resLabel) resLabel.textContent = `${a.width}×${a.height} · ${a.dpi}dpi`;
      const bp = document.getElementById('btn-mode-phone'), bg = document.getElementById('btn-mode-game');
      if (bp) bp.className = `btn btn-xs ${a.mode === 'phone' ? 'btn-emerald' : 'btn-ghost'}`;
      if (bg) bg.className = `btn btn-xs ${a.mode === 'game' ? 'btn-emerald' : 'btn-ghost'}`;
    }

    setOrientationMode(mode) {
      const a = this.active;
      a.mode = mode;
      if (mode === 'game' && a.width < a.height) {
        [a.width, a.height] = [a.height, a.width];
      } else if (mode === 'phone' && a.width > a.height) {
        [a.width, a.height] = [a.height, a.width];
      }
      this.save();
      this.syncActiveSettings();
      this.hooks.applyDisplay(a.width, a.height, a.dpi);
      this.hooks.toast(mode === 'game' ? 'Game mode (16:9 landscape)' : 'Phone mode (9:16 — Instagram ready)', 'ok');
    }

    // ---- Keymapping ----
    toggleKeymapBar(force) {
      const bar = document.getElementById('keymap-bar');
      const next = typeof force === 'boolean' ? force : bar.hidden;
      bar.hidden = !next;
      this.kmVisible = next;
      if (!next) this.setEditing(false);
      document.getElementById('btn-toggle-keymap')?.classList.toggle('active', next);
      document.getElementById('keymap-layer').hidden = !next || (!this.kmEditing && !this.active.keymaps.length);
      this.renderKeymaps();
    }

    setEditing(on) {
      this.kmEditing = on;
      const layer = document.getElementById('keymap-layer');
      layer.classList.toggle('editing', on);
      layer.hidden = !this.kmVisible || (!on && !this.active.keymaps.length);
      const editBtn = document.getElementById('btn-km-edit');
      if (editBtn) editBtn.textContent = on ? 'Done Editing' : 'Edit Keys';
      const hint = document.getElementById('km-hint');
      if (hint) hint.textContent = on ? 'Click screen to add key · click badge to delete' : `${this.active.keymaps.length} keys active`;
    }

    renderKeymaps() {
      const layer = document.getElementById('keymap-layer');
      if (!layer) return;
      layer.innerHTML = '';
      this.active.keymaps.forEach((km, idx) => {
        const el = document.createElement('div');
        el.className = `km-badge ${km.type === 'swipe' ? 'swipe' : ''}`;
        el.dataset.idx = String(idx);
        el.style.left = `${km.x}%`;
        el.style.top = `${km.y}%`;
        el.textContent = km.label || km.key.toUpperCase();
        el.title = km.type === 'swipe' ? `${km.label} (swipe)` : `${km.label} (tap)`;
        el.addEventListener('click', (e) => {
          if (!this.kmEditing) return;
          e.stopPropagation();
          this.active.keymaps.splice(idx, 1);
          this.save();
          this.renderKeymaps();
        });
        layer.appendChild(el);
      });
      layer.hidden = !this.kmVisible || (!this.kmEditing && !this.active.keymaps.length);
      const hint = document.getElementById('km-hint');
      if (hint && !this.kmEditing) hint.textContent = `${this.active.keymaps.length} keys active`;
    }

    handleGlobalKey(ev) {
      const tag = ev.target?.tagName;
      if (this.pendingSpot) {
        ev.preventDefault();
        if (ev.key === 'Escape') { this.closeKeybindModal(); return true; }
        const label = ev.key === ' ' ? 'Space' : ev.key.replace('Arrow', '');
        this.active.keymaps.push({
          key: ev.key.length === 1 ? ev.key.toLowerCase() : ev.key,
          label,
          x: this.pendingSpot.x,
          y: this.pendingSpot.y,
          type: 'tap',
        });
        this.save();
        this.closeKeybindModal();
        this.renderKeymaps();
        this.hooks.toast(`Bound ${label}`, 'ok');
        return true;
      }
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || this.kmEditing) return false;
      if (!this.active.keymaps.length) return false;
      const matchKey = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
      const idx = this.active.keymaps.findIndex((k) => k.key === matchKey);
      if (idx === -1) return false;
      ev.preventDefault();
      const km = this.active.keymaps[idx];
      this.fireKeymap(km, idx);
      return true;
    }

    fireKeymap(km, idx) {
      const badge = document.querySelector(`.km-badge[data-idx="${idx}"]`);
      if (badge) {
        badge.classList.add('fired');
        setTimeout(() => badge.classList.remove('fired'), 180);
      }
      if (km.type === 'swipe') {
        this.hooks.sendSwipePct(km.x, km.y, km.x2, km.y2, km.dur || 220);
      } else if (km.type === 'doubletap') {
        this.hooks.sendTapPct(km.x, km.y);
        setTimeout(() => this.hooks.sendTapPct(km.x, km.y), 110);
      } else {
        this.hooks.sendTapPct(km.x, km.y);
      }
    }

    closeKeybindModal() {
      this.pendingSpot = null;
      document.getElementById('keybind-modal').hidden = true;
    }

    // ---- Macro Recorder ----
    toggleMacroBar(force) {
      const bar = document.getElementById('macro-bar');
      const next = typeof force === 'boolean' ? force : bar.hidden;
      bar.hidden = !next;
      document.getElementById('btn-toggle-macro')?.classList.toggle('active', next);
    }

    startRecord() {
      this.stopMacro();
      this.active.macro = [];
      this.macroRec = true;
      this.macroLastT = performance.now();
      document.getElementById('btn-macro-rec').disabled = true;
      document.getElementById('btn-macro-stop').disabled = false;
      this.updateMacroInfo();
      this.hooks.toast('Recording taps & swipes on the phone…', 'warn');
    }

    recordTap(xPct, yPct) {
      if (!this.macroRec) return;
      const now = performance.now();
      this.active.macro.push({ type: 'tap', x: xPct, y: yPct, delay: Math.min(8000, Math.round(now - this.macroLastT)) });
      this.macroLastT = now;
      this.save();
      this.updateMacroInfo();
    }

    recordSwipe(x1Pct, y1Pct, x2Pct, y2Pct, dur) {
      if (!this.macroRec) return;
      const now = performance.now();
      this.active.macro.push({ type: 'swipe', x: x1Pct, y: y1Pct, x2: x2Pct, y2: y2Pct, dur, delay: Math.min(8000, Math.round(now - this.macroLastT)) });
      this.macroLastT = now;
      this.save();
      this.updateMacroInfo();
    }

    playMacro(loop = false) {
      const steps = this.active.macro;
      if (!steps.length) { this.hooks.toast('Macro is empty — click Record or Reels Scroll', 'warn'); return; }
      this.stopMacro();
      this.macroPlaying = true;
      this.macroLoop = loop;
      document.getElementById('btn-macro-stop').disabled = false;
      let i = 0;
      const runNext = () => {
        if (!this.macroPlaying) return;
        const s = steps[i];
        this.macroTimer = setTimeout(() => {
          if (!this.macroPlaying) return;
          if (s.type === 'swipe') this.hooks.sendSwipePct(s.x, s.y, s.x2, s.y2, s.dur || 240);
          else this.hooks.sendTapPct(s.x, s.y);
          i++;
          if (i >= steps.length) {
            if (this.macroLoop) { i = 0; runNext(); }
            else { this.stopMacro(); this.hooks.toast('Macro finished', 'ok'); }
          } else runNext();
        }, Math.max(120, s.delay || 350));
      };
      runNext();
    }

    stopMacro() {
      this.macroRec = false;
      this.macroPlaying = false;
      clearTimeout(this.macroTimer);
      this.macroTimer = null;
      const rec = document.getElementById('btn-macro-rec');
      const stop = document.getElementById('btn-macro-stop');
      if (rec) rec.disabled = false;
      if (stop) stop.disabled = true;
    }

    updateMacroInfo() {
      const el = document.getElementById('macro-info');
      if (!el) return;
      const steps = this.active.macro;
      const ms = steps.reduce((acc, s) => acc + (s.delay || 0), 0);
      el.textContent = `${steps.length} steps${ms ? ` · ${(ms / 1000).toFixed(1)}s` : ''}`;
    }

    // ---- Settings Modal ----
    openSettings() {
      const a = this.active;
      const modal = document.getElementById('settings-modal');
      const sel = document.getElementById('set-res');
      const dpi = document.getElementById('set-dpi');
      const fps = document.getElementById('set-fps');
      const key = `${a.width}x${a.height}`;
      if ([...sel.options].some((o) => o.value === key)) sel.value = key;
      dpi.value = String(a.dpi);
      fps.value = String(a.fps);
      document.getElementById('set-dpi-val').textContent = String(a.dpi);
      document.getElementById('set-fps-val').textContent = `${a.fps} fps`;
      modal.hidden = false;
    }

    bindUI() {
      document.getElementById('btn-add-instance')?.addEventListener('click', () => this.addInstance());
      document.getElementById('btn-mode-phone')?.addEventListener('click', () => this.setOrientationMode('phone'));
      document.getElementById('btn-mode-game')?.addEventListener('click', () => this.setOrientationMode('game'));
      document.getElementById('btn-toggle-keymap')?.addEventListener('click', () => this.toggleKeymapBar());
      document.getElementById('btn-km-close')?.addEventListener('click', () => this.toggleKeymapBar(false));
      document.getElementById('btn-km-edit')?.addEventListener('click', () => this.setEditing(!this.kmEditing));
      document.getElementById('btn-km-ig')?.addEventListener('click', () => {
        this.active.keymaps = PRESETS.ig.map((k) => ({ ...k }));
        this.save(); this.setEditing(false); this.renderKeymaps();
        this.hooks.toast('Loaded Instagram keys: ↓/J next · ↑/K prev · Space play · L like', 'ok');
      });
      document.getElementById('btn-km-game')?.addEventListener('click', () => {
        this.active.keymaps = PRESETS.game.map((k) => ({ ...k }));
        this.save(); this.setEditing(false); this.renderKeymaps();
        this.hooks.toast('Loaded WASD Game keymap', 'ok');
      });
      document.getElementById('btn-km-clear')?.addEventListener('click', () => {
        this.active.keymaps = []; this.save(); this.renderKeymaps();
      });
      document.getElementById('keymap-layer')?.addEventListener('click', (e) => {
        if (!this.kmEditing) return;
        const rect = e.currentTarget.getBoundingClientRect();
        this.pendingSpot = {
          x: Math.round(((e.clientX - rect.left) / rect.width) * 100),
          y: Math.round(((e.clientY - rect.top) / rect.height) * 100),
        };
        document.getElementById('kb-preview').textContent = 'Waiting for key…';
        document.getElementById('keybind-modal').hidden = false;
      });
      document.getElementById('btn-kb-cancel')?.addEventListener('click', () => this.closeKeybindModal());

      document.getElementById('btn-toggle-macro')?.addEventListener('click', () => this.toggleMacroBar());
      document.getElementById('btn-macro-close')?.addEventListener('click', () => { this.stopMacro(); this.toggleMacroBar(false); });
      document.getElementById('btn-macro-rec')?.addEventListener('click', () => this.startRecord());
      document.getElementById('btn-macro-stop')?.addEventListener('click', () => this.stopMacro());
      document.getElementById('btn-macro-play')?.addEventListener('click', () => this.playMacro(false));
      document.getElementById('btn-macro-loop')?.addEventListener('click', () => this.playMacro(true));
      document.getElementById('btn-macro-reels')?.addEventListener('click', () => {
        this.active.macro = [{ type: 'swipe', x: 50, y: 76, x2: 50, y2: 22, dur: 240, delay: 3500 }];
        this.save(); this.updateMacroInfo();
        this.hooks.toast('Loaded Reels auto-scroll macro (swipe up every 3.5s)', 'ok');
      });
      document.getElementById('btn-macro-clear')?.addEventListener('click', () => {
        this.stopMacro(); this.active.macro = []; this.save(); this.updateMacroInfo();
      });

      document.getElementById('btn-open-settings')?.addEventListener('click', () => this.openSettings());
      document.getElementById('btn-set-close')?.addEventListener('click', () => { document.getElementById('settings-modal').hidden = true; });
      document.getElementById('set-dpi')?.addEventListener('input', (e) => { document.getElementById('set-dpi-val').textContent = e.target.value; });
      document.getElementById('set-fps')?.addEventListener('input', (e) => { document.getElementById('set-fps-val').textContent = `${e.target.value} fps`; });
      document.querySelectorAll('[data-profile]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const p = btn.dataset.profile;
          if (p === 'lite') { document.getElementById('set-res').value = '540x960'; document.getElementById('set-dpi').value = '240'; document.getElementById('set-fps').value = '8'; }
          else if (p === 'ig') { document.getElementById('set-res').value = '720x1280'; document.getElementById('set-dpi').value = '320'; document.getElementById('set-fps').value = '12'; }
          else { document.getElementById('set-res').value = '1280x720'; document.getElementById('set-dpi').value = '240'; document.getElementById('set-fps').value = '15'; }
          document.getElementById('set-dpi-val').textContent = document.getElementById('set-dpi').value;
          document.getElementById('set-fps-val').textContent = `${document.getElementById('set-fps').value} fps`;
        });
      });
      document.getElementById('btn-set-apply')?.addEventListener('click', () => {
        const [w, h] = document.getElementById('set-res').value.split('x').map(Number);
        const dpi = Number(document.getElementById('set-dpi').value);
        const fps = Number(document.getElementById('set-fps').value);
        const a = this.active;
        a.width = w; a.height = h; a.dpi = dpi; a.fps = fps; a.mode = w > h ? 'game' : 'phone';
        this.save(); this.syncActiveSettings();
        this.hooks.applyDisplay(w, h, dpi);
        document.getElementById('settings-modal').hidden = true;
        this.hooks.toast(`Applied ${w}×${h} · ${dpi} dpi · ${fps} fps`, 'ok');
      });
      document.getElementById('btn-set-reset')?.addEventListener('click', () => {
        const a = this.active;
        a.width = 540; a.height = 960; a.dpi = 240; a.fps = 8; a.mode = 'phone';
        this.save(); this.syncActiveSettings();
        this.hooks.resetDisplay();
        document.getElementById('settings-modal').hidden = true;
        this.hooks.toast('Display reset to Lite 540×960', 'ok');
      });
      document.getElementById('btn-fullscreen')?.addEventListener('click', () => {
        const st = document.getElementById('stage');
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else st.requestFullscreen?.().catch(() => {});
      });

      window.addEventListener('keydown', (e) => this.handleGlobalKey(e));
    }
  }

  window.MuMuTools = MuMuTools;
})();