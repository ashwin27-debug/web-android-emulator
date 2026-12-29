/* Lightweight local Preview Mode with simulated Play Store catalog (no real ADB). */
(function () {
  const CATALOG = [
    { id: 'aurora', name: 'Aurora Store', sub: 'Open-source Play client', icon: '🛍', bg: '#059669' },
    { id: 'fdroid', name: 'F-Droid', sub: 'FOSS Android apps', icon: '📦', bg: '#0284c7' },
    { id: 'termux', name: 'Termux', sub: 'Linux terminal', icon: '>_', bg: '#334155' },
    { id: 'firefox', name: 'Firefox', sub: 'Web browser', icon: '🌐', bg: '#ea580c' },
    { id: 'vlc', name: 'VLC', sub: 'Media player', icon: '▶', bg: '#d97706' },
  ];

  class PreviewOS {
    constructor(root, onLog) {
      this.root = root; this.onLog = onLog || (() => {});
      this.active = false; this.app = null; this.hist = []; this.off = false;
      this.vol = 70; this.calc = '0';
      this.note = 'Notes saved in this preview session.\nConnect ADB for real Play Store apps.';
      this.installed = new Set(['aurora']); this.storeQuery = ''; this.timer = null;
    }

    start() {
      this.active = true; this.off = false; this.app = null; this.hist = [];
      this.root.hidden = false; this.render();
      clearInterval(this.timer); this.timer = setInterval(() => this.tick(), 15000);
      this.onLog('I', 'PreviewOS started (simulated UI + Play Store)');
    }

    stop() {
      this.active = false; this.root.hidden = true; this.root.innerHTML = '';
      clearInterval(this.timer); this.timer = null;
    }

    openApp(id) {
      if (this.app !== id) { if (this.app) this.hist.push(this.app); this.app = id; this.render(); }
      this.onLog('I', `ActivityManager: open ${id}`);
    }

    handleKey(k) {
      if (!this.active) return;
      k = String(k).toUpperCase();
      if (k === 'POWER') { this.off = !this.off; return this.render(); }
      if (k === 'WAKEUP') { this.off = false; return this.render(); }
      if (this.off) return;
      if (k === 'HOME') { this.hist = []; this.app = null; this.render(); }
      else if (k === 'BACK' || k === 'ESCAPE') { this.app = this.hist.pop() || null; this.render(); }
      else if (k === 'APP_SWITCH' || k === 'RECENTS') this.openApp('recents');
      else if (k === 'VOLUME_UP' || k === 'VOLUME_DOWN') {
        this.vol = Math.max(0, Math.min(100, this.vol + (k === 'VOLUME_UP' ? 10 : -10)));
        this.onLog('D', `Audio: volume ${this.vol}%`);
      }
    }

    clock() {
      const d = new Date();
      return {
        t: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
        d: d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
      };
    }

    tick() {
      const { t, d } = this.clock();
      const a = this.root.querySelector('.pv-time'), b = this.root.querySelector('.pv-date'), c = this.root.querySelector('.pv-st');
      if (a) a.textContent = t; if (b) b.textContent = d; if (c) c.textContent = t;
    }

    render() {
      if (!this.active) return;
      if (this.off) { this.root.innerHTML = '<div style="flex:1;background:#000;display:grid;place-items:center;color:#64748b;font-size:11px">Screen off — press ⏻</div>'; return; }
      const { t, d } = this.clock();
      const st = `<div class="pv-status"><span class="pv-st">${t}</span><span>LTE · 100%</span></div>`;
      if (!this.app) {
        const base = [
          { id: 'store', name: 'Play Store', icon: '▶', bg: '#10b981' },
          { id: 'calc', name: 'Calc', icon: '+=', bg: '#0284c7' },
          { id: 'notes', name: 'Notes', icon: '✎', bg: '#d97706' },
          { id: 'setup', name: 'Setup', icon: '⚙', bg: '#475569' },
        ];
        const icons = base.concat(CATALOG.filter((c) => this.installed.has(c.id))).map((a) =>
          `<button class="pv-app" data-app="${a.id}"><span class="pv-ico" style="background:${a.bg}">${a.icon}</span><span>${a.name}</span></button>`
        ).join('');
        this.root.innerHTML = `${st}<div class="pv-home"><div class="pv-clock"><div class="pv-time">${t}</div><div class="pv-date">${d}</div></div><div class="pv-grid">${icons}</div></div>`;
        this.root.querySelectorAll('[data-app]').forEach((b) => b.onclick = () => this.openApp(b.dataset.app));
        return;
      }
      if (this.app === 'store') return this.renderStore(st);
      if (this.app === 'calc') return this.renderCalc(st);
      if (this.app === 'notes') return this.renderNotes(st);
      if (this.app === 'setup') return this.renderSetup(st);
      if (this.app === 'recents') {
        this.root.innerHTML = `${st}<div class="pv-win"><div class="pv-hdr"><span>Recents</span><button class="btn btn-xs btn-ghost" data-h>Home</button></div><div class="pv-body"><button class="btn btn-ghost" data-o="store">Play Store</button><button class="btn btn-ghost" data-o="calc">Calculator</button><button class="btn btn-ghost" data-o="notes">Notes</button></div></div>`;
        this.root.querySelector('[data-h]').onclick = () => this.handleKey('HOME');
        this.root.querySelectorAll('[data-o]').forEach((b) => b.onclick = () => this.openApp(b.dataset.o));
        return;
      }
      const meta = CATALOG.find((c) => c.id === this.app);
      this.root.innerHTML = `${st}<div class="pv-win"><div class="pv-hdr"><span>${meta ? meta.name : this.app}</span><button class="btn btn-xs btn-ghost" data-h>Home</button></div><div class="pv-body"><p class="muted" style="color:#cbd5e1">Preview stub for <strong>${meta ? meta.name : this.app}</strong>.</p><p class="muted">Connect a real Android backend (Codespaces or Oracle ARM64 ReDroid) to install and run the real app.</p><button class="btn btn-xs btn-emerald" data-o="store">Back to Play Store</button></div></div>`;
      this.root.querySelector('[data-h]').onclick = () => this.handleKey('HOME');
      this.root.querySelector('[data-o]').onclick = () => this.openApp('store');
    }

    renderStore(st) {
      const q = this.storeQuery.toLowerCase();
      const cards = CATALOG.filter((c) => !q || c.name.toLowerCase().includes(q) || c.sub.toLowerCase().includes(q)).map((c) => {
        const has = this.installed.has(c.id);
        return `<div class="pv-store-card"><div style="display:flex;align-items:center;gap:8px"><span class="pv-ico" style="width:34px;height:34px;border-radius:9px;font-size:15px;background:${c.bg}">${c.icon}</span><div><strong>${c.name}</strong><small>${c.sub}</small></div></div><button class="btn btn-xs ${has ? 'btn-ghost' : 'btn-emerald'}" data-inst="${c.id}">${has ? 'Remove' : 'Install'}</button></div>`;
      }).join('');
      this.root.innerHTML = `${st}<div class="pv-win"><div class="pv-hdr"><span>Play Store (Preview)</span><button class="btn btn-xs btn-ghost" data-h>Home</button></div><div class="pv-body"><input id="pv-sq" type="search" placeholder="Search apps..." value="${this.esc(this.storeQuery)}" />${cards}<small style="color:#94a3b8;font-size:9.5px">Simulated catalog. Real Play Store / Aurora installs via Menu → Play Store when ADB is connected.</small></div></div>`;
      this.root.querySelector('[data-h]').onclick = () => this.handleKey('HOME');
      const sq = this.root.querySelector('#pv-sq');
      sq.oninput = () => { this.storeQuery = sq.value; const pos = sq.selectionStart; this.renderStore(st); const n = this.root.querySelector('#pv-sq'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
      this.root.querySelectorAll('[data-inst]').forEach((b) => b.onclick = () => {
        const id = b.dataset.inst;
        if (this.installed.has(id)) { this.installed.delete(id); this.onLog('I', `PackageManager: removed preview ${id}`); }
        else { this.installed.add(id); this.onLog('I', `PackageManager: installed preview ${id}`); }
        this.renderStore(st);
      });
    }

    renderCalc(st) {
      const ks = ['C', '(', ')', '/', '7', '8', '9', '*', '4', '5', '6', '-', '1', '2', '3', '+', '0', '.', '←', '='];
      this.root.innerHTML = `${st}<div class="pv-win"><div class="pv-hdr"><span>Calc</span><button class="btn btn-xs btn-ghost" data-h>Home</button></div><div class="pv-body"><div class="pv-calc-out" id="pv-co">${this.esc(this.calc)}</div><div class="pv-calc-k">${ks.map((k) => `<button class="${k === '=' ? 'eq' : '/*-+'.includes(k) ? 'op' : ''}" data-k="${k}">${k}</button>`).join('')}</div></div></div>`;
      this.root.querySelector('[data-h]').onclick = () => this.handleKey('HOME');
      this.root.querySelectorAll('[data-k]').forEach((b) => b.onclick = () => {
        const k = b.dataset.k;
        if (k === 'C') this.calc = '0';
        else if (k === '←') this.calc = this.calc.length > 1 ? this.calc.slice(0, -1) : '0';
        else if (k === '=') {
          try { this.calc = /^[0-9+\-*/().\s]+$/.test(this.calc) ? String(Math.round(Function(`"use strict";return(${this.calc})`)() * 1e9) / 1e9) : 'Err'; }
          catch { this.calc = 'Err'; }
        } else this.calc = (this.calc === '0' || this.calc === 'Err') ? k : this.calc + k;
        this.root.querySelector('#pv-co').textContent = this.calc;
      });
    }

    renderNotes(st) {
      this.root.innerHTML = `${st}<div class="pv-win"><div class="pv-hdr"><span>Notes</span><button class="btn btn-xs btn-ghost" data-h>Home</button></div><div class="pv-body"><textarea id="pv-n" style="flex:1;min-height:220px;background:#06080d;color:#e2e8f0;border:1px solid rgba(255,255,255,.1);border-radius:6px;padding:8px;font:inherit;resize:none"></textarea></div></div>`;
      const ta = this.root.querySelector('#pv-n'); ta.value = this.note; ta.oninput = () => { this.note = ta.value; };
      this.root.querySelector('[data-h]').onclick = () => this.handleKey('HOME');
    }

    renderSetup(st) {
      this.root.innerHTML = `${st}<div class="pv-win"><div class="pv-hdr"><span>Free-Tier Setup</span><button class="btn btn-xs btn-ghost" data-h>Home</button></div><div class="pv-body" style="font-size:11px;color:#cbd5e1"><p style="margin:0"><strong style="color:#10b981">Oracle ARM64 (24/7):</strong> Run <code>setup-oracle.sh</code> then <code>setup-playstore.sh</code>.</p><p style="margin:0"><strong style="color:#38bdf8">GitHub Codespaces:</strong> Run <code>setup-android-emulator.sh --playstore</code>.</p></div></div>`;
      this.root.querySelector('[data-h]').onclick = () => this.handleKey('HOME');
    }

    esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  }
  window.PreviewOS = PreviewOS;
})();