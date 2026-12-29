/* Lightweight local Preview Mode with simulated Play Store catalog (no real ADB). */
(function () {
  const CATALOG = [
    { id: 'instagram', name: 'Instagram', sub: 'Photos, Reels & DMs · ★ 4.6', icon: 'IG', bg: 'linear-gradient(135deg,#f58529,#dd2a7b 55%,#8134af)' },
    { id: 'aurora', name: 'Aurora Store', sub: 'Open-source Play client · ★ 4.7', icon: 'A', bg: 'linear-gradient(135deg,#10b981,#047857)' },
    { id: 'fdroid', name: 'F-Droid', sub: 'FOSS app store · ★ 4.6', icon: 'F', bg: 'linear-gradient(135deg,#38bdf8,#0369a1)' },
    { id: 'termux', name: 'Termux', sub: 'Linux terminal · ★ 4.8', icon: '>_', bg: 'linear-gradient(135deg,#475569,#1e293b)' },
    { id: 'firefox', name: 'Firefox', sub: 'Fast web browser · ★ 4.5', icon: 'W', bg: 'linear-gradient(135deg,#fb923c,#c2410c)' },
    { id: 'vlc', name: 'VLC Player', sub: 'Video & audio · ★ 4.7', icon: 'V', bg: 'linear-gradient(135deg,#fbbf24,#b45309)' },
    { id: 'music', name: 'Cloud Music', sub: 'Offline audio · ★ 4.4', icon: '♫', bg: 'linear-gradient(135deg,#a78bfa,#6d28d9)' },
  ];

  class PreviewOS {
    constructor(root, onLog) {
      this.root = root; this.onLog = onLog || (() => {});
      this.active = false; this.app = null; this.hist = []; this.off = false;
      this.vol = 70; this.calc = '0';
      this.note = 'Welcome to CloudDroid!\n\nTap Play Store to test installing preview apps, or open Menu → Connect to link a real Android device.';
      this.installed = new Set(['instagram', 'aurora', 'fdroid']); this.storeQuery = ''; this.timer = null;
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

    openInstagramPopup() {
      window.open('https://www.instagram.com/', 'clouddroid_ig', 'width=412,height=840,menubar=no,toolbar=no,location=yes,status=no');
      this.onLog('I', 'Instagram: launched official phone-sized window (https://www.instagram.com)');
    }

    openApp(id) {
      if (id === 'instagram') {
        this.openInstagramPopup();
      }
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

    iconBtn(a) {
      return `<button class="pv-app" data-app="${a.id}"><span class="pv-ico" style="background:${a.bg}">${a.icon}</span><span>${a.name}</span></button>`;
    }

    render() {
      if (!this.active) return;
      if (this.off) {
        this.root.innerHTML = '<div style="flex:1;background:#000;display:grid;place-items:center;color:#64748b;font-size:11px">Screen off — tap Power to wake</div>';
        return;
      }
      const { t, d } = this.clock();
      const st = `<div class="pv-status"><span class="pv-st">${t}</span><span>5G · 100%</span></div>`;
      if (!this.app) {
        const dock = [
          { id: 'store', name: 'Play Store', icon: '▶', bg: 'linear-gradient(135deg,#10b981,#0284c7)' },
          { id: 'calc', name: 'Calc', icon: '+=', bg: 'linear-gradient(135deg,#38bdf8,#1d4ed8)' },
          { id: 'notes', name: 'Notes', icon: '✎', bg: 'linear-gradient(135deg,#f59e0b,#d97706)' },
          { id: 'setup', name: 'Setup', icon: '⚙', bg: 'linear-gradient(135deg,#64748b,#334155)' },
        ];
        const extras = CATALOG.filter((c) => this.installed.has(c.id));
        this.root.innerHTML = `
          ${st}
          <div class="pv-home">
            <div>
              <div class="pv-clock"><div class="pv-time">${t}</div><div class="pv-date">${d}</div></div>
              <div style="margin-top:18px;text-align:center">
                <button class="pv-search-pill" data-app="store">Search Play Store apps…</button>
              </div>
            </div>
            <div>
              <div class="pv-grid">${extras.map((a) => this.iconBtn(a)).join('')}</div>
              <div class="pv-dock">${dock.map((a) => this.iconBtn(a)).join('')}</div>
            </div>
          </div>`;
        this.root.querySelectorAll('[data-app]').forEach((b) => b.onclick = () => this.openApp(b.dataset.app));
        return;
      }
      if (this.app === 'store') return this.renderStore(st);
      if (this.app === 'calc') return this.renderCalc(st);
      if (this.app === 'notes') return this.renderNotes(st);
      if (this.app === 'setup') return this.renderSetup(st);
      if (this.app === 'recents') {
        this.root.innerHTML = `${st}<div class="pv-win"><div class="pv-hdr"><span>Recents</span><button class="btn btn-xs btn-ghost" data-h>Home</button></div><div class="pv-body"><button class="btn btn-ghost" data-o="store">Play Store</button><button class="btn btn-ghost" data-o="calc">Calculator</button><button class="btn btn-ghost" data-o="notes">Notes</button><button class="btn btn-ghost" data-o="setup">Free-Tier Setup</button></div></div>`;
        this.root.querySelector('[data-h]').onclick = () => this.handleKey('HOME');
        this.root.querySelectorAll('[data-o]').forEach((b) => b.onclick = () => this.openApp(b.dataset.o));
        return;
      }
      const meta = CATALOG.find((c) => c.id === this.app);
      this.root.innerHTML = `${st}<div class="pv-win"><div class="pv-hdr"><span>${meta ? meta.name : this.app}</span><button class="btn btn-xs btn-ghost" data-h>Home</button></div><div class="pv-body"><div class="card"><strong>${meta ? meta.name : this.app}</strong><p class="muted">${this.app === 'instagram' ? 'Opened official Instagram in a phone-sized popup window (Meta blocks iframe embedding). Connect a real Android backend to run the native Instagram APK inside this screen!' : 'Simulated app preview. Connect a real Android backend (Menu → Connect) to install and run real APKs.'}</p></div>${this.app === 'instagram' ? '<button class="btn btn-sm btn-ig" id="pv-reopen-ig">Open Instagram Window</button>' : ''}<button class="btn btn-sm btn-emerald" data-o="store">Back to Play Store</button></div></div>`;
      this.root.querySelector('[data-h]').onclick = () => this.handleKey('HOME');
      this.root.querySelector('[data-o]').onclick = () => this.openApp('store');
      const igb = this.root.querySelector('#pv-reopen-ig'); if (igb) igb.onclick = () => this.openInstagramPopup();
    }

    renderStore(st) {
      const q = this.storeQuery.toLowerCase();
      const cards = CATALOG.filter((c) => !q || c.name.toLowerCase().includes(q) || c.sub.toLowerCase().includes(q)).map((c) => {
        const has = this.installed.has(c.id);
        return `<div class="pv-store-card"><div style="display:flex;align-items:center;gap:8px;min-width:0"><span class="pv-ico" style="width:36px;height:36px;border-radius:10px;font-size:14px;flex-shrink:0;background:${c.bg}">${c.icon}</span><div style="min-width:0"><strong>${c.name}</strong><small>${c.sub}</small></div></div><div style="display:flex;gap:4px;flex-shrink:0">${has ? `<button class="btn btn-xs btn-ghost" data-open="${c.id}">Open</button><button class="btn btn-xs btn-danger" data-inst="${c.id}">×</button>` : `<button class="btn btn-xs btn-emerald" data-inst="${c.id}">Get</button>`}</div></div>`;
      }).join('');
      this.root.innerHTML = `${st}<div class="pv-win"><div class="pv-hdr"><span>Play Store (Preview)</span><button class="btn btn-xs btn-ghost" data-h>Home</button></div><div class="pv-body"><div class="pv-store-banner" style="display:flex;align-items:center;justify-content:space-between;gap:8px"><div><strong>Google Play Store</strong><span>Browse real store or try preview apps</span></div><button class="btn btn-xs" style="background:rgba(255,255,255,.22);color:#fff" id="pv-play-web">Open Web</button></div><input id="pv-sq" type="search" placeholder="Search apps…" value="${this.esc(this.storeQuery)}" />${cards}</div></div>`;
      this.root.querySelector('[data-h]').onclick = () => this.handleKey('HOME');
      const pw = this.root.querySelector('#pv-play-web'); if (pw) pw.onclick = () => window.open('https://play.google.com/store/apps', 'clouddroid_play', 'width=430,height=840,menubar=no,toolbar=no,location=yes,status=no');
      const sq = this.root.querySelector('#pv-sq');
      sq.oninput = () => { this.storeQuery = sq.value; const pos = sq.selectionStart; this.renderStore(st); const n = this.root.querySelector('#pv-sq'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
      this.root.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => this.openApp(b.dataset.open));
      this.root.querySelectorAll('[data-inst]').forEach((b) => b.onclick = () => {
        const id = b.dataset.inst;
        if (this.installed.has(id)) { this.installed.delete(id); this.onLog('I', `PackageManager: removed preview ${id}`); }
        else { this.installed.add(id); this.onLog('I', `PackageManager: installed preview ${id}`); }
        this.renderStore(st);
      });
    }

    renderCalc(st) {
      const ks = ['C', '(', ')', '/', '7', '8', '9', '*', '4', '5', '6', '-', '1', '2', '3', '+', '0', '.', '←', '='];
      this.root.innerHTML = `${st}<div class="pv-win"><div class="pv-hdr"><span>Calculator</span><button class="btn btn-xs btn-ghost" data-h>Home</button></div><div class="pv-body"><div class="pv-calc-out" id="pv-co">${this.esc(this.calc)}</div><div class="pv-calc-k">${ks.map((k) => `<button class="${k === '=' ? 'eq' : '/*-+'.includes(k) ? 'op' : ''}" data-k="${k}">${k}</button>`).join('')}</div></div></div>`;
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
      this.root.innerHTML = `${st}<div class="pv-win"><div class="pv-hdr"><span>Notes</span><button class="btn btn-xs btn-ghost" data-h>Home</button></div><div class="pv-body"><textarea id="pv-n" style="flex:1;min-height:240px;background:#06080d;color:#e2e8f0;border:1px solid rgba(255,255,255,.1);border-radius:8px;padding:9px;font:inherit;resize:none"></textarea></div></div>`;
      const ta = this.root.querySelector('#pv-n'); ta.value = this.note; ta.oninput = () => { this.note = ta.value; };
      this.root.querySelector('[data-h]').onclick = () => this.handleKey('HOME');
    }

    renderSetup(st) {
      this.root.innerHTML = `${st}<div class="pv-win"><div class="pv-hdr"><span>Free-Tier Setup</span><button class="btn btn-xs btn-ghost" data-h>Home</button></div><div class="pv-body"><div class="card"><strong style="color:#10b981">Oracle Always Free (24/7)</strong><p class="muted">Run <code>setup-oracle.sh</code> then <code>setup-playstore.sh</code> on ARM64 Ubuntu.</p></div><div class="card"><strong style="color:#38bdf8">GitHub Codespaces</strong><p class="muted">Run <code>setup-android-emulator.sh --playstore</code>.</p></div></div></div>`;
      this.root.querySelector('[data-h]').onclick = () => this.handleKey('HOME');
    }

    esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  }
  window.PreviewOS = PreviewOS;
})();