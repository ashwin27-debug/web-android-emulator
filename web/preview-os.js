/**
 * Honest local Interactive Preview Mode for CloudDroid.
 * Lets users test the phone frame, hardware buttons, orientation, touch ripples,
 * and inspector layout before connecting a real ADB Android backend.
 */
(function () {
  class PreviewOS {
    constructor(root, onLog) {
      this.root = root;
      this.onLog = onLog || (() => {});
      this.active = false;
      this.currentApp = null; // null = home, 'calc', 'notes', 'settings', 'about'
      this.history = [];
      this.screenOff = false;
      this.volume = 70;
      this.calcExpr = '0';
      this.noteText = 'Welcome to CloudDroid!\n\nConnect Oracle Always Free ARM64, GitHub Codespaces, or local PC + Cloudflare Tunnel for real Android APKs.';
      this.clockTimer = null;
      this.volTimer = null;
    }

    start() {
      this.active = true;
      this.screenOff = false;
      this.currentApp = null;
      this.history = [];
      this.root.hidden = false;
      this.render();
      if (this.clockTimer) clearInterval(this.clockTimer);
      this.clockTimer = setInterval(() => this.updateClock(), 15000);
      this.onLog('I', 'PreviewOS: Interactive Preview Mode started (no real ADB connected)');
    }

    stop() {
      this.active = false;
      this.root.hidden = true;
      this.root.innerHTML = '';
      if (this.clockTimer) {
        clearInterval(this.clockTimer);
        this.clockTimer = null;
      }
    }

    handleKey(key) {
      if (!this.active) return;
      const k = String(key).toUpperCase();
      this.onLog('D', `InputDispatcher: keyevent ${k}`);
      if (k === 'POWER') {
        this.screenOff = !this.screenOff;
        this.render();
        return;
      }
      if (k === 'WAKEUP') {
        this.screenOff = false;
        this.render();
        return;
      }
      if (this.screenOff) return;
      if (k === 'HOME') {
        this.history = [];
        this.currentApp = null;
        this.render();
      } else if (k === 'BACK' || k === 'ESCAPE') {
        this.currentApp = this.history.pop() || null;
        this.render();
      } else if (k === 'APP_SWITCH' || k === 'RECENTS') {
        this.openApp('recents');
      } else if (k === 'VOLUME_UP') {
        this.volume = Math.min(100, this.volume + 10);
        this.flashVolume();
      } else if (k === 'VOLUME_DOWN') {
        this.volume = Math.max(0, this.volume - 10);
        this.flashVolume();
      }
    }

    openApp(app) {
      if (this.currentApp !== app) {
        if (this.currentApp) this.history.push(this.currentApp);
        this.currentApp = app;
        this.onLog('I', `ActivityTaskManager: START u0 {cmp=com.clouddroid.preview/.${app}}`);
        this.render();
      }
    }

    flashVolume() {
      let toast = this.root.querySelector('.pv-vol-pill');
      if (!toast) {
        toast = document.createElement('div');
        toast.className = 'pv-vol-pill';
        toast.style.cssText = 'position:absolute;top:46px;left:50%;transform:translateX(-50%);background:rgba(15,23,42,0.92);border:1px solid rgba(255,255,255,0.18);padding:5px 12px;border-radius:99px;font-size:11px;z-index:20;';
        this.root.appendChild(toast);
      }
      toast.textContent = `Volume: ${this.volume}%`;
      if (this.volTimer) clearTimeout(this.volTimer);
      this.volTimer = setTimeout(() => toast.remove(), 1200);
    }

    getTimeStrings() {
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const date = now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      return { time: `${hh}:${mm}`, date };
    }

    updateClock() {
      const { time, date } = this.getTimeStrings();
      const tEl = this.root.querySelector('.pv-time');
      const dEl = this.root.querySelector('.pv-date');
      const sEl = this.root.querySelector('.pv-status-time');
      if (tEl) tEl.textContent = time;
      if (dEl) dEl.textContent = date;
      if (sEl) sEl.textContent = time;
    }

    render() {
      if (!this.active) return;
      if (this.screenOff) {
        this.root.innerHTML = '<div style="flex:1;background:#000;display:grid;place-items:center;color:#475569;font-size:11px;">Screen off — press Power or Wake</div>';
        return;
      }

      const { time, date } = this.getTimeStrings();
      const status = `
        <div class="pv-statusbar">
          <span class="pv-status-time">${time}</span>
          <span>Wi-Fi · SIM 100%</span>
        </div>
      `;

      if (!this.currentApp) {
        this.root.innerHTML = `
          ${status}
          <div class="pv-home">
            <div class="pv-clock">
              <div class="pv-time">${time}</div>
              <div class="pv-date">${date}</div>
            </div>
            <div class="pv-search">Search preview apps or connect ADB...</div>
            <div class="pv-grid">
              <button class="pv-app" data-app="calc">
                <span class="pv-icon" style="background:linear-gradient(135deg,#0ea5e9,#0369a1);">+=</span>
                <span>Calc</span>
              </button>
              <button class="pv-app" data-app="notes">
                <span class="pv-icon" style="background:linear-gradient(135deg,#f59e0b,#b45309);">✎</span>
                <span>Notes</span>
              </button>
              <button class="pv-app" data-app="settings">
                <span class="pv-icon" style="background:linear-gradient(135deg,#64748b,#334155);">⚙</span>
                <span>Setup</span>
              </button>
              <button class="pv-app" data-app="about">
                <span class="pv-icon" style="background:linear-gradient(135deg,#10b981,#047857);">i</span>
                <span>About</span>
              </button>
            </div>
          </div>
        `;
        this.root.querySelectorAll('[data-app]').forEach((btn) => {
          btn.addEventListener('click', () => this.openApp(btn.dataset.app));
        });
        return;
      }

      if (this.currentApp === 'calc') {
        this.renderCalc(status);
      } else if (this.currentApp === 'notes') {
        this.renderNotes(status);
      } else if (this.currentApp === 'settings') {
        this.renderSettings(status);
      } else if (this.currentApp === 'recents') {
        this.renderRecents(status);
      } else {
        this.renderAbout(status);
      }
    }

    renderCalc(status) {
      const keys = ['C', '(', ')', '/', '7', '8', '9', '*', '4', '5', '6', '-', '1', '2', '3', '+', '0', '.', '←', '='];
      this.root.innerHTML = `
        ${status}
        <div class="pv-app-window">
          <div class="pv-app-header"><span>Calculator</span><button class="btn btn-xs btn-ghost" data-back>Home</button></div>
          <div class="pv-app-body">
            <div class="pv-calc-display" id="pv-calc-out">${this.escape(this.calcExpr)}</div>
            <div class="pv-calc-keys">
              ${keys.map((k) => {
                const cls = k === '=' ? 'eq' : (['/', '*', '-', '+'].includes(k) ? 'op' : '');
                return `<button class="${cls}" data-k="${k}">${k}</button>`;
              }).join('')}
            </div>
          </div>
        </div>
      `;
      this.root.querySelector('[data-back]').addEventListener('click', () => this.handleKey('HOME'));
      this.root.querySelectorAll('[data-k]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const k = btn.dataset.k;
          if (k === 'C') this.calcExpr = '0';
          else if (k === '←') this.calcExpr = this.calcExpr.length > 1 ? this.calcExpr.slice(0, -1) : '0';
          else if (k === '=') {
            try {
              if (/^[0-9+\-*/().\s]+$/.test(this.calcExpr)) {
                const val = Function('"use strict"; return (' + this.calcExpr + ')')();
                this.calcExpr = Number.isFinite(val) ? String(Math.round(val * 1e9) / 1e9) : 'Error';
              } else {
                this.calcExpr = 'Error';
              }
            } catch {
              this.calcExpr = 'Error';
            }
          } else {
            this.calcExpr = (this.calcExpr === '0' || this.calcExpr === 'Error') ? k : this.calcExpr + k;
          }
          const out = this.root.querySelector('#pv-calc-out');
          if (out) out.textContent = this.calcExpr;
        });
      });
    }

    renderNotes(status) {
      this.root.innerHTML = `
        ${status}
        <div class="pv-app-window">
          <div class="pv-app-header"><span>Notes</span><button class="btn btn-xs btn-ghost" data-back>Home</button></div>
          <div class="pv-app-body">
            <textarea id="pv-note" style="flex:1;width:100%;min-height:260px;background:#090d16;color:#e2e8f0;border:1px solid rgba(255,255,255,0.1);border-radius:8px;padding:10px;font:inherit;resize:none;"></textarea>
            <div style="font-size:10.5px;color:#94a3b8;">Saved locally in this preview session.</div>
          </div>
        </div>
      `;
      const ta = this.root.querySelector('#pv-note');
      ta.value = this.noteText;
      ta.addEventListener('input', () => { this.noteText = ta.value; });
      this.root.querySelector('[data-back]').addEventListener('click', () => this.handleKey('HOME'));
    }

    renderSettings(status) {
      this.root.innerHTML = `
        ${status}
        <div class="pv-app-window">
          <div class="pv-app-header"><span>Free-Tier Setup</span><button class="btn btn-xs btn-ghost" data-back>Home</button></div>
          <div class="pv-app-body" style="font-size:11.5px;line-height:1.5;">
            <div style="padding:10px;border-radius:8px;background:#1e293b;">
              <strong style="color:#10b981;">1. Oracle Always Free (ARM64)</strong>
              <p style="margin:4px 0 0;color:#cbd5e1;">Run ReDroid natively on 2 OCPU / 12 GB RAM for 24/7 cloud Android APKs.</p>
            </div>
            <div style="padding:10px;border-radius:8px;background:#1e293b;">
              <strong style="color:#38bdf8;">2. GitHub Codespaces</strong>
              <p style="margin:4px 0 0;color:#cbd5e1;">No credit card required. Use <code>.devcontainer/start.sh</code> with free monthly hours.</p>
            </div>
            <div style="padding:10px;border-radius:8px;background:#1e293b;">
              <strong style="color:#f59e0b;">3. Local PC + Cloudflare Tunnel</strong>
              <p style="margin:4px 0 0;color:#cbd5e1;">Connect Android Studio Emulator, WSL2 ReDroid, or a USB phone via <code>start-local.ps1</code>.</p>
            </div>
          </div>
        </div>
      `;
      this.root.querySelector('[data-back]').addEventListener('click', () => this.handleKey('HOME'));
    }

    renderRecents(status) {
      this.root.innerHTML = `
        ${status}
        <div class="pv-app-window">
          <div class="pv-app-header"><span>Recents (Preview)</span><button class="btn btn-xs btn-ghost" data-back>Home</button></div>
          <div class="pv-app-body">
            <button class="btn btn-ghost" data-open="calc">Calculator</button>
            <button class="btn btn-ghost" data-open="notes">Notes</button>
            <button class="btn btn-ghost" data-open="settings">Free-Tier Setup</button>
            <button class="btn btn-ghost" data-open="about">About CloudDroid</button>
          </div>
        </div>
      `;
      this.root.querySelector('[data-back]').addEventListener('click', () => this.handleKey('HOME'));
      this.root.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => this.openApp(b.dataset.open)));
    }

    renderAbout(status) {
      this.root.innerHTML = `
        ${status}
        <div class="pv-app-window">
          <div class="pv-app-header"><span>About</span><button class="btn btn-xs btn-ghost" data-back>Home</button></div>
          <div class="pv-app-body" style="font-size:11.5px;color:#cbd5e1;">
            <p style="margin:0;"><strong>CloudDroid Preview Mode</strong></p>
            <p style="margin:0;">This view is a lightweight client-side simulation so you can explore the controls without waiting on a server.</p>
            <p style="margin:0;">Connect the Python ADB Bridge (<code>backend/server.py</code>) to stream a real Android OS, install real <code>.apk</code> files, and inspect live <code>logcat</code>.</p>
          </div>
        </div>
      `;
      this.root.querySelector('[data-back]').addEventListener('click', () => this.handleKey('HOME'));
    }

    escape(str) {
      return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
  }

  window.PreviewOS = PreviewOS;
})();