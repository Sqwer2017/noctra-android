/* =========================================================================
   NOCTRACLOUD (Android & Mobile) — Ultra-Low-Egress Instant Auth + Two-Way Sync
   - Meta-first sync (80-byte revision check before downloading payload)
   - Minimal POST responses (`select=revision,updated_at` = 45 bytes!)
   - Tiered push debounce (6s for library edits, 180s for playback telemetry)
   - Zero postgres_changes egress bloat (uses 90-byte Connect broadcast pings)
   - Transparent pulsing emerald-green Noctra emblem at the VERY BOTTOM of mobile sidebar
     + Settings toggle to show/hide it
   ========================================================================= */
(function () {
  'use strict';

  const CFG_KEY = 'noctra_supabase_config_v1';
  const SESSION_KEY = 'noctra_supabase_session_v1';
  const AUTO_KEY = 'noctra_supabase_auto_v1';
  const REV_KEY = 'noctra_supabase_last_rev_v1';
  const HASH_KEY = 'noctra_cloud_last_hash_v1';
  const TOPBAR_ICON_KEY = 'noctra_cloud_topbar_icon_v1';

  const HIGH_PUSH_DEBOUNCE_MS = 6000;
  const LOW_PUSH_DEBOUNCE_MS = 180000;
  const POLL_INTERVAL_MS = 300000;

  let authMode = 'signin';
  let busy = false;
  let syncInFlight = false;
  let highDirtyTimer = null;
  let lowDirtyTimer = null;
  let pollTimer = null;
  let rtConnected = false;
  let lastSyncAt = 0;
  let lastRevision = 0;
  let lastErrorMsg = '';
  let lastInfoMsg = '';
  let bundledConfig = null;
  let refreshInFlight = null;

  function getLang() {
    const l = (localStorage.getItem('muriel_ui_lang') || localStorage.getItem('riff_ui_lang') || navigator.language || 'ru').toLowerCase();
    if (l.startsWith('ru')) return 'ru';
    if (l.startsWith('uk')) return 'uk';
    return 'en';
  }

  function txt(en, ru, uk) {
    const l = getLang();
    if (l === 'ru') return ru || en;
    if (l === 'uk') return uk || ru || en;
    return en;
  }

  function toast(msg, kind = 'info') {
    try {
      if (typeof window.showToast === 'function') {
        window.showToast(msg, kind);
        return;
      }
      if (window.MurielCore && typeof window.MurielCore.toast === 'function') {
        window.MurielCore.toast(msg, kind);
      }
    } catch (_) {}
  }

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (_) {
      return fallback;
    }
  }

  function writeJson(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); } catch (_) {}
  }

  function normalizeUrl(raw) {
    return String(raw || '').trim().replace(/\/+$/, '');
  }

  function fastHash(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16) + ':' + s.length;
  }

  function getConfig() {
    const saved = readJson(CFG_KEY, null) || {};
    const defaults = bundledConfig
      || ((window.__NOCTRA_SUPABASE_DEFAULTS__ && typeof window.__NOCTRA_SUPABASE_DEFAULTS__ === 'object')
        ? window.__NOCTRA_SUPABASE_DEFAULTS__
        : {});
    const isBundled = Boolean((bundledConfig && bundledConfig.url && bundledConfig.anonKey)
      || (window.__NOCTRA_SUPABASE_DEFAULTS__ && window.__NOCTRA_SUPABASE_DEFAULTS__.url && window.__NOCTRA_SUPABASE_DEFAULTS__.anonKey));
    return {
      url: normalizeUrl(isBundled ? defaults.url : (saved.url || defaults.url || '')),
      anonKey: String(isBundled ? defaults.anonKey : (saved.anonKey || defaults.anonKey || '')).trim(),
      bundled: isBundled
    };
  }

  function saveConfig(url, anonKey) {
    const clean = { url: normalizeUrl(url), anonKey: String(anonKey || '').trim() };
    writeJson(CFG_KEY, clean);
    return clean;
  }

  function hasConfig() {
    const cfg = getConfig();
    return Boolean(/^https?:\/\/[^/\s]+/i.test(cfg.url) && cfg.anonKey.length >= 20);
  }

  function getSession() {
    const s = readJson(SESSION_KEY, null);
    if (!s || !s.access_token || !s.user || !s.user.id) return null;
    return s;
  }

  function saveSession(data) {
    if (!data || !data.access_token || !data.user) return null;
    const expiresIn = Number(data.expires_in) || 3600;
    const session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token || '',
      expires_at: data.expires_at
        ? (Number(data.expires_at) > 1e12 ? Number(data.expires_at) : Number(data.expires_at) * 1000)
        : (Date.now() + expiresIn * 1000),
      user: {
        id: data.user.id,
        email: data.user.email || ''
      }
    };
    writeJson(SESSION_KEY, session);
    return session;
  }

  function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch (_) {}
    try { localStorage.removeItem(REV_KEY); } catch (_) {}
    try { localStorage.removeItem(HASH_KEY); } catch (_) {}
    lastRevision = 0;
    lastSyncAt = 0;
  }

  function isAutoOn() {
    return localStorage.getItem(AUTO_KEY) !== '0';
  }

  function isTopbarIconEnabled() {
    return localStorage.getItem(TOPBAR_ICON_KEY) !== '0';
  }

  function setTopbarIconEnabled(val) {
    try { localStorage.setItem(TOPBAR_ICON_KEY, val ? '1' : '0'); } catch (_) {}
    updateUI();
  }

  function formatTimeShort(ts) {
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleString(undefined, {
        month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
      });
    } catch (_) {
      return new Date(ts).toLocaleTimeString();
    }
  }

  /* ── NoctraCloud Auth & REST Helpers ───────────────────────────────── */
  async function sbAuthRequest(path, body, accessToken) {
    const cfg = getConfig();
    if (!cfg.url || !cfg.anonKey) {
      throw new Error(txt('NoctraCloud server is not configured', 'Сервер NoctraCloud не настроен'));
    }
    const headers = {
      apikey: cfg.anonKey,
      'Content-Type': 'application/json'
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

    const res = await fetch(`${cfg.url}/auth/v1${path}`, {
      method: 'POST',
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000)
    });
    let json = {};
    try { json = await res.json(); } catch (_) {}
    if (!res.ok) {
      const msg = json.msg || json.error_description || json.message || json.error || `HTTP ${res.status}`;
      throw new Error(msg);
    }
    return json;
  }

  async function ensureFreshSession() {
    const sess = getSession();
    if (!sess) return null;
    if (sess.expires_at && Date.now() < sess.expires_at - 90000) {
      return sess;
    }
    if (!sess.refresh_token) return sess;
    if (refreshInFlight) return refreshInFlight;
    const usedRefreshToken = sess.refresh_token;
    refreshInFlight = (async () => {
      try {
        const refreshed = await sbAuthRequest('/token?grant_type=refresh_token', {
          refresh_token: usedRefreshToken
        });
        return saveSession(refreshed);
      } catch (err) {
        const latest = getSession();
        if (latest && latest.refresh_token && latest.refresh_token !== usedRefreshToken && latest.expires_at > Date.now() + 30000) {
          return latest;
        }
        const msg = String((err && err.message) || '');
        if (/invalid|expired|revoked|not found|already_used/i.test(msg)) {
          clearSession();
          updateUI();
          try { window.dispatchEvent(new Event('noctra:auth-changed')); } catch (_) {}
        }
        throw err;
      } finally {
        refreshInFlight = null;
      }
    })();
    return refreshInFlight;
  }

  async function sbRest(path, options = {}) {
    const cfg = getConfig();
    const sess = await ensureFreshSession();
    if (!sess || !cfg.url || !cfg.anonKey) {
      throw new Error(txt('Sign in to NoctraCloud first', 'Сначала войдите в аккаунт NoctraCloud'));
    }
    const headers = Object.assign({
      apikey: cfg.anonKey,
      Authorization: `Bearer ${sess.access_token}`,
      'Content-Type': 'application/json'
    }, options.headers || {});

    const res = await fetch(`${cfg.url}/rest/v1${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(options.timeoutMs || 25000)
    });

    let data = null;
    const text = await res.text();
    if (text) {
      try { data = JSON.parse(text); } catch (_) { data = text; }
    }
    if (!res.ok) {
      const detail = (data && typeof data === 'object' && (data.message || data.hint || data.details || data.error)) || text || `HTTP ${res.status}`;
      throw new Error(String(detail));
    }
    return data;
  }

  /* ── Auth Actions ──────────────────────────────────────────────────── */
  async function signIn(email, password) {
    const cleanEmail = String(email || '').trim();
    const cleanPass = String(password || '');
    if (!cleanEmail || !cleanPass) {
      throw new Error(txt('Enter email and password', 'Введите email и пароль'));
    }
    const data = await sbAuthRequest('/token?grant_type=password', {
      email: cleanEmail,
      password: cleanPass
    });
    const sess = saveSession(data);
    if (!sess) throw new Error(txt('Sign in failed', 'Не удалось войти'));
    lastErrorMsg = '';
    lastInfoMsg = '';
    updateUI();
    try { window.dispatchEvent(new Event('noctra:auth-changed')); } catch (_) {}
    await syncNow({ forcePush: false, forcePull: true, showToastSuccess: false });
    toast(txt('Signed in to NoctraCloud!', 'Вход в NoctraCloud выполнен!'), 'success');
    return sess;
  }

  async function signUp(email, password) {
    const cleanEmail = String(email || '').trim();
    const cleanPass = String(password || '');
    if (!cleanEmail || cleanPass.length < 6) {
      throw new Error(txt('Enter a valid email and password (min 6 characters)', 'Введите email и пароль (минимум 6 символов)'));
    }
    const data = await sbAuthRequest('/signup', {
      email: cleanEmail,
      password: cleanPass
    });
    if (data && data.access_token && data.user) {
      const sess = saveSession(data);
      lastErrorMsg = '';
      lastInfoMsg = '';
      updateUI();
      try { window.dispatchEvent(new Event('noctra:auth-changed')); } catch (_) {}
      await syncNow({ forcePush: true, forcePull: true, showToastSuccess: false });
      toast(txt('NoctraCloud account created & synced!', 'Аккаунт NoctraCloud создан и синхронизирован!'), 'success');
      return { session: sess, needsEmailConfirm: false };
    }
    lastErrorMsg = '';
    lastInfoMsg = txt(
      'Check your inbox to confirm your email, then click Sign In.',
      'Письмо отправлено на почту! Подтвердите email и нажмите «Войти».'
    );
    authMode = 'signin';
    updateUI();
    toast(lastInfoMsg, 'info');
    return { session: null, needsEmailConfirm: true };
  }

  async function signOut() {
    const sess = getSession();
    if (sess && sess.access_token) {
      try { await sbAuthRequest('/logout', null, sess.access_token); } catch (_) {}
    }
    clearSession();
    rtConnected = false;
    lastErrorMsg = '';
    lastInfoMsg = '';
    updateUI();
    try { window.dispatchEvent(new Event('noctra:auth-changed')); } catch (_) {}
    toast(txt('Signed out of NoctraCloud', 'Вы вышли из NoctraCloud'), 'info');
  }

  /* ── Ultra-Low-Egress Lossless Two-Way Cloud Sync ──────────────────── */
  async function fetchRemoteState(userId) {
    const rows = await sbRest(`/noctra_user_state?user_id=eq.${encodeURIComponent(userId)}&select=user_id,device_id,payload,media_hash,revision,updated_at&limit=1`);
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }

  async function fetchRemoteStateMeta(userId) {
    const rows = await sbRest(`/noctra_user_state?user_id=eq.${encodeURIComponent(userId)}&select=device_id,media_hash,revision,updated_at&limit=1`);
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }

  async function fetchRemoteMedia(userId) {
    const rows = await sbRest(`/noctra_user_media?user_id=eq.${encodeURIComponent(userId)}&select=media_hash,payload,updated_at&limit=1`);
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }

  async function syncNow(options = {}) {
    const {
      forcePush = false,
      forcePull = false,
      pullOnly = false,
      showToastSuccess = false
    } = options;

    if (syncInFlight) return false;
    const sess = await ensureFreshSession().catch((err) => {
      lastErrorMsg = (err && err.message) || 'Auth failed';
      updateUI();
      return null;
    });
    const CS = window.NoctraCloudSync;
    if (!sess || !CS) return false;

    syncInFlight = true;
    updateUI();

    try {
      const uid = sess.user.id;
      const meta = CS.getMeta();
      const savedRev = Number(localStorage.getItem(REV_KEY)) || 0;
      let needPush = forcePush || (!pullOnly && CS.isDirty());

      const remoteMeta = await fetchRemoteStateMeta(uid);
      const remoteRev = remoteMeta ? Number(remoteMeta.revision) || 0 : 0;
      const remoteHasNewer = Boolean(remoteMeta && (remoteRev !== savedRev || !savedRev));
      const shouldDownloadRemote = Boolean(remoteMeta && (forcePull || remoteHasNewer));

      if (shouldDownloadRemote) {
        const remote = await fetchRemoteState(uid);
        if (remote && remote.payload && typeof remote.payload === 'object') {
          const cloudMediaHash = String(remote.media_hash || (remote.payload.syncMeta && remote.payload.syncMeta.mediaHash) || '');
          let mediaDoc = null;
          if (cloudMediaHash && cloudMediaHash !== meta.lastDownloadedMediaHash && cloudMediaHash !== meta.lastUploadedMediaHash) {
            try {
              const mediaRow = await fetchRemoteMedia(uid);
              if (mediaRow && mediaRow.payload && typeof mediaRow.payload === 'object') {
                mediaDoc = mediaRow.payload;
              }
            } catch (_) {}
          }

          const mergeRes = CS.mergeCloudIntoLocal(remote.payload, mediaDoc);
          if (mergeRes.localChanged) {
            CS.notifyAppReloaded();
          }
          if (mergeRes.cloudNeedsPush && !pullOnly) {
            needPush = true;
          }
          lastRevision = Number(remote.revision) || remoteRev;
          try { localStorage.setItem(REV_KEY, String(lastRevision)); } catch (_) {}
        }
      } else if (!remoteMeta && !pullOnly) {
        needPush = true;
      }

      if (needPush && !pullOnly) {
        const pkgs = CS.buildSyncPackages({ includeMedia: true });
        const payloadHash = fastHash(JSON.stringify(pkgs.accountPayload.localStorage || {}));
        const prevHash = localStorage.getItem(HASH_KEY) || '';

        if (!forcePush && !pkgs.mediaPayload && payloadHash === prevHash && remoteMeta) {
          CS.markSynced({ modifiedTime: remoteMeta.updated_at || '' });
        } else {
          if (pkgs.mediaPayload && pkgs.mediaHash) {
            await sbRest('/noctra_user_media?on_conflict=user_id', {
              method: 'POST',
              headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
              body: {
                user_id: uid,
                media_hash: pkgs.mediaHash,
                payload: pkgs.mediaPayload
              }
            });
          }

          const upserted = await sbRest('/noctra_user_state?on_conflict=user_id&select=revision,updated_at', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
            body: {
              user_id: uid,
              device_id: CS.getDeviceId(),
              payload: pkgs.accountPayload,
              media_hash: pkgs.mediaHash || ''
            }
          });
          const newRow = Array.isArray(upserted) && upserted[0] ? upserted[0] : null;
          if (newRow && newRow.revision) {
            lastRevision = Number(newRow.revision) || (lastRevision + 1);
            try { localStorage.setItem(REV_KEY, String(lastRevision)); } catch (_) {}
          }
          try { localStorage.setItem(HASH_KEY, payloadHash); } catch (_) {}
          CS.markSynced({
            modifiedTime: (newRow && newRow.updated_at) || new Date().toISOString(),
            mediaHash: pkgs.mediaPayload ? pkgs.mediaHash : ''
          });
          try {
            window.dispatchEvent(new CustomEvent('noctra:state-pushed', {
              detail: { revision: lastRevision, deviceId: CS.getDeviceId() }
            }));
          } catch (_) {}
        }
      } else if (remoteMeta) {
        CS.markSynced({ modifiedTime: remoteMeta.updated_at || '' });
      }

      lastSyncAt = Date.now();
      lastErrorMsg = '';
      try { window.dispatchEvent(new Event('noctra:cloud-synced')); } catch (_) {}
      if (showToastSuccess) {
        toast(txt('Synced with NoctraCloud ✨', 'Синхронизировано с NoctraCloud ✨'), 'success');
      }
      return true;
    } catch (err) {
      lastErrorMsg = (err && err.message) || 'NoctraCloud sync error';
      if (showToastSuccess) toast(lastErrorMsg, 'error');
      return false;
    } finally {
      syncInFlight = false;
      updateUI();
    }
  }

  async function checkRemoteUpdatesLight() {
    if (syncInFlight || !isAutoOn()) return;
    const sess = getSession();
    const CS = window.NoctraCloudSync;
    if (!sess || !CS) return;
    try {
      const metaRow = await fetchRemoteStateMeta(sess.user.id);
      if (!metaRow) return;
      const remoteRev = Number(metaRow.revision) || 0;
      const savedRev = Number(localStorage.getItem(REV_KEY)) || 0;
      if (remoteRev > savedRev && metaRow.device_id !== CS.getDeviceId()) {
        await syncNow({ pullOnly: false, forcePull: true, showToastSuccess: false });
      } else if (CS.isDirty()) {
        await syncNow({ forcePush: false, showToastSuccess: false });
      }
    } catch (_) {}
  }

  function schedulePush(priority = 'high') {
    if (!isAutoOn() || !getSession()) return;
    if (priority === 'high') {
      clearTimeout(highDirtyTimer);
      clearTimeout(lowDirtyTimer);
      highDirtyTimer = setTimeout(() => {
        if (isAutoOn() && getSession()) {
          syncNow({ forcePush: false, showToastSuccess: false });
        }
      }, HIGH_PUSH_DEBOUNCE_MS);
    } else if (!highDirtyTimer && !lowDirtyTimer) {
      lowDirtyTimer = setTimeout(() => {
        lowDirtyTimer = null;
        if (isAutoOn() && getSession()) {
          syncNow({ forcePush: false, showToastSuccess: false });
        }
      }, LOW_PUSH_DEBOUNCE_MS);
    }
  }

  async function flushNow() {
    clearTimeout(highDirtyTimer);
    clearTimeout(lowDirtyTimer);
    highDirtyTimer = null;
    lowDirtyTimer = null;
    if (!getSession() || !isAutoOn()) return;
    const CS = window.NoctraCloudSync;
    if (CS && CS.isDirty()) {
      await syncNow({ forcePush: false, showToastSuccess: false });
    }
  }

  /* ── Transparent Pulsing Green NoctraCloud Emblem at the VERY BOTTOM of Mobile Sidebar ── */
  function updateSidebarCloudEmblem(signedIn, syncing, live) {
    // Always remove legacy text pill ("NoctraClou")
    document.getElementById('noctra-sidebar-sync-pill')?.remove();

    const sidebar = document.getElementById('sidebar') || document.querySelector('.sidebar');
    if (!sidebar) return;

    let btn = document.getElementById('btn-mobile-sidebar-noctracloud');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'btn-mobile-sidebar-noctracloud';
      btn.className = 'top-noctracloud-btn mobile-sidebar-nc-btn hidden';
      btn.setAttribute('aria-label', 'NoctraCloud');
      btn.innerHTML = `
        <span class="top-nc-glow" aria-hidden="true"></span>
        <span class="top-nc-mark" aria-hidden="true"></span>
      `;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (getSession()) {
          syncNow({ forcePush: true, forcePull: true, showToastSuccess: true });
        }
      });
      sidebar.appendChild(btn);
    } else if (sidebar.lastElementChild !== btn) {
      sidebar.appendChild(btn);
    }

    const visible = Boolean(signedIn && isTopbarIconEnabled());
    btn.classList.toggle('hidden', !visible);
    btn.classList.toggle('is-syncing', Boolean(syncing));
    btn.classList.toggle('is-live', Boolean(live || signedIn));
    const sess = getSession();
    const email = (sess && sess.user && sess.user.email) ? ` (${sess.user.email})` : '';
    btn.title = syncing
      ? txt(`NoctraCloud: syncing…${email}`, `NoctraCloud: синхронизация…${email}`)
      : txt(`NoctraCloud active${email} • Tap to sync`, `NoctraCloud активен${email} • Нажмите для синхронизации`);
  }

  /* ── Android Dynamic Card Mount (with Emerald-Green Noctra Emblem + Visibility Toggle) ── */
  function ensureCardMounted() {
    const existing = document.getElementById('card-supabase');
    if (existing) return existing;
    const section = document.querySelector('.settings-section[data-cat="integrations"]');
    if (!section) return null;
    const group = section.querySelector('.m3-group') || section;
    const card = document.createElement('div');
    card.className = 'setting-item sb-card noctracloud-settings-card';
    card.id = 'card-supabase';
    card.innerHTML = `
      <div class="setting-item-top" style="align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:11px;min-width:0;flex:1;">
          <span class="nc-brand-emblem" aria-hidden="true"><span class="nc-brand-emblem-mark"></span></span>
          <div style="display:flex;flex-direction:column;gap:2px;min-width:0;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="setting-name" data-no-i18n>NoctraCloud</span>
              <span class="noctra-beta-badge" data-no-i18n>CLOUD 2.0</span>
            </div>
            <span class="setting-hint" id="supabase-status-label" data-no-i18n></span>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          <button type="button" class="btn-outline-pill" id="btn-open-whats-new" data-no-i18n onclick="window.NoctraOnboarding && window.NoctraOnboarding.openWhatsNew()">✨ ${txt("What's new", 'Что нового')}</button>
          <button type="button" class="btn-outline-pill hidden" id="btn-supabase-logout" data-no-i18n>${txt('Sign out', 'Выйти')}</button>
        </div>
      </div>
      <details class="sb-config-details" id="supabase-config-details" hidden>
        <summary data-no-i18n>⚙ ${txt('Custom NoctraCloud server (URL & Key)', 'Свой сервер NoctraCloud (URL и ключ)')}</summary>
        <div class="sb-config-fields">
          <input type="url" class="sb-input" id="supabase-input-url" placeholder="https://xxxx.supabase.co" autocomplete="off">
          <input type="password" class="sb-input" id="supabase-input-key" placeholder="Publishable / Anon Key" autocomplete="off">
          <button type="button" class="btn-outline-pill" id="btn-supabase-save-cfg" data-no-i18n>${txt('Save', 'Сохранить')}</button>
        </div>
      </details>
      <div class="sb-auth-box" id="supabase-auth-box">
        <div class="sb-auth-tabs">
          <button type="button" class="sb-tab active" id="btn-sb-tab-signin" data-no-i18n>${txt('Sign in', 'Вход')}</button>
          <button type="button" class="sb-tab" id="btn-sb-tab-signup" data-no-i18n>${txt('Create account', 'Регистрация')}</button>
        </div>
        <div class="sb-auth-fields">
          <input type="email" class="sb-input" id="supabase-input-email" placeholder="Email" autocomplete="email">
          <input type="password" class="sb-input" id="supabase-input-pass" placeholder="${txt('Password (min 6 chars)', 'Пароль (от 6 симв.)')}" autocomplete="current-password">
        </div>
        <div class="sb-auth-actions">
          <button type="button" class="btn-pill-primary" id="btn-supabase-submit" data-no-i18n>${txt('Sign in to NoctraCloud', 'Войти в NoctraCloud')}</button>
        </div>
      </div>
      <div class="sb-signed-box" id="supabase-signed-box" hidden>
        <div class="sb-signed-meta">
          <div class="sb-signed-user">
            <strong id="supabase-user-email"></strong>
            <span id="supabase-last-sync"></span>
          </div>
          <span class="sb-live-pill" id="supabase-live-pill" data-no-i18n>LIVE • NoctraCloud</span>
        </div>
        <div class="sb-signed-actions">
          <button type="button" class="btn-pill-primary" id="btn-supabase-sync" data-no-i18n>${txt('Sync now', 'Синхронизировать сейчас')}</button>
        </div>
        <div class="sb-auto-row">
          <div>
            <div class="sb-auto-title" data-no-i18n>${txt('Instant sync', 'Мгновенная синхронизация')}</div>
            <div class="sb-auto-sub" data-no-i18n>${txt('Low-traffic two-way sync across PC and phone', 'Экономная синхронизация избранного, плейлистов и стриков')}</div>
          </div>
          <button type="button" class="effect-switch-btn active" id="btn-supabase-auto"><span class="thumb"></span></button>
        </div>
        <div class="sb-auto-row">
          <div>
            <div class="sb-auto-title" data-no-i18n>${txt('Show NoctraCloud icon in menu', 'Значок NoctraCloud в боковом меню')}</div>
            <div class="sb-auto-sub" data-no-i18n>${txt('Green pulsing emblem at the bottom of the side rail', 'Зелёный пульсирующий значок внизу бокового меню')}</div>
          </div>
          <button type="button" class="effect-switch-btn active" id="btn-noctracloud-topbar-toggle"><span class="thumb"></span></button>
        </div>
      </div>
      <div class="sb-feedback hidden" id="supabase-feedback"></div>`;
    group.insertBefore(card, group.querySelector('.setting-item') || null);
    return card;
  }

  /* ── Settings UI Binding ───────────────────────────────────────────── */
  function updateUI() {
    const sess = getSession();
    const signedIn = Boolean(sess);
    updateSidebarCloudEmblem(signedIn, busy || syncInFlight, rtConnected);

    const card = document.getElementById('card-supabase');
    if (!card) return;

    const cfg = getConfig();
    const configured = hasConfig();

    card.classList.toggle('is-connected', signedIn);
    card.classList.toggle('is-busy', busy || syncInFlight);

    const statusEl = document.getElementById('supabase-status-label');
    const cfgDetails = document.getElementById('supabase-config-details');
    const urlInput = document.getElementById('supabase-input-url');
    const keyInput = document.getElementById('supabase-input-key');
    const authBox = document.getElementById('supabase-auth-box');
    const signedBox = document.getElementById('supabase-signed-box');
    const userEmailEl = document.getElementById('supabase-user-email');
    const livePill = document.getElementById('supabase-live-pill');
    const metaEl = document.getElementById('supabase-last-sync');
    const msgEl = document.getElementById('supabase-feedback');
    const tabIn = document.getElementById('btn-sb-tab-signin');
    const tabUp = document.getElementById('btn-sb-tab-signup');
    const submitBtn = document.getElementById('btn-supabase-submit');
    const autoBtn = document.getElementById('btn-supabase-auto');
    const topIconBtn = document.getElementById('btn-noctracloud-topbar-toggle');
    const syncBtn = document.getElementById('btn-supabase-sync');
    const logoutBtn = document.getElementById('btn-supabase-logout');

    if (cfg.bundled) {
      if (urlInput && urlInput.value) urlInput.value = '';
      if (keyInput && keyInput.value) keyInput.value = '';
    } else {
      if (urlInput && document.activeElement !== urlInput && urlInput.value !== cfg.url) urlInput.value = cfg.url;
      if (keyInput && document.activeElement !== keyInput && keyInput.value !== cfg.anonKey) keyInput.value = cfg.anonKey;
    }
    if (cfgDetails) {
      cfgDetails.hidden = Boolean(cfg.bundled);
      if (!cfg.bundled && !configured && !signedIn) cfgDetails.open = true;
    }

    if (statusEl) {
      if (signedIn) {
        statusEl.textContent = syncInFlight
          ? txt('Syncing with NoctraCloud…', 'Синхронизация с NoctraCloud…')
          : txt(
            `Signed in as ${sess.user.email} — NoctraCloud active`,
            `Аккаунт ${sess.user.email} — облако NoctraCloud активно`
          );
      } else if (configured) {
        statusEl.textContent = txt(
          'Sign in or create a NoctraCloud account — syncs instantly across PC & phone',
          'Войдите или создайте аккаунт NoctraCloud — синхронизация ПК и телефона'
        );
      } else {
        statusEl.textContent = txt(
          'Connect NoctraCloud for instant real-time sync across devices',
          'Подключите NoctraCloud для синхронизации между устройствами'
        );
      }
    }

    if (authBox) authBox.hidden = signedIn;
    if (signedBox) signedBox.hidden = !signedIn;
    if (logoutBtn) logoutBtn.classList.toggle('hidden', !signedIn);

    if (userEmailEl && signedIn) userEmailEl.textContent = sess.user.email || sess.user.id;
    if (livePill) {
      livePill.classList.toggle('is-live', signedIn && (rtConnected || isAutoOn()));
      livePill.textContent = rtConnected
        ? txt('LIVE • NoctraCloud', 'LIVE • В сети')
        : txt('NoctraCloud Active', 'Облако активно');
    }
    if (metaEl) {
      const savedRev = lastRevision || Number(localStorage.getItem(REV_KEY)) || 0;
      const when = formatTimeShort(lastSyncAt);
      metaEl.textContent = when
        ? txt(`Synced: ${when}${savedRev ? ` · #${savedRev}` : ''}`, `Синхронизировано: ${when}${savedRev ? ` · #${savedRev}` : ''}`)
        : txt('Ready to sync', 'Готово к синхронизации');
    }

    if (tabIn) tabIn.classList.toggle('active', authMode === 'signin');
    if (tabUp) tabUp.classList.toggle('active', authMode === 'signup');
    if (submitBtn) {
      submitBtn.disabled = busy;
      submitBtn.textContent = busy
        ? txt('Please wait…', 'Подождите…')
        : (authMode === 'signup'
          ? txt('Create NoctraCloud account', 'Создать аккаунт NoctraCloud')
          : txt('Sign in to NoctraCloud', 'Войти в NoctraCloud'));
    }
    if (syncBtn) syncBtn.disabled = busy || syncInFlight;
    if (autoBtn) {
      autoBtn.classList.toggle('active', signedIn && isAutoOn());
      autoBtn.disabled = !signedIn;
    }
    if (topIconBtn) {
      topIconBtn.classList.toggle('active', isTopbarIconEnabled());
    }

    if (msgEl) {
      if (lastErrorMsg) {
        msgEl.textContent = lastErrorMsg;
        msgEl.className = 'sb-feedback is-error';
      } else if (lastInfoMsg) {
        msgEl.textContent = lastInfoMsg;
        msgEl.className = 'sb-feedback is-info';
      } else {
        msgEl.textContent = '';
        msgEl.className = 'sb-feedback hidden';
      }
    }
  }

  function bindUI() {
    const card = ensureCardMounted() || document.getElementById('card-supabase');
    updateUI();
    if (!card || card._sbBound) return;
    card._sbBound = true;

    const btnSaveCfg = document.getElementById('btn-supabase-save-cfg');
    if (btnSaveCfg) {
      btnSaveCfg.addEventListener('click', () => {
        const u = document.getElementById('supabase-input-url')?.value || '';
        const k = document.getElementById('supabase-input-key')?.value || '';
        if (!/^https?:\/\/[^/\s]+/i.test(u.trim()) || k.trim().length < 20) {
          lastErrorMsg = txt('Enter valid NoctraCloud URL and Key', 'Укажите корректный URL и ключ NoctraCloud');
          updateUI();
          return;
        }
        saveConfig(u, k);
        lastErrorMsg = '';
        lastInfoMsg = txt('NoctraCloud settings saved!', 'Настройки NoctraCloud сохранены!');
        const det = document.getElementById('supabase-config-details');
        if (det) det.open = false;
        updateUI();
        toast(lastInfoMsg, 'success');
      });
    }

    document.getElementById('btn-sb-tab-signin')?.addEventListener('click', () => {
      authMode = 'signin';
      lastErrorMsg = '';
      updateUI();
    });
    document.getElementById('btn-sb-tab-signup')?.addEventListener('click', () => {
      authMode = 'signup';
      lastErrorMsg = '';
      updateUI();
    });

    const handleSubmit = async () => {
      if (busy) return;
      if (!getConfig().bundled) {
        const u = document.getElementById('supabase-input-url')?.value || '';
        const k = document.getElementById('supabase-input-key')?.value || '';
        if (u.trim() && k.trim()) saveConfig(u, k);
      }
      const email = document.getElementById('supabase-input-email')?.value || '';
      const pass = document.getElementById('supabase-input-pass')?.value || '';
      busy = true;
      lastErrorMsg = '';
      lastInfoMsg = '';
      updateUI();
      try {
        if (authMode === 'signup') await signUp(email, pass);
        else await signIn(email, pass);
      } catch (err) {
        lastErrorMsg = (err && err.message) || 'Authentication failed';
        toast(lastErrorMsg, 'error');
      } finally {
        busy = false;
        updateUI();
      }
    };

    document.getElementById('btn-supabase-submit')?.addEventListener('click', handleSubmit);
    document.getElementById('supabase-input-pass')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSubmit();
      }
    });

    document.getElementById('btn-supabase-sync')?.addEventListener('click', () => {
      syncNow({ forcePush: true, forcePull: true, showToastSuccess: true });
    });

    document.getElementById('btn-supabase-logout')?.addEventListener('click', () => {
      signOut();
    });

    document.getElementById('btn-supabase-auto')?.addEventListener('click', () => {
      const next = !isAutoOn();
      try { localStorage.setItem(AUTO_KEY, next ? '1' : '0'); } catch (_) {}
      updateUI();
      if (next) {
        syncNow({ forcePush: false, forcePull: false, showToastSuccess: false });
        toast(txt('Instant NoctraCloud sync enabled', 'Мгновенная синхронизация NoctraCloud включена'), 'success');
      } else {
        toast(txt('NoctraCloud auto-sync paused', 'Автосинхронизация NoctraCloud приостановлена'), 'info');
      }
    });

    document.getElementById('btn-noctracloud-topbar-toggle')?.addEventListener('click', () => {
      setTopbarIconEnabled(!isTopbarIconEnabled());
    });

    updateUI();
  }

  async function boot() {
    if (window.__NOCTRA_SUPABASE_DEFAULTS__ && window.__NOCTRA_SUPABASE_DEFAULTS__.url && window.__NOCTRA_SUPABASE_DEFAULTS__.anonKey) {
      bundledConfig = window.__NOCTRA_SUPABASE_DEFAULTS__;
    }
    if (!bundledConfig && window.electronAPI && typeof window.electronAPI.supabaseDefaultConfig === 'function') {
      try {
        const def = await window.electronAPI.supabaseDefaultConfig();
        if (def && def.url && def.anonKey) bundledConfig = def;
      } catch (_) {}
    }

    bindUI();
    window.addEventListener('muriel:ready', () => bindUI(), { once: true });
    setTimeout(bindUI, 1200);
    try { window.dispatchEvent(new Event('noctra:auth-changed')); } catch (_) {}

    if (window.NoctraCloudSync && typeof window.NoctraCloudSync.onDirty === 'function') {
      window.NoctraCloudSync.onDirty((_key, pri) => schedulePush(pri || 'high'));
    }

    window.addEventListener('noctra:remote-state-ping', () => {
      if (getSession() && isAutoOn()) {
        syncNow({ forcePush: false, forcePull: true, showToastSuccess: false });
      }
    });
    window.addEventListener('noctra:connect-status', (ev) => {
      rtConnected = Boolean(ev && ev.detail && ev.detail.connected);
      updateUI();
    });

    if (getSession() && hasConfig() && isAutoOn()) {
      setTimeout(() => {
        syncNow({ forcePush: false, forcePull: false, showToastSuccess: false });
      }, 600);
    }

    pollTimer = setInterval(checkRemoteUpdatesLight, POLL_INTERVAL_MS);
    window.addEventListener('online', () => {
      if (getSession() && isAutoOn()) checkRemoteUpdatesLight();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) flushNow();
    });
    window.addEventListener('beforeunload', () => {
      flushNow();
    });
  }

  window.NoctraSupabaseSync = {
    getConfig,
    saveConfig,
    getSession,
    ensureFreshSession,
    sbRest,
    signIn,
    signUp,
    signOut,
    syncNow,
    flushNow,
    updateUI,
    isTopbarIconEnabled,
    setTopbarIconEnabled,
    isLive: () => Boolean(getSession() && isAutoOn())
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
