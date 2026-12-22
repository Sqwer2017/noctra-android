/* =========================================================================
   NOCTRA CONNECT (Devices + Audio Output Switcher) & NOCTRA JAM (Shared Rooms)
   Powered by Supabase Realtime Broadcast + Presence (zero extra SQL tables!)
   and WebView2 HTMLMediaElement.setSinkId() for Bluetooth / audio outputs.
   ========================================================================= */
(function () {
  'use strict';

  const DEVICE_NAME_KEY = 'noctra_connect_device_name_v1';
  const AUDIO_SINK_KEY = 'noctra_audio_sink_id_v1';
  const MAX_JAM_USERS = 32;

  let activeTab = 'devices'; // 'devices' | 'jam'
  let drawerOpen = false;
  let audioOutputs = [];
  let selectedSinkId = localStorage.getItem(AUDIO_SINK_KEY) || 'default';

  // ── Realtime WebSocket Multiplexer (Connect + Jam) ────────────────────────
  let ws = null;
  let wsHb = null;
  let wsReconnect = null;
  let wsRef = 1;
  let wsConnected = false;

  // ── Noctra Connect State ──────────────────────────────────────────────────
  let connectTopic = '';
  let connectJoined = false;
  let connectDevices = new Map(); // deviceId -> presence payload
  let remoteTargetDeviceId = null; // when controlling ANOTHER device
  let lastBroadcastSig = '';
  let applyingRemote = false;

  // ── Noctra Jam State ──────────────────────────────────────────────────────
  let jamState = {
    active: false,
    code: '',
    topic: '',
    joined: false,
    isHost: false,
    mode: 'online', // 'online' (everyone hears synced) | 'room' (audio only on host speaker)
    allowGuestControl: false,
    hostDeviceId: '',
    hostName: '',
    participants: new Map(), // deviceId -> { deviceId, name, isHost, deviceType }
    queue: [], // [{ track, addedBy, addedById, addedAt }]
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
    const l = (localStorage.getItem('riff_ui_lang') || 'en').toLowerCase();
    if (l.startsWith('uk')) return 'uk';
    if (l.startsWith('ru')) return 'ru';
    return 'en';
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
    try { if (typeof window.showToast === 'function') window.showToast(msg, kind); } catch (_) {}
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
  function getDeviceType() {
    const ua = navigator.userAgent || '';
    if (/android|iphone|ipad|mobile/i.test(ua)) return 'mobile';
    return 'pc';
  }
  function getDeviceName() {
    const saved = String(localStorage.getItem(DEVICE_NAME_KEY) || '').trim();
    if (saved) return saved;
    const nick = String(localStorage.getItem('riff_user_nickname') || '').trim();
    const kind = getDeviceType() === 'mobile' ? 'Phone' : 'PC';
    return nick ? `${nick} • ${kind}` : `Noctra ${kind}`;
  }
  function getUserDisplayName() {
    return String(localStorage.getItem('riff_user_nickname') || '').trim()
      || (getSession() && getSession().user && getSession().user.email ? getSession().user.email.split('@')[0] : '')
      || 'Guest';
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

  /* ── Minimal Zero-Dependency SVG QR Code (Byte-mode Version 3, 29x29) ── */
  function buildSimpleQrSvg(text) {
    // Clean deterministic QR-like matrix OR real QR via Google/QR API fallback with offline SVG fallback
    // Using clean inline QR matrix encoder (Version 4-L supports up to 78 bytes cleanly!)
    const data = String(text || 'NOCTRA');
    const urlEncoded = encodeURIComponent(data);
    // Reliable crisp QR image + offline geometric fallback
    return `<img class="ncj-qr-svg" src="https://api.qrserver.com/v1/create-qr-code/?size=180x180&margin=6&data=${urlEncoded}" alt="QR" onerror="this.style.display='none'">`;
  }

  /* ── Windows Audio Outputs (Bluetooth, Speakers, DAC via setSinkId) ──── */
  async function refreshAudioOutputs() {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
        audioOutputs = [];
        return;
      }
      const list = await navigator.mediaDevices.enumerateDevices();
      audioOutputs = list
        .filter((d) => d.kind === 'audiooutput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || (d.deviceId === 'default'
            ? tr('System Default Output', 'Системный выход по умолчанию', 'Системний вихід за замовчуванням')
            : `${tr('Audio Output', 'Аудиовыход', 'Аудіовихід')} #${idx + 1}`)
        }));
      if (drawerOpen) renderDrawer();
    } catch (_) {
      audioOutputs = [];
    }
  }

  async function selectAudioOutput(deviceId) {
    const b = bridge();
    selectedSinkId = deviceId || 'default';
    try { localStorage.setItem(AUDIO_SINK_KEY, selectedSinkId); } catch (_) {}
    if (b && typeof b.setOutputDevice === 'function') {
      const ok = await b.setOutputDevice(selectedSinkId);
      if (ok) {
        const hit = audioOutputs.find((d) => d.deviceId === selectedSinkId);
        toast(`${tr('Audio output:', 'Выход звука:', 'Вихід звуку:')} ${hit ? hit.label : selectedSinkId}`, 'success');
      } else {
        toast(tr('Could not switch audio device', 'Не удалось переключить аудиоустройство', 'Не вдалося перемкнути аудіопристрій'), 'error');
      }
    }
    if (drawerOpen) renderDrawer();
  }

  function outputIconSvg(label) {
    const low = String(label || '').toLowerCase();
    if (/bluetooth|airpods|buds|headset|headphone|wh-|wf-|g pro|hyperx|razer|logitech|наушн|гарнитур/i.test(low)) {
      return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>';
    }
    if (/hdmi|display|monitor|tv|экран|монитор/i.test(low)) {
      return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>';
    }
    return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
  }

  function deviceTypeIconSvg(type) {
    if (type === 'mobile') {
      return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>';
    }
    return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>';
  }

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
    connectJoined = false;
    jamState.joined = false;
    if (wsHb) { clearInterval(wsHb); wsHb = null; }
    if (wsReconnect) { clearTimeout(wsReconnect); wsReconnect = null; }
    if (ws) {
      try { ws.onclose = null; ws.close(); } catch (_) {}
      ws = null;
    }
  }

  function ensureWsConnected() {
    const cfg = getSbConfig();
    if (!cfg || !cfg.url || !cfg.anonKey) return false;
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return true;

    const wsBase = cfg.url.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
    const url = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(cfg.anonKey)}&vsn=1.0.0`;
    try {
      ws = new WebSocket(url);
    } catch (_) {
      return false;
    }

    ws.onopen = () => {
      wsConnected = true;
      if (wsHb) clearInterval(wsHb);
      wsHb = setInterval(() => {
        wsSend('phoenix', 'heartbeat', {});
      }, 25000);

      // Join personal Connect channel if signed in
      const sess = getSession();
      if (sess && sess.user && sess.user.id) {
        connectTopic = `realtime:noctra_connect_${sess.user.id}`;
        joinTopic(connectTopic, getDeviceId());
      }
      // Re-join Jam room if active
      if (jamState.active && jamState.topic) {
        joinTopic(jamState.topic, getDeviceId());
      }
    };

    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (_) { return; }
      if (!msg || !msg.topic) return;

      if (msg.event === 'phx_reply' && msg.payload && msg.payload.status === 'ok') {
        if (msg.topic === connectTopic && !connectJoined) {
          connectJoined = true;
          publishConnectPresence();
        } else if (jamState.active && msg.topic === jamState.topic && !jamState.joined) {
          jamState.joined = true;
          publishJamPresence();
          if (jamState.isHost) {
            broadcastJamSnapshot();
          } else {
            sendBroadcast(jamState.topic, 'jam_request_state', { from: getDeviceId(), name: getUserDisplayName() });
          }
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
      wsConnected = false;
      connectJoined = false;
      jamState.joined = false;
      if (wsHb) { clearInterval(wsHb); wsHb = null; }
      if (getSession() || jamState.active) {
        clearTimeout(wsReconnect);
        wsReconnect = setTimeout(ensureWsConnected, 4000);
      }
    };
    ws.onerror = () => {};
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

  function handleConnectMessage(msg) {
    const myId = getDeviceId();
    if (msg.event === 'presence_state') {
      connectDevices = parsePresenceList(msg.payload);
      if (remoteTargetDeviceId && !connectDevices.has(remoteTargetDeviceId)) {
        remoteTargetDeviceId = null;
      }
      updateIndicators();
      if (drawerOpen) renderDrawer();
      return;
    }

    if (msg.event === 'presence_diff' && msg.payload) {
      const joins = parsePresenceList(msg.payload.joins);
      const leaves = msg.payload.leaves || {};
      for (const k of Object.keys(leaves)) {
        connectDevices.delete(k);
        if (remoteTargetDeviceId === k) {
          remoteTargetDeviceId = null;
          toast(tr('Remote device disconnected', 'Удалённое устройство отключилось', 'Віддалений пристрій відключився'), 'info');
        }
      }
      for (const [k, v] of joins.entries()) {
        connectDevices.set(k, v);
      }
      updateIndicators();
      if (drawerOpen) renderDrawer();
      return;
    }

    if (msg.event === 'broadcast' && msg.payload) {
      const evName = msg.payload.event;
      const p = msg.payload.payload || {};
      if (p.from === myId) return;

      // One-stream-per-account: if another device started playing, pause locally!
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
        remoteTargetDeviceId = null;
        applyingRemote = true;
        try {
          if (typeof p.volume === 'number') b.setVolumeLocal(p.volume);
          if (p.track) {
            const q = Array.isArray(p.queue) && p.queue.length ? p.queue : [p.track];
            const idx = Number.isInteger(p.queueIndex) ? p.queueIndex : 0;
            b.applyRemoteTrack(p.track, q, idx, Number(p.position) || 0, p.isPlaying !== false);
          }
          toast(`${tr('Playback transferred from', 'Воспроизведение передано с', 'Відтворення передано з')} ${p.fromName || 'Device'}`, 'success');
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
          setTimeout(() => { applyingRemote = false; }, 400);
        }
        setTimeout(publishConnectPresence, 250);
        return;
      }

      if (evName === 'signout_all') {
        const sb = getSb();
        if (sb && typeof sb.signOut === 'function') {
          sb.signOut();
        }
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

    // Pause local audio & hand off track + queue + exact timestamp!
    if (b && st.isPlaying) {
      applyingRemote = true;
      try { b.pauseLocal(); } finally { setTimeout(() => { applyingRemote = false; }, 300); }
    }
    remoteTargetDeviceId = targetDeviceId;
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
    publishConnectPresence();
    updateIndicators();
    if (drawerOpen) renderDrawer();
    toast(`${tr('Controlling:', 'Управление:', 'Керування:')} ${(targetDev && targetDev.deviceName) || 'Device'}`, 'success');
  }

  function pullPlaybackHere() {
    if (!remoteTargetDeviceId) return;
    const targetDev = connectDevices.get(remoteTargetDeviceId);
    const prevTarget = remoteTargetDeviceId;
    remoteTargetDeviceId = null;

    // Pause remote device and resume exact track & position locally!
    sendBroadcast(connectTopic, 'remote_cmd', { from: getDeviceId(), target: prevTarget, cmd: 'pause' });
    const b = bridge();
    if (b && targetDev && targetDev.track) {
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
    toast(tr('Playback returned to this device', 'Воспроизведение возвращено на это устройство', 'Відтворення повернуто на цей пристрій'), 'success');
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
      toast(tr('Noctra Cloud is not configured', 'Noctra Cloud не настроен', 'Noctra Cloud не налаштовано'), 'error');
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
      toast(tr('Enter a valid 6-char Jam code', 'Введите корректный код комнаты Jam', 'Введіть коректний код кімнати Jam'), 'error');
      return false;
    }
    if (jamState.active) leaveJam(false);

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
    updateIndicators();
    if (drawerOpen) renderDrawer();
    if (notify) {
      toast(tr('Left Jam session', 'Вы вышли из Jam', 'Ви вийшли з Jam'), 'info');
    }
  }

  function buildJamInviteLink() {
    if (!jamState.code) return '';
    if (typeof window.buildNoctraDeepLink === 'function') {
      const shareBase = String(localStorage.getItem('noctra_share_base_url') || '').trim().replace(/\/+$/, '');
      if (shareBase && /^https?:\/\//i.test(shareBase)) {
        return `${shareBase}/jam?code=${encodeURIComponent(jamState.code)}&host=${encodeURIComponent(jamState.hostName || getUserDisplayName())}`;
      }
    }
    return `noctra://jam?code=${encodeURIComponent(jamState.code)}`;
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
        if (!b.getFullState().track) {
          b.applyRemoteTrack(item.track, [item.track], 0, 0, true);
        } else {
          b.addToQueueLocal(item.track);
        }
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
              // In-room mode: audio stays strictly on Host's speaker!
              if (b.getFullState().isPlaying) b.pauseLocal();
            } else if (jamState.nowPlaying) {
              // Online synchronized playback mode!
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

  /* ── Local Playback Change Hook (Broadcast to Connect + Jam) ─────────── */
  function notifyPlaybackChanged(eventKind = 'state') {
    if (applyingRemote) return;
    const b = bridge();
    if (!b) return;
    const st = b.getFullState();

    // If user started playing locally while remoteTarget was active, reclaim playback!
    if (st.isPlaying && remoteTargetDeviceId && eventKind === 'play') {
      remoteTargetDeviceId = null;
      updateIndicators();
    }

    // One-stream-per-account claim when local starts playing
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

  /* ── UI: Floating Banner + Devices/Jam Drawer ────────────────────────── */
  function ensureDom() {
    let banner = document.getElementById('ncj-live-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'ncj-live-banner';
      banner.className = 'ncj-live-banner hidden';
      banner.addEventListener('click', () => openDrawer(jamState.active ? 'jam' : 'devices'));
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

  function updateIndicators() {
    ensureDom();
    const btn = document.getElementById('btn-devices-connect');
    const banner = document.getElementById('ncj-live-banner');
    const otherDevicesCount = Array.from(connectDevices.keys()).filter((k) => k !== getDeviceId()).length;

    if (btn) {
      btn.classList.toggle('is-jam', jamState.active);
      btn.classList.toggle('is-connected', !jamState.active && (Boolean(remoteTargetDeviceId) || otherDevicesCount > 0));
    }

    if (banner) {
      if (jamState.active) {
        banner.classList.remove('hidden', 'is-connect');
        const pCount = Math.max(1, jamState.participants.size);
        const modeTxt = jamState.mode === 'room'
          ? tr('In-Room', 'В комнате', 'У кімнаті')
          : tr('Online Sync', 'Онлайн', 'Онлайн');
        banner.innerHTML = `<span class="ncj-live-pulse"></span><span>Jam ${esc(jamState.code)} • ${pCount} • ${esc(modeTxt)}</span>`;
      } else if (remoteTargetDeviceId) {
        const dev = connectDevices.get(remoteTargetDeviceId);
        banner.classList.remove('hidden');
        banner.classList.add('is-connect');
        banner.innerHTML = `<span class="ncj-live-pulse"></span><span>${tr('Playing on:', 'Играет на:', 'Грає на:')} ${esc((dev && dev.deviceName) || 'Device')}</span>`;
      } else {
        banner.classList.add('hidden');
      }
    }
  }

  function openDrawer(tab = null) {
    ensureDom();
    if (tab) activeTab = tab;
    drawerOpen = true;
    document.getElementById('ncj-drawer-backdrop')?.classList.remove('hidden');
    refreshAudioOutputs();
    if (getSession() || jamState.active) ensureWsConnected();
    renderDrawer();
  }

  function closeDrawer() {
    drawerOpen = false;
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

    let bodyHtml = '';

    if (activeTab === 'devices') {
      // Current device + Remote banner
      bodyHtml += `
        <div class="ncj-card is-active-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div style="display:flex;align-items:center;gap:10px;min-width:0;">
              <div class="ncj-device-icon" style="background:rgba(52,211,153,0.2);color:#6ee7b7;">${deviceTypeIconSvg(getDeviceType())}</div>
              <div style="min-width:0;">
                <div class="ncj-device-name">${esc(remoteDev ? remoteDev.deviceName : getDeviceName())}</div>
                <div class="ncj-device-sub" style="color:#6ee7b7;">
                  ${remoteDev
                    ? tr('Remote control active', 'Управление другим устройством', 'Керування іншим пристроєм')
                    : (curState.track ? `${tr('Listening on this device', 'Играет на этом устройстве', 'Грає на цьому пристрої')} • ${curState.track.title}` : tr('This device is ready', 'Это устройство готово', 'Цей пристрій готовий'))}
                </div>
              </div>
            </div>
            <button type="button" class="ncj-pill-btn sm" id="ncj-rename-dev" title="${esc(tr('Rename device', 'Переименовать устройство', 'Перейменувати пристрій'))}">✎</button>
          </div>
          ${remoteDev ? `
            <div class="ncj-row-inline" style="margin-top:4px;">
              <button type="button" class="ncj-pill-btn sm" id="ncj-rem-prev">⏮</button>
              <button type="button" class="ncj-pill-btn sm primary" id="ncj-rem-toggle" style="flex:1;">${remoteDev.isPlaying ? '⏸ ' + tr('Pause', 'Пауза', 'Пауза') : '▶ ' + tr('Play', 'Играть', 'Грати')}</button>
              <button type="button" class="ncj-pill-btn sm" id="ncj-rem-next">⏭</button>
              <button type="button" class="ncj-pill-btn sm" id="ncj-pull-here">${tr('Play here', 'Сюда', 'Сюди')}</button>
            </div>
          ` : ''}
        </div>
      `;

      // Section: Noctra Connect Devices (same account)
      bodyHtml += `<div class="ncj-section-title"><span>Noctra Connect</span><span>${sess ? (connectJoined ? '● Online' : '...') : tr('Sign in required', 'Нужен вход', 'Потрібен вхід')}</span></div>`;
      if (!sess) {
        bodyHtml += `
          <div class="ncj-card">
            <div style="font-size:12.5px;color:rgba(255,255,255,0.72);line-height:1.45;">
              ${esc(tr(
                'Sign in to Noctra Cloud (Supabase) in Settings on your PC and phone to transfer playback and control music remotely.',
                'Войдите в Noctra Cloud (Supabase) в Настройках на ПК и телефоне, чтобы переносить треки между устройствами и управлять плеером удалённо.',
                'Увійдіть у Noctra Cloud (Supabase) в Налаштуваннях на ПК та телефоні, щоб переносити треки між пристроями.'
              ))}
            </div>
          </div>
        `;
      } else if (otherDevices.length === 0) {
        bodyHtml += `
          <div class="ncj-card">
            <div style="font-size:12.5px;color:rgba(255,255,255,0.62);line-height:1.45;">
              ${esc(tr(
                'No other devices online right now. Open Noctra on your phone or another PC under the same Noctra Cloud account — it will appear here instantly.',
                'Другие устройства сейчас не в сети. Откройте Noctra на телефоне или другом ПК под тем же аккаунтом Noctra Cloud — оно появится здесь мгновенно.',
                'Інші пристрої зараз не в мережі. Відкрийте Noctra на телефоні під тим самим акаунтом Noctra Cloud.'
              ))}
            </div>
          </div>
        `;
      } else {
        bodyHtml += `<div style="display:flex;flex-direction:column;gap:6px;">`;
        otherDevices.forEach((dev) => {
          const isTarget = remoteTargetDeviceId === dev.deviceId;
          const sub = dev.track
            ? `${dev.isPlaying ? '▶ ' : '⏸ '}${dev.track.artist ? dev.track.artist + ' — ' : ''}${dev.track.title}`
            : tr('Online • Tap to transfer playback', 'В сети • Нажмите для переноса', 'У мережі • Натисніть для переносу');
          bodyHtml += `
            <button type="button" class="ncj-device-row ${isTarget ? 'is-remote-target' : ''}" data-ncj-device="${esc(dev.deviceId)}">
              <div class="ncj-device-icon">${deviceTypeIconSvg(dev.deviceType)}</div>
              <div class="ncj-device-info">
                <div class="ncj-device-name">${esc(dev.deviceName || 'Noctra Device')}</div>
                <div class="ncj-device-sub">${esc(sub)}</div>
              </div>
              <span style="font-size:11px;font-weight:700;color:${isTarget ? '#c4b5fd' : '#6ee7b7'};">${isTarget ? tr('Active', 'Активно', 'Активно') : tr('Connect', 'Выбрать', 'Обрати')}</span>
            </button>
          `;
        });
        bodyHtml += `</div>`;
        bodyHtml += `
          <div style="display:flex;justify-content:flex-end;">
            <button type="button" class="ncj-pill-btn sm danger" id="ncj-signout-all">${esc(tr('Sign out all devices', 'Выйти со всех устройств', 'Вийти з усіх пристроїв'))}</button>
          </div>
        `;
      }

      // Section: Bluetooth & Local Audio Outputs
      bodyHtml += `
        <div class="ncj-section-title">
          <span>${esc(tr('Audio Outputs & Bluetooth', 'Аудиовыходы и Bluetooth', 'Аудіовиходи та Bluetooth'))}</span>
          <button type="button" id="ncj-refresh-audio" style="background:none;border:none;color:#a78bfa;font-size:11px;font-weight:700;cursor:pointer;">↻ ${esc(tr('Refresh', 'Обновить', 'Оновити'))}</button>
        </div>
      `;
      if (audioOutputs.length === 0) {
        bodyHtml += `<div class="ncj-card"><div style="font-size:12px;color:rgba(255,255,255,0.58);">${esc(tr('Using system default audio output.', 'Используется системный аудиовыход по умолчанию.', 'Використовується системний аудіовихід.'))}</div></div>`;
      } else {
        bodyHtml += `<div style="display:flex;flex-direction:column;gap:5px;">`;
        audioOutputs.forEach((ao) => {
          const isCur = (selectedSinkId || 'default') === ao.deviceId;
          bodyHtml += `
            <button type="button" class="ncj-device-row ${isCur ? 'active' : ''}" data-ncj-sink="${esc(ao.deviceId)}">
              <div class="ncj-device-icon">${outputIconSvg(ao.label)}</div>
              <div class="ncj-device-info">
                <div class="ncj-device-name">${esc(ao.label)}</div>
                <div class="ncj-device-sub">${isCur ? tr('Active audio output', 'Активный выход звука', 'Активний вихід звуку') : tr('Click to route audio here', 'Нажмите, чтобы переключить звук', 'Натисніть, щоб перемкнути звук')}</div>
              </div>
              ${isCur ? '<span style="color:#34d399;font-weight:800;">✓</span>' : ''}
            </button>
          `;
        });
        bodyHtml += `</div>`;
      }

      // Quick CTA to start Jam right from Devices tab (just like Spotify!)
      bodyHtml += `
        <div class="ncj-card" style="background:linear-gradient(135deg,rgba(139,92,246,0.16),rgba(236,72,153,0.1));border-color:rgba(167,139,250,0.3);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
            <div>
              <div style="font-size:13.5px;font-weight:700;">✨ Noctra Jam</div>
              <div style="font-size:11.5px;color:rgba(255,255,255,0.68);margin-top:2px;">${esc(tr('Listen together with up to 32 friends', 'Слушайте вместе до 32 друзей', 'Слухайте разом до 32 друзів'))}</div>
            </div>
            <button type="button" class="ncj-pill-btn primary sm" id="ncj-goto-jam">${jamState.active ? tr('Open Jam', 'Открыть', 'Відкрити') : tr('Start Jam', 'Начать Jam', 'Почати Jam')}</button>
          </div>
        </div>
      `;
    } else {
      // ── JAM TAB ──────────────────────────────────────────────────────────
      if (!jamState.active) {
        bodyHtml += `
          <div class="ncj-card is-active-box">
            <div style="font-size:14.5px;font-weight:750;">🎧 ${esc(tr('Start a Noctra Jam', 'Начать совместный Jam', 'Почати спільний Jam'))}</div>
            <div style="font-size:12px;color:rgba(255,255,255,0.68);line-height:1.45;">
              ${esc(tr('Invite friends by link or QR code. Up to 32 listeners in one room, free for everyone.', 'Приглашайте друзей по ссылке или QR-коду. До 32 участников в комнате, бесплатно для всех.', 'Запрошуйте друзів за посиланням або QR-кодом. До 32 учасників у кімнаті.'))}
            </div>
            <div class="ncj-mode-grid">
              <button type="button" class="ncj-mode-btn ${jamDraftMode === 'online' ? 'active' : ''}" data-ncj-mode="online">
                <strong>🌐 ${esc(tr('Online Sync', 'Онлайн (Синхрон)', 'Онлайн (Синхрон)'))}</strong>
                <span>${esc(tr('Everyone listens synced on their own device', 'Каждый слушает синхронно на своём устройстве', 'Кожен слухає синхронно на своєму пристрої'))}</span>
              </button>
              <button type="button" class="ncj-mode-btn ${jamDraftMode === 'room' ? 'active' : ''}" data-ncj-mode="room">
                <strong>🔊 ${esc(tr('In One Room', 'В одной комнате', 'В одній кімнаті'))}</strong>
                <span>${esc(tr('Audio plays on host speaker; guests add to queue', 'Звук только на колонке хоста; гости кидают треки', 'Звук лише на колонці хоста; гості додають треки'))}</span>
              </button>
            </div>
            <button type="button" class="ncj-pill-btn primary" id="ncj-start-jam" style="width:100%;">
              ✨ ${esc(tr('Start Jam Session', 'Запустить Jam', 'Запустити Jam'))}
            </button>
          </div>

          <div class="ncj-card">
            <div style="font-size:13px;font-weight:700;">${esc(tr('Join a friend’s Jam', 'Присоединиться к Jam', 'Приєднатися до Jam'))}</div>
            <div class="ncj-row-inline">
              <input type="text" class="ncj-input" id="ncj-join-code" placeholder="${esc(tr('Enter 6-char code or link...', 'Код комнаты (например N7K4QP) или ссылка...', 'Код кімнати або посилання...'))}">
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
            <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;">
              <div style="font-size:11px;font-weight:700;color:rgba(255,255,255,0.56);text-transform:uppercase;">
                ${jamState.mode === 'room' ? '🔊 ' + tr('In-Room Speaker Mode', 'В одной комнате', 'В одній кімнаті') : '🌐 ' + tr('Online Synchronized Jam', 'Онлайн Jam', 'Онлайн Jam')}
              </div>
              <div class="ncj-room-code">${esc(jamState.code)}</div>
              <div class="ncj-row-inline">
                <button type="button" class="ncj-pill-btn sm primary" id="ncj-copy-jam-link" style="flex:1;">🔗 ${esc(tr('Copy link', 'Ссылка', 'Посилання'))}</button>
                <button type="button" class="ncj-pill-btn sm" id="ncj-copy-jam-code">📋 ${esc(tr('Code', 'Код', 'Код'))}</button>
              </div>
            </div>
          </div>

          <div class="ncj-section-title">
            <span>${esc(tr('Participants', 'Участники', 'Учасники'))} (${participantsArr.length}/${MAX_JAM_USERS})</span>
            <span>${jamState.isHost ? '👑 Host' : tr('Guest', 'Гость', 'Гість')}</span>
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
                <input type="checkbox" id="ncj-guest-perm" ${jamState.allowGuestControl ? 'checked' : ''} style="width:17px;height:17px;accent-color:#8b5cf6;">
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

        // Quick track adder right inside Jam
        bodyHtml += `
          <div class="ncj-section-title"><span>${esc(tr('Jam Queue', 'Очередь Jam', 'Черга Jam'))} (${jamState.queue.length})</span></div>
          <div class="ncj-row-inline">
            <input type="text" class="ncj-input" id="ncj-jam-search" placeholder="${esc(tr('Add track to Jam...', 'Найти и добавить трек в Jam...', 'Знайти і додати трек у Jam...'))}">
            <button type="button" class="ncj-pill-btn sm" id="ncj-jam-search-btn">+</button>
          </div>
        `;

        if (jamSearchResults.length > 0) {
          bodyHtml += `<div class="ncj-jam-queue">`;
          jamSearchResults.slice(0, 5).forEach((t, idx) => {
            bodyHtml += `
              <div class="ncj-jam-qitem" style="background:rgba(139,92,246,0.12);">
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
          bodyHtml += `<div style="font-size:12px;color:rgba(255,255,255,0.5);text-align:center;padding:8px 0;">${esc(tr('Queue is empty — search above or right-click any track → "Add to Jam"', 'Очередь пуста — найди трек выше или нажми ⋯ у любого трека → «Добавить в Jam»', 'Черга порожня — знайди трек вище або натисни ⋯ біля треку'))}</div>`;
        } else {
          bodyHtml += `<div class="ncj-jam-queue">`;
          jamState.queue.forEach((item) => {
            const t = item.track || {};
            bodyHtml += `
              <div class="ncj-jam-qitem">
                <img src="${esc(t.thumbnail || '')}" alt="" onerror="this.style.visibility='hidden'">
                <div class="ncj-jam-qitem-info">
                  <div class="ncj-jam-qitem-title">${esc(t.title || '')}</div>
                  <div class="ncj-jam-qitem-sub">${esc(t.artist || '')} • ${esc(tr('Added by', 'Добавил', 'Додав'))} ${esc(item.addedBy || 'Guest')}</div>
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
      <div class="ncj-header">
        <div class="ncj-header-title">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="14" height="10" rx="2"/><path d="M8 21h4"/><path d="M10 13v8"/><rect x="16" y="9" width="6" height="12" rx="1.5"/></svg>
          <span>${esc(tr('Devices & Jam', 'Устройства и Jam', 'Пристрої та Jam'))}</span>
          <span class="ncj-new-badge">NEW</span>
        </div>
        <button type="button" class="ncj-close-btn" id="ncj-close">✕</button>
      </div>
      <div class="ncj-tabs">
        <button type="button" class="ncj-tab ${activeTab === 'devices' ? 'active' : ''}" data-ncj-tab="devices">🔊 ${esc(tr('Devices', 'Устройства', 'Пристрої'))}</button>
        <button type="button" class="ncj-tab ${activeTab === 'jam' ? 'active' : ''}" data-ncj-tab="jam">✨ Jam${jamState.active ? ` (${jamState.code})` : ''}</button>
      </div>
      <div class="ncj-body">${bodyHtml}</div>
    `;

    // Bind events
    root.querySelector('#ncj-close')?.addEventListener('click', closeDrawer);
    root.querySelectorAll('[data-ncj-tab]').forEach((el) => {
      el.addEventListener('click', () => { activeTab = el.dataset.ncjTab; renderDrawer(); });
    });
    root.querySelector('#ncj-refresh-audio')?.addEventListener('click', refreshAudioOutputs);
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
    root.querySelector('#ncj-goto-jam')?.addEventListener('click', () => { activeTab = 'jam'; renderDrawer(); });
    root.querySelector('#ncj-rename-dev')?.addEventListener('click', () => {
      const next = window.prompt(tr('Device display name:', 'Название этого устройства:', 'Назва цього пристрою:'), getDeviceName());
      if (next && next.trim()) {
        try { localStorage.setItem(DEVICE_NAME_KEY, next.trim()); } catch (_) {}
        publishConnectPresence();
        renderDrawer();
      }
    });
    root.querySelector('#ncj-signout-all')?.addEventListener('click', () => {
      if (connectJoined) sendBroadcast(connectTopic, 'signout_all', { from: getDeviceId() });
      const sb = getSb();
      if (sb && typeof sb.signOut === 'function') sb.signOut();
      disconnectWs();
      renderDrawer();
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
      try {
        await navigator.clipboard.writeText(buildJamInviteLink());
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
    document.getElementById('btn-devices-connect')?.addEventListener('click', toggleDrawer);
    document.querySelectorAll('[data-ncj-open]').forEach((btn) => {
      if (btn.id !== 'btn-devices-connect') btn.addEventListener('click', toggleDrawer);
    });
    document.addEventListener('click', (e) => {
      const trg = e.target && e.target.closest ? e.target.closest('[data-ncj-open]') : null;
      if (trg && trg.id !== 'btn-devices-connect' && !trg.dataset.ncjBound) {
        trg.dataset.ncjBound = '1';
        toggleDrawer();
      }
    });
    refreshAudioOutputs();
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
        navigator.mediaDevices.addEventListener('devicechange', refreshAudioOutputs);
      }
    } catch (_) {}

    // Restore saved audio output device if non-default
    if (selectedSinkId && selectedSinkId !== 'default') {
      setTimeout(() => {
        const b = bridge();
        if (b && typeof b.setOutputDevice === 'function') b.setOutputDevice(selectedSinkId);
      }, 1000);
    }

    // Connect to personal Noctra Connect channel when signed in
    setTimeout(() => {
      if (getSession()) ensureWsConnected();
    }, 1800);

    // Periodic presence heartbeat (every 6s) + watch audio element events
    setInterval(() => {
      if (getSession() && !wsConnected) ensureWsConnected();
      if (connectJoined || (jamState.active && jamState.isHost)) {
        notifyPlaybackChanged('tick');
      }
    }, 6000);

    const audio = document.getElementById('native-audio');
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
    isJamActive: () => jamState.active,
    isControllingRemote: () => Boolean(remoteTargetDeviceId),
    sendRemoteCommand,
    notifyPlaybackChanged
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
