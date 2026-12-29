/* MuMu Player 12-style interactive Android Desktop (UI Preview mode).
 * Runs 100% locally in the browser; connect ADB (Menu -> Connect) for real APKs.
 */
(function () {
  const WALLPAPERS = {
    aurora: 'radial-gradient(ellipse 68% 60% at 22% 28%, rgba(56,189,248,.42), transparent 62%), radial-gradient(ellipse 64% 58% at 78% 72%, rgba(16,185,129,.34), transparent 60%), radial-gradient(ellipse 50% 45% at 62% 18%, rgba(139,92,246,.28), transparent 64%), linear-gradient(155deg,#0b1326 0%,#0f1c33 48%,#091220 100%)',
    violet: 'radial-gradient(ellipse 66% 58% at 28% 24%, rgba(236,72,153,.38), transparent 62%), radial-gradient(ellipse 60% 55% at 74% 76%, rgba(99,102,241,.42), transparent 60%), linear-gradient(155deg,#120a24 0%,#1f1140 50%,#0b0f1f 100%)',
    ocean:  'radial-gradient(ellipse 70% 60% at 50% 18%, rgba(14,165,233,.46), transparent 60%), radial-gradient(ellipse 60% 50% at 80% 82%, rgba(20,184,166,.34), transparent 60%), linear-gradient(160deg,#051923 0%,#0a2e3d 52%,#04121b 100%)',
  };

  const STORE_CATALOG = [
    { id: 'instagram', name: 'Instagram', cat: 'Social', rating: '4.6', icon: 'IG', bg: 'linear-gradient(135deg,#f58529,#dd2a7b 55%,#8134af)', desc: 'Photos, Reels & DMs' },
    { id: 'aurora', name: 'Aurora Store', cat: 'Store', rating: '4.7', icon: 'A', bg: 'linear-gradient(135deg,#10b981,#047857)', desc: 'Lightweight Play Store client' },
    { id: 'fdroid', name: 'F-Droid', cat: 'Store', rating: '4.6', icon: 'F', bg: 'linear-gradient(135deg,#38bdf8,#0369a1)', desc: 'Open-source Android apps' },
    { id: 'termux', name: 'Termux', cat: 'Tools', rating: '4.8', icon: '>_', bg: 'linear-gradient(135deg,#475569,#1e293b)', desc: 'Linux terminal & shell' },
    { id: 'firefox', name: 'Firefox', cat: 'Browser', rating: '4.5', icon: 'W', bg: 'linear-gradient(135deg,#fb923c,#c2410c)', desc: 'Fast private browser' },
    { id: 'vlc', name: 'VLC Player', cat: 'Media', rating: '4.7', icon: 'V', bg: 'linear-gradient(135deg,#fbbf24,#b45309)', desc: 'Play any video & audio' },
    { id: 'music', name: 'Music', cat: 'Media', rating: '4.4', icon: '♫', bg: 'linear-gradient(135deg,#a78bfa,#6d28d9)', desc: 'Clean offline player' },
  ];

  const CORE_APPS = [
    { id: 'store', name: 'Play Store', icon: '▶', bg: 'linear-gradient(135deg,#10b981,#0ea5e9)' },
    { id: 'games', name: 'Game Center', icon: '⌘', bg: 'linear-gradient(135deg,#6366f1,#a855f7)' },
    { id: 'instagram', name: 'Instagram', icon: 'IG', bg: 'linear-gradient(135deg,#f58529,#dd2a7b 55%,#8134af)' },
    { id: 'chrome', name: 'Browser', icon: '◎', bg: 'linear-gradient(135deg,#38bdf8,#2563eb)' },
    { id: 'files', name: 'Files', icon: '▤', bg: 'linear-gradient(135deg,#f59e0b,#d97706)' },
    { id: 'settings', name: 'Settings', icon: '⚙', bg: 'linear-gradient(135deg,#64748b,#334155)' },
    { id: 'calc', name: 'Calculator', icon: '+=', bg: 'linear-gradient(135deg,#0ea5e9,#0369a1)' },
    { id: 'notes', name: 'Notes', icon: '✎', bg: 'linear-gradient(135deg,#eab308,#ca8a04)' },
  ];

  const LABELS = {
    store: 'Play Store', games: 'Game Center', instagram: 'Instagram', chrome: 'Browser',
    files: 'Files', settings: 'Settings', calc: 'Calculator', notes: 'Notes', recents: 'Recent Apps',
  };

  class PreviewOS {
    constructor(root, onLog) {
      this.root = root;
      this.onLog = onLog || (() => {});
      this.active = false;
      this.app = null;
      this.openTabs = [];
      this.off = false;
      this.vol = 75;
      this.wall = localStorage.getItem('clouddroid_wall') || 'aurora';
      this.installed = new Set(['instagram', 'aurora', 'fdroid', 'vlc']);
      this.storeQuery = '';
      this.homeQuery = '';
      this.calc = '0';
      this.note = 'CloudDroid MuMu Web Notes\n\n• Click Play Store to browse real Google Play Web or install preview apps.\n• Click Phone in the top bar for 9:16 Instagram mode.\n• Click Keys or Macro on the right toolbar for WASD & Reels auto-scroll.';
      this.timer = null;
    }

    start() {
      this.active = true; this.off = false;
      this.root.hidden = false;
      this.render();
      clearInterval(this.timer);
      this.timer = setInterval(() => this.tick(), 15000);
      this.onLog('I', 'MuMu Web desktop ready (UI Preview mode)');
    }

    stop() {
      this.active = false;
      this.root.hidden = true;
      this.root.innerHTML = '';
      clearInterval(this.timer); this.timer = null;
      this.renderTopTabs();
    }

    labelFor(id) {
      if (LABELS[id]) return LABELS[id];
      const m = STORE_CATALOG.find((c) => c.id === id);
      return m ? m.name : id;
    }

    openInstagramPopup() {
      window.open('https://www.instagram.com/', 'clouddroid_ig', 'width=412,height=840,menubar=no,toolbar=no,location=yes,status=no');
      this.onLog('I', 'Instagram: opened official phone-sized window');
    }

    openPlayWeb(q = '') {
      const url = q ? `https://play.google.com/store/search?q=${encodeURIComponent(q)}&c=apps` : 'https://play.google.com/store/apps';
      window.open(url, 'clouddroid_play', 'width=440,height=840,menubar=no,toolbar=no,location=yes,status=no');
    }

    openApp(id) {
      if (id === 'instagram') this.openInstagramPopup();
      if (id !== 'recents' && !this.openTabs.includes(id)) this.openTabs.push(id);
      this.app = id;
      this.onLog('I', `ActivityManager: open ${id}`);
      this.render();
    }

    closeTab(id) {
      this.openTabs = this.openTabs.filter((t) => t !== id);
      if (this.app === id) this.app = this.openTabs[this.openTabs.length - 1] || null;
      this.render();
    }

    handleKey(k) {
      if (!this.active) return;
      k = String(k).toUpperCase();
      if (k === 'POWER') { this.off = !this.off; return this.render(); }
      if (k === 'WAKEUP') { this.off = false; return this.render(); }
      if (this.off) return;
      if (k === 'HOME') { this.app = null; this.render(); }
      else if (k === 'BACK' || k === 'ESCAPE') { this.app = null; this.render(); }
      else if (k === 'APP_SWITCH' || k === 'RECENTS') { this.app = 'recents'; this.render(); }
      else if (k === 'VOLUME_UP' || k === 'VOLUME_DOWN') {
        this.vol = Math.max(0, Math.min(100, this.vol + (k === 'VOLUME_UP' ? 10 : -10)));
        this.onLog('D', `Audio: volume ${this.vol}%`);
      }
    }

    renderTopTabs() {
      const wrap = document.getElementById('pv-app-tabs');
      if (!wrap) return;
      if (!this.active) { wrap.innerHTML = ''; return; }
      wrap.innerHTML = '';
      const home = document.createElement('button');
      home.className = `app-tab ${this.app === null ? 'active' : ''}`;
      home.textContent = 'Home';
      home.onclick = () => { this.app = null; this.render(); };
      wrap.appendChild(home);
      for (const id of this.openTabs.slice(-4)) {
        const b = document.createElement('button');
        b.className = `app-tab ${this.app === id ? 'active' : ''}`;
        b.innerHTML = `<span>${this.esc(this.labelFor(id))}</span><span class="inst-x" title="Close tab">×</span>`;
        b.onclick = (e) => {
          if (e.target.classList.contains('inst-x')) { e.stopPropagation(); this.closeTab(id); return; }
          this.app = id; this.render();
        };
        wrap.appendChild(b);
      }
    }

    clock() {
      const d = new Date();
      return {
        t: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
        d: d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }),
      };
    }

    tick() {
      const { t, d } = this.clock();
      const s = this.root.querySelector('.pv-st'); if (s) s.textContent = t;
      const c = this.root.querySelector('.pv-dt-time'); if (c) c.textContent = t;
      const dt = this.root.querySelector('.pv-dt-date'); if (dt) dt.textContent = d;
    }

    render() {
      if (!this.active) return;
      this.renderTopTabs();
      this.root.style.background = WALLPAPERS[this.wall] || WALLPAPERS.aurora;
      if (this.off) {
        this.root.innerHTML = '<div style="flex:1;background:#000;display:grid;place-items:center;color:#64748b;font-size:12px">Screen off — tap Power on the right toolbar</div>';
        return;
      }
      const { t, d } = this.clock();
      const status = `<div class="pv-status"><span class="pv-st">${t} · Android 13</span><span>Wi-Fi · 5G · 100%</span></div>`;
      if (!this.app) return this.renderDesktop(status, t, d);
      if (this.app === 'store') return this.renderStore(status);
      if (this.app === 'games') return this.renderGames(status);
      if (this.app === 'settings') return this.renderSettings(status);
      if (this.app === 'files') return this.renderFiles(status);
      if (this.app === 'chrome') return this.renderBrowser(status);
      if (this.app === 'calc') return this.renderCalc(status);
      if (this.app === 'notes') return this.renderNotes(status);
      if (this.app === 'recents') return this.renderRecents(status);
      const meta = STORE_CATALOG.find((c) => c.id === this.app);
      const isIg = this.app === 'instagram';
      this.root.innerHTML = `${status}<div class="pv-win"><div class="pv-hdr"><span>${this.esc(this.labelFor(this.app))}</span><button class="btn btn-xs btn-ghost" data-home>Home</button></div><div class="pv-body"><div class="card"><strong>${this.esc(this.labelFor(this.app))}</strong><p class="muted">${isIg ? 'Instagram opened in a phone-sized official window (Meta blocks iframe embedding). Connect a real Android backend (Menu → Connect) to run the native Instagram APK inside this screen!' : `${meta ? meta.desc + ' — ' : ''}UI Preview card. Connect an Android backend (Menu → Connect) to install and run the real APK.`}</p></div><div class="row">${isIg ? '<button class="btn btn-sm btn-ig" id="pv-ig-go">Open Instagram Window</button>' : ''}<button class="btn btn-sm btn-emerald" data-go="store">Play Store</button></div></div></div>`;
      this.root.querySelector('[data-home]').onclick = () => this.handleKey('HOME');
      this.root.querySelector('[data-go]').onclick = () => this.openApp('store');
      const igb = this.root.querySelector('#pv-ig-go'); if (igb) igb.onclick = () => this.openInstagramPopup();
    }

    renderDesktop(status, t, d) {
      const extras = STORE_CATALOG.filter((c) => this.installed.has(c.id) && c.id !== 'instagram');
      const allIcons = CORE_APPS.concat(extras);
      const dock = [
        CORE_APPS[0], CORE_APPS[1], CORE_APPS[2], CORE_APPS[3], CORE_APPS[5],
      ];
      const ico = (a) => `<button class="pv-app" data-app="${a.id}"><span class="pv-ico" style="background:${a.bg}">${a.icon}</span><span>${a.name}</span></button>`;
      this.root.innerHTML = `
        ${status}
        <div class="pv-desktop">
          <div class="pv-desk-top">
            <div class="pv-dt-clock"><div class="pv-dt-time">${t}</div><div class="pv-dt-date">${d}</div></div>
            <form class="pv-desk-search" id="pv-desk-form">
              <span style="opacity:.7">⌕</span>
              <input id="pv-home-q" type="text" placeholder="Search apps &amp; Google Play Store…" value="${this.esc(this.homeQuery)}" />
              <button type="submit" class="btn btn-xs btn-emerald">Search</button>
            </form>
          </div>
          <div class="pv-desk-grid">${allIcons.map(ico).join('')}</div>
          <div class="pv-dock-wrap"><div class="pv-desk-dock">${dock.map(ico).join('')}</div></div>
        </div>`;
      this.root.querySelectorAll('[data-app]').forEach((b) => b.onclick = () => this.openApp(b.dataset.app));
      this.root.querySelector('#pv-desk-form').onsubmit = (e) => {
        e.preventDefault();
        const q = this.root.querySelector('#pv-home-q').value.trim();
        this.homeQuery = q;
        this.storeQuery = q;
        this.openApp('store');
      };
    }

    renderStore(status) {
      const q = this.storeQuery.toLowerCase();
      const cards = STORE_CATALOG.filter((c) => !q || c.name.toLowerCase().includes(q) || c.cat.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q)).map((c) => {
        const has = this.installed.has(c.id);
        return `<div class="pv-store-tile"><div style="display:flex;align-items:center;gap:10px;min-width:0"><span class="pv-ico" style="width:42px;height:42px;border-radius:12px;font-size:15px;flex-shrink:0;background:${c.bg}">${c.icon}</span><div style="min-width:0"><strong>${c.name}</strong><small>${c.cat} · ★ ${c.rating} · ${c.desc}</small></div></div><div style="display:flex;gap:5px;flex-shrink:0">${has ? `<button class="btn btn-xs btn-ghost" data-open="${c.id}">Open</button><button class="btn btn-xs btn-danger" data-inst="${c.id}">×</button>` : `<button class="btn btn-xs btn-emerald" data-inst="${c.id}">Install</button>`}</div></div>`;
      }).join('');
      this.root.innerHTML = `${status}<div class="pv-win"><div class="pv-hdr"><span>Google Play Store · Preview</span><div class="row"><button class="btn btn-xs btn-emerald" id="pv-play-web">Open Real Play Web</button><button class="btn btn-xs btn-ghost" data-home>Home</button></div></div><div class="pv-body"><div class="pv-store-banner" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap"><div><strong>Discover Apps &amp; Games</strong><span>Install preview tiles onto desktop, or browse real play.google.com</span></div><button class="btn btn-xs btn-outline" id="pv-open-ig-s">Instagram</button></div><input id="pv-sq" type="search" placeholder="Search apps, games, tools…" value="${this.esc(this.storeQuery)}" /><div class="pv-store-grid">${cards}</div></div></div>`;
      this.root.querySelector('[data-home]').onclick = () => this.handleKey('HOME');
      this.root.querySelector('#pv-play-web').onclick = () => this.openPlayWeb(this.storeQuery);
      this.root.querySelector('#pv-open-ig-s').onclick = () => this.openInstagramPopup();
      const sq = this.root.querySelector('#pv-sq');
      sq.oninput = () => { this.storeQuery = sq.value; const pos = sq.selectionStart; this.renderStore(status); const n = this.root.querySelector('#pv-sq'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
      this.root.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => this.openApp(b.dataset.open));
      this.root.querySelectorAll('[data-inst]').forEach((b) => b.onclick = () => {
        const id = b.dataset.inst;
        if (this.installed.has(id)) this.installed.delete(id);
        else this.installed.add(id);
        this.renderStore(status);
      });
    }

    renderGames(status) {
      this.root.innerHTML = `${status}<div class="pv-win"><div class="pv-hdr"><span>Game Center · MuMu Tools</span><button class="btn btn-xs btn-ghost" data-home>Home</button></div><div class="pv-body"><div class="pv-store-grid"><div class="pv-store-tile"><div><strong>WASD Action Keymap</strong><small>Bind W/A/S/D + Space/J/K over screen</small></div><button class="btn btn-xs btn-primary" id="pv-load-wasd">Load</button></div><div class="pv-store-tile"><div><strong>Instagram Reels Keys</strong><small>↓/J next · ↑/K prev · Space pause · L like</small></div><button class="btn btn-xs btn-ig" id="pv-load-ig">Load</button></div><div class="pv-store-tile"><div><strong>Reels Auto-Scroll Macro</strong><small>Swipe up automatically every 3.5s</small></div><button class="btn btn-xs btn-emerald" id="pv-load-macro">Open</button></div><div class="pv-store-tile"><div><strong>Real 3D Gaming Backend</strong><small>Connect PC GPU or Oracle ARM64 ReDroid</small></div><button class="btn btn-xs btn-outline" id="pv-go-conn">Setup</button></div></div></div></div>`;
      this.root.querySelector('[data-home]').onclick = () => this.handleKey('HOME');
      this.root.querySelector('#pv-load-wasd').onclick = () => { document.getElementById('btn-toggle-keymap')?.click(); document.getElementById('btn-km-game')?.click(); };
      this.root.querySelector('#pv-load-ig').onclick = () => { document.getElementById('btn-toggle-keymap')?.click(); document.getElementById('btn-km-ig')?.click(); };
      this.root.querySelector('#pv-load-macro').onclick = () => { document.getElementById('btn-toggle-macro')?.click(); document.getElementById('btn-macro-reels')?.click(); };
      this.root.querySelector('#pv-go-conn').onclick = () => { document.getElementById('inspector')?.classList.remove('collapsed'); document.querySelector('.tab[data-tab="connect"]')?.click(); };
    }

    renderSettings(status) {
      this.root.innerHTML = `${status}<div class="pv-win"><div class="pv-hdr"><span>Android Settings</span><button class="btn btn-xs btn-ghost" data-home>Home</button></div><div class="pv-body"><div class="card"><strong>Wallpaper Theme</strong><div class="row"><button class="btn btn-xs ${this.wall === 'aurora' ? 'btn-emerald' : 'btn-ghost'}" data-w="aurora">Aurora</button><button class="btn btn-xs ${this.wall === 'violet' ? 'btn-emerald' : 'btn-ghost'}" data-w="violet">Violet</button><button class="btn btn-xs ${this.wall === 'ocean' ? 'btn-emerald' : 'btn-ghost'}" data-w="ocean">Ocean</button></div></div><div class="card"><strong>Display &amp; Performance</strong><p class="muted">Adjust Resolution, DPI, and FPS live in the MuMu Tune dialog.</p><button class="btn btn-sm btn-primary" id="pv-open-tune">Open MuMu Tune</button></div><div class="card"><strong>Connect Real Android OS</strong><p class="muted">Run real APKs &amp; native Google Play via Oracle ARM64 ReDroid, GitHub Codespaces, or local PC + Cloudflare Tunnel.</p><button class="btn btn-sm btn-outline" id="pv-open-adb">Open Connect Panel</button></div></div></div>`;
      this.root.querySelector('[data-home]').onclick = () => this.handleKey('HOME');
      this.root.querySelectorAll('[data-w]').forEach((b) => b.onclick = () => { this.wall = b.dataset.w; localStorage.setItem('clouddroid_wall', this.wall); this.renderSettings(status); });
      this.root.querySelector('#pv-open-tune').onclick = () => document.getElementById('btn-open-settings')?.click();
      this.root.querySelector('#pv-open-adb').onclick = () => { document.getElementById('inspector')?.classList.remove('collapsed'); document.querySelector('.tab[data-tab="connect"]')?.click(); };
    }

    renderFiles(status) {
      const items = [...this.installed].map((id) => `<div class="pv-store-tile"><strong>${this.esc(this.labelFor(id))}</strong><button class="btn btn-xs btn-ghost" data-o="${id}">Launch</button></div>`).join('');
      this.root.innerHTML = `${status}<div class="pv-win"><div class="pv-hdr"><span>Files &amp; APK Installer</span><button class="btn btn-xs btn-ghost" data-home>Home</button></div><div class="pv-body"><div class="card"><strong>Sideload an APK</strong><p class="muted">Drag &amp; drop any <code>.apk</code> onto the desktop (requires connected ADB device).</p><button class="btn btn-sm btn-emerald" id="pv-pick-apk">Choose .apk File</button></div><div class="pv-store-grid">${items}</div></div></div>`;
      this.root.querySelector('[data-home]').onclick = () => this.handleKey('HOME');
      this.root.querySelector('#pv-pick-apk').onclick = () => document.getElementById('apk-input')?.click();
      this.root.querySelectorAll('[data-o]').forEach((b) => b.onclick = () => this.openApp(b.dataset.o));
    }

    renderBrowser(status) {
      this.root.innerHTML = `${status}<div class="pv-win"><div class="pv-hdr"><span>Browser</span><button class="btn btn-xs btn-ghost" data-home>Home</button></div><div class="pv-body"><form class="row" id="pv-br-f"><input id="pv-br-url" type="text" placeholder="Enter URL or search (e.g. youtube.com)" /><button class="btn btn-sm btn-primary" type="submit">Go</button></form><div class="pv-store-grid"><button class="btn btn-sm btn-ig" data-u="https://www.instagram.com/">Instagram</button><button class="btn btn-sm btn-emerald" data-u="https://play.google.com/store/apps">Google Play</button><button class="btn btn-sm btn-ghost" data-u="https://www.youtube.com/">YouTube</button><button class="btn btn-sm btn-ghost" data-u="https://github.com/ashwin27-debug/web-android-emulator">GitHub Repo</button></div></div></div>`;
      this.root.querySelector('[data-home]').onclick = () => this.handleKey('HOME');
      this.root.querySelector('#pv-br-f').onsubmit = (e) => {
        e.preventDefault();
        const raw = this.root.querySelector('#pv-br-url').value.trim();
        if (!raw) return;
        const url = /^https?:\/\//i.test(raw) ? raw : (raw.includes('.') && !raw.includes(' ') ? `https://${raw}` : `https://www.google.com/search?q=${encodeURIComponent(raw)}`);
        window.open(url, '_blank', 'noopener,noreferrer');
      };
      this.root.querySelectorAll('[data-u]').forEach((b) => b.onclick = () => window.open(b.dataset.u, '_blank', 'noopener,noreferrer'));
    }

    renderRecents(status) {
      const list = this.openTabs.length ? this.openTabs.map((id) => `<div class="pv-store-tile"><strong>${this.esc(this.labelFor(id))}</strong><div class="row"><button class="btn btn-xs btn-primary" data-o="${id}">Switch</button><button class="btn btn-xs btn-danger" data-c="${id}">Close</button></div></div>`).join('') : '<p class="muted">No open apps yet — launch one from Home!</p>';
      this.root.innerHTML = `${status}<div class="pv-win"><div class="pv-hdr"><span>Recent Apps</span><button class="btn btn-xs btn-ghost" data-home>Home</button></div><div class="pv-body"><div class="pv-store-grid">${list}</div></div></div>`;
      this.root.querySelector('[data-home]').onclick = () => this.handleKey('HOME');
      this.root.querySelectorAll('[data-o]').forEach((b) => b.onclick = () => this.openApp(b.dataset.o));
      this.root.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => this.closeTab(b.dataset.c));
    }

    renderCalc(status) {
      const ks = ['C', '(', ')', '/', '7', '8', '9', '*', '4', '5', '6', '-', '1', '2', '3', '+', '0', '.', '←', '='];
      this.root.innerHTML = `${status}<div class="pv-win"><div class="pv-hdr"><span>Calculator</span><button class="btn btn-xs btn-ghost" data-home>Home</button></div><div class="pv-body" style="max-width:300px;margin:0 auto;width:100%"><div class="pv-calc-out" id="pv-co">${this.esc(this.calc)}</div><div class="pv-calc-k">${ks.map((k) => `<button class="${k === '=' ? 'eq' : '/*-+'.includes(k) ? 'op' : ''}" data-k="${k}">${k}</button>`).join('')}</div></div></div>`;
      this.root.querySelector('[data-home]').onclick = () => this.handleKey('HOME');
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

    renderNotes(status) {
      this.root.innerHTML = `${status}<div class="pv-win"><div class="pv-hdr"><span>Notes</span><button class="btn btn-xs btn-ghost" data-home>Home</button></div><div class="pv-body"><textarea id="pv-n" style="flex:1;min-height:260px;background:#06080d;color:#e2e8f0;border:1px solid rgba(255,255,255,.1);border-radius:10px;padding:12px;font:inherit;resize:none"></textarea></div></div>`;
      const ta = this.root.querySelector('#pv-n'); ta.value = this.note; ta.oninput = () => { this.note = ta.value; };
      this.root.querySelector('[data-home]').onclick = () => this.handleKey('HOME');
    }

    esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  }
  window.PreviewOS = PreviewOS;
})();