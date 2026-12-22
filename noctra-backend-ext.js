'use strict';

// Noctra v1.1.2 Mobile Backend Extension
// Ports all PC v1.1.2 backend upgrades cleanly into noctra-android's in-app server:
//  - /api/suggest: Live autocomplete (YTM + Deezer + typo prefix + RU/EN layout swap)
//  - Enhanced /api/search: Typo & wrong-layout recovery, real YTM play counts, continuation pagination (+20)
//  - Enhanced /api/artist: Multi-account aggregation (YTM + Deezer + iTunes + Genius), real monthly listeners & plays,
//    full Discography (albums + EPs + official singles) with zero album-track leakage
//  - Enhanced /api/albums/tracks: YTM/iTunes/Deezer album lookup with releaseDate, genres, copyright, explicit-track recovery & plays
//  - /api/new-releases: Followed artists' releases in the last 6 months (Deezer + iTunes)
//  - /api/tracks/plays: Batch real YTM play-count lookup for Liked Songs & Playlists

const YTM_SONGS_PARAMS = 'EgWKAQIIAWoMEAUQEBAEEBUQChAR';
const YTM_VIDEOS_PARAMS = 'EgWKAQIQAWoMEAUQEBAEEBUQChAR';
const YTM_ARTISTS_PARAMS = 'EgWKAQIgAWoMEA4QChADEAQQCRAF';

const RU_EN_LAYOUT = {
  'й': 'q', 'ц': 'w', 'у': 'e', 'к': 'r', 'е': 't', 'н': 'y', 'г': 'u', 'ш': 'i', 'щ': 'o', 'з': 'p', 'х': '[', 'ъ': ']',
  'ф': 'a', 'ы': 's', 'в': 'd', 'а': 'f', 'п': 'g', 'р': 'h', 'о': 'j', 'л': 'k', 'д': 'l', 'ж': ';', 'э': "'",
  'я': 'z', 'ч': 'x', 'с': 'c', 'м': 'v', 'и': 'b', 'т': 'n', 'ь': 'm', 'б': ',', 'ю': '.', 'ё': '`',
  'q': 'й', 'w': 'ц', 'e': 'у', 'r': 'к', 't': 'е', 'y': 'н', 'u': 'г', 'i': 'ш', 'o': 'щ', 'p': 'з', '[': 'х', ']': 'ъ',
  'a': 'ф', 's': 'ы', 'd': 'в', 'f': 'а', 'g': 'п', 'h': 'р', 'j': 'о', 'k': 'л', 'l': 'д', ';': 'ж', "'": 'э',
  'z': 'я', 'x': 'ч', 'c': 'с', 'v': 'м', 'b': 'и', 'n': 'т', 'm': 'ь', ',': 'б', '.': 'ю', '`': 'ё'
};

function boundMap(map, maxSize) {
  if (!map || map.size <= maxSize) return;
  const excess = map.size - maxSize;
  let i = 0;
  for (const k of map.keys()) {
    map.delete(k);
    if (++i >= excess) break;
  }
}

function swapKeyboardLayout(str) {
  const s = String(str || '');
  if (!s) return '';
  let out = '';
  let changed = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const low = ch.toLowerCase();
    const mapped = RU_EN_LAYOUT[low];
    if (mapped) {
      changed = true;
      out += (ch !== low) ? mapped.toUpperCase() : mapped;
    } else {
      out += ch;
    }
  }
  return changed ? out : '';
}

function translitBasic(s) {
  const cyrMap = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l',
    м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh',
    щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g'
  };
  return String(s || '').toLowerCase()
    .split('').map(c => (cyrMap[c] !== undefined ? cyrMap[c] : c)).join('')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function levenshteinDistance(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  if (s1 === s2) return 0;
  const n = s1.length;
  const m = s2.length;
  if (!n) return m;
  if (!m) return n;
  const prev = new Uint16Array(m + 1);
  const curr = new Uint16Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    curr[0] = i;
    const c1 = s1.charCodeAt(i - 1);
    for (let j = 1; j <= m; j++) {
      const cost = c1 === s2.charCodeAt(j - 1) ? 0 : 1;
      let val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && c1 === s2.charCodeAt(j - 2) && s1.charCodeAt(i - 2) === s2.charCodeAt(j - 1)) {
        val = Math.min(val, prev[j - 1]);
      }
      curr[j] = val;
    }
    for (let j = 0; j <= m; j++) prev[j] = curr[j];
  }
  return prev[m];
}

function fuzzySimilarity(query, target) {
  const q = translitBasic(query);
  const t = translitBasic(target);
  if (!q || !t) return 0;
  if (q === t) return 1.0;
  if (t.startsWith(q)) return 0.94;
  if (t.includes(q)) return 0.88;
  const qWords = q.split(' ').filter(Boolean);
  const tWords = t.split(' ').filter(Boolean);
  let total = 0;
  for (const qw of qWords) {
    let best = 0;
    for (const tw of tWords) {
      if (tw === qw) { best = 1; break; }
      if (tw.startsWith(qw)) { best = Math.max(best, 0.9); continue; }
      const maxLen = Math.max(qw.length, tw.length);
      if (maxLen <= 1) continue;
      const dist = levenshteinDistance(qw, tw);
      const sim = Math.max(0, 1 - (dist / maxLen));
      if (sim > best) best = sim;
    }
    total += best;
  }
  const wordAvg = qWords.length ? (total / qWords.length) : 0;
  const fullDist = levenshteinDistance(q, t);
  const fullSim = Math.max(0, 1 - (fullDist / Math.max(q.length, t.length)));
  return Math.max(wordAvg, fullSim);
}

function formatCompactPlays(num) {
  const n = Number(num) || 0;
  if (n <= 0) return '';
  if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 0 : 1).replace(/\.0$/, '') + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'K';
  return String(Math.round(n));
}

function parsePlayCountText(raw) {
  const s = String(raw || '').trim();
  if (!s) return { count: 0, text: '' };
  const m = s.match(/([\d.,]+)\s*([KMB])?/i);
  if (!m) return { count: 0, text: '' };
  const numStr = m[1].replace(/,/g, '');
  let val = parseFloat(numStr);
  if (!Number.isFinite(val) || val <= 0) return { count: 0, text: '' };
  const suf = (m[2] || '').toUpperCase();
  if (suf === 'K') val *= 1e3;
  else if (suf === 'M') val *= 1e6;
  else if (suf === 'B') val *= 1e9;
  const count = Math.round(val);
  return { count, text: formatCompactPlays(count) };
}

function isDeezerBlankAvatar(url) {
  if (!url || typeof url !== 'string') return true;
  const u = url.trim();
  if (!u) return true;
  return /images\/artist\/(\/|d41d8cd98f00b204e9800998ecf8427e)/i.test(u);
}

function upgradeArtworkUrl(url) {
  if (!url || typeof url !== 'string') return '';
  let u = url.trim();
  if (isDeezerBlankAvatar(u)) return '';
  if (u.includes('mzstatic.com')) {
    u = u.replace(/\/\d+x\d+[^/.]*(\.[a-z]+)$/i, '/600x600bb$1');
  } else if (u.includes('googleusercontent.com') || u.includes('ggpht.com')) {
    u = u.replace(/=w\d+-h\d+[^&?]*/i, '=w600-h600-l90-rj').replace(/=s\d+[^&?]*/i, '=s600');
  } else if (u.includes('dzcdn.net')) {
    u = u.replace(/\/\d+x\d+-000000-80-0-0\.jpg/i, '/500x500-000000-80-0-0.jpg');
  }
  return u;
}

function cleanTitleForMatching(title) {
  return translitBasic(
    String(title || '')
      .replace(/\s*\((?:official|audio|video|lyrics|lyric|explicit|clean|feat\.?[^)]*|ft\.?[^)]*|remaster(?:ed)?[^)]*|deluxe[^)]*)\)/gi, '')
      .replace(/\s*\[(?:official|audio|video|lyrics|explicit|clean|remaster(?:ed)?[^\]]*)\]/gi, '')
      .replace(/\s*-\s*(?:single|ep)\s*$/i, '')
  );
}

function classifyReleaseType(recordType, trackCount, rawTitle = '') {
  const rt = String(recordType || '').toLowerCase();
  const titleStr = String(rawTitle || '');
  if (/\s*-\s*ep\b/i.test(titleStr) || rt === 'ep') return 'ep';
  if (/\s*-\s*single\b/i.test(titleStr) || rt === 'single') return (trackCount >= 2 && trackCount <= 6) ? 'ep' : 'single';
  if (trackCount === 1) return 'single';
  if (trackCount >= 2 && trackCount <= 6) return 'ep';
  return 'album';
}

function cleanReleaseTitle(title) {
  return String(title || '').replace(/\s*-\s*(?:Single|EP)\s*$/i, '').trim();
}

function artistNameMatches(candidateArtist, targetName) {
  const cNorm = translitBasic(candidateArtist);
  const tNorm = translitBasic(targetName);
  if (!cNorm || !tNorm) return false;
  if (cNorm === tNorm) return true;
  const cTight = cNorm.replace(/\s+/g, '');
  const tTight = tNorm.replace(/\s+/g, '');
  if (cTight && cTight === tTight) return true;
  const parts = String(candidateArtist || '').split(/[,;&/]|feat\.?|ft\.?|×| x /i).map(p => translitBasic(p)).filter(Boolean);
  return parts.some(p => p === tNorm || p.replace(/\s+/g, '') === tTight);
}

function parseYtmDuration(text) {
  if (!text || !/^\d+(:\d{1,2}){1,2}$/.test(text.trim())) return 0;
  return text.trim().split(':').map(Number).reduce((acc, n) => acc * 60 + n, 0);
}

