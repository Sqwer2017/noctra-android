/* Noctra Cloud Sync Core: two-file split (lightweight state + heavy media), dirty tracking, and lossless two-way merge. */
(function (root) {
  'use strict';

  const META_KEY = 'noctra_sync_meta_v1';
  const DEVICE_ID_KEY = 'noctra_sync_device_id';
  const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const MEDIA_SPLIT_THRESHOLD = 4096;

  const MEDIA_STORAGE_KEYS = new Set([
    'riff_user_avatar',
    'muriel_user_avatar',
    'riff_user_banner',
    'muriel_user_banner',
    'riff_custom_bg',
    'muriel_custom_bg',
    'devsize_custom_bg'
  ]);

  const IGNORED_EXACT = new Set([
    META_KEY,
    DEVICE_ID_KEY,
    'muriel_gdrive_auth',
    'noctra_gdrive_pending',
    'noctra_gdrive_last',
    'noctra_gdrive_auto',
    'riff_gdrive_auto',
    'riff_gdrive_last_auto',
    'riff_my_wave_cache',
    'riff_trending_cache',
    'riff_daily_mixes',
    'riff_style_mixes',
    'riff_artist_meta_cache',
    'riff_failed_tracks',
    'riff_wave_skips',
    'riff_local_tracks',
    'riff_local_files',
    'devsize_local_tracks',
    'devsize_local_files',
    'riff_player_state',
    'riff_queue_state',
    'riff_volume',
    'devsize_volume',
    'devsize_ui_scale',
    'muriel_font_scale',
    'riff_sidebar_width',
    'riff_window_bounds',
    'riff_hw_accel',
    'riff_tray_on_close',
    'muriel_tray_on_close',
    'muriel_global_media_keys',
    'muriel_win_global_media_keys',
    'muriel_hide_titlebar',
    'muriel_perf_mode',
    'muriel_battery_saver',
    'muriel_fps_cap',
    'muriel_cache_limit_mb',
    'muriel_stream_timeout',
    'muriel_audio_output_device',
    'muriel_update_found',
    'muriel_update_last',
    'muriel_update_snooze',
    'muriel_welcome_done',
    'muriel_bg_asked',
    'muriel_scale_rebased_v2',
    'muriel_debug_log',
    'muriel_i18n_snap',
    'noctra_hidden_nav',
    'noctra_side_nav_migrated',
    'noctra_setup_done',
    'noctra_onboarding_v1_done',
    'riff_owner_profile_backup',
    'riff_user_initialized_v1',
    'riff_flat_prog_default_v1',
    'muriel_profiles',
    'muriel_profile_active',
    'riff_lastfm_sk',
    'riff_lastfm_user',
    'muriel_lastfm_sk',
    'muriel_lastfm_user',
    'devsize_pc_transfer_v1',
    'devsize_pc_profile_v1',
    'muriel_daily_mixes',
    'muriel_style_mixes',
    'riff_last_playback_state',
    'noctra_cloud_last_hash_v1'
  ]);

  const IGNORED_PREFIXES = [
    'noctra_sync_',
    'noctra_gdrive_',
    'noctra_supabase_',
    'noctra_connect_',
    'riff_gdrive_',
    'muriel_gdrive_',
    'riff_i18n_',
    'muriel_i18n_',
    'muriel_secret_',
    'muriel_p:',
    'muriel_audio_analysis_',
    'muriel_mobile_',
    'noctra_tour_',
    'riff_cached_',
    'noctra_cached_',
    'riff_playback_',
    'riff_discord_',
    'muriel_queue'
  ];

  const LOW_PRIORITY_SYNC_KEYS = new Set([
    'devsize_history',
    'riff_profile_v1',
    'muriel_profile_v1',
    'riff_listens_v1',
    'muriel_listens_v1',
    'noctra_listens_v1',
    'noctra_encore_v1',
    'muriel_encore_v1'
  ]);

  const TOMBSTONE_BUCKETS = {
    devsize_favorites: 'favorites',
    devsize_playlists: 'playlists',
    riff_saved_albums: 'albums',
    muriel_saved_albums: 'albums',
    riff_favorite_artists: 'artists',
    muriel_followed_artists: 'artists'
  };

  function isIgnoredSyncKey(key) {
    if (!key) return true;
    const k = String(key);
    if (IGNORED_EXACT.has(k)) return true;
    for (let i = 0; i < IGNORED_PREFIXES.length; i++) {
      if (k.startsWith(IGNORED_PREFIXES[i])) return true;
    }
    try {
      if (root.MurielProfiles && typeof root.MurielProfiles.isDevice === 'function' && root.MurielProfiles.isDevice(k)) {
        return true;
      }
    } catch (_) {}
    return false;
  }

  function safeParse(str, fallback) {
    if (typeof str !== 'string') return (str && typeof str === 'object') ? str : fallback;
    try {
      const parsed = JSON.parse(str);
      return parsed == null ? fallback : parsed;
    } catch (_) {
      return fallback;
    }
  }

  function getDeviceId() {
    try {
      let id = localStorage.getItem(DEVICE_ID_KEY);
      if (!id) {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
          id = crypto.randomUUID();
        } else {
          id = 'dev_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
        }
        applyingSync = true;
        try { localStorage.setItem(DEVICE_ID_KEY, id); } finally { applyingSync = false; }
      }
      return id;
    } catch (_) {
      return 'dev_default';
    }
  }

  function defaultMeta() {
    return {
      schema: 2,
      deviceId: getDeviceId(),
      dirty: false,
      dirtyAt: 0,
      lastSyncAt: 0,
      lastCloudModifiedTime: '',
      lastUploadedMediaHash: '',
      lastDownloadedMediaHash: '',
      keyUpdatedAt: {},
      tombstones: {
        favorites: {},
        playlists: {},
        playlistTracks: {},
        albums: {},
        artists: {}
      }
    };
  }

  function loadMeta() {
    try {
      const parsed = safeParse(localStorage.getItem(META_KEY), null);
      if (!parsed || typeof parsed !== 'object') return defaultMeta();
      const base = defaultMeta();
      const out = Object.assign({}, base, parsed);
      out.deviceId = base.deviceId;
      out.keyUpdatedAt = (parsed.keyUpdatedAt && typeof parsed.keyUpdatedAt === 'object') ? parsed.keyUpdatedAt : {};
      const tb = (parsed.tombstones && typeof parsed.tombstones === 'object') ? parsed.tombstones : {};
      out.tombstones = {
        favorites: Object.assign({}, tb.favorites || {}),
        playlists: Object.assign({}, tb.playlists || {}),
        playlistTracks: Object.assign({}, tb.playlistTracks || {}),
        albums: Object.assign({}, tb.albums || {}),
        artists: Object.assign({}, tb.artists || {})
      };
      return out;
    } catch (_) {
      return defaultMeta();
    }
  }

  let applyingSync = false;
  let metaCache = null;
  let saveMetaTimer = null;

  function getMeta() {
    if (!metaCache) metaCache = loadMeta();
    return metaCache;
  }

  function pruneTombstones(meta) {
    const cutoff = Date.now() - TOMBSTONE_TTL_MS;
    for (const bucket of Object.keys(meta.tombstones)) {
      const map = meta.tombstones[bucket];
      if (!map || typeof map !== 'object') continue;
      for (const id of Object.keys(map)) {
        if ((Number(map[id]) || 0) < cutoff) delete map[id];
      }
    }
  }

  function persistMetaNow() {
    if (saveMetaTimer) {
      clearTimeout(saveMetaTimer);
      saveMetaTimer = null;
    }
    const meta = getMeta();
    pruneTombstones(meta);
    applyingSync = true;
    try {
      localStorage.setItem(META_KEY, JSON.stringify(meta));
    } catch (_) {} finally {
      applyingSync = false;
    }
  }

  function persistMetaSoon() {
    if (saveMetaTimer) return;
    saveMetaTimer = setTimeout(persistMetaNow, 600);
  }

  function trackKeyOf(item) {
    if (!item || typeof item !== 'object') return String(item || '');
    if (item.id != null && String(item.id).trim()) return String(item.id).trim();
    if (item.videoId != null && String(item.videoId).trim()) return String(item.videoId).trim();
    const title = String(item.title || item.name || '').trim().toLowerCase();
    const artist = String(item.artist || item.author || '').trim().toLowerCase();
    return title || artist ? `${title}|${artist}` : '';
  }

  function trackTitleArtistKey(item) {
    if (!item || typeof item !== 'object') return '';
    const title = String(item.title || item.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const artist = String(item.artist || item.author || '').trim().toLowerCase().replace(/\s+/g, ' ');
    return (title && artist) ? `ta:${title}|${artist}` : '';
  }

  function normalizeArtistEntry(item) {
    if (!item) return null;
    if (typeof item === 'string') {
      const n = item.trim();
      return n ? { name: n } : null;
    }
    if (typeof item === 'object') {
      const n = String(item.name || item.title || '').trim();
      if (!n) return null;
      return Object.assign({}, item, { name: n });
    }
    return null;
  }

  function itemIdOf(key, item) {
    if (key === 'devsize_favorites') return trackKeyOf(item);
    if (key === 'riff_favorite_artists' || key === 'muriel_followed_artists') {
      const norm = normalizeArtistEntry(item);
      if (!norm) return '';
      return norm.name.toLowerCase();
    }
    if (key === 'riff_saved_albums' || key === 'muriel_saved_albums') {
      if (!item || typeof item !== 'object') return String(item || '').trim().toLowerCase();
      const title = String(item.title || item.name || '').trim().toLowerCase();
      const artist = String(item.artist || '').trim().toLowerCase();
      if (title) return `${artist}|${title}`;
      if (item.id != null && String(item.id).trim()) return String(item.id).trim();
      return '';
    }
    if (!item || typeof item !== 'object') return String(item || '');
    if (item.id != null && String(item.id).trim()) return String(item.id).trim();
    if (item.browseId != null && String(item.browseId).trim()) return String(item.browseId).trim();
    if (item.channelId != null && String(item.channelId).trim()) return String(item.channelId).trim();
    return String(item.name || item.title || '').trim().toLowerCase();
  }

  function recordDeletionTombstones(key, prevStr, nextStr, now) {
    const bucket = TOMBSTONE_BUCKETS[key];
    if (!bucket) return;
    const prevArr = safeParse(prevStr, null);
    const nextArr = safeParse(nextStr, null);
    if (!Array.isArray(prevArr) || !Array.isArray(nextArr)) return;
    const meta = getMeta();
    const nextSet = new Set();
    for (let i = 0; i < nextArr.length; i++) {
      const id = itemIdOf(key, nextArr[i]);
      if (id) nextSet.add(id);
      if (key === 'devsize_favorites') {
        const alias = trackTitleArtistKey(nextArr[i]);
        if (alias) nextSet.add(alias);
      }
    }
    for (let i = 0; i < prevArr.length; i++) {
      const id = itemIdOf(key, prevArr[i]);
      if (id && !nextSet.has(id)) {
        meta.tombstones[bucket][id] = now;
      } else if (id && meta.tombstones[bucket][id]) {
        delete meta.tombstones[bucket][id];
      }
      if (key === 'devsize_favorites') {
        const alias = trackTitleArtistKey(prevArr[i]);
        if (alias && !nextSet.has(alias)) {
          meta.tombstones[bucket][alias] = now;
        } else if (alias && meta.tombstones[bucket][alias]) {
          delete meta.tombstones[bucket][alias];
        }
      }
    }
    if (key === 'devsize_playlists') {
      const prevMap = new Map();
      for (let i = 0; i < prevArr.length; i++) {
        const pl = prevArr[i];
        if (pl && pl.id != null) prevMap.set(String(pl.id), pl);
      }
      for (let i = 0; i < nextArr.length; i++) {
        const pl = nextArr[i];
        if (!pl || pl.id == null) continue;
        const pid = String(pl.id);
        const oldPl = prevMap.get(pid);
        if (!oldPl || !Array.isArray(oldPl.tracks) || !Array.isArray(pl.tracks)) continue;
        const nextTracks = new Set(pl.tracks.map(trackKeyOf).filter(Boolean));
        for (let j = 0; j < oldPl.tracks.length; j++) {
          const tid = trackKeyOf(oldPl.tracks[j]);
          if (!tid) continue;
          const composite = `${pid}::${tid}`;
          if (!nextTracks.has(tid)) meta.tombstones.playlistTracks[composite] = now;
          else if (meta.tombstones.playlistTracks[composite]) delete meta.tombstones.playlistTracks[composite];
        }
      }
    }
  }

  const dirtyListeners = new Set();
  function emitDirty(key, priority) {
    const pri = priority || (LOW_PRIORITY_SYNC_KEYS.has(String(key || '')) ? 'low' : 'high');
    dirtyListeners.forEach((fn) => {
      try { fn(key, pri); } catch (_) {}
    });
  }
  function onDirty(fn) {
    if (typeof fn !== 'function') return () => {};
    dirtyListeners.add(fn);
    return () => dirtyListeners.delete(fn);
  }

  function trackStorageWrite(key, prevVal, nextVal) {
    if (applyingSync) return;
    const k = String(key || '');
    if (!k || isIgnoredSyncKey(k)) return;
    const nextStr = String(nextVal);
    if (prevVal === nextStr) return;
    const now = Date.now();
    const meta = getMeta();
    meta.keyUpdatedAt[k] = now;
    if (!meta.dirty) {
      meta.dirty = true;
      meta.dirtyAt = now;
    }
    if (prevVal !== null && prevVal !== undefined && TOMBSTONE_BUCKETS[k]) {
      try { recordDeletionTombstones(k, String(prevVal), nextStr, now); } catch (_) {}
    }
    persistMetaSoon();
    emitDirty(k, LOW_PRIORITY_SYNC_KEYS.has(k) ? 'low' : 'high');
  }

  function trackStorageRemove(key) {
    if (applyingSync) return;
    const k = String(key || '');
    if (!k || isIgnoredSyncKey(k)) return;
    const now = Date.now();
    const meta = getMeta();
    meta.keyUpdatedAt[k] = now;
    if (!meta.dirty) {
      meta.dirty = true;
      meta.dirtyAt = now;
    }
    persistMetaSoon();
    emitDirty(k, LOW_PRIORITY_SYNC_KEYS.has(k) ? 'low' : 'high');
  }

  function installStorageHooks() {
    if (typeof Storage === 'undefined' || root.__noctraSyncStorageHooked) return;
    root.__noctraSyncStorageHooked = true;
    const proto = Storage.prototype;
    const prevSet = proto.setItem;
    const prevRemove = proto.removeItem;

    proto.setItem = function (key, val) {
      const k = String(key);
      const nextVal = String(val);
      let prevVal = null;
      const shouldTrack = !applyingSync && this === root.localStorage && !isIgnoredSyncKey(k);
      if (shouldTrack) {
        try { prevVal = this.getItem(k); } catch (_) {}
      }
      const res = prevSet.apply(this, arguments);
      if (shouldTrack && prevVal !== nextVal) {
        const now = Date.now();
        const meta = getMeta();
        meta.keyUpdatedAt[k] = now;
        if (!meta.dirty) {
          meta.dirty = true;
          meta.dirtyAt = now;
        }
        if (prevVal !== null && TOMBSTONE_BUCKETS[k]) {
          try { recordDeletionTombstones(k, prevVal, nextVal, now); } catch (_) {}
        }
        persistMetaSoon();
        emitDirty(k);
      }
      return res;
    };

    proto.removeItem = function (key) {
      const k = String(key);
      let hadVal = false;
      const shouldTrack = !applyingSync && this === root.localStorage && !isIgnoredSyncKey(k);
      if (shouldTrack) {
        try { hadVal = this.getItem(k) !== null; } catch (_) {}
      }
      const res = prevRemove.apply(this, arguments);
      if (shouldTrack && hadVal) {
        const now = Date.now();
        const meta = getMeta();
        meta.keyUpdatedAt[k] = now;
        if (!meta.dirty) {
          meta.dirty = true;
          meta.dirtyAt = now;
        }
        persistMetaSoon();
        emitDirty(k);
      }
      return res;
    };
  }

  function fnv1aHash(str) {
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= (ch + i);
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    return ((h1 >>> 0).toString(16).padStart(8, '0')) + ((h2 >>> 0).toString(16).padStart(8, '0'));
  }

  function isHeavyMediaValue(val) {
    if (typeof val !== 'string' || !val) return false;
    if (val.startsWith('data:image/') || val.startsWith('data:video/') || val.length > MEDIA_SPLIT_THRESHOLD) return true;
    return false;
  }

  function computeMediaHash(mediaStorage, extraMedia) {
    const keys = Object.keys(mediaStorage || {}).sort();
    const extraKeys = Object.keys(extraMedia || {}).sort();
    if (!keys.length && !extraKeys.length) return '';
    const parts = [];
    for (const k of keys) parts.push(k, '=', String(mediaStorage[k] || ''), '|');
    for (const pid of extraKeys) {
      const entry = extraMedia[pid] || {};
      parts.push('ex:', pid, ':', String(entry.avatar || ''), ':', String(entry.banner || ''), ':', String(entry.bg || ''), '|');
    }
    return fnv1aHash(parts.join(''));
  }

  function ensureDesktopMobileAliases(dump) {
    try {
      const P = root.MurielProfiles;
      const me = P && typeof P.current === 'function' ? P.current() : null;
      if (me && me.name && !dump.riff_user_nickname) dump.riff_user_nickname = me.name;
      const extras = safeParse(dump.noctra_profile_extra_v1, null);
      if (extras && typeof extras === 'object') {
        const ex = extras[(me && (me.id || me.name)) || 'default'] || {};
        if (ex.bio && !dump.riff_user_bio) dump.riff_user_bio = ex.bio;
        if (ex.effect && !dump.riff_user_banner_fx) dump.riff_user_banner_fx = ex.effect;
        if (typeof ex.avatar === 'string' && ex.avatar.startsWith('data:image/') && !dump.riff_user_avatar) dump.riff_user_avatar = ex.avatar;
        if (typeof ex.banner === 'string' && ex.banner.startsWith('data:image/') && !dump.riff_user_banner) dump.riff_user_banner = ex.banner;
      }
      const ml = dump.muriel_listens_v1 || dump.riff_listens_v1;
      if (ml) {
        dump.muriel_listens_v1 = ml;
        dump.riff_listens_v1 = ml;
      }
      const xp = dump.riff_profile_v1 || dump.muriel_profile_v1;
      if (xp) dump.riff_profile_v1 = xp;
      const enc = dump.noctra_encore_v1 || dump.muriel_encore_v1;
      if (enc) dump.noctra_encore_v1 = enc;
    } catch (_) {}
  }

  function buildSyncPackages(options) {
    const opts = options || {};
    const forLocalFile = Boolean(opts.forLocalFile);
    const forceIncludeMedia = Boolean(opts.forceIncludeMedia);
    const meta = getMeta();
    const rawDump = {};

    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || isIgnoredSyncKey(k)) continue;
        const v = localStorage.getItem(k);
        if (v !== null) rawDump[k] = v;
      }
    } catch (_) {}

    ensureDesktopMobileAliases(rawDump);

    if (forLocalFile) {
      return {
        accountPayload: {
          app: 'Noctra',
          version: 1,
          source: 'backup',
          exportedAt: Date.now(),
          localStorage: rawDump
        },
        mediaPayload: null,
        mediaHash: ''
      };
    }

    const lightDump = {};
    const mediaStorage = {};
    const extraMedia = {};

    for (const [k, v] of Object.entries(rawDump)) {
      if (MEDIA_STORAGE_KEYS.has(k) && (isHeavyMediaValue(v) || (typeof v === 'string' && v.trim() && !/^https?:/i.test(v)))) {
        mediaStorage[k] = v;
        continue;
      }
      if (k === 'noctra_profile_extra_v1') {
        const exAll = safeParse(v, null);
        if (exAll && typeof exAll === 'object') {
          const lightExtras = {};
          for (const [pid, obj] of Object.entries(exAll)) {
            if (!obj || typeof obj !== 'object') continue;
            const lightObj = Object.assign({}, obj);
            const mObj = {};
            for (const mk of ['avatar', 'banner', 'bg']) {
              if (typeof lightObj[mk] === 'string' && (isHeavyMediaValue(lightObj[mk]) || (lightObj[mk].trim() && !/^https?:/i.test(lightObj[mk])))) {
                mObj[mk] = lightObj[mk];
                delete lightObj[mk];
              }
            }
            if (Object.keys(mObj).length) extraMedia[pid] = mObj;
            lightExtras[pid] = lightObj;
          }
          lightDump[k] = JSON.stringify(lightExtras);
          continue;
        }
      }
      lightDump[k] = v;
    }

    // Strip bloated fields from cloud track lists & avoid duplicating identical keys (cuts cloud payload ~10x!)
    const compactCloudTrack = (t) => {
      if (!t || typeof t !== 'object') return t;
      const out = {
        id: t.id || t.videoId || '',
        title: t.title || t.name || '',
        artist: t.artist || t.author || '',
        platform: t.platform || 'ytmusic',
        duration: Number(t.duration) || 0
      };
      if (t.album) out.album = t.album;
      if (t.albumBrowseId) out.albumBrowseId = t.albumBrowseId;
      if (t.artistChannelId) out.artistChannelId = t.artistChannelId;
      if (t.isrc) out.isrc = t.isrc;
      if (t.url && typeof t.url === 'string' && !t.url.startsWith('data:')) out.url = t.url;
      const th = t.thumbnail || t.cover || '';
      if (typeof th === 'string' && th && !th.startsWith('data:') && th.length < 400) out.thumbnail = th;
      if (t.addedAt) out.addedAt = Number(t.addedAt) || t.addedAt;
      if (t.playedAt) out.playedAt = Number(t.playedAt) || t.playedAt;
      if (t.timestamp) out.timestamp = Number(t.timestamp) || t.timestamp;
      if (t.plays != null) out.plays = t.plays;
      if (t.explicit) out.explicit = true;
      return out;
    };

    // Keep ONE canonical copy of mirrored large keys in cloud (mergeCloudIntoLocal restores both PC & Android keys!)
    delete lightDump.muriel_listens_v1;
    delete lightDump.noctra_listens_v1;
    delete lightDump.muriel_profile_v1;
    delete lightDump.muriel_encore_v1;

    if (typeof lightDump.devsize_history === 'string') {
      const hist = safeParse(lightDump.devsize_history, null);
      if (Array.isArray(hist)) {
        lightDump.devsize_history = JSON.stringify(hist.slice(0, 180).map(compactCloudTrack));
      }
    }
    if (typeof lightDump.devsize_favorites === 'string') {
      const favs = safeParse(lightDump.devsize_favorites, null);
      if (Array.isArray(favs)) {
        lightDump.devsize_favorites = JSON.stringify(favs.map(compactCloudTrack));
      }
    }
    if (typeof lightDump.devsize_playlists === 'string') {
      const pls = safeParse(lightDump.devsize_playlists, null);
      if (Array.isArray(pls)) {
        lightDump.devsize_playlists = JSON.stringify(pls.map((pl) => {
          if (!pl || typeof pl !== 'object') return pl;
          const copy = Object.assign({}, pl);
          if (typeof copy.cover === 'string' && copy.cover.startsWith('data:') && copy.cover.length > 8192) {
            delete copy.cover;
          }
          if (Array.isArray(copy.tracks)) copy.tracks = copy.tracks.map(compactCloudTrack);
          return copy;
        }));
      }
    }

    // Mirror unified Saved Albums & Followed/Favorite Artists into ONE canonical key each (saves duplicate storage)
    const combinePair = (k1, k2, normFn) => {
      const a1 = safeParse(lightDump[k1], []);
      const a2 = safeParse(lightDump[k2], []);
      const combined = [];
      const byId = new Map();
      const ingest = (rawItem) => {
        const it = normFn ? normFn(rawItem) : rawItem;
        if (!it) return;
        const id = itemIdOf(k1, it);
        if (!id) return;
        const prevIdx = byId.get(id);
        if (prevIdx === undefined) {
          byId.set(id, combined.length);
          combined.push(it);
        } else {
          const prev = combined[prevIdx];
          if (typeof prev === 'object' && typeof it === 'object') {
            combined[prevIdx] = Object.assign({}, it, prev, {
              avatar: prev.avatar || it.avatar || '',
              cover: prev.cover || it.cover || '',
              id: prev.id || it.id || '',
              fans: Math.max(Number(prev.fans) || 0, Number(it.fans) || 0)
            });
          }
        }
      };
      if (Array.isArray(a1)) a1.forEach(ingest);
      if (Array.isArray(a2)) a2.forEach(ingest);
      if (combined.length || lightDump[k1] !== undefined || lightDump[k2] !== undefined) {
        lightDump[k1] = JSON.stringify(combined);
        delete lightDump[k2];
      }
    };
    combinePair('riff_saved_albums', 'muriel_saved_albums', null);
    combinePair('riff_favorite_artists', 'muriel_followed_artists', normalizeArtistEntry);

    const mediaHash = computeMediaHash(mediaStorage, extraMedia);
    const shouldEmitMedia = Boolean(mediaHash) && (forceIncludeMedia || mediaHash !== meta.lastUploadedMediaHash);

    const accountPayload = {
      app: 'Noctra',
      version: 1,
      source: 'google-drive',
      exportedAt: Date.now(),
      syncMeta: {
        schema: 2,
        deviceId: meta.deviceId,
        exportedAt: Date.now(),
        mediaHash,
        keyUpdatedAt: meta.keyUpdatedAt,
        tombstones: meta.tombstones
      },
      localStorage: lightDump
    };

    const mediaPayload = shouldEmitMedia
      ? {
          app: 'Noctra',
          version: 1,
          kind: 'media',
          mediaHash,
          exportedAt: Date.now(),
          localStorage: mediaStorage,
          extraMedia
        }
      : null;

    return { accountPayload, mediaPayload, mediaHash };
  }

  function mergeListWithTombstones(localArr, cloudArr, getId, tombstonesMap, lastSyncAt) {
    const tomb = tombstonesMap || {};
    const out = [];
    const seen = new Map();

    const pushOrUpdate = (item, fromCloud) => {
      const id = getId(item);
      if (!id) return;
      const deletedAt = Number(tomb[id]) || 0;
      const itemTs = Number(item && (item.addedAt || item.updatedAt || item.playedAt || item.ts)) || 0;
      if (deletedAt > 0) {
        if (itemTs > 0) {
          if (deletedAt >= itemTs) return;
        } else if (deletedAt > (lastSyncAt || 0) || fromCloud) {
          return;
        }
      }
      if (!seen.has(id)) {
        seen.set(id, out.length);
        out.push(item);
      } else {
        const idx = seen.get(id);
        const cur = out[idx];
        const curTs = Number(cur && (cur.updatedAt || cur.addedAt || cur.playedAt)) || 0;
        if (itemTs > curTs) out[idx] = item;
      }
    };

    for (let i = 0; i < localArr.length; i++) pushOrUpdate(localArr[i], false);
    for (let i = 0; i < cloudArr.length; i++) pushOrUpdate(cloudArr[i], true);
    return out;
  }

  function mergeFavoritesArrays(localArr, cloudArr, tombstonesMap, lastSyncAt) {
    const tomb = tombstonesMap || {};
    const entries = [];
    const seenPrimary = new Map();
    const seenAlias = new Map();
    let rankCounter = 0;

    const ingest = (item, fromCloud) => {
      if (!item || typeof item !== 'object') return;
      const id = trackKeyOf(item);
      if (!id) return;
      const alias = trackTitleArtistKey(item);
      const rawId = item.id != null ? String(item.id).trim() : '';
      const deletedAt = Math.max(
        Number(tomb[id]) || 0,
        rawId ? (Number(tomb[rawId]) || 0) : 0,
        alias ? (Number(tomb[alias]) || 0) : 0
      );
      const itemTs = Number(item.addedAt || item.updatedAt || item.playedAt || item.ts) || 0;
      if (deletedAt > 0) {
        if (itemTs > 0) {
          if (deletedAt >= itemTs) return;
        } else if (deletedAt > (lastSyncAt || 0) || fromCloud) {
          return;
        }
      }

      let idx = seenPrimary.has(id) ? seenPrimary.get(id) : (alias && seenAlias.has(alias) ? seenAlias.get(alias) : -1);
      if (idx === -1 || idx === undefined) {
        const newIdx = entries.length;
        seenPrimary.set(id, newIdx);
        if (alias) seenAlias.set(alias, newIdx);
        entries.push({ item, ts: itemTs, rank: rankCounter++ });
      } else {
        const curEntry = entries[idx];
        const cur = curEntry.item;
        const maxAdded = Math.max(Number(cur.addedAt) || 0, Number(item.addedAt) || 0);
        const preferIncoming = itemTs > curEntry.ts;
        const merged = Object.assign({}, preferIncoming ? cur : item, preferIncoming ? item : cur);
        if (maxAdded > 0) merged.addedAt = maxAdded;
        curEntry.item = merged;
        curEntry.ts = Math.max(curEntry.ts, itemTs, maxAdded);
        seenPrimary.set(id, idx);
        if (alias) seenAlias.set(alias, idx);
      }
    };

    for (let i = 0; i < localArr.length; i++) ingest(localArr[i], false);
    for (let i = 0; i < cloudArr.length; i++) ingest(cloudArr[i], true);

    // Always keep newest favorites at the top (#1 = largest addedAt), preserving relative order on ties
    entries.sort((a, b) => {
      const ta = Number(a.item && a.item.addedAt) || a.ts || 0;
      const tb = Number(b.item && b.item.addedAt) || b.ts || 0;
      if (tb !== ta) return tb - ta;
      return a.rank - b.rank;
    });

    return entries.map((e) => e.item);
  }

  function mergeHistoryArrays(localArr, cloudArr) {
    const byId = new Map();
    const ingest = (item) => {
      const id = trackKeyOf(item);
      if (!id) return;
      const ts = Number(item && (item.playedAt || item.timestamp || item.ts)) || 0;
      const prev = byId.get(id);
      if (!prev || ts > (Number(prev.playedAt || prev.timestamp || prev.ts) || 0)) {
        byId.set(id, item);
      }
    };
    for (let i = 0; i < localArr.length; i++) ingest(localArr[i]);
    for (let i = 0; i < cloudArr.length; i++) ingest(cloudArr[i]);
    const merged = Array.from(byId.values());
    merged.sort((a, b) => {
      const ta = Number((a && (a.playedAt || a.timestamp || a.ts)) || 0);
      const tb = Number((b && (b.playedAt || b.timestamp || b.ts)) || 0);
      return tb - ta;
    });
    return merged.slice(0, 5000);
  }

  function mergePlaylists(localArr, cloudArr, tombPlaylists, tombTracks, localUpdatedAt, cloudUpdatedAt, lastSyncAt) {
    const byId = new Map();
    const ingest = (pl, isCloud) => {
      if (!pl || pl.id == null) return;
      const pid = String(pl.id);
      const delTs = Number(tombPlaylists[pid]) || 0;
      const plTs = Number(pl.updatedAt || pl.createdAt) || (isCloud ? cloudUpdatedAt : localUpdatedAt) || 0;
      if (delTs > 0 && delTs >= plTs) return;

      const existing = byId.get(pid);
      if (!existing) {
        const clone = Object.assign({}, pl);
        clone.tracks = Array.isArray(pl.tracks) ? pl.tracks.slice() : [];
        clone._metaTs = plTs;
        byId.set(pid, clone);
        return;
      }
      const winnerMeta = plTs > existing._metaTs ? pl : existing;
      const combinedTracks = mergeListWithTombstones(
        existing.tracks || [],
        Array.isArray(pl.tracks) ? pl.tracks : [],
        (t) => trackKeyOf(t),
        Object.keys(tombTracks || {}).reduce((acc, k) => {
          if (k.startsWith(pid + '::')) acc[k.slice(pid.length + 2)] = tombTracks[k];
          return acc;
        }, {}),
        lastSyncAt
      );
      const mergedPl = Object.assign({}, existing, winnerMeta, {
        tracks: combinedTracks,
        updatedAt: Math.max(existing._metaTs, plTs)
      });
      mergedPl._metaTs = Math.max(existing._metaTs, plTs);
      byId.set(pid, mergedPl);
    };

    for (let i = 0; i < localArr.length; i++) ingest(localArr[i], false);
    for (let i = 0; i < cloudArr.length; i++) ingest(cloudArr[i], true);

    return Array.from(byId.values()).map((pl) => {
      const copy = Object.assign({}, pl);
      delete copy._metaTs;
      return copy;
    });
  }

  function mergeEncoreData(localObj, cloudObj) {
    if (!localObj || typeof localObj !== 'object') return cloudObj;
    if (!cloudObj || typeof cloudObj !== 'object') return localObj;
    const out = Object.assign({}, cloudObj, localObj);
    const lDays = (localObj.days && typeof localObj.days === 'object') ? localObj.days : {};
    const cDays = (cloudObj.days && typeof cloudObj.days === 'object') ? cloudObj.days : {};
    const mergedDays = {};
    const allDates = new Set([...Object.keys(lDays), ...Object.keys(cDays)]);

    for (const date of allDates) {
      const ld = lDays[date];
      const cd = cDays[date];
      if (!ld) { mergedDays[date] = cd; continue; }
      if (!cd) { mergedDays[date] = ld; continue; }
      const mergedTracks = {};
      const lt = (ld.tracks && typeof ld.tracks === 'object') ? ld.tracks : {};
      const ct = (cd.tracks && typeof cd.tracks === 'object') ? cd.tracks : {};
      for (const tid of new Set([...Object.keys(lt), ...Object.keys(ct)])) {
        const a = lt[tid];
        const b = ct[tid];
        if (!a) { mergedTracks[tid] = b; continue; }
        if (!b) { mergedTracks[tid] = a; continue; }
        mergedTracks[tid] = Object.assign({}, b, a, {
          count: Math.max(Number(a.count) || 0, Number(b.count) || 0),
          ms: Math.max(Number(a.ms) || 0, Number(b.ms) || 0)
        });
      }
      const trackPlays = Object.values(mergedTracks).reduce((s, t) => s + (Number(t && t.count) || 0), 0);
      const trackMs = Object.values(mergedTracks).reduce((s, t) => s + (Number(t && t.ms) || 0), 0);
      mergedDays[date] = {
        ms: Math.max(Number(ld.ms) || 0, Number(cd.ms) || 0, trackMs),
        plays: Math.max(Number(ld.plays) || 0, Number(cd.plays) || 0, trackPlays),
        tracks: mergedTracks
      };
    }
    out.days = mergedDays;
    return out;
  }

  function mergeNumericMapMax(a, b) {
    const out = {};
    const mA = (a && typeof a === 'object') ? a : {};
    const mB = (b && typeof b === 'object') ? b : {};
    for (const k of new Set([...Object.keys(mA), ...Object.keys(mB)])) {
      const vA = Number(mA[k]) || 0;
      const vB = Number(mB[k]) || 0;
      const best = Math.max(vA, vB);
      if (best > 0) out[k] = best;
    }
    return out;
  }

  function mergeProfileStats(localObj, cloudObj) {
    if (!localObj || typeof localObj !== 'object') return cloudObj;
    if (!cloudObj || typeof cloudObj !== 'object') return localObj;
    const out = Object.assign({}, cloudObj, localObj);

    // Legacy top-level fields (mobile compatibility)
    if (localObj.xp != null || cloudObj.xp != null) {
      out.xp = Math.max(Number(localObj.xp) || 0, Number(cloudObj.xp) || 0);
    }
    if (localObj.level != null || cloudObj.level != null) {
      out.level = Math.max(Number(localObj.level) || 0, Number(cloudObj.level) || 0);
    }
    if (localObj.totalTracks != null || cloudObj.totalTracks != null) {
      out.totalTracks = Math.max(Number(localObj.totalTracks) || 0, Number(cloudObj.totalTracks) || 0);
    }
    if (localObj.totalMinutes != null || cloudObj.totalMinutes != null) {
      out.totalMinutes = Math.max(Number(localObj.totalMinutes) || 0, Number(cloudObj.totalMinutes) || 0);
    }
    if ((localObj.tracksByDay && typeof localObj.tracksByDay === 'object') || (cloudObj.tracksByDay && typeof cloudObj.tracksByDay === 'object')) {
      out.tracksByDay = mergeNumericMapMax(localObj.tracksByDay, cloudObj.tracksByDay);
    }
    if (Array.isArray(localObj.achievements) || Array.isArray(cloudObj.achievements)) {
      out.achievements = Array.from(new Set([...(localObj.achievements || []), ...(cloudObj.achievements || [])]));
    }

    // Modern riff_profile_v1.progression deep lossless merge!
    const lp = (localObj.progression && typeof localObj.progression === 'object') ? localObj.progression : null;
    const cp = (cloudObj.progression && typeof cloudObj.progression === 'object') ? cloudObj.progression : null;
    if (lp || cp) {
      const a = lp || {};
      const b = cp || {};
      const mergedProg = Object.assign({}, b, a);
      mergedProg.totalXP = Math.max(Number(a.totalXP) || 0, Number(b.totalXP) || 0);
      mergedProg.totalSecondsListened = Math.max(Number(a.totalSecondsListened) || 0, Number(b.totalSecondsListened) || 0);
      mergedProg.totalTracksPlayed = Math.max(Number(a.totalTracksPlayed) || 0, Number(b.totalTracksPlayed) || 0);
      mergedProg.questsClaimedTotal = Math.max(Number(a.questsClaimedTotal) || 0, Number(b.questsClaimedTotal) || 0);
      mergedProg.level8Celebrated = Boolean(a.level8Celebrated || b.level8Celebrated);

      mergedProg.historyMap = mergeNumericMapMax(a.historyMap, b.historyMap);
      mergedProg.tracksByDay = mergeNumericMapMax(a.tracksByDay, b.tracksByDay);
      mergedProg.favoritesByDay = mergeNumericMapMax(a.favoritesByDay, b.favoritesByDay);
      mergedProg.favoriteXpTrackIds = Object.assign({}, b.favoriteXpTrackIds || {}, a.favoriteXpTrackIds || {});

      // Ensure active daily progress from either device is always reflected in streak maps!
      [a.daily, b.daily].forEach((d) => {
        if (!d || typeof d !== 'object' || !d.date || !/^\d{4}-\d{2}-\d{2}$/.test(String(d.date))) return;
        const dk = String(d.date);
        const mins = (Number(d.listenedSeconds) || 0) / 60;
        const trk = Number(d.completedTracks) || 0;
        if (mins > 0) mergedProg.historyMap[dk] = Math.max(Number(mergedProg.historyMap[dk]) || 0, mins);
        if (trk > 0) mergedProg.tracksByDay[dk] = Math.max(Number(mergedProg.tracksByDay[dk]) || 0, trk);
      });

      const ca = (a.counters && typeof a.counters === 'object') ? a.counters : {};
      const cb = (b.counters && typeof b.counters === 'object') ? b.counters : {};
      mergedProg.counters = Object.assign({}, cb, ca, {
        nightPlays: Math.max(Number(ca.nightPlays) || 0, Number(cb.nightPlays) || 0),
        maxSessionSeconds: Math.max(Number(ca.maxSessionSeconds) || 0, Number(cb.maxSessionSeconds) || 0),
        repeatLoops: Math.max(Number(ca.repeatLoops) || 0, Number(cb.repeatLoops) || 0),
        shuffleStreak: Math.max(Number(ca.shuffleStreak) || 0, Number(cb.shuffleStreak) || 0),
        sources: Array.from(new Set([...(Array.isArray(cb.sources) ? cb.sources : []), ...(Array.isArray(ca.sources) ? ca.sources : [])]))
      });

      const ua = (a.unlocked && typeof a.unlocked === 'object') ? a.unlocked : {};
      const ub = (b.unlocked && typeof b.unlocked === 'object') ? b.unlocked : {};
      const mergedUnlocked = {};
      for (const id of new Set([...Object.keys(ua), ...Object.keys(ub)])) {
        const tA = Number(ua[id]) || 0;
        const tB = Number(ub[id]) || 0;
        mergedUnlocked[id] = (tA && tB) ? Math.min(tA, tB) : (tA || tB || Date.now());
      }
      mergedProg.unlocked = mergedUnlocked;
      mergedProg.seen = Array.from(new Set([...(Array.isArray(b.seen) ? b.seen : []), ...(Array.isArray(a.seen) ? a.seen : [])]));
      mergedProg.achievementXpGranted = Array.from(new Set([
        ...(Array.isArray(b.achievementXpGranted) ? b.achievementXpGranted : []),
        ...(Array.isArray(a.achievementXpGranted) ? a.achievementXpGranted : [])
      ]));

      const da = (a.daily && typeof a.daily === 'object') ? a.daily : null;
      const db = (b.daily && typeof b.daily === 'object') ? b.daily : null;
      if (da && db) {
        if (da.date === db.date) {
          const qa = (da.quests && typeof da.quests === 'object') ? da.quests : {};
          const qb = (db.quests && typeof db.quests === 'object') ? db.quests : {};
          const mergedQuests = {};
          for (const qk of new Set([...Object.keys(qa), ...Object.keys(qb)])) {
            mergedQuests[qk] = { claimed: Boolean((qa[qk] && qa[qk].claimed) || (qb[qk] && qb[qk].claimed)) };
          }
          mergedProg.daily = {
            date: da.date,
            listenedSeconds: Math.max(Number(da.listenedSeconds) || 0, Number(db.listenedSeconds) || 0),
            favoritesAdded: Math.max(Number(da.favoritesAdded) || 0, Number(db.favoritesAdded) || 0),
            completedTracks: Math.max(Number(da.completedTracks) || 0, Number(db.completedTracks) || 0),
            playlistXpClaimed: Boolean(da.playlistXpClaimed || db.playlistXpClaimed),
            quests: mergedQuests
          };
        } else {
          mergedProg.daily = String(da.date || '') >= String(db.date || '') ? da : db;
        }
      } else {
        mergedProg.daily = da || db;
      }

      out.progression = mergedProg;
    }

    return out;
  }

  function mergeListensMap(localObj, cloudObj) {
    if (!localObj || typeof localObj !== 'object') return cloudObj;
    if (!cloudObj || typeof cloudObj !== 'object') return localObj;

    // Encore v1 schema: { v: 1, tracks: { k: {...} }, days: { 'YYYY-MM-DD': { k: { k: [plays, secs] }, h: [24] } }, old: {...} }
    if (localObj.v === 1 || cloudObj.v === 1 || (localObj.days && typeof localObj.days === 'object') || (cloudObj.days && typeof cloudObj.days === 'object')) {
      const mergedTracks = {};
      const lt = (localObj.tracks && typeof localObj.tracks === 'object') ? localObj.tracks : {};
      const ct = (cloudObj.tracks && typeof cloudObj.tracks === 'object') ? cloudObj.tracks : {};
      for (const k of new Set([...Object.keys(ct), ...Object.keys(lt)])) {
        if (k === 'imported_history') continue;
        const a = lt[k];
        const b = ct[k];
        if (a && typeof a === 'object' && b && typeof b === 'object') {
          mergedTracks[k] = Object.assign({}, b, a, {
            al: a.al || b.al || '',
            th: a.th || b.th || '',
            u: a.u || b.u || ''
          });
        } else {
          mergedTracks[k] = a || b;
        }
      }

      const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
      const mergedDays = {};
      const ld = (localObj.days && typeof localObj.days === 'object') ? localObj.days : {};
      const cd = (cloudObj.days && typeof cloudObj.days === 'object') ? cloudObj.days : {};
      for (const d of new Set([...Object.keys(cd), ...Object.keys(ld)])) {
        if (!DATE_RE.test(d)) continue;
        const ba = ld[d];
        const bb = cd[d];
        if (!ba || typeof ba !== 'object') { mergedDays[d] = bb; continue; }
        if (!bb || typeof bb !== 'object') { mergedDays[d] = ba; continue; }
        const mk = {};
        const ka = (ba.k && typeof ba.k === 'object') ? ba.k : {};
        const kb = (bb.k && typeof bb.k === 'object') ? bb.k : {};
        for (const tk of new Set([...Object.keys(kb), ...Object.keys(ka)])) {
          if (tk === 'imported_history') continue;
          const ea = Array.isArray(ka[tk]) ? ka[tk] : null;
          const eb = Array.isArray(kb[tk]) ? kb[tk] : null;
          if (ea && eb) mk[tk] = [Math.max(Number(ea[0]) || 0, Number(eb[0]) || 0), Math.max(Number(ea[1]) || 0, Number(eb[1]) || 0)];
          else if (ea) mk[tk] = [Number(ea[0]) || 0, Number(ea[1]) || 0];
          else if (eb) mk[tk] = [Number(eb[0]) || 0, Number(eb[1]) || 0];
        }
        const mh = new Array(24).fill(0);
        const ha = Array.isArray(ba.h) ? ba.h : [];
        const hb = Array.isArray(bb.h) ? bb.h : [];
        for (let i = 0; i < 24; i++) mh[i] = Math.max(Number(ha[i]) || 0, Number(hb[i]) || 0);
        mergedDays[d] = { k: mk, h: mh };
      }

      const out = {
        v: 1,
        tracks: mergedTracks,
        days: mergedDays,
        imported: Boolean(localObj.imported || cloudObj.imported),
        fixedInflationV2: Boolean(localObj.fixedInflationV2 || cloudObj.fixedInflationV2)
      };
      if (localObj.old || cloudObj.old) {
        const oa = localObj.old || {};
        const ob = cloudObj.old || {};
        const ok = {};
        const oka = (oa.k && typeof oa.k === 'object') ? oa.k : {};
        const okb = (ob.k && typeof ob.k === 'object') ? ob.k : {};
        for (const tk of new Set([...Object.keys(okb), ...Object.keys(oka)])) {
          const ea = Array.isArray(oka[tk]) ? oka[tk] : [0, 0];
          const eb = Array.isArray(okb[tk]) ? okb[tk] : [0, 0];
          ok[tk] = [Math.max(Number(ea[0]) || 0, Number(eb[0]) || 0), Math.max(Number(ea[1]) || 0, Number(eb[1]) || 0)];
        }
        const oh = new Array(24).fill(0);
        for (let i = 0; i < 24; i++) oh[i] = Math.max(Number((oa.h || [])[i]) || 0, Number((ob.h || [])[i]) || 0);
        out.old = {
          k: ok,
          h: oh,
          days: Math.max(Number(oa.days) || 0, Number(ob.days) || 0),
          secs: Math.max(Number(oa.secs) || 0, Number(ob.secs) || 0)
        };
      }
      return out;
    }

    const out = Object.assign({}, cloudObj, localObj);
    for (const k of new Set([...Object.keys(localObj), ...Object.keys(cloudObj)])) {
      const a = localObj[k];
      const b = cloudObj[k];
      if (a == null) { out[k] = b; continue; }
      if (b == null) { out[k] = a; continue; }
      if (typeof a === 'number' && typeof b === 'number') {
        out[k] = Math.max(a, b);
      } else if (typeof a === 'object' && typeof b === 'object') {
        out[k] = Object.assign({}, b, a, {
          count: Math.max(Number(a.count) || 0, Number(b.count) || 0),
          plays: Math.max(Number(a.plays) || 0, Number(b.plays) || 0),
          ms: Math.max(Number(a.ms) || 0, Number(b.ms) || 0)
        });
      }
    }
    return out;
  }

  function mergeTombstoneMaps(a, b) {
    const out = {
      favorites: {},
      playlists: {},
      playlistTracks: {},
      albums: {},
      artists: {}
    };
    for (const bucket of Object.keys(out)) {
      const ma = (a && a[bucket]) || {};
      const mb = (b && b[bucket]) || {};
      for (const k of new Set([...Object.keys(ma), ...Object.keys(mb)])) {
        out[bucket][k] = Math.max(Number(ma[k]) || 0, Number(mb[k]) || 0);
      }
    }
    return out;
  }

  function mergeCloudIntoLocal(cloudDoc, cloudMediaDoc) {
    const meta = getMeta();
    const cloudStore = (cloudDoc && cloudDoc.localStorage && typeof cloudDoc.localStorage === 'object')
      ? cloudDoc.localStorage
      : (cloudDoc && typeof cloudDoc === 'object' ? cloudDoc : null);
    if (!cloudStore) return { localChanged: false, cloudNeedsPush: false, neededMediaHash: '' };

    const cloudMeta = (cloudDoc && cloudDoc.syncMeta && typeof cloudDoc.syncMeta === 'object') ? cloudDoc.syncMeta : {};
    const cloudUpdatedMap = (cloudMeta.keyUpdatedAt && typeof cloudMeta.keyUpdatedAt === 'object') ? cloudMeta.keyUpdatedAt : {};
    const cloudExportTs = Number(cloudMeta.exportedAt || (cloudDoc && cloudDoc.exportedAt)) || 0;
    const mergedTombstones = mergeTombstoneMaps(meta.tombstones, cloudMeta.tombstones);
    meta.tombstones = mergedTombstones;

    const currentLocal = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && !isIgnoredSyncKey(k)) currentLocal[k] = localStorage.getItem(k);
      }
    } catch (_) {}

    const updatesToWrite = {};
    let cloudNeedsPush = false;

    const normalizeVal = (v) => (typeof v === 'string' ? v : JSON.stringify(v));

    // 1. Favorites (sorted newest-first by addedAt so tracks added on Phone or PC always appear at #1!)
    if (cloudStore.devsize_favorites !== undefined) {
      const lFav = safeParse(currentLocal.devsize_favorites, []);
      const cFav = safeParse(cloudStore.devsize_favorites, []);
      if (Array.isArray(cFav)) {
        const mergedFav = mergeFavoritesArrays(Array.isArray(lFav) ? lFav : [], cFav, mergedTombstones.favorites, meta.lastSyncAt);
        const mergedStr = JSON.stringify(mergedFav);
        if (mergedStr !== currentLocal.devsize_favorites) updatesToWrite.devsize_favorites = mergedStr;
        if (mergedStr !== normalizeVal(cloudStore.devsize_favorites)) cloudNeedsPush = true;
      }
    } else if (currentLocal.devsize_favorites) {
      cloudNeedsPush = true;
    }

    // 2. Playlists
    if (cloudStore.devsize_playlists !== undefined) {
      const lPl = safeParse(currentLocal.devsize_playlists, []);
      const cPl = safeParse(cloudStore.devsize_playlists, []);
      if (Array.isArray(cPl)) {
        const mergedPl = mergePlaylists(
          lPl, cPl,
          mergedTombstones.playlists, mergedTombstones.playlistTracks,
          Number(meta.keyUpdatedAt.devsize_playlists) || 0,
          Number(cloudUpdatedMap.devsize_playlists) || cloudExportTs,
          meta.lastSyncAt
        );
        const mergedStr = JSON.stringify(mergedPl);
        if (mergedStr !== currentLocal.devsize_playlists) updatesToWrite.devsize_playlists = mergedStr;
        if (mergedStr !== normalizeVal(cloudStore.devsize_playlists)) cloudNeedsPush = true;
      }
    } else if (currentLocal.devsize_playlists) {
      cloudNeedsPush = true;
    }

    // 3. History
    if (cloudStore.devsize_history !== undefined) {
      const lHist = safeParse(currentLocal.devsize_history, []);
      const cHist = safeParse(cloudStore.devsize_history, []);
      if (Array.isArray(cHist)) {
        const mergedHist = mergeHistoryArrays(Array.isArray(lHist) ? lHist : [], cHist);
        const mergedStr = JSON.stringify(mergedHist);
        if (mergedStr !== currentLocal.devsize_history) updatesToWrite.devsize_history = mergedStr;
        if (mergedStr !== normalizeVal(cloudStore.devsize_history)) cloudNeedsPush = true;
      }
    } else if (currentLocal.devsize_history) {
      cloudNeedsPush = true;
    }

    // 4. Encore
    const cEncoreRaw = cloudStore.noctra_encore_v1 || cloudStore.muriel_encore_v1;
    const lEncoreRaw = currentLocal.noctra_encore_v1 || currentLocal.muriel_encore_v1;
    if (cEncoreRaw !== undefined) {
      const mergedEnc = mergeEncoreData(safeParse(lEncoreRaw, null), safeParse(cEncoreRaw, null));
      if (mergedEnc) {
        const s = JSON.stringify(mergedEnc);
        if (s !== currentLocal.noctra_encore_v1) updatesToWrite.noctra_encore_v1 = s;
        if (s !== currentLocal.muriel_encore_v1) updatesToWrite.muriel_encore_v1 = s;
        if (s !== normalizeVal(cEncoreRaw)) cloudNeedsPush = true;
      }
    } else if (lEncoreRaw) {
      cloudNeedsPush = true;
    }

    // 5. Profile XP / TracksByDay (plus lossless backfill from synced listening history so streaks never drop!)
    const cProfRaw = cloudStore.riff_profile_v1 || cloudStore.muriel_profile_v1 || cloudStore.devsize_pc_profile_v1;
    const lProfRaw = currentLocal.riff_profile_v1 || currentLocal.muriel_profile_v1 || currentLocal.devsize_pc_profile_v1;
    if (cProfRaw !== undefined) {
      const mergedProf = mergeProfileStats(safeParse(lProfRaw, null), safeParse(cProfRaw, null));
      if (mergedProf) {
        // Backfill active streak days from merged devsize_history timestamps (if any mobile/PC plays lacked tracksByDay)
        try {
          const histArr = safeParse(updatesToWrite.devsize_history || currentLocal.devsize_history, []);
          if (Array.isArray(histArr) && mergedProf.progression && typeof mergedProf.progression === 'object') {
            if (!mergedProf.progression.tracksByDay || typeof mergedProf.progression.tracksByDay !== 'object') {
              mergedProf.progression.tracksByDay = {};
            }
            const byDay = {};
            for (let i = 0; i < histArr.length; i++) {
              const ts = Number(histArr[i] && (histArr[i].playedAt || histArr[i].timestamp)) || 0;
              if (ts > 1600000000000) {
                const dt = new Date(ts);
                const dk = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
                byDay[dk] = (byDay[dk] || 0) + 1;
              }
            }
            for (const dk of Object.keys(byDay)) {
              if ((Number(mergedProf.progression.tracksByDay[dk]) || 0) < byDay[dk]) {
                mergedProf.progression.tracksByDay[dk] = byDay[dk];
              }
            }
          }
        } catch (_) {}
        const s = JSON.stringify(mergedProf);
        if (s !== currentLocal.riff_profile_v1) updatesToWrite.riff_profile_v1 = s;
        if (s !== currentLocal.muriel_profile_v1) updatesToWrite.muriel_profile_v1 = s;
        if (s !== normalizeVal(cProfRaw)) cloudNeedsPush = true;
      }
    } else if (lProfRaw) {
      cloudNeedsPush = true;
    }

    // 6. Listens map
    const cListensRaw = cloudStore.muriel_listens_v1 || cloudStore.riff_listens_v1 || cloudStore.noctra_listens_v1;
    const lListensRaw = currentLocal.muriel_listens_v1 || currentLocal.riff_listens_v1 || currentLocal.noctra_listens_v1;
    if (cListensRaw !== undefined) {
      const mergedListens = mergeListensMap(safeParse(lListensRaw, null), safeParse(cListensRaw, null));
      if (mergedListens) {
        const s = JSON.stringify(mergedListens);
        if (s !== currentLocal.muriel_listens_v1) updatesToWrite.muriel_listens_v1 = s;
        if (s !== currentLocal.riff_listens_v1) updatesToWrite.riff_listens_v1 = s;
        if (s !== normalizeVal(cListensRaw)) cloudNeedsPush = true;
      }
    } else if (lListensRaw) {
      cloudNeedsPush = true;
    }

    // 7. Albums & Artists (unified bidirectionally across PC riff_* and Android muriel_* keys!)
    const mergeKeyPair = (pcKey, mobKey, bucket, normFn) => {
      const readList = (src, k) => {
        const parsed = safeParse(src[k], []);
        return Array.isArray(parsed) ? (normFn ? parsed.map(normFn).filter(Boolean) : parsed) : [];
      };
      const hasLocal = currentLocal[pcKey] !== undefined || currentLocal[mobKey] !== undefined;
      const hasCloud = cloudStore[pcKey] !== undefined || cloudStore[mobKey] !== undefined;
      if (hasCloud) {
        const localCombined = [...readList(currentLocal, pcKey), ...readList(currentLocal, mobKey)];
        const cloudCombined = [...readList(cloudStore, pcKey), ...readList(cloudStore, mobKey)];
        const mergedRaw = mergeListWithTombstones(localCombined, cloudCombined, (it) => itemIdOf(pcKey, it), mergedTombstones[bucket], meta.lastSyncAt);
        // Enrich duplicate metadata (e.g. avatar/id/cover/fans from richer side)
        const byId = new Map();
        for (const it of [...localCombined, ...cloudCombined]) {
          const id = itemIdOf(pcKey, it);
          if (!id || typeof it !== 'object') continue;
          const prev = byId.get(id);
          byId.set(id, prev ? Object.assign({}, it, prev, {
            avatar: prev.avatar || it.avatar || '',
            cover: prev.cover || it.cover || '',
            id: prev.id || it.id || '',
            fans: Math.max(Number(prev.fans) || 0, Number(it.fans) || 0)
          }) : it);
        }
        const merged = mergedRaw.map((it) => {
          const id = itemIdOf(pcKey, it);
          return (id && byId.has(id)) ? Object.assign({}, byId.get(id), (typeof it === 'object' ? it : {})) : it;
        });
        const s = JSON.stringify(merged);
        if (s !== currentLocal[pcKey]) updatesToWrite[pcKey] = s;
        if (s !== currentLocal[mobKey]) updatesToWrite[mobKey] = s;
        if (s !== normalizeVal(cloudStore[pcKey]) || s !== normalizeVal(cloudStore[mobKey])) cloudNeedsPush = true;
      } else if (hasLocal) {
        cloudNeedsPush = true;
      }
    };
    mergeKeyPair('riff_saved_albums', 'muriel_saved_albums', 'albums', null);
    mergeKeyPair('riff_favorite_artists', 'muriel_followed_artists', 'artists', normalizeArtistEntry);

    // 8. Remaining scalar / settings / profile text keys
    const SPECIAL_HANDLED = new Set([
      'devsize_favorites', 'devsize_playlists', 'devsize_history',
      'noctra_encore_v1', 'muriel_encore_v1',
      'riff_profile_v1', 'muriel_profile_v1', 'devsize_pc_profile_v1',
      'muriel_listens_v1', 'riff_listens_v1', 'noctra_listens_v1',
      'riff_saved_albums', 'muriel_saved_albums',
      'riff_favorite_artists', 'muriel_followed_artists',
      'noctra_profile_extra_v1'
    ]);

    for (const [k, rawC] of Object.entries(cloudStore)) {
      if (SPECIAL_HANDLED.has(k) || MEDIA_STORAGE_KEYS.has(k) || isIgnoredSyncKey(k)) continue;
      const cStr = normalizeVal(rawC);
      const lStr = currentLocal[k];
      if (lStr === undefined || lStr === null) {
        updatesToWrite[k] = cStr;
        meta.keyUpdatedAt[k] = Number(cloudUpdatedMap[k]) || cloudExportTs || Date.now();
      } else if (lStr !== cStr) {
        const lTs = Number(meta.keyUpdatedAt[k]) || 0;
        const cTs = Number(cloudUpdatedMap[k]) || cloudExportTs || 0;
        if (cTs > lTs) {
          updatesToWrite[k] = cStr;
          meta.keyUpdatedAt[k] = cTs;
        } else if (lTs > cTs) {
          cloudNeedsPush = true;
        }
      }
    }

    for (const k of Object.keys(currentLocal)) {
      if (SPECIAL_HANDLED.has(k) || MEDIA_STORAGE_KEYS.has(k) || isIgnoredSyncKey(k)) continue;
      if (cloudStore[k] === undefined) cloudNeedsPush = true;
    }

    // 9. Profile extras (light metadata + preserve local or cloud media)
    if (cloudStore.noctra_profile_extra_v1 !== undefined || cloudMediaDoc) {
      const lEx = safeParse(currentLocal.noctra_profile_extra_v1, {}) || {};
      const cEx = safeParse(cloudStore.noctra_profile_extra_v1, {}) || {};
      const mediaExtras = (cloudMediaDoc && cloudMediaDoc.extraMedia && typeof cloudMediaDoc.extraMedia === 'object') ? cloudMediaDoc.extraMedia : {};
      const mergedEx = Object.assign({}, lEx);
      const lTs = Number(meta.keyUpdatedAt.noctra_profile_extra_v1) || 0;
      const cTs = Number(cloudUpdatedMap.noctra_profile_extra_v1) || cloudExportTs || 0;

      for (const pid of new Set([...Object.keys(lEx), ...Object.keys(cEx), ...Object.keys(mediaExtras)])) {
        const base = (cTs >= lTs) ? Object.assign({}, lEx[pid] || {}, cEx[pid] || {}) : Object.assign({}, cEx[pid] || {}, lEx[pid] || {});
        if (mediaExtras[pid]) {
          for (const mk of ['avatar', 'banner', 'bg']) {
            if (typeof mediaExtras[pid][mk] === 'string' && mediaExtras[pid][mk]) base[mk] = mediaExtras[pid][mk];
          }
        }
        mergedEx[pid] = base;
      }
      const exStr = JSON.stringify(mergedEx);
      if (exStr !== currentLocal.noctra_profile_extra_v1) updatesToWrite.noctra_profile_extra_v1 = exStr;
    }

    // 10. Heavy media (from media pack or embedded legacy single-file rfacc)
    const cloudMediaHash = String(cloudMeta.mediaHash || (cloudMediaDoc && cloudMediaDoc.mediaHash) || '');
    const mediaStorage = (cloudMediaDoc && cloudMediaDoc.localStorage && typeof cloudMediaDoc.localStorage === 'object')
      ? cloudMediaDoc.localStorage
      : null;

    for (const mk of MEDIA_STORAGE_KEYS) {
      const val = (mediaStorage && mediaStorage[mk]) || (isHeavyMediaValue(cloudStore[mk]) ? cloudStore[mk] : null);
      if (val && val !== currentLocal[mk]) updatesToWrite[mk] = String(val);
    }

    // Mobile cross-alias avatar/banner into noctra_profile_extra_v1 when coming from PC
    const incomingAvatar = updatesToWrite.riff_user_avatar || updatesToWrite.muriel_user_avatar;
    const incomingBanner = updatesToWrite.riff_user_banner || updatesToWrite.muriel_user_banner;
    const incomingNick = updatesToWrite.riff_user_nickname || updatesToWrite.muriel_user_nickname;
    const incomingBio = updatesToWrite.riff_user_bio || updatesToWrite.muriel_user_bio;
    const incomingFx = updatesToWrite.riff_user_banner_fx || updatesToWrite.muriel_user_banner_fx;
    try {
      const P = root.MurielProfiles;
      const me = P && typeof P.current === 'function' ? P.current() : null;
      if (me) {
        if (incomingNick && typeof P.update === 'function') {
          try { P.update(me.id, { name: String(incomingNick).trim().slice(0, 32) }); } catch (_) {}
        }
        if (incomingAvatar || incomingBanner || incomingBio || incomingFx) {
          const all = safeParse(updatesToWrite.noctra_profile_extra_v1 || currentLocal.noctra_profile_extra_v1, {}) || {};
          const pid = me.id || me.name || 'default';
          const ex = Object.assign({}, all[pid] || {});
          if (incomingBio) ex.bio = String(incomingBio).slice(0, 180);
          if (['none', 'embers', 'fog', 'aurora', 'stars'].includes(String(incomingFx || '').trim())) ex.effect = String(incomingFx).trim();
          if (typeof incomingAvatar === 'string' && incomingAvatar.startsWith('data:image/')) ex.avatar = incomingAvatar;
          if (typeof incomingBanner === 'string' && incomingBanner.startsWith('data:image/')) ex.banner = incomingBanner;
          all[pid] = ex;
          updatesToWrite.noctra_profile_extra_v1 = JSON.stringify(all);
        }
      }
    } catch (_) {}

    const changedKeys = Object.keys(updatesToWrite);
    const localChanged = changedKeys.length > 0;
    if (localChanged) {
      applyingSync = true;
      try {
        for (const k of changedKeys) {
          try { localStorage.setItem(k, updatesToWrite[k]); } catch (_) {}
        }
      } finally {
        applyingSync = false;
      }
      if (root.electronAPI && root.electronAPI.storageSaveSync && root.__RIFF_STORAGE_MAP__) {
        try { root.electronAPI.storageSaveSync(root.__RIFF_STORAGE_MAP__); } catch (_) {}
      }
    }

    const neededMediaHash = (cloudMediaHash && !cloudMediaDoc && cloudMediaHash !== meta.lastDownloadedMediaHash && cloudMediaHash !== meta.lastUploadedMediaHash)
      ? cloudMediaHash
      : '';

    if (cloudMediaDoc && cloudMediaHash) {
      meta.lastDownloadedMediaHash = cloudMediaHash;
    }
    if (localChanged || cloudNeedsPush) persistMetaNow();

    return { localChanged, cloudNeedsPush, neededMediaHash };
  }

  function markSynced(info) {
    const meta = getMeta();
    meta.dirty = false;
    meta.dirtyAt = 0;
    meta.lastSyncAt = Date.now();
    if (info && info.modifiedTime) meta.lastCloudModifiedTime = String(info.modifiedTime);
    if (info && info.mediaHash) {
      meta.lastUploadedMediaHash = String(info.mediaHash);
      meta.lastDownloadedMediaHash = String(info.mediaHash);
    }
    persistMetaNow();
  }

  function markMediaDownloaded(mediaHash) {
    if (!mediaHash) return;
    const meta = getMeta();
    meta.lastDownloadedMediaHash = String(mediaHash);
    persistMetaNow();
  }

  function notifyAppReloaded() {
    try {
      if (root.MurielEncore && typeof root.MurielEncore.refresh === 'function') root.MurielEncore.refresh();
    } catch (_) {}
    try {
      if (root.MurielCore && typeof root.MurielCore.reloadSyncedData === 'function') root.MurielCore.reloadSyncedData();
    } catch (_) {}
    try { root.dispatchEvent(new Event('muriel:account-imported')); } catch (_) {}
    try { root.dispatchEvent(new Event('noctra:xp')); } catch (_) {}
  }

  installStorageHooks();

  root.NoctraCloudSync = {
    isIgnoredSyncKey,
    getDeviceId,
    getMeta,
    isDirty: () => Boolean(getMeta().dirty),
    onDirty,
    buildSyncPackages,
    mergeCloudIntoLocal,
    markSynced,
    markMediaDownloaded,
    notifyAppReloaded,
    persistMetaNow,
    trackStorageWrite,
    trackStorageRemove
  };
})(typeof window !== 'undefined' ? window : globalThis);
