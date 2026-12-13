/* =========================================================================
   NOCTRA REWIND — Ultimate Year-in-Review (12 Interactive Slides)
   - Automatic responsive layout (Wide on Desktop, 9:16 on Narrow/Mobile)
   - Always-on real chapter soundtrack from your own top artist / track / album
   - Transparent Audio DNA calculation + Live DSP FX applied to the real song
   - Rich collector's final card with real avatars & covers + PNG 1080x1920 export
   - Spectacular multi-stage colorful fireworks
   ========================================================================= */
(function () {
  'use strict';

  const TOTAL_SLIDES = 12;
  const AUTO_SLIDE_MS = 8500;
  const YEAR = new Date().getFullYear();

  const SLIDE_GLOWS = [
    'rgba(139, 92, 246, 0.52)', // 1 Intro
    'rgba(34, 211, 238, 0.46)', // 2 Months
    'rgba(139, 92, 246, 0.54)', // 3 DNA + FX
    'rgba(251, 191, 36, 0.44)', // 4 Vinyl Artist
    'rgba(244, 63, 94, 0.52)',  // 5 Top Track
    'rgba(168, 85, 247, 0.52)', // 6 Top 5 Artists
    'rgba(217, 70, 239, 0.50)', // 7 Scratch Album #1
    'rgba(245, 158, 11, 0.48)', // 8 Top 5 Albums Ranking
    'rgba(99, 102, 241, 0.52)', // 9 Circadian Clock
    'rgba(34, 211, 238, 0.46)', // 10 Mini Quiz
    'rgba(251, 191, 36, 0.46)', // 11 Tarot + Roast
    'rgba(139, 92, 246, 0.58)'  // 12 Collector's Card + Fireworks
  ];

  const CARD_THEMES = {
    violet:  { css: 'linear-gradient(155deg, #1e113c 0%, #0a0516 55%, #2a0d38 100%)', c1: '#1e113c', c2: '#0a0516', c3: '#2a0d38', accent: '#a855f7' },
    crimson: { css: 'linear-gradient(155deg, #3a0b1e 0%, #0d040a 55%, #2b0a24 100%)', c1: '#3a0b1e', c2: '#0d040a', c3: '#2b0a24', accent: '#f43f5e' },
    liquid:  { css: 'linear-gradient(155deg, #0b2545 0%, #070b1a 55%, #19133d 100%)', c1: '#0b2545', c2: '#070b1a', c3: '#19133d', accent: '#22d3ee' },
    acid:    { css: 'linear-gradient(155deg, #0b2b1e 0%, #060d0b 55%, #1d1035 100%)', c1: '#0b2b1e', c2: '#060d0b', c3: '#1d1035', accent: '#34d399' },
    gold:    { css: 'linear-gradient(155deg, #382507 0%, #0e0904 55%, #26142e 100%)', c1: '#382507', c2: '#0e0904', c3: '#26142e', accent: '#fbbf24' }
  };

  const RANK_COLORS = ['#a855f7', '#22d3ee', '#f43f5e', '#10b981', '#fbbf24'];
  const ALBUM_RANK_COLORS = ['#fbbf24', '#94a3b8', '#f97316', '#a855f7', '#22d3ee'];
  const CHORD_FREQS = [261.63, 293.66, 329.63, 392.00, 440.00];
  const MONTH_NAMES_SHORT = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
  const MONTH_EMOJIS = ['❄️', '🌨️', '🌙', '💻', '🌃', '⚡', '🌇', '🚀', '🍂', '🦇', '🏰', '🎧'];
  const DEFAULT_ERAS = [
    'Зимний старт', 'Зимний вайб', 'Весенний дрифт', 'Фокус-режим',
    'Ночные поездки', 'Летний чилл', 'Неоновый закат', 'Максимум энергии',
    'Осенний блюз', 'Тёмный эфир', 'Пик сезона', 'Финал года'
  ];

  const MIX_ALBUM_RE = /^(daily\s*mix|ночной\s*вайб|хип-хоп|моя\s*волна|рекомендации|избранное|unknown|single|сингл|плейлист|mix\s*\d+|discover\s*weekly|liked\s*songs)/i;

  function safeParse(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (_) {
      return fallback;
    }
  }

  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function primaryArtistOf(raw) {
    return String(raw || '')
      .replace(/\s*-\s*Topic$/i, '')
      .split(/[,;&\/]|feat\.?|ft\.?/i)[0]
      .trim();
  }

  function fmtNum(n) {
    return Math.round(Number(n) || 0).toLocaleString('ru-RU');
  }

  function fmtDurClock(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function formatTrackCountRu(n) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return `${n} трек`;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} трека`;
    return `${n} треков`;
  }

  function formatPlaysRu(n) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return `${n} прослушивание`;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} прослушивания`;
    return `${n} прослушиваний`;
  }

  function fmtListenBadge(mins) {
    const m = Math.max(0, Math.round(Number(mins) || 0));
    if (m > 600) {
      const hrs = m / 60;
      const val = hrs >= 100 ? String(Math.round(hrs)) : (Math.round(hrs * 10) / 10).toFixed(1).replace(/\.0$/, '');
      return `${val} ч`;
    }
    return `${fmtNum(m)} мин`;
  }

  function getServerPort() {
    return (window.state && window.state.serverPort) || (window.MurielCore && window.MurielCore.port) || 38472;
  }

  /* =========================================================================
     1. REAL DATA AGGREGATOR (from Noctra's live localStorage)
     ========================================================================= */
  function collectRewindStats() {
    const profileStore = safeParse('riff_profile_v1', {});
    const prog = (profileStore && profileStore.progression) || {};
    const history = Array.isArray(safeParse('devsize_history', [])) ? safeParse('devsize_history', []) : [];
    const favorites = Array.isArray(safeParse('devsize_favorites', [])) ? safeParse('devsize_favorites', []) : [];
    const savedAlbumsA = Array.isArray(safeParse('riff_saved_albums', [])) ? safeParse('riff_saved_albums', []) : [];
    const savedAlbumsB = Array.isArray(safeParse('muriel_saved_albums', [])) ? safeParse('muriel_saved_albums', []) : [];
    const savedAlbums = savedAlbumsA.length ? savedAlbumsA : savedAlbumsB;
    const favArtistsA = Array.isArray(safeParse('riff_favorite_artists', [])) ? safeParse('riff_favorite_artists', []) : [];
    const favArtistsB = Array.isArray(safeParse('muriel_followed_artists', [])) ? safeParse('muriel_followed_artists', []) : [];
    const favArtists = favArtistsA.length ? favArtistsA : favArtistsB;
    const artistMeta = safeParse('riff_artist_meta_cache', {}) || {};
    const waveSkips = Array.isArray(safeParse('riff_wave_skips', [])) ? safeParse('riff_wave_skips', []) : [];

    const yearStart = new Date(YEAR, 0, 1).getTime();
    const yearHistory = history.filter(t => {
      const ts = Number(t && (t.playedAt || t.timestamp || 0));
      return !ts || ts >= yearStart;
    });
    const activeHistory = yearHistory.length >= 5 ? yearHistory : history;

    // 12-Month Breakdown (NOTE: riff_profile_v1.progression.historyMap stores MINUTES per day!)
    const monthSec = new Array(12).fill(0);
    const monthFromProfile = new Array(12).fill(false);
    const monthArtistCounts = Array.from({ length: 12 }, () => new Map());
    const monthAlbumCounts = Array.from({ length: 12 }, () => new Map());

    const historyMap = (prog && prog.historyMap && typeof prog.historyMap === 'object') ? prog.historyMap : {};
    let yearMapSeconds = 0;
    for (const [dateStr, minRaw] of Object.entries(historyMap)) {
      const minsVal = Number(minRaw) || 0;
      if (minsVal <= 0) continue;
      const sec = minsVal * 60;
      const m = String(dateStr).match(/^(\d{4})-(\d{2})/);
      if (m) {
        const y = parseInt(m[1], 10);
        const mo = parseInt(m[2], 10) - 1;
        if (mo >= 0 && mo < 12 && (y === YEAR || Object.keys(historyMap).length < 15)) {
          monthSec[mo] += sec;
          monthFromProfile[mo] = true;
          yearMapSeconds += sec;
        }
      }
    }

    const trackMap = new Map();
    const artistMap = new Map();
    const albumMap = new Map();
    const hourCounts = new Array(24).fill(0);
    const nightTrackCounts = new Map();
    let totalHistSec = 0;
    let maxRepeatRun = Math.max(1, Number(prog?.counters?.repeatLoops || 0));
    let curRun = 1;
    let prevKey = '';
    let shortTracksCount = 0;
    let countedDurTracks = 0;

    const getArtistAvatar = (name) => {
      const low = String(name || '').toLowerCase();
      if (artistMeta[low]?.avatar) return artistMeta[low].avatar;
      const fa = favArtists.find(x => (typeof x === 'object' ? x.name : x || '').toLowerCase() === low);
      if (fa && typeof fa === 'object' && fa.avatar) return fa.avatar;
      return '';
    };

    const addTrackSample = (t, weight = 1, isFromHistory = true) => {
      if (!t || !t.title) return;
      const title = String(t.title).trim();
      const artistFull = String(t.artist || 'Unknown artist').replace(/\s*-\s*Topic$/i, '').trim();
      const artist = primaryArtistOf(artistFull) || artistFull;
      if (!title || artist.toLowerCase() === 'unknown artist') return;
      const dur = Number(t.duration) > 15 && Number(t.duration) < 1200 ? Number(t.duration) : 185;
      const cover = t.thumbnail || t.cover || '';
      const albumRaw = String(t.album || '').trim();
      const isRealAlbum = albumRaw && albumRaw.length >= 2 && !MIX_ALBUM_RE.test(albumRaw) && albumRaw.toLowerCase() !== title.toLowerCase();

      countedDurTracks++;
      if (dur <= 165) shortTracksCount++;

      const tKey = `${artist.toLowerCase()}::${title.toLowerCase()}`;
      if (isFromHistory) {
        totalHistSec += dur;
        if (tKey === prevKey) {
          curRun++;
          if (curRun > maxRepeatRun) maxRepeatRun = curRun;
        } else {
          curRun = 1;
          prevKey = tKey;
        }
      }

      const ts = Number(t.playedAt || t.timestamp || t.addedAt || 0);
      if (ts > 0 && isFromHistory) {
        const d = new Date(ts);
        if (!isNaN(d.getTime())) {
          const h = d.getHours();
          hourCounts[h] += 1;
          if (h >= 0 && h <= 4) nightTrackCounts.set(tKey, (nightTrackCounts.get(tKey) || 0) + 1);
          const mo = d.getMonth();
          if (!monthFromProfile[mo] && yearMapSeconds === 0) monthSec[mo] += Math.round(dur * 0.45);
          monthArtistCounts[mo].set(artist, (monthArtistCounts[mo].get(artist) || 0) + 1);
          if (isRealAlbum) monthAlbumCounts[mo].set(albumRaw, (monthAlbumCounts[mo].get(albumRaw) || 0) + 1);
        }
      }

      let te = trackMap.get(tKey);
      if (!te) {
        te = { key: tKey, title, artist: artistFull, primaryArtist: artist, album: isRealAlbum ? albumRaw : '', cover, duration: dur, plays: 0, score: 0, seconds: 0, trackObj: t };
        trackMap.set(tKey, te);
      }
      if (isFromHistory) { te.plays += 1; te.seconds += dur; }
      else if (te.plays === 0) { te.plays = 1; te.seconds += dur; }
      te.score += weight;
      if (!te.cover && cover) te.cover = cover;
      if (!te.album && isRealAlbum) te.album = albumRaw;
      if (!te.trackObj || (!te.trackObj.url && t.url)) te.trackObj = t;

      const aKey = artist.toLowerCase();
      let ae = artistMap.get(aKey);
      if (!ae) {
        ae = { name: artist, avatar: getArtistAvatar(artist) || cover, plays: 0, score: 0, seconds: 0, tracks: new Map() };
        artistMap.set(aKey, ae);
      }
      if (isFromHistory) { ae.plays += 1; ae.seconds += dur; }
      else { ae.seconds += Math.round(dur * 0.6); }
      ae.score += weight;
      ae.tracks.set(tKey, te);
      if (!ae.avatar && cover) ae.avatar = cover;

      if (isRealAlbum) {
        const albKey = `${artist.toLowerCase()}::${albumRaw.toLowerCase()}`;
        let al = albumMap.get(albKey);
        if (!al) {
          al = { id: '', title: albumRaw, artist, cover, plays: 0, score: 0, seconds: 0, tracks: new Map(), year: YEAR, releaseDate: '' };
          albumMap.set(albKey, al);
        }
        if (isFromHistory) { al.plays += 1; al.seconds += dur; }
        else { al.seconds += Math.round(dur * 0.8); }
        al.score += weight;
        if (!al.cover && cover) al.cover = cover;
        al.tracks.set(tKey, te);
      }
    };

    activeHistory.forEach(t => addTrackSample(t, 2, true));
    favorites.forEach(t => addTrackSample(t, 1.4, false));

    savedAlbums.forEach(sa => {
      if (!sa || !sa.title) return;
      const cleanTitle = String(sa.title).trim();
      if (MIX_ALBUM_RE.test(cleanTitle)) return;
      const artist = primaryArtistOf(sa.artist || '') || sa.artist || 'Unknown';
      const albKey = `${artist.toLowerCase()}::${cleanTitle.toLowerCase()}`;
      let al = albumMap.get(albKey);
      if (!al) {
        al = {
          id: String(sa.id || ''), title: cleanTitle, artist, cover: sa.cover || '',
          plays: Math.max(1, Number(sa.trackCount) || 3), score: 3,
          seconds: Math.max(180, (Number(sa.trackCount) || 5) * 180),
          tracks: new Map(), year: sa.year || YEAR, releaseDate: sa.releaseDate || ''
        };
        albumMap.set(albKey, al);
      } else {
        if (!al.id && sa.id) al.id = String(sa.id);
        if (sa.cover) al.cover = sa.cover;
        if (sa.year) al.year = sa.year;
        if (sa.releaseDate) al.releaseDate = sa.releaseDate;
        al.score += 3;
      }
    });

    const profileSec = Number(prog.totalSecondsListened || 0);
    // Trust ONLY real wall-clock listened seconds from Profile (matching Profile 1:1 — never inflate via raw history clicks or favorites count!)
    let realTrackedSec = 0;
    if (profileSec > 0 && yearMapSeconds > 0) {
      realTrackedSec = yearMapSeconds <= profileSec * 1.05 ? yearMapSeconds : profileSec;
    } else if (profileSec > 0) {
      realTrackedSec = profileSec;
    } else if (yearMapSeconds > 0) {
      realTrackedSec = yearMapSeconds;
    }
    const totalSeconds = realTrackedSec > 0
      ? realTrackedSec
      : Math.max(60, Math.min(totalHistSec * 0.35, activeHistory.length * 60));
    const totalMinutes = Math.max(1, Math.round(totalSeconds / 60));
    const isHoursMode = totalMinutes > 600;
    const totalHoursNum = Math.round((totalMinutes / 60) * 10) / 10;
    const totalTimeDisplayNum = isHoursMode ? (totalHoursNum >= 100 ? Math.round(totalHoursNum) : totalHoursNum) : totalMinutes;
    const totalTimeDisplayText = isHoursMode
      ? `${String(totalTimeDisplayNum).replace('.', ',')} ч`
      : fmtNum(totalMinutes);
    const totalTimeUnitLabel = isHoursMode
      ? `часов в Noctra (${fmtNum(totalMinutes)} мин)`
      : 'минут в Noctra';
    const totalTimeShortTitle = isHoursMode ? 'Часов в звуке' : 'Минут в звуке';
    const daysNonStop = (totalMinutes / 1440).toFixed(1);

    const topPct = totalMinutes >= 40000 ? '0.5%'
      : totalMinutes >= 20000 ? '1.2%'
      : totalMinutes >= 10000 ? '3%'
      : totalMinutes >= 4000 ? '8%'
      : totalMinutes >= 1200 ? '15%'
      : totalMinutes >= 100 ? '22%'
      : '30%';

    // Top 5 Artists — proportionally scale estimated minutes so artist sums stay realistic within totalSeconds!
    const sortedArtists = [...artistMap.values()].sort((a, b) => (b.score - a.score) || (b.seconds - a.seconds));
    const rawArtistSecSum = Math.max(1, sortedArtists.reduce((acc, a) => acc + (a.seconds || 0), 0));
    const artistSecScale = Math.min(1.5, totalSeconds / rawArtistSecSum);
    const artistBadges = [
      name => `👑 ${name} — Абсолютный лидер года`,
      name => `⚡ ${name} — Главный заряд энергии`,
      name => `🌙 ${name} — Топ в вечерних сессиях`,
      name => `💎 ${name} — Стабильно без скипов`,
      name => `🌸 ${name} — Яркое открытие года`
    ];
    const top5Artists = sortedArtists.slice(0, 5).map((a, idx) => {
      const estMins = Math.min(totalMinutes, Math.max(1, Math.round((a.seconds * artistSecScale) / 60)));
      const artistTracksSorted = [...a.tracks.values()].sort((x, y) => (y.score - x.score) || (y.plays - x.plays));
      return {
        name: a.name,
        avatar: getArtistAvatar(a.name) || a.avatar || '',
        minsNum: estMins,
        mins: fmtListenBadge(estMins),
        plays: a.plays,
        uniqueTracks: a.tracks.size,
        topTracks: artistTracksSorted,
        badge: artistBadges[idx](a.name),
        color: RANK_COLORS[idx % RANK_COLORS.length],
        freq: CHORD_FREQS[idx % CHORD_FREQS.length]
      };
    });
    if (top5Artists.length === 0) {
      top5Artists.push({
        name: 'Твоя музыка', avatar: '', minsNum: totalMinutes, mins: fmtListenBadge(totalMinutes),
        plays: activeHistory.length, uniqueTracks: favorites.length, topTracks: [],
        badge: '👑 Добавь треки — и здесь появится лидер!', color: RANK_COLORS[0], freq: CHORD_FREQS[0]
      });
    }

    // Top Tracks
    const sortedTracks = [...trackMap.values()].sort((a, b) => (b.score - a.score) || (b.plays - a.plays));
    const topTracks = sortedTracks.slice(0, 25);
    const topTrack = topTracks[0] || {
      title: 'Любимый трек', artist: top5Artists[0].name, primaryArtist: top5Artists[0].name,
      album: '', cover: '', duration: 180, plays: 1, trackObj: null
    };
    const topTrackPlays = Math.max(1, Math.round(topTrack.plays));
    const obsessionPct = Math.min(99, Math.max(62, Math.round(64 + Math.min(35, topTrackPlays * 1.4))));

    // Top 5 Albums — proportionally scaled to real listened time
    const sortedAlbums = [...albumMap.values()].sort((a, b) => (b.score - a.score) || (b.seconds - a.seconds));
    const rawAlbumSecSum = Math.max(1, sortedAlbums.reduce((acc, al) => acc + (al.seconds || 0), 0));
    const albumSecScale = Math.min(1.2, (totalSeconds * 0.88) / rawAlbumSecSum);
    const albumBadges = [
      t => `👑 «${t}» — Альбом года на вечном репите`,
      t => `🥈 «${t}» — Серебро, всегда в очереди`,
      t => `🥉 «${t}» — Бронзовый фаворит года`,
      t => `💿 «${t}» — Особый вайб этого года`,
      t => `✨ «${t}» — Замыкает золотую пятёрку`
    ];
    let top5Albums = sortedAlbums.slice(0, 5).map((al, idx) => {
      const estMins = Math.min(totalMinutes, Math.max(1, Math.round((al.seconds * albumSecScale) / 60)));
      const trSorted = [...al.tracks.values()].sort((a, b) => (b.score - a.score) || (b.plays - a.plays));
      return {
        id: al.id || '', title: al.title, artist: al.artist, cover: al.cover || '',
        minsNum: estMins, mins: fmtListenBadge(estMins),
        plays: Math.max(1, Math.round(al.plays)),
        trackCount: Math.max(trSorted.length, al.plays),
        topTracks: trSorted.slice(0, 5).map(x => ({
          title: x.title, artist: x.artist, plays: Math.max(1, Math.round(x.plays)), trackObj: x.trackObj
        })),
        year: al.year || YEAR, releaseDate: al.releaseDate || '',
        badge: albumBadges[idx](al.title), color: ALBUM_RANK_COLORS[idx % ALBUM_RANK_COLORS.length], freq: CHORD_FREQS[idx % CHORD_FREQS.length]
      };
    });
    if (top5Albums.length < 5) {
      const usedKeys = new Set(top5Albums.map(a => `${a.artist.toLowerCase()}::${a.title.toLowerCase()}`));
      for (const tr of sortedTracks) {
        if (top5Albums.length >= 5) break;
        const k = `${tr.primaryArtist.toLowerCase()}::${tr.title.toLowerCase()}`;
        if (usedKeys.has(k)) continue;
        usedKeys.add(k);
        const idx = top5Albums.length;
        const estMins = Math.min(totalMinutes, Math.max(1, Math.round((tr.seconds * artistSecScale) / 60)));
        top5Albums.push({
          id: '', title: tr.title, artist: tr.primaryArtist, cover: tr.cover || '',
          minsNum: estMins, mins: fmtListenBadge(estMins), plays: Math.max(1, tr.plays), trackCount: 1,
          topTracks: [{ title: tr.title, artist: tr.artist, plays: Math.max(1, tr.plays), trackObj: tr.trackObj }],
          year: YEAR, releaseDate: '', badge: albumBadges[idx](tr.title),
          color: ALBUM_RANK_COLORS[idx % ALBUM_RANK_COLORS.length], freq: CHORD_FREQS[idx % CHORD_FREQS.length]
        });
      }
    }
    const topAlbum = top5Albums[0] || {
      id: '', title: topTrack.title, artist: top5Artists[0].name, cover: topTrack.cover || '',
      minsNum: Math.max(1, Math.round(totalMinutes * 0.25)), mins: fmtListenBadge(Math.max(1, Math.round(totalMinutes * 0.25))),
      plays: 1, topTracks: [{ title: topTrack.title, artist: topTrack.artist, plays: topTrackPlays, trackObj: topTrack.trackObj }], year: YEAR, releaseDate: ''
    };

    // Select 3 Real Chapter Tracks for the Soundtrack:
    // Ch1 (Slides 1-4): Most popular track of #1 Artist (prefer a distinct track from Top Track if available!)
    const artistTopList = top5Artists[0].topTracks || [];
    const ch1Entry = artistTopList.find(t => t.key !== topTrack.key) || artistTopList[0] || topTrack;
    // Ch2 (Slides 5-6): Top Track on Eternal Repeat
    const ch2Entry = topTrack;
    // Ch3 (Slides 7-12): Most popular track from Album of the Year (prefer distinct from Ch2 if available!)
    const albTopList = topAlbum.topTracks || [];
    const ch3Entry = (albTopList.find(t => (t.title || '').toLowerCase() !== (topTrack.title || '').toLowerCase()) || albTopList[0] || topTrack);

    const makeTrackSpec = (entry, fallbackArtist) => {
      const raw = entry?.trackObj || entry || {};
      const title = raw.title || entry?.title || topTrack.title;
      const artist = raw.artist || entry?.artist || fallbackArtist || top5Artists[0].name;
      return {
        id: raw.id || raw.resolvedYtId || '',
        url: raw.url || '',
        platform: raw.platform || 'ytmusic',
        title,
        artist,
        duration: Number(raw.duration) || 180,
        thumbnail: raw.thumbnail || raw.cover || entry?.cover || '',
        searchQuery: raw.searchQuery || `${primaryArtistOf(artist)} - ${title}`
      };
    };

    const chapterTracks = {
      1: makeTrackSpec(ch1Entry, top5Artists[0].name),
      2: makeTrackSpec(ch2Entry, topTrack.artist),
      3: makeTrackSpec(ch3Entry, topAlbum.artist)
    };

    // 12-Month Chart — normalize monthSec sum to match totalSeconds when fallback was used
    const sumMonthSec = monthSec.reduce((a, b) => a + b, 0);
    const currentMonth = new Date().getMonth();
    if (sumMonthSec < 30) {
      monthSec[currentMonth] = totalSeconds;
    } else if (!monthFromProfile.some(Boolean) && sumMonthSec > totalSeconds * 1.1) {
      const mScale = totalSeconds / sumMonthSec;
      for (let i = 0; i < 12; i++) monthSec[i] = Math.round(monthSec[i] * mScale);
    }
    const maxMonthSec = Math.max(...monthSec, 1);
    let peakMonthIdx = currentMonth;
    let peakVal = -1;
    const monthsData = monthSec.map((sec, idx) => {
      if (sec > peakVal) { peakVal = sec; peakMonthIdx = idx; }
      const mins = Math.round(sec / 60);
      const v = sec > 0 ? Math.max(14, Math.round((sec / maxMonthSec) * 100)) : 8;
      const topMoAlb = [...monthAlbumCounts[idx].entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      const topMoArt = [...monthArtistCounts[idx].entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      const era = topMoAlb ? `Эра ${topMoAlb}` : (topMoArt ? `Месяц ${topMoArt}` : DEFAULT_ERAS[idx]);
      const desc = mins > 0
        ? (topMoArt ? `Главный звук месяца — ${topMoArt}` : `${fmtListenBadge(mins)} музыки в Noctra`)
        : 'Тихий месяц — собираем силы для новых релизов';
      return { m: MONTH_NAMES_SHORT[idx], v, mins: fmtListenBadge(mins), era, desc, emoji: MONTH_EMOJIS[idx] };
    });

    // 24-Hour Circadian Distribution
    const totalHourly = hourCounts.reduce((a, b) => a + b, 0);
    let hourIntensities;
    if (totalHourly >= 8) {
      const maxH = Math.max(...hourCounts, 1);
      hourIntensities = hourCounts.map(c => Math.max(0.08, c / maxH));
    } else {
      hourIntensities = [
        0.65, 0.82, 0.95, 0.72, 0.35, 0.14, 0.08, 0.10, 0.15, 0.22, 0.30, 0.38,
        0.44, 0.50, 0.58, 0.64, 0.70, 0.68, 0.62, 0.72, 0.78, 0.85, 0.90, 0.84
      ];
    }
    let peakHour = 2, peakHVal = -1;
    hourIntensities.forEach((v, h) => { if (v > peakHVal) { peakHVal = v; peakHour = h; } });
    const nightShare = (() => {
      if (totalHourly >= 8) {
        const nSum = hourCounts[23] + hourCounts[0] + hourCounts[1] + hourCounts[2] + hourCounts[3] + hourCounts[4];
        return Math.round((nSum / totalHourly) * 100);
      }
      return Number(prog?.counters?.nightPlays || 0) > 0 ? 36 : 28;
    })();
    const circadianTitle = (peakHour >= 23 || peakHour <= 4)
      ? 'Ночной Дозорный'
      : (peakHour >= 18 ? 'Вечерний Пилот' : (peakHour >= 12 ? 'Дневной Импульс' : 'Утренний Заряд'));

    // Quiz
    let quizTarget = topTrack;
    let quizPrompt = `Какой трек ты чаще всего включал в ${YEAR} году?`;
    if (nightTrackCounts.size > 0) {
      const topNightKey = [...nightTrackCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (topNightKey && trackMap.has(topNightKey)) {
        quizTarget = trackMap.get(topNightKey);
        quizPrompt = 'Какой трек ты чаще всего включал ночью?';
      }
    }
    const distractors = sortedTracks.filter(t => t.key !== quizTarget.key).slice(0, 2);
    while (distractors.length < 2) {
      distractors.push({ title: distractors.length === 0 ? 'Ночной эфир' : 'Секретный сингл', artist: top5Artists[0].name });
    }
    const quizRawOpts = [
      { label: `${quizTarget.title} — ${quizTarget.primaryArtist || quizTarget.artist}`, correct: true },
      { label: `${distractors[0].title} — ${distractors[0].primaryArtist || distractors[0].artist}`, correct: false },
      { label: `${distractors[1].title} — ${distractors[1].primaryArtist || distractors[1].artist}`, correct: false }
    ];
    const shift = (quizTarget.title.length + favorites.length) % 3;
    const quizOptions = [quizRawOpts[shift], quizRawOpts[(shift + 1) % 3], quizRawOpts[(shift + 2) % 3]];
    const correctQuizIndex = quizOptions.findIndex(o => o.correct);

    // Transparent, Real Audio DNA Metrics (each axis has a clear real formula!)
    const uniqueArtistsCount = Math.max(artistMap.size, favArtists.length, 1);
    const totalPlaysTracked = Math.max(activeHistory.length, favorites.length, 1);
    const fxEnabled = localStorage.getItem('riff_eq_enabled') === '1' || localStorage.getItem('riff_reverb') === '1' || localStorage.getItem('riff_bass_boost') === '1';
    const shortRatio = countedDurTracks > 0 ? (shortTracksCount / countedDurTracks) : 0.45;
    const diversityRatio = Math.min(1, uniqueArtistsCount / Math.max(18, Math.sqrt(totalPlaysTracked) * 4.5));
    const repeatRatio = Math.min(1, (obsessionPct / 100));
    const skipRatio = Math.min(1, waveSkips.length / Math.max(20, totalPlaysTracked));

    const dna = {
      energy: Math.max(0.32, Math.min(0.96, 0.44 + shortRatio * 0.48)),
      night: Math.max(0.25, Math.min(0.97, 0.22 + (nightShare / 100) * 1.15)),
      bass: Math.max(0.42, Math.min(0.95, fxEnabled ? 0.88 : (0.58 + Math.min(0.28, favorites.length / 800)))),
      melancholy: Math.max(0.35, Math.min(0.96, 0.35 + repeatRatio * 0.58)),
      speed: Math.max(0.34, Math.min(0.95, 0.46 + (1 - skipRatio) * 0.42)),
      underground: Math.max(0.30, Math.min(0.96, 0.32 + diversityRatio * 0.62))
    };

    const dnaDetails = [
      { key: 'energy', label: 'Энергия', pct: Math.round(dna.energy * 100), why: `${Math.round(shortRatio * 100)}% коротких динамичных треков (< 2:45)` },
      { key: 'night', label: 'Ночной вайб', pct: Math.round(dna.night * 100), why: `${nightShare}% прослушиваний с 23:00 до 05:00` },
      { key: 'bass', label: 'Бас и FX', pct: Math.round(dna.bass * 100), why: fxEnabled ? 'Активен эквалайзер / бас-эффекты Noctra' : `${fmtNum(favorites.length)} избранных треков в коллекции` },
      { key: 'melancholy', label: 'Репиты', pct: Math.round(dna.melancholy * 100), why: `Одержимость топ-треком: ${obsessionPct}% (${maxRepeatRun}× подряд)` },
      { key: 'speed', label: 'Дослушивания', pct: Math.round(dna.speed * 100), why: `Минимум скипов — высокий процент полных треков` },
      { key: 'underground', label: 'Разнообразие', pct: Math.round(dna.underground * 100), why: `${fmtNum(uniqueArtistsCount)} разных исполнителей за год` }
    ];

    // Archetype & AI Roast
    let archetype = {
      name: 'АРХИТЕКТОР\nНОЧНОГО ЭФИРА', short: 'Архитектор эфира', rarity: 'ЛЕГЕНДАРНЫЙ • 2.4%',
      tags: ['#NightVibe', '#ZeroSkips', '#DeepSound'],
      roast: `«Включаешь «${topTrack.title}» в ${String(peakHour).padStart(2, '0')}:00 на репите, делаешь вид, что «ещё один трек и спать», а потом проходит три часа под ${top5Artists[0].name}. Твой плейлист — идеальный баланс вайба и одержимости.»`,
      duet: 'С Кибер-меланхоликами (96%)'
    };
    if (peakHour >= 11 && peakHour <= 17 && nightShare < 22) {
      archetype = {
        name: 'ДИРИЖЁР\nДНЕВНОГО ПОТОКА', short: 'Дирижёр потока', rarity: 'РЕДКИЙ • 5.1%',
        tags: ['#FocusMode', '#DayVibe', '#FlowState'],
        roast: `«Твой идеальный день — наушники в уши, «${topAlbum.title}» на фон и полный фокус. Коллеги думают, что ты слушаешь лоу-фай, а там ${top5Artists[0].name} на максимальной громкости.»`,
        duet: 'С Архитекторами ритма (94%)'
      };
    } else if (uniqueArtistsCount >= 65) {
      archetype = {
        name: 'ИССЛЕДОВАТЕЛЬ\nЧАСТОТ', short: 'Исследователь', rarity: 'ЭПИЧЕСКИЙ • 3.8%',
        tags: ['#Explorer', '#NewWave', '#Curator'],
        roast: `«${uniqueArtistsCount} разных артистов за год — ты меняешь вайбы быстрее, чем алгоритмы успевают подстроиться. Но как ни крути, всё равно возвращаешься к ${top5Artists[0].name}.»`,
        duet: 'С Охотниками за релизами (97%)'
      };
    } else if (savedAlbums.length >= 8) {
      archetype = {
        name: 'ХРАНИТЕЛЬ\nАЛЬБОМОВ', short: 'Хранитель альбомов', rarity: 'ЛЕГЕНДАРНЫЙ • 2.9%',
        tags: ['#AlbumLover', '#FullListen', '#VinylSoul'],
        roast: `«Пока все слушают нарезки по 15 секунд, ты открываешь «${topAlbum.title}» с первого трека и до конца. Настоящий ценитель — респект.»`,
        duet: 'С Коллекционерами винила (95%)'
      };
    }

    let userName = 'Слушатель Noctra';
    let userAvatar = '';
    try {
      const b = window.RiffProfileBridge && typeof window.RiffProfileBridge.getAccount === 'function' ? window.RiffProfileBridge.getAccount() : null;
      if (b && b.name) userName = b.name;
      if (b && b.avatar) userAvatar = b.avatar;
    } catch (_) {}
    if (userName === 'Слушатель Noctra') {
      try {
        const mp = window.MurielProfiles && typeof window.MurielProfiles.current === 'function' ? window.MurielProfiles.current() : null;
        if (mp && mp.name) userName = mp.name;
      } catch (_) {}
      userName = localStorage.getItem('riff_user_nickname') || localStorage.getItem('riff_user_name') || localStorage.getItem('riff_nickname') || userName;
    }
    if (!userAvatar) {
      try {
        const mp = window.MurielProfiles && typeof window.MurielProfiles.current === 'function' ? window.MurielProfiles.current() : null;
        const extras = safeParse('noctra_profile_extra_v1', {});
        const ex = mp ? (extras[mp.id || mp.name || 'default'] || {}) : {};
        if (ex && ex.avatar) userAvatar = ex.avatar;
      } catch (_) {}
      if (!userAvatar) {
        userAvatar = localStorage.getItem('riff_user_avatar') || document.getElementById('nav-profile-avatar')?.src || '';
      }
    }

    return {
      year: YEAR, userName, userAvatar,
      totalMinutes, isHoursMode, totalTimeDisplayNum, totalTimeDisplayText, totalTimeUnitLabel, totalTimeShortTitle,
      daysNonStop, topPct,
      monthsData, peakMonthIdx,
      dna, dnaDetails,
      top5Artists, topArtist: top5Artists[0],
      topTrack, topTrackPlays, topTracks,
      obsessionPct, maxRepeatRun: Math.max(3, maxRepeatRun),
      topAlbum, top5Albums,
      chapterTracks,
      hourIntensities, peakHour, nightShare, circadianTitle,
      quizPrompt, quizOptions, correctQuizIndex, quizTarget,
      streakNoSkips: Math.max(12, Number(prog?.counters?.shuffleStreak || 0) || Math.min(64, Math.round(favorites.length * 0.14) + 14)),
      uniqueArtistsCount, favoritesCount: favorites.length,
      archetype
    };
  }

  /* =========================================================================
     2. STATE & REAL CHAPTER SOUNDTRACK AUDIO ENGINE
     ========================================================================= */
  let overlayEl = null;
  let data = null;
  let currentSlide = 0;
  let isOpen = false;
  let isAutoplay = false;
  let slideStartTime = 0;
  let rafId = 0;
  let activeCardTheme = 'violet';
  let cardBadgeMode = 'archetype';
  let scratchInitialized = false;
  let scratchRevealed = false;
  let quizAnswered = false;
  let vinylAngle = 0;
  let isDraggingVinyl = false;
  let lastVinylPointerAngle = 0;
  let selectedAlbumIdx = 0;

  // Real Song + DSP Web Audio Engine (Zero slapback echo in normal mode + native HLS support)
  let audioCtx = null;
  let musicEl = null;
  let rwHlsInstance = null;
  let musicSrcNode = null;
  let musicGain = null;
  let mainFilter = null;
  let delayNode = null;
  let delayFeedback = null;
  let delayWetGain = null;
  let pannerNode = null;
  let sfxGain = null;
  let isAudioOn = true; // ALWAYS ON by default!
  let activeFX = 'normal';
  let panPhase = 0;
  let currentChapter = 0;
  let chapterLoadGen = 0;
  const resolvedStreamCache = new Map();
  let wasMainPlayerPlaying = false;

  // Global Canvas & Fireworks
  let bgCanvas = null, bgCtx = null;
  let fxCanvas = null, fxCtx = null;
  const stars = Array.from({ length: 100 }, () => ({ x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: Math.random() }));
  const rockets = [], sparks = [], confetti = [];
  let fireworkTimers = [];

  function initAudioEngine() {
    if (audioCtx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();

    sfxGain = audioCtx.createGain();
    sfxGain.gain.value = 0.36;
    sfxGain.connect(audioCtx.destination);

    musicGain = audioCtx.createGain();
    musicGain.gain.value = 0.62;

    pannerNode = audioCtx.createStereoPanner ? audioCtx.createStereoPanner() : null;
    mainFilter = audioCtx.createBiquadFilter();
    mainFilter.type = 'lowpass';
    mainFilter.frequency.value = 22050;
    mainFilter.Q.value = 0.5;

    delayNode = audioCtx.createDelay(1.0);
    delayNode.delayTime.value = 0.24;
    delayFeedback = audioCtx.createGain();
    delayFeedback.gain.value = 0.0;
    delayWetGain = audioCtx.createGain();
    delayWetGain.gain.value = 0.0; // Strictly 0 in normal/nightcore so dry music is 100% pure & echo-free!

    mainFilter.connect(delayNode);
    delayNode.connect(delayFeedback);
    delayFeedback.connect(delayNode);
    delayNode.connect(delayWetGain);

    const outNode = pannerNode || musicGain;
    mainFilter.connect(outNode);
    delayWetGain.connect(outNode);
    if (pannerNode) pannerNode.connect(musicGain);
    musicGain.connect(audioCtx.destination);

    musicEl = new Audio();
    musicEl.crossOrigin = 'anonymous';
    musicEl.loop = true;
    musicEl.preload = 'auto';
    try {
      musicSrcNode = audioCtx.createMediaElementSource(musicEl);
      musicSrcNode.connect(mainFilter);
    } catch (_) {
      musicSrcNode = null;
    }
  }

  function updateNowPlayingHud(track, loading = false) {
    const pill = document.getElementById('rw-np-pill');
    const txt = document.getElementById('rw-np-text');
    if (!pill || !txt) return;
    pill.classList.toggle('is-muted', !isAudioOn);
    if (!track) {
      txt.textContent = 'Noctra Soundtrack';
      return;
    }
    txt.textContent = loading
      ? `Загрузка: ${track.title}…`
      : `${track.title} — ${primaryArtistOf(track.artist)}`;
  }

  async function resolveTrackStreamUrl(track) {
    if (!track || !track.title) return null;
    const cacheKey = `${(track.artist || '').toLowerCase()}::${track.title.toLowerCase()}`;
    if (resolvedStreamCache.has(cacheKey)) return resolvedStreamCache.get(cacheKey);
    const port = getServerPort();
    if (!port) return null;

    try {
      const q = encodeURIComponent(track.searchQuery || `${primaryArtistOf(track.artist)} - ${track.title}`);
      const url = `http://127.0.0.1:${port}/api/stream-info?url=${encodeURIComponent(track.url || '')}&id=${encodeURIComponent(track.id || '')}&platform=${encodeURIComponent(track.platform || 'ytmusic')}&title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist || '')}&duration=${encodeURIComponent(track.duration || 0)}&quality=medium&q=${q}`;
      const res = await fetch(url);
      const json = await res.json();
      if (json && json.success && json.streamUrl) {
        const rawUrl = String(json.streamUrl);
        const isHls = Boolean(json.isHls || rawUrl.includes('.m3u8'));
        let finalUrl = rawUrl;
        if (!isHls && /^https?:\/\//i.test(rawUrl) && !rawUrl.includes('127.0.0.1')) {
          finalUrl = `http://127.0.0.1:${port}/api/audio-proxy?url=${encodeURIComponent(rawUrl)}`;
        }
        const entry = { url: finalUrl, rawUrl, isHls };
        resolvedStreamCache.set(cacheKey, entry);
        return entry;
      }
    } catch (_) {}
    return null;
  }

  function chapterForSlide(slideIdx) {
    // 1-4 (indices 0..3): Top Artist's popular track
    if (slideIdx <= 3) return 1;
    // 5-6 (indices 4..5): Track on Eternal Repeat
    if (slideIdx <= 5) return 2;
    // 7-12 (indices 6..11): Album of the Year popular track
    return 3;
  }

  function destroyRwHls() {
    if (rwHlsInstance) {
      try { rwHlsInstance.destroy(); } catch (_) {}
      rwHlsInstance = null;
    }
  }

  async function playChapterTrack(chapterNum) {
    if (!isOpen || !data || !data.chapterTracks) return;
    if (chapterNum === currentChapter && musicEl && (musicEl.src || rwHlsInstance) && !musicEl.paused) return;
    currentChapter = chapterNum;
    const gen = ++chapterLoadGen;
    const track = data.chapterTracks[chapterNum] || data.chapterTracks[2];
    if (!track) return;

    initAudioEngine();
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    updateNowPlayingHud(track, true);

    const streamInfo = await resolveTrackStreamUrl(track);
    if (!isOpen || gen !== chapterLoadGen) return;
    if (!streamInfo || !streamInfo.url || !musicEl) {
      updateNowPlayingHud(track, false);
      return;
    }

    // Smooth fade-out before swap
    if (audioCtx && musicGain) {
      const now = audioCtx.currentTime;
      musicGain.gain.cancelScheduledValues(now);
      musicGain.gain.setTargetAtTime(0.001, now, 0.06);
    }

    await new Promise(r => setTimeout(r, 110));
    if (!isOpen || gen !== chapterLoadGen) return;

    destroyRwHls();
    musicEl.onloadedmetadata = null;

    if (streamInfo.isHls && window.Hls && window.Hls.isSupported()) {
      rwHlsInstance = new window.Hls({
        enableWorker: true,
        lowLatencyMode: false,
        maxBufferLength: 30,
        maxMaxBufferLength: 60
      });
      rwHlsInstance.on(window.Hls.Events.ERROR, (_, errData) => {
        if (errData && errData.fatal && rwHlsInstance) {
          if (errData.type === window.Hls.ErrorTypes.NETWORK_ERROR) rwHlsInstance.startLoad();
          else if (errData.type === window.Hls.ErrorTypes.MEDIA_ERROR) rwHlsInstance.recoverMediaError();
        }
      });
      rwHlsInstance.loadSource(streamInfo.url);
      rwHlsInstance.attachMedia(musicEl);
      rwHlsInstance.on(window.Hls.Events.MANIFEST_PARSED, () => {
        if (!isOpen || gen !== chapterLoadGen) return;
        applyFXToRealAudio(activeFX);
        musicEl.play().catch(() => {});
      });
    } else {
      musicEl.src = streamInfo.url;
      applyFXToRealAudio(activeFX);
      try {
        await musicEl.play();
      } catch (_) {}
    }

    if (audioCtx && musicGain) {
      const now = audioCtx.currentTime;
      musicGain.gain.cancelScheduledValues(now);
      musicGain.gain.setTargetAtTime(isAudioOn ? 0.62 : 0.0001, now, 0.2);
    }
    if (!musicSrcNode && musicEl) {
      musicEl.volume = isAudioOn ? 0.62 : 0;
    }
    updateNowPlayingHud(track, false);
  }

  function applyFXToRealAudio(mode) {
    if (!musicEl) return;
    const rate = mode === 'slowed' ? 0.84 : mode === 'nightcore' ? 1.22 : 1.0;
    try {
      musicEl.playbackRate = rate;
      if ('preservesPitch' in musicEl) musicEl.preservesPitch = (mode === 'normal' || mode === '8d');
      if ('webkitPreservesPitch' in musicEl) musicEl.webkitPreservesPitch = (mode === 'normal' || mode === '8d');
    } catch (_) {}
    if (audioCtx && mainFilter && delayFeedback) {
      const now = audioCtx.currentTime;
      const cutoff = mode === 'slowed' ? 2500 : mode === 'nightcore' ? 22050 : 22050;
      const fb = mode === 'slowed' ? 0.42 : mode === '8d' ? 0.22 : 0.0;
      const wet = mode === 'slowed' ? 0.36 : mode === '8d' ? 0.18 : 0.0;
      mainFilter.frequency.setTargetAtTime(cutoff, now, 0.2);
      delayFeedback.gain.setTargetAtTime(fb, now, 0.2);
      if (delayWetGain) delayWetGain.gain.setTargetAtTime(wet, now, 0.18);
      if (mode !== '8d' && pannerNode) pannerNode.pan.setTargetAtTime(0, now, 0.18);
    }
  }

  function toggleAudio(forceState) {
    initAudioEngine();
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    isAudioOn = typeof forceState === 'boolean' ? forceState : !isAudioOn;

    if (audioCtx && musicGain && sfxGain) {
      const now = audioCtx.currentTime;
      musicGain.gain.cancelScheduledValues(now);
      musicGain.gain.setTargetAtTime(isAudioOn ? 0.55 : 0.0001, now, 0.15);
      sfxGain.gain.setTargetAtTime(isAudioOn ? 0.4 : 0.0001, now, 0.1);
    }
    if (musicEl) {
      if (isAudioOn && musicEl.src && musicEl.paused) musicEl.play().catch(() => {});
    }

    const icon = isAudioOn ? '🔊' : '🔇';
    const b1 = document.getElementById('rw-stage-audio-btn');
    const b2 = document.getElementById('rw-hud-audio-icon');
    if (b1) b1.textContent = icon;
    if (b2) b2.textContent = icon;
    updateNowPlayingHud(data?.chapterTracks?.[currentChapter], false);
  }

  function playSFX(type, freq = 523.25) {
    if (!isAudioOn || !audioCtx || audioCtx.state !== 'running' || !sfxGain) return;
    try {
      const now = audioCtx.currentTime;
      if (type === 'boom') {
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(115 + Math.random() * 45, now);
        osc.frequency.exponentialRampToValueAtTime(28, now + 0.38);
        g.gain.setValueAtTime(0.24, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
        osc.connect(g); g.connect(sfxGain);
        osc.start(now); osc.stop(now + 0.44);

        const bufLen = Math.floor(audioCtx.sampleRate * 0.26);
        const buf = audioCtx.createBuffer(1, bufLen, audioCtx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < bufLen; i++) {
          ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.35)) * (Math.random() > 0.72 ? 1 : 0.15);
        }
        const noise = audioCtx.createBufferSource();
        noise.buffer = buf;
        const hp = audioCtx.createBiquadFilter();
        hp.type = 'highpass'; hp.frequency.value = 1800;
        const ng = audioCtx.createGain();
        ng.gain.setValueAtTime(0.14, now);
        ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
        noise.connect(hp); hp.connect(ng); ng.connect(sfxGain);
        noise.start(now);
        return;
      }

      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      if (type === 'chime') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.03, now + 0.22);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.08, now + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
        osc.connect(g); g.connect(sfxGain);
        osc.start(now); osc.stop(now + 0.38);
      } else if (type === 'scratch') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(160 + Math.random() * 140, now);
        osc.frequency.exponentialRampToValueAtTime(75, now + 0.06);
        g.gain.setValueAtTime(0.06, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
        osc.connect(g); g.connect(sfxGain);
        osc.start(now); osc.stop(now + 0.08);
      } else if (type === 'pop') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(420, now);
        osc.frequency.exponentialRampToValueAtTime(980, now + 0.14);
        g.gain.setValueAtTime(0.14, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
        osc.connect(g); g.connect(sfxGain);
        osc.start(now); osc.stop(now + 0.24);
      }
    } catch (_) {}
  }

  function showRwToast(msg) {
    const t = document.getElementById('rw-toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), 2400);
  }

  /* =========================================================================
     3. SPECTACULAR MULTI-STAGE COLORFUL FIREWORKS
     ========================================================================= */
  const FW_PALETTES = [
    ['#a855f7', '#22d3ee', '#f0abfc', '#ffffff'],
    ['#f43f5e', '#fbbf24', '#fb7185', '#fef08a'],
    ['#10b981', '#22d3ee', '#34d399', '#a5f3fc'],
    ['#ec4899', '#8b5cf6', '#38bdf8', '#fde047'],
    ['#fb923c', '#f43f5e', '#c084fc', '#ffffff'],
    ['#38bdf8', '#818cf8', '#f472b6', '#67e8f9']
  ];

  function spawnSparks(x, y, count = 16, color = '#a855f7') {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.2 + Math.random() * 5.2;
      sparks.push({
        x, y, px: x, py: y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 1.5,
        color, size: 2.2 + Math.random() * 2.4, life: 1, decay: 0.022 + Math.random() * 0.015,
        gravity: 0.1, drag: 0.96, twinkle: Math.random() > 0.5
      });
    }
  }

  function explodeFirework(x, y, palette, style) {
    const pal = palette || FW_PALETTES[Math.floor(Math.random() * FW_PALETTES.length)];
    const kind = style || ['chrysanthemum', 'doubleRing', 'willow', 'starburst'][Math.floor(Math.random() * 4)];
    playSFX('boom');

    sparks.push({ x, y, px: x, py: y, vx: 0, vy: 0, color: pal[0], size: 42, life: 0.7, decay: 0.08, gravity: 0, drag: 1, isFlash: true });

    if (kind === 'doubleRing') {
      for (let i = 0; i < 48; i++) {
        const ang = (i / 48) * Math.PI * 2, spd = 6.2 + Math.random() * 1.4;
        sparks.push({ x, y, px: x, py: y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, color: pal[i % 2], size: 2.8, life: 1, decay: 0.013, gravity: 0.06, drag: 0.965, twinkle: true });
      }
      for (let i = 0; i < 28; i++) {
        const ang = (i / 28) * Math.PI * 2, spd = 3.2 + Math.random() * 0.9;
        sparks.push({ x, y, px: x, py: y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, color: pal[2] || '#fff', size: 2.3, life: 1, decay: 0.016, gravity: 0.05, drag: 0.96, twinkle: false });
      }
    } else if (kind === 'willow') {
      for (let i = 0; i < 64; i++) {
        const ang = Math.random() * Math.PI * 2, spd = 1.8 + Math.random() * 6.5;
        sparks.push({ x, y, px: x, py: y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 1.2, color: pal[i % pal.length], size: 2.4, life: 1, decay: 0.009 + Math.random() * 0.006, gravity: 0.13, drag: 0.975, twinkle: true });
      }
    } else if (kind === 'starburst') {
      for (let i = 0; i < 60; i++) {
        const ang = (i / 60) * Math.PI * 2, starMod = 0.55 + 0.55 * Math.abs(Math.cos(ang * 3)), spd = (4.0 + Math.random() * 1.4) * starMod * 1.45;
        sparks.push({ x, y, px: x, py: y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, color: pal[i % pal.length], size: 3.0, life: 1, decay: 0.012 + Math.random() * 0.006, gravity: 0.07, drag: 0.962, twinkle: true });
      }
    } else {
      for (let i = 0; i < 72; i++) {
        const ang = Math.random() * Math.PI * 2, spd = 2.0 + Math.random() * 6.8;
        sparks.push({ x, y, px: x, py: y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, color: pal[i % pal.length], size: 2.2 + Math.random() * 1.8, life: 1, decay: 0.011 + Math.random() * 0.008, gravity: 0.08, drag: 0.964, twinkle: Math.random() > 0.35 });
      }
    }
  }

  function launchRocket(txR, tyR, palette, style) {
    const w = window.innerWidth, h = window.innerHeight;
    const sx = w * (0.15 + Math.random() * 0.7), tx = w * (txR ?? (0.14 + Math.random() * 0.72)), ty = h * (tyR ?? (0.14 + Math.random() * 0.34));
    const f = 26 + Math.floor(Math.random() * 12);
    rockets.push({ x: sx, y: h + 10, px: sx, py: h + 10, vx: (tx - sx) / f, vy: (ty - (h + 10)) / f, targetY: ty, palette: palette || FW_PALETTES[Math.floor(Math.random() * FW_PALETTES.length)], style });
  }

  function spawnConfettiBurst(count = 75) {
    const colors = ['#a855f7', '#f43f5e', '#22d3ee', '#fbbf24', '#34d399', '#ec4899', '#ffffff'];
    const w = window.innerWidth, h = window.innerHeight;
    for (let i = 0; i < count; i++) {
      const L = i % 2 === 0;
      confetti.push({
        x: L ? w * (0.12 + Math.random() * 0.25) : w * (0.63 + Math.random() * 0.25), y: h * 0.9,
        vx: (L ? 1 : -1) * (3 + Math.random() * 7) + (Math.random() - 0.5) * 4, vy: -(11 + Math.random() * 13),
        w: 6 + Math.random() * 6, h: 3.5 + Math.random() * 4, rot: Math.random() * Math.PI * 2, vRot: (Math.random() - 0.5) * 0.24,
        color: colors[i % colors.length], life: 1, decay: 0.0075 + Math.random() * 0.004, gravity: 0.22
      });
    }
  }

  function fireGrandFireworks(mini = false) {
    if (mini) {
      launchRocket(0.28, 0.24, FW_PALETTES[0], 'doubleRing');
      launchRocket(0.72, 0.22, FW_PALETTES[1], 'chrysanthemum');
      spawnConfettiBurst(50);
      playSFX('pop');
      return;
    }
    const waves = [
      { t: 0,    x: 0.22, y: 0.24, p: FW_PALETTES[0], s: 'chrysanthemum' },
      { t: 140,  x: 0.78, y: 0.22, p: FW_PALETTES[1], s: 'doubleRing' },
      { t: 320,  x: 0.50, y: 0.16, p: FW_PALETTES[3], s: 'starburst' },
      { t: 620,  x: 0.30, y: 0.30, p: FW_PALETTES[2], s: 'willow' },
      { t: 820,  x: 0.70, y: 0.28, p: FW_PALETTES[4], s: 'chrysanthemum' },
      { t: 1120, x: 0.18, y: 0.20, p: FW_PALETTES[5], s: 'doubleRing' },
      { t: 1260, x: 0.82, y: 0.20, p: FW_PALETTES[1], s: 'starburst' },
      { t: 1520, x: 0.42, y: 0.18, p: FW_PALETTES[3], s: 'willow' },
      { t: 1680, x: 0.58, y: 0.18, p: FW_PALETTES[0], s: 'chrysanthemum' }
    ];
    spawnConfettiBurst(110);
    playSFX('pop');
    waves.forEach(w => {
      fireworkTimers.push(setTimeout(() => { if (isOpen) launchRocket(w.x, w.y, w.p, w.s); }, w.t));
    });
  }

  function clearFireworkTimers() {
    fireworkTimers.forEach(id => clearTimeout(id));
    fireworkTimers = [];
  }

  function buildRadarPoints(dna, fxMode = 'normal') {
    const cx = 110, cy = 104, rMax = 80;
    const mods = {
      normal:    [1, 1, 1, 1, 1, 1],
      slowed:    [0.74, 1.08, 1.12, 1.12, 0.68, 0.96],
      nightcore: [1.14, 0.96, 0.88, 0.76, 1.16, 1.04],
      '8d':      [0.98, 1.1, 1.06, 1.02, 0.95, 1.12]
    }[fxMode] || [1, 1, 1, 1, 1, 1];
    const vals = [dna.energy, dna.night, dna.bass, dna.melancholy, dna.speed, dna.underground].map((v, i) => Math.max(0.28, Math.min(1, v * mods[i])));
    return vals.map((v, i) => {
      const ang = ((i * 60 - 90) * Math.PI) / 180;
      return `${(cx + Math.cos(ang) * rMax * v).toFixed(1)},${(cy + Math.sin(ang) * rMax * v).toFixed(1)}`;
    }).join(' ');
  }

  /* =========================================================================
     4. OVERLAY HTML BUILDER (with Rich Collector's Final Card & DNA Breakdown)
     ========================================================================= */
  function ensureOverlayDom() {
    if (overlayEl) return overlayEl;
    overlayEl = document.createElement('div');
    overlayEl.id = 'noctra-rewind-overlay';
    document.body.appendChild(overlayEl);
    return overlayEl;
  }

  function renderOverlayContent() {
    const d = data;
    const radarPts = buildRadarPoints(d.dna, activeFX);

    const albCover = d.topAlbum.cover
      ? `<img src="${esc(d.topAlbum.cover)}" style="width:68px;height:68px;border-radius:16px;object-fit:cover;border:1px solid rgba(251,191,36,0.45);flex-shrink:0;" onerror="this.style.display='none'">`
      : `<div style="width:68px;height:68px;border-radius:16px;flex-shrink:0;border:1px solid rgba(251,191,36,0.45);display:flex;align-items:center;justify-content:center;font-size:28px;background:radial-gradient(circle at 70% 25%, #fbbf24, #7c3aed 55%, #090512);">🏰</div>`;

    const trCover = d.topTrack.cover
      ? `<img src="${esc(d.topTrack.cover)}" style="width:64px;height:64px;border-radius:16px;object-fit:cover;border:1px solid rgba(255,255,255,0.24);flex-shrink:0;" onerror="this.style.display='none'">`
      : `<div style="width:64px;height:64px;border-radius:16px;flex-shrink:0;border:1px solid rgba(255,255,255,0.25);display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#f43f5e,#8b5cf6 58%,#0f172a);"><svg width="26" height="26" fill="#fff" viewBox="0 0 24 24"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg></div>`;

    const vinylCenter = d.topArtist.avatar
      ? `<img src="${esc(d.topArtist.avatar)}" alt="" onerror="this.style.display='none'"><div class="rw-vinyl-spindle"></div>`
      : `<div style="width:100%;height:100%;border-radius:50%;background:#090614;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;border:1px solid rgba(255,255,255,0.25);"><span class="rw-display" style="font-size:9px;font-weight:800;color:#fde68a;max-width:68px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(d.topArtist.name)}</span><div style="width:12px;height:12px;border-radius:50%;background:#fff;margin-top:4px;"></div></div>`;

    const topAlbumTracksHtml = (d.topAlbum.topTracks && d.topAlbum.topTracks.length ? d.topAlbum.topTracks : [{ title: d.topTrack.title, plays: d.topTrackPlays }])
      .slice(0, 3)
      .map((tr, i) => `
        <div style="border-radius:12px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.1);padding:7px 11px;font-size:12px;color:#fff;display:flex;justify-content:space-between;gap:8px;">
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${i + 1}. ${esc(tr.title)}</span>
          <span class="rw-mono" style="color:${i === 0 ? '#fde68a' : i === 1 ? '#c4b5fd' : '#fda4af'};flex-shrink:0;">${fmtNum(tr.plays)}</span>
        </div>
      `).join('');

    const dnaChipsHtml = d.dnaDetails.map(m => `
      <div class="rw-dna-chip" title="${esc(m.why)}">
        <div class="rw-dna-chip-top">
          <span>${esc(m.label)}</span>
          <span class="rw-mono" style="color:#c4b5fd;">${m.pct}%</span>
        </div>
        <div class="rw-dna-chip-desc">${esc(m.why)}</div>
      </div>
    `).join('');

    const holoArtistsHtml = d.top5Artists.slice(0, 5).map((a, i) => `
      <div class="rw-holo-mini-item">
        <span class="rw-mono" style="color:${i === 0 ? '#c4b5fd' : 'rgba(255,255,255,0.45)'};width:12px;flex-shrink:0;">${i + 1}</span>
        ${a.avatar ? `<img class="is-round" src="${esc(a.avatar)}" alt="" onerror="this.style.display='none'">` : ''}
        <span class="name">${esc(a.name)}</span>
      </div>
    `).join('');

    const holoAlbumsHtml = d.top5Albums.slice(0, 3).map((alb, i) => `
      <div class="rw-holo-mini-item">
        <span class="rw-mono" style="color:${i === 0 ? '#fbbf24' : 'rgba(255,255,255,0.45)'};width:12px;flex-shrink:0;">${i + 1}</span>
        ${alb.cover ? `<img class="is-sq" src="${esc(alb.cover)}" alt="" onerror="this.style.display='none'">` : ''}
        <span class="name">${esc(alb.title)}</span>
      </div>
    `).join('');

    const fallbackArtImg = (src, cls = '', emoji = '🎵') => src
      ? `<img class="${cls}" src="${esc(src)}" alt="" onerror="this.style.display='none'">`
      : `<div style="width:56px;height:56px;border-radius:${cls.includes('avatar') ? '50%' : '11px'};background:rgba(255,255,255,0.1);display:flex;align-items:center;justify-content:center;font-size:22px;">${emoji}</div>`;

    overlayEl.innerHTML = `
      <canvas id="rw-bg-canvas"></canvas>
      <canvas id="rw-fx-canvas"></canvas>
      <div id="rw-warp-flash"></div>
      <div class="rw-film-grain"></div>

      <!-- Top Floating HUD Bar (clean — automatic responsive stage + live soundtrack indicator) -->
      <div class="rw-hud-bar rw-pill">
        <div class="rw-hud-brand">
          <span class="rw-hud-dot"></span>
          <span class="rw-display rw-hud-title">NOCTRA REWIND ${d.year}</span>
        </div>
        <div class="rw-now-playing-pill" id="rw-np-pill" title="Текущий саундтрек слайда">
          <span class="rw-np-bars"><i></i><i></i><i></i></span>
          <span class="rw-np-text rw-mono" id="rw-np-text">Загрузка трека…</span>
        </div>
        <div class="rw-hud-controls">
          <button type="button" id="rw-hud-audio-btn" class="rw-hud-btn"><span id="rw-hud-audio-icon">🔊</span><span>Звук</span></button>
          <button type="button" id="rw-hud-auto-btn" class="rw-hud-btn"><span id="rw-hud-auto-icon">▶</span><span>Авто</span></button>
          <button type="button" id="rw-hud-close-btn" class="rw-hud-btn rw-hud-close" title="Закрыть (Esc)">✕ Закрыть</button>
        </div>
      </div>

      <!-- Side Nav Arrows -->
      <button type="button" class="rw-nav-arrow rw-pill rw-nav-prev" id="rw-nav-prev" title="Назад (←)">
        <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7"/></svg>
      </button>
      <button type="button" class="rw-nav-arrow rw-pill rw-nav-next" id="rw-nav-next" title="Вперёд (→)">
        <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg>
      </button>

      <!-- MAIN STORY STAGE (12 SLIDES — auto responsive!) -->
      <main id="rw-story-stage">
        <div class="rw-stage-top">
          <div class="rw-progress-bars" id="rw-progress-bars"></div>
          <div class="rw-stage-meta">
            <div class="rw-stage-brand">
              <div class="rw-stage-moon">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.389 5.389 0 0 1-4.4 2.26 5.403 5.403 0 0 1-3.14-9.8c-.44-.06-.9-.1-1.36-.1z"/></svg>
              </div>
              <span class="rw-display" style="font-size:10px;font-weight:700;letter-spacing:0.1em;color:rgba(255,255,255,0.92);">NOCTRA ${d.year}</span>
              <span id="rw-slide-counter" class="rw-mono" style="font-size:10px;color:rgba(255,255,255,0.55);">01 / ${TOTAL_SLIDES}</span>
            </div>
            <div class="rw-stage-mini-actions">
              <button type="button" id="rw-stage-auto-btn" class="rw-mini-circle-btn" title="Автоперелистывание">▶</button>
              <button type="button" id="rw-stage-audio-btn" class="rw-mini-circle-btn" title="Звук">🔊</button>
              <button type="button" id="rw-stage-close-btn" class="rw-mini-circle-btn" title="Закрыть">✕</button>
            </div>
          </div>
        </div>

        <!-- SLIDE 1: INTRO -->
        <section class="rw-slide active" data-slide="0">
          <div class="rw-slide-body" style="align-items:center;text-align:center;padding-top:78px;padding-bottom:30px;">
            <div class="rw-reveal rw-d1 rw-pill" style="display:inline-flex;align-items:center;gap:8px;padding:6px 14px;border-radius:999px;font-size:11px;color:#ddd6fe;">
              <span style="width:7px;height:7px;border-radius:50%;background:#22d3ee;box-shadow:0 0 8px #22d3ee;"></span>
              <span class="rw-mono">ULTIMATE EDITION • ${esc(d.userName)}</span>
            </div>

            <div style="display:flex;flex-direction:column;align-items:center;margin:auto 0;">
              <div class="rw-reveal rw-d2 rw-card" style="width:96px;height:96px;border-radius:28px;display:flex;align-items:center;justify-content:center;position:relative;margin-bottom:20px;">
                <svg width="52" height="52" viewBox="0 0 48 48" fill="none" style="filter:drop-shadow(0 0 18px rgba(139,92,246,0.95));">
                  <path d="M26 8C17.16 8 10 15.16 10 24C10 32.84 17.16 40 26 40C31.2 40 35.82 37.51 38.73 33.66C36.88 34.33 34.89 34.7 32.8 34.7C23.52 34.7 16 27.18 16 17.9C16 14.12 17.25 10.63 19.36 7.83C21.45 7.94 23.7 8 26 8Z" fill="url(#rwLogoGrad)"/>
                  <rect x="27" y="19" width="2.8" height="10" rx="1.4" fill="#22d3ee"/>
                  <rect x="32.5" y="14" width="2.8" height="20" rx="1.4" fill="#f43f5e"/>
                  <rect x="38" y="20" width="2.8" height="8" rx="1.4" fill="#a78bfa"/>
                  <defs><linearGradient id="rwLogoGrad" x1="10" y1="8" x2="38" y2="40" gradientUnits="userSpaceOnUse"><stop stop-color="#e9d5ff"/><stop offset="0.5" stop-color="#8b5cf6"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs>
                </svg>
              </div>
              <p class="rw-reveal rw-d2 rw-display" style="margin:0;font-size:11px;letter-spacing:0.28em;color:#c4b5fd;text-transform:uppercase;">NOCTRA REWIND</p>
              <h1 class="rw-reveal rw-d3 rw-display rw-glitch-year">${d.year}</h1>
              <p class="rw-reveal rw-d4" style="margin:14px 0 0;font-size:13.5px;color:rgba(226,232,240,0.88);max-width:340px;line-height:1.5;">
                Твой реальный музыкальный год в Noctra под саундтрек из твоих главных треков.
              </p>
            </div>

            <div class="rw-reveal rw-d5" style="width:100%;max-width:310px;display:flex;flex-direction:column;gap:8px;">
              <button type="button" id="rw-btn-launch" class="rw-btn-primary rw-display">
                <span>Запустить Rewind</span>
                <svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6"/></svg>
              </button>
              <div class="rw-mono" style="font-size:10.5px;color:rgba(255,255,255,0.48);">12 слайдов • Реальные треки • Живые DSP-эффекты</div>
            </div>
          </div>
        </section>

        <!-- SLIDE 2: TIME IN SOUND + 12-MONTH EVOLUTION -->
        <section class="rw-slide" data-slide="1">
          <div class="rw-slide-body">
            <div class="rw-reveal rw-d1">
              <span class="rw-mono rw-kicker" style="color:#67e8f9;">02 • Время в звуке</span>
              <h2 class="rw-display rw-h2">Эволюция твоего ${d.year}</h2>
            </div>

            <div class="rw-reveal rw-d2 rw-card rw-odometer-card">
              <div class="rw-display rw-odometer-num"><span id="rw-counter-minutes">0</span></div>
              <div class="rw-display" style="font-size:10.5px;letter-spacing:0.2em;text-transform:uppercase;color:#c4b5fd;margin-top:4px;">${esc(d.totalTimeUnitLabel)}</div>
              <div class="rw-chip-row rw-mono">
                <span class="rw-chip">${esc(d.daysNonStop)} дн. нон-стоп</span>
                <span class="rw-chip rw-chip-cyan">Топ ${esc(d.topPct)} слушателей</span>
                <span class="rw-chip">${fmtNum(d.uniqueArtistsCount)} артистов</span>
              </div>
            </div>

            <div class="rw-reveal rw-d3 rw-card rw-month-chart-card rw-interactive">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span class="rw-mono" style="font-size:10.5px;text-transform:uppercase;color:rgba(255,255,255,0.6);">Эра месяца (нажми на столбик)</span>
                <span id="rw-month-mins-badge" class="rw-mono" style="font-size:11px;font-weight:700;color:#c4b5fd;"></span>
              </div>
              <div id="rw-month-bars" class="rw-month-bars"></div>
              <div class="rw-month-era-box">
                <div style="min-width:0;">
                  <div id="rw-month-era-title" class="rw-display" style="font-size:12.5px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>
                  <div id="rw-month-era-desc" style="font-size:11px;color:rgba(255,255,255,0.66);margin-top:2px;"></div>
                </div>
                <span id="rw-month-era-emoji" style="font-size:22px;"></span>
              </div>
            </div>
          </div>
        </section>

        <!-- SLIDE 3: AUDIO DNA (TRANSPARENT FORMULA!) + LIVE DSP FX ON REAL SONG -->
        <section class="rw-slide" data-slide="2">
          <div class="rw-slide-body">
            <div class="rw-reveal rw-d1">
              <span class="rw-mono rw-kicker" style="color:#c4b5fd;">03 • Лаборатория Noctra Audio</span>
              <h2 class="rw-display rw-h2">Твоя музыкальная ДНК</h2>
              <p class="rw-sub">Рассчитано по времени прослушиваний, длительности треков, повторам, скипам и разнообразию артистов</p>
            </div>

            <div class="rw-desktop-2col">
              <div class="rw-reveal rw-d2" style="display:flex;flex-direction:column;align-items:center;gap:10px;">
                <svg viewBox="0 0 220 205" style="width:215px;height:195px;overflow:visible;">
                  <defs>
                    <linearGradient id="rwRadarFill" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stop-color="#8b5cf6" stop-opacity="0.65"/>
                      <stop offset="50%" stop-color="#f43f5e" stop-opacity="0.5"/>
                      <stop offset="100%" stop-color="#22d3ee" stop-opacity="0.62"/>
                    </linearGradient>
                  </defs>
                  <polygon points="110,24 179,64 179,144 110,184 41,144 41,64" fill="none" stroke="rgba(255,255,255,0.13)" stroke-width="1"/>
                  <polygon points="110,51 156,77 156,131 110,157 64,131 64,77" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="1"/>
                  <polygon points="110,77 133,91 133,117 110,131 87,117 87,91" fill="none" stroke="rgba(255,255,255,0.07)" stroke-width="1"/>
                  <polygon id="rw-radar-poly" points="${radarPts}" fill="url(#rwRadarFill)" stroke="#e9d5ff" stroke-width="2" style="transition:all 0.55s cubic-bezier(0.22,1,0.36,1);filter:drop-shadow(0 0 12px rgba(139,92,246,0.72));"/>
                  <text x="110" y="13" text-anchor="middle" fill="#e2e8f0" font-size="9.5" font-family="JetBrains Mono, monospace">Энергия</text>
                  <text x="187" y="63" text-anchor="start" fill="#c4b5fd" font-size="9.5" font-family="JetBrains Mono, monospace">Ночь</text>
                  <text x="187" y="150" text-anchor="start" fill="#fda4af" font-size="9.5" font-family="JetBrains Mono, monospace">Бас/FX</text>
                  <text x="110" y="200" text-anchor="middle" fill="#67e8f9" font-size="9.5" font-family="JetBrains Mono, monospace">Репиты</text>
                  <text x="33" y="150" text-anchor="end" fill="#fde68a" font-size="9.5" font-family="JetBrains Mono, monospace">Дослуш.</text>
                  <text x="33" y="63" text-anchor="end" fill="#e2e8f0" font-size="9.5" font-family="JetBrains Mono, monospace">Артисты</text>
                </svg>
              </div>

              <div style="display:flex;flex-direction:column;gap:10px;">
                <div class="rw-reveal rw-d3 rw-dna-metrics">${dnaChipsHtml}</div>
                <div class="rw-reveal rw-d4 rw-card rw-interactive" style="border-radius:20px;padding:12px 14px;display:flex;flex-direction:column;gap:8px;">
                  <div class="rw-mono" style="display:flex;justify-content:space-between;font-size:10px;text-transform:uppercase;color:rgba(255,255,255,0.6);">
                    <span>Живой тест DSP на текущем треке</span>
                    <span id="rw-fx-label" style="color:#67e8f9;font-weight:700;">Режим: Оригинал</span>
                  </div>
                  <div class="rw-fx-grid">
                    <button type="button" class="rw-fx-btn active" data-fx="normal">🎚️ Оригинал</button>
                    <button type="button" class="rw-fx-btn" data-fx="slowed">🌊 Slowed + Reverb</button>
                    <button type="button" class="rw-fx-btn" data-fx="nightcore">⚡ Nightcore</button>
                    <button type="button" class="rw-fx-btn" data-fx="8d">🎧 8D Audio</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- SLIDE 4: ARTIST OF THE YEAR — SCRATCHABLE VINYL -->
        <section class="rw-slide" data-slide="3">
          <div class="rw-slide-body" style="align-items:center;text-align:center;">
            <div class="rw-reveal rw-d1">
              <span class="rw-mono rw-kicker" style="color:#fcd34d;">04 • Артист года</span>
              <h2 class="rw-display rw-h2">Твой главный голос ${d.year}</h2>
            </div>

            <div class="rw-reveal rw-d2" style="display:flex;flex-direction:column;align-items:center;gap:10px;margin:auto 0;">
              <div id="rw-scratch-badge" class="rw-mono" style="padding:4px 12px;border-radius:999px;font-size:10px;text-transform:uppercase;background:rgba(245,158,11,0.2);border:1px solid rgba(251,191,36,0.42);color:#fde68a;">
                Покрути пластинку мышкой 💿
              </div>
              <div id="rw-vinyl-deck" class="rw-vinyl-deck rw-interactive">
                <div id="rw-vinyl-rotor" class="rw-vinyl-rotor">
                  <div class="rw-vinyl-sheen"></div>
                  <div class="rw-vinyl-label">${vinylCenter}</div>
                </div>
              </div>
            </div>

            <div class="rw-reveal rw-d3" style="width:100%;max-width:440px;display:flex;flex-direction:column;gap:10px;">
              <div style="display:inline-flex;align-items:center;justify-content:center;gap:8px;">
                <h3 class="rw-display" style="margin:0;font-size:26px;font-weight:900;color:#fff;">${esc(d.topArtist.name)}</h3>
                <span style="width:22px;height:22px;border-radius:50%;background:#8b5cf6;display:inline-flex;align-items:center;justify-content:center;box-shadow:0 0 14px rgba(139,92,246,0.9);">
                  <svg width="13" height="13" fill="none" stroke="#fff" stroke-width="3" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>
                </span>
              </div>
              <div class="rw-stat-grid-3">
                <div class="rw-card rw-stat-mini">
                  <div class="rw-display" style="font-size:13.5px;font-weight:800;color:#fcd34d;">#1</div>
                  <div style="font-size:10px;color:rgba(255,255,255,0.6);margin-top:2px;">верный фан</div>
                </div>
                <div class="rw-card rw-stat-mini">
                  <div class="rw-display" style="font-size:13.5px;font-weight:800;color:#fff;">${fmtNum(d.topArtist.minsNum)}</div>
                  <div style="font-size:10px;color:rgba(255,255,255,0.6);margin-top:2px;">минут вместе</div>
                </div>
                <div class="rw-card rw-stat-mini">
                  <div class="rw-display" style="font-size:13.5px;font-weight:800;color:#c4b5fd;">${fmtNum(d.topArtist.uniqueTracks || 1)}</div>
                  <div style="font-size:10px;color:rgba(255,255,255,0.6);margin-top:2px;">разных треков</div>
                </div>
              </div>
              <button type="button" id="rw-btn-open-top-artist" class="rw-pill" style="align-self:center;padding:7px 16px;border-radius:999px;font-size:11.5px;font-weight:600;color:#e9d5ff;cursor:pointer;">
                Открыть профиль в Noctra →
              </button>
            </div>
          </div>
        </section>

        <!-- SLIDE 5: TOP TRACK + PLUCKABLE WAVEFORM -->
        <section class="rw-slide" data-slide="4">
          <div class="rw-slide-body">
            <div class="rw-reveal rw-d1">
              <span class="rw-mono rw-kicker" style="color:#fda4af;">05 • Главный трек года</span>
              <h2 class="rw-display rw-h2">Трек на вечном репите</h2>
            </div>

            <div class="rw-reveal rw-d2 rw-card" style="border-radius:26px;padding:18px;display:flex;flex-direction:column;gap:14px;">
              <div style="display:flex;align-items:center;gap:14px;">
                ${trCover}
                <div style="min-width:0;flex:1;">
                  <div class="rw-display" style="font-size:17px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(d.topTrack.title)}</div>
                  <div style="font-size:12.5px;color:#fecdd3;font-weight:600;margin-top:2px;">${esc(d.topTrack.artist)}</div>
                  <div class="rw-mono" style="font-size:10.5px;color:rgba(255,255,255,0.58);margin-top:3px;">${d.topTrack.album ? esc(d.topTrack.album) + ' • ' : ''}${formatPlaysRu(d.topTrackPlays)}</div>
                </div>
                <button type="button" id="rw-btn-play-top-track" class="rw-pill" style="width:42px;height:42px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;cursor:pointer;flex-shrink:0;" title="Включить в основном плеере">
                  <svg width="18" height="18" fill="currentColor" viewBox="0 0 24 24" style="margin-left:2px;"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                </button>
              </div>
              <div class="rw-interactive" style="display:flex;flex-direction:column;gap:6px;">
                <div id="rw-track-waveform" class="rw-waveform"></div>
                <div class="rw-mono" style="display:flex;justify-content:space-between;font-size:10px;color:rgba(255,255,255,0.55);">
                  <span id="rw-wave-cur">00:42</span>
                  <span style="color:#fda4af;">Нажми по волне ✨</span>
                  <span>${fmtDurClock(d.topTrack.duration || 180)}</span>
                </div>
              </div>
            </div>

            <div class="rw-reveal rw-d3" style="display:flex;flex-direction:column;gap:10px;">
              <div class="rw-pill" style="border-radius:16px;padding:11px 16px;display:flex;justify-content:space-between;align-items:center;">
                <span style="font-size:12px;color:rgba(255,255,255,0.82);">Макс. серия повторов</span>
                <span class="rw-display" style="font-size:12px;font-weight:800;color:#fda4af;">${d.maxRepeatRun} раз подряд</span>
              </div>
              <div class="rw-card" style="border-radius:16px;padding:12px 15px;">
                <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:7px;">
                  <span style="color:rgba(255,255,255,0.85);font-weight:600;">Уровень одержимости</span>
                  <span class="rw-mono" style="color:#fda4af;font-weight:700;">${d.obsessionPct}%</span>
                </div>
                <div style="height:9px;border-radius:999px;background:rgba(255,255,255,0.1);overflow:hidden;">
                  <div style="height:100%;width:${d.obsessionPct}%;border-radius:999px;background:linear-gradient(90deg,#8b5cf6,#f43f5e,#fbbf24);"></div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- SLIDE 6: TOP 5 ARTISTS -->
        <section class="rw-slide" data-slide="5">
          <div class="rw-slide-body">
            <div class="rw-reveal rw-d1">
              <span class="rw-mono rw-kicker" style="color:#c4b5fd;">06 • Топ-5 исполнителей</span>
              <h2 class="rw-display rw-h2">Твоя главная пятёрка</h2>
              <p class="rw-sub">Нажми на артиста — сменится аура и прозвучит его аккорд</p>
            </div>
            <div id="rw-top5-artists-list" class="rw-rank-list rw-interactive"></div>
            <div id="rw-top5-artist-badge" class="rw-reveal rw-d6 rw-pill" style="border-radius:16px;padding:10px 14px;text-align:center;font-size:12px;color:#ddd6fe;font-weight:600;">
              ${esc(d.topArtist.badge)}
            </div>
          </div>
        </section>

        <!-- SLIDE 7: ALBUM OF THE YEAR — SCRATCH-OFF HOLOGRAPHIC FOIL -->
        <section class="rw-slide" data-slide="6">
          <div class="rw-slide-body" style="align-items:center;text-align:center;">
            <div class="rw-reveal rw-d1">
              <span class="rw-mono rw-kicker" style="color:#f0abfc;">07 • Главный альбом года</span>
              <h2 class="rw-display rw-h2">Сотри защитный слой!</h2>
            </div>

            <div class="rw-reveal rw-d2 rw-scratch-wrap rw-interactive" id="rw-scratch-wrapper">
              <div class="rw-scratch-under" style="text-align:left;">
                <div style="display:flex;align-items:center;gap:12px;">
                  ${albCover}
                  <div style="min-width:0;">
                    <div class="rw-mono" style="font-size:10px;text-transform:uppercase;color:#fcd34d;">АЛЬБОМ #1 • ${esc(d.topAlbum.year || d.year)}</div>
                    <div class="rw-display" style="font-size:18px;font-weight:900;color:#fff;line-height:1.15;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(d.topAlbum.title)}</div>
                    <div style="font-size:12px;color:#ddd6fe;font-weight:600;margin-top:2px;">${esc(d.topAlbum.artist)}</div>
                  </div>
                </div>
                <div style="display:flex;flex-direction:column;gap:6px;">
                  <div class="rw-mono" style="font-size:10px;text-transform:uppercase;color:rgba(255,255,255,0.52);">Топ-треки альбома</div>
                  ${topAlbumTracksHtml}
                </div>
                <div class="rw-mono" style="text-align:center;font-size:10.5px;color:#6ee7b7;">
                  ✨ Открыт! ${esc(d.topAlbum.mins)} прослушивания
                </div>
              </div>
              <canvas id="rw-scratch-canvas"></canvas>
            </div>

            <div class="rw-reveal rw-d3" style="display:flex;gap:10px;justify-content:center;">
              <button type="button" id="rw-btn-scratch-instant" class="rw-pill" style="padding:8px 18px;border-radius:999px;font-size:12px;font-weight:600;color:#fff;cursor:pointer;">Стереть сразу ✨</button>
            </div>
          </div>
        </section>

        <!-- SLIDE 8: TOP 5 ALBUMS RANKING (#1 - #5) -->
        <section class="rw-slide" data-slide="7">
          <div class="rw-slide-body">
            <div class="rw-reveal rw-d1" style="display:flex;align-items:flex-end;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <div>
                <span class="rw-mono rw-kicker" style="color:#fcd34d;">08 • Рейтинг альбомов</span>
                <h2 class="rw-display rw-h2">Топ-5 альбомов ${d.year}</h2>
                <p class="rw-sub">Твои главные релизы по местам — нажми для ауры или открой в плеере</p>
              </div>
              <button type="button" id="rw-btn-open-selected-album" class="rw-pill" style="padding:7px 14px;border-radius:999px;font-size:11px;font-weight:700;color:#fde68a;cursor:pointer;">
                Открыть альбом →
              </button>
            </div>
            <div id="rw-top5-albums-list" class="rw-rank-list rw-interactive"></div>
            <div id="rw-top5-album-badge" class="rw-reveal rw-d6 rw-pill" style="border-radius:16px;padding:10px 14px;text-align:center;font-size:12px;color:#fde68a;font-weight:600;">
              ${esc(d.topAlbum.badge || `👑 «${d.topAlbum.title}» — Альбом года`)}
            </div>
          </div>
        </section>

        <!-- SLIDE 9: 24-HOUR CIRCADIAN CLOCK -->
        <section class="rw-slide" data-slide="8">
          <div class="rw-slide-body" style="align-items:center;text-align:center;">
            <div class="rw-reveal rw-d1">
              <span class="rw-mono rw-kicker" style="color:#a5b4fc;">09 • Циркадный ритм</span>
              <h2 class="rw-display rw-h2">${esc(d.circadianTitle)}</h2>
            </div>

            <div class="rw-reveal rw-d2 rw-interactive" style="position:relative;width:236px;height:236px;display:flex;align-items:center;justify-content:center;margin:auto 0;">
              <svg id="rw-clock-svg" viewBox="0 0 240 240" style="width:100%;height:100%;overflow:visible;"></svg>
              <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;">
                <span id="rw-clock-hour" class="rw-display" style="font-size:24px;font-weight:900;color:#fff;">${String(d.peakHour).padStart(2, '0')}:00</span>
                <span class="rw-mono" style="font-size:10px;color:#fda4af;text-transform:uppercase;">выбери час</span>
              </div>
            </div>

            <div class="rw-reveal rw-d3 rw-card" style="border-radius:22px;padding:14px 18px;width:100%;max-width:460px;">
              <div id="rw-clock-title" class="rw-display" style="font-size:13.5px;font-weight:700;color:#fff;"></div>
              <p id="rw-clock-desc" style="margin:5px 0 0;font-size:12px;color:rgba(255,255,255,0.72);line-height:1.45;"></p>
            </div>
          </div>
        </section>

        <!-- SLIDE 10: INTERACTIVE MINI-QUIZ -->
        <section class="rw-slide" data-slide="9">
          <div class="rw-slide-body">
            <div class="rw-reveal rw-d1">
              <span class="rw-mono rw-kicker" style="color:#67e8f9;">10 • Мини-квиз</span>
              <h2 class="rw-display rw-h2">Угадай свой ${d.year}</h2>
            </div>

            <div class="rw-reveal rw-d2 rw-card rw-interactive" style="border-radius:24px;padding:18px;display:flex;flex-direction:column;gap:12px;margin:auto 0;">
              <p class="rw-display" style="margin:0;font-size:14.5px;font-weight:700;color:#fff;line-height:1.35;">${esc(d.quizPrompt)}</p>
              <div id="rw-quiz-options" style="display:flex;flex-direction:column;gap:8px;">
                ${d.quizOptions.map((opt, idx) => `
                  <button type="button" class="rw-quiz-btn rw-pill" data-qidx="${idx}">
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${['A', 'B', 'C'][idx]}. ${esc(opt.label)}</span>
                    <span class="rw-quiz-icon" style="opacity:0;font-weight:800;">${opt.correct ? '✓' : '✗'}</span>
                  </button>
                `).join('')}
              </div>
              <div id="rw-quiz-feedback" style="display:none;font-size:12px;font-weight:600;border-radius:14px;padding:10px 13px;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.16);color:#f8fafc;"></div>
            </div>

            <div id="rw-quiz-bonus" style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;opacity:0.38;transition:opacity 0.45s ease;">
              <div class="rw-pill" style="border-radius:16px;padding:10px;text-align:center;">
                <div class="rw-display" style="font-size:13.5px;font-weight:800;color:#6ee7b7;">${formatTrackCountRu(d.streakNoSkips)}</div>
                <div style="font-size:10px;color:rgba(255,255,255,0.6);margin-top:2px;">Стрик без скипов</div>
              </div>
              <div class="rw-pill" style="border-radius:16px;padding:10px;text-align:center;">
                <div class="rw-display" style="font-size:13.5px;font-weight:800;color:#fda4af;">${fmtNum(d.favoritesCount)}</div>
                <div style="font-size:10px;color:rgba(255,255,255,0.6);margin-top:2px;">Треков в избранном</div>
              </div>
            </div>
          </div>
        </section>

        <!-- SLIDE 11: 3D TAROT ARCHETYPE FLIP CARD + AI ROAST -->
        <section class="rw-slide" data-slide="10">
          <div class="rw-slide-body" style="align-items:center;text-align:center;">
            <div class="rw-reveal rw-d1">
              <span class="rw-mono rw-kicker" style="color:#fcd34d;">11 • Твой архетип</span>
              <h2 class="rw-display rw-h2">Карта личности ${d.year}</h2>
            </div>

            <div class="rw-reveal rw-d2 rw-flip-perspective rw-interactive" id="rw-tarot-wrap">
              <div class="rw-flip-inner" id="rw-tarot-inner">
                <div class="rw-flip-face" style="border:1px solid rgba(252,211,77,0.42);background:radial-gradient(circle at 50% 25%, rgba(139,92,246,0.45), transparent 60%), linear-gradient(160deg, #1b1038 0%, #090514 60%, #290e26 100%);align-items:center;">
                  <div class="rw-mono" style="width:100%;display:flex;justify-content:space-between;font-size:9.5px;text-transform:uppercase;">
                    <span style="padding:3px 8px;border-radius:999px;background:rgba(245,158,11,0.24);border:1px solid rgba(251,191,36,0.5);color:#fde68a;">${esc(d.archetype.rarity)}</span>
                    <span style="color:rgba(255,255,255,0.5);">№ ${String(d.year).slice(-2)}</span>
                  </div>
                  <svg width="100" height="100" viewBox="0 0 120 120" fill="none" style="filter:drop-shadow(0 0 20px rgba(139,92,246,0.85));">
                    <circle cx="60" cy="60" r="52" stroke="url(#rwTarotG)" stroke-width="1.5" stroke-dasharray="4 4"/>
                    <polygon points="60,14 100,60 60,106 20,60" stroke="#e9d5ff" stroke-width="1.5" fill="rgba(139,92,246,0.18)"/>
                    <path d="M64 36C50.75 36 40 46.75 40 60C40 73.25 50.75 84 64 84C71.5 84 78.2 80.5 82.6 75C79.8 76 76.8 76.6 73.6 76.6C59.8 76.6 48.6 65.4 48.6 51.6C48.6 45.8 50.5 40.5 53.8 36.3C57 36.1 60.4 36 64 36Z" fill="url(#rwTarotG)"/>
                    <defs><linearGradient id="rwTarotG" x1="20" y1="14" x2="100" y2="106" gradientUnits="userSpaceOnUse"><stop stop-color="#fde68a"/><stop offset="0.5" stop-color="#a78bfa"/><stop offset="1" stop-color="#f43f5e"/></linearGradient></defs>
                  </svg>
                  <div>
                    <h3 class="rw-display" style="margin:0;font-size:15px;font-weight:900;color:#fff;line-height:1.25;white-space:pre-line;">${esc(d.archetype.name)}</h3>
                    <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:5px;margin-top:9px;">
                      ${d.archetype.tags.map(tg => `<span class="rw-mono" style="padding:2px 8px;border-radius:999px;background:rgba(255,255,255,0.1);font-size:10px;color:#ddd6fe;">${esc(tg)}</span>`).join('')}
                    </div>
                  </div>
                  <div class="rw-mono" style="font-size:10px;color:rgba(255,255,255,0.52);">Нажми, чтобы прочитать прожарку ↻</div>
                </div>

                <div class="rw-flip-face rw-flip-back" style="text-align:left;border:1px solid rgba(251,113,133,0.45);background:radial-gradient(circle at 80% 15%, rgba(244,63,94,0.35), transparent 55%), linear-gradient(160deg, #280a18 0%, #090512 65%, #1d0f36 100%);">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <span class="rw-display" style="font-size:12px;font-weight:700;color:#fda4af;">ИИ-Прожарка вкуса 🔥</span>
                    <span class="rw-mono" style="font-size:10px;color:rgba(255,255,255,0.5);">NOCTRA AI</span>
                  </div>
                  <p style="margin:auto 0;font-size:12.5px;color:#f1f5f9;line-height:1.55;">${esc(d.archetype.roast)}</p>
                  <div style="border-radius:14px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.15);padding:10px 12px;">
                    <div class="rw-mono" style="font-size:9.5px;text-transform:uppercase;color:rgba(255,255,255,0.5);">Идеальный дуэт</div>
                    <div class="rw-display" style="font-size:11.5px;font-weight:700;color:#a5f3fc;margin-top:3px;">${esc(d.archetype.duet)}</div>
                  </div>
                </div>
              </div>
            </div>

            <button type="button" id="rw-btn-flip-tarot" class="rw-reveal rw-d3 rw-pill" style="padding:8px 20px;border-radius:999px;font-size:12px;font-weight:600;color:#fff;cursor:pointer;">
              Перевернуть карту ↻
            </button>
          </div>
        </section>

        <!-- SLIDE 12: RICH COLLECTOR'S 3D HOLO CARD WITH COVERS & AVATARS + GRAND FIREWORKS -->
        <section class="rw-slide" data-slide="11">
          <div class="rw-slide-body" style="padding-top:62px;padding-bottom:18px;">
            <div class="rw-final-layout">
              <!-- Left: Rich 3D Holographic Card -->
              <div class="rw-reveal rw-d2 rw-holo-perspective rw-interactive">
                <div id="rw-holo-card" style="background:${CARD_THEMES.violet.css};">
                  ${d.topAlbum.cover ? `<div class="rw-holo-cover-bg"><img src="${esc(d.topAlbum.cover)}" alt=""></div>` : ''}
                  <div id="rw-holo-foil"></div>
                  <div id="rw-holo-glare"></div>
                  <div style="position:relative;z-index:2;display:flex;flex-direction:column;gap:12px;">
                    <!-- Card Header with User Avatar -->
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                      <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                        ${d.userAvatar ? `<img src="${esc(d.userAvatar)}" style="width:28px;height:28px;border-radius:50%;object-fit:cover;border:1.5px solid rgba(255,255,255,0.35);flex-shrink:0;" onerror="this.style.display='none'">` : ''}
                        <div style="min-width:0;">
                          <div class="rw-display" style="font-size:11px;font-weight:900;letter-spacing:0.09em;color:#fff;">NOCTRA ${d.year}</div>
                          <div class="rw-mono" style="font-size:9.5px;color:rgba(255,255,255,0.62);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(d.userName)}</div>
                        </div>
                      </div>
                      <span id="rw-card-badge-pill" class="rw-mono" style="font-size:9px;text-transform:uppercase;padding:4px 9px;border-radius:999px;background:rgba(139,92,246,0.32);border:1px solid rgba(196,181,253,0.52);color:#ede9fe;white-space:nowrap;">${esc(d.archetype.short)}</span>
                    </div>

                    <!-- 3-Tile Visual Showcase: Top Artist Avatar + Top Track Cover + Album Cover -->
                    <div class="rw-holo-showcase">
                      <div class="rw-holo-tile">
                        ${fallbackArtImg(d.topArtist.avatar, 'is-avatar', '👑')}
                        <span class="rw-mono rw-holo-tile-kicker">Артист #1</span>
                        <span class="rw-display rw-holo-tile-title">${esc(d.topArtist.name)}</span>
                      </div>
                      <div class="rw-holo-tile">
                        ${fallbackArtImg(d.topTrack.cover, '', '🎵')}
                        <span class="rw-mono rw-holo-tile-kicker">Топ трек</span>
                        <span class="rw-display rw-holo-tile-title">${esc(d.topTrack.title)}</span>
                      </div>
                      <div class="rw-holo-tile">
                        ${fallbackArtImg(d.topAlbum.cover, '', '💿')}
                        <span class="rw-mono rw-holo-tile-kicker">Альбом #1</span>
                        <span class="rw-display rw-holo-tile-title">${esc(d.topAlbum.title)}</span>
                      </div>
                    </div>

                    <!-- Minutes + Stats Strip -->
                    <div style="padding:8px 12px;border-radius:14px;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.1);display:flex;align-items:center;justify-content:space-between;gap:8px;">
                      <div>
                        <div class="rw-mono" style="font-size:8.5px;color:rgba(255,255,255,0.55);text-transform:uppercase;">${esc(d.totalTimeShortTitle)}</div>
                        <div class="rw-display" style="font-size:21px;font-weight:900;color:#fff;">${esc(d.totalTimeDisplayText)}</div>
                      </div>
                      <div style="text-align:center;">
                        <div class="rw-mono" style="font-size:8.5px;color:rgba(255,255,255,0.55);text-transform:uppercase;">Артистов</div>
                        <div class="rw-display" style="font-size:15px;font-weight:800;color:#c4b5fd;">${fmtNum(d.uniqueArtistsCount)}</div>
                      </div>
                      <div style="text-align:right;">
                        <div class="rw-mono" style="font-size:8.5px;color:rgba(255,255,255,0.55);text-transform:uppercase;">Пик</div>
                        <div class="rw-display" style="font-size:15px;font-weight:800;color:#fda4af;">${String(d.peakHour).padStart(2, '0')}:00</div>
                      </div>
                    </div>

                    <!-- Top 5 Artists (with avatars) + Top 3 Albums (with covers) -->
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;text-align:left;">
                      <div style="min-width:0;">
                        <div class="rw-mono" style="font-size:9px;text-transform:uppercase;color:rgba(255,255,255,0.52);margin-bottom:5px;">Топ артисты</div>
                        <div class="rw-holo-mini-list">${holoArtistsHtml}</div>
                      </div>
                      <div style="min-width:0;display:flex;flex-direction:column;justify-content:space-between;">
                        <div>
                          <div class="rw-mono" style="font-size:9px;text-transform:uppercase;color:rgba(255,255,255,0.52);margin-bottom:5px;">Топ альбомы</div>
                          <div class="rw-holo-mini-list">${holoAlbumsHtml}</div>
                        </div>
                        <div class="rw-mono" style="font-size:9px;color:rgba(255,255,255,0.42);padding-top:6px;text-align:right;">noctra.audio • #Rewind${d.year}</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Right: Theme Customization, Export & Celebration Controls -->
              <div class="rw-reveal rw-d3" style="display:flex;flex-direction:column;gap:14px;">
                <div>
                  <span class="rw-mono rw-kicker" style="color:#c4b5fd;">12 • Итоги ${d.year}</span>
                  <h2 class="rw-display rw-h2" style="font-size:22px;">Твоя карточка Noctra</h2>
                  <p class="rw-sub">Настрой стиль, сохрани постер 1080×1920 с обложками или собери плейлист года</p>
                </div>

                <div class="rw-card" style="border-radius:20px;padding:14px;display:flex;flex-direction:column;gap:10px;">
                  <div class="rw-mono" style="font-size:10px;text-transform:uppercase;color:rgba(255,255,255,0.6);">Оформление карточки</div>
                  <div id="rw-theme-switcher" style="display:flex;flex-wrap:wrap;gap:6px;">
                    <button type="button" class="rw-theme-btn active" data-theme="violet">Obsidian</button>
                    <button type="button" class="rw-theme-btn" data-theme="crimson">Crimson</button>
                    <button type="button" class="rw-theme-btn" data-theme="liquid">Liquid</button>
                    <button type="button" class="rw-theme-btn" data-theme="acid">Acid</button>
                    <button type="button" class="rw-theme-btn" data-theme="gold">Gold</button>
                  </div>
                  <button type="button" id="rw-btn-badge-mode" class="rw-mono" style="align-self:flex-start;background:none;border:none;padding:0;font-size:10.5px;color:rgba(255,255,255,0.74);cursor:pointer;text-decoration:underline;text-underline-offset:4px;">
                    Бейдж: Архетип (нажми для «Прожарка 🔥»)
                  </button>
                </div>

                <div style="display:flex;flex-direction:column;gap:8px;">
                  <button type="button" id="rw-btn-download-png" class="rw-btn-primary rw-display" style="padding:12px 14px;font-size:11.5px;">
                    <svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
                    <span>Сохранить постер PNG</span>
                  </button>
                  <button type="button" id="rw-btn-create-playlist" class="rw-pill" style="width:100%;padding:11px 14px;border-radius:16px;font-size:12px;font-weight:700;color:#a5f3fc;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;">
                    ✨ Создать плейлист «Топ ${d.year}» (${Math.min(25, d.topTracks.length)} треков)
                  </button>
                  <div style="display:flex;gap:8px;">
                    <button type="button" id="rw-btn-fireworks" class="rw-pill rw-display" style="flex:1;padding:11px 14px;border-radius:16px;font-size:12px;font-weight:800;color:#fde68a;cursor:pointer;">
                      🎆 Запустить салют
                    </button>
                    <button type="button" id="rw-btn-restart" class="rw-pill rw-display" style="padding:11px 16px;border-radius:16px;font-size:12px;font-weight:800;color:#fff;cursor:pointer;" title="Сначала">↺</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- Invisible Edge Tap Zones -->
        <div id="rw-tap-prev" class="rw-tap-zone rw-tap-prev"></div>
        <div id="rw-tap-next" class="rw-tap-zone rw-tap-next"></div>
      </main>

      <div id="rw-toast" class="rw-pill">Готово ✨</div>
    `;

    bgCanvas = document.getElementById('rw-bg-canvas');
    bgCtx = bgCanvas.getContext('2d');
    fxCanvas = document.getElementById('rw-fx-canvas');
    fxCtx = fxCanvas.getContext('2d');
  }

  /* =========================================================================
     5. INTERACTIVE BINDINGS & NAVIGATION
     ========================================================================= */
  function buildProgressBars() {
    const c = document.getElementById('rw-progress-bars');
    if (!c) return;
    c.innerHTML = '';
    for (let i = 0; i < TOTAL_SLIDES; i++) {
      const seg = document.createElement('div');
      seg.className = 'rw-prog-seg';
      seg.onclick = () => goToSlide(i);
      const fill = document.createElement('div');
      fill.id = `rw-prog-${i}`;
      fill.className = 'rw-prog-fill';
      seg.appendChild(fill);
      c.appendChild(seg);
    }
  }

  function animateCounter(id, target, duration, isDecimal = false) {
    const el = document.getElementById(id);
    if (!el) return;
    const start = performance.now();
    const step = (now) => {
      if (!isOpen) return;
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      if (isDecimal && target < 100) {
        const cur = (Math.round(eased * target * 10) / 10).toFixed(1).replace(/\.0$/, '');
        el.textContent = cur.replace('.', ',');
      } else {
        el.textContent = fmtNum(Math.round(eased * target));
      }
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function goToSlide(idx) {
    if (idx < 0) idx = 0;
    if (idx >= TOTAL_SLIDES) idx = TOTAL_SLIDES - 1;
    currentSlide = idx;
    slideStartTime = performance.now();

    overlayEl.querySelectorAll('.rw-slide').forEach((s, i) => s.classList.toggle('active', i === currentSlide));
    for (let i = 0; i < TOTAL_SLIDES; i++) {
      const f = document.getElementById(`rw-prog-${i}`);
      if (f) f.style.width = i < currentSlide ? '100%' : (i === currentSlide && !isAutoplay ? '100%' : '0%');
    }

    const cnt = document.getElementById('rw-slide-counter');
    if (cnt) cnt.textContent = `${String(currentSlide + 1).padStart(2, '0')} / ${TOTAL_SLIDES}`;
    const stage = document.getElementById('rw-story-stage');
    if (stage) stage.style.setProperty('--rw-stage-glow', SLIDE_GLOWS[currentSlide]);

    // Switch chapter soundtrack (1-4 -> Ch1, 5-6 -> Ch2, 7-12 -> Ch3)
    playChapterTrack(chapterForSlide(currentSlide));

    if (currentSlide === 1) animateCounter('rw-counter-minutes', data.totalTimeDisplayNum, 1150, data.isHoursMode);
    if (currentSlide === 6 && !scratchInitialized) setTimeout(initScratchCard, 80);
    if (currentSlide === 11) fireGrandFireworks(true);
    playSFX('chime', 370 + currentSlide * 34);
  }

  function toggleAutoplay() {
    isAutoplay = !isAutoplay;
    slideStartTime = performance.now();
    const ico = isAutoplay ? '⏸' : '▶';
    const b1 = document.getElementById('rw-stage-auto-btn');
    const b2 = document.getElementById('rw-hud-auto-icon');
    if (b1) b1.textContent = ico;
    if (b2) b2.textContent = ico;
    showRwToast(isAutoplay ? 'Автоперелистывание: ВКЛ' : 'Автоперелистывание: ВЫКЛ');
  }

  function setAudioFX(mode) {
    activeFX = mode;
    if (!isAudioOn) toggleAudio(true);
    applyFXToRealAudio(mode);
    const labels = { normal: 'Оригинал', slowed: 'Slowed + Reverb', nightcore: 'Nightcore ⚡', '8d': '8D Audio 🎧' };
    const lbl = document.getElementById('rw-fx-label');
    if (lbl) lbl.textContent = `Режим: ${labels[mode]}`;
    overlayEl.querySelectorAll('.rw-fx-btn').forEach(b => b.classList.toggle('active', b.dataset.fx === mode));
    const poly = document.getElementById('rw-radar-poly');
    if (poly) poly.setAttribute('points', buildRadarPoints(data.dna, mode));
    playSFX('chime', mode === 'nightcore' ? 784 : mode === 'slowed' ? 392 : 523.25);
  }

  function buildMonthChart() {
    const container = document.getElementById('rw-month-bars');
    if (!container) return;
    container.innerHTML = '';
    const selectMonth = (idx, silent = false) => {
      const item = data.monthsData[idx];
      if (!item) return;
      container.querySelectorAll('.rw-month-bar').forEach((bar, i) => {
        bar.style.background = i === idx ? 'linear-gradient(to top, #8b5cf6, #22d3ee)' : 'rgba(255,255,255,0.18)';
        bar.style.boxShadow = i === idx ? '0 0 14px rgba(34,211,238,0.72)' : 'none';
      });
      document.getElementById('rw-month-mins-badge').textContent = item.mins;
      document.getElementById('rw-month-era-title').textContent = `${item.m} • ${item.era}`;
      document.getElementById('rw-month-era-desc').textContent = item.desc;
      document.getElementById('rw-month-era-emoji').textContent = item.emoji;
      if (!silent) playSFX('chime', 330 + idx * 32);
    };
    data.monthsData.forEach((item, idx) => {
      const col = document.createElement('div');
      col.className = 'rw-month-col';
      col.onclick = () => selectMonth(idx);
      col.onmouseenter = () => selectMonth(idx);
      col.innerHTML = `
        <div class="rw-month-bar" style="height:${item.v}%;background:rgba(255,255,255,0.2);"></div>
        <span class="rw-mono" style="font-size:9px;color:rgba(255,255,255,0.55);">${item.m}</span>
      `;
      container.appendChild(col);
    });
    selectMonth(data.peakMonthIdx, true);
  }

  function initVinylScratch() {
    const deck = document.getElementById('rw-vinyl-deck');
    const badge = document.getElementById('rw-scratch-badge');
    if (!deck) return;
    const getAngle = (e) => {
      const r = deck.getBoundingClientRect();
      return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * (180 / Math.PI);
    };
    deck.addEventListener('pointerdown', (e) => {
      isDraggingVinyl = true;
      deck.setPointerCapture(e.pointerId);
      lastVinylPointerAngle = getAngle(e);
      if (badge) { badge.textContent = 'SCRATCHING ⚡'; badge.style.background = 'rgba(244,63,94,0.38)'; badge.style.color = '#fff'; }
    });
    deck.addEventListener('pointermove', (e) => {
      if (!isDraggingVinyl) return;
      const cur = getAngle(e);
      let delta = cur - lastVinylPointerAngle;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      vinylAngle += delta;
      lastVinylPointerAngle = cur;
      if (Math.abs(delta) > 3) playSFX('scratch');
    });
    const end = () => {
      isDraggingVinyl = false;
      if (badge) { badge.textContent = 'Покрути пластинку мышкой 💿'; badge.style.background = 'rgba(245,158,11,0.2)'; badge.style.color = '#fde68a'; }
    };
    deck.addEventListener('pointerup', end);
    deck.addEventListener('pointercancel', end);
  }

  function buildTrackWaveform() {
    const container = document.getElementById('rw-track-waveform');
    if (!container) return;
    const heights = [26, 44, 64, 38, 78, 92, 54, 40, 84, 96, 68, 48, 88, 72, 42, 66, 94, 58, 44, 80, 62, 36, 72, 86, 50, 32, 54, 68, 40, 28];
    const totalDur = data.topTrack.duration || 180;
    container.innerHTML = '';
    heights.forEach(h => {
      const b = document.createElement('div');
      b.className = 'rw-wave-bar';
      b.style.height = `${h}%`;
      container.appendChild(b);
    });
    const updateWave = (idx) => {
      const clamped = Math.max(0, Math.min(heights.length - 1, idx));
      container.querySelectorAll('.rw-wave-bar').forEach((b, i) => {
        b.style.background = i <= clamped ? 'linear-gradient(to top, #f43f5e, #8b5cf6)' : 'rgba(255,255,255,0.2)';
        b.style.transform = i === clamped ? 'scaleY(1.22)' : 'scaleY(1)';
      });
      const curSec = Math.round((clamped / (heights.length - 1)) * totalDur);
      const curEl = document.getElementById('rw-wave-cur');
      if (curEl) curEl.textContent = fmtDurClock(curSec);
      if (musicEl && musicEl.duration && isFinite(musicEl.duration) && currentSlide === 4) {
        try { musicEl.currentTime = (clamped / (heights.length - 1)) * musicEl.duration; } catch (_) {}
      }
    };
    container.addEventListener('pointerdown', (e) => {
      const r = container.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      updateWave(Math.floor(ratio * heights.length));
      spawnSparks(e.clientX, e.clientY, 18, '#f43f5e');
      playSFX('chime', 300 + ratio * 420);
    });
    updateWave(13);
  }

  function buildTop5ArtistsList() {
    const list = document.getElementById('rw-top5-artists-list');
    if (!list) return;
    list.innerHTML = '';
    const selectArtist = (idx, silent = false) => {
      const a = data.top5Artists[idx];
      if (!a) return;
      list.querySelectorAll('.rw-rank-row').forEach((r, i) => {
        r.style.borderColor = i === idx ? a.color : 'rgba(255,255,255,0.14)';
        r.style.transform = i === idx ? 'scale(1.02)' : 'scale(1)';
      });
      const badge = document.getElementById('rw-top5-artist-badge');
      if (badge) badge.textContent = a.badge;
      if (currentSlide === 5) document.getElementById('rw-story-stage')?.style.setProperty('--rw-stage-glow', `${a.color}88`);
      if (!silent) playSFX('chime', a.freq);
    };
    data.top5Artists.forEach((a, i) => {
      const row = document.createElement('div');
      row.className = `rw-reveal rw-d${Math.min(6, i + 1)} rw-rank-row rw-card`;
      row.onclick = () => selectArtist(i);
      row.innerHTML = `
        <div class="rw-rank-left">
          <div class="rw-rank-num rw-display" style="background:linear-gradient(135deg,${a.color},#0f172a);">${i + 1}</div>
          ${a.avatar ? `<img class="rw-rank-thumb is-circle" src="${esc(a.avatar)}" alt="" onerror="this.style.display='none'">` : ''}
          <div class="rw-rank-meta">
            <div class="rw-rank-title rw-display">${esc(a.name)}</div>
            <div class="rw-rank-sub rw-mono">${formatTrackCountRu(a.uniqueTracks || 1)}</div>
          </div>
        </div>
        <span class="rw-rank-pill rw-mono">${esc(a.mins)}</span>
      `;
      list.appendChild(row);
    });
    selectArtist(0, true);
  }

  function buildTop5AlbumsList() {
    const list = document.getElementById('rw-top5-albums-list');
    if (!list) return;
    list.innerHTML = '';
    selectedAlbumIdx = 0;

    const selectAlbum = (idx, silent = false) => {
      const alb = data.top5Albums[idx];
      if (!alb) return;
      selectedAlbumIdx = idx;
      list.querySelectorAll('.rw-rank-row').forEach((r, i) => {
        r.style.borderColor = i === idx ? alb.color : 'rgba(255,255,255,0.14)';
        r.style.transform = i === idx ? 'scale(1.02)' : 'scale(1)';
      });
      const badge = document.getElementById('rw-top5-album-badge');
      if (badge) badge.textContent = alb.badge;
      if (currentSlide === 7) document.getElementById('rw-story-stage')?.style.setProperty('--rw-stage-glow', `${alb.color}88`);
      if (!silent) playSFX('chime', alb.freq);
    };

    const medals = ['🥇', '🥈', '🥉', '4', '5'];
    data.top5Albums.forEach((alb, i) => {
      const row = document.createElement('div');
      row.className = `rw-reveal rw-d${Math.min(6, i + 1)} rw-rank-row rw-card`;
      row.onclick = () => selectAlbum(i);
      row.innerHTML = `
        <div class="rw-rank-left">
          <div class="rw-rank-num rw-display" style="background:linear-gradient(135deg,${alb.color},#0f172a);font-size:${i < 3 ? '15px' : '13px'};">${medals[i]}</div>
          ${alb.cover ? `<img class="rw-rank-thumb" src="${esc(alb.cover)}" alt="" onerror="this.style.display='none'">` : `<div class="rw-rank-thumb" style="display:flex;align-items:center;justify-content:center;font-size:16px;">💿</div>`}
          <div class="rw-rank-meta">
            <div class="rw-rank-title rw-display">${esc(alb.title)}</div>
            <div class="rw-rank-sub">${esc(alb.artist)}</div>
          </div>
        </div>
        <span class="rw-rank-pill rw-mono">${esc(alb.mins)}</span>
      `;
      list.appendChild(row);
    });
    selectAlbum(0, true);
  }

  function initScratchCard() {
    const canvas = document.getElementById('rw-scratch-canvas');
    const wrapper = document.getElementById('rw-scratch-wrapper');
    if (!canvas || !wrapper) return;
    const rect = wrapper.getBoundingClientRect();
    if (rect.width === 0) return;

    scratchInitialized = true;
    canvas.width = rect.width;
    canvas.height = rect.height;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, '#4c1d95'); grad.addColorStop(0.35, '#8b5cf6'); grad.addColorStop(0.65, '#3b0764'); grad.addColorStop(1, '#c026d3');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.13)';
    for (let i = -canvas.height; i < canvas.width + canvas.height; i += 28) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 12, 0); ctx.lineTo(i - canvas.height + 12, canvas.height); ctx.lineTo(i - canvas.height, canvas.height); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.font = 'bold 16px Unbounded, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('СОТРИ МЫШКОЙ ✨', canvas.width / 2, canvas.height / 2 - 6);
    ctx.fillStyle = 'rgba(255,255,255,0.68)'; ctx.font = '12px "JetBrains Mono", monospace';
    ctx.fillText(`ГЛАВНЫЙ АЛЬБОМ ${data.year}`, canvas.width / 2, canvas.height / 2 + 18);

    let scratching = false, strokes = 0;
    const reveal = () => {
      if (scratchRevealed) return;
      scratchRevealed = true;
      canvas.style.opacity = '0';
      canvas.style.pointerEvents = 'none';
      const btn = document.getElementById('rw-btn-scratch-instant');
      if (btn) btn.style.display = 'none';
      fireGrandFireworks(true);
    };
    const checkPct = () => {
      if (scratchRevealed) return;
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let tr = 0;
      for (let i = 3; i < imgData.length; i += 128) { if (imgData[i] < 128) tr++; }
      if (tr / (imgData.length / 128) > 0.42) reveal();
    };
    const scratchAt = (e) => {
      if (scratchRevealed) return;
      const r = canvas.getBoundingClientRect();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath(); ctx.arc(e.clientX - r.left, e.clientY - r.top, 26, 0, Math.PI * 2); ctx.fill();
      if (++strokes % 6 === 0) playSFX('scratch');
      if (strokes % 18 === 0) checkPct();
    };
    canvas.addEventListener('pointerdown', (e) => { scratching = true; canvas.setPointerCapture(e.pointerId); scratchAt(e); });
    canvas.addEventListener('pointermove', (e) => { if (scratching) scratchAt(e); });
    canvas.addEventListener('pointerup', () => { scratching = false; checkPct(); });
    const btnInst = document.getElementById('rw-btn-scratch-instant');
    if (btnInst) btnInst.onclick = reveal;
  }

  function buildRadialClock() {
    const svg = document.getElementById('rw-clock-svg');
    if (!svg) return;
    svg.innerHTML = '';
    const cx = 120, cy = 120, innerR = 54;
    const selectHour = (h, silent = false) => {
      svg.querySelectorAll('line').forEach((l, i) => {
        const val = data.hourIntensities[i];
        const isPeak = i === data.peakHour || Math.abs(i - data.peakHour) === 1;
        l.setAttribute('stroke', i === h ? '#ffffff' : isPeak ? '#f43f5e' : val > 0.6 ? '#8b5cf6' : 'rgba(255,255,255,0.22)');
        l.setAttribute('stroke-width', i === h ? '10' : '6.5');
      });
      document.getElementById('rw-clock-hour').textContent = `${String(h).padStart(2, '0')}:00`;
      const title = document.getElementById('rw-clock-title');
      const desc = document.getElementById('rw-clock-desc');
      if (h === data.peakHour) {
        title.textContent = `Абсолютный пик: ${String(h).padStart(2, '0')}:00`;
        desc.textContent = `В этот час Noctra играет чаще всего — ночных сессий за год: ${data.nightShare}%.`;
      } else if (h >= 0 && h <= 4) {
        title.textContent = 'Ночной эфир'; desc.textContent = 'Время для глубокого баса, репитов и любимых треков в тишине ночи.';
      } else if (h >= 5 && h <= 10) {
        title.textContent = 'Утреннее затишье'; desc.textContent = 'Наушники заряжаются, город только просыпается.';
      } else if (h >= 11 && h <= 17) {
        title.textContent = 'Дневной фокус'; desc.textContent = 'Стабильный поток фоновой музыки во время дел, игр и работы.';
      } else {
        title.textContent = 'Вечерний разгон'; desc.textContent = 'Включается «Моя волна» — время новых открытий и свежих релизов.';
      }
      if (!silent) playSFX('chime', 320 + h * 18);
    };
    data.hourIntensities.forEach((val, h) => {
      const rad = (((h / 24) * 360 - 90) * Math.PI) / 180;
      const len = 18 + val * 44;
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', cx + Math.cos(rad) * innerR);
      line.setAttribute('y1', cy + Math.sin(rad) * innerR);
      line.setAttribute('x2', cx + Math.cos(rad) * (innerR + len));
      line.setAttribute('y2', cy + Math.sin(rad) * (innerR + len));
      line.setAttribute('stroke-linecap', 'round');
      line.style.cursor = 'pointer'; line.style.transition = 'all 0.18s ease';
      line.onclick = () => selectHour(h); line.onmouseenter = () => selectHour(h);
      svg.appendChild(line);
    });
    selectHour(data.peakHour, true);
  }

  function loadCanvasImage(url) {
    return new Promise(resolve => {
      if (!url) return resolve(null);
      const port = getServerPort();
      const src = (/^https?:\/\//i.test(url) && port) ? `http://127.0.0.1:${port}/api/image-proxy?url=${encodeURIComponent(url)}` : url;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function drawClippedImg(ctx, img, x, y, w, h, radius) {
    if (!img) return;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.clip();
    const scale = Math.max(w / img.width, h / img.height);
    const dw = img.width * scale, dh = img.height * scale;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    ctx.restore();
  }

  async function downloadShareCardPNG() {
    showRwToast('Генерируем постер с обложками…');
    const t = CARD_THEMES[activeCardTheme] || CARD_THEMES.violet;
    const c = document.createElement('canvas');
    c.width = 1080; c.height = 1920;
    const ctx = c.getContext('2d');

    const [topArtistImg, topTrackImg, topAlbumImg, userAvImg, ...extraImgs] = await Promise.all([
      loadCanvasImage(data.topArtist.avatar),
      loadCanvasImage(data.topTrack.cover),
      loadCanvasImage(data.topAlbum.cover),
      loadCanvasImage(data.userAvatar),
      ...data.top5Artists.slice(0, 5).map(a => loadCanvasImage(a.avatar)),
      ...data.top5Albums.slice(0, 3).map(a => loadCanvasImage(a.cover))
    ]);
    const artAvImgs = extraImgs.slice(0, 5);
    const albCovImgs = extraImgs.slice(5, 8);

    const bg = ctx.createLinearGradient(0, 0, 1080, 1920);
    bg.addColorStop(0, t.c1); bg.addColorStop(0.55, t.c2); bg.addColorStop(1, t.c3);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 1080, 1920);

    if (topAlbumImg) {
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.filter = 'blur(42px)';
      drawClippedImg(ctx, topAlbumImg, -80, -80, 1240, 1080, 0);
      ctx.restore();
    }

    const orb = ctx.createRadialGradient(840, 320, 40, 840, 320, 580);
    orb.addColorStop(0, t.accent + '75'); orb.addColorStop(1, 'transparent');
    ctx.fillStyle = orb; ctx.fillRect(0, 0, 1080, 1920);

    ctx.fillStyle = 'rgba(10, 8, 20, 0.56)';
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(72, 110, 936, 1700, 56); ctx.fill(); ctx.stroke();

    // Header
    if (userAvImg) {
      drawClippedImg(ctx, userAvImg, 130, 168, 76, 76, 38);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(168, 206, 38, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = '#ffffff'; ctx.font = '900 46px Unbounded, sans-serif';
    ctx.fillText(`NOCTRA ${data.year}`, userAvImg ? 228 : 130, 208);
    ctx.fillStyle = 'rgba(255,255,255,0.68)'; ctx.font = '600 24px "JetBrains Mono", monospace';
    ctx.fillText(data.userName, userAvImg ? 228 : 130, 242);

    ctx.fillStyle = t.accent; ctx.font = '700 28px Inter, sans-serif';
    ctx.fillText(
      cardBadgeMode === 'roast'
        ? `${data.maxRepeatRun} РЕПИТОВ В ${String(data.peakHour).padStart(2, '0')}:00 🔥`
        : data.archetype.short.toUpperCase(),
      130, 310
    );

    // 3-Tile Cover Showcase
    const tiles = [
      { img: topArtistImg, label: 'АРТИСТ #1', title: data.topArtist.name, round: true, border: '#fbbf24' },
      { img: topTrackImg, label: 'ТОП ТРЕК', title: data.topTrack.title, round: false, border: '#f43f5e' },
      { img: topAlbumImg, label: 'АЛЬБОМ #1', title: data.topAlbum.title, round: false, border: '#22d3ee' }
    ];
    tiles.forEach((tl, idx) => {
      const tx = 130 + idx * 282, ty = 350;
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(tx, ty, 258, 300, 32); ctx.fill(); ctx.stroke();
      if (tl.img) {
        drawClippedImg(ctx, tl.img, tx + 44, ty + 28, 170, 170, tl.round ? 85 : 24);
        ctx.strokeStyle = tl.border; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.roundRect(tx + 44, ty + 28, 170, 170, tl.round ? 85 : 24); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = '600 18px "JetBrains Mono", monospace'; ctx.textAlign = 'center';
      ctx.fillText(tl.label, tx + 129, ty + 234);
      ctx.fillStyle = '#ffffff'; ctx.font = '800 22px Unbounded, sans-serif';
      ctx.fillText(String(tl.title).slice(0, 15), tx + 129, ty + 272);
    });
    ctx.textAlign = 'left';

    // Minutes / Hours Banner
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.beginPath(); ctx.roundRect(130, 686, 822, 164, 30); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = '600 22px "JetBrains Mono", monospace';
    ctx.fillText(String(data.totalTimeShortTitle || 'МИНУТ В ЗВУКЕ').toUpperCase(), 172, 738);
    ctx.fillStyle = '#ffffff'; ctx.font = '900 76px Unbounded, sans-serif';
    ctx.fillText(String(data.totalTimeDisplayText || fmtNum(data.totalMinutes)), 172, 818);
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = '600 22px "JetBrains Mono", monospace';
    ctx.fillText('ПИК', 760, 738);
    ctx.fillStyle = '#fda4af'; ctx.font = '900 54px Unbounded, sans-serif';
    ctx.fillText(`${String(data.peakHour).padStart(2, '0')}:00`, 760, 812);

    // Top 5 Artists with real avatars
    ctx.fillStyle = 'rgba(255,255,255,0.58)'; ctx.font = '600 24px "JetBrains Mono", monospace';
    ctx.fillText('ТОП-5 ИСПОЛНИТЕЛЕЙ', 130, 916);
    data.top5Artists.slice(0, 5).forEach((a, i) => {
      const y = 948 + i * 76;
      ctx.fillStyle = i === 0 ? t.accent : 'rgba(255,255,255,0.45)';
      ctx.font = '700 28px "JetBrains Mono", monospace'; ctx.fillText(`0${i + 1}`, 130, y + 38);
      if (artAvImgs[i]) drawClippedImg(ctx, artAvImgs[i], 195, y + 2, 54, 54, 27);
      ctx.fillStyle = '#ffffff'; ctx.font = '700 32px Inter, sans-serif'; ctx.fillText(String(a.name).slice(0, 20), 270, y + 40);
      ctx.fillStyle = 'rgba(255,255,255,0.58)'; ctx.font = '500 26px "JetBrains Mono", monospace'; ctx.fillText(a.mins, 750, y + 38);
    });

    // Top 3 Albums with real covers
    ctx.fillStyle = 'rgba(255,255,255,0.58)'; ctx.font = '600 24px "JetBrains Mono", monospace';
    ctx.fillText('ТОП-3 АЛЬБОМА ГОДА', 130, 1396);
    data.top5Albums.slice(0, 3).forEach((alb, i) => {
      const y = 1428 + i * 82;
      ctx.fillStyle = i === 0 ? '#fbbf24' : 'rgba(255,255,255,0.45)';
      ctx.font = '700 28px "JetBrains Mono", monospace'; ctx.fillText(`0${i + 1}`, 130, y + 40);
      if (albCovImgs[i]) drawClippedImg(ctx, albCovImgs[i], 195, y + 2, 60, 60, 12);
      ctx.fillStyle = '#ffffff'; ctx.font = '700 30px Inter, sans-serif'; ctx.fillText(String(alb.title).slice(0, 22), 276, y + 36);
      ctx.fillStyle = 'rgba(255,255,255,0.56)'; ctx.font = '500 22px Inter, sans-serif'; ctx.fillText(String(alb.artist).slice(0, 26), 276, y + 62);
      ctx.fillStyle = 'rgba(255,255,255,0.58)'; ctx.font = '500 24px "JetBrains Mono", monospace'; ctx.fillText(alb.mins, 750, y + 40);
    });

    ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillText(`noctra.audio • #NoctraRewind${data.year}`, 130, 1756);

    const link = document.createElement('a');
    link.download = `noctra-rewind-${data.year}-${activeCardTheme}.png`;
    link.href = c.toDataURL('image/png');
    link.click();
    showRwToast('Постер PNG (1080×1920) сохранён ✨');
  }

  function createTopYearPlaylist() {
    const items = (data.topTracks || []).map(x => x.trackObj).filter(Boolean).slice(0, 25);
    if (items.length === 0) { showRwToast('Пока мало треков для создания плейлиста'); return; }
    try {
      const playlists = safeParse('devsize_playlists', []);
      const plName = `Топ ${data.year} • Noctra Rewind`;
      const existing = playlists.find(p => p && p.name === plName);
      if (existing) { existing.tracks = items; existing.updatedAt = Date.now(); }
      else {
        playlists.unshift({
          id: 'pl_rewind_' + data.year + '_' + Date.now(), name: plName,
          description: `Твои главные треки ${data.year} года из Noctra Rewind`,
          cover: items[0].thumbnail || items[0].cover || '', tracks: items, createdAt: Date.now()
        });
      }
      localStorage.setItem('devsize_playlists', JSON.stringify(playlists));
      if (window.state && Array.isArray(window.state.playlists)) window.state.playlists = playlists;
      if (typeof window.renderSidebarLibraryFeed === 'function') window.renderSidebarLibraryFeed();
      fireGrandFireworks(true);
      showRwToast(`Плейлист «${plName}» сохранён! ✨`);
    } catch (_) {
      showRwToast('Не удалось сохранить плейлист');
    }
  }

  function initHoloCardAndActions() {
    const card = document.getElementById('rw-holo-card');
    const glare = document.getElementById('rw-holo-glare');
    if (card && glare) {
      card.addEventListener('pointermove', (e) => {
        const r = card.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        card.style.transform = `rotateX(${(0.5 - y) * 18}deg) rotateY(${(x - 0.5) * 18}deg) scale(1.015)`;
        glare.style.setProperty('--mx', `${x * 100}%`);
        glare.style.setProperty('--my', `${y * 100}%`);
      });
      card.addEventListener('pointerleave', () => { card.style.transform = 'rotateX(0deg) rotateY(0deg) scale(1)'; });
    }
    overlayEl.querySelectorAll('#rw-theme-switcher .rw-theme-btn').forEach(btn => {
      btn.onclick = () => {
        activeCardTheme = btn.dataset.theme || 'violet';
        const t = CARD_THEMES[activeCardTheme];
        if (card) card.style.background = t.css;
        const pill = document.getElementById('rw-card-badge-pill');
        if (pill) pill.style.borderColor = t.accent;
        overlayEl.querySelectorAll('#rw-theme-switcher .rw-theme-btn').forEach(b => b.classList.toggle('active', b === btn));
        playSFX('chime', 640);
      };
    });
    const badgeBtn = document.getElementById('rw-btn-badge-mode');
    if (badgeBtn) {
      badgeBtn.onclick = () => {
        cardBadgeMode = cardBadgeMode === 'archetype' ? 'roast' : 'archetype';
        const pill = document.getElementById('rw-card-badge-pill');
        if (cardBadgeMode === 'roast') {
          if (pill) pill.textContent = `${data.maxRepeatRun} репитов в ${String(data.peakHour).padStart(2, '0')}:00 🔥`;
          badgeBtn.textContent = 'Бейдж: Прожарка 🔥 (нажми для «Архетип»)';
        } else {
          if (pill) pill.textContent = data.archetype.short;
          badgeBtn.textContent = 'Бейдж: Архетип (нажми для «Прожарка 🔥»)';
        }
        playSFX('chime', 540);
      };
    }
    document.getElementById('rw-btn-download-png')?.addEventListener('click', downloadShareCardPNG);
    document.getElementById('rw-btn-fireworks')?.addEventListener('click', () => fireGrandFireworks(false));
    document.getElementById('rw-btn-restart')?.addEventListener('click', () => goToSlide(0));
    document.getElementById('rw-btn-create-playlist')?.addEventListener('click', createTopYearPlaylist);
  }

  function bindAllEvents() {
    // Smooth horizontal swipe navigation on touch screens
    const stageEl = overlayEl && (overlayEl.querySelector('.rw-stage') || overlayEl);
    if (stageEl && !stageEl._rwSwipeBound) {
      stageEl._rwSwipeBound = true;
      let sx = 0, sy = 0, swiping = false;
      stageEl.addEventListener('touchstart', (ev) => {
        if (!ev.touches || ev.touches.length !== 1) return;
        if (ev.target && ev.target.closest && ev.target.closest('canvas#rw-scratch-canvas, button, input, .rw-vinyl-wrap')) return;
        sx = ev.touches[0].clientX;
        sy = ev.touches[0].clientY;
        swiping = true;
      }, { passive: true });
      stageEl.addEventListener('touchend', (ev) => {
        if (!swiping || !ev.changedTouches || !ev.changedTouches.length) return;
        swiping = false;
        const dx = ev.changedTouches[0].clientX - sx;
        const dy = ev.changedTouches[0].clientY - sy;
        if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          if (dx < 0) nextSlide();
          else prevSlide();
        }
      }, { passive: true });
    }
    document.getElementById('rw-btn-launch')?.addEventListener('click', () => {
      const flash = document.getElementById('rw-warp-flash');
      if (flash) flash.style.opacity = '0.85';
      toggleAudio(true);
      playSFX('pop');
      setTimeout(() => { goToSlide(1); if (flash) flash.style.opacity = '0'; }, 240);
    });

    document.getElementById('rw-nav-prev')?.addEventListener('click', () => goToSlide(currentSlide - 1));
    document.getElementById('rw-nav-next')?.addEventListener('click', () => goToSlide(currentSlide + 1));
    document.getElementById('rw-tap-prev')?.addEventListener('click', () => goToSlide(currentSlide - 1));
    document.getElementById('rw-tap-next')?.addEventListener('click', () => goToSlide(currentSlide + 1));

    document.getElementById('rw-hud-audio-btn')?.addEventListener('click', () => toggleAudio());
    document.getElementById('rw-stage-audio-btn')?.addEventListener('click', () => toggleAudio());
    document.getElementById('rw-hud-auto-btn')?.addEventListener('click', toggleAutoplay);
    document.getElementById('rw-stage-auto-btn')?.addEventListener('click', toggleAutoplay);
    document.getElementById('rw-hud-close-btn')?.addEventListener('click', close);
    document.getElementById('rw-stage-close-btn')?.addEventListener('click', close);

    overlayEl.querySelectorAll('.rw-fx-btn').forEach(btn => {
      btn.onclick = () => setAudioFX(btn.dataset.fx || 'normal');
    });

    document.getElementById('rw-btn-open-top-artist')?.addEventListener('click', () => {
      const artistName = data.topArtist.name;
      close();
      if (typeof window.openArtistProfile === 'function') window.openArtistProfile(artistName);
    });

    document.getElementById('rw-btn-play-top-track')?.addEventListener('click', () => {
      if (data.topTrack && data.topTrack.trackObj && typeof window.playTrack === 'function') {
        const tr = data.topTrack.trackObj;
        close();
        window.playTrack(tr, [tr], 0, 'discover');
      }
    });

    document.getElementById('rw-btn-open-selected-album')?.addEventListener('click', () => {
      const alb = data.top5Albums[selectedAlbumIdx] || data.topAlbum;
      if (!alb) return;
      close();
      if (typeof window.openAlbum === 'function') {
        window.openAlbum({
          id: alb.id || `rw_${alb.title}`, title: alb.title, artist: alb.artist,
          cover: alb.cover || '', year: alb.year || data.year, releaseDate: alb.releaseDate || ''
        });
      }
    });

    quizAnswered = false;
    overlayEl.querySelectorAll('#rw-quiz-options .rw-quiz-btn').forEach(btn => {
      btn.onclick = () => {
        if (quizAnswered) return;
        quizAnswered = true;
        const idx = parseInt(btn.dataset.qidx, 10);
        const isCorrect = idx === data.correctQuizIndex;
        const fb = document.getElementById('rw-quiz-feedback');
        overlayEl.querySelectorAll('#rw-quiz-options .rw-quiz-btn').forEach((b, i) => {
          const ic = b.querySelector('.rw-quiz-icon');
          if (ic) ic.style.opacity = '1';
          if (i === data.correctQuizIndex) { b.style.borderColor = '#34d399'; b.style.background = 'rgba(16, 185, 129, 0.28)'; }
          else if (i === idx) { b.style.borderColor = '#f43f5e'; b.style.background = 'rgba(244, 63, 94, 0.28)'; }
        });
        if (fb) {
          fb.style.display = 'block';
          fb.textContent = isCorrect
            ? `🔥 В точку! «${data.quizTarget.title}» — твой безоговорочный фаворит!`
            : `Почти! На самом деле лидером стал трек «${data.quizTarget.title}».`;
        }
        const bonus = document.getElementById('rw-quiz-bonus');
        if (bonus) bonus.style.opacity = '1';
        if (isCorrect) fireGrandFireworks(true);
        else playSFX('chime', 280);
      };
    });

    const flipTarot = () => {
      document.getElementById('rw-tarot-inner')?.classList.toggle('is-flipped');
      playSFX('chime', 620);
    };
    document.getElementById('rw-tarot-wrap')?.addEventListener('click', flipTarot);
    document.getElementById('rw-btn-flip-tarot')?.addEventListener('click', flipTarot);
  }

  /* =========================================================================
     6. RENDER LOOP
     ========================================================================= */
  function resizeCanvases() {
    if (!bgCanvas || !fxCanvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    [bgCanvas, fxCanvas].forEach(c => {
      c.width = window.innerWidth * dpr;
      c.height = window.innerHeight * dpr;
    });
    bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function renderLoop(now) {
    if (!isOpen) { rafId = 0; return; }
    const w = window.innerWidth, h = window.innerHeight;

    if (isAudioOn && activeFX === '8d' && pannerNode && audioCtx) {
      panPhase += 0.028;
      pannerNode.pan.setValueAtTime(Math.sin(panPhase) * 0.88, audioCtx.currentTime);
    }

    if (currentSlide === 3 && !isDraggingVinyl) {
      vinylAngle += activeFX === 'nightcore' ? 1.5 : activeFX === 'slowed' ? 0.45 : 0.85;
    }
    const rotor = document.getElementById('rw-vinyl-rotor');
    if (rotor) rotor.style.transform = `rotate(${vinylAngle}deg)`;

    if (isAutoplay && currentSlide > 0 && currentSlide < TOTAL_SLIDES - 1) {
      const elapsed = now - slideStartTime;
      const f = document.getElementById(`rw-prog-${currentSlide}`);
      if (f) f.style.width = `${Math.min(100, (elapsed / AUTO_SLIDE_MS) * 100)}%`;
      if (elapsed >= AUTO_SLIDE_MS) goToSlide(currentSlide + 1);
    }

    bgCtx.fillStyle = '#07060d';
    bgCtx.fillRect(0, 0, w, h);

    if (currentSlide === 0) {
      const cx = w / 2, cy = h / 2;
      for (const s of stars) {
        s.z -= 0.008;
        if (s.z <= 0.01) { s.z = 1; s.x = (Math.random() - 0.5) * 2; s.y = (Math.random() - 0.5) * 2; }
        const px = cx + (s.x / s.z) * (w * 0.55), py = cy + (s.y / s.z) * (h * 0.55);
        bgCtx.fillStyle = `rgba(196, 181, 253, ${1 - s.z})`;
        bgCtx.beginPath(); bgCtx.arc(px, py, (1 - s.z) * 2.8, 0, Math.PI * 2); bgCtx.fill();
      }
    } else {
      const spd = activeFX === 'nightcore' ? 0.0014 : activeFX === 'slowed' ? 0.00035 : 0.0007;
      const blobs = [
        { x: 0.24 + Math.sin(now * spd) * 0.16, y: 0.26 + Math.cos(now * spd * 0.8) * 0.14, r: 0.46, c: 'rgba(139,92,246,0.28)' },
        { x: 0.76 + Math.cos(now * spd * 0.9) * 0.16, y: 0.72 + Math.sin(now * spd) * 0.15, r: 0.48, c: 'rgba(244,63,94,0.22)' },
        { x: 0.5 + Math.sin(now * spd * 0.6) * 0.2, y: 0.5, r: 0.4, c: 'rgba(34,211,238,0.16)' }
      ];
      for (const b of blobs) {
        const g = bgCtx.createRadialGradient(b.x * w, b.y * h, 0, b.x * w, b.y * h, b.r * Math.max(w, h));
        g.addColorStop(0, b.c); g.addColorStop(1, 'transparent');
        bgCtx.fillStyle = g; bgCtx.fillRect(0, 0, w, h);
      }
    }

    fxCtx.clearRect(0, 0, w, h);
    fxCtx.save();
    fxCtx.globalCompositeOperation = 'lighter';
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.px = r.x; r.py = r.y; r.x += r.vx; r.y += r.vy;
      sparks.push({ x: r.x, y: r.y, px: r.px, py: r.py, vx: (Math.random() - 0.5) * 0.8, vy: 1 + Math.random() * 1.2, color: '#fde68a', size: 2.0, life: 0.65, decay: 0.06, gravity: 0.04, drag: 0.96 });
      fxCtx.strokeStyle = '#ffffff'; fxCtx.lineWidth = 2.6;
      fxCtx.beginPath(); fxCtx.moveTo(r.px, r.py); fxCtx.lineTo(r.x, r.y); fxCtx.stroke();
      if (r.y <= r.targetY) { explodeFirework(r.x, r.y, r.palette, r.style); rockets.splice(i, 1); }
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.px = p.x; p.py = p.y; p.vx *= p.drag; p.vy = p.vy * p.drag + p.gravity; p.x += p.vx; p.y += p.vy; p.life -= p.decay;
      if (p.life <= 0) { sparks.splice(i, 1); continue; }
      if (p.isFlash) {
        const g = fxCtx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * (1.8 - p.life));
        g.addColorStop(0, p.color); g.addColorStop(1, 'transparent');
        fxCtx.globalAlpha = p.life * 0.7; fxCtx.fillStyle = g;
        fxCtx.beginPath(); fxCtx.arc(p.x, p.y, p.size * (1.8 - p.life), 0, Math.PI * 2); fxCtx.fill();
        continue;
      }
      fxCtx.globalAlpha = Math.max(0, p.life * (p.twinkle ? (0.55 + Math.random() * 0.45) : 1));
      fxCtx.strokeStyle = p.color; fxCtx.lineWidth = p.size; fxCtx.lineCap = 'round';
      fxCtx.beginPath(); fxCtx.moveTo(p.px, p.py); fxCtx.lineTo(p.x, p.y); fxCtx.stroke();
    }
    fxCtx.restore();

    for (let i = confetti.length - 1; i >= 0; i--) {
      const c = confetti[i];
      c.x += c.vx; c.y += c.vy; c.vy += c.gravity; c.vx *= 0.99; c.rot += c.vRot; c.life -= c.decay;
      if (c.life <= 0) { confetti.splice(i, 1); continue; }
      fxCtx.save(); fxCtx.globalAlpha = c.life; fxCtx.translate(c.x, c.y); fxCtx.rotate(c.rot);
      fxCtx.fillStyle = c.color; fxCtx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h); fxCtx.restore();
    }
    fxCtx.globalAlpha = 1;
    rafId = requestAnimationFrame(renderLoop);
  }

  function onKeyDown(e) {
    if (!isOpen) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); goToSlide(currentSlide + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); goToSlide(currentSlide - 1); }
    else if (e.code === 'Space') { e.preventDefault(); toggleAutoplay(); }
    else if (e.key.toLowerCase() === 'm') { e.preventDefault(); toggleAudio(); }
  }

  /* =========================================================================
     7. PUBLIC API (open / close)
     ========================================================================= */
  function open() {
    // Pause main Noctra player while Rewind plays its chapter soundtrack
    const mainAudio = document.getElementById('native-audio') || document.querySelector('audio');
    wasMainPlayerPlaying = Boolean(mainAudio && !mainAudio.paused);
    if (wasMainPlayerPlaying && mainAudio) {
      try { mainAudio.pause(); } catch (_) {}
    }
    if (window.audioEngine && typeof window.audioEngine.pause === 'function') {
      try { window.audioEngine.pause(); } catch (_) {}
    }

    data = collectRewindStats();
    ensureOverlayDom();
    scratchInitialized = false;
    scratchRevealed = false;
    activeFX = 'normal';
    activeCardTheme = 'violet';
    cardBadgeMode = 'archetype';
    isAutoplay = false;
    isAudioOn = true; // Sound ALWAYS starts ON!
    currentChapter = 0;
    rockets.length = 0; sparks.length = 0; confetti.length = 0;
    clearFireworkTimers();

    renderOverlayContent();
    buildProgressBars();
    buildMonthChart();
    initVinylScratch();
    buildTrackWaveform();
    buildTop5ArtistsList();
    buildTop5AlbumsList();
    buildRadialClock();
    initHoloCardAndActions();
    bindAllEvents();

    isOpen = true;
    overlayEl.classList.add('open');
    resizeCanvases();
    goToSlide(0);

    // Pre-warm chapter 2 & 3 streams in background so slide transitions are instant!
    if (data.chapterTracks) {
      setTimeout(() => { if (isOpen) resolveTrackStreamUrl(data.chapterTracks[2]); }, 900);
      setTimeout(() => { if (isOpen) resolveTrackStreamUrl(data.chapterTracks[3]); }, 2200);
    }

    window.addEventListener('resize', resizeCanvases);
    window.addEventListener('keydown', onKeyDown, true);
    if (!rafId) rafId = requestAnimationFrame(renderLoop);
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    chapterLoadGen++;
    currentChapter = 0;
    clearFireworkTimers();
    destroyRwHls();
    if (musicEl) {
      try { musicEl.pause(); musicEl.removeAttribute('src'); musicEl.load(); } catch (_) {}
    }
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    window.removeEventListener('resize', resizeCanvases);
    window.removeEventListener('keydown', onKeyDown, true);
    if (overlayEl) {
      overlayEl.classList.remove('open');
      overlayEl.innerHTML = ''; // Clean DOM so zero leftover layers can ever interfere!
    }
  }

  window.NoctraRewind = { open, close };

  function bindTrigger() {
    const btn = document.getElementById('btn-top-rewind');
    if (btn && !btn._rwBound) {
      btn._rwBound = true;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        open();
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindTrigger);
  else bindTrigger();
})();