function normCoverKey(u) {
  if (!u || typeof u !== 'string') return '';
  return u
    .replace(/^https?:\/\//i, '')
    .replace(/[?#].*$/, '')
    .replace(/=w\d+-h\d+[^/]*$/i, '')
    .replace(/=s\d+[^/]*$/i, '')
    .replace(/\/\d+x\d+[^/]*$/i, '')
    .replace(/-\d+x\d+-\d+-\d+\.(?:jpg|jpeg|png|webp)$/i, '')
    .toLowerCase();
}

function createNoctraBackendExt(deps) {
  const {
    ytmRequest,
    httpsJson,
    fetchItunesJson,
    itunesCountryParam,
    libraryPages,
    ytmArtist,
    findCachedFile,
    ytArtistCache,
    directYoutubeSearch,
    prefetchTrack,
    trimCache,
    getAlbumCache,
    setAlbumCache
  } = deps;

  const suggestCache = new Map();
  const searchPoolCache = new Map();
  const artistExtCache = new Map();
  const artistReleasesCache = new Map();
  const trackPlaysCache = new Map();

  const isTextExplicit = (s) => Boolean(libraryPages && typeof libraryPages.isExplicitText === 'function' && libraryPages.isExplicitText(s));
  const stripTopic = (s) => String(s || '').replace(/\s*-\s*Topic$/i, '').trim();

  function ytmSuggestionsRequest(input, timeoutMs = 2400) {
    return ytmRequest('music/get_search_suggestions', { input: String(input || '') }, timeoutMs);
  }

  function ytmBrowseRequest(browseId, params = '', timeoutMs = 6000) {
    const payload = { browseId };
    if (params) payload.params = params;
    return ytmRequest('browse', payload, timeoutMs);
  }

  function extractYtmCorrectedQuery(json) {
    try {
      const tabs = json?.contents?.tabbedSearchResultsRenderer?.tabs || [];
      const sections = tabs[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
      for (const sec of sections) {
        const items = sec?.itemSectionRenderer?.contents || [];
        for (const it of items) {
          const sr = it?.showingResultsForRenderer;
          if (sr?.correctedQuery?.runs) return sr.correctedQuery.runs.map(r => r.text).join('').trim();
          const dym = it?.didYouMeanRenderer;
          if (dym?.correctedQuery?.runs) return dym.correctedQuery.runs.map(r => r.text).join('').trim();
        }
      }
    } catch (_) {}
    return '';
  }

  function extractYtmContinuation(json) {
    try {
      const tabs = json?.contents?.tabbedSearchResultsRenderer?.tabs || [];
      const sections = tabs[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
      for (const sec of sections) {
        const conts = sec?.musicShelfRenderer?.continuations || [];
        for (const c of conts) {
          if (c?.nextContinuationData?.continuation) return c.nextContinuationData.continuation;
        }
      }
      const mscConts = json?.continuationContents?.musicShelfContinuation?.continuations || [];
      for (const c of mscConts) {
        if (c?.nextContinuationData?.continuation) return c.nextContinuationData.continuation;
      }
    } catch (_) {}
    return '';
  }

  function parseYtmBrowseSongsFromContents(items, fallbackArtist = '') {
    const out = [];
    for (const wrap of (items || [])) {
      const r = wrap && wrap.musicResponsiveListItemRenderer;
      if (!r) continue;
      const cols = r.flexColumns || [];
      const runsOf = (i) => (cols[i]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs) || [];
      const overlay = r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer;
      const videoId = r.playlistItemData?.videoId || overlay?.playNavigationEndpoint?.watchEndpoint?.videoId || '';
      if (!videoId || !/^[\w-]{11}$/.test(videoId)) continue;
      const title = runsOf(0).map(x => x.text).join('').trim();
      if (!title) continue;

      let artist = '';
      let album = '';
      let duration = 0;
      let plays = 0;
      let playsText = '';
      let artistId = '';
      for (let ci = 1; ci < cols.length; ci++) {
        const runs = runsOf(ci);
        if (!artistId && ytmArtist && typeof ytmArtist.artistRuns === 'function') {
          const ar = ytmArtist.artistRuns(runs)[0];
          if (ar && ar.id) artistId = ar.id;
        }
        const colStr = runs.map(x => x.text).join('').trim();
        if (!colStr) continue;
        const pm = colStr.match(/([\d.,]+\s*[KMB]?)\s*plays?/i);
        if (pm) {
          const parsed = parsePlayCountText(pm[1]);
          if (parsed.count > 0) { plays = parsed.count; playsText = parsed.text; }
          continue;
        }
        const parts = colStr.split('•').map(s => s.trim()).filter(Boolean);
        for (const p of parts) {
          const d = parseYtmDuration(p);
          if (d > 0) { duration = d; continue; }
          if (!artist && !/^(song|video)$/i.test(p)) artist = stripTopic(p);
          else if (!album && !/^(song|video)$/i.test(p) && !/\bviews?$/i.test(p)) album = p;
        }
      }
      const fixedCols = r.fixedColumns || [];
      for (const fc of fixedCols) {
        const ft = (fc?.musicResponsiveListItemFixedColumnRenderer?.text?.runs || []).map(x => x.text).join('').trim();
        const d = parseYtmDuration(ft);
        if (d > 0) duration = d;
      }
      const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
      let thumbnail = thumbs.length ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      thumbnail = thumbnail.replace(/=w\d+-h\d+[^&]*$/, '=w544-h544');
      const isExplicit = Boolean(
        (ytmArtist && typeof ytmArtist.explicitBadge === 'function' && ytmArtist.explicitBadge(r)) ||
        isTextExplicit(title)
      );
      if (duration && duration < 30) continue;
      out.push({
        id: videoId,
        title,
        artist: artist || fallbackArtist || 'Unknown Artist',
        ...(artistId ? { artistId } : {}),
        album,
        duration: duration || 180,
        durationMs: (duration || 180) * 1000,
        thumbnail,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        platform: 'youtube',
        isCached: false,
        ...(isExplicit ? { isExplicit: true } : {}),
        plays,
        playsText,
        listenersText: playsText
      });
    }
    return out;
  }

  function parseYtmSongsWithPlays(json) {
    const out = [];
    const tabs = json?.contents?.tabbedSearchResultsRenderer?.tabs || [];
    const sections = tabs[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
    for (const sec of sections) {
      const items = [
        ...(sec?.musicShelfRenderer?.contents || []),
        ...(sec?.itemSectionRenderer?.contents || []),
        ...(sec?.musicCardShelfRenderer?.contents || [])
      ];
      if (items.length) out.push(...parseYtmBrowseSongsFromContents(items, ''));
    }
    return out;
  }

  function parseYtmContinuationSongs(json) {
    const items = json?.continuationContents?.musicShelfContinuation?.contents || [];
    if (!items.length) return [];
    return parseYtmBrowseSongsFromContents(items, '');
  }

  function extractYtmSuggestionItems(json) {
    const queries = [];
    const artists = [];
    const tracks = [];
    try {
      const contents = json?.contents || [];
      for (const sec of contents) {
        const items = sec?.searchSuggestionsSectionRenderer?.contents || [];
        for (const it of items) {
          const sr = it?.searchSuggestionRenderer;
          if (sr?.navigationEndpoint?.searchEndpoint?.query) {
            queries.push(String(sr.navigationEndpoint.searchEndpoint.query).trim());
          } else if (sr?.suggestion?.runs) {
            queries.push(sr.suggestion.runs.map(r => r.text).join('').trim());
          }
          const m = it?.musicResponsiveListItemRenderer;
          if (m) {
            const cols = m.flexColumns || [];
            const colText = (i) => (cols[i]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []).map(r => r.text).join('').trim();
            const title = colText(0);
            const sub = colText(1);
            const thumbs = m.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
            const thumb = thumbs.length ? thumbs[thumbs.length - 1].url.replace(/=w\d+-h\d+[^&]*$/, '=w300-h300') : '';
            const browseId = m.navigationEndpoint?.browseEndpoint?.browseId || '';
            const vid = m.playlistItemData?.videoId || m.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId || '';
            if (browseId.startsWith('UC') && title) {
              const subParts = sub.split('•').map(s => s.trim());
              const statsPart = subParts.find(s => /monthly|subscriber/i.test(s)) || '';
              artists.push({ name: title, avatar: thumb, listenersText: statsPart, verified: /monthly|K|M/i.test(statsPart), browseId });
            } else if (vid && /^[\w-]{11}$/.test(vid) && title) {
              const parts = sub.split('•').map(s => s.trim()).filter(s => s && !/^(song|video)$/i.test(s));
              const artist = stripTopic(parts[0] || '') || 'Unknown Artist';
              tracks.push({
                id: vid,
                title,
                artist,
                duration: 180,
                thumbnail: thumb || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
                url: `https://www.youtube.com/watch?v=${vid}`,
                platform: 'youtube'
              });
            }
          }
        }
      }
    } catch (_) {}
    return { queries: [...new Set(queries.filter(Boolean))], artists, tracks };
  }

  function bestQueryTrackSimilarity(query, tracks) {
    if (!query || !Array.isArray(tracks) || tracks.length === 0) return 0;
    let best = 0;
    for (const t of tracks.slice(0, 6)) {
      if (!t) continue;
      best = Math.max(
        best,
        fuzzySimilarity(query, t.artist || ''),
        fuzzySimilarity(query, t.title || ''),
        fuzzySimilarity(query, `${t.artist || ''} ${t.title || ''}`)
      );
    }
    return best;
  }

  async function resolveFuzzyCorrection(qStr, ytmHint = '') {
    const cleanQ = String(qStr || '').trim();
    if (!cleanQ || cleanQ.length < 2) return '';
    if (ytmHint && translitBasic(ytmHint) !== translitBasic(cleanQ)) return ytmHint;

    const swapped = swapKeyboardLayout(cleanQ);
    const candidates = [];
    const pushCand = (text, bonus = 0, source = '') => {
      const t = String(text || '').trim();
      if (t) candidates.push({ text: t, bonus, source });
    };

    const jobs = [
      ytmSuggestionsRequest(cleanQ, 2200).then(j => {
        const parsed = extractYtmSuggestionItems(j);
        parsed.artists.forEach(a => pushCand(a.name, 0.14, 'ytm_artist'));
        parsed.queries.slice(0, 6).forEach(q => pushCand(q, 0.06, 'ytm_q'));
      }).catch(() => {}),
      httpsJson(`https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanQ)}&limit=6`, 2200).then(d => {
        (d?.data || []).forEach(a => pushCand(a.name, (a.nb_fan || 0) > 500 ? 0.12 : 0.06, 'dz_artist'));
      }).catch(() => {}),
      fetchItunesJson(`https://itunes.apple.com/search?term=${encodeURIComponent(cleanQ)}&entity=musicArtist&limit=5`).then(d => {
        (d?.results || []).forEach(a => pushCand(a.artistName, 0.08, 'it_artist'));
      }).catch(() => {})
    ];

    const words = cleanQ.split(/\s+/).filter(Boolean);
    if (words.length === 1 && cleanQ.length >= 4) {
      const prefix = cleanQ.slice(0, Math.max(3, Math.ceil(cleanQ.length * 0.6)));
      jobs.push(
        httpsJson(`https://api.deezer.com/search/artist?q=${encodeURIComponent(prefix)}&limit=10`, 2200).then(d => {
          (d?.data || []).forEach(a => pushCand(a.name, (a.nb_fan || 0) > 500 ? 0.12 : 0.06, 'dz_prefix'));
        }).catch(() => {}),
        ytmSuggestionsRequest(prefix, 2000).then(j => {
          const parsed = extractYtmSuggestionItems(j);
          parsed.artists.forEach(a => pushCand(a.name, 0.14, 'ytm_prefix_artist'));
          parsed.queries.slice(0, 6).forEach(q => pushCand(q, 0.06, 'ytm_prefix_q'));
        }).catch(() => {})
      );
    }

    if (swapped && swapped.toLowerCase() !== cleanQ.toLowerCase()) {
      jobs.push(
        ytmSuggestionsRequest(swapped, 2200).then(j => {
          const parsed = extractYtmSuggestionItems(j);
          parsed.artists.forEach(a => pushCand(a.name, 0.22, 'swap_ytm_artist'));
          parsed.queries.slice(0, 4).forEach(q => pushCand(q, 0.15, 'swap_ytm_q'));
        }).catch(() => {}),
        httpsJson(`https://api.deezer.com/search/artist?q=${encodeURIComponent(swapped)}&limit=5`, 2200).then(d => {
          (d?.data || []).forEach(a => pushCand(a.name, 0.20, 'swap_dz_artist'));
        }).catch(() => {})
      );
    }

    await Promise.all(jobs);

    const qNorm = translitBasic(cleanQ);
    const swapNorm = swapped ? translitBasic(swapped) : '';
    let bestText = '';
    let bestScore = 0;

    for (const c of candidates) {
      const cNorm = translitBasic(c.text);
      if (!cNorm || cNorm === qNorm) continue;
      const simOrig = fuzzySimilarity(cleanQ, c.text);
      const simSwap = (c.source.startsWith('swap_') && swapNorm) ? fuzzySimilarity(swapped, c.text) : 0;
      const baseSim = Math.max(simOrig, simSwap);
      if (baseSim < 0.62) continue;
      const score = baseSim + c.bonus;
      if (score > bestScore) {
        bestScore = score;
        bestText = c.text;
      }
    }
    return bestText;
  }

  async function handleSearchSuggestions(req, res, rawQuery) {
    const qStr = String(rawQuery || '').trim();
    if (!qStr) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, query: qStr, correctedQuery: '', artists: [], tracks: [], albums: [], queries: [] }));
    }

    const cacheKey = qStr.toLowerCase();
    const cached = suggestCache.get(cacheKey);
    if (cached && (Date.now() - cached.ts < 120000)) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(cached.data));
    }

    const swapped = swapKeyboardLayout(qStr);
    const artistsMap = new Map();
    const tracksMap = new Map();
    const albumsMap = new Map();
    const queriesSet = new Set();

    const addArtist = (a, baseScore = 0) => {
      if (!a || !a.name) return;
      const key = translitBasic(a.name);
      if (!key) return;
      const sim = Math.max(fuzzySimilarity(qStr, a.name), swapped ? fuzzySimilarity(swapped, a.name) * 0.96 : 0);
      const popFans = Number(a.fans) || 0;
      const hasStats = popFans > 0 || Boolean(a.listenersText);
      const popBonus = hasStats ? Math.min(36, Math.log10(Math.max(10, popFans + 1)) * 8.2) : -12;
      const score = sim * 100 + baseScore + (sim >= 0.68 ? popBonus : Math.min(12, popBonus));
      const prev = artistsMap.get(key);
      if (!prev || score > prev._score || (!prev.avatar && a.avatar)) {
        artistsMap.set(key, {
          name: prev?.name || a.name,
          avatar: a.avatar || prev?.avatar || '',
          fans: Math.max(popFans, prev?.fans || 0),
          listenersText: a.listenersText || prev?.listenersText || '',
          verified: Boolean(a.verified || prev?.verified),
          browseId: a.browseId || prev?.browseId || '',
          _sim: Math.max(sim, prev?._sim || 0),
          _score: Math.max(score, prev?._score || 0)
        });
      }
    };

    const addTrack = (t, baseScore = 0) => {
      if (!t || !t.title) return;
      const key = `${translitBasic(t.artist || '')}::${translitBasic(t.title)}`;
      const sim = Math.max(
        fuzzySimilarity(qStr, t.title),
        fuzzySimilarity(qStr, `${t.artist || ''} ${t.title}`),
        swapped ? fuzzySimilarity(swapped, `${t.artist || ''} ${t.title}`) * 0.95 : 0
      );
      const score = sim * 100 + baseScore + (t.plays ? Math.min(18, Math.log10(t.plays + 1) * 2.4) : 0);
      const prev = tracksMap.get(key);
      if (!prev || score > prev._score || (!prev.plays && t.plays)) {
        tracksMap.set(key, {
          ...t,
          plays: Math.max(t.plays || 0, prev?.plays || 0),
          playsText: t.playsText || prev?.playsText || '',
          listenersText: t.playsText || prev?.listenersText || '',
          _score: Math.max(score, prev?._score || 0)
        });
      }
    };

    const addAlbum = (alb) => {
      if (!alb || !alb.title) return;
      const key = `${translitBasic(alb.artist || '')}::${translitBasic(alb.title)}`;
      if (!albumsMap.has(key)) {
        const sim = Math.max(fuzzySimilarity(qStr, alb.title), fuzzySimilarity(qStr, `${alb.artist || ''} ${alb.title}`));
        albumsMap.set(key, { ...alb, _score: sim * 100 });
      }
    };

    const tasks = [
      ytmSuggestionsRequest(qStr, 2000).then(j => {
        const parsed = extractYtmSuggestionItems(j);
        parsed.queries.forEach(q => queriesSet.add(q));
        parsed.artists.forEach(a => addArtist(a, 18));
        parsed.tracks.forEach(t => addTrack(t, 16));
      }).catch(() => {}),
      httpsJson(`https://api.deezer.com/search/artist?q=${encodeURIComponent(qStr)}&limit=5`, 2000).then(d => {
        (d?.data || []).forEach(a => addArtist({
          name: a.name,
          avatar: upgradeArtworkUrl(a.picture_medium || a.picture_big || ''),
          fans: a.nb_fan || 0,
          verified: (a.nb_fan || 0) > 10000
        }, 10));
      }).catch(() => {}),
      httpsJson(`https://api.deezer.com/search/track?q=${encodeURIComponent(qStr)}&limit=6`, 2000).then(d => {
        (d?.data || []).forEach(item => addTrack({
          id: `dz_${item.id}`,
          title: item.title || '',
          artist: item.artist?.name || '',
          album: item.album?.title || '',
          duration: item.duration || 180,
          thumbnail: upgradeArtworkUrl(item.album?.cover_medium || item.album?.cover_big || ''),
          url: `https://www.youtube.com/results?search_query=${encodeURIComponent((item.artist?.name || '') + ' - ' + (item.title || '') + ' official audio')}`,
          searchQuery: `${item.artist?.name || ''} - ${item.title || ''} official audio`,
          platform: 'youtube',
          isExplicit: Boolean(item.explicit_lyrics)
        }, 8));
      }).catch(() => {})
    ];

    if (!/\s/.test(qStr) && qStr.length >= 4) {
      const prefix = qStr.slice(0, Math.max(3, Math.ceil(qStr.length * 0.6)));
      tasks.push(
        httpsJson(`https://api.deezer.com/search/artist?q=${encodeURIComponent(prefix)}&limit=8`, 2000).then(d => {
          (d?.data || []).forEach(a => {
            if (fuzzySimilarity(qStr, a.name) >= 0.62) {
              addArtist({
                name: a.name,
                avatar: upgradeArtworkUrl(a.picture_medium || a.picture_big || ''),
                fans: a.nb_fan || 0,
                verified: (a.nb_fan || 0) > 10000
              }, 14);
            }
          });
        }).catch(() => {})
      );
    }

    if (qStr.length >= 3) {
      tasks.push(
        httpsJson(`https://api.deezer.com/search/album?q=${encodeURIComponent(qStr)}&limit=4`, 2000).then(d => {
          (d?.data || []).forEach(a => addAlbum({
            id: String(a.id),
            title: a.title || '',
            artist: a.artist?.name || '',
            cover: upgradeArtworkUrl(a.cover_medium || a.cover_big || ''),
            trackCount: a.nb_tracks || 0,
            source: 'deezer'
          }));
        }).catch(() => {})
      );
    }

    if (swapped && swapped.toLowerCase() !== qStr.toLowerCase() && qStr.length >= 3) {
      tasks.push(
        ytmSuggestionsRequest(swapped, 1800).then(j => {
          const parsed = extractYtmSuggestionItems(j);
          parsed.queries.slice(0, 4).forEach(q => queriesSet.add(q));
          parsed.artists.forEach(a => addArtist(a, 15));
          parsed.tracks.forEach(t => addTrack(t, 12));
        }).catch(() => {}),
        httpsJson(`https://api.deezer.com/search/artist?q=${encodeURIComponent(swapped)}&limit=4`, 1800).then(d => {
          (d?.data || []).forEach(a => addArtist({
            name: a.name,
            avatar: upgradeArtworkUrl(a.picture_medium || a.picture_big || ''),
            fans: a.nb_fan || 0,
            verified: (a.nb_fan || 0) > 10000
          }, 12));
        }).catch(() => {})
      );
    }

    await Promise.all(tasks);

    const artists = [...artistsMap.values()].sort((a, b) => b._score - a._score).slice(0, 4).map(({ _score, _sim, ...rest }) => rest);
    const tracks = [...tracksMap.values()].sort((a, b) => b._score - a._score).slice(0, 5).map(({ _score, ...rest }) => rest);
    const albums = [...albumsMap.values()].sort((a, b) => b._score - a._score).slice(0, 3).map(({ _score, ...rest }) => rest);
    const queries = [...queriesSet].filter(q => translitBasic(q) !== translitBasic(qStr)).slice(0, 6);

    let correctedQuery = '';
    const qTrans = translitBasic(qStr);
    if (artists[0]) {
      const aTrans = translitBasic(artists[0].name);
      const simA = fuzzySimilarity(qStr, artists[0].name);
      const simSwapA = swapped ? fuzzySimilarity(swapped, artists[0].name) : 0;
      if (aTrans !== qTrans && !aTrans.startsWith(qTrans) && (simA >= 0.65 || simSwapA >= 0.72)) {
        correctedQuery = artists[0].name;
      }
    }
    if (!correctedQuery && swapped && queries[0] && fuzzySimilarity(swapped, queries[0]) >= 0.75 && fuzzySimilarity(qStr, queries[0]) < 0.5) {
      correctedQuery = queries[0];
    }

    const payload = { success: true, query: qStr, correctedQuery, artists, tracks, albums, queries };
    suggestCache.set(cacheKey, { ts: Date.now(), data: payload });
    boundMap(suggestCache, 60);

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(payload));
  }

  function dedupeTracks(list) {
    const seen = new Set();
    const out = [];
    for (const t of (list || [])) {
      if (!t || !t.title) continue;
      const k = t.id || `${translitBasic(t.artist)}::${translitBasic(t.title)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(t);
    }
    return out;
  }

  async function handleEnhancedYtmSearch(req, res, query, platform = 'ytmusic', limit = 20, offset = 0) {
    limit = Math.max(1, Math.min(50, parseInt(limit, 10) || 20));
    offset = Math.max(0, parseInt(offset, 10) || 0);
    const qStr = String(query || '').trim();
    if (!qStr) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, tracks: [], hasMore: false }));
    }

    const poolKey = `${platform}:${qStr.toLowerCase()}`;
    let entry = searchPoolCache.get(poolKey);
    if (entry && (Date.now() - entry.ts > 300000)) {
      searchPoolCache.delete(poolKey);
      entry = null;
    }

    if (!entry) {
      let pool = [];
      let correctedQuery = '';
      let continuation = '';
      let ytmHint = '';

      if (platform === 'youtube') {
        try {
          pool = dedupeTracks(await directYoutubeSearch(qStr) || []);
        } catch (_) {}
        if (pool.length === 0 || bestQueryTrackSimilarity(qStr, pool) < 0.56) {
          const corr = await resolveFuzzyCorrection(qStr).catch(() => '');
          if (corr && translitBasic(corr) !== translitBasic(qStr)) {
            const alt = dedupeTracks(await directYoutubeSearch(corr).catch(() => []) || []);
            if (alt.length > 0 && bestQueryTrackSimilarity(corr, alt) > bestQueryTrackSimilarity(qStr, pool)) {
              correctedQuery = corr;
              pool = dedupeTracks([...alt, ...pool]);
            }
          }
        }
      } else {
        // ytmusic primary
        try {
          const ytmJson = await ytmRequest('search', { query: qStr, params: YTM_SONGS_PARAMS }, 8000);
          ytmHint = extractYtmCorrectedQuery(ytmJson);
          continuation = extractYtmContinuation(ytmJson);
          pool = dedupeTracks(parseYtmSongsWithPlays(ytmJson));
          if (pool.length === 0) {
            const vidJson = await ytmRequest('search', { query: qStr, params: YTM_VIDEOS_PARAMS }, 7000).catch(() => null);
            if (vidJson) {
              continuation = continuation || extractYtmContinuation(vidJson);
              pool = dedupeTracks(parseYtmSongsWithPlays(vidJson));
            }
          }
        } catch (_) {}

        if (pool.length === 0) {
          try { pool = dedupeTracks(await directYoutubeSearch(qStr, true) || []); } catch (_) {}
        }

        const rawBestSim = bestQueryTrackSimilarity(qStr, pool);
        const topRawPlays = pool.slice(0, 2).reduce((mx, t) => Math.max(mx, Number(t?.plays) || 0), 0);
        const looksObscureTypo = pool.length > 0 && topRawPlays > 0 && topRawPlays < 500 && qStr.length >= 4;
        if (ytmHint && translitBasic(ytmHint) !== translitBasic(qStr)) {
          correctedQuery = ytmHint;
        }
        if (pool.length === 0 || rawBestSim < 0.60 || looksObscureTypo) {
          const corr = await resolveFuzzyCorrection(qStr, ytmHint).catch(() => '');
          if (corr && translitBasic(corr) !== translitBasic(qStr)) {
            try {
              const corrJson = await ytmRequest('search', { query: corr, params: YTM_SONGS_PARAMS }, 6500);
              const corrSongs = dedupeTracks(parseYtmSongsWithPlays(corrJson));
              const topCorrPlays = corrSongs.slice(0, 3).reduce((mx, t) => Math.max(mx, Number(t?.plays) || 0), 0);
              const muchMorePopular = looksObscureTypo && topCorrPlays >= Math.max(2000, topRawPlays * 25);
              if (corrSongs.length > 0 && (pool.length === 0 || muchMorePopular || bestQueryTrackSimilarity(corr, corrSongs) >= rawBestSim + 0.08)) {
                correctedQuery = corr;
                continuation = extractYtmContinuation(corrJson) || continuation;
                pool = dedupeTracks([...corrSongs, ...pool]);
              }
            } catch (_) {}
          }
        }
      }

      if (pool.length === 0) {
        try {
          const dz = await httpsJson(`https://api.deezer.com/search/track?q=${encodeURIComponent(correctedQuery || qStr)}&limit=25`, 4500);
          pool = (dz?.data || []).map(item => ({
            id: `dz_${item.id}`,
            title: item.title || '',
            artist: item.artist?.name || 'Unknown Artist',
            album: item.album?.title || '',
            duration: item.duration || 180,
            thumbnail: upgradeArtworkUrl(item.album?.cover_big || item.album?.cover_medium || ''),
            url: `https://www.youtube.com/results?search_query=${encodeURIComponent((item.artist?.name || '') + ' - ' + (item.title || '') + ' official audio')}`,
            searchQuery: `${item.artist?.name || ''} - ${item.title || ''} official audio`,
            platform: 'youtube',
            isCached: false,
            ...(item.explicit_lyrics ? { isExplicit: true } : {})
          }));
        } catch (_) {}
      }

      entry = { tracks: pool, correctedQuery, continuation, ts: Date.now() };
      searchPoolCache.set(poolKey, entry);
      boundMap(searchPoolCache, 50);
    }

    // Continuation pagination when user clicks "Show more (+20)"
    let loops = 0;
    while (platform === 'ytmusic' && offset + limit > entry.tracks.length && entry.continuation && loops < 2) {
      loops++;
      try {
        const nextJson = await ytmRequest('search', { continuation: entry.continuation }, 7000);
        const nextCont = extractYtmContinuation(nextJson);
        const more = parseYtmContinuationSongs(nextJson);
        entry.continuation = (nextCont && nextCont !== entry.continuation) ? nextCont : '';
        if (more.length > 0) {
          const prevLen = entry.tracks.length;
          entry.tracks = dedupeTracks([...entry.tracks, ...more]);
          if (entry.tracks.length === prevLen && !entry.continuation) break;
        } else {
          break;
        }
      } catch (_) {
        entry.continuation = '';
        break;
      }
    }

    const sliced = entry.tracks.slice(offset, offset + limit);
    await Promise.all(sliced.map(async (t) => {
      if (t.artist && t.id && ytArtistCache) {
        ytArtistCache.set(t.id, t.artist);
        if (trimCache) trimCache(ytArtistCache, 2000);
      }
      if (t.id && findCachedFile) {
        t.isCached = !!(await findCachedFile(t.id).catch(() => null));
      }
    }));

    if (offset === 0 && sliced[0] && sliced[0].url && prefetchTrack) {
      setTimeout(() => prefetchTrack(sliced[0].url, sliced[0].id, sliced[0].platform || 'youtube').catch(() => {}), 80);
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      tracks: sliced,
      hasMore: Boolean(offset + limit < entry.tracks.length || entry.continuation),
      correctedQuery: entry.correctedQuery || '',
      originalQuery: qStr
    }));
  }

  function parseYtmBrowseReleasesFromItems(items, fallbackArtist = '', defaultType = 'album') {
    const out = [];
    for (const wrap of (items || [])) {
      const card = wrap && wrap.musicTwoRowItemRenderer;
      if (!card) continue;
      const title = (card.title?.runs || []).map(r => r.text).join('').trim();
      const browseId = card.navigationEndpoint?.browseEndpoint?.browseId || '';
      if (!title || !browseId) continue;
      const subRuns = (card.subtitle?.runs || []).map(r => r.text).join('').trim();
      const yearMatch = subRuns.match(/\b(19\d{2}|20\d{2})\b/);
      const year = yearMatch ? yearMatch[1] : '';
      const isEp = /\bEP\b/i.test(subRuns);
      const isSingle = /\bSingle\b/i.test(subRuns);
      const recordType = isEp ? 'ep' : (isSingle ? 'single' : defaultType);
      const thumbs = card.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
      const cover = thumbs.length ? upgradeArtworkUrl(thumbs[thumbs.length - 1].url) : '';
      out.push({
        id: `ytm_${browseId}`,
        title: cleanReleaseTitle(title),
        artist: fallbackArtist,
        cover,
        year,
        releaseDate: year ? `${year}-01-01` : '',
        trackCount: recordType === 'single' ? 1 : 0,
        recordType,
        source: 'ytmusic'
      });
    }
    return out;
  }

  async function fetchItunesArtistReleases(artistName, includeSingles = true) {
    if (!artistName || !artistName.trim()) return [];
    try {
      const country = typeof itunesCountryParam === 'function' ? itunesCountryParam() : '';
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(artistName)}&entity=album&limit=50${country}`;
      const data = await fetchItunesJson(url);
      const results = (data && Array.isArray(data.results)) ? data.results : [];
      return results
        .filter(r => r && artistNameMatches(r.artistName || '', artistName) && (includeSingles ? (r.trackCount || 0) >= 1 : (r.trackCount || 0) >= 2))
        .map(r => {
          const tc = r.trackCount || 0;
          const releaseDate = r.releaseDate ? String(r.releaseDate).slice(0, 10) : '';
          return {
            id: String(r.collectionId),
            title: cleanReleaseTitle(r.collectionName),
            rawTitle: r.collectionName || '',
            artist: r.artistName || artistName,
            cover: upgradeArtworkUrl(r.artworkUrl100 || ''),
            year: releaseDate ? releaseDate.slice(0, 4) : '',
            releaseDate,
            trackCount: tc,
            recordType: classifyReleaseType('', tc, r.collectionName || ''),
            explicit: r.collectionExplicitness === 'explicit',
            source: 'itunes'
          };
        });
    } catch (_) {
      return [];
    }
  }

  async function fetchYtmArtistCatalog(cleanName, preferredId = '') {
    const empty = { name: '', avatar: '', banner: '', monthlyAudience: 0, monthlyAudienceText: '', subscribers: 0, subscribersText: '', tracks: [], albums: [], singles: [] };
    if (!cleanName) return empty;
    try {
      const matchedChannels = [];
      if (preferredId && /^UC[\w-]+$/.test(preferredId)) {
        matchedChannels.push({ browseId: preferredId, name: cleanName, avatar: '', monthlyAudience: 0, subscribers: 0 });
      }
      const searchJson = await ytmRequest('search', { query: cleanName, params: YTM_ARTISTS_PARAMS }, 5500).catch(() => null);
      const shelves = searchJson?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
      const targetTrans = translitBasic(cleanName);

      for (const s of shelves) {
        for (const it of (s?.musicShelfRenderer?.contents || [])) {
          const m = it?.musicResponsiveListItemRenderer;
          if (!m) continue;
          const browseId = m.navigationEndpoint?.browseEndpoint?.browseId || '';
          if (!browseId || !browseId.startsWith('UC')) continue;
          if (matchedChannels.some(c => c.browseId === browseId)) continue;
          const cols = (m.flexColumns || []).map(c => (c?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []).map(r => r.text).join('').trim());
          const candName = cols[0] || '';
          const candNorm = translitBasic(stripTopic(candName));
          if (!candNorm) continue;
          if (candNorm === targetTrans || (matchedChannels.length === 0 && fuzzySimilarity(cleanName, candName) >= 0.86)) {
            const statsCol = cols[1] || '';
            const maMatch = statsCol.match(/([\d.,]+\s*[KMB]?)\s*monthly\s*audience/i);
            const subMatch = statsCol.match(/([\d.,]+\s*[KMB]?)\s*subscribers?/i);
            const thumbs = m.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
            const avatar = thumbs.length ? upgradeArtworkUrl(thumbs[thumbs.length - 1].url) : '';
            matchedChannels.push({
              browseId,
              name: candName,
              avatar,
              monthlyAudience: maMatch ? parsePlayCountText(maMatch[1]).count : 0,
              monthlyAudienceText: maMatch ? parsePlayCountText(maMatch[1]).text : '',
              subscribers: subMatch ? parsePlayCountText(subMatch[1]).count : 0,
              subscribersText: subMatch ? parsePlayCountText(subMatch[1]).text : ''
            });
            if (matchedChannels.length >= 2) break;
          }
        }
        if (matchedChannels.length >= 2) break;
      }

      if (!matchedChannels.length) return empty;
      const out = { ...empty, name: matchedChannels[0].name, avatar: matchedChannels[0].avatar };
      const browseResults = await Promise.all(matchedChannels.map(ch => ytmBrowseRequest(ch.browseId, '', 6000).catch(() => null)));

      const extraReleaseBrowseCalls = [];
      let songsMoreEndpoint = null;

      for (let idx = 0; idx < matchedChannels.length; idx++) {
        const ch = matchedChannels[idx];
        const bJson = browseResults[idx];
        out.monthlyAudience = Math.max(out.monthlyAudience, ch.monthlyAudience || 0);
        if (ch.monthlyAudienceText && !out.monthlyAudienceText) out.monthlyAudienceText = ch.monthlyAudienceText;
        out.subscribers = Math.max(out.subscribers, ch.subscribers || 0);
        if (ch.subscribersText && !out.subscribersText) out.subscribersText = ch.subscribersText;
        if (!bJson) continue;

        const hdr = bJson.header?.musicImmersiveHeaderRenderer || bJson.header?.musicVisualHeaderRenderer || {};
        const hdrThumbs = hdr.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || hdr.foregroundThumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        if (hdrThumbs.length) {
          const bestThumb = upgradeArtworkUrl(hdrThumbs[hdrThumbs.length - 1].url);
          if (!out.banner) out.banner = bestThumb;
          if (!out.avatar) out.avatar = bestThumb;
        }
        const hdrMa = (hdr.monthlyListenerCount?.runs || []).map(r => r.text).join('');
        if (hdrMa) {
          const parsedMa = parsePlayCountText(hdrMa);
          if (parsedMa.count > out.monthlyAudience) {
            out.monthlyAudience = parsedMa.count;
            out.monthlyAudienceText = parsedMa.text;
          }
        }
        const hdrSub = (hdr.subscriptionButton?.subscribeButtonRenderer?.subscriberCountText?.runs || []).map(r => r.text).join('');
        if (hdrSub) {
          const parsedSub = parsePlayCountText(hdrSub);
          if (parsedSub.count > out.subscribers) {
            out.subscribers = parsedSub.count;
            out.subscribersText = parsedSub.text;
          }
        }

        const sections = bJson.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
        for (const sec of sections) {
          if (sec.musicShelfRenderer) {
            const sh = sec.musicShelfRenderer;
            const shTitle = (sh.title?.runs || []).map(r => r.text).join('').toLowerCase();
            if (shTitle.includes('song')) {
              out.tracks.push(...parseYtmBrowseSongsFromContents(sh.contents, out.name || cleanName));
              const moreEp = sh.bottomEndpoint?.browseEndpoint;
              if (!songsMoreEndpoint && moreEp?.browseId) songsMoreEndpoint = moreEp;
            }
          }
          if (sec.musicCarouselShelfRenderer) {
            const sh = sec.musicCarouselShelfRenderer;
            const hdrObj = sh.header?.musicCarouselShelfBasicHeaderRenderer;
            const shTitle = (hdrObj?.title?.runs || []).map(r => r.text).join('').toLowerCase();
            const moreEp = hdrObj?.moreContentButton?.buttonRenderer?.navigationEndpoint?.browseEndpoint;
            if (shTitle.includes('album') && !shTitle.includes('single')) {
              out.albums.push(...parseYtmBrowseReleasesFromItems(sh.contents, out.name || cleanName, 'album'));
              if (moreEp?.browseId && extraReleaseBrowseCalls.length < 3) {
                extraReleaseBrowseCalls.push({ browseId: moreEp.browseId, params: moreEp.params || '', kind: 'album' });
              }
            } else if (shTitle.includes('single') || shTitle.includes('ep')) {
              out.singles.push(...parseYtmBrowseReleasesFromItems(sh.contents, out.name || cleanName, 'single'));
              if (moreEp?.browseId && extraReleaseBrowseCalls.length < 3) {
                extraReleaseBrowseCalls.push({ browseId: moreEp.browseId, params: moreEp.params || '', kind: 'single' });
              }
            }
          }
        }
      }

      const expandJobs = [];
      if (songsMoreEndpoint?.browseId) {
        expandJobs.push(
          ytmBrowseRequest(songsMoreEndpoint.browseId, songsMoreEndpoint.params || '', 5000).then(moreJson => {
            const secs = moreJson?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
            for (const sec of secs) {
              const list = sec?.musicPlaylistShelfRenderer?.contents || sec?.musicShelfRenderer?.contents || [];
              if (list.length) out.tracks.push(...parseYtmBrowseSongsFromContents(list, out.name || cleanName));
            }
          }).catch(() => {})
        );
      }
      for (const call of extraReleaseBrowseCalls) {
        expandJobs.push(
          ytmBrowseRequest(call.browseId, call.params, 4500).then(moreJson => {
            const secs = moreJson?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
            for (const sec of secs) {
              const items = sec?.gridRenderer?.items || sec?.musicCarouselShelfRenderer?.contents || [];
              if (!items.length) continue;
              const parsed = parseYtmBrowseReleasesFromItems(items, out.name || cleanName, call.kind);
              if (call.kind === 'album') out.albums.push(...parsed);
              else out.singles.push(...parsed);
            }
          }).catch(() => {})
        );
      }
      if (expandJobs.length) await Promise.all(expandJobs);
      return out;
    } catch (_) {
      return empty;
    }
  }

  async function enrichArtistProfile(baseArtist, rawName, preferredId = '') {
    const cleanName = String(rawName || (baseArtist && baseArtist.name) || '').replace(/ - Topic|VEVO|Official|Records/gi, '').trim();
    if (!cleanName) return baseArtist;

    const cacheKey = `${cleanName.toLowerCase()}::${preferredId || ''}`;
    const cached = artistExtCache.get(cacheKey);
    if (cached && (Date.now() - cached.ts < 20 * 60 * 1000)) return cached.data;

    const targetTrans = translitBasic(cleanName);
    const normClean = cleanName.toLowerCase();

    const [dzSearch, ytmCatalog, itunesReleases, ytmSearchJson] = await Promise.all([
      httpsJson(`https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanName)}&limit=10`, 4200).catch(() => null),
      fetchYtmArtistCatalog(cleanName, preferredId).catch(() => null),
      fetchItunesArtistReleases(cleanName, true).catch(() => []),
      ytmRequest('search', { query: cleanName, params: YTM_SONGS_PARAMS }, 4500).catch(() => null)
    ]);

    const ytmSearchSongs = ytmSearchJson ? parseYtmSongsWithPlays(ytmSearchJson) : [];
    const candidates = (dzSearch && Array.isArray(dzSearch.data)) ? dzSearch.data : [];
    let matchingDz = candidates.filter(c => c && (String(c.name || '').toLowerCase() === normClean || translitBasic(c.name) === targetTrans));
    if (!matchingDz.length && candidates.length) {
      const best = candidates.find(c => c && fuzzySimilarity(cleanName, c.name) >= 0.85);
      if (best) matchingDz = [best];
    }

    const dzTracks = [];
    const dzAlbums = [];
    const dzSingles = [];
    let dzFans = 0;
    let dzAvatar = '';
    let resolvedName = (baseArtist && baseArtist.name) || cleanName;

    if (matchingDz.length > 0) {
      const orderedDz = matchingDz.slice(0, 3);
      resolvedName = orderedDz[0].name || resolvedName;
      dzAvatar = upgradeArtworkUrl(orderedDz[0].picture_xl || orderedDz[0].picture_big || orderedDz[0].picture_medium || '');
      dzFans = orderedDz.reduce((sum, c) => sum + (Number(c.nb_fan) || 0), 0);

      const dzFetches = await Promise.all(orderedDz.map(async (prof) => {
        const [topData, albData] = await Promise.all([
          httpsJson(`https://api.deezer.com/artist/${prof.id}/top?limit=80`, 4200).catch(() => null),
          httpsJson(`https://api.deezer.com/artist/${prof.id}/albums?limit=60`, 4200).catch(() => null)
        ]);
        return { prof, topData, albData };
      }));

      for (const { prof, topData, albData } of dzFetches) {
        for (const item of (topData?.data || [])) {
          if (!item || !item.title) continue;
          if (!(item.artist?.id === prof.id || (item.contributors || []).some(c => c && c.id === prof.id) || artistNameMatches(item.artist?.name || '', cleanName))) continue;
          const dur = item.duration || 180;
          dzTracks.push({
            id: `dz_${item.id}`,
            title: item.title,
            artist: item.artist?.name || resolvedName,
            album: item.album?.title || '',
            duration: dur,
            durationMs: dur * 1000,
            thumbnail: upgradeArtworkUrl(item.album?.cover_big || item.album?.cover_medium || dzAvatar),
            url: `https://www.youtube.com/results?search_query=${encodeURIComponent((item.artist?.name || resolvedName) + ' - ' + item.title + ' official audio')}`,
            searchQuery: `${item.artist?.name || resolvedName} - ${item.title} official audio`,
            platform: 'youtube',
            isCached: false,
            ...(item.explicit_lyrics || isTextExplicit(item.title) ? { isExplicit: true } : {}),
            plays: 0,
            playsText: '',
            listenersText: ''
          });
        }
        for (const a of (albData?.data || [])) {
          if (!a || !a.title) continue;
          const tc = Number(a.nb_tracks) || 0;
          const releaseDate = a.release_date ? String(a.release_date).slice(0, 10) : '';
          const rType = classifyReleaseType(a.record_type, tc, a.title);
          const cov = upgradeArtworkUrl(a.cover_xl || a.cover_big || a.cover_medium || '');
          const cleanedT = cleanReleaseTitle(a.title);
          if (rType === 'single' && tc <= 1) {
            dzSingles.push({
              id: String(a.id),
              title: cleanedT,
              artist: prof.name || resolvedName,
              cover: cov,
              year: releaseDate ? releaseDate.slice(0, 4) : '',
              releaseDate,
              trackCount: 1,
              recordType: 'single',
              source: 'deezer'
            });
          } else {
            dzAlbums.push({
              id: String(a.id),
              title: cleanedT,
              artist: prof.name || resolvedName,
              cover: cov,
              year: releaseDate ? releaseDate.slice(0, 4) : '',
              releaseDate,
              trackCount: tc,
              recordType: rType,
              source: 'deezer'
            });
          }
        }
      }
    }

    // Merge tracks with real YTM plays & direct 11-char videoIds
    const ytmAllSongs = [
      ...(ytmCatalog?.tracks || []),
      ...((baseArtist && Array.isArray(baseArtist.tracks)) ? baseArtist.tracks : []),
      ...ytmSearchSongs.filter(st => st && artistNameMatches(st.artist || '', cleanName))
    ];

    const ytmByTitle = new Map();
    for (const yt of ytmAllSongs) {
      const k = cleanTitleForMatching(yt.title);
      if (!k) continue;
      const prev = ytmByTitle.get(k);
      if (!prev || (yt.plays || 0) > (prev.plays || 0) || (!/^[\w-]{11}$/.test(String(prev.id || '')) && /^[\w-]{11}$/.test(String(yt.id || '')))) {
        ytmByTitle.set(k, yt);
      }
    }

    const mergedTracksMap = new Map();
    const upsertTrack = (tr) => {
      if (!tr || !tr.title) return;
      const key = cleanTitleForMatching(tr.title);
      if (!key) return;
      const ytmMatch = ytmByTitle.get(key);
      const enriched = { ...tr };
      if (ytmMatch) {
        if ((ytmMatch.plays || 0) > (enriched.plays || 0)) {
          enriched.plays = ytmMatch.plays;
          enriched.playsText = ytmMatch.playsText || formatCompactPlays(ytmMatch.plays);
          enriched.listenersText = enriched.playsText;
        }
        if (!/^[\w-]{11}$/.test(String(enriched.id || '')) && /^[\w-]{11}$/.test(String(ytmMatch.id || ''))) {
          enriched.id = ytmMatch.id;
          enriched.url = `https://www.youtube.com/watch?v=${ytmMatch.id}`;
          enriched.platform = 'youtube';
          if (ytmMatch.duration && (!enriched.duration || enriched.duration === 180)) {
            enriched.duration = ytmMatch.duration;
            enriched.durationMs = ytmMatch.duration * 1000;
          }
        }
        if (!enriched.thumbnail && ytmMatch.thumbnail) enriched.thumbnail = ytmMatch.thumbnail;
      }
      const prev = mergedTracksMap.get(key);
      if (!prev) {
        mergedTracksMap.set(key, enriched);
      } else {
        if ((enriched.plays || 0) > (prev.plays || 0)) {
          prev.plays = enriched.plays;
          prev.playsText = enriched.playsText;
          prev.listenersText = enriched.listenersText;
        }
        if (!/^[\w-]{11}$/.test(String(prev.id || '')) && /^[\w-]{11}$/.test(String(enriched.id || ''))) {
          prev.id = enriched.id;
          prev.url = enriched.url;
          prev.platform = 'youtube';
        }
        if (enriched.isExplicit) prev.isExplicit = true;
        if (!prev.thumbnail && enriched.thumbnail) prev.thumbnail = enriched.thumbnail;
      }
    };

    for (const t of (ytmCatalog?.tracks || [])) upsertTrack(t);
    for (const t of ((baseArtist && baseArtist.tracks) || [])) upsertTrack(t);
    for (const t of dzTracks) upsertTrack(t);
    for (const t of ytmAllSongs) upsertTrack(t);

    const tracks = [...mergedTracksMap.values()].sort((a, b) => (b.plays || 0) - (a.plays || 0)).slice(0, 100);

    // Merge Albums & EPs across Deezer + iTunes + YTM
    const albumMap = new Map();
    const upsertAlbum = (alb) => {
      if (!alb || !alb.title) return;
      if (alb.recordType === 'single' && (alb.trackCount || 0) <= 1) return;
      const key = cleanTitleForMatching(cleanReleaseTitle(alb.title));
      if (!key) return;
      const prev = albumMap.get(key);
      if (!prev) {
        albumMap.set(key, { ...alb, title: cleanReleaseTitle(alb.title) });
      } else {
        if (alb.releaseDate && (!prev.releaseDate || prev.releaseDate.endsWith('-01-01'))) {
          prev.releaseDate = alb.releaseDate;
          prev.year = alb.releaseDate.slice(0, 4);
        }
        if (!prev.year && alb.year) prev.year = alb.year;
        if ((alb.trackCount || 0) > (prev.trackCount || 0)) prev.trackCount = alb.trackCount;
        if (!prev.cover && alb.cover) prev.cover = alb.cover;
        if (prev.source === 'ytmusic' && (alb.source === 'deezer' || alb.source === 'itunes')) {
          prev.id = alb.id;
          prev.source = alb.source;
        }
      }
    };

    for (const a of dzAlbums) upsertAlbum(a);
    for (const a of (itunesReleases || [])) { if ((a.trackCount || 0) >= 2) upsertAlbum(a); }
    for (const a of (ytmCatalog?.albums || [])) upsertAlbum(a);
    for (const a of (ytmCatalog?.singles || [])) { if (a.recordType === 'ep') upsertAlbum(a); }

    const albums = [...albumMap.values()].sort((a, b) => {
      const da = a.releaseDate || (a.year ? `${a.year}-01-01` : '0000-00-00');
      const db = b.releaseDate || (b.year ? `${b.year}-01-01` : '0000-00-00');
      return db.localeCompare(da);
    });

    // Build full Discography strictly from official release feeds (zero album-track leakage!)
    const trackByCleanTitle = new Map();
    for (const tr of tracks) {
      const k = cleanTitleForMatching(tr.title);
      if (k && !trackByCleanTitle.has(k)) trackByCleanTitle.set(k, tr);
    }

    const multiTrackAlbumCovers = new Set();
    for (const a of albums) {
      const ck = normCoverKey(a && a.cover);
      if (ck) multiTrackAlbumCovers.add(ck);
    }

    const discogMap = new Map();
    const upsertDiscog = (rel) => {
      if (!rel || !rel.title) return;
      const cleanedTitle = cleanReleaseTitle(rel.title);
      const key = cleanTitleForMatching(cleanedTitle);
      if (!key) return;
      const matchedTr = trackByCleanTitle.get(key);
      const prev = discogMap.get(key);
      if (!prev) {
        const item = {
          ...rel,
          title: cleanedTitle,
          artist: rel.artist || resolvedName,
          cover: rel.cover || (matchedTr && matchedTr.thumbnail) || '',
          recordType: rel.recordType || ((rel.trackCount || 1) >= 4 ? 'album' : (rel.trackCount || 1) >= 2 ? 'ep' : 'single'),
          trackCount: rel.trackCount || 1
        };
        if (item.trackCount <= 1 && matchedTr) {
          item.fallbackTracks = [matchedTr];
          if (item.source === 'track') item.tracks = [matchedTr];
        }
        discogMap.set(key, item);
        if (item.trackCount > 1 || item.recordType === 'album' || item.recordType === 'ep') {
          const ck = normCoverKey(item.cover);
          if (ck) multiTrackAlbumCovers.add(ck);
        }
      } else {
        if (rel.releaseDate && (!prev.releaseDate || prev.releaseDate.endsWith('-01-01'))) {
          prev.releaseDate = rel.releaseDate;
          prev.year = rel.releaseDate.slice(0, 4);
        }
        if (!prev.year && rel.year) prev.year = rel.year;
        if ((rel.trackCount || 0) > (prev.trackCount || 0)) {
          prev.trackCount = rel.trackCount;
          if (rel.recordType && rel.recordType !== 'single') prev.recordType = rel.recordType;
          const ck = normCoverKey(rel.cover || prev.cover);
          if (ck) multiTrackAlbumCovers.add(ck);
        }
        if (!prev.cover && rel.cover) prev.cover = rel.cover;
        if ((prev.source === 'ytmusic' || prev.source === 'track') && (rel.source === 'deezer' || rel.source === 'itunes')) {
          prev.id = rel.id;
          prev.source = rel.source;
          delete prev.tracks;
        }
        if (prev.trackCount <= 1 && matchedTr && !prev.fallbackTracks) prev.fallbackTracks = [matchedTr];
      }
    };

    for (const a of albums) upsertDiscog(a);
    for (const s of dzSingles) upsertDiscog(s);
    for (const r of (itunesReleases || [])) upsertDiscog(r);
    for (const s of (ytmCatalog?.singles || [])) upsertDiscog(s);

    if (discogMap.size === 0) {
      const trackCoverCounts = new Map();
      for (const tr of tracks) {
        const ck = normCoverKey(tr && tr.thumbnail);
        if (ck) trackCoverCounts.set(ck, (trackCoverCounts.get(ck) || 0) + 1);
      }
      for (let i = 0; i < tracks.length; i++) {
        const tr = tracks[i];
        if (!tr || !tr.title) continue;
        const ck = normCoverKey(tr.thumbnail);
        if (ck && multiTrackAlbumCovers.has(ck)) continue;
        if (ck && (trackCoverCounts.get(ck) || 0) > 1 && tr.album && cleanTitleForMatching(tr.album) !== cleanTitleForMatching(tr.title)) continue;
        upsertDiscog({
          id: `single_${tr.id || i}`,
          title: tr.title,
          artist: resolvedName,
          cover: tr.thumbnail || '',
          year: '',
          releaseDate: '',
          trackCount: 1,
          recordType: 'single',
          source: 'track',
          tracks: [tr],
          fallbackTracks: [tr]
        });
      }
    }

    const discography = [...discogMap.values()]
      .filter((item) => {
        if ((item.trackCount || 1) > 1 || item.recordType === 'album' || item.recordType === 'ep') return true;
        const ck = normCoverKey(item.cover);
        if (ck && multiTrackAlbumCovers.has(ck) && !item.releaseDate && !item.year) return false;
        return true;
      })
      .sort((a, b) => {
        const da = a.releaseDate || (a.year ? `${a.year}-01-01` : '');
        const db = b.releaseDate || (b.year ? `${b.year}-01-01` : '');
        if (da && db && da !== db) return db.localeCompare(da);
        if (da && !db) return -1;
        if (!da && db) return 1;
        return ((b.fallbackTracks?.[0]?.plays) || 0) - ((a.fallbackTracks?.[0]?.plays) || 0);
      });

    const totalPlays = tracks.reduce((sum, t) => sum + (t.plays || 0), 0);
    const ytmMa = ytmCatalog?.monthlyAudience || 0;
    const ytmSubs = ytmCatalog?.subscribers || 0;
    let fansCount = Math.max(Number(baseArtist?.fans) || 0, dzFans, ytmMa, ytmSubs);
    let monthlyListeners = '';
    if (ytmMa > 0) {
      monthlyListeners = `${formatCompactPlays(ytmMa)} monthly listeners`;
    } else if (totalPlays > 0 && ytmSubs > 0) {
      monthlyListeners = `${formatCompactPlays(totalPlays)}+ plays • ${formatCompactPlays(ytmSubs)} subscribers`;
    } else if (totalPlays > 0) {
      monthlyListeners = `${formatCompactPlays(totalPlays)}+ plays`;
    } else if (ytmSubs > 0) {
      monthlyListeners = `${formatCompactPlays(ytmSubs)} subscribers`;
    } else if (baseArtist?.fansText) {
      monthlyListeners = baseArtist.fansText;
    }

    const avatar = dzAvatar || ytmCatalog?.avatar || (baseArtist && baseArtist.avatar) || (tracks[0] ? tracks[0].thumbnail : '');
    const banner = ytmCatalog?.banner || (baseArtist && baseArtist.banner) || avatar;
    const isVerified = Boolean((baseArtist && baseArtist.isVerified) || ytmMa > 10000 || ytmSubs > 3000 || totalPlays > 100000 || fansCount > 12000 || tracks.length >= 5);

    const enriched = {
      ...(baseArtist || {}),
      name: resolvedName,
      avatar,
      banner,
      fans: fansCount,
      fansText: monthlyListeners || (baseArtist && baseArtist.fansText) || '',
      monthlyListeners,
      totalPlays,
      isVerified,
      tracks,
      albums,
      discography
    };

    artistExtCache.set(cacheKey, { ts: Date.now(), data: enriched });
    boundMap(artistExtCache, 40);
    return enriched;
  }

  async function handleEnhancedAlbumTracks(req, res, parsedUrl) {
    const id = (parsedUrl.query.id || '').trim();
    const title = (parsedUrl.query.title || '').trim();
    const artist = (parsedUrl.query.artist || '').trim();
    const source = (parsedUrl.query.source || '').trim().toLowerCase();

    if (!id && !title) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'Invalid album id' }));
    }

    const cacheKey = `ext-alb:${source}:${id || (artist + ':' + title)}`;
    const cached = getAlbumCache ? getAlbumCache(cacheKey) : null;
    if (cached) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(cached));
    }

    let album = null;
    let tracks = [];

    // 1. YouTube Music browseId album
    if (id && id.startsWith('ytm_')) {
      try {
        const bJson = await ytmBrowseRequest(id.slice(4), '', 6500);
        const hdr = bJson?.header?.musicDetailHeaderRenderer || bJson?.header?.musicResponsiveHeaderRenderer || bJson?.contents?.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicResponsiveHeaderRenderer || {};
        const albTitle = (hdr.title?.runs || []).map(r => r.text).join('').trim() || title || '';
        const hdrThumbs = hdr.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails || hdr.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const albCover = hdrThumbs.length ? upgradeArtworkUrl(hdrThumbs[hdrThumbs.length - 1].url) : '';
        const subStr = (hdr.subtitle?.runs || []).map(r => r.text).join('');
        const yearM = subStr.match(/\b(19\d{2}|20\d{2})\b/);
        const sections = [
          ...(bJson?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || []),
          ...(bJson?.contents?.twoColumnBrowseResultsRenderer?.secondaryContents?.sectionListRenderer?.contents || [])
        ];
        const ytmItems = [];
        for (const sec of sections) {
          const list = sec?.musicShelfRenderer?.contents || sec?.musicPlaylistShelfRenderer?.contents || [];
          if (list.length) ytmItems.push(...parseYtmBrowseSongsFromContents(list, artist));
        }
        if (ytmItems.length > 0) {
          tracks = ytmItems.map((it, idx) => ({ ...it, no: idx + 1, disc: 1, album: albTitle, thumbnail: it.thumbnail || albCover }));
          album = {
            id, title: albTitle, artist: artist || (tracks[0] && tracks[0].artist) || '',
            year: yearM ? yearM[1] : '', releaseDate: '', genres: [], copyright: '',
            recordType: classifyReleaseType('', tracks.length, albTitle),
            source: 'YouTube Music', trackCount: tracks.length, cover: albCover || (tracks[0] && tracks[0].thumbnail) || ''
          };
        }
      } catch (_) {}
    }

    // 2. Deezer direct lookup if source === 'deezer'
    if (tracks.length === 0 && id && source === 'deezer') {
      try {
        const dzAlbum = await httpsJson(`https://api.deezer.com/album/${encodeURIComponent(id)}`, 4500);
        const dzRaw = Array.isArray(dzAlbum?.tracks?.data) ? dzAlbum.tracks.data : [];
        if (dzRaw.length > 0) {
          const albCover = upgradeArtworkUrl(dzAlbum.cover_xl || dzAlbum.cover_big || dzAlbum.cover_medium || '');
          const relDate = dzAlbum.release_date ? String(dzAlbum.release_date).slice(0, 10) : '';
          tracks = dzRaw.map((item, idx) => ({
            id: String(item.id || ''),
            no: item.track_position || idx + 1,
            disc: item.disk_number || 1,
            title: item.title || '',
            artist: item.artist?.name || dzAlbum.artist?.name || artist || '',
            duration: item.duration || 0,
            durationMs: (item.duration || 0) * 1000,
            thumbnail: albCover,
            ...(item.explicit_lyrics || isTextExplicit(item.title || '') ? { isExplicit: true } : {})
          })).sort((a, b) => (a.disc - b.disc) || (a.no - b.no));
          album = {
            id: String(dzAlbum.id || id),
            title: dzAlbum.title || title || '',
            artist: dzAlbum.artist?.name || artist || '',
            artistAvatar: upgradeArtworkUrl(dzAlbum.artist?.picture_medium || dzAlbum.artist?.picture_big || ''),
            year: relDate ? relDate.slice(0, 4) : '',
            releaseDate: relDate,
            genres: (dzAlbum.genres?.data || []).map(g => g?.name).filter(Boolean),
            copyright: dzAlbum.label || '',
            recordType: classifyReleaseType(dzAlbum.record_type, dzAlbum.nb_tracks || tracks.length, dzAlbum.title || title || ''),
            source: 'YouTube Music',
            trackCount: dzAlbum.nb_tracks || tracks.length,
            cover: albCover
          };
        }
      } catch (_) {}
    }

    // 3. iTunes lookup (+ Deezer cross-check if iTunes hides explicit/region-locked tracks!)
    if (tracks.length === 0 && id && /^\d+$/.test(id)) {
      try {
        const country = typeof itunesCountryParam === 'function' ? itunesCountryParam() : '';
        const data = await fetchItunesJson(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&entity=song${country}`);
        const results = (data && Array.isArray(data.results)) ? data.results : [];
        const albumItem = results.find(r => r && (r.wrapperType === 'collection' || r.collectionType === 'Album'));
        const songTracks = results
          .filter(r => r && (r.wrapperType === 'track' || r.kind === 'song'))
          .map(item => ({
            id: String(item.trackId || ''),
            no: item.trackNumber || 1,
            disc: item.discNumber || 1,
            title: item.trackName || '',
            artist: item.artistName || artist || '',
            duration: Math.round((item.trackTimeMillis || 0) / 1000),
            durationMs: item.trackTimeMillis || 0,
            thumbnail: item.artworkUrl100 ? item.artworkUrl100.replace('100x100', '600x600') : '',
            ...(item.trackExplicitness === 'explicit' || isTextExplicit(item.trackName || '') ? { isExplicit: true } : {})
          }))
          .sort((a, b) => (a.disc - b.disc) || (a.no - b.no));

        if (songTracks.length > 0) {
          tracks = songTracks;
          const relDate = (albumItem && albumItem.releaseDate) ? String(albumItem.releaseDate).slice(0, 10) : '';
          album = {
            id: String(albumItem ? albumItem.collectionId : id),
            title: (albumItem && albumItem.collectionName) || title || '',
            artist: (albumItem && albumItem.artistName) || artist || '',
            year: relDate ? relDate.slice(0, 4) : '',
            releaseDate: relDate,
            genres: (albumItem && albumItem.primaryGenreName) ? [albumItem.primaryGenreName] : [],
            copyright: (albumItem && albumItem.copyright) || '',
            recordType: classifyReleaseType('', (albumItem && albumItem.trackCount) || tracks.length, (albumItem && albumItem.collectionName) || title || ''),
            source: 'YouTube Music',
            trackCount: (albumItem && albumItem.trackCount) || tracks.length,
            cover: albumItem ? upgradeArtworkUrl(albumItem.artworkUrl100 || '') : ''
          };

          const expectedCount = Number(albumItem?.trackCount || 0);
          if ((expectedCount > tracks.length) || tracks.length <= 5) {
            try {
              const dzTerm = `${album.artist || artist || ''} ${cleanReleaseTitle(album.title || title || '')}`.trim();
              const dzS = dzTerm ? await httpsJson(`https://api.deezer.com/search/album?q=${encodeURIComponent(dzTerm)}&limit=6`, 3500) : null;
              const dzHit = (dzS?.data || []).find(r => r && r.id && fuzzySimilarity(cleanReleaseTitle(r.title || ''), cleanReleaseTitle(album.title || title || '')) >= 0.65);
              if (dzHit) {
                const dzFull = await httpsJson(`https://api.deezer.com/album/${dzHit.id}`, 3500);
                const dzRaw = Array.isArray(dzFull?.tracks?.data) ? dzFull.tracks.data : [];
                if (dzRaw.length > tracks.length) {
                  const dzCover = upgradeArtworkUrl(dzFull?.cover_xl || dzFull?.cover_big || album.cover || '');
                  tracks = dzRaw.map((item, idx) => ({
                    id: String(item.id || ''),
                    no: item.track_position || idx + 1,
                    disc: item.disk_number || 1,
                    title: item.title || '',
                    artist: item.artist?.name || dzFull?.artist?.name || album.artist || artist || '',
                    duration: item.duration || 0,
                    durationMs: (item.duration || 0) * 1000,
                    thumbnail: dzCover || album.cover || '',
                    ...(item.explicit_lyrics || isTextExplicit(item.title || '') ? { isExplicit: true } : {})
                  })).sort((a, b) => (a.disc - b.disc) || (a.no - b.no));
                  album.trackCount = tracks.length;
                  album.recordType = classifyReleaseType(dzFull?.record_type, tracks.length, album.title);
                  if (!album.releaseDate && dzFull?.release_date) {
                    album.releaseDate = String(dzFull.release_date).slice(0, 10);
                    album.year = album.releaseDate.slice(0, 4);
                  }
                  if ((!album.genres || !album.genres.length) && Array.isArray(dzFull?.genres?.data)) {
                    album.genres = dzFull.genres.data.map(g => g?.name).filter(Boolean);
                  }
                  if (!album.artistAvatar && dzFull?.artist?.picture_medium) {
                    album.artistAvatar = upgradeArtworkUrl(dzFull.artist.picture_medium || dzFull.artist.picture_big || '');
                  }
                }
              }
            } catch (_) {}
          }
        }
      } catch (_) {}
    }

    // 4. Deezer ID fallback (when caller passed Deezer ID without source=deezer)
    if (tracks.length === 0 && id && /^\d+$/.test(id)) {
      try {
        const dzAlbum = await httpsJson(`https://api.deezer.com/album/${encodeURIComponent(id)}`, 4200);
        const dzRaw = Array.isArray(dzAlbum?.tracks?.data) ? dzAlbum.tracks.data : [];
        if (dzRaw.length > 0) {
          const albCover = upgradeArtworkUrl(dzAlbum.cover_xl || dzAlbum.cover_big || dzAlbum.cover_medium || '');
          const relDate = dzAlbum.release_date ? String(dzAlbum.release_date).slice(0, 10) : '';
          tracks = dzRaw.map((item, idx) => ({
            id: String(item.id || ''),
            no: item.track_position || idx + 1,
            disc: item.disk_number || 1,
            title: item.title || '',
            artist: item.artist?.name || dzAlbum.artist?.name || artist || '',
            duration: item.duration || 0,
            durationMs: (item.duration || 0) * 1000,
            thumbnail: albCover,
            ...(item.explicit_lyrics || isTextExplicit(item.title || '') ? { isExplicit: true } : {})
          })).sort((a, b) => (a.disc - b.disc) || (a.no - b.no));
          album = {
            id: String(dzAlbum.id || id),
            title: dzAlbum.title || title || '',
            artist: dzAlbum.artist?.name || artist || '',
            artistAvatar: upgradeArtworkUrl(dzAlbum.artist?.picture_medium || dzAlbum.artist?.picture_big || ''),
            year: relDate ? relDate.slice(0, 4) : '',
            releaseDate: relDate,
            genres: (dzAlbum.genres?.data || []).map(g => g?.name).filter(Boolean),
            copyright: dzAlbum.label || '',
            recordType: classifyReleaseType(dzAlbum.record_type, dzAlbum.nb_tracks || tracks.length, dzAlbum.title || title || ''),
            source: 'YouTube Music',
            trackCount: dzAlbum.nb_tracks || tracks.length,
            cover: albCover
          };
        }
      } catch (_) {}
    }

    // 5. Title + artist fallback via Deezer / iTunes
    if (tracks.length === 0 && (title || artist)) {
      try {
        const dzTerm = `${artist || ''} ${cleanReleaseTitle(title || '')}`.trim();
        const dzS = dzTerm ? await httpsJson(`https://api.deezer.com/search/album?q=${encodeURIComponent(dzTerm)}&limit=6`, 3800) : null;
        const dzHit = (dzS?.data || []).find(r => r && r.id && fuzzySimilarity(cleanReleaseTitle(r.title || ''), cleanReleaseTitle(title || '')) >= 0.62);
        if (dzHit) {
          const dzFull = await httpsJson(`https://api.deezer.com/album/${dzHit.id}`, 3800);
          const dzRaw = Array.isArray(dzFull?.tracks?.data) ? dzFull.tracks.data : [];
          if (dzRaw.length > 0) {
            const albCover = upgradeArtworkUrl(dzFull.cover_xl || dzFull.cover_big || '');
            const relDate = dzFull.release_date ? String(dzFull.release_date).slice(0, 10) : '';
            tracks = dzRaw.map((item, idx) => ({
              id: String(item.id || ''),
              no: item.track_position || idx + 1,
              disc: item.disk_number || 1,
              title: item.title || '',
              artist: item.artist?.name || dzFull.artist?.name || artist || '',
              duration: item.duration || 0,
              durationMs: (item.duration || 0) * 1000,
              thumbnail: albCover,
              ...(item.explicit_lyrics || isTextExplicit(item.title || '') ? { isExplicit: true } : {})
            })).sort((a, b) => (a.disc - b.disc) || (a.no - b.no));
            album = {
              id: String(dzFull.id || id),
              title: dzFull.title || title || '',
              artist: dzFull.artist?.name || artist || '',
              artistAvatar: upgradeArtworkUrl(dzFull.artist?.picture_medium || dzFull.artist?.picture_big || ''),
              year: relDate ? relDate.slice(0, 4) : '',
              releaseDate: relDate,
              genres: (dzFull.genres?.data || []).map(g => g?.name).filter(Boolean),
              copyright: dzFull.label || '',
              recordType: classifyReleaseType(dzFull.record_type, dzFull.nb_tracks || tracks.length, dzFull.title || title || ''),
              source: 'YouTube Music',
              trackCount: dzFull.nb_tracks || tracks.length,
              cover: albCover
            };
          }
        }
      } catch (_) {}
    }

    if (tracks.length === 0) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'Album not found' }));
    }

    // Enrich missing artistAvatar / plays via quick YTM search
    if (album && !album.artistAvatar && album.artist) {
      try {
        const dzA = await httpsJson(`https://api.deezer.com/search/artist?q=${encodeURIComponent(album.artist)}&limit=3`, 2200);
        const matchA = (dzA?.data || []).find(a => a && artistNameMatches(a.name || '', album.artist));
        if (matchA) {
          album.artistAvatar = upgradeArtworkUrl(matchA.picture_medium || matchA.picture_big || '');
          album.artistFans = matchA.nb_fan || 0;
        }
      } catch (_) {}
    }

    const responseData = { success: true, album, tracks };
    if (setAlbumCache) setAlbumCache(cacheKey, responseData);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(responseData));
  }

  async function fetchReleasesForSingleArtist(artistInput, forceRefresh = false) {
    const rawName = (typeof artistInput === 'string' ? artistInput : artistInput?.name || '').trim();
    const cleanName = rawName.replace(/ - Topic|VEVO|Official|Records/gi, '').trim();
    if (!cleanName) return [];

    const cacheKey = cleanName.toLowerCase();
    const cached = artistReleasesCache.get(cacheKey);
    if (!forceRefresh && cached && (Date.now() - cached.ts < 45 * 60 * 1000)) {
      return cached.items;
    }

    let artistAvatar = (typeof artistInput === 'object' && artistInput?.avatar) || '';
    let artistVerified = Boolean(typeof artistInput === 'object' && artistInput?.verified);
    let resolvedArtistName = cleanName;

    const [dzSearch, itReleases] = await Promise.all([
      httpsJson(`https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanName)}&limit=8`, 4000).catch(() => null),
      fetchItunesArtistReleases(cleanName, true).catch(() => [])
    ]);

    const dzCandidates = (dzSearch?.data || [])
      .filter(c => c && artistNameMatches(c.name || '', cleanName))
      .sort((a, b) => (Number(b.nb_fan) || 0) - (Number(a.nb_fan) || 0));
    const dzMatched = [];
    if (dzCandidates.length > 0) {
      dzMatched.push(dzCandidates[0]);
      const topFans = Number(dzCandidates[0].nb_fan) || 0;
      if (dzCandidates[1]) {
        const secondFans = Number(dzCandidates[1].nb_fan) || 0;
        // Avoid mixing obscure namesake profiles (e.g., 200-fan namesake vs 164k-fan main artist)
        if (topFans < 1000 || secondFans >= topFans * 0.35) {
          dzMatched.push(dzCandidates[1]);
        }
      }
    }
    const dzReleases = [];

    if (dzMatched.length > 0) {
      resolvedArtistName = dzMatched[0].name || cleanName;
      if (!artistAvatar || isDeezerBlankAvatar(artistAvatar)) {
        artistAvatar = upgradeArtworkUrl(dzMatched[0].picture_medium || dzMatched[0].picture_big || '');
      }
      if ((dzMatched[0].nb_fan || 0) > 5000) artistVerified = true;

      const albFetches = await Promise.all(
        dzMatched.map(prof => httpsJson(`https://api.deezer.com/artist/${prof.id}/albums?limit=25`, 4200).catch(() => null))
      );
      for (const albData of albFetches) {
        for (const a of (albData?.data || [])) {
          if (!a || !a.title) continue;
          const releaseDate = a.release_date ? String(a.release_date).slice(0, 10) : '';
          if (!releaseDate) continue;
          const tc = Number(a.nb_tracks) || 0;
          dzReleases.push({
            id: String(a.id),
            title: cleanReleaseTitle(a.title),
            artist: resolvedArtistName,
            artistAvatar,
            artistVerified,
            cover: upgradeArtworkUrl(a.cover_xl || a.cover_big || a.cover_medium || ''),
            releaseDate,
            year: releaseDate.slice(0, 4),
            trackCount: tc,
            type: classifyReleaseType(a.record_type, tc, a.title),
            explicit: Boolean(a.explicit_lyrics || isTextExplicit(a.title)),
            source: 'deezer'
          });
        }
      }
    }

    const merged = new Map();
    const upsert = (rel) => {
      if (!rel || !rel.title || !rel.releaseDate) return;
      const key = cleanTitleForMatching(rel.title);
      if (!key) return;
      const prev = merged.get(key);
      if (!prev) {
        merged.set(key, {
          ...rel,
          artist: rel.artist || resolvedArtistName,
          artistAvatar: rel.artistAvatar || artistAvatar,
          artistVerified: Boolean(rel.artistVerified || artistVerified),
          releaseTs: Date.parse(rel.releaseDate + 'T00:00:00Z') || 0
        });
      } else {
        if (rel.releaseDate > prev.releaseDate && !rel.releaseDate.endsWith('-01-01')) {
          prev.releaseDate = rel.releaseDate;
          prev.year = rel.releaseDate.slice(0, 4);
          prev.releaseTs = Date.parse(rel.releaseDate + 'T00:00:00Z') || prev.releaseTs;
        }
        if ((rel.trackCount || 0) > (prev.trackCount || 0)) {
          prev.trackCount = rel.trackCount;
          prev.type = classifyReleaseType(rel.recordType || rel.type, prev.trackCount, rel.rawTitle || rel.title);
        }
        if (!prev.cover && rel.cover) prev.cover = rel.cover;
        if (!prev.artistAvatar && rel.artistAvatar) prev.artistAvatar = rel.artistAvatar;
        if (rel.explicit) prev.explicit = true;
      }
    };

    for (const r of dzReleases) upsert(r);
    for (const r of (itReleases || [])) {
      upsert({
        id: r.id, title: r.title, rawTitle: r.rawTitle, artist: resolvedArtistName,
        artistAvatar, artistVerified, cover: r.cover, releaseDate: r.releaseDate,
        year: r.year, trackCount: r.trackCount || 1,
        type: r.recordType || classifyReleaseType('', r.trackCount || 1, r.rawTitle || r.title),
        explicit: Boolean(r.explicit), source: 'itunes'
      });
    }

    const nowTs = Date.now();
    const sixMonthsCutoff = nowTs - 183 * 86400 * 1000;
    let items = [...merged.values()]
      .filter(r => r.releaseTs >= sixMonthsCutoff && r.releaseTs <= nowTs + 7 * 86400 * 1000)
      .sort((a, b) => b.releaseTs - a.releaseTs)
      .slice(0, 14);

    // Fallback: if Deezer + iTunes returned no releases in last 6 months, check YouTube Music artist catalog
    if (!items.length && typeof fetchYtmArtistCatalog === 'function') {
      try {
        const ytmCat = await fetchYtmArtistCatalog(cleanName, (typeof artistInput === 'object' && artistInput?.id) || '');
        const ytmPool = [...(ytmCat?.albums || []), ...(ytmCat?.singles || [])];
        const currYear = new Date(nowTs).getUTCFullYear();
        const currMonth = String(new Date(nowTs).getUTCMonth() + 1).padStart(2, '0');
        const prevYear = currYear - 1;
        for (const ya of ytmPool) {
          if (!ya || !ya.title) continue;
          const yr = parseInt(String(ya.year || ''), 10);
          if (!yr || (yr !== currYear && yr !== prevYear)) continue;
          const approxDate = yr === currYear ? `${currYear}-${currMonth}-01` : `${prevYear}-11-15`;
          const approxTs = Date.parse(approxDate + 'T00:00:00Z') || 0;
          if (approxTs < sixMonthsCutoff) continue;
          upsert({
            id: String(ya.id || ya.browseId || `ytm_${cleanTitleForMatching(ya.title)}`),
            title: cleanReleaseTitle(ya.title),
            rawTitle: ya.title,
            artist: ytmCat.name || resolvedArtistName,
            artistAvatar: artistAvatar || upgradeArtworkUrl(ytmCat.avatar || ''),
            artistVerified,
            cover: upgradeArtworkUrl(ya.cover || ''),
            releaseDate: approxDate,
            year: String(yr),
            trackCount: Number(ya.trackCount) || (ya.type === 'single' ? 1 : 0),
            type: classifyReleaseType(ya.type || '', Number(ya.trackCount) || 0, ya.title),
            explicit: Boolean(ya.explicit),
            source: 'ytm'
          });
        }
        items = [...merged.values()]
          .filter(r => r.releaseTs >= sixMonthsCutoff && r.releaseTs <= nowTs + 7 * 86400 * 1000)
          .sort((a, b) => b.releaseTs - a.releaseTs)
          .slice(0, 14);
      } catch (_) {}
    }

    artistReleasesCache.set(cacheKey, { ts: Date.now(), items });
    boundMap(artistReleasesCache, 180);
    return items;
  }

  async function handleNewReleases(req, res, payload = {}) {
    try {
      const rawArtists = Array.isArray(payload.artists) ? payload.artists : [];
      const forceRefresh = Boolean(payload.forceRefresh);
      const uniqueArtists = [];
      const seen = new Set();
      for (const a of rawArtists) {
        const name = (typeof a === 'string' ? a : a?.name || '').trim();
        const key = name.toLowerCase();
        if (!name || seen.has(key)) continue;
        seen.add(key);
        uniqueArtists.push(typeof a === 'string' ? { name } : a);
        if (uniqueArtists.length >= 35) break;
      }

      if (!uniqueArtists.length) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, releases: [] }));
      }

      const allReleases = [];
      const concurrency = 4;
      let cursor = 0;
      const worker = async () => {
        while (cursor < uniqueArtists.length) {
          const idx = cursor++;
          const items = await fetchReleasesForSingleArtist(uniqueArtists[idx], forceRefresh).catch(() => []);
          if (items.length) allReleases.push(...items);
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, uniqueArtists.length) }, worker));

      const dedup = new Map();
      for (const r of allReleases) {
        const key = `${cleanTitleForMatching(r.title)}::${r.releaseDate}`;
        if (!dedup.has(key)) dedup.set(key, r);
      }

      const nowTs = Date.now();
      const sixMonthsCutoff = nowTs - 183 * 86400 * 1000;
      const releases = [...dedup.values()]
        .filter(r => r.releaseTs >= sixMonthsCutoff && r.releaseTs <= nowTs + 7 * 86400 * 1000)
        .sort((a, b) => b.releaseTs - a.releaseTs)
        .slice(0, 80);

      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, releases }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: err?.message || 'Failed to load new releases', releases: [] }));
    }
  }

  async function lookupTrackPlaysSingle(item) {
    const title = String(item?.title || '').trim();
    const artist = stripTopic(item?.artist || '');
    const id = String(item?.id || '').trim();
    if (!title) return null;

    const normKey = `${translitBasic(artist)}::${translitBasic(title)}`;
    if (trackPlaysCache.has(normKey)) return trackPlaysCache.get(normKey);
    if (id && /^[\w-]{11}$/.test(id) && trackPlaysCache.has(id)) return trackPlaysCache.get(id);

    try {
      const q = artist ? `${artist} ${title}` : title;
      const json = await ytmRequest('search', { query: q, params: YTM_SONGS_PARAMS }, 4200);
      const songs = parseYtmSongsWithPlays(json);
      let best = null;
      if (id && /^[\w-]{11}$/.test(id)) {
        best = songs.find(s => s.id === id && s.plays > 0) || null;
      }
      if (!best) {
        let bestScore = 0;
        for (const s of songs.slice(0, 8)) {
          if (!s || !s.plays) continue;
          const tSim = fuzzySimilarity(title, s.title);
          const aSim = artist ? fuzzySimilarity(artist, s.artist) : 0.7;
          const sc = tSim * 0.65 + aSim * 0.35;
          if (sc >= 0.62 && sc > bestScore) {
            bestScore = sc;
            best = s;
          }
        }
      }
      const resObj = best ? { plays: best.plays, playsText: best.playsText || formatCompactPlays(best.plays) } : { plays: 0, playsText: '' };
      trackPlaysCache.set(normKey, resObj);
      if (id && /^[\w-]{11}$/.test(id)) trackPlaysCache.set(id, resObj);
      boundMap(trackPlaysCache, 800);
      return resObj;
    } catch (_) {
      return null;
    }
  }

  async function handleTracksPlaysBatch(req, res, payload = {}) {
    const items = Array.isArray(payload.tracks) ? payload.tracks.slice(0, 20) : [];
    const results = {};
    let cursor = 0;
    const worker = async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        const item = items[idx];
        if (!item || !item.key) continue;
        const found = await lookupTrackPlaysSingle(item);
        if (found && found.plays > 0) results[item.key] = found;
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, plays: results }));
  }

  function extractFirstCleanUrl(raw) {
    const trimmed = String(raw || '').trim().replace(/^["']+|["']+$/g, '').trim();
    if (!trimmed) return '';
    let idx = trimmed.indexOf('https://');
    if (idx === -1) idx = trimmed.indexOf('http://');
    let candidate = idx >= 0 ? trimmed.slice(idx) : (/^(?:music\.youtube\.com|www\.youtube\.com|youtube\.com|youtu\.be|open\.spotify\.com|deezer\.com|www\.deezer\.com|soundcloud\.com|music\.apple\.com)\//i.test(trimmed) ? 'https://' + trimmed : '');
    if (!candidate) return '';
    let tok = candidate.split(/\s+/)[0] || candidate;
    const after = tok.startsWith('https://') ? 8 : 7;
    if (tok.length > after) {
      const rest = tok.slice(after);
      let dup = rest.indexOf('https://');
      if (dup === -1) dup = rest.indexOf('http://');
      if (dup >= 0) tok = tok.slice(0, after + dup);
    }
    return tok.replace(/["')\].,]+$/, '');
  }

  async function handleResolveLink(req, res, rawUrl) {
    const clean = extractFirstCleanUrl(rawUrl);
    if (!clean) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'Invalid URL' }));
    }
    try {
      const u = new URL(clean);
      const host = (u.hostname || '').toLowerCase();
      const pathname = u.pathname || '';
      const qp = u.searchParams;

      // 1. YouTube Music / YouTube
      if (host.includes('youtube.com') || host === 'youtu.be') {
        const chMatch = pathname.match(/\/channel\/(UC[A-Za-z0-9_-]{18,30})/);
        if (chMatch) {
          const chId = chMatch[1];
          const bj = await ytmBrowseRequest(chId, '', 5500).catch(() => null);
          const hdr = bj?.header?.musicImmersiveHeaderRenderer || bj?.header?.musicVisualHeaderRenderer || {};
          const name = stripTopic((hdr.title?.runs || []).map(r => r.text).join('')) || chId;
          const thumbs = hdr.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || hdr.foregroundThumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
          const avatar = thumbs.length ? upgradeArtworkUrl(thumbs[thumbs.length - 1].url) : '';
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: true, kind: 'artist', source: 'ytmusic', artist: { name, channelId: chId, avatar } }));
        }
        const albMatch = pathname.match(/\/browse\/(MPREb_[A-Za-z0-9_-]+)/);
        if (albMatch) {
          const bid = albMatch[1];
          const bj = await ytmBrowseRequest(bid, '', 5500).catch(() => null);
          const hdr = bj?.header?.musicDetailHeaderRenderer || bj?.header?.musicResponsiveHeaderRenderer || {};
          const title = (hdr.title?.runs || []).map(r => r.text).join('').trim() || 'Album';
          const artist = stripTopic(((hdr.straplineTextOne || hdr.subtitle)?.runs || []).map(r => r.text).join(''));
          const thumbs = hdr.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails || hdr.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
          const cover = thumbs.length ? upgradeArtworkUrl(thumbs[thumbs.length - 1].url) : '';
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: true, kind: 'album', source: 'ytmusic', album: { id: 'ytm_' + bid, albumBrowseId: bid, title, artist, cover, type: 'Album' } }));
        }
        const vid = (qp.get('v') && qp.get('v').length === 11) ? qp.get('v') : (host === 'youtu.be' ? pathname.replace(/^\//, '').split('/')[0] : (pathname.startsWith('/shorts/') ? pathname.slice(8).split('/')[0] : ''));
        if (vid && vid.length === 11) {
          let title = vid, artist = 'YouTube', thumb = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
          try {
            const oe = await fetchJson(`https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + vid)}&format=json`, 3500);
            if (oe?.title) title = String(oe.title).trim();
            if (oe?.author_name) artist = stripTopic(oe.author_name);
            if (oe?.thumbnail_url) thumb = upgradeArtworkUrl(oe.thumbnail_url);
          } catch (_) {}
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: true, kind: 'track', source: 'youtube', track: { id: vid, title, artist, duration: 180, thumbnail: thumb, url: `https://www.youtube.com/watch?v=${vid}`, platform: 'youtube' } }));
        }
      }

      // 2. Deezer
      if (host.includes('deezer.com')) {
        const dm = pathname.match(/\/(artist|album|track)\/(\d+)/);
        if (dm) {
          const [, kind, did] = dm;
          const dz = await fetchJson(`https://api.deezer.com/${kind}/${did}`, 4500).catch(() => null);
          if (dz && !dz.error) {
            if (kind === 'artist') {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ success: true, kind: 'artist', source: 'deezer', artist: { name: dz.name || '', avatar: upgradeArtworkUrl(dz.picture_xl || dz.picture_big || '') } }));
            }
            if (kind === 'album') {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ success: true, kind: 'album', source: 'deezer', album: { id: did, title: dz.title || '', artist: dz.artist?.name || '', cover: upgradeArtworkUrl(dz.cover_xl || dz.cover_big || ''), type: 'Album' } }));
            }
            if (kind === 'track') {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ success: true, kind: 'track', source: 'deezer', track: { id: 'dz_' + did, title: dz.title || '', artist: dz.artist?.name || '', album: dz.album?.title || '', isrc: dz.isrc || '', duration: dz.duration || 180, thumbnail: upgradeArtworkUrl(dz.album?.cover_xl || dz.album?.cover_big || ''), platform: 'ytmusic' } }));
            }
          }
        }
      }

      // 3. Spotify (oEmbed)
      if (host.includes('spotify.com')) {
        const sm = pathname.match(/\/(artist|album|track)\/([A-Za-z0-9]+)/);
        if (sm) {
          const [, kind, spId] = sm;
          const canon = `https://open.spotify.com/${kind}/${spId}`;
          const oe = await fetchJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(canon)}`, 4000).catch(() => null);
          if (oe && oe.title) {
            if (kind === 'artist') {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ success: true, kind: 'artist', source: 'spotify', artist: { name: oe.title, avatar: oe.thumbnail_url || '' } }));
            }
            if (kind === 'album') {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ success: true, kind: 'album', source: 'spotify', album: { id: 'sp_' + spId, title: oe.title, artist: '', cover: oe.thumbnail_url || '', type: 'Album' } }));
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ success: true, kind: 'track', source: 'spotify', track: { id: 'sp_' + spId, title: oe.title, artist: '', thumbnail: oe.thumbnail_url || '', duration: 0, platform: 'ytmusic', searchQuery: oe.title } }));
          }
        }
      }

      // 4. Apple Music
      if (host.includes('music.apple.com')) {
        const lookupId = qp.get('i') || pathname.replace(/\/$/, '').split('/').pop();
        if (lookupId && /^\d{5,}$/.test(lookupId)) {
          const it = await fetchJson(`https://itunes.apple.com/lookup?id=${lookupId}`, 4500).catch(() => null);
          const first = it?.results?.[0];
          if (first) {
            if (first.wrapperType === 'artist') {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ success: true, kind: 'artist', source: 'apple', artist: { name: first.artistName || '', avatar: '' } }));
            }
            if (first.wrapperType === 'collection') {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ success: true, kind: 'album', source: 'apple', album: { id: lookupId, title: first.collectionName || '', artist: first.artistName || '', cover: upgradeArtworkUrl(first.artworkUrl100 || ''), type: 'Album' } }));
            }
            if (first.wrapperType === 'track') {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ success: true, kind: 'track', source: 'apple', track: { id: 'it_' + lookupId, title: first.trackName || '', artist: first.artistName || '', album: first.collectionName || '', duration: Math.round((first.trackTimeMillis || 0) / 1000), thumbnail: upgradeArtworkUrl(first.artworkUrl100 || ''), platform: 'ytmusic' } }));
            }
          }
        }
      }
    } catch (_) {}
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: 'Could not resolve link' }));
  }

  return {
    handleSearchSuggestions,
    handleEnhancedYtmSearch,
    enrichArtistProfile,
    handleEnhancedAlbumTracks,
    handleNewReleases,
    handleTracksPlaysBatch,
    handleResolveLink
  };
}

module.exports = { createNoctraBackendExt };
