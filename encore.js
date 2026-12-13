// Noctra Encore: counts what you actually listen to (a play counts after 30s, or half of a short song) and
// plays it back: the "On repeat" top 3 on the home page and a story-style recap you can open any time.
// Everything stays locally in storage (and syncs via Google Drive backup between PC and Android).
(() => {
  const KEY = 'muriel_listens_v1';
  const ALT_KEY = 'riff_listens_v1';
  const COUNT_AFTER = 30;
  const PERIODS = { week: 'This week', month: 'This month', year: 'This year', all: 'All time' };
  const FALLBACK_ART = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="14" fill="#1e2028"/><circle cx="40" cy="40" r="18" fill="none" stroke="#a855f7" stroke-opacity=".45" stroke-width="3"/><circle cx="40" cy="40" r="5" fill="#a855f7" fill-opacity=".65"/></svg>');

  const getLang = () => (localStorage.getItem('riff_ui_lang') || localStorage.getItem('muriel_ui_lang') || 'en').toLowerCase().split('-')[0];

  const PC_RU = {
    'This week': 'На этой неделе',
    'This month': 'В этом месяце',
    'This year': 'В этом году',
    'All time': 'Всё время',
    'Week': 'Неделя',
    'Month': 'Месяц',
    'On repeat': 'На репите',
    "Your most played songs show up here once you've listened for a bit.": 'Ваши самые частые треки появятся здесь, когда вы немного послушаете музыку.',
    'Not much yet': 'Пока недостаточно данных',
    'Play some songs and come back: Encore fills up as you listen.': 'Включите пару песен и загляните позже: Encore наполняется по мере прослушивания.',
    'Night owl': 'Полуночник',
    'Most of your listening happens after 10pm.': 'Больше всего вы слушаете музыку после 22:00.',
    'Early bird': 'Ранняя пташка',
    'You start the day with music.': 'Вы начинаете свой день с музыки.',
    'Daytime regular': 'Дневной меломан',
    'Music keeps your days moving.': 'Музыка сопровождает ваш день.',
    'Evening wind-down': 'Вечерний слушатель',
    'Your evenings have a soundtrack.': 'У ваших вечеров есть собственный саундтрек.',
    '{0}, played back.': '{0}: ваши итоги.',
    'Start': 'Смотреть итоги',
    'You listened for': 'Время в звуке',
    'Your #1 song': 'Ваш трек #1',
    'Your top songs': 'Ваши главные треки',
    'Top songs': 'Топ треков',
    'Top artists': 'Топ артистов',
    "You're a": 'Ваш ритм',
    'You listened on': 'Дней с музыкой',
    'Minutes': 'Минут',
    'Hours': 'Часов',
    'Play my top songs': 'Слушать мой топ',
    'Share': 'Поделиться',
    'Close': 'Закрыть',
    'My Noctra Encore': 'Мой Noctra Encore',
    'My Noctra Encore ({0})': 'Мой Noctra Encore ({0})',
    '{0} minutes of music': '{0} минут музыки',
    '{0} hours of music': '{0} ч музыки',
    'Noctra: free music app, no ads, no login.': 'Noctra: бесплатная музыка без рекламы и лишних ограничений.',
    'Copied your Encore': 'Итоги Encore скопированы ✨',
    'Longest streak: {0} day in a row': 'Рекорд подряд: {0} день',
    'Longest streak: {0} days in a row': 'Серия подряд: {0} дн.',
    '{0} play': '{0} прослушивание',
    '{0} plays': '{0} прослушиваний',
    '{0} minute': '{0} минута',
    '{0} minutes': '{0} минут',
    '{0} hour': '{0} час',
    '{0} hours': '{0} часов',
    '{0} day': '{0} день',
    '{0} days': '{0} дней',
  };

  // ---------- storage ----------
  let db;
  try { db = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { db = null; }
  if (!db || db.v !== 1 || typeof db.days !== 'object' || Object.keys(db.days || {}).length === 0) {
    try {
      const alt = JSON.parse(localStorage.getItem(ALT_KEY) || 'null');
      if (alt && alt.days && Object.keys(alt.days).length > 0) db = alt;
    } catch (e) {}
  }
  if (!db || db.v !== 1 || typeof db.days !== 'object') db = { v: 1, tracks: {}, days: {} };

  let saveTimer = null;
  const save = () => {
    clearTimeout(saveTimer); saveTimer = null;
    try {
      const json = JSON.stringify(db);
      localStorage.setItem(KEY, json);
      localStorage.setItem(ALT_KEY, json);
      if (window.__RIFF_STORAGE_MAP__) {
        window.__RIFF_STORAGE_MAP__[KEY] = json;
        window.__RIFF_STORAGE_MAP__[ALT_KEY] = json;
      }
      if (window.electronAPI && typeof window.electronAPI.storageSaveSync === 'function' && window.__RIFF_STORAGE_MAP__) {
        try { window.electronAPI.storageSaveSync(window.__RIFF_STORAGE_MAP__); } catch (_) {}
      }
    } catch (e) {}
  };
  const saveSoon = () => { if (!saveTimer) saveTimer = setTimeout(save, 5000); };

  const pad = (n) => String(n).padStart(2, '0');
  const KEEP_DAYS = 400;
  function compact(keepDays = KEEP_DAYS) {
    const d0 = new Date(Date.now() - keepDays * 864e5);
    const cutoff = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;
    let changed = false;
    for (const [d, b] of Object.entries(db.days)) {
      if (d >= cutoff) continue;
      const old = db.old || (db.old = { k: {}, h: new Array(24).fill(0), days: 0, secs: 0 });
      let any = false;
      for (const [k, [n, sec]] of Object.entries(b.k || {})) {
        if (n || sec > 20) any = true;
        if (!n) { old.secs += sec; continue; }
        const e = old.k[k] || (old.k[k] = [0, 0]);
        e[0] += n; e[1] += sec;
      }
      (b.h || []).forEach((n, i) => { old.h[i] += n; });
      if (any) old.days += 1;
      delete db.days[d];
      changed = true;
    }
    const used = new Set(Object.keys((db.old && db.old.k) || {}));
    for (const b of Object.values(db.days)) for (const k of Object.keys(b.k || {})) used.add(k);
    for (const k of Object.keys(db.tracks)) if (!used.has(k)) { delete db.tracks[k]; changed = true; }
    if (changed) save();
    return changed;
  }

  const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const keyOf = (t) => {
    if (!t) return '';
    const p = t.platform || 'youtube';
    if (t.id) return `${p}:${t.id}`;
    if (t.url) return `${p}:${t.url}`;
    return `${p}:${(t.title || '').trim().toLowerCase()}|${(t.artist || '').trim().toLowerCase()}`;
  };
  const remember = (t) => {
    const k = keyOf(t);
    if (k) {
      const prev = db.tracks[k] || {};
      db.tracks[k] = {
        t: t.title || prev.t || '',
        a: t.artist || prev.a || '',
        al: (t.album || prev.al || '').trim(),
        th: t.thumbnail || t.cover || prev.th || '',
        id: t.id || prev.id || '',
        p: t.platform || prev.p || 'youtube',
        u: t.url || prev.u || '',
        d: Math.round(Number(t.duration) || prev.d || 0)
      };
    }
    return k;
  };
  const bucket = (date) => {
    const k = dayKey(date);
    return db.days[k] || (db.days[k] = { k: {}, h: new Array(24).fill(0) });
  };
  const add = (key, plays, secs, date = new Date()) => {
    if (!key || key === 'imported_history') return;
    const b = bucket(date);
    const e = b.k[key] || (b.k[key] = [0, 0]);
    e[0] += plays; e[1] = Math.round(e[1] + secs);
    if (plays) b.h[date.getHours()] += plays;
    saveSoon();
  };

  function readProfileProgression() {
    try {
      const pRaw = localStorage.getItem('riff_profile_v1') || localStorage.getItem('devsize_pc_profile_v1') || localStorage.getItem('muriel_profile_v1');
      if (!pRaw) return null;
      const parsed = JSON.parse(pRaw);
      return (parsed && parsed.progression) || null;
    } catch (_) {
      return null;
    }
  }

  // One-time bootstrap & self-healing migration: fixes previous runaway re-import inflation and aligns seconds with Profile!
  function importHistory() {
    let hist = [];
    const C = window.MurielCore;
    if (C && C.state && Array.isArray(C.state.history) && C.state.history.length) hist = C.state.history;
    if (!hist.length) {
      try { hist = JSON.parse(localStorage.getItem('devsize_history') || '[]'); } catch (e) {}
    }
    let favs = [];
    try { favs = JSON.parse(localStorage.getItem('devsize_favorites') || '[]'); } catch (e) {}

    // Backfill missing album names in db.tracks from history/favorites
    const albumLookup = new Map();
    [...(Array.isArray(favs) ? favs : []), ...(Array.isArray(hist) ? hist : [])].forEach((t) => {
      if (t && t.album && t.title) {
        albumLookup.set(`${String(t.artist || '').toLowerCase()}::${String(t.title || '').toLowerCase()}`, String(t.album).trim());
      }
    });
    for (const tr of Object.values(db.tracks || {})) {
      if (tr && !tr.al && tr.t) {
        const found = albumLookup.get(`${String(tr.a || '').toLowerCase()}::${String(tr.t || '').toLowerCase()}`);
        if (found) tr.al = found;
      }
    }

    const prog = readProfileProgression();
    const profSec = Number(prog && prog.totalSecondsListened) || 0;
    const profPlays = Number(prog && prog.totalTracksPlayed) || 0;

    // Clean out bogus 'imported_history' placeholder keys from earlier versions
    let cleaned = false;
    for (const b of Object.values(db.days || {})) {
      if (b && b.k && b.k.imported_history) {
        delete b.k.imported_history;
        cleaned = true;
      }
    }

    // Check if db suffered from the old runaway re-import multiplication bug
    let rawDbSecs = 0;
    let rawDbPlays = 0;
    for (const b of Object.values(db.days || {})) {
      for (const [, [n, s]] of Object.entries((b && b.k) || {})) {
        rawDbPlays += (Number(n) || 0);
        rawDbSecs += (Number(s) || 0);
      }
    }

    const needsSelfHeal = !db.fixedInflationV2 && (
      (profSec > 0 && rawDbSecs > Math.max(profSec * 1.45, profSec + 1800)) ||
      (profPlays > 0 && rawDbPlays > Math.max(profPlays * 2.5, (hist.length || 0) * 1.6))
    );

    if (needsSelfHeal) {
      db.days = {};
      db.tracks = {};
      delete db.old;
      rawDbSecs = 0;
      rawDbPlays = 0;
    }

    const daysCount = Object.keys(db.days || {}).length;
    if (daysCount === 0 && Array.isArray(hist) && hist.length) {
      // Seed tracks once from history, proportionally scaled to real Profile listening time!
      const estTotalDur = hist.reduce((sum, t) => sum + (t ? Math.min(600, Math.max(30, Number(t.duration) || 180)) : 0), 0) || 1;
      const targetSecs = profSec > 0 ? profSec : Math.min(estTotalDur, hist.length * 90);
      const secScale = Math.min(1, targetSecs / estTotalDur);

      hist.forEach((t, i) => {
        if (!t || !t.title) return;
        const played = t.playedAt ? new Date(t.playedAt) : new Date(Date.now() - (i * 3600e3 * 4));
        const dur = Math.max(5, Math.round(Math.min(600, Math.max(30, Number(t.duration) || 180)) * secScale));
        const key = remember(t);
        if (key) {
          const b = bucket(played);
          const e = b.k[key] || (b.k[key] = [0, 0]);
          e[0] += 1;
          e[1] += dur;
          b.h[played.getHours()] = (b.h[played.getHours()] || 0) + 1;
        }
      });
      cleaned = true;
    }

    if (!db.fixedInflationV2 || cleaned) {
      db.fixedInflationV2 = true;
      db.imported = true;
      save();
    }
  }

  // ---------- tracking ----------
  let cur = null;
  function commit() {
    if (cur && cur.pending > 0) { add(cur.key, 0, cur.pending); cur.pending = 0; }
  }
  function start(track) {
    commit();
    const audio = window.MurielCore && window.MurielCore.audio;
    cur = track ? { key: remember(track), track, secs: 0, pending: 0, counted: false, last: audio ? audio.currentTime || 0 : 0, ended: false } : null;
  }
  function needed() {
    const d = Number(cur.track.duration) || 0;
    return d > 0 ? Math.min(COUNT_AFTER, d * 0.5) : COUNT_AFTER;
  }
  function hook() {
    const C = window.MurielCore;
    const audio = C && C.audio;
    if (!audio) return;
    importHistory();
    if (C.state && C.state.currentTrack) start(C.state.currentTrack);
    window.addEventListener('noctra:xp', importHistory);
    window.addEventListener('muriel:account-imported', importHistory);
    window.addEventListener('muriel:track', (e) => { if (!cur || cur.ended || keyOf(e.detail) !== cur.key) start(e.detail); });
    audio.addEventListener('timeupdate', () => {
      if (!cur) return;
      const t = audio.currentTime || 0, d = t - cur.last;
      cur.last = t;
      if (audio.paused || !(d > 0 && d < 3)) return;
      cur.secs += d; cur.pending += d;
      if (!cur.counted && cur.secs >= needed()) { cur.counted = true; add(cur.key, 1, 0); renderHome(); }
      if (cur.pending >= 15) commit();
    });
    audio.addEventListener('seeked', () => { if (cur) cur.last = audio.currentTime || 0; });
    audio.addEventListener('ended', () => { if (cur) { commit(); cur.ended = true; } });
    audio.addEventListener('play', () => { if (cur && cur.ended) start(cur.track); });
    const flush = () => { commit(); save(); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    renderHome();
  }

  // ---------- stats ----------
  const cleanTitle = (t, a) => {
    const M = window.MurielLyricsMatch;
    if (!M) return { title: t, artist: a };
    const p = M.parseForLyrics(t, a);
    return { title: p.titles[0] || t, artist: p.artists[0] || a };
  };
  function rangeStart(period) {
    const now = new Date();
    if (period === 'week') return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    if (period === 'month') return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
    if (period === 'year') return new Date(now.getFullYear(), 0, 1);
    return new Date(0);
  }
  const sources = () => [db, ...((window.MurielSync && window.MurielSync.listenDbs && window.MurielSync.listenDbs()) || [])];
  const MIX_RE = /^(daily\s*mix|ночной\s*вайб|хип-хоп|моя\s*волна|рекомендации|избранное|unknown|плейлист|mix\s*\d+|discover\s*weekly|liked\s*songs)/i;

  function fmtDurationShort(mins, isRu) {
    const m = Math.max(0, Math.round(Number(mins) || 0));
    if (m > 600) {
      const hrs = m / 60;
      const val = hrs >= 100 ? String(Math.round(hrs)) : (Math.round(hrs * 10) / 10).toFixed(1).replace(/\.0$/, '');
      return isRu ? `${val.replace('.', ',')} ч` : `${val} h`;
    }
    return `${m.toLocaleString()} ${isRu ? 'мин' : 'min'}`;
  }

  function ruHoursWord(hNum) {
    const n = Math.floor(Math.abs(Number(hNum) || 0));
    if (!Number.isInteger(Number(hNum))) return 'часа';
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return 'час';
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'часа';
    return 'часов';
  }

  function ruMinutesWord(mNum) {
    const n = Math.abs(Math.round(Number(mNum) || 0));
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return 'минута';
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'минуты';
    return 'минут';
  }

  function stats(period) {
    commit();
    const from = dayKey(rangeStart(period));
    const per = {}, hours = new Array(24).fill(0), activeDays = new Set();
    let plays = 0, secs = 0, foldedDays = 0;
    const srcs = sources();
    for (const src of srcs) {
      for (const [d, b] of Object.entries(src.days || {})) {
        if (d < from) continue;
        let any = false;
        for (const [k, [n, s]] of Object.entries(b.k || {})) {
          if (k === 'imported_history') continue;
          const e = per[k] || (per[k] = { key: k, plays: 0, secs: 0 });
          e.plays += n; e.secs += s; plays += n; secs += s;
          if (n || s > 20) any = true;
        }
        (b.h || []).forEach((n, i) => { hours[i] += n; });
        if (any) activeDays.add(d);
      }
      if (period === 'all' && src.old) {
        for (const [k, [n, sec]] of Object.entries(src.old.k || {})) {
          if (k === 'imported_history') continue;
          const e = per[k] || (per[k] = { key: k, plays: 0, secs: 0 });
          e.plays += n; e.secs += sec; plays += n; secs += sec;
        }
        secs += src.old.secs || 0;
        (src.old.h || []).forEach((n, i) => { hours[i] += n; });
        foldedDays = Math.max(foldedDays, src.old.days || 0);
      }
    }

    // Align listening time & active days with real Profile progression so Encore and Profile always agree!
    const prog = readProfileProgression();
    if (prog) {
      let profPeriodSecs = 0;
      const hMap = (prog.historyMap && typeof prog.historyMap === 'object') ? prog.historyMap : {};
      for (const [dKey, minsVal] of Object.entries(hMap)) {
        const mVal = Number(minsVal) || 0;
        if (mVal <= 0 || dKey < from) continue;
        profPeriodSecs += mVal * 60;
        activeDays.add(dKey);
      }
      const tByDay = (prog.tracksByDay && typeof prog.tracksByDay === 'object') ? prog.tracksByDay : {};
      let profPeriodPlays = 0;
      for (const [dKey, cnt] of Object.entries(tByDay)) {
        const cVal = Number(cnt) || 0;
        if (cVal <= 0 || dKey < from) continue;
        profPeriodPlays += cVal;
        activeDays.add(dKey);
      }
      if (period === 'all' && Number(prog.totalSecondsListened) > 0) {
        profPeriodSecs = Math.max(profPeriodSecs, Number(prog.totalSecondsListened));
      }
      if (profPeriodSecs > 0) {
        secs = profPeriodSecs;
      }
      if (profPeriodPlays > plays) {
        plays = profPeriodPlays;
      }
    }

    let artistMeta = {};
    let favArtists = [];
    try { artistMeta = JSON.parse(localStorage.getItem('riff_artist_meta_cache') || '{}') || {}; } catch (_) {}
    try { favArtists = JSON.parse(localStorage.getItem('riff_favorite_artists') || '[]') || []; } catch (_) {}
    const resolveArtistAvatar = (name, fallbackThumb) => {
      const low = String(name || '').toLowerCase();
      if (artistMeta[low] && artistMeta[low].avatar) return artistMeta[low].avatar;
      const fa = Array.isArray(favArtists) ? favArtists.find(x => (typeof x === 'object' ? x.name : x || '').toLowerCase() === low) : null;
      if (fa && typeof fa === 'object' && fa.avatar) return fa.avatar;
      return fallbackThumb;
    };

    const trackOf = (k) => { for (const src of srcs) if (src.tracks && src.tracks[k]) return src.tracks[k]; return null; };
    const rawSongSumSec = Math.max(1, Object.values(per).reduce((acc, e) => acc + (e.secs || 0), 0));
    const songSecScale = secs > 0 ? Math.min(1.5, secs / rawSongSumSec) : 1;

    const songs = Object.values(per).filter((e) => e.plays > 0 && trackOf(e.key))
      .sort((x, y) => y.plays - x.plays || y.secs - x.secs)
      .map((e) => {
        const t = trackOf(e.key);
        return { ...e, secs: Math.round((e.secs || 0) * songSecScale), ...cleanTitle(t.t, t.a), raw: t };
      });
    const artists = {};
    songs.forEach((s) => {
      const name = String(s.artist || '').replace(/\s*-\s*Topic$/i, '').split(/\s*(?:,|&|\bx\b|\bfeat\.?|\bft\.?)\s*/i)[0].trim();
      if (!name || name.toLowerCase() === 'unknown artist') return;
      const k = name.toLowerCase();
      const a = artists[k] || (artists[k] = { name, plays: 0, secs: 0, thumb: resolveArtistAvatar(name, s.raw.th) });
      a.plays += s.plays; a.secs += s.secs;
      if (!a.thumb && s.raw.th) a.thumb = s.raw.th;
    });
    const days = [...activeDays].sort();
    let streak = 0, run = 0, prev = null;
    days.forEach((d) => { const t = Date.parse(d); run = prev !== null && t - prev <= 26 * 3600e3 ? run + 1 : 1; streak = Math.max(streak, run); prev = t; });

    const albums = {};
    songs.forEach((s) => {
      const rawAlb = String((s.raw && (s.raw.al || s.raw.album)) || s.album || '').trim();
      const albName = rawAlb && !MIX_RE.test(rawAlb) ? rawAlb : '';
      const artist = String(s.artist || '').replace(/\s*-\s*Topic$/i, '').trim();
      const title = albName || s.title;
      const isSingle = !albName || albName.toLowerCase() === String(s.title || '').toLowerCase();
      const k = `${title.toLowerCase()}::${artist.toLowerCase()}`;
      const a = albums[k] || (albums[k] = { title, artist, isSingle, plays: 0, secs: 0, thumb: thumb(s) });
      a.plays += s.plays; a.secs += s.secs;
    });
    const topAlbums = Object.values(albums).sort((x, y) => (Number(!y.isSingle) - Number(!x.isSingle)) || y.plays - x.plays || y.secs - x.secs).slice(0, 3);
    const topArtists = Object.values(artists).sort((x, y) => y.plays - x.plays || y.secs - x.secs).slice(0, 5);

    let peakDay = '', peakCount = 0;
    for (const src of srcs) {
      for (const [d, b] of Object.entries(src.days || {})) {
        if (d < from) continue;
        let cnt = 0;
        for (const [k, [n]] of Object.entries(b.k || {})) {
          if (k !== 'imported_history') cnt += n;
        }
        if (cnt > peakCount) { peakCount = cnt; peakDay = d; }
      }
    }

    let quizOptions = [];
    if (songs.length) {
      const correct = songs[0];
      const others = songs.slice(1, 4);
      quizOptions = [correct, ...others];
      quizOptions.sort(() => Math.random() - 0.5);
    }

    const minutes = Math.max(songs.length ? 1 : 0, Math.round(secs / 60));
    const isHours = minutes > 600;
    const hoursRaw = minutes / 60;
    const hoursVal = hoursRaw >= 100 ? Math.round(hoursRaw) : Math.round(hoursRaw * 10) / 10;

    return {
      period, plays, minutes, isHours, hoursVal, songs,
      artists: Object.values(artists).sort((x, y) => y.plays - x.plays),
      topArtists, topAlbums, peakDay, peakCount, quizOptions,
      hours, days: Math.max(songs.length ? 1 : 0, days.length + foldedDays), streak: Math.max(songs.length ? 1 : 0, streak)
    };
  }

  const toTrack = (s) => ({ id: s.raw.id, title: s.raw.t, artist: s.raw.a, thumbnail: s.raw.th, platform: s.raw.p, url: s.raw.u, duration: s.raw.d });
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const translate = (s) => {
    if (window.MurielI18n && typeof window.MurielI18n.T === 'function') return window.MurielI18n.T(s);
    if (getLang() === 'ru' && PC_RU[s]) return PC_RU[s];
    return s;
  };
  const fmt = (s, ...a) => String(translate(s)).replace(/\{(\d)\}/g, (_, i) => (a[i] != null ? a[i] : ''));
  const I18n = window.MurielI18n || {
    T: translate,
    Tf: fmt,
    Tm: fmt,
    Th: (s, ...a) => String(esc(translate(s))).replace(/\{(\d)\}/g, (_, i) => (a[i] != null ? a[i] : ''))
  };
  const Th = (s, ...a) => I18n.Th(s, ...a);
  const unit = (n, one, many) => esc(I18n.Tf(n === 1 ? `{0} ${one}` : `{0} ${many}`, '\u2063').replace('\u2063', '').trim());
  const thumb = (s) => esc((window.MurielCore && window.MurielCore.thumb ? window.MurielCore.thumb(toTrack(s)) : '') || s.raw.th || FALLBACK_ART);

  // ---------- home: "On repeat" ----------
  let homePeriod = (() => { try { return localStorage.getItem('muriel_onrepeat_period') || 'month'; } catch (e) { return 'month'; } })();
  let renderTimer = null;
  function renderHome() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(() => {
      const box = document.getElementById('section-on-repeat');
      if (!box) return;
      const st = stats(homePeriod);
      const top = st.songs.slice(0, 3);
      const chips = ['week', 'month', 'all'].map((p) => `<button type="button" class="onrepeat-chip${p === homePeriod ? ' active' : ''}" data-p="${p}">${Th(p === 'all' ? 'All time' : p === 'week' ? 'Week' : 'Month')}</button>`).join('');
      box.innerHTML = `
        <div class="onrepeat-head">
          <h3 class="section-title">${Th('On repeat')}</h3>
          <div class="onrepeat-chips">${chips}</div>
          <button type="button" class="onrepeat-encore"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 20V11M12 20V4M18 20v-6"/></svg>Encore</button>
        </div>
        ${top.length ? `<div class="onrepeat-list">${top.map((s, i) => `
          <button type="button" class="onrepeat-row" data-i="${i}">
            <span class="onrepeat-rank">${i + 1}</span>
            <img src="${thumb(s)}" alt="" loading="lazy" decoding="async">
            <span class="onrepeat-meta"><b>${esc(s.title)}</b><span>${esc(s.artist)}</span></span>
            <span class="onrepeat-count">${s.plays}<small>${unit(s.plays, 'play', 'plays')}</small></span>
          </button>`).join('')}</div>` : `<div class="onrepeat-empty">${Th("Your most played songs show up here once you've listened for a bit.")}</div>`}`;
      box.querySelectorAll('.onrepeat-chip').forEach((b) => b.addEventListener('click', () => {
        homePeriod = b.dataset.p;
        try { localStorage.setItem('muriel_onrepeat_period', homePeriod); } catch (e) {}
        renderHome();
      }));
      box.querySelector('.onrepeat-encore').addEventListener('click', () => open(homePeriod === 'all' ? 'all' : homePeriod));
      box.querySelectorAll('.onrepeat-row').forEach((r) => r.addEventListener('click', () => {
        const list = top.map(toTrack);
        window.MurielCore.playTrack(list[+r.dataset.i], list, +r.dataset.i);
      }));
    }, 60);
  }

  // ---------- Encore: the story ----------
  let overlay = null, slide = 0, slides = [], timer = null, raf = 0, current = null;
  const SLIDE_MS = 6500;

  function persona(hours) {
    const sum = (a, b) => hours.slice(a, b).reduce((x, y) => x + y, 0);
    const parts = [
      ['Night owl', 'Most of your listening happens after 10pm.', sum(22, 24) + sum(0, 5)],
      ['Early bird', 'You start the day with music.', sum(5, 10)],
      ['Daytime regular', 'Music keeps your days moving.', sum(10, 18)],
      ['Evening wind-down', 'Your evenings have a soundtrack.', sum(18, 22)],
    ].sort((a, b) => b[2] - a[2]);
    return parts[0];
  }

  function build(st) {
    const isRu = getLang() === 'ru';
    const label = I18n.T(PERIODS[st.period]);
    if (!st.songs.length) {
      return [`<div class="enc-slide enc-center"><div class="enc-hero-card"><p class="enc-kicker enc-kicker-badge">Noctra Encore</p><h1 class="enc-big">${Th('Not much yet')}</h1><p class="enc-sub">${Th('Play some songs and come back: Encore fills up as you listen.')}</p>${pickers(st.period)}</div></div>`];
    }
    const s1 = st.songs[0];
    const [pName, pText] = persona(st.hours).map((x) => (typeof x === 'string' ? I18n.T(x) : x));
    const maxH = Math.max(1, ...st.hours);
    const peakHourIdx = st.hours.indexOf(Math.max(...st.hours));
    const list = (items, fn) => `<ol class="enc-list">${items.map(fn).join('')}</ol>`;

    const heroTarget = st.isHours ? st.hoursVal : st.minutes;
    const heroIsDec = st.isHours && st.hoursVal < 100 && !Number.isInteger(st.hoursVal);
    const heroUnitText = st.isHours
      ? (isRu ? ruHoursWord(st.hoursVal) : (st.hoursVal === 1 ? 'hour' : 'hours'))
      : (isRu ? ruMinutesWord(st.minutes) : unit(st.minutes, 'minute', 'minutes'));
    const exactMinsChip = st.isHours
      ? `<span class="enc-stat-chip enc-stat-chip-accent">${st.minutes.toLocaleString()} ${isRu ? 'мин' : 'min'}</span>`
      : '';
    const footTimeLabel = st.isHours ? Th('Hours') : Th('Minutes');
    const footTimeVal = st.isHours
      ? (isRu ? String(st.hoursVal).replace('.', ',') : String(st.hoursVal))
      : st.minutes.toLocaleString();

    return [
      `<div class="enc-slide enc-center">
        <div class="enc-intro-crest">
          <img class="enc-intro-art" src="${thumb(s1)}" alt="">
          <span class="enc-intro-ring"></span>
        </div>
        <p class="enc-kicker enc-kicker-badge">✦ Noctra Encore</p>
        <h1 class="enc-big">${Th('{0}, played back.', esc(label)).replace(`${esc(label)},`, `${esc(label)},<br>`)}</h1>
        <p class="enc-sub" style="max-width:340px;">${isRu ? 'Живая хроника ваших любимых треков, артистов и ночных сессий' : 'A living chronicle of your top tracks, artists, and listening sessions'}</p>
        ${pickers(st.period)}
        <button type="button" class="enc-go" data-next>${Th('Start')} →</button>
      </div>`,
      `<div class="enc-slide enc-center">
        <div class="enc-hero-card">
          <p class="enc-kicker enc-kicker-badge">${Th('You listened for')}</p>
          <h1 class="enc-num enc-num-glow" data-count="${heroTarget}" data-decimal="${heroIsDec ? '1' : '0'}">0</h1>
          <p class="enc-big enc-sm" style="margin-top:-4px;">${esc(heroUnitText)}</p>
          <div class="enc-stat-pills">
            ${exactMinsChip}
            <span class="enc-stat-chip"><b>${st.plays.toLocaleString()}</b> ${esc(isRu ? 'прослушиваний' : 'plays')}</span>
            <span class="enc-stat-chip"><b>${st.songs.length.toLocaleString()}</b> ${esc(isRu ? 'треков' : 'songs')}</span>
          </div>
        </div>
      </div>`,
      (st.quizOptions && st.quizOptions.length > 1) ? `
      <div class="enc-slide enc-center enc-quiz-slide">
        <p class="enc-kicker enc-kicker-badge">🎯 ${isRu ? 'Викторина' : 'Quiz'}</p>
        <h1 class="enc-big enc-sm">${isRu ? 'Угадайте свой трек #1' : 'Guess your #1 track'}</h1>
        <p class="enc-sub">${isRu ? 'Какую песню вы включали чаще всего?' : 'Which track was your top played?'}</p>
        <div class="enc-quiz-wrap">
          ${st.quizOptions.map((opt) => `
            <button type="button" class="enc-quiz-btn" data-key="${esc(opt.key)}">
              <img class="enc-quiz-thumb" src="${thumb(opt)}" alt="">
              <span class="enc-quiz-meta"><b>${esc(opt.title)}</b><small>${esc(opt.artist)}</small></span>
              <span class="enc-quiz-marker">?</span>
            </button>
          `).join('')}
        </div>
        <p class="enc-quiz-feedback" style="min-height:24px;margin-top:10px;font-size:13px;font-weight:600;"></p>
      </div>` : '',
      `<div class="enc-slide enc-center">
        <p class="enc-kicker enc-kicker-badge">👑 ${Th('Your #1 song')}</p>
        <div class="enc-cover-halo"><img class="enc-cover" src="${thumb(s1)}" alt=""></div>
        <h1 class="enc-big enc-title">${esc(s1.title)}</h1>
        <p class="enc-sub">${esc(s1.artist)}</p>
        <div class="enc-stat-pills">
          <span class="enc-pill">${Th(s1.plays === 1 ? '{0} play' : '{0} plays', s1.plays)}</span>
          <span class="enc-stat-chip">${esc(fmtDurationShort(Math.max(1, Math.round(s1.secs / 60)), isRu))}</span>
        </div>
      </div>`,
      `<div class="enc-slide">
        <div class="enc-section-head">
          <p class="enc-kicker enc-kicker-badge">🔥 ${Th('Your top songs')}</p>
          <span class="enc-tap-hint">${isRu ? 'Нажми, чтобы включить' : 'Tap to play'}</span>
        </div>
        ${list(st.songs.slice(0, 5), (s, i) => `
          <li class="enc-song-row" data-song-idx="${i}" style="--i:${i}">
            <span class="enc-rank enc-rank-${i + 1}">${i + 1}</span>
            <img src="${thumb(s)}" alt="">
            <span><b>${esc(s.title)}</b><small>${esc(s.artist)}</small></span>
            <em>${s.plays}×</em>
          </li>`)}
      </div>`,
      (st.topArtists && st.topArtists.length > 0) ? `
      <div class="enc-slide enc-center">
        <p class="enc-kicker enc-kicker-badge">👑 ${isRu ? 'Топ 5 артистов' : 'Top 5 artists'}</p>
        <h1 class="enc-big enc-sm">${isRu ? 'Ваши главные исполнители' : 'Your favorite artists'}</h1>
        <div class="enc-artists-top5">
          ${st.topArtists.map((a, i) => `
            <div class="enc-artist-item" style="--i:${i}">
              <span class="enc-artist-rank enc-rank-${i + 1}">${i + 1}</span>
              <div class="enc-artist-avatar-ring">
                <img class="enc-artist-avatar" src="${esc(a.thumb || FALLBACK_ART)}" alt="">
              </div>
              <div class="enc-artist-meta">
                <b>${esc(a.name)}</b>
                <small>${a.plays} ${isRu ? 'воспр.' : 'plays'} · ${esc(fmtDurationShort(Math.max(1, Math.round(a.secs / 60)), isRu))}</small>
              </div>
            </div>
          `).join('')}
        </div>
      </div>` : '',
      (st.topAlbums && st.topAlbums.length > 0) ? `
      <div class="enc-slide enc-center">
        <p class="enc-kicker enc-kicker-badge">💿 ${isRu ? 'Главные релизы' : 'Top releases'}</p>
        <h1 class="enc-big enc-sm">${isRu ? 'На вечном репите' : 'On heavy rotation'}</h1>
        <div class="enc-albums-grid">
          ${st.topAlbums.map((alb, i) => `
            <div class="enc-album-item" style="--i:${i}">
              <span class="enc-album-medal">${i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉'}</span>
              <img class="enc-album-cover" src="${esc(alb.thumb || FALLBACK_ART)}" alt="">
              <span class="enc-album-title">${esc(alb.title)}</span>
              <span class="enc-album-artist">${esc(alb.artist)}</span>
              <span class="enc-pill" style="font-size:10px;padding:3px 9px;margin-top:2px;">${alb.plays} ${isRu ? 'воспр.' : 'plays'}</span>
            </div>
          `).join('')}
        </div>
      </div>` : '',
      `<div class="enc-slide enc-center">
        <p class="enc-kicker enc-kicker-badge">🌙 ${Th("You're a")}</p>
        <h1 class="enc-big">${esc(pName)}</h1>
        <p class="enc-sub">${esc(pText)}</p>
        <div class="enc-hours-card">
          <div class="enc-hours-peak">${isRu ? 'Пик активности' : 'Peak hour'}: <b>${String(Math.max(0, peakHourIdx)).padStart(2, '0')}:00</b></div>
          <div class="enc-hours">${st.hours.map((n, i) => `<i class="${i === peakHourIdx ? 'is-peak' : ''}" style="--h:${Math.max(0.06, n / maxH).toFixed(3)};--i:${i}" title="${String(i).padStart(2, '0')}:00"></i>`).join('')}</div>
          <div class="enc-hours-axis"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>23:00</span></div>
        </div>
      </div>`,
      `
      <div class="enc-slide enc-center">
        <p class="enc-kicker enc-kicker-badge">✨ ${isRu ? 'ИИ-Архив Noctra' : 'Noctra AI Archive'}</p>
        <h1 class="enc-big enc-sm">${isRu ? 'Анализ музыкального ДНК' : 'AI Listening Summary'}</h1>
        <div class="enc-ai-card">
          <div class="enc-ai-row">
            <span class="enc-ai-ico">🔥</span>
            <div>
              <b>${isRu ? 'Пик активности' : 'Peak Day'}</b>
              <p>${st.peakDay ? (isRu ? `${st.peakDay} (${st.peakCount} треков за день)` : `${st.peakDay} (${st.peakCount} plays)`) : (isRu ? 'Равномерное прослушивание каждый день' : 'Consistent daily listening')}</p>
            </div>
          </div>
          <div class="enc-ai-row">
            <span class="enc-ai-ico">🎧</span>
            <div>
              <b>${isRu ? 'Разнообразие вкуса' : 'Diversity Score'}</b>
              <p>${isRu ? `Высокое (${Math.min(99, Math.round((st.songs.length / Math.max(1, st.plays)) * 110 + 42))}%) — ${st.artists.length} артистов в ротации` : `High (${Math.min(99, Math.round((st.songs.length / Math.max(1, st.plays)) * 110 + 42))}%) — ${st.artists.length} artists in rotation`}</p>
            </div>
          </div>
          <div class="enc-ai-row">
            <span class="enc-ai-ico">🔮</span>
            <div>
              <b>${isRu ? 'Музыкальный вердикт' : 'AI Verdict'}</b>
              <p>${isRu ? `Лидер эфира — ${st.topArtists[0] ? st.topArtists[0].name : s1.artist}. Глубокое погружение в звук.` : `Led by ${st.topArtists[0] ? st.topArtists[0].name : s1.artist}. Pure sonic immersion.`}</p>
            </div>
          </div>
        </div>
      </div>`,
      `<div class="enc-slide enc-center"><div class="enc-hero-card"><p class="enc-kicker enc-kicker-badge">📅 ${Th('You listened on')}</p><h1 class="enc-num enc-num-glow" data-count="${st.days}">0</h1><p class="enc-big enc-sm">${unit(st.days, 'day', 'days')}</p><div class="enc-stat-pills"><span class="enc-stat-chip enc-stat-chip-accent">🔥 ${Th(st.streak === 1 ? 'Longest streak: {0} day in a row' : 'Longest streak: {0} days in a row', st.streak)}</span></div></div></div>`,
      `<div class="enc-slide enc-summary">
        <div class="enc-card">
          <div class="enc-card-hero">
            <img class="enc-card-hero-art" src="${thumb(s1)}" alt="">
            <div class="enc-card-hero-meta">
              <span class="enc-kicker-mini">NOCTRA ENCORE</span>
              <b>${esc(label)}</b>
              <span>#1 ${esc(s1.title)} — ${esc(s1.artist)}</span>
            </div>
          </div>
          <div class="enc-card-cols">
            <div><small>${Th('Top songs')}</small>${st.songs.slice(0, 5).map((s, i) => `<p><span>${i + 1}</span> ${esc(s.title)}</p>`).join('')}</div>
            <div><small>${Th('Top artists')}</small>${st.artists.slice(0, 5).map((a, i) => `<p><span>${i + 1}</span> ${esc(a.name)}</p>`).join('')}</div>
          </div>
          <div class="enc-card-foot">
            <div><small>${footTimeLabel}</small><b>${esc(footTimeVal)}</b></div>
            <div><small>${Th("You're a")}</small><b>${esc(pName)}</b></div>
          </div>
        </div>
        <div class="enc-actions"><button type="button" class="enc-go" data-play>▶ ${Th('Play my top songs')}</button><button type="button" class="enc-ghost" data-share>${Th('Share')}</button></div>
      </div>`,
    ].filter(Boolean);
  }

  function fitTitles(root) {
    root.querySelectorAll('.enc-title').forEach((el) => {
      el.style.maxWidth = '100%'; el.style.overflowWrap = 'normal';
      let size = parseFloat(getComputedStyle(el).fontSize) || 40;
      for (let i = 0; i < 30 && el.scrollWidth > el.clientWidth + 1 && size > 20; i++) { size -= 2; el.style.fontSize = `${size}px`; }
      el.style.overflowWrap = '';
    });
  }
  const pickers = (p) => `<div class="enc-periods">${Object.entries(PERIODS).map(([k, v]) => `<button type="button" data-period="${k}" class="${k === p ? 'active' : ''}">${Th(v)}</button>`).join('')}</div>`;

  function countUp(el) {
    const to = +el.dataset.count || 0;
    const isDec = el.dataset.decimal === '1';
    const isRu = getLang() === 'ru';
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 1150), e = 1 - Math.pow(1 - k, 3);
      if (isDec) {
        const v = (Math.round(to * e * 10) / 10).toFixed(1).replace(/\.0$/, '');
        el.textContent = isRu ? v.replace('.', ',') : v;
      } else {
        el.textContent = Math.round(to * e).toLocaleString();
      }
      if (k < 1 && overlay) raf = requestAnimationFrame(step);
    };
    cancelAnimationFrame(raf); raf = requestAnimationFrame(step);
  }

  function show(i) {
    if (!overlay) return;
    slide = Math.max(0, Math.min(slides.length - 1, i));
    const els = overlay.querySelectorAll('.enc-slide');
    els.forEach((el, n) => el.classList.toggle('on', n === slide));
    overlay.querySelectorAll('.enc-bar i').forEach((b, n) => { b.className = n < slide ? 'done' : n === slide ? 'run' : ''; });
    const prevBtn = overlay.querySelector('.enc-nav-prev');
    const nextBtn = overlay.querySelector('.enc-nav-next');
    if (prevBtn) prevBtn.disabled = slide <= 0;
    if (nextBtn) nextBtn.disabled = slide >= slides.length - 1;
    const num = els[slide] && els[slide].querySelector('[data-count]');
    if (num) countUp(num);
    clearTimeout(timer);
    if (slide > 0 && slide < slides.length - 1) timer = setTimeout(() => show(slide + 1), SLIDE_MS);
  }

  function shareText(st) {
    const timeLine = st.isHours
      ? I18n.Tf('{0} hours of music', st.hoursVal)
      : I18n.Tf('{0} minutes of music', st.minutes.toLocaleString());
    const lines = [I18n.Tf('My Noctra Encore ({0})', I18n.T(PERIODS[st.period])), timeLine];
    st.songs.slice(0, 5).forEach((s, i) => lines.push(`${i + 1}. ${s.title} - ${s.artist}`));
    lines.push('', `${I18n.T('Noctra: free music app, no ads, no login.')} github.com/Sqwer2017/noctra`);
    return lines.join('\n');
  }
  async function share(st) {
    const text = shareText(st);
    const api = window.electronAPI;
    if (api && api.shareText) { await api.shareText(I18n.T('My Noctra Encore'), text); return; }
    if (navigator.share) { try { await navigator.share({ title: I18n.T('My Noctra Encore'), text }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(text); if (window.MurielCore) window.MurielCore.toast(I18n.Tm('Copied your Encore')); } catch (e) {}
  }

  function render(period) {
    current = stats(period);
    slides = build(current);
    const bgArt = current.songs[0] ? thumb(current.songs[0]) : '';
    overlay.innerHTML = `
      ${bgArt ? `<div class="enc-ambient-art" style="background-image:url('${bgArt}')"></div>` : ''}
      <button type="button" class="enc-nav-btn enc-nav-prev" data-nav="-1" aria-label="Previous"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg></button>
      <button type="button" class="enc-nav-btn enc-nav-next" data-nav="1" aria-label="Next"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></button>
      <div class="enc-stage">
        <div class="enc-bar">${slides.map((_, idx) => `<i data-goto="${idx}"></i>`).join('')}</div>
        <button type="button" class="enc-close" aria-label="${Th('Close')}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
        <div class="enc-sparkle" style="top:14%;left:12%;animation-delay:0s;"></div>
        <div class="enc-sparkle" style="top:26%;right:15%;animation-delay:1.1s;"></div>
        <div class="enc-sparkle" style="top:65%;left:10%;animation-delay:0.6s;"></div>
        <div class="enc-sparkle" style="top:80%;right:14%;animation-delay:1.7s;"></div>
        ${slides.join('')}
      </div>`;
    overlay.style.setProperty('--slide-ms', `${SLIDE_MS}ms`);
    fitTitles(overlay);
    show(0);
  }

  function open(period = 'month') {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.className = 'encore';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Noctra Encore');
    overlay.tabIndex = -1;
    returnFocus = document.activeElement;
    document.body.appendChild(overlay);
    render(period);
    try { overlay.focus({ preventScroll: true }); } catch (e) {}
    requestAnimationFrame(() => overlay && overlay.classList.add('open'));
    overlay.addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('.enc-close')) return close();
      const navBtn = t.closest('[data-nav]');
      if (navBtn) return show(slide + Number(navBtn.dataset.nav || 0));
      const gotoSeg = t.closest('[data-goto]');
      if (gotoSeg) return show(Number(gotoSeg.dataset.goto || 0));
      const p = t.closest('[data-period]');
      if (p) return render(p.dataset.period);
      if (t.closest('[data-next]')) return show(1);
      const songRow = t.closest('.enc-song-row');
      if (songRow && current && current.songs.length) {
        const idx = Number(songRow.dataset.songIdx || 0);
        const list = current.songs.slice(0, 25).map(toTrack);
        if (list[idx] && window.MurielCore) window.MurielCore.playTrack(list[idx], list, idx);
        return close();
      }
      if (t.closest('[data-play]')) { const list = current.songs.slice(0, 25).map(toTrack); if (list.length) window.MurielCore.playTrack(list[0], list, 0); return close(); }
      if (t.closest('[data-share]')) return share(current);
      const quizBtn = t.closest('.enc-quiz-btn');
      if (quizBtn && current && current.songs.length) {
        const correct = current.songs[0];
        const isRight = quizBtn.dataset.key === correct.key;
        const allBtns = overlay.querySelectorAll('.enc-quiz-btn');
        allBtns.forEach(b => {
          if (b.dataset.key === correct.key) {
            b.classList.add('correct');
            const m = b.querySelector('.enc-quiz-marker');
            if (m) m.textContent = '✓';
          } else if (b === quizBtn) {
            b.classList.add('wrong');
            const m = b.querySelector('.enc-quiz-marker');
            if (m) m.textContent = '✕';
          }
          b.disabled = true;
        });
        const fb = overlay.querySelector('.enc-quiz-feedback');
        const isRu = getLang() === 'ru';
        if (fb) {
          fb.textContent = isRight
            ? (isRu ? '🎉 Точно в цель! Это ваш главный трек.' : '🎉 Spot on! This was your #1 track.')
            : (isRu ? `Почти! На 1 месте: «${correct.title}».` : `Close! Your #1 was "${correct.title}".`);
          fb.style.color = isRight ? '#81c784' : '#ffb4ab';
        }
        setTimeout(() => show(slide + 1), 2200);
        return;
      }
      if (t.closest('button, a')) return;
      if (slide === 0) return;
      if (e.clientX < window.innerWidth * 0.3) show(slide - 1); else show(slide + 1);
    });
    document.addEventListener('keydown', onKey, true);
  }
  function onKey(e) {
    if (!overlay) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); show(slide + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); show(slide - 1); }
  }
  let returnFocus = null;
  function close() {
    if (!overlay) return;
    clearTimeout(timer); cancelAnimationFrame(raf);
    document.removeEventListener('keydown', onKey, true);
    const o = overlay; overlay = null;
    if (returnFocus && returnFocus.focus && document.contains(returnFocus)) { try { returnFocus.focus({ preventScroll: true }); } catch (e) {} }
    returnFocus = null;
    o.classList.remove('open');
    setTimeout(() => o.remove(), 300);
  }

  const reloadFromStorage = () => {
    try {
      const fresh = JSON.parse(localStorage.getItem(KEY) || localStorage.getItem(ALT_KEY) || 'null');
      if (fresh && fresh.v === 1 && typeof fresh.days === 'object') db = fresh;
    } catch (_) {}
    renderHome();
  };
  const own = () => { commit(); return db; };
  window.MurielEncore = { open, stats, close, compact, own, refresh: reloadFromStorage };
  window.addEventListener('muriel:i18n', () => {
    renderHome();
    if (overlay && current) { const at = slide; render(current.period); show(at); }
  });
  try { compact(); } catch (e) {}
  const histBtn = document.getElementById('btn-open-encore');
  if (histBtn) histBtn.addEventListener('click', () => open('month'));
  if (window.MurielCore) hook(); else window.addEventListener('muriel:ready', hook, { once: true });
})();
