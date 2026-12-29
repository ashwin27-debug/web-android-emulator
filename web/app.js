(() => {
  'use strict';

  const FRAME_PNG = 0x01;
  const FRAME_H264 = 0x02;
  const MAX_LOG_LINES = 200;

  const $ = (id) => document.getElementById(id);

  const state = {
    baseUrl: localStorage.getItem('clouddroid_url') || '',
    token: sessionStorage.getItem('clouddroid_token') || '',
    connected: false,
    serial: null,
    devices: [],
    deviceWidth: 540,
    deviceHeight: 960,
    streamMode: 'screencap',
    fps: 8,
    liteRes: false,
    wsStream: null,
    wsLogcat: null,
    logPaused: false,
    logLevel: 'ALL',
    logFilter: '',
    logs: [],
    shellEnabled: false,
    previewLandscape: false,
    decoder: null,
    h264Buf: new Uint8Array(0),
    h264Configured: false,
    h264Sps: null,
    h264Pps: null,
    h264Ts: 0,
    pointerDown: null,
    decodingPng: false,
    pendingPng: null,
  };

  const els = {
    statusPill: $('status-pill'),
    statusText: $('status-text'),
    deviceSelect: $('device-select'),
    metrics: $('stream-metrics'),
    btnPreview: $('btn-preview-toggle'),
    btnStoreTop: $('btn-store-top'),
    btnLiteRes: $('btn-lite-res'),
    badgePlay: $('badge-play'),
    badgeGms: $('badge-gms'),
    badgeAurora: $('badge-aurora'),
    badgeFdroid: $('badge-fdroid'),
    storeSearch: $('store-search'),
    storeMsg: $('store-msg'),
    btnDrawer: $('btn-drawer-toggle'),
    inspector: $('inspector'),
    viewport: $('screen-viewport'),
    canvas: $('emulator-canvas'),
    previewRoot: $('preview-root'),
    touchLayer: $('touch-layer'),
    emptyOverlay: $('empty-overlay'),
    dropOverlay: $('drop-overlay'),
    previewBanner: $('preview-banner'),
    resLabel: $('res-label'),
    streamMode: $('stream-mode'),
    streamFps: $('stream-fps'),
    streamFpsVal: $('stream-fps-val'),
    backendUrl: $('backend-url'),
    backendToken: $('backend-token'),
    connectMsg: $('connect-msg'),
    deviceList: $('device-list'),
    adbAddress: $('adb-address'),
    apkDropzone: $('apk-dropzone'),
    apkInput: $('apk-input'),
    apkProgressWrap: $('apk-progress-wrap'),
    apkProgressBar: $('apk-progress-bar'),
    apkStatus: $('apk-status'),
    appsList: $('apps-list'),
    logcatView: $('logcat-view'),
    logFilter: $('log-filter'),
    btnLogPause: $('btn-log-pause'),
    infoModel: $('info-model'),
    infoAndroid: $('info-android'),
    infoAbi: $('info-abi'),
    infoRes: $('info-res'),
    infoDensity: $('info-density'),
    infoBattery: $('info-battery'),
    sendText: $('send-text-input'),
    openUrl: $('open-url-input'),
    shellBadge: $('shell-badge'),
    shellInput: $('shell-input'),
    shellOutput: $('shell-output'),
    toasts: $('toast-container'),
  };

  const ctx = els.canvas.getContext('2d');
  const preview = new window.PreviewOS(els.previewRoot, (lvl, msg) => pushLog(lvl, msg));

  function toast(msg, kind = 'info') {
    const t = document.createElement('div');
    t.className = `toast ${kind}`;
    t.textContent = msg;
    els.toasts.appendChild(t);
    setTimeout(() => t.remove(), 3400);
  }

  function setStatus(kind, label) {
    els.statusPill.className = `pill status-${kind}`;
    els.statusText.textContent = label;
  }

  function showInline(el, text, ok) {
    el.hidden = false;
    el.textContent = text;
    el.className = `msg ${ok ? 'ok' : 'err'}`;
  }

  function apiBase() {
    const raw = (state.baseUrl || '').trim().replace(/\/+$/, '');
    if (!raw && (location.protocol === 'http:' || location.protocol === 'https:')) {
      return location.origin;
    }
    return raw;
  }

  function wsUrl(path, params = {}) {
    const base = apiBase();
    const u = new URL(base + path);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    if (state.token) u.searchParams.set('token', state.token);
    Object.entries(params).forEach(([k, v]) => {
      if (v !== null && v !== undefined && v !== '') u.searchParams.set(k, String(v));
    });
    return u.toString();
  }

  async function apiFetch(path, options = {}) {
    const base = apiBase();
    if (!base) throw new Error('Set a Backend URL in the Connect tab first.');
    const headers = Object.assign({}, options.headers || {});
    if (state.token) headers['Authorization'] = `Bearer ${state.token}`;
    if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(options.json);
      delete options.json;
    }
    const resp = await fetch(`${base}${path}`, { ...options, headers });
    const ctype = resp.headers.get('content-type') || '';
    if (!resp.ok) {
      let detail = `HTTP ${resp.status}`;
      if (ctype.includes('application/json')) {
        const j = await resp.json().catch(() => null);
        if (j && j.error) detail = j.error;
      }
      throw new Error(detail);
    }
    return ctype.includes('application/json') ? resp.json() : resp;
  }

  function switchTab(name) {
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${name}`));
    els.inspector.classList.remove('collapsed');
  }

  function applyOrientation(w, h) {
    if (!w || !h) return;
    state.deviceWidth = w;
    state.deviceHeight = h;
    if (els.canvas.width !== w || els.canvas.height !== h) {
      els.canvas.width = w;
      els.canvas.height = h;
    }
    els.resLabel.textContent = `${w}×${h}`;
    const isPhone = h > w;
    els.viewport.classList.toggle('phone-mode', isPhone);
    els.viewport.classList.toggle('mumu-desktop', !isPhone);
    els.viewport.classList.toggle('landscape', !isPhone);
    els.viewport.style.aspectRatio = isPhone ? `${w} / ${h}` : '';
  }

  // ---- Interactive Preview Mode ----
  function togglePreview(force) {
    const next = typeof force === 'boolean' ? force : !preview.active;
    if (next) {
      disconnectSockets();
      state.connected = false;
      preview.start();
      els.emptyOverlay.hidden = true;
      els.previewBanner.hidden = false;
      els.btnPreview.textContent = 'Exit';
      setStatus('preview', 'UI Preview');
      els.metrics.hidden = true;
      els.deviceSelect.hidden = true;
      
    } else {
      preview.stop();
      els.previewBanner.hidden = true;
      els.btnPreview.textContent = 'Preview';
      if (!state.connected) {
        els.emptyOverlay.hidden = false;
        setStatus('idle', 'Ready');
      }
    }
  }

  // ---- H.264 Annex-B Splitter + WebCodecs Decoder ----
  function resetH264() {
    state.h264Buf = new Uint8Array(0);
    state.h264Configured = false;
    state.h264Sps = null;
    state.h264Pps = null;
    state.h264Ts = 0;
    if (state.decoder) {
      try { state.decoder.close(); } catch {}
      state.decoder = null;
    }
  }

  function concatBytes(a, b) {
    const out = new Uint8Array(a.length + b.length);
    out.set(a, 0);
    out.set(b, a.length);
    return out;
  }

  function findStartCode(data, from) {
    for (let i = from; i + 3 < data.length; i++) {
      if (data[i] === 0 && data[i + 1] === 0) {
        if (data[i + 2] === 1) return { idx: i, len: 3 };
        if (i + 3 < data.length && data[i + 2] === 0 && data[i + 3] === 1) return { idx: i, len: 4 };
      }
    }
    return null;
  }

  function spsToCodec(sps) {
    // sps[0] = 0x67, profile = sps[1], compat = sps[2], level = sps[3]
    if (!sps || sps.length < 4) return 'avc1.42E01E';
    const hex = (n) => n.toString(16).toUpperCase().padStart(2, '0');
    return `avc1.${hex(sps[1])}${hex(sps[2])}${hex(sps[3])}`;
  }

  function handleH264Chunk(chunk) {
    if (typeof window.VideoDecoder === 'undefined') {
      toast('Browser lacks WebCodecs — switching to Screencap PNG', 'warn');
      els.streamMode.value = 'screencap';
      sendWsCmd({ type: 'set_mode', mode: 'screencap' });
      return;
    }
    state.h264Buf = concatBytes(state.h264Buf, chunk);
    let pos = 0;
    const units = [];
    let first = findStartCode(state.h264Buf, 0);
    if (!first) return;
    while (first) {
      const next = findStartCode(state.h264Buf, first.idx + first.len);
      if (!next) {
        pos = first.idx;
        break;
      }
      units.push(state.h264Buf.slice(first.idx + first.len, next.idx));
      first = next;
    }
    state.h264Buf = state.h264Buf.slice(pos);

    for (const nal of units) {
      if (!nal.length) continue;
      const nalType = nal[0] & 0x1f;
      if (nalType === 7) state.h264Sps = nal;
      else if (nalType === 8) state.h264Pps = nal;

      if (!state.h264Configured && state.h264Sps && state.h264Pps) {
        try {
          state.decoder = new VideoDecoder({
            output: (frame) => {
              applyOrientation(frame.displayWidth, frame.displayHeight);
              ctx.drawImage(frame, 0, 0, els.canvas.width, els.canvas.height);
              frame.close();
            },
            error: (err) => {
              console.warn('VideoDecoder error:', err);
              resetH264();
            },
          });
          state.decoder.configure({ codec: spsToCodec(state.h264Sps), optimizeForLatency: true });
          state.h264Configured = true;
        } catch (err) {
          toast('H.264 decoder failed — switching to Screencap PNG', 'warn');
          els.streamMode.value = 'screencap';
          sendWsCmd({ type: 'set_mode', mode: 'screencap' });
          return;
        }
      }

      if (state.h264Configured && state.decoder && (nalType === 1 || nalType === 5 || nalType === 7 || nalType === 8)) {
        const prefix = new Uint8Array([0, 0, 0, 1]);
        const packet = concatBytes(prefix, nal);
        const isKey = nalType === 5 || nalType === 7 || nalType === 8;
        try {
          state.decoder.decode(new EncodedVideoChunk({
            type: isKey ? 'key' : 'delta',
            timestamp: state.h264Ts,
            data: packet,
          }));
          state.h264Ts += 33333;
        } catch {}
      }
    }
  }

  async function renderPngFrame(bytes) {
    if (state.decodingPng) {
      state.pendingPng = bytes;
      return;
    }
    state.decodingPng = true;
    try {
      const blob = new Blob([bytes], { type: 'image/png' });
      const bmp = await createImageBitmap(blob);
      applyOrientation(bmp.width, bmp.height);
      ctx.drawImage(bmp, 0, 0);
      bmp.close();
    } catch {} finally {
      state.decodingPng = false;
      if (state.pendingPng) {
        const next = state.pendingPng;
        state.pendingPng = null;
        renderPngFrame(next);
      }
    }
  }
  // ---- WebSocket Stream & Logcat ----
  function sendWsCmd(obj) {
    if (state.wsStream && state.wsStream.readyState === WebSocket.OPEN) {
      state.wsStream.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  function disconnectSockets() {
    if (state.wsStream) {
      try { state.wsStream.close(); } catch {}
      state.wsStream = null;
    }
    if (state.wsLogcat) {
      try { state.wsLogcat.close(); } catch {}
      state.wsLogcat = null;
    }
    resetH264();
  }

  function startStream() {
    if (!state.serial) return;
    if (state.wsStream) {
      try { state.wsStream.close(); } catch {}
      state.wsStream = null;
    }
    resetH264();
    const url = wsUrl('/ws/stream', {
      serial: state.serial,
      mode: state.streamMode,
      fps: state.fps,
    });
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    state.wsStream = ws;

    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.type === 'hello') {
          preview.stop();
          els.previewBanner.hidden = true;
          els.btnPreview.textContent = 'Preview';
          els.emptyOverlay.hidden = true;
          applyOrientation(msg.width, msg.height);
          setStatus('live', `Live · ${msg.serial}`);
          els.metrics.hidden = false;
        } else if (msg.type === 'dims') {
          applyOrientation(msg.width, msg.height);
        } else if (msg.type === 'stats') {
          const fpsTxt = msg.fps !== undefined ? `${msg.fps} fps` : msg.mode.toUpperCase();
          els.metrics.textContent = `${fpsTxt} · ${msg.kbps || 0} kbps`;
        } else if (msg.type === 'mode_fallback') {
          els.streamMode.value = msg.mode;
          state.streamMode = msg.mode;
          resetH264();
          toast(msg.reason, 'warn');
        } else if (msg.type === 'error') {
          toast(msg.message, 'err');
        }
        return;
      }
      const bytes = new Uint8Array(ev.data);
      if (bytes.length < 2) return;
      const type = bytes[0];
      const payload = bytes.subarray(1);
      if (type === FRAME_PNG) renderPngFrame(payload);
      else if (type === FRAME_H264) handleH264Chunk(payload);
    };

    ws.onclose = () => {
      if (state.wsStream === ws) {
        state.wsStream = null;
        els.metrics.hidden = true;
        if (state.connected && !preview.active) setStatus('error', 'Stream closed');
      }
    };
  }

  function startLogcat() {
    if (!state.serial) return;
    if (state.wsLogcat) {
      try { state.wsLogcat.close(); } catch {}
      state.wsLogcat = null;
    }
    const ws = new WebSocket(wsUrl('/ws/logcat', { serial: state.serial }));
    state.wsLogcat = ws;
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'log') pushLog(msg.level, msg.line);
        else if (msg.type === 'error') pushLog('E', msg.message);
      } catch {}
    };
  }

  // ---- Backend Connection ----
  async function connectBackend({ quiet = false } = {}) {
    state.baseUrl = els.backendUrl.value.trim();
    state.token = els.backendToken.value.trim();
    localStorage.setItem('clouddroid_url', state.baseUrl);
    if (state.token) sessionStorage.setItem('clouddroid_token', state.token);
    else sessionStorage.removeItem('clouddroid_token');

    setStatus('connecting', 'Connecting…');
    try {
      const status = await apiFetch('/api/status');
      state.connected = true;
      state.devices = status.devices || [];
      state.serial = status.selected_serial || null;
      state.shellEnabled = Boolean(status.shell_enabled);
      els.shellBadge.textContent = state.shellEnabled ? 'Enabled' : 'Disabled';
      els.shellBadge.className = `tag ${state.shellEnabled ? 'tag-emerald' : ''}`;
      renderDevices();

      if (status.device) renderDeviceInfo(status.device);

      if (!status.adb_available) {
        setStatus('error', 'ADB not found');
        showInline(els.connectMsg, 'Bridge online, but adb is not installed on that host.', false);
        return;
      }
      if (!state.serial) {
        setStatus('idle', 'No ADB device');
        showInline(els.connectMsg, 'Bridge online! Start ReDroid / emulator or run ADB Connect below.', true);
        return;
      }
      showInline(els.connectMsg, `Connected to ${state.serial}`, true);
      startStream();
      startLogcat();
      refreshApps();
      refreshStoreStatus();
      if (!quiet) toast(`Connected to ${state.serial}`, 'ok');
    } catch (err) {
      state.connected = false;
      setStatus('error', 'Offline');
      if (!quiet) {
        showInline(els.connectMsg, `Connection failed: ${err.message}`, false);
        toast(err.message, 'err');
      } else {
        setStatus('idle', 'Ready');
      }
    }
  }

  function disconnectBackend() {
    disconnectSockets();
    state.connected = false;
    state.serial = null;
    els.metrics.hidden = true;
    els.deviceSelect.hidden = true;
    if (!preview.active) {
      els.emptyOverlay.hidden = false;
      setStatus('idle', 'Ready');
    }
    showInline(els.connectMsg, 'Disconnected from bridge.', true);
  }

  function renderDevices() {
    const online = state.devices.filter((d) => d.state === 'device');
    els.deviceSelect.hidden = online.length === 0;
    els.deviceSelect.innerHTML = online
      .map((d) => `<option value="${esc(d.serial)}" ${d.serial === state.serial ? 'selected' : ''}>${esc(d.model || d.serial)}</option>`)
      .join('');

    if (!state.devices.length) {
      els.deviceList.innerHTML = '<div class="muted small">No ADB devices detected yet.</div>';
      return;
    }
    els.deviceList.innerHTML = '';
    for (const d of state.devices) {
      const row = document.createElement('div');
      row.className = 'list-item';
      const active = d.serial === state.serial;
      row.innerHTML = `
        <div class="list-item-main">
          <div class="list-item-title">${esc(d.serial)}</div>
          <div class="list-item-sub">${esc(d.state)}${d.model ? ' · ' + esc(d.model) : ''}</div>
        </div>
        <div class="list-item-actions">
          ${d.state === 'device' ? `<button class="btn btn-xs ${active ? 'btn-primary' : 'btn-ghost'}">${active ? 'Active' : 'Use'}</button>` : ''}
        </div>
      `;
      const btn = row.querySelector('button');
      if (btn) {
        btn.addEventListener('click', async () => {
          await apiFetch('/api/devices/select', { method: 'POST', json: { serial: d.serial } });
          state.serial = d.serial;
          renderDevices();
          startStream();
          startLogcat();
          refreshApps();
          refreshInfo();
        });
      }
      els.deviceList.appendChild(row);
    }
  }

  function renderDeviceInfo(info) {
    if (!info) return;
    els.infoModel.textContent = `${info.manufacturer || ''} ${info.model || ''}`.trim() || '—';
    els.infoAndroid.textContent = `${info.android_version} (API ${info.sdk})`;
    els.infoAbi.textContent = info.abi || '—';
    els.infoRes.textContent = `${info.width}×${info.height}`;
    els.infoDensity.textContent = info.density ? `${info.density} dpi` : '—';
    els.infoBattery.textContent = info.battery !== null && info.battery !== undefined ? `${info.battery}%` : '—';
    applyOrientation(info.width, info.height);
  }

  async function refreshInfo() {
    if (!state.connected || !state.serial) return;
    try {
      const res = await apiFetch(`/api/device/info?serial=${encodeURIComponent(state.serial)}`);
      renderDeviceInfo(res.device);
    } catch (err) {
      toast(err.message, 'err');
    }
  }

  // ---- Apps & APK ----
  async function refreshApps() {
    if (!state.connected || !state.serial) return;
    try {
      const res = await apiFetch(`/api/apps?serial=${encodeURIComponent(state.serial)}`);
      const pkgs = res.packages || [];
      if (!pkgs.length) {
        els.appsList.innerHTML = '<div class="muted small">No third-party APKs installed yet.</div>';
        return;
      }
      els.appsList.innerHTML = '';
      for (const pkg of pkgs) {
        const row = document.createElement('div');
        row.className = 'list-item';
        row.innerHTML = `
          <div class="list-item-main"><div class="list-item-title" title="${esc(pkg)}">${esc(pkg)}</div></div>
          <div class="list-item-actions">
            <button class="btn btn-xs btn-ghost" data-act="launch">Open</button>
            <button class="btn btn-xs btn-danger" data-act="uninstall">Del</button>
          </div>
        `;
        row.querySelector('[data-act="launch"]').addEventListener('click', async () => {
          try {
            await apiFetch(`/api/apps/${encodeURIComponent(pkg)}/launch?serial=${encodeURIComponent(state.serial)}`, { method: 'POST' });
            toast(`Launched ${pkg}`, 'ok');
          } catch (e) { toast(e.message, 'err'); }
        });
        row.querySelector('[data-act="uninstall"]').addEventListener('click', async () => {
          if (!confirm(`Uninstall ${pkg}?`)) return;
          try {
            await apiFetch(`/api/apps/${encodeURIComponent(pkg)}?serial=${encodeURIComponent(state.serial)}`, { method: 'DELETE' });
            toast(`Uninstalled ${pkg}`, 'ok');
            refreshApps();
          } catch (e) { toast(e.message, 'err'); }
        });
        els.appsList.appendChild(row);
      }
    } catch (err) {
      els.appsList.innerHTML = `<div class="muted small">${esc(err.message)}</div>`;
    }
  }

  function uploadApk(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.apk')) {
      toast('Please choose a .apk file', 'err');
      return;
    }
    if (!state.connected || !state.serial) {
      switchTab('store');
      showInline(els.apkStatus, 'Connect a real Android device before installing APKs.', false);
      toast('Connect an ADB device first', 'warn');
      return;
    }
    switchTab('store');
    els.apkProgressWrap.hidden = false;
    els.apkProgressBar.style.width = '0%';
    showInline(els.apkStatus, `Uploading ${file.name}…`, true);

    const fd = new FormData();
    fd.append('apk', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${apiBase()}/api/apk/upload?serial=${encodeURIComponent(state.serial)}`);
    if (state.token) xhr.setRequestHeader('Authorization', `Bearer ${state.token}`);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        const pct = Math.round((ev.loaded / ev.total) * 100);
        els.apkProgressBar.style.width = `${pct}%`;
        if (pct === 100) showInline(els.apkStatus, `Installing ${file.name} via ADB…`, true);
      }
    };
    xhr.onload = () => {
      let res = {};
      try { res = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300 && res.ok) {
        showInline(els.apkStatus, `Installed ${file.name} — ${res.output || 'Success'}`, true);
        toast(`Installed ${file.name}`, 'ok');
        refreshApps();
      } else {
        showInline(els.apkStatus, `Install failed: ${res.error || res.output || xhr.statusText}`, false);
        toast('APK install failed', 'err');
      }
      setTimeout(() => { els.apkProgressWrap.hidden = true; }, 1200);
    };
    xhr.onerror = () => {
      showInline(els.apkStatus, 'Network error during APK upload', false);
      els.apkProgressWrap.hidden = true;
    };
    xhr.send(fd);
  }

  // ---- Logcat ----
  function pushLog(level, line) {
    if (state.logPaused) return;
    state.logs.push({ level: (level || 'I').toUpperCase(), line });
    if (state.logs.length > MAX_LOG_LINES) state.logs.shift();
    if (matchesLog(level, line)) appendLogDom(level, line);
  }

  function matchesLog(level, line) {
    if (state.logLevel !== 'ALL' && level !== state.logLevel) return false;
    if (state.logFilter && !line.toLowerCase().includes(state.logFilter)) return false;
    return true;
  }

  function appendLogDom(level, line) {
    const div = document.createElement('div');
    div.className = `log-line lvl-${level}`;
    div.textContent = line;
    els.logcatView.appendChild(div);
    while (els.logcatView.childElementCount > MAX_LOG_LINES) els.logcatView.firstChild.remove();
    els.logcatView.scrollTop = els.logcatView.scrollHeight;
  }

  function renderLogs() {
    els.logcatView.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const entry of state.logs) {
      if (!matchesLog(entry.level, entry.line)) continue;
      const div = document.createElement('div');
      div.className = `log-line lvl-${entry.level}`;
      div.textContent = entry.line;
      frag.appendChild(div);
    }
    els.logcatView.appendChild(frag);
    els.logcatView.scrollTop = els.logcatView.scrollHeight;
  }

  // ---- Input Mapping (accounts for object-fit: contain) ----
  function mapPointerToDevice(ev) {
    const rect = els.canvas.getBoundingClientRect();
    const dw = state.deviceWidth || els.canvas.width || 720;
    const dh = state.deviceHeight || els.canvas.height || 1280;
    const scale = Math.min(rect.width / dw, rect.height / dh);
    const drawnW = dw * scale;
    const drawnH = dh * scale;
    const offsetX = rect.left + (rect.width - drawnW) / 2;
    const offsetY = rect.top + (rect.height - drawnH) / 2;
    const x = Math.round(((ev.clientX - offsetX) / drawnW) * dw);
    const y = Math.round(((ev.clientY - offsetY) / drawnH) * dh);
    return { x: Math.max(0, Math.min(dw, x)), y: Math.max(0, Math.min(dh, y)) };
  }

  function spawnRipple(clientX, clientY) {
    const rect = els.touchLayer.getBoundingClientRect();
    const el = document.createElement('div');
    el.className = 'touch-ripple';
    el.style.left = `${clientX - rect.left}px`;
    el.style.top = `${clientY - rect.top}px`;
    els.touchLayer.appendChild(el);
    setTimeout(() => el.remove(), 450);
  }

  function sendKey(key) {
    if (preview.active) {
      preview.handleKey(key);
      return;
    }
    if (!state.connected || !state.serial) {
      toast('No active Android device', 'warn');
      return;
    }
    if (!sendWsCmd({ type: 'key', key })) {
      apiFetch(`/api/input/key?serial=${encodeURIComponent(state.serial)}`, { method: 'POST', json: { key } })
        .catch((e) => toast(e.message, 'err'));
    }
  }

  function esc(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ---- Wire Events ----
  els.canvas.addEventListener('pointerdown', (ev) => {
    if (!state.connected || !state.serial || preview.active) return;
    els.canvas.focus();
    const pt = mapPointerToDevice(ev);
    state.pointerDown = { ...pt, t: performance.now() };
    spawnRipple(ev.clientX, ev.clientY);
    els.canvas.setPointerCapture(ev.pointerId);
  });

  els.canvas.addEventListener('pointerup', (ev) => {
    if (!state.pointerDown) return;
    const end = mapPointerToDevice(ev);
    const start = state.pointerDown;
    const dt = Math.max(40, Math.round(performance.now() - start.t));
    state.pointerDown = null;
    const dist = Math.hypot(end.x - start.x, end.y - start.y);
    if (dist < 14) {
      if (window.mumuTools) window.mumuTools.recordTap(Math.round((end.x / (state.deviceWidth || 540)) * 100), Math.round((end.y / (state.deviceHeight || 960)) * 100));
      if (!sendWsCmd({ type: 'tap', x: end.x, y: end.y })) {
        apiFetch(`/api/input/tap?serial=${encodeURIComponent(state.serial)}`, { method: 'POST', json: { x: end.x, y: end.y } }).catch(() => {});
      }
    } else {
      const dw = state.deviceWidth || 540, dh = state.deviceHeight || 960;
      if (window.mumuTools) window.mumuTools.recordSwipe(Math.round((start.x / dw) * 100), Math.round((start.y / dh) * 100), Math.round((end.x / dw) * 100), Math.round((end.y / dh) * 100), Math.min(1200, dt));
      const cmd = { type: 'swipe', x1: start.x, y1: start.y, x2: end.x, y2: end.y, duration_ms: Math.min(1200, dt) };
      if (!sendWsCmd(cmd)) {
        apiFetch(`/api/input/swipe?serial=${encodeURIComponent(state.serial)}`, { method: 'POST', json: cmd }).catch(() => {});
      }
    }
  });

  els.canvas.addEventListener('keydown', (ev) => {
    if (!state.connected || !state.serial || preview.active) return;
    if (window.mumuTools && window.mumuTools.active.keymaps.length) return;
    const map = { Enter: 'ENTER', Backspace: 'DEL', Escape: 'BACK', Tab: 'TAB', ArrowUp: 'DPAD_UP', ArrowDown: 'DPAD_DOWN', ArrowLeft: 'DPAD_LEFT', ArrowRight: 'DPAD_RIGHT' };
    if (map[ev.key]) {
      ev.preventDefault();
      sendKey(map[ev.key]);
    } else if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      sendWsCmd({ type: 'text', text: ev.key });
    }
  });

  document.querySelectorAll('[data-key]').forEach((btn) => {
    btn.addEventListener('click', () => sendKey(btn.dataset.key));
  });

  $('btn-rotate').addEventListener('click', async () => {
    if (window.mumuTools && (!state.connected || preview.active)) {
      const next = window.mumuTools.active.mode === 'phone' ? 'game' : 'phone';
      window.mumuTools.setOrientationMode(next);
      return;
    }
    if (!state.connected || !state.serial) return;
    try {
      await apiFetch(`/api/device/rotate?serial=${encodeURIComponent(state.serial)}`, { method: 'POST', json: {} });
      setTimeout(refreshInfo, 500);
    } catch (e) { toast(e.message, 'err'); }
  });

  $('btn-screenshot').addEventListener('click', async () => {
    if (preview.active) { toast('Connect a real Android device to export screenshots', 'warn'); return; }
    if (!state.connected || !state.serial) return;
    try {
      const resp = await apiFetch(`/api/screenshot?serial=${encodeURIComponent(state.serial)}`);
      const blob = await resp.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `clouddroid_${Date.now()}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast('Screenshot saved', 'ok');
    } catch (e) { toast(e.message, 'err'); }
  });

  $('btn-reconnect')?.addEventListener('click', () => connectBackend());
  els.btnPreview.addEventListener('click', () => togglePreview());
  $('btn-start-preview').addEventListener('click', () => togglePreview(true));
  $('btn-open-connect').addEventListener('click', () => switchTab('connect'));
  els.btnDrawer.addEventListener('click', () => els.inspector.classList.toggle('collapsed'));

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });

  els.streamMode.addEventListener('change', () => {
    state.streamMode = els.streamMode.value;
    resetH264();
    sendWsCmd({ type: 'set_mode', mode: state.streamMode });
  });
  els.streamFps.addEventListener('input', () => {
    state.fps = Number(els.streamFps.value);
    els.streamFpsVal.textContent = String(state.fps);
    sendWsCmd({ type: 'set_fps', fps: state.fps });
  });

  $('btn-connect').addEventListener('click', () => connectBackend());
  $('btn-disconnect').addEventListener('click', () => disconnectBackend());
  $('btn-adb-connect').addEventListener('click', async () => {
    const addr = els.adbAddress.value.trim();
    if (!addr) return;
    try {
      const res = await apiFetch('/api/devices/connect', { method: 'POST', json: { address: addr } });
      showInline(els.connectMsg, res.output || 'Connected', true);
      await connectBackend({ quiet: true });
    } catch (e) { showInline(els.connectMsg, e.message, false); }
  });

  els.deviceSelect.addEventListener('change', async () => {
    const next = els.deviceSelect.value;
    if (!next) return;
    state.serial = next;
    await apiFetch('/api/devices/select', { method: 'POST', json: { serial: next } }).catch(() => {});
    startStream();
    startLogcat();
    refreshApps();
    refreshInfo();
  });

  // Drag & drop APK anywhere on stage/dropzone
  ['dragenter', 'dragover'].forEach((evName) => {
    els.viewport.addEventListener(evName, (e) => { e.preventDefault(); els.dropOverlay.hidden = false; });
    els.apkDropzone.addEventListener(evName, (e) => { e.preventDefault(); els.apkDropzone.classList.add('over'); });
  });
  ['dragleave', 'drop'].forEach((evName) => {
    els.viewport.addEventListener(evName, (e) => { e.preventDefault(); els.dropOverlay.hidden = true; });
    els.apkDropzone.addEventListener(evName, (e) => { e.preventDefault(); els.apkDropzone.classList.remove('over'); });
  });
  els.viewport.addEventListener('drop', (e) => { const f = e.dataTransfer?.files?.[0]; if (f) uploadApk(f); });
  els.apkDropzone.addEventListener('drop', (e) => { const f = e.dataTransfer?.files?.[0]; if (f) uploadApk(f); });
  els.apkInput.addEventListener('change', () => { const f = els.apkInput.files?.[0]; if (f) uploadApk(f); els.apkInput.value = ''; });
  $('btn-refresh-apps').addEventListener('click', refreshApps);
  $('btn-refresh-info').addEventListener('click', refreshInfo);

  // Text / URL / Shell
  $('btn-send-text').addEventListener('click', async () => {
    const text = els.sendText.value;
    if (!text || !state.connected || !state.serial) return;
    try {
      await apiFetch(`/api/input/text?serial=${encodeURIComponent(state.serial)}`, { method: 'POST', json: { text } });
      els.sendText.value = '';
      toast('Text sent to Android', 'ok');
    } catch (e) { toast(e.message, 'err'); }
  });
  els.sendText.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-send-text').click(); });

  $('btn-open-url').addEventListener('click', async () => {
    const url = els.openUrl.value.trim();
    if (!url || !state.connected || !state.serial) return;
    try {
      await apiFetch(`/api/device/open-url?serial=${encodeURIComponent(state.serial)}`, { method: 'POST', json: { url } });
      toast('Opened URL on device', 'ok');
    } catch (e) { toast(e.message, 'err'); }
  });

  $('btn-shell-run').addEventListener('click', async () => {
    const command = els.shellInput.value.trim();
    if (!command) return;
    try {
      const res = await apiFetch(`/api/shell?serial=${encodeURIComponent(state.serial || '')}`, { method: 'POST', json: { command } });
      els.shellOutput.hidden = false;
      els.shellOutput.textContent = (res.stdout || '') + (res.stderr ? `\n[stderr]\n${res.stderr}` : '');
    } catch (e) {
      els.shellOutput.hidden = false;
      els.shellOutput.textContent = e.message;
    }
  });

  // Logcat controls
  document.querySelectorAll('#level-chips .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#level-chips .chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      state.logLevel = chip.dataset.lvl;
      renderLogs();
    });
  });
  els.logFilter.addEventListener('input', () => { state.logFilter = els.logFilter.value.trim().toLowerCase(); renderLogs(); });
  els.btnLogPause.addEventListener('click', () => { state.logPaused = !state.logPaused; els.btnLogPause.textContent = state.logPaused ? 'Resume' : 'Pause'; });
  $('btn-log-clear').addEventListener('click', () => { state.logs = []; els.logcatView.innerHTML = ''; });
  $('btn-log-copy').addEventListener('click', async () => {
    await navigator.clipboard.writeText(state.logs.map((l) => l.line).join('\n')).catch(() => {});
    toast('Logs copied', 'ok');
  });

  // Copy buttons in guide
  document.querySelectorAll('.copy-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(btn.dataset.copy).catch(() => {});
      const prev = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = prev; }, 1200);
    });
  });

  // ---- Play Store / Aurora / F-Droid ----
  function setStoreBadge(el, label, ok) {
    el.textContent = `${label}: ${ok ? 'Installed' : 'No'}`;
    el.className = `tag ${ok ? 'tag-emerald' : ''}`;
  }

  async function refreshStoreStatus() {
    if (!state.connected || !state.serial) return;
    try {
      const s = await apiFetch(`/api/store/status?serial=${encodeURIComponent(state.serial)}`);
      setStoreBadge(els.badgePlay, 'Google Play', s.play_store);
      setStoreBadge(els.badgeGms, 'GMS', s.play_services);
      setStoreBadge(els.badgeAurora, 'Aurora', s.aurora_store);
      setStoreBadge(els.badgeFdroid, 'F-Droid', s.fdroid);
      if (s.gsf_android_id) showInline(els.storeMsg, `GSF ID for Play Protect: ${s.gsf_android_id}`, true);
    } catch (e) {
      showInline(els.storeMsg, e.message, false);
    }
  }

  function parsePlayQuery(raw) {
    const q = (raw || '').trim();
    const m = q.match(/[?&]id=([a-zA-Z0-9._]+)/);
    return m ? m[1] : q;
  }

  function openPlayWeb(query = '') {
    const q = parsePlayQuery(query);
    let url = 'https://play.google.com/store/apps';
    if (q && /^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)+$/.test(q)) {
      url = `https://play.google.com/store/apps/details?id=${encodeURIComponent(q)}`;
    } else if (q) {
      url = `https://play.google.com/store/search?q=${encodeURIComponent(q)}&c=apps`;
    }
    window.open(url, 'clouddroid_play', 'width=430,height=840,menubar=no,toolbar=no,location=yes,status=no');
    toast('Opened official Google Play Store (connect ADB for APK installs)', 'ok');
  }

  async function openStore(target, query = '') {
    const q = parsePlayQuery(query);
    if (!state.connected || !state.serial) {
      if (q || target === 'play') {
        openPlayWeb(q);
      } else if (preview.active) {
        preview.openApp('store');
      } else {
        switchTab('store');
        toast('Connect ADB for real installs, or click Browse Google Play Web', 'info');
      }
      return;
    }
    try {
      const res = await apiFetch(`/api/store/open?serial=${encodeURIComponent(state.serial)}`, { method: 'POST', json: { target, query: q } });
      toast(q ? `Opened store: ${q}` : 'Opened store on device', 'ok');
      if (res && res.output && res.output.toLowerCase().includes('error')) showInline(els.storeMsg, res.output, false);
    } catch (e) {
      showInline(els.storeMsg, e.message, false);
      toast(e.message, 'err');
    }
  }

  async function installOfficialStore(kind) {
    if (!state.connected || !state.serial) {
      showInline(els.storeMsg, 'Connect an Android device first.', false);
      return;
    }
    showInline(els.storeMsg, `Downloading & installing official ${kind === 'aurora' ? 'Aurora Store' : 'F-Droid'}…`, true);
    try {
      const res = await apiFetch(`/api/store/install?serial=${encodeURIComponent(state.serial)}`, { method: 'POST', json: { kind } });
      showInline(els.storeMsg, `Installed ${res.filename || kind}! Open it on the device.`, true);
      toast(`Installed ${kind}`, 'ok');
      refreshStoreStatus();
      refreshApps();
    } catch (e) {
      showInline(els.storeMsg, e.message, false);
      toast('Install failed', 'err');
    }
  }

  els.btnStoreTop.addEventListener('click', () => {
    if (preview.active) preview.openApp('store');
    else switchTab('store');
  });
  $('btn-store-refresh').addEventListener('click', refreshStoreStatus);
  $('btn-open-play').addEventListener('click', () => openStore('play'));
  $('btn-open-play-web').addEventListener('click', () => openPlayWeb(els.storeSearch.value));
  $('btn-open-aurora').addEventListener('click', () => openStore('aurora'));
  $('btn-store-search').addEventListener('click', () => openStore('auto', els.storeSearch.value.trim()));
  els.storeSearch.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-store-search').click(); });
  $('btn-install-aurora').addEventListener('click', () => installOfficialStore('aurora'));
  $('btn-install-fdroid').addEventListener('click', () => installOfficialStore('fdroid'));

  els.btnLiteRes.addEventListener('click', async () => {
    if (preview.active) { toast('Preview already runs in ultra-light mode', 'ok'); return; }
    if (!state.connected || !state.serial) { toast('Connect a device to toggle 540×960 Lite mode', 'warn'); return; }
    state.liteRes = !state.liteRes;
    els.btnLiteRes.classList.toggle('active', state.liteRes);
    try {
      const res = await apiFetch(`/api/device/lite?serial=${encodeURIComponent(state.serial)}`, { method: 'POST', json: { enabled: state.liteRes } });
      applyOrientation(res.width, res.height);
      toast(state.liteRes ? 'Lite 540×960 enabled' : 'Display reset to default', 'ok');
    } catch (e) {
      state.liteRes = !state.liteRes;
      els.btnLiteRes.classList.toggle('active', state.liteRes);
      toast(e.message, 'err');
    }
  });

  // ---- Instagram Launcher & MuMu Tools ----
  async function launchInstagram() {
    if (state.connected && state.serial) {
      try {
        await apiFetch(`/api/apps/com.instagram.android/launch?serial=${encodeURIComponent(state.serial)}`, { method: 'POST' });
        toast('Launched Instagram app', 'ok');
        return;
      } catch {
        openStore('auto', 'com.instagram.android');
        toast('Opening Instagram in store…', 'info');
        return;
      }
    }
    window.open('https://www.instagram.com/', 'clouddroid_ig', 'width=412,height=840,menubar=no,toolbar=no,location=yes,status=no');
    toast('Opened Instagram in phone-sized window (connect ADB for native APK)', 'ok');
  }

  $('btn-ig-top').addEventListener('click', launchInstagram);
  $('btn-open-ig-empty').addEventListener('click', launchInstagram);
  $('btn-install-ig-store').addEventListener('click', () => openStore('auto', 'com.instagram.android'));
  $('btn-apk-rail').addEventListener('click', () => els.apkInput.click());

  function pctToDev(xp, yp) {
    const dw = state.deviceWidth || 540, dh = state.deviceHeight || 960;
    return { x: Math.round((xp / 100) * dw), y: Math.round((yp / 100) * dh) };
  }
  function ripplePct(xp, yp) {
    const r = els.touchLayer.getBoundingClientRect();
    spawnRipple(r.left + (xp / 100) * r.width, r.top + (yp / 100) * r.height);
  }

  if (window.MuMuTools) {
    window.mumuTools = new window.MuMuTools({
      sendTapPct: (xp, yp) => {
        ripplePct(xp, yp);
        if (state.connected && state.serial) {
          const p = pctToDev(xp, yp);
          if (!sendWsCmd({ type: 'tap', x: p.x, y: p.y })) {
            apiFetch(`/api/input/tap?serial=${encodeURIComponent(state.serial)}`, { method: 'POST', json: p }).catch(() => {});
          }
        }
      },
      sendSwipePct: (x1p, y1p, x2p, y2p, dur) => {
        ripplePct(x1p, y1p);
        setTimeout(() => ripplePct(x2p, y2p), Math.min(250, Math.round((dur || 220) / 2)));
        if (state.connected && state.serial) {
          const a = pctToDev(x1p, y1p), b = pctToDev(x2p, y2p);
          const cmd = { type: 'swipe', x1: a.x, y1: a.y, x2: b.x, y2: b.y, duration_ms: dur || 220 };
          if (!sendWsCmd(cmd)) {
            apiFetch(`/api/input/swipe?serial=${encodeURIComponent(state.serial)}`, { method: 'POST', json: cmd }).catch(() => {});
          }
        }
      },
      setMode: (mode, w, h, dpi) => {
        applyOrientation(w, h);
        els.resLabel.textContent = `${w}×${h} · ${dpi}dpi`;
      },
      setFps: (fps) => {
        state.fps = fps;
        els.streamFps.value = String(fps);
        els.streamFpsVal.textContent = String(fps);
        sendWsCmd({ type: 'set_fps', fps });
      },
      applyDisplay: async (w, h, dpi) => {
        if (!state.connected || !state.serial) return;
        try {
          const res = await apiFetch(`/api/device/display?serial=${encodeURIComponent(state.serial)}`, { method: 'POST', json: { width: w, height: h, density: dpi } });
          applyOrientation(res.width, res.height);
        } catch (e) { toast(e.message, 'err'); }
      },
      resetDisplay: async () => {
        if (!state.connected || !state.serial) return;
        await apiFetch(`/api/device/display?serial=${encodeURIComponent(state.serial)}`, { method: 'POST', json: { reset: true } }).catch(() => {});
      },
      toast,
    });
  }

  // Also avoid triggering global keymaps while typing on canvas when not editing
  // Init
  els.backendUrl.value = state.baseUrl;
  els.backendToken.value = state.token;
  const isStaticHost = !state.baseUrl && (
    location.hostname.endsWith('.github.io') ||
    location.hostname.endsWith('.pages.dev') ||
    location.hostname.endsWith('.netlify.app')
  );
  // Boot straight into the MuMu Web Desktop so the player feels instant & alive
  preview.start();
  els.emptyOverlay.hidden = true;
  els.previewBanner.hidden = false;
  setStatus('preview', 'UI Preview');
  if (!isStaticHost && (location.protocol === 'http:' || location.protocol === 'https:')) {
    connectBackend({ quiet: true });
  }
})();