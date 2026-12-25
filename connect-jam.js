/* =========================================================================
   NOCTRA CONNECT (Devices + Audio Output Switcher) & NOCTRA JAM (Shared Rooms)
   v1.2.0 — Desktop Popover & Mobile Bottom Sheet + Background Connect Standby
   + HTTPS QR Deep Links & Built-In Camera QR Scanner
   ========================================================================= */
(function () {
  'use strict';

  const DEVICE_NAME_KEY = 'noctra_connect_device_name_v1';
  const AUDIO_SINK_KEY = 'noctra_audio_sink_id_v1';
  const MAX_JAM_USERS = 32;

  let activeTab = 'devices'; // 'devices' | 'jam'
  let drawerOpen = false;
  let qrScannerOpen = false;
  let qrCamStream = null;
  let qrScanRaf = 0;
  let audioOutputs = [];
  let selectedSinkId = localStorage.getItem(AUDIO_SINK_KEY) || 'default';

  // ── Realtime WebSocket Multiplexer (Connect + Jam) ────────────────────────
  let ws = null;
  let wsHb = null;
  let wsTokenTimer = null;
  let wsReconnect = null;
  let wsRef = 1;
  let wsConnected = false;
  let wsConnecting = false;
  let audioPermissionAttempted = false;

  // ── Noctra Connect State ──────────────────────────────────────────────────
  let connectTopic = '';
  let connectJoined = false;
  let connectDevices = new Map(); // deviceId -> presence payload
  let remoteTargetDeviceId = null; // when controlling ANOTHER device
  let remoteGraceTimer = null;
  let lastBroadcastSig = '';
  let applyingRemote = false;

  // ── Noctra Jam State ──────────────────────────────────────────────────────
  let jamState = {
    active: false,
    code: '',
    topic: '',
    joined: false,
    isHost: false,
    mode: 'online', // 'online' | 'room'
    allowGuestControl: false,
    hostDeviceId: '',
    hostName: '',
    participants: new Map(),
    queue: [],
    nowPlaying: null,
    isPlaying: false,
    position: 0,
    updatedAt: 0
  };
  let jamDraftMode = 'online';
  let jamSyncTimer = null;
  let jamSearchResults = [];

  /* ── Helpers ─────────────────────────────────────────────────────────── */
  function getLang() {
    const l = (localStorage.getItem('riff_ui_lang') || localStorage.getItem('muriel_ui_lang') || navigator.language || 'ru').toLowerCase();
    if (l.startsWith('uk')) return 'uk';
    if (l.startsWith('en')) return 'en';
    return 'ru';
  }
  function tr(en, ru, uk) {
    const l = getLang();
    if (l === 'ru') return ru || en;
    if (l === 'uk') return uk || ru || en;
    return en;
  }
  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function toast(msg, kind = 'info') {
    try {
      if (typeof window.showToast === 'function') window.showToast(msg, kind);
      else if (window.MurielCore && typeof window.MurielCore.toast === 'function') window.MurielCore.toast(msg, kind);
    } catch (_) {}
  }
  function getDeviceId() {
    try {
      if (window.NoctraCloudSync && typeof window.NoctraCloudSync.getDeviceId === 'function') {
        return window.NoctraCloudSync.getDeviceId();
      }
    } catch (_) {}
    let id = localStorage.getItem('noctra_sync_device_id');
    if (!id) {
      id = 'dev_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      try { localStorage.setItem('noctra_sync_device_id', id); } catch (_) {}
    }
    return id;
  }
  function isMobileUi() {
    return document.documentElement.classList.contains('is-mobile') || /android|iphone|ipad|mobile/i.test(navigator.userAgent || '');
  }
  function getDeviceType() {
    return isMobileUi() ? 'mobile' : 'pc';
  }
  function getDeviceName() {
    const saved = String(localStorage.getItem(DEVICE_NAME_KEY) || '').trim();
    if (saved) return saved;
    const nick = String(localStorage.getItem('riff_user_nickname') || localStorage.getItem('muriel_user_nickname') || '').trim();
    const kind = getDeviceType() === 'mobile' ? 'Noctra Mobile' : 'PC';
    return nick ? `${nick} • ${kind}` : `Noctra • ${kind}`;
  }
  function getUserDisplayName() {
    return String(localStorage.getItem('riff_user_nickname') || localStorage.getItem('muriel_user_nickname') || '').trim()
      || (getSession() && getSession().user && getSession().user.email ? getSession().user.email.split('@')[0] : '')
      || 'Noctra';
  }
  function getSb() {
    return window.NoctraSupabaseSync || null;
  }
  function getSbConfig() {
    const sb = getSb();
    if (sb && typeof sb.getConfig === 'function') return sb.getConfig();
    if (window.__NOCTRA_SUPABASE_DEFAULTS__) return window.__NOCTRA_SUPABASE_DEFAULTS__;
    return { url: '', anonKey: '' };
  }
  function getSession() {
    const sb = getSb();
    return sb && typeof sb.getSession === 'function' ? sb.getSession() : null;
  }
  function bridge() {
    return window.NoctraPlaybackBridge || null;
  }

  function compactTrack(t) {
    if (!t || typeof t !== 'object') return null;
    return {
      id: t.id || '',
      title: t.title || '',
      artist: t.artist || '',
      album: t.album || '',
      albumBrowseId: t.albumBrowseId || '',
      artistChannelId: t.artistChannelId || '',
      isrc: t.isrc || '',
      duration: Number(t.duration) || 0,
      thumbnail: t.thumbnail || t.cover || '',
      url: t.url || '',
      platform: t.platform || 'ytmusic'
    };
  }

  function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function syncAndroidBackgroundStandby() {
    if (!window.MurielConnectNative || typeof window.MurielConnectNative.setStandby !== 'function') return;
    const shouldStayAlive = Boolean(getSession()) || Boolean(jamState.active);
    window.MurielConnectNative.setStandby(shouldStayAlive, {
      title: 'NoctraCloud Connect',
      subtitle: `${getDeviceName()} • ${tr('Ready for remote control', 'В сети и готово к управлению', 'У мережі та готове до керування')}`
    });
  }

  /* ── Crisp Scannable QR Image (encodes HTTPS open.html URL!) ─────────── */
  function buildSimpleQrSvg(text) {
    const data = String(text || 'https://sqwer2017.github.io/noctra-android/open.html');
    const urlEncoded = encodeURIComponent(data);
    return `<img class="ncj-qr-svg" src="https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&ecc=M&data=${urlEncoded}" alt="QR">`;
  }

  /* ── Audio Outputs (Native Windows CoreAudio COM + WebView2 fallback, ZERO mic prompts!) ── */
  async function refreshAudioOutputs(showFeedback = false) {
    try {
      let outputs = [];

      // 1. On Android Mobile, query native AudioManager.getDevices (real Bluetooth headset & speaker names!)
      if (isMobileUi() && window.MurielConnectNative && typeof window.MurielConnectNative.getAudioOutputs === 'function') {
        try {
          const data = await window.MurielConnectNative.getAudioOutputs();
          if (data && Array.isArray(data.devices) && data.devices.length > 0) {
            outputs = data.devices
              .filter((d) => d && d.label)
              .map((d, i) => ({
                deviceId: String(d.id || ('android_' + i)),
                label: String(d.label).trim(),
                kind: String(d.kind || 'speaker'),
                isSystemDefault: Boolean(d.isDefault),
                nativeAndroid: true
              }));
            const defItem = outputs.find((o) => o.isSystemDefault);
            if (defItem) selectedSinkId = defItem.deviceId;
          }
        } catch (_) {}
      }

      // 2. On Desktop PC, query native Windows IMMDeviceEnumerator via Rust backend (0 permission popups, real names + active default!)
      if (!isMobileUi()) {
        try {
          const port = (bridge() && bridge().getServerPort && bridge().getServerPort()) || 19742;
          const res = await fetch(`http://127.0.0.1:${port}/api/audio-outputs`, { signal: AbortSignal.timeout(5000) });
          const data = await res.json();
          if (data && Array.isArray(data.devices) && data.devices.length > 0) {
            outputs = data.devices
              .filter((d) => d && d.label)
              .map((d, i) => ({
                deviceId: String(d.id || ('win_' + i)),
                label: String(d.label).trim(),
                isSystemDefault: Boolean(d.isDefault),
                nativeWindows: true
              }));
            const defItem = outputs.find((o) => o.isSystemDefault);
            if (defItem) selectedSinkId = defItem.deviceId;
          }
        } catch (_) {}
      }

      // 2. Fallback to WebView2 enumerateDevices (NEVER call getUserMedia — that locks frameless WebView2 HWNDs!)
      if (outputs.length === 0 && navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
        const list = await navigator.mediaDevices.enumerateDevices();
        const rawOut = list.filter((d) => d.kind === 'audiooutput');
        const seenLabels = new Set();
        rawOut.forEach((d) => {
          if (!d.label || !d.label.trim()) return;
          if (d.deviceId === 'communications' || d.deviceId === 'default') return;
          const clean = String(d.label).replace(/^(?:Default|По умолчанию|Standard)\s*[-–—]\s*/i, '').trim();
          const low = clean.toLowerCase();
          if (seenLabels.has(low)) return;
          seenLabels.add(low);
          outputs.push({
            deviceId: d.deviceId,
            label: clean,
            isSystemDefault: false,
            nativeWindows: false
          });
        });
      }

      if (outputs.length === 0) {
        outputs = [{
          deviceId: 'default',
          label: isMobileUi()
            ? tr('System Audio / Bluetooth', 'Наушники Bluetooth / Динамик', 'Навушники Bluetooth / Динамік')
            : tr('Speakers (PC)', 'Динамики (ПК)', 'Динаміки (ПК)'),
          isSystemDefault: true,
          nativeWindows: false
        }];
      }

      audioOutputs = outputs;
      if (showFeedback) toast(tr('Audio devices refreshed', 'Список аудиовыходов обновлён', 'Список аудіовиходів оновлено'), 'info');
      if (drawerOpen) renderDrawer();
    } catch (_) {
      if (drawerOpen) renderDrawer();
    }
  }

  async function selectAudioOutput(deviceId) {
    const b = bridge();
    const hit = audioOutputs.find((d) => d.deviceId === deviceId);
    selectedSinkId = deviceId || 'default';
    try { localStorage.setItem(AUDIO_SINK_KEY, selectedSinkId); } catch (_) {}
    if (hit && hit.nativeAndroid && window.MurielConnectNative && typeof window.MurielConnectNative.selectAudioOutput === 'function') {
      try {
        await window.MurielConnectNative.selectAudioOutput(deviceId, hit.kind || '');
        setTimeout(() => refreshAudioOutputs(false), 1200);
      } catch (_) {}
    } else if (hit && hit.nativeWindows) {
      try {
        const port = (bridge() && bridge().getServerPort && bridge().getServerPort()) || 19742;
        const res = await fetch(`http://127.0.0.1:${port}/api/audio-outputs/select`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: deviceId }),
          signal: AbortSignal.timeout(5000)
        });
        const data = await res.json();
        if (data && data.success) {
          audioOutputs.forEach((o) => { o.isSystemDefault = (o.deviceId === deviceId); });
          toast(`${tr('Audio output:', 'Выход звука:', 'Вихід звуку:')} ${hit.label}`, 'success');
        } else {
          toast(tr('Could not switch audio device', 'Не удалось переключить аудиоустройство', 'Не вдалося перемкнути аудіопристрій'), 'error');
        }
      } catch (_) {
        toast(tr('Could not switch audio device', 'Не удалось переключить аудиоустройство', 'Не вдалося перемкнути аудіопристрій'), 'error');
      }
    } else if (b && typeof b.setOutputDevice === 'function') {
      const ok = await b.setOutputDevice(selectedSinkId);
      if (ok) {
        toast(`${tr('Audio output:', 'Выход звука:', 'Вихід звуку:')} ${hit ? hit.label : selectedSinkId}`, 'success');
      }
    }
    if (drawerOpen) renderDrawer();
  }

  function outputIconSvg(label) {
    const low = String(label || '').toLowerCase();
    if (/bluetooth|airpods|buds|headset|headphone|wh-|wf-|blackshark|g pro|hyperx|razer|logitech|steelseries|jbl|sony|наушн|гарнитур/i.test(low)) {
      return '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>';
    }
    if (/hdmi|display|monitor|msi|philips|samsung|lg|asus|acer|dell|benq|aoc|lf\d|htv|amd high definition|nvidia high definition|tv|экран|монитор/i.test(low)) {
      return '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>';
    }
    return '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
  }

  function deviceTypeIconSvg(type) {
    if (type === 'mobile') {
      return '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="2.5"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>';
    }
    return '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2.5"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>';
  }

  const TRANSFER_ICON_SVG = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 9h18"/><polyline points="7 23 3 19 7 15"/><path d="M21 15H3"/></svg>';
  const CHECK_ICON_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  const PENCIL_ICON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>';
  const QR_ICON_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="4" height="4" rx="0.8"/><rect x="13" y="7" width="4" height="4" rx="0.8"/><rect x="7" y="13" width="4" height="4" rx="0.8"/><path d="M13 13h4v4h-4z"/></svg>';

  /* ── Supabase Realtime Phoenix Socket ────────────────────────────────── */
  function wsSend(topic, event, payload) {
    if (!ws || ws.readyState !== 1) return false;
    try {
      ws.send(JSON.stringify({ topic, event, payload, ref: String(wsRef++) }));
      return true;
    } catch (_) {
      return false;
    }
  }

  function joinTopic(topic, presenceKey) {
    if (!topic) return;
    const sess = getSession();
    const joinPayload = {
      config: {
        broadcast: { self: false, ack: false },
        presence: { key: presenceKey || getDeviceId() }
      }
    };
    if (sess && sess.access_token) joinPayload.access_token = sess.access_token;
    wsSend(topic, 'phx_join', joinPayload);
  }

  function leaveTopic(topic) {
    if (!topic) return;
    wsSend(topic, 'phx_leave', {});
  }

  function sendBroadcast(topic, eventName, payload) {
    if (!topic) return false;
    return wsSend(topic, 'broadcast', {
      type: 'broadcast',
      event: eventName,
      payload
    });
  }

  function trackPresence(topic, meta) {
    if (!topic) return false;
    return wsSend(topic, 'presence', {
      type: 'presence',
      event: 'track',
      payload: meta
    });
  }

  function disconnectWs() {
    wsConnected = false;
    wsConnecting = false;
    connectJoined = false;
    jamState.joined = false;
    if (wsHb) { clearInterval(wsHb); wsHb = null; }
    if (wsTokenTimer) { clearInterval(wsTokenTimer); wsTokenTimer = null; }
    if (wsReconnect) { clearTimeout(wsReconnect); wsReconnect = null; }
    if (ws) {
      try { ws.onclose = null; ws.close(); } catch (_) {}
      ws = null;
    }
    try { window.dispatchEvent(new CustomEvent('noctra:connect-status', { detail: { connected: false } })); } catch (_) {}
  }

  async function ensureWsConnected() {
    const cfg = getSbConfig();
    if (!cfg || !cfg.url || !cfg.anonKey) return false;
    syncAndroidBackgroundStandby();
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) {
      // If socket is already open but we just signed in, join Connect channel immediately!
      if (wsConnected && !connectJoined) {
        const sb = getSb();
        const fresh = (sb && typeof sb.ensureFreshSession === 'function') ? await sb.ensureFreshSession().catch(() => getSession()) : getSession();
        if (fresh && fresh.user && fresh.user.id) {
          connectTopic = `realtime:noctra_connect_${fresh.user.id}`;
          joinTopic(connectTopic, getDeviceId());
        }
      }
      return true;
    }
    if (wsConnecting) return true;
    wsConnecting = true;

    // ALWAYS refresh JWT before opening Realtime WebSocket so expired 1-hour tokens never break Noctra Connect!
    let freshSess = getSession();
    try {
      const sb = getSb();
      if (sb && typeof sb.ensureFreshSession === 'function' && freshSess) {
        freshSess = await sb.ensureFreshSession().catch(() => freshSess);
      }
    } catch (_) {}

    const wsBase = cfg.url.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
    const url = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(cfg.anonKey)}&vsn=1.0.0`;
    try {
      ws = new WebSocket(url);
    } catch (_) {
      wsConnecting = false;
      return false;
    }

    ws.onopen = () => {
      wsConnecting = false;
      wsConnected = true;
      if (wsHb) clearInterval(wsHb);
      wsHb = setInterval(() => {
        wsSend('phoenix', 'heartbeat', {});
      }, 20000);

      // Keep Realtime access_token fresh every 35 minutes so long PC sessions never drop Connect!
      if (wsTokenTimer) clearInterval(wsTokenTimer);
      wsTokenTimer = setInterval(async () => {
        try {
          const sb = getSb();
          if (!sb || typeof sb.ensureFreshSession !== 'function') return;
          const s = await sb.ensureFreshSession();
          if (s && s.access_token) {
            if (connectTopic) wsSend(connectTopic, 'access_token', { access_token: s.access_token });
            if (jamState.active && jamState.topic) wsSend(jamState.topic, 'access_token', { access_token: s.access_token });
          }
        } catch (_) {}
      }, 35 * 60 * 1000);

      const sess = getSession() || freshSess;
      if (sess && sess.user && sess.user.id) {
        connectTopic = `realtime:noctra_connect_${sess.user.id}`;
        joinTopic(connectTopic, getDeviceId());
      }
      if (jamState.active && jamState.topic) {
        joinTopic(jamState.topic, getDeviceId());
      }
    };

    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (_) { return; }
      if (!msg || !msg.topic) return;

      if (msg.event === 'phx_reply') {
        if (msg.payload && msg.payload.status === 'ok') {
          if (msg.topic === connectTopic && !connectJoined) {
            connectJoined = true;
            publishConnectPresence();
            sendBroadcast(connectTopic, 'device_hello', buildLocalPresencePayload());
            try { window.dispatchEvent(new CustomEvent('noctra:connect-status', { detail: { connected: true } })); } catch (_) {}
            if (drawerOpen) renderDrawer();
          } else if (jamState.active && msg.topic === jamState.topic && !jamState.joined) {
            jamState.joined = true;
            publishJamPresence();
            if (jamState.isHost) {
              broadcastJamSnapshot();
            } else {
              sendBroadcast(jamState.topic, 'jam_request_state', { from: getDeviceId(), name: getUserDisplayName() });
            }
          }
        } else if (msg.payload && msg.payload.status === 'error' && msg.topic === connectTopic) {
          // Token expired or channel rejected — force refresh session and reconnect!
          disconnectWs();
          clearTimeout(wsReconnect);
          wsReconnect = setTimeout(ensureWsConnected, 2500);
        }
        return;
      }

      if (msg.topic === connectTopic) {
        handleConnectMessage(msg);
      } else if (jamState.active && msg.topic === jamState.topic) {
        handleJamMessage(msg);
      }
    };

    ws.onclose = () => {
      wsConnecting = false;
      wsConnected = false;
      connectJoined = false;
      jamState.joined = false;
      if (wsHb) { clearInterval(wsHb); wsHb = null; }
      if (wsTokenTimer) { clearInterval(wsTokenTimer); wsTokenTimer = null; }
      try { window.dispatchEvent(new CustomEvent('noctra:connect-status', { detail: { connected: false } })); } catch (_) {}
      if (getSession() || jamState.active) {
        clearTimeout(wsReconnect);
        wsReconnect = setTimeout(ensureWsConnected, 3000);
      }
    };
    ws.onerror = () => { wsConnecting = false; };
    return true;
  }

  /* ── Noctra Connect Protocol ─────────────────────────────────────────── */
  function buildLocalPresencePayload() {
    const b = bridge();
    const st = b ? b.getFullState() : {};
    return {
      deviceId: getDeviceId(),
      deviceName: getDeviceName(),
      deviceType: getDeviceType(),
      isPlaying: Boolean(st.isPlaying),
      isActivePlayer: Boolean(st.isPlaying) && !remoteTargetDeviceId,
      track: compactTrack(st.track),
      position: Number(st.currentTime) || 0,
      duration: Number(st.duration) || 0,
      volume: Number(st.volume) || 0.85,
      updatedAt: Date.now()
    };
  }

  function publishConnectPresence() {
    if (!connectJoined || !connectTopic) return;
    trackPresence(connectTopic, buildLocalPresencePayload());
  }

  function parsePresenceList(presenceStateObj) {
    const out = new Map();
    if (!presenceStateObj || typeof presenceStateObj !== 'object') return out;
    for (const [key, entry] of Object.entries(presenceStateObj)) {
      const metas = entry && Array.isArray(entry.metas) ? entry.metas : [];
      if (metas.length > 0) {
        out.set(key, metas[metas.length - 1]);
      }
    }
    return out;
  }

  function wakeAndroidBeforeRemoteAudio() {
    try {
      if (window.MurielConnectNative && typeof window.MurielConnectNative.wakeForRemotePlay === 'function') {
        window.MurielConnectNative.wakeForRemotePlay();
      }
    } catch (_) {}
  }

  function syncRemoteMirrorUi() {
    if (!remoteTargetDeviceId) return;
    const remoteDev = connectDevices.get(remoteTargetDeviceId);
    if (!remoteDev) return;
    const b = bridge();
    if (b && typeof b.syncRemoteMirror === 'function') {
      try { b.syncRemoteMirror(remoteDev); } catch (_) {}
    }
  }

  function handleConnectMessage(msg) {
    const myId = getDeviceId();
    if (msg.event === 'presence_state') {
      connectDevices = parsePresenceList(msg.payload);
      if (remoteTargetDeviceId && connectDevices.has(remoteTargetDeviceId)) {
        clearTimeout(remoteGraceTimer);
        remoteGraceTimer = null;
        syncRemoteMirrorUi();
      }
      updateIndicators();
      if (drawerOpen) renderDrawer();
      return;
    }

    if (msg.event === 'presence_diff' && msg.payload) {
      const joins = parsePresenceList(msg.payload.joins);
      const leaves = msg.payload.leaves || {};
      // IMPORTANT: Phoenix Presence emits BOTH `leaves` (old meta) and `joins` (new meta) on every presence update!
      // Only remove a device if it is truly gone (NOT present in `joins`)!
      for (const k of Object.keys(leaves)) {
        if (joins.has(k)) continue;
        if (remoteTargetDeviceId === k) {
          // 12-second grace period so brief Wi-Fi/screen-off reconnects NEVER break Spotify-style remote control!
          clearTimeout(remoteGraceTimer);
          const leavingId = k;
          remoteGraceTimer = setTimeout(() => {
            remoteGraceTimer = null;
            if (remoteTargetDeviceId === leavingId && !connectDevices.has(leavingId)) {
              remoteTargetDeviceId = null;
              updateIndicators();
              if (drawerOpen) renderDrawer();
              toast(tr('Remote device disconnected', 'Удалённое устройство отключилось', 'Віддалений пристрій відключився'), 'info');
            }
          }, 12000);
        }
        connectDevices.delete(k);
      }
      for (const [k, v] of joins.entries()) {
        connectDevices.set(k, v);
        if (remoteTargetDeviceId === k) {
          clearTimeout(remoteGraceTimer);
          remoteGraceTimer = null;
          syncRemoteMirrorUi();
        }
      }
      updateIndicators();
      if (drawerOpen) renderDrawer();
      return;
    }

    if (msg.event === 'broadcast' && msg.payload) {
      const evName = msg.payload.event;
      const p = msg.payload.payload || {};
      if (p.from === myId || p.deviceId === myId) return;

      // Instant device discovery ping (guarantees PC & Phone see each other even after sleep!)
      if (evName === 'device_hello' && p.deviceId) {
        connectDevices.set(p.deviceId, p);
        if (remoteTargetDeviceId === p.deviceId) {
          clearTimeout(remoteGraceTimer);
          remoteGraceTimer = null;
          syncRemoteMirrorUi();
        }
        sendBroadcast(connectTopic, 'device_ack', buildLocalPresencePayload());
        updateIndicators();
        if (drawerOpen) renderDrawer();
        return;
      }
      if (evName === 'device_ack' && p.deviceId) {
        connectDevices.set(p.deviceId, p);
        if (remoteTargetDeviceId === p.deviceId) {
          clearTimeout(remoteGraceTimer);
          remoteGraceTimer = null;
          syncRemoteMirrorUi();
        }
        updateIndicators();
        if (drawerOpen) renderDrawer();
        return;
      }
      if (evName === 'device_discover') {
        publishConnectPresence();
        sendBroadcast(connectTopic, 'device_ack', buildLocalPresencePayload());
        return;
      }
      // Ultra-low-egress 90-byte cloud sync notification (replaces multi-MB postgres_changes!)
      if (evName === 'cloud_state_updated') {
        try { window.dispatchEvent(new CustomEvent('noctra:remote-state-ping', { detail: p })); } catch (_) {}
        return;
      }

      if (evName === 'active_playback_claimed') {
        const b = bridge();
        if (b && b.getFullState().isPlaying && !jamState.active) {
          applyingRemote = true;
          try { b.pauseLocal(); } finally { setTimeout(() => { applyingRemote = false; }, 300); }
          remoteTargetDeviceId = p.from;
          toast(`${tr('Playback active on:', 'Воспроизведение перешло на:', 'Відтворення перейшло на:')} ${p.deviceName || 'Device'}`, 'info');
          updateIndicators();
          if (drawerOpen) renderDrawer();
        }
        return;
      }

      if (p.target && p.target !== myId) return;

      if (evName === 'transfer_playback') {
        const b = bridge();
        if (!b) return;
        wakeAndroidBeforeRemoteAudio();
        remoteTargetDeviceId = null;
        applyingRemote = true;
        try {
          if (typeof p.volume === 'number') b.setVolumeLocal(p.volume);
          if (p.track) {
            const q = Array.isArray(p.queue) && p.queue.length ? p.queue : [p.track];
            const idx = Number.isInteger(p.queueIndex) ? p.queueIndex : 0;
            b.applyRemoteTrack(p.track, q, idx, Number(p.position) || 0, p.isPlaying !== false);
          }
          toast(`${tr('Playback transferred from', 'Воспроизведение перенесено с', 'Відтворення перенесено з')} ${p.fromName || 'Device'}`, 'success');
        } finally {
          setTimeout(() => { applyingRemote = false; }, 600);
        }
        publishConnectPresence();
        updateIndicators();
        if (drawerOpen) renderDrawer();
        return;
      }

      if (evName === 'remote_cmd') {
        const b = bridge();
        if (!b) return;
        if (['toggle', 'play', 'next', 'prev', 'play_track'].includes(p.cmd)) {
          wakeAndroidBeforeRemoteAudio();
        }
        applyingRemote = true;
        try {
          if (p.cmd === 'toggle') b.toggleLocal();
          else if (p.cmd === 'play') b.playLocal();
          else if (p.cmd === 'pause') b.pauseLocal();
          else if (p.cmd === 'next') b.nextLocal();
          else if (p.cmd === 'prev') b.prevLocal();
          else if (p.cmd === 'seek' && typeof p.value === 'number') b.seekLocal(p.value);
          else if (p.cmd === 'volume' && typeof p.value === 'number') b.setVolumeLocal(p.value);
          else if (p.cmd === 'play_track' && p.track) {
            const q = Array.isArray(p.queue) && p.queue.length ? p.queue : [p.track];
            b.applyRemoteTrack(p.track, q, Number(p.queueIndex) || 0, 0, true);
          }
        } finally {
          setTimeout(() => { applyingRemote = false; }, 500);
        }
        setTimeout(() => {
          publishConnectPresence();
          if (connectJoined && connectTopic) sendBroadcast(connectTopic, 'device_ack', buildLocalPresencePayload());
        }, 280);
        return;
      }

      if (evName === 'signout_all') {
        const sb = getSb();
        if (sb && typeof sb.signOut === 'function') sb.signOut();
      }
    }
  }

  function transferPlaybackTo(targetDeviceId) {
    if (!targetDeviceId || targetDeviceId === getDeviceId()) {
      return pullPlaybackHere();
    }
    const b = bridge();
    const st = b ? b.getFullState() : {};
    const targetDev = connectDevices.get(targetDeviceId);
    const wasPlayingLocally = Boolean(st.isPlaying && st.track);

    clearTimeout(remoteGraceTimer);
    remoteGraceTimer = null;

    if (b && st.isPlaying) {
      applyingRemote = true;
      try { b.pauseLocal(); } finally { setTimeout(() => { applyingRemote = false; }, 450); }
    }
    remoteTargetDeviceId = targetDeviceId;

    // Spotify Connect behavior:
    // - If local device was actively playing, hand off our track & queue to the target device.
    // - If local device was paused/idle, keep target's active track and instantly link as remote controller!
    if (wasPlayingLocally) {
      sendBroadcast(connectTopic, 'transfer_playback', {
        from: getDeviceId(),
        fromName: getDeviceName(),
        target: targetDeviceId,
        track: compactTrack(st.track),
        queue: (Array.isArray(st.queue) ? st.queue.slice(0, 60) : []).map(compactTrack).filter(Boolean),
        queueIndex: Number.isInteger(st.queueIndex) ? st.queueIndex : 0,
        position: Number(st.currentTime) || 0,
        volume: Number(st.volume) || 0.85,
        isPlaying: true
      });
    } else {
      sendBroadcast(connectTopic, 'device_discover', { from: getDeviceId() });
      syncRemoteMirrorUi();
    }
    publishConnectPresence();
    updateIndicators();
    if (drawerOpen) renderDrawer();
    toast(`${tr('Playing on:', 'Управление:', 'Керування:')} ${(targetDev && targetDev.deviceName) || 'Device'}`, 'success');
  }

  function playTrackRemote(track, queueList = null, startIndex = -1) {
    if (!remoteTargetDeviceId || !track) return false;
    const compact = compactTrack(track);
    if (!compact) return false;
    let q = Array.isArray(queueList) && queueList.length ? queueList.slice(0, 60).map(compactTrack).filter(Boolean) : [compact];
    let idx = Number.isInteger(startIndex) && startIndex >= 0 && startIndex < q.length ? startIndex : 0;
    if (q.length === 0) { q = [compact]; idx = 0; }

    const ok = sendBroadcast(connectTopic, 'remote_cmd', {
      from: getDeviceId(),
      target: remoteTargetDeviceId,
      cmd: 'play_track',
      track: compact,
      queue: q,
      queueIndex: idx
    });

    // Optimistically mirror the newly chosen track on this device's mini-player immediately!
    const prev = connectDevices.get(remoteTargetDeviceId) || { deviceId: remoteTargetDeviceId, deviceName: 'Noctra Device' };
    const updated = Object.assign({}, prev, {
      track: compact,
      isPlaying: true,
      position: 0,
      duration: Number(compact.duration) || 0,
      updatedAt: Date.now()
    });
    connectDevices.set(remoteTargetDeviceId, updated);
    syncRemoteMirrorUi();
    updateIndicators();
    if (drawerOpen) renderDrawer();
    return ok;
  }

  function pullPlaybackHere() {
    if (!remoteTargetDeviceId) return;
    const targetDev = connectDevices.get(remoteTargetDeviceId);
    const prevTarget = remoteTargetDeviceId;
    remoteTargetDeviceId = null;

    sendBroadcast(connectTopic, 'remote_cmd', { from: getDeviceId(), target: prevTarget, cmd: 'pause' });
    const b = bridge();
    if (b && targetDev && targetDev.track) {
      wakeAndroidBeforeRemoteAudio();
      const elapsed = targetDev.isPlaying && targetDev.updatedAt
        ? Math.max(0, (Date.now() - targetDev.updatedAt) / 1000)
        : 0;
      const pos = Math.min(targetDev.duration || 9999, (Number(targetDev.position) || 0) + elapsed);
      applyingRemote = true;
      try {
        b.applyRemoteTrack(targetDev.track, [targetDev.track], 0, pos, true);
      } finally {
        setTimeout(() => { applyingRemote = false; }, 500);
      }
    }
    publishConnectPresence();
    updateIndicators();
    if (drawerOpen) renderDrawer();
    toast(tr('Playback transferred to this device', 'Звук перенесён на это устройство', 'Звук перенесено на цей пристрій'), 'success');
  }

  function sendRemoteCommand(cmd, extra = {}) {
    if (!remoteTargetDeviceId || !connectJoined) return false;
    return sendBroadcast(connectTopic, 'remote_cmd', {
      from: getDeviceId(),
      target: remoteTargetDeviceId,
      cmd,
      ...extra
    });
  }

  /* ── Noctra Jam Protocol (Shared Listening Rooms — up to 32 users!) ──── */
  function publishJamPresence() {
    if (!jamState.active || !jamState.joined || !jamState.topic) return;
    trackPresence(jamState.topic, {
      deviceId: getDeviceId(),
      name: getUserDisplayName(),
      deviceType: getDeviceType(),
      isHost: jamState.isHost,
      joinedAt: Date.now()
    });
  }

  function broadcastJamSnapshot() {
    if (!jamState.active || !jamState.joined || !jamState.isHost) return;
    const b = bridge();
    const st = b ? b.getFullState() : {};
    jamState.nowPlaying = compactTrack(st.track);
    jamState.isPlaying = Boolean(st.isPlaying);
    jamState.position = Number(st.currentTime) || 0;
    jamState.updatedAt = Date.now();
    sendBroadcast(jamState.topic, 'jam_state', {
      from: getDeviceId(),
      hostDeviceId: jamState.hostDeviceId,
      hostName: jamState.hostName,
      mode: jamState.mode,
      allowGuestControl: jamState.allowGuestControl,
      nowPlaying: jamState.nowPlaying,
      isPlaying: jamState.isPlaying,
      position: jamState.position,
      sentAt: Date.now(),
      queue: jamState.queue.slice(0, 60)
    });
  }

  function startJam(mode = 'online', initialTrack = null) {
    const cfg = getSbConfig();
    if (!cfg || !cfg.url || !cfg.anonKey) {
      toast(tr('NoctraCloud is not configured', 'NoctraCloud не настроен', 'NoctraCloud не налаштовано'), 'error');
      return null;
    }
    if (jamState.active) leaveJam(false);

    const code = generateRoomCode();
    jamState = {
      active: true,
      code,
      topic: `realtime:noctra_jam_${code}`,
      joined: false,
      isHost: true,
      mode: mode === 'room' ? 'room' : 'online',
      allowGuestControl: false,
      hostDeviceId: getDeviceId(),
      hostName: getUserDisplayName(),
      participants: new Map(),
      queue: [],
      nowPlaying: null,
      isPlaying: false,
      position: 0,
      updatedAt: Date.now()
    };

    const b = bridge();
    if (initialTrack && b) {
      b.applyRemoteTrack(initialTrack, [initialTrack], 0, 0, true);
    }

    qrScannerOpen = false;
    stopQrCamera();
    ensureWsConnected();
    if (wsConnected) joinTopic(jamState.topic, getDeviceId());

    clearInterval(jamSyncTimer);
    jamSyncTimer = setInterval(() => {
      if (jamState.active && jamState.isHost) broadcastJamSnapshot();
    }, 4500);

    activeTab = 'jam';
    updateIndicators();
    if (drawerOpen) renderDrawer();
    toast(`${tr('Jam started! Room code:', 'Jam запущен! Код комнаты:', 'Jam запущено! Код кімнати:')} ${code}`, 'success');
    return code;
  }

  function joinJam(rawInput) {
    const raw = String(rawInput || '').trim();
    if (!raw) return false;
    let code = raw.toUpperCase();
    const m = raw.match(/[?&]code=([A-Za-z0-9]{4,10})/i);
    if (m) code = m[1].toUpperCase();
    code = code.replace(/[^A-Z0-9]/g, '').slice(0, 10);
    if (code.length < 4) {
      toast(tr('Enter a valid 6-char Jam code', 'Введите корректный 6-значный код Jam', 'Введіть коректний код кімнати Jam'), 'error');
      return false;
    }
    if (jamState.active) leaveJam(false);

    qrScannerOpen = false;
    stopQrCamera();

    jamState = {
      active: true,
      code,
      topic: `realtime:noctra_jam_${code}`,
      joined: false,
      isHost: false,
      mode: 'online',
      allowGuestControl: false,
      hostDeviceId: '',
      hostName: '',
      participants: new Map(),
      queue: [],
      nowPlaying: null,
      isPlaying: false,
      position: 0,
      updatedAt: Date.now()
    };

    ensureWsConnected();
    if (wsConnected) joinTopic(jamState.topic, getDeviceId());

    activeTab = 'jam';
    updateIndicators();
    if (drawerOpen) renderDrawer();
    toast(`${tr('Joining Jam', 'Подключаемся к Jam', 'Підключаємось до Jam')} ${code}...`, 'info');
    return true;
  }

  function leaveJam(notify = true) {
    if (!jamState.active) return;
    clearInterval(jamSyncTimer);
    jamSyncTimer = null;
    if (jamState.isHost && jamState.joined) {
      sendBroadcast(jamState.topic, 'jam_end', { from: getDeviceId(), hostName: jamState.hostName });
    }
    leaveTopic(jamState.topic);
    jamState.active = false;
    jamState.joined = false;
    jamState.code = '';
    jamState.topic = '';
    jamState.participants.clear();
    jamState.queue = [];
    syncAndroidBackgroundStandby();
    updateIndicators();
    if (drawerOpen) renderDrawer();
    if (notify) toast(tr('Left Jam session', 'Вы вышли из Jam', 'Ви вийшли з Jam'), 'info');
  }

  function buildJamInviteLink() {
    if (!jamState.code) return '';
    if (typeof window.buildNoctraDeepLink === 'function') {
      const link = window.buildNoctraDeepLink('jam', { code: jamState.code });
      if (link && /^https?:\/\//i.test(link)) return link;
    }
    return `https://sqwer2017.github.io/noctra-android/open.html?type=jam&code=${encodeURIComponent(jamState.code)}`;
  }

  function addTrackToJam(track) {
    if (!jamState.active || !track) return false;
    const item = {
      id: 'jq_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      track: compactTrack(track),
      addedBy: getUserDisplayName(),
      addedById: getDeviceId(),
      addedAt: Date.now()
    };
    if (jamState.isHost) {
      jamState.queue.push(item);
      const b = bridge();
      if (b) {
        if (!b.getFullState().track) b.applyRemoteTrack(item.track, [item.track], 0, 0, true);
        else b.addToQueueLocal(item.track);
      }
      broadcastJamSnapshot();
      if (drawerOpen) renderDrawer();
    } else {
      sendBroadcast(jamState.topic, 'jam_queue_add', { from: getDeviceId(), item });
    }
    toast(`${tr('Added to Jam:', 'Добавлено в Jam:', 'Додано до Jam:')} ${track.title}`, 'success');
    return true;
  }

  function removeJamQueueItem(itemId) {
    if (!jamState.active) return;
    if (!jamState.isHost && !jamState.allowGuestControl) return;
    if (jamState.isHost) {
      jamState.queue = jamState.queue.filter((x) => x.id !== itemId);
      broadcastJamSnapshot();
      if (drawerOpen) renderDrawer();
    } else {
      sendBroadcast(jamState.topic, 'jam_queue_remove', { from: getDeviceId(), itemId });
    }
  }

  function sendJamGuestControl(cmd, extra = {}) {
    if (!jamState.active || jamState.isHost || !jamState.allowGuestControl) return false;
    return sendBroadcast(jamState.topic, 'jam_guest_cmd', { from: getDeviceId(), cmd, ...extra });
  }

  function handleJamMessage(msg) {
    const myId = getDeviceId();
    if (msg.event === 'presence_state') {
      const map = parsePresenceList(msg.payload);
      if (map.size > MAX_JAM_USERS && !jamState.isHost) {
        leaveJam(false);
        toast(tr('Jam room is full (max 32 participants)', 'Комната Jam заполнена (максимум 32 участника)', 'Кімната Jam заповнена (максимум 32 учасники)'), 'error');
        return;
      }
      jamState.participants = map;
      updateIndicators();
      if (drawerOpen) renderDrawer();
      return;
    }

    if (msg.event === 'presence_diff' && msg.payload) {
      const joins = parsePresenceList(msg.payload.joins);
      const leaves = msg.payload.leaves || {};
      for (const k of Object.keys(leaves)) {
        jamState.participants.delete(k);
        if (!jamState.isHost && k === jamState.hostDeviceId) {
          leaveJam(false);
          toast(tr('Host left — Jam session ended', 'Организатор вышел — сессия Jam завершена', 'Організатор вийшов — сесію Jam завершено'), 'info');
          return;
        }
      }
      for (const [k, v] of joins.entries()) {
        jamState.participants.set(k, v);
      }
      updateIndicators();
      if (drawerOpen) renderDrawer();
      return;
    }

    if (msg.event === 'broadcast' && msg.payload) {
      const evName = msg.payload.event;
      const p = msg.payload.payload || {};
      if (p.from === myId) return;

      if (evName === 'jam_request_state' && jamState.isHost) {
        broadcastJamSnapshot();
        return;
      }

      if (evName === 'jam_end' && !jamState.isHost) {
        leaveJam(false);
        toast(tr('Host ended the Jam session', 'Организатор завершил Jam', 'Організатор завершив Jam'), 'info');
        return;
      }

      if (evName === 'jam_queue_add' && jamState.isHost && p.item && p.item.track) {
        jamState.queue.push(p.item);
        const b = bridge();
        if (b) {
          wakeAndroidBeforeRemoteAudio();
          if (!b.getFullState().track) b.applyRemoteTrack(p.item.track, [p.item.track], 0, 0, true);
          else b.addToQueueLocal(p.item.track);
        }
        toast(`${p.item.addedBy || 'Guest'} ${tr('added', 'добавил', 'додав')}: ${p.item.track.title}`, 'info');
        broadcastJamSnapshot();
        if (drawerOpen) renderDrawer();
        return;
      }

      if (evName === 'jam_queue_remove' && jamState.isHost && jamState.allowGuestControl) {
        jamState.queue = jamState.queue.filter((x) => x.id !== p.itemId);
        broadcastJamSnapshot();
        if (drawerOpen) renderDrawer();
        return;
      }

      if (evName === 'jam_guest_cmd' && jamState.isHost && jamState.allowGuestControl) {
        const b = bridge();
        if (!b) return;
        wakeAndroidBeforeRemoteAudio();
        if (p.cmd === 'toggle') b.toggleLocal();
        else if (p.cmd === 'next') b.nextLocal();
        else if (p.cmd === 'prev') b.prevLocal();
        else if (p.cmd === 'seek' && typeof p.value === 'number') b.seekLocal(p.value);
        setTimeout(broadcastJamSnapshot, 250);
        return;
      }

      if (evName === 'jam_state' && !jamState.isHost) {
        jamState.hostDeviceId = p.hostDeviceId || jamState.hostDeviceId;
        jamState.hostName = p.hostName || jamState.hostName;
        jamState.mode = p.mode === 'room' ? 'room' : 'online';
        jamState.allowGuestControl = Boolean(p.allowGuestControl);
        jamState.queue = Array.isArray(p.queue) ? p.queue : [];
        jamState.nowPlaying = p.nowPlaying || null;
        jamState.isPlaying = Boolean(p.isPlaying);
        const latencySec = p.sentAt ? Math.max(0, Math.min(4, (Date.now() - p.sentAt) / 1000)) : 0;
        const targetPos = (Number(p.position) || 0) + (p.isPlaying ? latencySec : 0);

        const b = bridge();
        if (b) {
          applyingRemote = true;
          try {
            if (jamState.mode === 'room') {
              if (b.getFullState().isPlaying) b.pauseLocal();
            } else if (jamState.nowPlaying) {
              wakeAndroidBeforeRemoteAudio();
              const cur = b.getFullState();
              const sameTrack = cur.track && (
                (cur.track.id && cur.track.id === jamState.nowPlaying.id) ||
                (cur.track.title === jamState.nowPlaying.title && cur.track.artist === jamState.nowPlaying.artist)
              );
              if (!sameTrack) {
                b.applyRemoteTrack(jamState.nowPlaying, [jamState.nowPlaying], 0, targetPos, jamState.isPlaying);
              } else {
                const drift = Math.abs((Number(cur.currentTime) || 0) - targetPos);
                if (drift > 2.2) b.seekLocal(targetPos);
                if (jamState.isPlaying && !cur.isPlaying) b.playLocal();
                else if (!jamState.isPlaying && cur.isPlaying) b.pauseLocal();
              }
            }
          } finally {
            setTimeout(() => { applyingRemote = false; }, 500);
          }
        }
        updateIndicators();
        if (drawerOpen) renderDrawer();
      }
    }
  }

  /* ── Full-Screen Live Camera QR Scanner (Android + Desktop!) ─────────── */
  function stopQrCamera() {
    if (qrScanRaf) { cancelAnimationFrame(qrScanRaf); qrScanRaf = 0; }
    if (qrCamStream) {
      try { qrCamStream.getTracks().forEach((t) => t.stop()); } catch (_) {}
      qrCamStream = null;
    }
    document.getElementById('ncj-qr-fullscreen')?.remove();
  }

  async function openFullscreenQrScanner() {
    stopQrCamera();

    // Ask Android native runtime CAMERA permission first (grants WebView getUserMedia cleanly!)
    if (window.MurielConnectNative && typeof window.MurielConnectNative.ensureCameraPermission === 'function') {
      const granted = await window.MurielConnectNative.ensureCameraPermission();
      if (!granted) {
        toast(tr('Allow camera permission in Android settings to scan QR', 'Разрешите доступ к камере для сканирования QR', 'Дозвольте доступ до камери'), 'error');
        return;
      }
    }

    const overlay = document.createElement('div');
    overlay.id = 'ncj-qr-fullscreen';
    overlay.className = 'ncj-qr-fullscreen';
    overlay.innerHTML = `
      <video id="ncj-qr-fs-video" playsinline autoplay muted></video>
      <div class="ncj-qr-fs-shade">
        <div class="ncj-qr-fs-top">
          <div class="ncj-qr-fs-title">${esc(tr('Scan Noctra Jam QR', 'Сканировать QR-код Jam', 'Сканувати QR-код Jam'))}</div>
          <button type="button" class="ncj-qr-fs-close" id="ncj-qr-fs-close">✕</button>
        </div>
        <div class="ncj-qr-fs-frame-wrap">
          <div class="ncj-qr-fs-frame">
            <span class="ncj-qr-c tl"></span>
            <span class="ncj-qr-c tr"></span>
            <span class="ncj-qr-c bl"></span>
            <span class="ncj-qr-c br"></span>
            <span class="ncj-qr-scanline"></span>
          </div>
          <div class="ncj-qr-fs-hint" id="ncj-qr-fs-hint">${esc(tr('Point camera at friend’s QR code', 'Наведите камеру на QR-код друга', 'Наведіть камеру на QR-код друга'))}</div>
        </div>
        <div class="ncj-qr-fs-bottom">
          <button type="button" class="ncj-pill-btn" id="ncj-qr-fs-manual">${esc(tr('Enter code manually', 'Ввести код вручную', 'Ввести код вручну'))}</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const closeFs = () => stopQrCamera();
    overlay.querySelector('#ncj-qr-fs-close')?.addEventListener('click', closeFs);
    overlay.querySelector('#ncj-qr-fs-manual')?.addEventListener('click', closeFs);

    const video = overlay.querySelector('#ncj-qr-fs-video');
    const hint = overlay.querySelector('#ncj-qr-fs-hint');
    if (!video || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (hint) hint.textContent = tr('Camera unavailable — enter 6-digit code manually', 'Камера недоступна — введите 6-значный код вручную', 'Камера недоступна — введіть код вручну');
      return;
    }

    try {
      qrCamStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
      video.srcObject = qrCamStream;
      video.setAttribute('playsinline', '');
      video.setAttribute('autoplay', '');
      video.muted = true;
      await video.play().catch(() => {});

      const handleDecoded = (rawVal) => {
        const raw = String(rawVal || '').trim();
        if (!raw) return false;
        stopQrCamera();
        qrScannerOpen = false;
        if (typeof window.handleNoctraDeepLink === 'function' && window.handleNoctraDeepLink(raw)) {
          renderDrawer();
          return true;
        }
        return joinJam(raw);
      };

      const hasNativeDetector = typeof window.BarcodeDetector === 'function';
      const detector = hasNativeDetector ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
      const scanCanvas = document.createElement('canvas');
      const scanCtx = scanCanvas.getContext('2d', { willReadFrequently: true });
      let lastFrameMs = 0;

      const tick = async (now) => {
        if (!qrCamStream || !document.getElementById('ncj-qr-fullscreen')) return;
        if (now - lastFrameMs >= 160 && video.readyState >= 2 && video.videoWidth > 0) {
          lastFrameMs = now;
          try {
            if (detector) {
              const codes = await detector.detect(video);
              if (codes && codes.length > 0 && codes[0].rawValue && handleDecoded(codes[0].rawValue)) return;
            }
            if (typeof window.jsQR === 'function' && scanCtx) {
              const vw = video.videoWidth;
              const vh = video.videoHeight;
              const scale = Math.min(1, 480 / Math.max(vw, vh));
              const cw = Math.max(120, Math.round(vw * scale));
              const ch = Math.max(120, Math.round(vh * scale));
              if (scanCanvas.width !== cw || scanCanvas.height !== ch) {
                scanCanvas.width = cw;
                scanCanvas.height = ch;
              }
              scanCtx.drawImage(video, 0, 0, cw, ch);
              const img = scanCtx.getImageData(0, 0, cw, ch);
              const res = window.jsQR(img.data, cw, ch, { inversionAttempts: 'dontInvert' });
              if (res && res.data && handleDecoded(res.data)) return;
            }
          } catch (_) {}
        }
        qrScanRaf = requestAnimationFrame(tick);
      };
      qrScanRaf = requestAnimationFrame(tick);
    } catch (_) {
      if (hint) hint.textContent = tr('Camera access denied — allow Camera in settings or enter code', 'Нет доступа к камере — разрешите камеру в настройках или введите код', 'Немає доступу до камери — введіть код вручну');
    }
  }

  /* ── Local Playback Change Hook ──────────────────────────────────────── */
  function notifyPlaybackChanged(eventKind = 'state') {
    if (applyingRemote) return;
    const b = bridge();
    if (!b) return;
    const st = b.getFullState();

    // Never drop remoteTargetDeviceId on stray local events — only local playback when NOT controlling remote claims playback!
    if (remoteTargetDeviceId) return;

    if (connectJoined && st.isPlaying && eventKind === 'play' && !jamState.active) {
      sendBroadcast(connectTopic, 'active_playback_claimed', {
        from: getDeviceId(),
        deviceName: getDeviceName()
      });
    }

    const sig = `${st.track ? st.track.id : ''}|${st.isPlaying ? 1 : 0}|${Math.round((st.currentTime || 0) / 3)}|${Math.round((st.volume || 0) * 20)}`;
    if (sig !== lastBroadcastSig || eventKind !== 'tick') {
      lastBroadcastSig = sig;
      publishConnectPresence();
      if (jamState.active && jamState.isHost) {
        broadcastJamSnapshot();
      }
    }
  }

  /* ── UI: Floating Popover (PC) / Floating Rounded Sheet (Mobile) ──────── */
  function ensureDom() {
    let banner = document.getElementById('ncj-live-banner');
    if (!banner) {
      banner = document.createElement('button');
      banner.type = 'button';
      banner.id = 'ncj-live-banner';
      banner.className = 'ncj-live-banner hidden';
      banner.addEventListener('click', () => openDrawer(jamState.active && !remoteTargetDeviceId ? 'jam' : 'devices'));
      document.body.appendChild(banner);
    }

    let backdrop = document.getElementById('ncj-drawer-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'ncj-drawer-backdrop';
      backdrop.className = 'ncj-drawer-backdrop hidden';
      backdrop.innerHTML = `<div class="ncj-drawer" id="ncj-drawer"></div>`;
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeDrawer();
      });
      document.body.appendChild(backdrop);
    }
  }

  function openRenameDeviceModal() {
    document.getElementById('ncj-rename-backdrop')?.remove();
    const curName = getDeviceName();
    const wrap = document.createElement('div');
    wrap.id = 'ncj-rename-backdrop';
    wrap.className = 'ncj-rename-backdrop';
    wrap.innerHTML = `
      <div class="ncj-rename-modal" role="dialog" aria-modal="true">
        <div class="ncj-rename-head">
          <div class="ncj-rename-ico">${deviceTypeIconSvg(getDeviceType())}</div>
          <div>
            <div class="ncj-rename-title">${esc(tr('Rename Device', 'Переименовать устройство', 'Перейменувати пристрій'))}</div>
            <div class="ncj-rename-sub">${esc(tr('Visible in Noctra Connect on your other devices', 'Отображается в Noctra Connect на других устройствах', 'Відображається в Noctra Connect'))}</div>
          </div>
        </div>
        <input type="text" class="ncj-rename-input" id="ncj-rename-input" maxlength="40" value="${esc(curName)}" placeholder="Sqwer • PC">
        <div class="ncj-rename-actions">
          <button type="button" class="ncj-pill-btn" id="ncj-rename-cancel">${esc(tr('Cancel', 'Отмена', 'Скасувати'))}</button>
          <button type="button" class="ncj-pill-btn primary" id="ncj-rename-save">${esc(tr('Save', 'Сохранить', 'Зберегти'))}</button>
        </div>
      </div>
    `;
    const closeModal = () => wrap.remove();
    const commit = () => {
      const inp = wrap.querySelector('#ncj-rename-input');
      const val = String((inp && inp.value) || '').trim();
      if (val) {
        try { localStorage.setItem(DEVICE_NAME_KEY, val); } catch (_) {}
        publishConnectPresence();
        if (connectJoined && connectTopic) sendBroadcast(connectTopic, 'device_hello', buildLocalPresencePayload());
        syncAndroidBackgroundStandby();
        renderDrawer();
        toast(tr('Device name updated', 'Название устройства обновлено', 'Назву пристрою оновлено'), 'success');
      }
      closeModal();
    };
    wrap.addEventListener('click', (e) => { if (e.target === wrap) closeModal(); });
    wrap.querySelector('#ncj-rename-cancel')?.addEventListener('click', closeModal);
    wrap.querySelector('#ncj-rename-save')?.addEventListener('click', commit);
    const inputEl = wrap.querySelector('#ncj-rename-input');
    inputEl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
    });
    document.body.appendChild(wrap);
    setTimeout(() => { inputEl?.focus(); inputEl?.select(); }, 20);
  }

  function updateIndicators() {
    ensureDom();
    const otherDevicesCount = Array.from(connectDevices.keys()).filter((k) => k !== getDeviceId()).length;

    ['btn-devices-connect', 'btn-mini-devices'].forEach((id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.classList.toggle('is-jam', jamState.active);
      btn.classList.toggle('is-connected', !jamState.active && (Boolean(remoteTargetDeviceId) || otherDevicesCount > 0));
    });

    const banner = document.getElementById('ncj-live-banner');
    if (banner) {
      const remoteDev = remoteTargetDeviceId ? connectDevices.get(remoteTargetDeviceId) : null;
      if (remoteTargetDeviceId) {
        // Show Spotify-style "Играет на Sqwer • PC" pill on BOTH Mobile and PC!
        const devName = (remoteDev && remoteDev.deviceName) || 'Noctra Device';
        banner.className = 'ncj-live-banner is-connect';
        banner.innerHTML = `<span class="ncj-live-pulse"></span><span>${esc(tr('Playing on', 'Играет на', 'Грає на'))} ${esc(devName)}</span>`;
      } else if (jamState.active && isMobileUi()) {
        // Show compact Jam pill right above mini-player on Mobile (PC uses the pink dot on #btn-devices-connect!)
        const cnt = Math.max(1, jamState.participants.size);
        const modeTxt = jamState.mode === 'room' ? tr('In-room', 'В комнате', 'У кімнаті') : tr('Online', 'Онлайн', 'Онлайн');
        banner.className = 'ncj-live-banner';
        banner.innerHTML = `<span class="ncj-live-pulse"></span><span>Jam ${esc(jamState.code)} · ${cnt} · ${esc(modeTxt)}</span>`;
      } else {
        banner.className = 'ncj-live-banner hidden';
      }
    }
  }

  function syncDrawerAlignment() {
    const backdrop = document.getElementById('ncj-drawer-backdrop');
    const drawer = document.getElementById('ncj-drawer');
    if (!backdrop || isMobileUi()) {
      if (backdrop) backdrop.style.paddingBottom = '';
      if (drawer) drawer.style.maxHeight = '';
      return;
    }
    const refEl = document.getElementById('main-content') || document.querySelector('.app-layout');
    if (refEl) {
      const rect = refEl.getBoundingClientRect();
      if (rect && rect.height > 80 && rect.bottom > 80 && rect.bottom < window.innerHeight) {
        const bottomGap = Math.max(8, Math.round(window.innerHeight - rect.bottom));
        backdrop.style.paddingBottom = `${bottomGap}px`;
        if (drawer) {
          drawer.style.maxHeight = `${Math.max(320, Math.min(670, Math.round(window.innerHeight - bottomGap - 72)))}px`;
        }
      }
    }
  }

  function openDrawer(tab = null) {
    ensureDom();
    if (tab) activeTab = tab;
    qrScannerOpen = false;
    drawerOpen = true;
    syncDrawerAlignment();
    document.getElementById('ncj-drawer-backdrop')?.classList.remove('hidden');
    refreshAudioOutputs(false);
    if (getSession() || jamState.active) ensureWsConnected();
    renderDrawer();
  }

  function closeDrawer() {
    drawerOpen = false;
    qrScannerOpen = false;
    stopQrCamera();
    document.getElementById('ncj-drawer-backdrop')?.classList.add('hidden');
  }

  function toggleDrawer() {
    if (drawerOpen) closeDrawer();
    else openDrawer();
  }

  function renderDrawer() {
    const root = document.getElementById('ncj-drawer');
    if (!root) return;

    const myId = getDeviceId();
    const sess = getSession();
    const b = bridge();
    const curState = b ? b.getFullState() : {};
    const remoteDev = remoteTargetDeviceId ? connectDevices.get(remoteTargetDeviceId) : null;
    const otherDevices = Array.from(connectDevices.entries())
      .filter(([id]) => id !== myId)
      .map(([, v]) => v);

    const activeTrackTitle = remoteDev
      ? (remoteDev.track ? remoteDev.track.title : '')
      : (curState.track ? curState.track.title : '');
    const activePlaying = remoteDev ? Boolean(remoteDev.isPlaying) : Boolean(curState.isPlaying);
    const activeVol = remoteDev
      ? (typeof remoteDev.volume === 'number' ? remoteDev.volume : 0.85)
      : (typeof curState.volume === 'number' ? curState.volume : 0.85);

    let bodyHtml = '';

    if (qrScannerOpen) {
      bodyHtml += `
        <div class="ncj-card is-active-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div style="font-size:14.5px;font-weight:750;">📷 ${esc(tr('Scan QR or Enter Code', 'Сканировать QR или ввести код', 'Сканувати QR або ввести код'))}</div>
            <button type="button" class="ncj-pill-btn sm" id="ncj-close-qr">${esc(tr('Back', 'Назад', 'Назад'))}</button>
          </div>
          <div style="font-size:12.5px;color:rgba(226,222,248,0.68);line-height:1.45;">
            ${esc(tr('Open the full-screen camera scanner to join a friend’s Noctra Jam room instantly.', 'Откройте камеру на весь экран с рамкой для QR-кода или введите 6-значный код комнаты ниже.', 'Відкрийте камеру на весь екран для сканування QR-коду або введіть код нижче.'))}
          </div>
          <button type="button" class="ncj-pill-btn primary" id="ncj-launch-fs-cam" style="width:100%;height:42px;font-size:13.5px;gap:8px;">
            📷 ${esc(tr('Scan QR Code', 'Отсканировать QR-код', 'Сканувати QR-код'))}
          </button>
          <div class="ncj-row-inline">
            <input type="text" class="ncj-input" id="ncj-qr-code-input" placeholder="${esc(tr('Or enter 6-digit code (e.g. N7K4QP)', 'Или введите 6-значный код...', 'Або введіть 6-значний код...'))}">
            <button type="button" class="ncj-pill-btn primary sm" id="ncj-qr-code-go">${esc(tr('Join', 'Войти', 'Увійти'))}</button>
          </div>
        </div>
      `;
    } else if (activeTab === 'devices') {
      // 1. Active Device Hero Card (matches PC Mockup Image 2 & Mobile Mockup Image 1!)
      const heroTitle = remoteDev ? (remoteDev.deviceName || 'Noctra Device') : getDeviceName();
      const heroSub = remoteDev
        ? (activeTrackTitle
          ? `${tr('Playing now', 'Играет сейчас', 'Грає зараз')} • ${activeTrackTitle}`
          : tr('Remote playback active', 'Активно удалённое управление', 'Активне віддалене керування'))
        : (activeTrackTitle
          ? `${isMobileUi() ? tr('Playing now', 'Играет сейчас', 'Грає зараз') : tr('Playing on this device', 'Играет на этом устройстве', 'Грає на цьому пристрої')} • ${activeTrackTitle}`
          : tr('Ready to play on this device', 'Готово к воспроизведению', 'Готове до відтворення'));

      bodyHtml += `
        <div class="ncj-active-hero">
          <div class="ncj-active-hero-main">
            <div class="ncj-active-hero-left">
              <div class="ncj-teal-icon-box">${deviceTypeIconSvg(remoteDev ? remoteDev.deviceType : getDeviceType())}</div>
              <div class="ncj-eq-bars ${activePlaying ? '' : 'is-paused'}"><span></span><span></span><span></span><span></span></div>
              <div class="ncj-hero-titles">
                <div class="ncj-hero-name">${esc(heroTitle)}</div>
                <div class="ncj-hero-sub"><span class="ncj-green-dot"></span><span>${esc(heroSub)}</span></div>
              </div>
            </div>
            <div class="ncj-hero-vol-wrap">
              <input type="range" class="ncj-vol-range" id="ncj-hero-vol" min="0" max="1" step="0.02" value="${activeVol}">
              <button type="button" class="ncj-icon-circle-btn" id="ncj-hero-mute" title="${esc(tr('Volume', 'Громкость', 'Гучність'))}">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
              </button>
            </div>
            <button type="button" class="ncj-icon-circle-btn ncj-edit-dev-btn" id="ncj-rename-dev" title="${esc(tr('Rename device', 'Переименовать устройство', 'Перейменувати пристрій'))}">${PENCIL_ICON_SVG}</button>
          </div>
          ${remoteDev ? `
            <div class="ncj-row-inline">
              <button type="button" class="ncj-pill-btn sm" id="ncj-rem-prev">⏮</button>
              <button type="button" class="ncj-pill-btn sm primary" id="ncj-rem-toggle" style="flex:1;">${remoteDev.isPlaying ? '⏸ ' + tr('Pause', 'Пауза', 'Пауза') : '▶ ' + tr('Play', 'Играть', 'Грати')}</button>
              <button type="button" class="ncj-pill-btn sm" id="ncj-rem-next">⏭</button>
            </div>
          ` : ''}
        </div>
      `;

      // 2. Noctra Connect Section
      bodyHtml += `
        <div class="ncj-section-head">
          <span class="ncj-section-label">Noctra Connect</span>
          <button type="button" class="ncj-refresh-link" id="ncj-refresh-connect" title="${esc(tr('Refresh devices', 'Обновить устройства', 'Оновити пристрої'))}">↻</button>
        </div>
      `;

      if (!sess) {
        bodyHtml += `
          <div class="ncj-card">
            <div style="font-size:12.5px;color:rgba(226,222,248,0.72);line-height:1.45;">
              ${esc(tr(
                'Sign in to NoctraCloud in Settings on your PC and phone to transfer playback and control music remotely.',
                'Войдите в NoctraCloud в Настройках на ПК и телефоне, чтобы переносить звук между устройствами одним нажатием.',
                'Увійдіть у NoctraCloud в Налаштуваннях на ПК та телефоні для керування між пристроями.'
              ))}
            </div>
          </div>
        `;
      } else {
        bodyHtml += `<div class="ncj-list-group">`;
        // When currently playing on a remote device, show "Этот телефон / Этот ПК — Нажмите, чтобы перенести звук сюда" just like Reference Image 1!
        if (remoteDev) {
          const localLabel = isMobileUi()
            ? tr('This phone', 'Этот телефон', 'Цей телефон')
            : tr('This computer', 'Этот компьютер', 'Цей комп’ютер');
          bodyHtml += `
            <button type="button" class="ncj-device-row" id="ncj-pull-here">
              <div class="ncj-row-icon">${deviceTypeIconSvg(getDeviceType())}</div>
              <div class="ncj-device-info">
                <div class="ncj-device-name">${esc(localLabel)}</div>
                <div class="ncj-device-sub">${esc(tr('Tap to transfer audio here', 'Нажмите, чтобы перенести звук сюда', 'Натисніть, щоб перенести звук сюди'))}</div>
              </div>
              <span class="ncj-row-right-ico">${TRANSFER_ICON_SVG}</span>
            </button>
          `;
        }

        const otherNonActive = otherDevices.filter((d) => !remoteDev || d.deviceId !== remoteDev.deviceId);
        otherNonActive.forEach((dev) => {
          const sub = dev.track && dev.isPlaying
            ? `${tr('Playing', 'Играет', 'Грає')} • ${dev.track.title}`
            : tr('Online • Transfer here', 'В сети • Перенести сюда', 'У мережі • Перенести сюди');
          bodyHtml += `
            <button type="button" class="ncj-device-row" data-ncj-device="${esc(dev.deviceId)}">
              <div class="ncj-row-icon">${deviceTypeIconSvg(dev.deviceType)}</div>
              <div class="ncj-device-info">
                <div class="ncj-device-name">${esc(dev.deviceName || 'Noctra Device')}</div>
                <div class="ncj-device-sub">${esc(sub)}</div>
              </div>
              <span class="ncj-row-right-ico">${TRANSFER_ICON_SVG}</span>
            </button>
          `;
        });

        if (!remoteDev && otherNonActive.length === 0) {
          bodyHtml += `
            <div class="ncj-device-row" style="cursor:default;opacity:0.75;">
              <div class="ncj-row-icon">${deviceTypeIconSvg(isMobileUi() ? 'pc' : 'mobile')}</div>
              <div class="ncj-device-info">
                <div class="ncj-device-name">${esc(tr('No other devices online', 'Другие устройства не в сети', 'Інші пристрої не в мережі'))}</div>
                <div class="ncj-device-sub">${esc(tr('Keep Noctra open on your phone or PC', 'Откройте Noctra на телефоне или ПК', 'Відкрийте Noctra на телефоні або ПК'))}</div>
              </div>
            </div>
          `;
        }
        bodyHtml += `</div>`;
        bodyHtml += `<div class="ncj-helper-caption">${esc(tr('Open Noctra on another device under the same NoctraCloud account', 'Откройте Noctra на другом устройстве под тем же аккаунтом', 'Відкрийте Noctra на іншому пристрої під тим самим акаунтом'))}</div>`;
      }

      // 3. Audio Outputs & Bluetooth Section (compact hardware cards)
      bodyHtml += `
        <div class="ncj-section-head">
          <span class="ncj-section-label">${esc(tr('Audio Outputs & Bluetooth', 'Аудиовыходы и Bluetooth', 'Аудіовиходи та Bluetooth'))}</span>
          <button type="button" class="ncj-refresh-link" id="ncj-refresh-audio">↻ ${esc(tr('Refresh', 'Обновить', 'Оновити'))}</button>
        </div>
        <div class="ncj-audio-list">
      `;
      audioOutputs.forEach((ao) => {
        const isCur = (selectedSinkId || 'default') === ao.deviceId || (audioOutputs.length === 1);
        bodyHtml += `
          <button type="button" class="ncj-audio-card ${isCur ? 'active' : ''}" data-ncj-sink="${esc(ao.deviceId)}">
            <div class="ncj-row-icon">${outputIconSvg(ao.label)}</div>
            <div class="ncj-device-info">
              <div class="ncj-device-name">${esc(ao.label)}</div>
              ${ao.isSystemDefault ? `<div class="ncj-device-sub">${esc(tr('System default', 'По умолчанию в системе', 'За замовчуванням'))}</div>` : ''}
            </div>
            ${isCur ? `<span class="ncj-check-mark">${CHECK_ICON_SVG}</span>` : ''}
          </button>
        `;
      });
      bodyHtml += `</div>`;

      // 4. Bottom ✨ Noctra Jam Promo Card (Reference Image 1 & 2!)
      const jamBtnLabel = jamState.active
        ? `${tr('Open Jam', 'Открыть Jam', 'Відкрити Jam')} (${jamState.code})`
        : tr('Start Jam', 'Начать Jam', 'Почати Jam');

      bodyHtml += `
        <div class="ncj-jam-promo">
          <div class="ncj-jam-promo-top">
            <div class="ncj-jam-promo-info">
              <div class="ncj-jam-promo-title"><span class="ncj-sparkle-ico">✨</span><span>Noctra Jam</span></div>
              <div class="ncj-jam-promo-sub">${esc(tr('Listen together with up to 32 friends', 'Слушайте вместе до 32 друзей', 'Слухайте разом до 32 друзів'))}</div>
              <div class="ncj-avatar-stack" aria-hidden="true">
                <span class="ncj-ava-item">A</span>
                <span class="ncj-ava-item">M</span>
                <span class="ncj-ava-item">K</span>
                <span class="ncj-ava-item">S</span>
              </div>
            </div>
            <button type="button" class="ncj-jam-cta-desktop" id="ncj-goto-jam-pc">${esc(jamBtnLabel)}</button>
          </div>
          <div class="ncj-jam-promo-actions">
            <button type="button" class="ncj-jam-cta-mobile" id="ncj-goto-jam-mob">${esc(jamBtnLabel)}</button>
            <button type="button" class="ncj-qr-circle-btn" id="ncj-open-qr-scanner" title="${esc(tr('Scan QR or enter Jam code', 'Сканировать QR или ввести код', 'Сканувати QR або ввести код'))}">${QR_ICON_SVG}</button>
          </div>
        </div>
      `;
    } else {
      // ── JAM TAB ──────────────────────────────────────────────────────────
      if (!jamState.active) {
        bodyHtml += `
          <div class="ncj-card is-active-box">
            <div style="font-size:15px;font-weight:780;">✨ ${esc(tr('Start a Noctra Jam', 'Начать совместный Jam', 'Почати спільний Jam'))}</div>
            <div style="font-size:12.5px;color:rgba(226,222,248,0.68);line-height:1.45;">
              ${esc(tr('Invite friends by HTTPS link or QR code. Works in any camera, Discord & Telegram — up to 32 listeners.', 'Приглашайте друзей по ссылке или QR-коду (работает через любую камеру, Telegram и Discord — до 32 друзей).', 'Запрошуйте друзів за посиланням або QR-кодом — до 32 учасників.'))}
            </div>
            <div class="ncj-mode-grid">
              <button type="button" class="ncj-mode-btn ${jamDraftMode === 'online' ? 'active' : ''}" data-ncj-mode="online">
                <strong>🌐 ${esc(tr('Online Sync', 'Онлайн (Синхрон)', 'Онлайн (Синхрон)'))}</strong>
                <span>${esc(tr('Everyone hears synced on their own device', 'Каждый слушает синхронно у себя', 'Кожен слухає синхронно у себе'))}</span>
              </button>
              <button type="button" class="ncj-mode-btn ${jamDraftMode === 'room' ? 'active' : ''}" data-ncj-mode="room">
                <strong>🔊 ${esc(tr('In One Room', 'В одной комнате', 'В одній кімнаті'))}</strong>
                <span>${esc(tr('Plays on host speaker; guests add tracks', 'Звук на устройстве хоста; гости кидают треки', 'Звук на пристрої хоста; гості кидають треки'))}</span>
              </button>
            </div>
            <button type="button" class="ncj-pill-btn primary" id="ncj-start-jam" style="width:100%;height:44px;font-size:14.5px;">
              ✨ ${esc(tr('Start Jam', 'Начать Jam', 'Почати Jam'))}
            </button>
          </div>

          <div class="ncj-card">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <div style="font-size:13.5px;font-weight:720;">${esc(tr('Join a friend’s Jam', 'Подключиться к комнате друга', 'Приєднатися до кімнати друга'))}</div>
              <button type="button" class="ncj-pill-btn sm" id="ncj-open-qr-scanner-tab">📷 QR</button>
            </div>
            <div class="ncj-row-inline">
              <input type="text" class="ncj-input" id="ncj-join-code" placeholder="${esc(tr('6-char code (e.g. N7K4QP) or link...', 'Код комнаты (например N7K4QP) или ссылка...', 'Код кімнати або посилання...'))}">
              <button type="button" class="ncj-pill-btn primary" id="ncj-join-btn">${esc(tr('Join', 'Войти', 'Увійти'))}</button>
            </div>
          </div>
        `;
      } else {
        const inviteLink = buildJamInviteLink();
        const participantsArr = Array.from(jamState.participants.values());
        if (!participantsArr.some((u) => u.deviceId === myId)) {
          participantsArr.unshift({ deviceId: myId, name: getUserDisplayName(), isHost: jamState.isHost });
        }
        const canControl = jamState.isHost || jamState.allowGuestControl;

        bodyHtml += `
          <div class="ncj-qr-box">
            ${buildSimpleQrSvg(inviteLink)}
            <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:7px;">
              <div style="font-size:11px;font-weight:700;color:rgba(226,222,248,0.58);text-transform:uppercase;">
                ${jamState.mode === 'room' ? '🔊 ' + tr('In-Room Speaker', 'В одной комнате', 'В одній кімнаті') : '🌐 ' + tr('Online Synchronized Jam', 'Онлайн Jam', 'Онлайн Jam')}
              </div>
              <div class="ncj-room-code">${esc(jamState.code)}</div>
              <div class="ncj-row-inline">
                <button type="button" class="ncj-pill-btn sm primary" id="ncj-copy-jam-link" style="flex:1;">🔗 ${esc(tr('Share link', 'Поделиться', 'Поділитися'))}</button>
                <button type="button" class="ncj-pill-btn sm" id="ncj-copy-jam-code">📋 ${esc(tr('Code', 'Код', 'Код'))}</button>
              </div>
            </div>
          </div>

          <div class="ncj-section-head">
            <span class="ncj-section-label">${esc(tr('Participants', 'Участники', 'Учасники'))} (${participantsArr.length}/${MAX_JAM_USERS})</span>
            <span style="font-size:12px;color:#a89bff;font-weight:700;">${jamState.isHost ? '👑 Host' : tr('Guest', 'Гость', 'Гість')}</span>
          </div>
          <div class="ncj-participants">
            ${participantsArr.map((u) => `
              <span class="ncj-user-chip ${u.isHost ? 'is-host' : ''}">
                <span class="ncj-user-dot">${esc(String(u.name || 'U').charAt(0).toUpperCase())}</span>
                <span>${esc(u.name || 'Listener')}${u.isHost ? ' 👑' : ''}</span>
              </span>
            `).join('')}
          </div>
        `;

        if (jamState.isHost) {
          bodyHtml += `
            <div class="ncj-card">
              <label class="ncj-toggle-row" style="cursor:pointer;">
                <span>${esc(tr('Allow guests to control queue & playback', 'Разрешить гостям управлять очередью и паузой', 'Дозволити гостям керувати чергою та паузою'))}</span>
                <input type="checkbox" id="ncj-guest-perm" ${jamState.allowGuestControl ? 'checked' : ''} style="width:18px;height:18px;accent-color:#a89bff;">
              </label>
            </div>
          `;
        } else if (canControl) {
          bodyHtml += `
            <div class="ncj-row-inline">
              <button type="button" class="ncj-pill-btn sm" id="ncj-jam-prev" style="flex:1;">⏮</button>
              <button type="button" class="ncj-pill-btn sm primary" id="ncj-jam-toggle" style="flex:2;">${jamState.isPlaying ? '⏸ Pause' : '▶ Play'}</button>
              <button type="button" class="ncj-pill-btn sm" id="ncj-jam-next" style="flex:1;">⏭</button>
            </div>
          `;
        }

        bodyHtml += `
          <div class="ncj-section-head"><span class="ncj-section-label">${esc(tr('Jam Queue', 'Очередь Jam', 'Черга Jam'))} (${jamState.queue.length})</span></div>
          <div class="ncj-row-inline">
            <input type="text" class="ncj-input" id="ncj-jam-search" placeholder="${esc(tr('Search track to add...', 'Найти и кинуть трек в Jam...', 'Знайти і додати трек у Jam...'))}">
            <button type="button" class="ncj-pill-btn sm primary" id="ncj-jam-search-btn">+</button>
          </div>
        `;

        if (jamSearchResults.length > 0) {
          bodyHtml += `<div class="ncj-jam-queue">`;
          jamSearchResults.slice(0, 5).forEach((t, idx) => {
            bodyHtml += `
              <div class="ncj-jam-qitem" style="background:rgba(168,155,255,0.13);">
                <img src="${esc(t.thumbnail || '')}" alt="" onerror="this.style.visibility='hidden'">
                <div class="ncj-jam-qitem-info">
                  <div class="ncj-jam-qitem-title">${esc(t.title)}</div>
                  <div class="ncj-jam-qitem-sub">${esc(t.artist)}</div>
                </div>
                <button type="button" class="ncj-pill-btn sm primary" data-ncj-add-idx="${idx}">+</button>
              </div>
            `;
          });
          bodyHtml += `</div>`;
        }

        if (jamState.queue.length === 0) {
          bodyHtml += `<div style="font-size:12px;color:rgba(226,222,248,0.48);text-align:center;padding:6px 0;">${esc(tr('Queue is empty — search above to add tracks together', 'Очередь пуста — добавьте треки через поиск выше', 'Черга порожня — додайте треки вище'))}</div>`;
        } else {
          bodyHtml += `<div class="ncj-jam-queue">`;
          jamState.queue.forEach((item) => {
            const t = item.track || {};
            bodyHtml += `
              <div class="ncj-jam-qitem">
                <img src="${esc(t.thumbnail || '')}" alt="" onerror="this.style.visibility='hidden'">
                <div class="ncj-jam-qitem-info">
                  <div class="ncj-jam-qitem-title">${esc(t.title || '')}</div>
                  <div class="ncj-jam-qitem-sub">${esc(t.artist || '')} • ${esc(item.addedBy || 'Guest')}</div>
                </div>
                ${canControl ? `<button type="button" class="ncj-pill-btn sm" data-ncj-rem-q="${esc(item.id)}" style="padding:4px 8px;">✕</button>` : ''}
              </div>
            `;
          });
          bodyHtml += `</div>`;
        }

        bodyHtml += `
          <button type="button" class="ncj-pill-btn danger" id="ncj-leave-jam" style="width:100%;">
            ${jamState.isHost ? tr('End Jam for everyone', 'Завершить Jam для всех', 'Завершити Jam для всіх') : tr('Leave Jam', 'Выйти из Jam', 'Вийти з Jam')}
          </button>
        `;
      }
    }

    root.innerHTML = `
      <div class="ncj-drag-handle"></div>
      <div class="ncj-header">
        <div class="ncj-header-title">
          <span class="ncj-header-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="14" height="10" rx="2"/><path d="M8 21h4"/><path d="M10 13v8"/><rect x="16" y="9" width="6" height="12" rx="1.5"/></svg>
          </span>
          <span>${esc(tr('Devices & Jam', 'Устройства и Jam', 'Пристрої та Jam'))}</span>
          <span class="ncj-new-badge">NEW</span>
        </div>
        <button type="button" class="ncj-close-btn" id="ncj-close">✕</button>
      </div>
      <div class="ncj-tabs-track">
        <button type="button" class="ncj-tab ${activeTab === 'devices' && !qrScannerOpen ? 'active' : ''}" data-ncj-tab="devices">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
          <span>${esc(tr('Devices', 'Устройства', 'Пристрої'))}</span>
        </button>
        <button type="button" class="ncj-tab ${activeTab === 'jam' && !qrScannerOpen ? 'active' : ''}" data-ncj-tab="jam">
          <span class="ncj-sparkle-ico">✨</span>
          <span>Jam${jamState.active ? ` (${jamState.code})` : ''}</span>
        </button>
      </div>
      <div class="ncj-body">${bodyHtml}</div>
    `;

    // Bind events
    root.querySelector('#ncj-close')?.addEventListener('click', closeDrawer);
    root.querySelectorAll('[data-ncj-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        qrScannerOpen = false;
        stopQrCamera();
        activeTab = el.dataset.ncjTab;
        renderDrawer();
      });
    });

    root.querySelector('#ncj-refresh-audio')?.addEventListener('click', () => refreshAudioOutputs(true));
    root.querySelector('#ncj-refresh-connect')?.addEventListener('click', async () => {
      if (connectJoined && connectTopic) {
        publishConnectPresence();
        sendBroadcast(connectTopic, 'device_discover', { from: getDeviceId() });
      } else {
        disconnectWs();
        await ensureWsConnected();
      }
      toast(tr('Searching for your Noctra devices...', 'Ищем ваши устройства Noctra Connect...', 'Шукаємо пристрої...'), 'info');
    });

    root.querySelectorAll('[data-ncj-sink]').forEach((el) => {
      el.addEventListener('click', () => selectAudioOutput(el.dataset.ncjSink));
    });
    root.querySelectorAll('[data-ncj-device]').forEach((el) => {
      el.addEventListener('click', () => transferPlaybackTo(el.dataset.ncjDevice));
    });
    root.querySelector('#ncj-pull-here')?.addEventListener('click', pullPlaybackHere);
    root.querySelector('#ncj-rem-prev')?.addEventListener('click', () => sendRemoteCommand('prev'));
    root.querySelector('#ncj-rem-toggle')?.addEventListener('click', () => sendRemoteCommand('toggle'));
    root.querySelector('#ncj-rem-next')?.addEventListener('click', () => sendRemoteCommand('next'));

    // Hero inline volume slider & mute button
    root.querySelector('#ncj-hero-vol')?.addEventListener('input', (e) => {
      const v = Math.max(0, Math.min(1, Number(e.target.value) || 0));
      if (remoteTargetDeviceId) {
        sendRemoteCommand('volume', { value: v });
      } else if (b && typeof b.setVolumeLocal === 'function') {
        b.setVolumeLocal(v);
      }
    });
    root.querySelector('#ncj-hero-mute')?.addEventListener('click', () => {
      const slider = root.querySelector('#ncj-hero-vol');
      const curV = slider ? Number(slider.value) : activeVol;
      const nextV = curV > 0.02 ? 0 : 0.85;
      if (slider) slider.value = String(nextV);
      if (remoteTargetDeviceId) sendRemoteCommand('volume', { value: nextV });
      else if (b && typeof b.setVolumeLocal === 'function') b.setVolumeLocal(nextV);
    });

    const handleStartOrOpenJam = () => {
      if (jamState.active) {
        activeTab = 'jam';
        renderDrawer();
      } else {
        startJam('online');
      }
    };
    root.querySelector('#ncj-goto-jam-pc')?.addEventListener('click', handleStartOrOpenJam);
    root.querySelector('#ncj-goto-jam-mob')?.addEventListener('click', handleStartOrOpenJam);

    const openQrModal = () => {
      if (jamState.active) {
        activeTab = 'jam';
        qrScannerOpen = false;
        renderDrawer();
        return;
      }
      qrScannerOpen = true;
      renderDrawer();
    };
    root.querySelector('#ncj-open-qr-scanner')?.addEventListener('click', openQrModal);
    root.querySelector('#ncj-open-qr-scanner-tab')?.addEventListener('click', openQrModal);
    root.querySelector('#ncj-launch-fs-cam')?.addEventListener('click', () => {
      openFullscreenQrScanner();
    });
    root.querySelector('#ncj-close-qr')?.addEventListener('click', () => {
      qrScannerOpen = false;
      stopQrCamera();
      renderDrawer();
    });
    root.querySelector('#ncj-qr-code-go')?.addEventListener('click', () => {
      const val = root.querySelector('#ncj-qr-code-input')?.value || '';
      if (typeof window.handleNoctraDeepLink === 'function' && window.handleNoctraDeepLink(val)) return;
      joinJam(val);
    });
    root.querySelector('#ncj-qr-code-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') root.querySelector('#ncj-qr-code-go')?.click();
    });

    root.querySelector('#ncj-rename-dev')?.addEventListener('click', () => {
      openRenameDeviceModal();
    });

    // Jam bindings
    root.querySelectorAll('[data-ncj-mode]').forEach((el) => {
      el.addEventListener('click', () => { jamDraftMode = el.dataset.ncjMode; renderDrawer(); });
    });
    root.querySelector('#ncj-start-jam')?.addEventListener('click', () => startJam(jamDraftMode));
    root.querySelector('#ncj-join-btn')?.addEventListener('click', () => {
      const val = root.querySelector('#ncj-join-code')?.value || '';
      joinJam(val);
    });
    root.querySelector('#ncj-join-code')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') joinJam(e.target.value);
    });
    root.querySelector('#ncj-copy-jam-link')?.addEventListener('click', async () => {
      const link = buildJamInviteLink();
      try {
        if (isMobileUi() && navigator.share) {
          await navigator.share({ title: `Noctra Jam (${jamState.code})`, url: link });
          return;
        }
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
      try {
        await navigator.clipboard.writeText(link);
        toast(tr('Jam link copied!', 'Ссылка Jam скопирована!', 'Посилання Jam скопійовано!'), 'success');
      } catch (_) {}
    });
    root.querySelector('#ncj-copy-jam-code')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(jamState.code);
        toast(`${tr('Code copied:', 'Код скопирован:', 'Код скопійовано:')} ${jamState.code}`, 'success');
      } catch (_) {}
    });
    root.querySelector('#ncj-guest-perm')?.addEventListener('change', (e) => {
      jamState.allowGuestControl = Boolean(e.target.checked);
      broadcastJamSnapshot();
    });
    root.querySelector('#ncj-jam-prev')?.addEventListener('click', () => sendJamGuestControl('prev'));
    root.querySelector('#ncj-jam-toggle')?.addEventListener('click', () => sendJamGuestControl('toggle'));
    root.querySelector('#ncj-jam-next')?.addEventListener('click', () => sendJamGuestControl('next'));
    root.querySelector('#ncj-leave-jam')?.addEventListener('click', () => leaveJam(true));
    root.querySelectorAll('[data-ncj-rem-q]').forEach((el) => {
      el.addEventListener('click', () => removeJamQueueItem(el.dataset.ncjRemQ));
    });
    root.querySelectorAll('[data-ncj-add-idx]').forEach((el) => {
      el.addEventListener('click', () => {
        const t = jamSearchResults[Number(el.dataset.ncjAddIdx)];
        if (t) {
          addTrackToJam(t);
          jamSearchResults = [];
          renderDrawer();
        }
      });
    });

    const runJamSearch = async () => {
      const q = (root.querySelector('#ncj-jam-search')?.value || '').trim();
      const port = (bridge() && bridge().getServerPort && bridge().getServerPort()) || 19742;
      if (!q) return;
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/search?q=${encodeURIComponent(q)}&limit=6`);
        const d = await res.json();
        jamSearchResults = (d && Array.isArray(d.tracks)) ? d.tracks : [];
        renderDrawer();
      } catch (_) {}
    };
    root.querySelector('#ncj-jam-search-btn')?.addEventListener('click', runJamSearch);
    root.querySelector('#ncj-jam-search')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') runJamSearch();
    });
  }

  /* ── Boot ────────────────────────────────────────────────────────────── */
  function boot() {
    ensureDom();
    document.addEventListener('click', (e) => {
      const trg = e.target && e.target.closest ? e.target.closest('#btn-devices-connect, #btn-mini-devices, [data-ncj-open]') : null;
      if (trg) {
        e.preventDefault();
        e.stopPropagation();
        toggleDrawer();
      }
    });

    // Do NOT probe audio outputs synchronously on boot — fetch lazily when Devices popover opens (zero startup overhead!)
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
        navigator.mediaDevices.addEventListener('devicechange', () => { if (drawerOpen) refreshAudioOutputs(false); });
      }
    } catch (_) {}

    if (selectedSinkId && selectedSinkId !== 'default') {
      setTimeout(() => {
        const b = bridge();
        if (b && typeof b.setOutputDevice === 'function') b.setOutputDevice(selectedSinkId);
      }, 1000);
    }

    // Reconnect immediately whenever NoctraCloud auth / bundled config becomes ready!
    window.addEventListener('noctra:auth-changed', () => {
      if (getSession()) {
        disconnectWs();
        ensureWsConnected();
      } else if (!jamState.active) {
        disconnectWs();
      }
    });

    // Relay tiny 90-byte cloud sync ping over Connect channel (replaces multi-MB postgres_changes!)
    window.addEventListener('noctra:state-pushed', (ev) => {
      if (connectJoined && connectTopic) {
        sendBroadcast(connectTopic, 'cloud_state_updated', {
          from: getDeviceId(),
          rev: (ev && ev.detail && ev.detail.revision) || 0
        });
      }
    });

    setTimeout(() => {
      syncAndroidBackgroundStandby();
      if (getSession()) ensureWsConnected();
    }, 1500);

    // Native Android screen-off heartbeat hook: keeps WebSocket & presence 100% alive in background!
    const bindNativeTick = () => {
      if (window.MurielConnectNative && typeof window.MurielConnectNative.onTick === 'function' && !window.__ncjNativeTickBound) {
        window.__ncjNativeTickBound = true;
        window.MurielConnectNative.onTick(() => {
          if (getSession() || jamState.active) {
            if (!wsConnected || !ws || ws.readyState !== 1) ensureWsConnected();
            else {
              wsSend('phoenix', 'heartbeat', {});
              publishConnectPresence();
            }
          }
        });
      }
    };
    bindNativeTick();
    setTimeout(bindNativeTick, 2500);

    document.addEventListener('visibilitychange', () => {
      syncAndroidBackgroundStandby();
      if (getSession() || jamState.active) {
        ensureWsConnected();
        if (wsConnected) {
          wsSend('phoenix', 'heartbeat', {});
          publishConnectPresence();
        }
      }
    });
    window.addEventListener('resize', () => {
      if (drawerOpen) syncDrawerAlignment();
    }, { passive: true });

    setInterval(() => {
      if ((getSession() || jamState.active) && !wsConnected) ensureWsConnected();
      if (connectJoined || (jamState.active && jamState.isHost)) {
        notifyPlaybackChanged('tick');
      }
    }, 6000);

    const audio = document.getElementById('native-audio') || document.querySelector('audio');
    if (audio) {
      audio.addEventListener('play', () => notifyPlaybackChanged('play'));
      audio.addEventListener('pause', () => notifyPlaybackChanged('pause'));
      audio.addEventListener('seeked', () => notifyPlaybackChanged('seek'));
      audio.addEventListener('volumechange', () => notifyPlaybackChanged('volume'));
    }
  }

  window.NoctraConnectJam = {
    openDrawer,
    closeDrawer,
    toggleDrawer,
    startJam,
    joinJam,
    leaveJam,
    addTrackToJam,
    playTrackRemote,
    syncAndroidBackgroundStandby,
    isJamActive: () => jamState.active,
    isControllingRemote: () => Boolean(remoteTargetDeviceId),
    sendRemoteCommand,
    notifyPlaybackChanged
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
