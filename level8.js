/* =========================================================================
   NOCTRA LEVEL 8 (7000 XP) — CELESTIAL ASCENSION ENGINE
   Upgraded multi-stage cosmic singularity -> supernova -> 3D astrolabe crest,
   personalized user stats, real persistent Profile rewards, and PNG export.
   ========================================================================= */
(function () {
  'use strict';

  const AURA_KEY = 'noctra_lvl8_aura';
  const TITLE_KEY = 'noctra_lvl8_title';
  const RANK8_ASSET = 'assets/profile/ranks/transparent/8.png';

  let overlayEl = null;
  let canvas = null;
  let ctx = null;
  let cw = 0;
  let ch = 0;
  let isOpen = false;
  let rafId = 0;
  let audioCtx = null;
  let isMuted = false;
  let revealStage = 'idle';
  let godRayAngle = 0;
  let godRayAlpha = 0;
  let riftProgress = 0;
  let auroraPhase = 0;
  let activeFactIdx = 0;
  let badgeMode = 'celestial'; // 'celestial' | 'rank8' | 'custom'
  let customBadgeDataUrl = null;
  let stageTimers = [];
  let xpSimInterval = 0;
  let toastTimer = 0;

  const particles = [];
  const shockwaves = [];
  const ambientDust = Array.from({ length: 64 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: 0.7 + Math.random() * 2.1,
    vy: 0.00016 + Math.random() * 0.00038,
    vx: (Math.random() - 0.5) * 0.00018,
    tw: Math.random() * Math.PI * 2,
    color: Math.random() > 0.38 ? '#d8b4fe' : (Math.random() > 0.5 ? '#f5b971' : '#ffffff')
  }));

  function esc(val) {
    return String(val == null ? '' : val).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function getUserSnapshot() {
    let nick = localStorage.getItem('riff_user_nickname') || localStorage.getItem('riff_user_name') || 'Слушатель Noctra';
    let avatar = localStorage.getItem('riff_user_avatar') || '';
    try {
      const mp = window.MurielProfiles && typeof window.MurielProfiles.current === 'function' ? window.MurielProfiles.current() : null;
      if (mp && mp.name) nick = mp.name;
      const extras = JSON.parse(localStorage.getItem('noctra_profile_extra_v1') || '{}') || {};
      const ex = mp ? (extras[mp.id || mp.name || 'default'] || {}) : {};
      if (ex && ex.avatar) avatar = ex.avatar;
    } catch (_) {}
    try {
      const b = window.RiffProfileBridge && typeof window.RiffProfileBridge.getAccount === 'function'
        ? window.RiffProfileBridge.getAccount()
        : null;
      if (b && b.name) nick = b.name;
      if (b && b.avatar) avatar = b.avatar;
    } catch (_) {}

    let xp = 7000;
    let totalSeconds = 0;
    let totalTracks = 0;
    let unlockedCount = 0;
    try {
      const raw = JSON.parse(localStorage.getItem('riff_profile_v1') || '{}');
      const p = (raw && raw.progression) || {};
      if (Number(p.totalXP) > 0) xp = Math.max(7000, Math.round(Number(p.totalXP)));
      totalSeconds = Number(p.totalSecondsListened) || 0;
      totalTracks = Number(p.totalTracksPlayed) || 0;
      unlockedCount = Object.keys(p.unlocked || {}).length;
    } catch (_) {}

    const hours = totalSeconds > 0 ? Math.max(1, Math.round((totalSeconds / 3600) * 10) / 10) : 115;
    const tracks = totalTracks > 0 ? totalTracks : 1400;

    return { nick, avatar, xp, hours, tracks, unlockedCount };
  }

  function buildFacts(snap) {
    return [
      {
        icon: '🌌',
        title: 'Топ 0.4% слушателей Noctra',
        desc: `Лишь единицы достигают вершины в ${snap.xp.toLocaleString('ru-RU')} XP — это высший ранг в иерархии Noctra.`
      },
      {
        icon: '🎧',
        title: `${String(snap.hours).replace('.', ',')} ч чистого погружения`,
        desc: `На твоём счету ${snap.tracks.toLocaleString('ru-RU')} прослушанных треков — целая музыкальная вселенная без границ.`
      },
      {
        icon: '⚡',
        title: 'Симфония нейронного резонанса',
        desc: 'Любимая музыка синхронизирует ритмы мозга на частотах 8–12 Гц — на 8 уровне ты буквально на одной волне со звуком.'
      },
      {
        icon: '👑',
        title: 'Вечный статус «Астральный Абсолют»',
        desc: 'Открывает золотой нимб вокруг аватара и легендарный титул «✦ АБСОЛЮТ • LVL 8» прямо в твоём профиле Noctra.'
      }
    ];
  }

  /* ── WebAudio Celestial Synth ──────────────────────────────────────── */
  function ensureAudio() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return audioCtx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
    return audioCtx;
  }

  function playRiser() {
    if (isMuted) return;
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const sub = ac.createOscillator();
    const filter = ac.createBiquadFilter();
    const gain = ac.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(52, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 1.15);

    sub.type = 'sine';
    sub.frequency.setValueAtTime(38, now);
    sub.frequency.exponentialRampToValueAtTime(110, now + 1.15);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(140, now);
    filter.frequency.exponentialRampToValueAtTime(3200, now + 1.15);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.92);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    sub.start(now);
    osc.stop(now + 1.22);
    sub.stop(now + 1.22);
  }

  function playSupernovaChord() {
    if (isMuted) return;
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;

    // Deep impact sub-drop
    const kick = ac.createOscillator();
    const kg = ac.createGain();
    kick.type = 'sine';
    kick.frequency.setValueAtTime(148, now);
    kick.frequency.exponentialRampToValueAtTime(30, now + 0.6);
    kg.gain.setValueAtTime(0.34, now);
    kg.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    kick.connect(kg);
    kg.connect(ac.destination);
    kick.start(now);
    kick.stop(now + 0.68);

    // D-minor-9 celestial choir chord (D4, F4, A4, C5, E5, A5)
    const freqs = [293.66, 349.23, 440.00, 523.25, 659.25, 880.00];
    freqs.forEach((f, idx) => {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.03);
      g.gain.setValueAtTime(0.001, now + idx * 0.03);
      g.gain.linearRampToValueAtTime(0.068, now + idx * 0.03 + 0.09);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 3.0);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start(now + idx * 0.03);
      osc.stop(now + 3.05);
    });
  }

  function playChime(freq = 660) {
    if (isMuted) return;
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.32, now + 0.22);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  /* ── Celestial Particle & Aurora Canvas ────────────────────────────── */
  function resizeCanvas() {
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cw = window.innerWidth;
    ch = window.innerHeight;
    canvas.width = cw * dpr;
    canvas.height = ch * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function getBadgeCenter() {
    const el = document.getElementById('nl8-badge-wrap');
    if (!el) return { x: cw / 2, y: ch * 0.3 };
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return { x: cw / 2, y: ch * 0.3 };
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  function spawnSingularitySpiral() {
    const c = getBadgeCenter();
    const arms = 3;
    for (let i = 0; i < 96; i++) {
      const arm = i % arms;
      const dist = 160 + Math.random() * 340;
      const angle = (arm * (Math.PI * 2)) / arms + (dist * 0.012) + (Math.random() - 0.5) * 0.45;
      particles.push({
        type: 'inward',
        x: c.x + Math.cos(angle) * dist,
        y: c.y + Math.sin(angle) * dist,
        angle,
        dist,
        speed: 4.5 + Math.random() * 6.5,
        size: 1.6 + Math.random() * 2.8,
        color: i % 3 === 0 ? '#f5b971' : (i % 2 === 0 ? '#e879f9' : '#c084fc')
      });
    }
  }

  function spawnSupernova(x, y, count = 110) {
    shockwaves.push({ x, y, r: 10, maxR: Math.max(cw, ch) * 0.72, alpha: 0.95, width: 5.5, color: '#f5b971' });
    shockwaves.push({ x, y, r: 4, maxR: Math.max(cw, ch) * 0.52, alpha: 0.85, width: 3.2, color: '#e879f9' });
    shockwaves.push({ x, y, r: 2, maxR: Math.max(cw, ch) * 0.35, alpha: 0.75, width: 2.0, color: '#ffffff' });

    const colors = ['#ffffff', '#f5b971', '#e879f9', '#c084fc', '#fde68a', '#38bdf8'];
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.22;
      const spd = 3.2 + Math.random() * 14.5;
      particles.push({
        type: i % 3 === 0 ? 'star4' : 'spark',
        x, y,
        px: x, py: y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 2.4 + Math.random() * 5.2,
        color: colors[i % colors.length],
        life: 1,
        decay: 0.01 + Math.random() * 0.013,
        drag: 0.972
      });
    }
  }

  function spawnSparks(x, y, count = 20) {
    const colors = ['#f5b971', '#e879f9', '#ffffff', '#c084fc'];
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2 + Math.random() * 6.5;
      particles.push({
        type: i % 2 === 0 ? 'star4' : 'spark',
        x, y, px: x, py: y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 1.1,
        size: 2 + Math.random() * 4,
        color: colors[i % colors.length],
        life: 1,
        decay: 0.024,
        drag: 0.958
      });
    }
  }

  function drawStar4(c, x, y, size, color, alpha) {
    c.save();
    c.globalAlpha = Math.max(0, alpha);
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(x, y - size * 1.6);
    c.quadraticCurveTo(x, y, x + size * 1.15, y);
    c.quadraticCurveTo(x, y, x, y + size * 1.6);
    c.quadraticCurveTo(x, y, x - size * 1.15, y);
    c.quadraticCurveTo(x, y, x, y - size * 1.6);
    c.fill();
    c.restore();
  }

  function drawPlasmaArc(cx, cy) {
    ctx.save();
    ctx.strokeStyle = Math.random() > 0.42 ? 'rgba(232, 121, 249, 0.78)' : 'rgba(245, 185, 113, 0.75)';
    ctx.lineWidth = 1.7;
    ctx.shadowColor = '#e879f9';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    const ang = Math.random() * Math.PI * 2;
    let px = cx + Math.cos(ang) * 210;
    let py = cy + Math.sin(ang) * 210;
    ctx.moveTo(px, py);
    for (let s = 1; s <= 6; s++) {
      const t = s / 6;
      px = px + (cx - px) * t + (Math.random() - 0.5) * 32;
      py = py + (cy - py) * t + (Math.random() - 0.5) * 32;
      ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  function renderCanvas() {
    if (!isOpen || !ctx) { rafId = 0; return; }
    auroraPhase += 0.008;

    ctx.fillStyle = '#04020a';
    ctx.fillRect(0, 0, cw, ch);

    const center = getBadgeCenter();

    // Multi-layered cosmic aurora nebula
    const neb1 = ctx.createRadialGradient(
      center.x + Math.sin(auroraPhase) * 45,
      center.y + Math.cos(auroraPhase * 0.8) * 28,
      12,
      center.x,
      center.y,
      Math.max(cw, ch) * 0.68
    );
    neb1.addColorStop(0, 'rgba(126, 34, 206, 0.36)');
    neb1.addColorStop(0.38, 'rgba(88, 28, 135, 0.18)');
    neb1.addColorStop(0.72, 'rgba(180, 83, 9, 0.06)');
    neb1.addColorStop(1, 'transparent');
    ctx.fillStyle = neb1;
    ctx.fillRect(0, 0, cw, ch);

    // Drifting starlight dust with twinkle
    for (const d of ambientDust) {
      d.y -= d.vy;
      d.x += d.vx;
      d.tw += 0.035;
      if (d.y < -0.02) { d.y = 1.02; d.x = Math.random(); }
      if (d.x < -0.02) d.x = 1.02;
      if (d.x > 1.02) d.x = -0.02;
      ctx.globalAlpha = 0.25 + 0.38 * (0.5 + 0.5 * Math.sin(d.tw));
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(d.x * cw, d.y * ch, d.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 16 Volumetric God-Rays behind the Crest
    if (godRayAlpha > 0.01) {
      godRayAngle += 0.0026;
      ctx.save();
      ctx.translate(center.x, center.y);
      ctx.rotate(godRayAngle);
      const rayLen = Math.max(cw, ch) * 0.58;
      for (let i = 0; i < 16; i++) {
        ctx.rotate((Math.PI * 2) / 16);
        const rg = ctx.createLinearGradient(0, 0, 0, rayLen);
        const isGold = i % 2 === 0;
        rg.addColorStop(0, isGold ? `rgba(245, 185, 113, ${godRayAlpha * 0.22})` : `rgba(232, 121, 249, ${godRayAlpha * 0.22})`);
        rg.addColorStop(0.48, `rgba(168, 85, 247, ${godRayAlpha * 0.07})`);
        rg.addColorStop(1, 'transparent');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.moveTo(-4, 0);
        ctx.lineTo(4, 0);
        ctx.lineTo(34, rayLen);
        ctx.lineTo(-34, rayLen);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Stage 1: Singularity Rift & Plasma Arcs
    if (revealStage === 'singularity') {
      riftProgress = Math.min(1, riftProgress + 0.03);
      if (Math.random() > 0.38) drawPlasmaArc(center.x, center.y);

      ctx.save();
      const riftH = 200 * riftProgress;
      const rg = ctx.createLinearGradient(center.x, center.y - riftH, center.x, center.y + riftH);
      rg.addColorStop(0, 'transparent');
      rg.addColorStop(0.5, '#ffffff');
      rg.addColorStop(1, 'transparent');
      ctx.strokeStyle = rg;
      ctx.lineWidth = 4 + riftProgress * 7;
      ctx.shadowColor = '#f5b971';
      ctx.shadowBlur = 28;
      ctx.beginPath();
      ctx.moveTo(center.x, center.y - riftH);
      ctx.lineTo(center.x, center.y + riftH);
      ctx.stroke();
      ctx.restore();
    }

    // Expanding Shockwaves
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const s = shockwaves[i];
      s.r += (s.maxR - s.r) * 0.085 + 6;
      s.alpha *= 0.925;
      if (s.alpha < 0.02) { shockwaves.splice(i, 1); continue; }
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = s.alpha;
      ctx.lineWidth = s.width;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Particles (Spiral Inward + Star4/Spark Outward with luminous trails)
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      if (p.type === 'inward') {
        p.dist -= p.speed * 1.42;
        p.angle += 0.072;
        p.x = center.x + Math.cos(p.angle) * p.dist;
        p.y = center.y + Math.sin(p.angle) * p.dist;
        if (p.dist < 12) { particles.splice(i, 1); continue; }
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else {
        p.px = p.x;
        p.py = p.y;
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= p.drag;
        p.vy *= p.drag;
        p.life -= p.decay;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        if (p.type === 'star4') {
          drawStar4(ctx, p.x, p.y, p.size, p.color, p.life);
        } else {
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.size * 0.68;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.px, p.py);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    rafId = requestAnimationFrame(renderCanvas);
  }

  /* ── Reveal Sequence & XP Overload Simulation ──────────────────────── */
  function clearTimers() {
    stageTimers.forEach((id) => clearTimeout(id));
    stageTimers = [];
    if (xpSimInterval) { clearInterval(xpSimInterval); xpSimInterval = 0; }
  }

  function animateCrestCounter(from, to, duration) {
    const el = document.getElementById('nl8-svg-xp-num');
    if (!el) return;
    const t0 = performance.now();
    const tick = (now) => {
      if (!isOpen) return;
      const k = Math.min(1, (now - t0) / duration);
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function startCinematicReveal(targetXp) {
    clearTimers();
    const stage = document.getElementById('nl8-stage');
    const wrap = document.getElementById('nl8-badge-wrap');
    const typo = document.getElementById('nl8-hero-typo');
    const dash = document.getElementById('nl8-dashboard');
    const flash = document.getElementById('nl8-flash');
    if (!stage || !wrap || !typo || !dash || !flash) return;

    wrap.classList.remove('is-revealed');
    wrap.classList.add('is-hidden');
    typo.classList.remove('visible');
    dash.classList.remove('visible');
    godRayAlpha = 0;
    riftProgress = 0;

    // Stage 1: Gravitational Singularity (0s - 1.15s)
    revealStage = 'singularity';
    stage.classList.add('nl8-shaking');
    spawnSingularitySpiral();
    playRiser();

    // Stage 2: Supernova Detonation & Elastic Crest Pop (1.15s)
    stageTimers.push(setTimeout(() => {
      if (!isOpen) return;
      revealStage = 'supernova';
      stage.classList.remove('nl8-shaking');
      flash.style.opacity = '0.94';
      setTimeout(() => { if (flash) flash.style.opacity = '0'; }, 200);

      const c = getBadgeCenter();
      spawnSupernova(c.x, c.y, 115);
      godRayAlpha = 0.9;
      playSupernovaChord();

      wrap.classList.remove('is-hidden');
      wrap.classList.add('is-revealed');
      animateCrestCounter(6400, Math.max(7000, targetXp || 7000), 960);
    }, 1150));

    // Stage 3: Shimmer Title & Rewards Dashboard
    stageTimers.push(setTimeout(() => {
      if (!isOpen) return;
      revealStage = 'ascended';
      typo.classList.add('visible');
    }, 1720));

    stageTimers.push(setTimeout(() => {
      if (!isOpen) return;
      dash.classList.add('visible');
    }, 2180));
  }

  function startXpOverloadSimulation(targetXp) {
    clearTimers();
    const sim = document.getElementById('nl8-xp-sim');
    const card = document.getElementById('nl8-xp-sim-card');
    const valEl = document.getElementById('nl8-xp-sim-val');
    const fillEl = document.getElementById('nl8-xp-sim-fill');
    const stEl = document.getElementById('nl8-xp-sim-status');
    if (!sim || !card || !valEl || !fillEl || !stEl) return;

    sim.classList.remove('hidden-sim');
    card.classList.remove('nl8-shaking');
    stEl.textContent = 'Синхронизация астрального резонанса…';
    let xp = 6985;
    valEl.textContent = '6 985';
    fillEl.style.width = '91%';
    playChime(520);

    xpSimInterval = setInterval(() => {
      if (!isOpen) { clearInterval(xpSimInterval); return; }
      xp += 1;
      valEl.textContent = xp.toLocaleString('ru-RU');
      fillEl.style.width = `${91 + ((xp - 6985) / 15) * 9}%`;
      playChime(520 + (xp - 6985) * 30);

      if (xp >= 7000) {
        clearInterval(xpSimInterval);
        xpSimInterval = 0;
        stEl.textContent = '✦ КРИТИЧЕСКИЙ ПРЕДЕЛ • УРОВЕНЬ 8 ДОСТИГНУТ!';
        card.classList.add('nl8-shaking');
        stageTimers.push(setTimeout(() => {
          if (!isOpen) return;
          sim.classList.add('hidden-sim');
          card.classList.remove('nl8-shaking');
          startCinematicReveal(targetXp);
        }, 500));
      }
    }, 72);
  }

  function showToast(msg) {
    const t = document.getElementById('nl8-toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { if (t) t.classList.remove('show'); }, 2700);
  }

  /* ── PNG Commemorative Card Export (1080x1350) ─────────────────────── */
  function wrapCanvasText(c, text, x, y, maxW, lineH) {
    const words = String(text || '').split(' ');
    let line = '';
    let curY = y;
    for (let i = 0; i < words.length; i++) {
      const test = line + words[i] + ' ';
      if (c.measureText(test).width > maxW && i > 0) {
        c.fillText(line.trim(), x, curY);
        line = words[i] + ' ';
        curY += lineH;
      } else {
        line = test;
      }
    }
    c.fillText(line.trim(), x, curY);
  }

  function exportLevel8PNG(snap, facts) {
    const off = document.createElement('canvas');
    off.width = 1080;
    off.height = 1350;
    const c = off.getContext('2d');

    const bg = c.createLinearGradient(0, 0, 1080, 1350);
    bg.addColorStop(0, '#14072c');
    bg.addColorStop(0.5, '#05020d');
    bg.addColorStop(1, '#270a36');
    c.fillStyle = bg;
    c.fillRect(0, 0, 1080, 1350);

    const glow = c.createRadialGradient(540, 440, 20, 540, 440, 460);
    glow.addColorStop(0, 'rgba(168, 85, 247, 0.56)');
    glow.addColorStop(0.55, 'rgba(245, 185, 113, 0.2)');
    glow.addColorStop(1, 'transparent');
    c.fillStyle = glow;
    c.fillRect(0, 0, 1080, 1350);

    c.fillStyle = 'rgba(255, 255, 255, 0.04)';
    c.strokeStyle = 'rgba(245, 185, 113, 0.48)';
    c.lineWidth = 3;
    c.beginPath();
    c.roundRect(68, 68, 944, 1214, 52);
    c.fill();
    c.stroke();

    c.fillStyle = '#f5b971';
    c.font = '700 23px "JetBrains Mono", monospace';
    c.textAlign = 'center';
    c.fillText('✦ МАКСИМАЛЬНЫЙ УРОВЕНЬ ДОСТИГНУТ • LVL 8 ✦', 540, 154);

    const finish = () => {
      c.fillStyle = '#ffffff';
      c.font = '900 54px Unbounded, sans-serif';
      c.fillText('АСТРАЛЬНЫЙ АБСОЛЮТ', 540, 820);

      c.fillStyle = '#fde68a';
      c.font = '700 28px "JetBrains Mono", monospace';
      c.fillText(`${snap.nick.toUpperCase()} • ${snap.xp.toLocaleString('ru-RU')} XP`, 540, 876);

      const f = facts[activeFactIdx] || facts[0];
      c.fillStyle = 'rgba(255, 255, 255, 0.06)';
      c.strokeStyle = 'rgba(245, 185, 113, 0.28)';
      c.lineWidth = 2;
      c.beginPath();
      c.roundRect(130, 932, 820, 205, 32);
      c.fill();
      c.stroke();

      c.fillStyle = '#ffffff';
      c.font = '700 29px Unbounded, sans-serif';
      c.fillText(`${f.icon}  ${f.title}`, 540, 1000);

      c.fillStyle = 'rgba(226, 232, 240, 0.9)';
      c.font = '500 23px Inter, sans-serif';
      wrapCanvasText(c, f.desc, 540, 1054, 740, 34);

      c.fillStyle = 'rgba(255, 255, 255, 0.48)';
      c.font = '600 22px "JetBrains Mono", monospace';
      c.fillText('NOCTRA AUDIO • LEVEL 8 ASCENSION', 540, 1222);

      const a = document.createElement('a');
      a.download = 'noctra-level-8-absolute.png';
      a.href = off.toDataURL('image/png');
      a.click();
      playChime(880);
      showToast('Памятная карточка 8 уровня сохранена в PNG 📸');
    };

    if (badgeMode === 'custom' && customBadgeDataUrl) {
      const img = new Image();
      img.onload = () => { c.drawImage(img, 290, 205, 500, 500); finish(); };
      img.onerror = finish;
      img.src = customBadgeDataUrl;
    } else if (badgeMode === 'rank8') {
      const img = new Image();
      img.onload = () => { c.drawImage(img, 295, 210, 490, 490); finish(); };
      img.onerror = finish;
      img.src = RANK8_ASSET;
    } else {
      const svgEl = document.getElementById('nl8-badge-svg');
      if (!svgEl) return finish();
      const svgStr = new XMLSerializer().serializeToString(svgEl);
      const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { c.drawImage(img, 275, 195, 530, 530); URL.revokeObjectURL(url); finish(); };
      img.onerror = () => { URL.revokeObjectURL(url); finish(); };
      img.src = url;
    }
  }

  /* ── Build Overlay DOM ─────────────────────────────────────────────── */
  function buildDom(snap, facts) {
    if (!overlayEl) {
      overlayEl = document.createElement('div');
      overlayEl.id = 'noctra-level8-overlay';
      document.body.appendChild(overlayEl);
    }

    const auraOn = localStorage.getItem(AURA_KEY) === '1';
    const titleOn = localStorage.getItem(TITLE_KEY) !== '0'; // Enabled by default when claimed!
    const f0 = facts[0];
    const initial = (snap.nick || 'N').trim().charAt(0).toUpperCase();

    overlayEl.innerHTML = `
      <canvas id="nl8-canvas"></canvas>
      <div id="nl8-viewport-aura" class="${auraOn ? 'active' : ''}"></div>
      <div id="nl8-flash"></div>

      <header class="nl8-hud">
        <div class="nl8-brand-pill nl8-glass-pill nl8-display">
          <span class="nl8-brand-dot"></span>
          <span>NOCTRA • LEVEL 8 ASCENSION</span>
        </div>
        <div class="nl8-hud-actions">
          <button type="button" class="nl8-hud-btn nl8-glass-pill" id="nl8-btn-replay">↺ Повтор</button>
          <button type="button" class="nl8-hud-btn nl8-glass-pill is-gold" id="nl8-btn-sim">⚡ Тест XP (6985→7000)</button>
          <button type="button" class="nl8-hud-btn nl8-glass-pill" id="nl8-btn-switch-emblem">🛡️ Герб Noctra</button>
          <label class="nl8-hud-btn nl8-glass-pill" style="cursor:pointer;">
            <span>🖼️ Свой PNG</span>
            <input type="file" id="nl8-file-badge" accept="image/*" style="display:none;">
          </label>
          <button type="button" class="nl8-hud-btn nl8-glass-pill" id="nl8-btn-mute">${isMuted ? '🔇 Без звука' : '🔊 Звук'}</button>
          <button type="button" class="nl8-hud-btn nl8-glass-pill is-close" id="nl8-btn-close" title="Закрыть (Esc)">✕ Закрыть</button>
        </div>
      </header>

      <main id="nl8-stage">
        <div class="nl8-badge-perspective">
          <div id="nl8-badge-wrap" class="is-hidden" title="Нажми для вспышки сверхновой">
            <div class="nl8-orbit-ring nl8-orbit-outer"></div>
            <div class="nl8-orbit-ring nl8-orbit-inner"></div>
            <div class="nl8-badge-floater">
              <svg id="nl8-badge-svg" viewBox="0 0 360 360" fill="none" xmlns="http://www.w3.org/2000/svg">
                <defs>
                  <linearGradient id="nl8Gold" x1="60" y1="30" x2="300" y2="330" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stop-color="#fff8dc"/>
                    <stop offset="30%" stop-color="#f5b971"/>
                    <stop offset="68%" stop-color="#b4692c"/>
                    <stop offset="100%" stop-color="#fde68a"/>
                  </linearGradient>
                  <linearGradient id="nl8Wing" x1="30" y1="80" x2="330" y2="280" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stop-color="#7e22ce"/>
                    <stop offset="48%" stop-color="#3b0764"/>
                    <stop offset="100%" stop-color="#c026d3"/>
                  </linearGradient>
                  <radialGradient id="nl8Gem" cx="50%" cy="44%" r="55%">
                    <stop offset="0%" stop-color="#f5d0fe"/>
                    <stop offset="42%" stop-color="#a855f7"/>
                    <stop offset="84%" stop-color="#3b0764"/>
                    <stop offset="100%" stop-color="#140424"/>
                  </radialGradient>
                </defs>

                <circle cx="180" cy="190" r="136" stroke="url(#nl8Gold)" stroke-opacity="0.22" stroke-width="1.2" stroke-dasharray="5 7"/>
                <circle cx="180" cy="190" r="118" stroke="#e879f9" stroke-opacity="0.18" stroke-width="1"/>

                <g class="nl8-halo-anim">
                  <ellipse cx="180" cy="60" rx="68" ry="15" stroke="url(#nl8Gold)" stroke-width="6.5" fill="rgba(245,185,113,0.08)"/>
                  <ellipse cx="180" cy="60" rx="52" ry="9" stroke="#ffffff" stroke-opacity="0.65" stroke-width="1.6"/>
                </g>

                <g>
                  <path d="M130 166 C82 140, 44 102, 34 62 C58 76, 90 92, 122 118 Z" fill="url(#nl8Wing)" stroke="url(#nl8Gold)" stroke-width="3" stroke-linejoin="round"/>
                  <path d="M122 192 C68 180, 32 152, 18 118 C48 128, 82 144, 118 164 Z" fill="url(#nl8Wing)" stroke="url(#nl8Gold)" stroke-width="3" stroke-linejoin="round"/>
                  <path d="M126 218 C78 220, 44 202, 28 176 C58 182, 88 190, 122 200 Z" fill="url(#nl8Wing)" stroke="url(#nl8Gold)" stroke-width="2.8" stroke-linejoin="round"/>
                  <path d="M138 242 C104 256, 74 252, 54 236 C78 234, 106 232, 132 230 Z" fill="url(#nl8Wing)" stroke="url(#nl8Gold)" stroke-width="2.5" stroke-linejoin="round"/>

                  <path d="M230 166 C278 140, 316 102, 326 62 C302 76, 270 92, 238 118 Z" fill="url(#nl8Wing)" stroke="url(#nl8Gold)" stroke-width="3" stroke-linejoin="round"/>
                  <path d="M238 192 C292 180, 328 152, 342 118 C312 128, 278 144, 242 164 Z" fill="url(#nl8Wing)" stroke="url(#nl8Gold)" stroke-width="3" stroke-linejoin="round"/>
                  <path d="M234 218 C282 220, 316 202, 332 176 C302 182, 272 190, 238 200 Z" fill="url(#nl8Wing)" stroke="url(#nl8Gold)" stroke-width="2.8" stroke-linejoin="round"/>
                  <path d="M222 242 C256 256, 286 252, 306 236 C282 234, 254 232, 228 230 Z" fill="url(#nl8Wing)" stroke="url(#nl8Gold)" stroke-width="2.5" stroke-linejoin="round"/>
                </g>

                <path d="M158 264 L142 324 L168 308 L180 330 L192 308 L218 324 L202 264 Z" fill="url(#nl8Wing)" stroke="url(#nl8Gold)" stroke-width="3" stroke-linejoin="round"/>

                <g class="nl8-core-anim">
                  <polygon points="180,96 266,192 180,290 94,192" fill="#1a0630" stroke="url(#nl8Gold)" stroke-width="6.5" stroke-linejoin="round"/>
                  <polygon points="180,110 252,192 180,276 108,192" fill="url(#nl8Gem)" stroke="#e879f9" stroke-opacity="0.7" stroke-width="2"/>
                  <polygon points="180,110 252,192 180,192" fill="rgba(255,255,255,0.12)"/>
                  <polygon points="180,110 108,192 180,192" fill="rgba(232,121,249,0.1)"/>

                  <path d="M180 80 Q180 104 202 104 Q180 104 180 128 Q180 104 158 104 Q180 104 180 80 Z" fill="#fffdf5"/>

                  <text x="180" y="166" text-anchor="middle" fill="#fde68a" font-family="JetBrains Mono, monospace" font-weight="800" font-size="13" letter-spacing="3">LVL 8 • MAX</text>
                  <text id="nl8-svg-xp-num" x="180" y="210" text-anchor="middle" fill="#ffffff" font-family="Cinzel, Georgia, serif" font-weight="900" font-size="44" style="filter:drop-shadow(0 4px 12px rgba(0,0,0,0.9));">${snap.xp}</text>
                  <text x="180" y="238" text-anchor="middle" fill="#f5d0fe" font-family="Unbounded, sans-serif" font-weight="700" font-size="10" letter-spacing="3.5">NOCTRA</text>
                </g>
              </svg>

              <img id="nl8-rank8-img" class="hidden" src="${RANK8_ASSET}" alt="Level 8 Crest">
            </div>
            <div id="nl8-badge-sheen"></div>
          </div>
        </div>

        <div id="nl8-hero-typo">
          <span class="nl8-eyebrow nl8-mono">Максимальный 8 уровень • Бог звука</span>
          <h1 class="nl8-title nl8-display">АСТРАЛЬНЫЙ АБСОЛЮТ</h1>
          <div class="nl8-user-pill">
            ${snap.avatar
              ? `<img class="nl8-user-av" src="${esc(snap.avatar)}" alt="" onerror="this.style.display='none'">`
              : `<span class="nl8-user-av">${esc(initial)}</span>`}
            <span class="nl8-user-name">${esc(snap.nick)}</span>
            <span id="nl8-live-title-tag" class="nl8-title-tag nl8-mono" style="${titleOn ? '' : 'display:none;'}">✦ АБСОЛЮТ • LVL 8</span>
          </div>
          <div class="nl8-metrics-row nl8-mono">
            <span class="nl8-metric-chip gold">✦ ${snap.xp.toLocaleString('ru-RU')} / 7 000 XP (100%)</span>
            <span class="nl8-metric-chip">🏆 Ранг VIII: Бог</span>
            <span class="nl8-metric-chip">🎧 ${String(snap.hours).replace('.', ',')} ч в эфире</span>
          </div>
        </div>

        <section id="nl8-dashboard">
          <div class="nl8-card">
            <div class="nl8-fact-head">
              <span class="nl8-fact-kicker nl8-mono">✦ Хроника вознесения (<span id="nl8-fact-counter">01 / 04</span>)</span>
              <div class="nl8-fact-dots" id="nl8-fact-dots"></div>
            </div>
            <div class="nl8-fact-body" id="nl8-fact-body">
              <div class="nl8-fact-left">
                <div class="nl8-fact-ico" id="nl8-fact-ico">${f0.icon}</div>
                <div>
                  <h3 class="nl8-fact-title nl8-display" id="nl8-fact-title">${esc(f0.title)}</h3>
                  <p class="nl8-fact-desc" id="nl8-fact-desc">${esc(f0.desc)}</p>
                </div>
              </div>
              <button type="button" class="nl8-fact-next" id="nl8-btn-next-fact">Факт →</button>
            </div>

            <div class="nl8-rewards-grid">
              <button type="button" class="nl8-reward-btn ${auraOn ? 'is-active' : ''}" id="nl8-rew-aura">
                <span class="nl8-reward-left">
                  <span class="nl8-reward-ico">👑</span>
                  <span>
                    <span class="nl8-reward-name" style="display:block;">Аура «Нимб»</span>
                    <span class="nl8-reward-sub">Сияние аватара в профиле</span>
                  </span>
                </span>
                <span class="nl8-reward-state nl8-mono" id="nl8-rew-aura-st">${auraOn ? 'Вкл ✓' : 'Вкл'}</span>
              </button>

              <button type="button" class="nl8-reward-btn ${titleOn ? 'is-active' : ''}" id="nl8-rew-title">
                <span class="nl8-reward-left">
                  <span class="nl8-reward-ico">🔮</span>
                  <span>
                    <span class="nl8-reward-name" style="display:block;">Титул «Абсолют»</span>
                    <span class="nl8-reward-sub">Плашка в профиле Noctra</span>
                  </span>
                </span>
                <span class="nl8-reward-state nl8-mono" id="nl8-rew-title-st">${titleOn ? 'Вкл ✓' : 'Вкл'}</span>
              </button>

              <button type="button" class="nl8-reward-btn" id="nl8-rew-nova">
                <span class="nl8-reward-left">
                  <span class="nl8-reward-ico">💥</span>
                  <span>
                    <span class="nl8-reward-name" style="display:block;">Сверхновая</span>
                    <span class="nl8-reward-sub">Импульс звёздных частиц</span>
                  </span>
                </span>
                <span class="nl8-reward-state nl8-mono" style="color:#f5b971;">Залп ⚡</span>
              </button>
            </div>
          </div>

          <div class="nl8-actions-row">
            <button type="button" class="nl8-btn-claim nl8-display" id="nl8-btn-claim">✦ Активировать награды в профиле</button>
            <button type="button" class="nl8-btn-png nl8-glass-pill" id="nl8-btn-png">📸 Сохранить карточку PNG</button>
          </div>
        </section>
      </main>

      <div id="nl8-xp-sim" class="hidden-sim">
        <div id="nl8-xp-sim-card" class="nl8-card nl8-xp-sim-card">
          <div class="nl8-mono" style="font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#e879f9;">Уровень 7 ➔ Уровень 8</div>
          <div class="nl8-mono" style="font-size:32px;font-weight:900;margin-top:8px;color:#fff;">
            <span id="nl8-xp-sim-val">6 985</span> <span style="font-size:15px;color:rgba(255,255,255,0.45);">/ 7 000 XP</span>
          </div>
          <div class="nl8-xp-track"><div id="nl8-xp-sim-fill" class="nl8-xp-fill"></div></div>
          <div id="nl8-xp-sim-status" class="nl8-mono" style="font-size:11.5px;color:#fde68a;margin-top:12px;">Синхронизация…</div>
        </div>
      </div>

      <div id="nl8-toast" class="nl8-glass-pill">Готово ✨</div>
    `;

    canvas = document.getElementById('nl8-canvas');
    ctx = canvas.getContext('2d');
    renderFactDots(facts);
    bindDomEvents(snap, facts);
  }

  function renderFactDots(facts) {
    const box = document.getElementById('nl8-fact-dots');
    if (!box) return;
    box.innerHTML = '';
    facts.forEach((_, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `nl8-fact-dot${idx === activeFactIdx ? ' active' : ''}`;
      b.onclick = (e) => setFact(idx, facts, e);
      box.appendChild(b);
    });
  }

  function setFact(idx, facts, ev) {
    activeFactIdx = idx;
    const body = document.getElementById('nl8-fact-body');
    if (!body) return;
    body.classList.add('switching');
    if (ev) spawnSparks(ev.clientX, ev.clientY, 14);
    playChime(580 + idx * 48);

    setTimeout(() => {
      const f = facts[activeFactIdx];
      const ico = document.getElementById('nl8-fact-ico');
      const tit = document.getElementById('nl8-fact-title');
      const dsc = document.getElementById('nl8-fact-desc');
      const cnt = document.getElementById('nl8-fact-counter');
      if (ico) ico.textContent = f.icon;
      if (tit) tit.textContent = f.title;
      if (dsc) dsc.textContent = f.desc;
      if (cnt) cnt.textContent = `0${activeFactIdx + 1} / 0${facts.length}`;
      renderFactDots(facts);
      body.classList.remove('switching');
    }, 170);
  }

  function notifyProfileRewardChanged() {
    try { window.dispatchEvent(new CustomEvent('noctra:level8-rewards')); } catch (_) {}
  }

  function bindDomEvents(snap, facts) {
    const wrap = document.getElementById('nl8-badge-wrap');
    const sheen = document.getElementById('nl8-badge-sheen');
    if (wrap && sheen) {
      wrap.addEventListener('pointermove', (e) => {
        if (!wrap.classList.contains('is-revealed')) return;
        const r = wrap.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width;
        const y = (e.clientY - r.top) / r.height;
        wrap.style.transform = `rotateX(${(0.5 - y) * 24}deg) rotateY(${(x - 0.5) * 24}deg) scale(1.04)`;
        sheen.style.setProperty('--sx', `${x * 100}%`);
        sheen.style.setProperty('--sy', `${y * 100}%`);
      });
      wrap.addEventListener('pointerleave', () => {
        if (wrap.classList.contains('is-revealed')) {
          wrap.style.transform = 'rotateX(0deg) rotateY(0deg) scale(1)';
        }
      });
      wrap.addEventListener('click', (e) => {
        spawnSparks(e.clientX, e.clientY, 26);
        const c = getBadgeCenter();
        shockwaves.push({ x: c.x, y: c.y, r: 16, maxR: 280, alpha: 0.75, width: 3, color: '#f5b971' });
        playChime(780);
      });
    }

    document.getElementById('nl8-btn-close')?.addEventListener('click', close);
    document.getElementById('nl8-btn-replay')?.addEventListener('click', () => startCinematicReveal(snap.xp));
    document.getElementById('nl8-btn-sim')?.addEventListener('click', () => startXpOverloadSimulation(snap.xp));
    document.getElementById('nl8-btn-mute')?.addEventListener('click', (e) => {
      isMuted = !isMuted;
      e.currentTarget.textContent = isMuted ? '🔇 Без звука' : '🔊 Звук';
      if (!isMuted) playChime(660);
    });

    document.getElementById('nl8-btn-switch-emblem')?.addEventListener('click', (e) => {
      const svg = document.getElementById('nl8-badge-svg');
      const img = document.getElementById('nl8-rank8-img');
      if (!svg || !img) return;
      if (badgeMode === 'celestial') {
        badgeMode = 'rank8';
        img.src = RANK8_ASSET;
        img.classList.remove('hidden');
        svg.classList.add('hidden');
        e.currentTarget.textContent = '💎 Астральный кристалл';
      } else {
        badgeMode = 'celestial';
        svg.classList.remove('hidden');
        img.classList.add('hidden');
        e.currentTarget.textContent = '🛡️ Герб Noctra';
      }
      const c = getBadgeCenter();
      spawnSupernova(c.x, c.y, 50);
      playChime(820);
    });

    document.getElementById('nl8-file-badge')?.addEventListener('change', (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (re) => {
        customBadgeDataUrl = re.target.result;
        badgeMode = 'custom';
        const svg = document.getElementById('nl8-badge-svg');
        const img = document.getElementById('nl8-rank8-img');
        if (img && svg) {
          img.src = customBadgeDataUrl;
          img.classList.remove('hidden');
          svg.classList.add('hidden');
        }
        const c = getBadgeCenter();
        spawnSupernova(c.x, c.y, 55);
        playChime(880);
        showToast('Твой значок установлен в астральную ауру ✨');
      };
      reader.readAsDataURL(file);
    });

    document.getElementById('nl8-btn-next-fact')?.addEventListener('click', (e) => {
      setFact((activeFactIdx + 1) % facts.length, facts, e);
    });

    document.getElementById('nl8-rew-aura')?.addEventListener('click', (e) => {
      const btn = e.currentTarget;
      const aura = document.getElementById('nl8-viewport-aura');
      const st = document.getElementById('nl8-rew-aura-st');
      const next = !btn.classList.contains('is-active');
      btn.classList.toggle('is-active', next);
      if (aura) aura.classList.toggle('active', next);
      if (st) st.textContent = next ? 'Вкл ✓' : 'Выкл';
      try { localStorage.setItem(AURA_KEY, next ? '1' : '0'); } catch (_) {}
      notifyProfileRewardChanged();
      spawnSparks(e.clientX, e.clientY, 18);
      playChime(next ? 840 : 520);
    });

    document.getElementById('nl8-rew-title')?.addEventListener('click', (e) => {
      const btn = e.currentTarget;
      const tag = document.getElementById('nl8-live-title-tag');
      const st = document.getElementById('nl8-rew-title-st');
      const next = !btn.classList.contains('is-active');
      btn.classList.toggle('is-active', next);
      if (tag) tag.style.display = next ? '' : 'none';
      if (st) st.textContent = next ? 'Вкл ✓' : 'Выкл';
      try { localStorage.setItem(TITLE_KEY, next ? '1' : '0'); } catch (_) {}
      notifyProfileRewardChanged();
      spawnSparks(e.clientX, e.clientY, 18);
      playChime(next ? 760 : 480);
    });

    document.getElementById('nl8-rew-nova')?.addEventListener('click', (e) => {
      const c = getBadgeCenter();
      spawnSupernova(c.x, c.y, 100);
      spawnSparks(e.clientX, e.clientY, 22);
      playSupernovaChord();
    });

    document.getElementById('nl8-btn-claim')?.addEventListener('click', () => {
      try {
        localStorage.setItem(AURA_KEY, '1');
        localStorage.setItem(TITLE_KEY, '1');
      } catch (_) {}
      document.getElementById('nl8-rew-aura')?.classList.add('is-active');
      document.getElementById('nl8-rew-title')?.classList.add('is-active');
      document.getElementById('nl8-viewport-aura')?.classList.add('active');
      const tag = document.getElementById('nl8-live-title-tag');
      if (tag) tag.style.display = '';
      const s1 = document.getElementById('nl8-rew-aura-st');
      const s2 = document.getElementById('nl8-rew-title-st');
      if (s1) s1.textContent = 'Вкл ✓';
      if (s2) s2.textContent = 'Вкл ✓';
      notifyProfileRewardChanged();

      const c = getBadgeCenter();
      spawnSupernova(c.x, c.y, 115);
      spawnSupernova(cw * 0.22, ch * 0.28, 45);
      spawnSupernova(cw * 0.78, ch * 0.28, 45);
      playSupernovaChord();
      showToast('Аура «Нимб» и титул «✦ АБСОЛЮТ • LVL 8» активированы в профиле! ✨');
    });

    document.getElementById('nl8-btn-png')?.addEventListener('click', () => exportLevel8PNG(snap, facts));
  }

  function onKeyDown(e) {
    if (!isOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }

  function open(options = {}) {
    const snap = getUserSnapshot();
    const facts = buildFacts(snap);
    activeFactIdx = 0;
    badgeMode = 'celestial';
    particles.length = 0;
    shockwaves.length = 0;

    buildDom(snap, facts);
    isOpen = true;
    overlayEl.classList.add('open');
    resizeCanvas();

    window.addEventListener('resize', resizeCanvas);
    window.addEventListener('keydown', onKeyDown, true);
    if (!rafId) rafId = requestAnimationFrame(renderCanvas);

    if (options && options.simulateXp) {
      startXpOverloadSimulation(snap.xp);
    } else {
      startCinematicReveal(snap.xp);
    }
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    clearTimers();
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    window.removeEventListener('resize', resizeCanvas);
    window.removeEventListener('keydown', onKeyDown, true);
    particles.length = 0;
    shockwaves.length = 0;
    if (overlayEl) {
      overlayEl.classList.remove('open');
      overlayEl.innerHTML = ''; // Clean DOM so zero invisible elements ever block drag/scroll
    }
  }

  window.NoctraLevel8 = { open, close };
})();
