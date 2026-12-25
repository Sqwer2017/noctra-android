/* =========================================================================
   NOCTRA ANIMATED ONBOARDING & "WHAT'S NEW IN 1.2.0" TOUR (PC & Android)
   - First launch: System-detected language + NoctraCloud priority sign-in
     + Google Drive alternative + Interface/Theme/Liquid Glass quick setup
   - Version 1.2.0 update: Animated "Что нового в Noctra 1.2.0" showcase
   ========================================================================= */
(function () {
  'use strict';

  const SETUP_DONE_KEY = 'noctra_setup_done';
  const ONBOARD_V1_KEY = 'noctra_onboarding_v1_done';
  const WHATS_NEW_KEY = 'noctra_whats_new_120_seen';

  let mode = 'whatsnew'; // 'onboarding' | 'whatsnew'
  let step = 0; // 0: Sync & Language, 1: Interface & Liquid Glass, 2: What's New 1.2.0
  let authBusy = false;
  let authStatus = '';

  function isMobile() {
    return document.documentElement.classList.contains('is-mobile') || /android|iphone|ipad|mobile/i.test(navigator.userAgent || '');
  }

  function getLang() {
    const raw = (localStorage.getItem('muriel_ui_lang') || localStorage.getItem('riff_ui_lang') || navigator.language || 'ru').toLowerCase();
    if (raw.startsWith('ru')) return 'ru';
    if (raw.startsWith('uk')) return 'uk';
    return 'en';
  }

  function tr(en, ru, uk) {
    const l = getLang();
    if (l === 'ru') return ru || en;
    if (l === 'uk') return uk || ru || en;
    return en;
  }

  function esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function setAppLanguage(code) {
    try {
      localStorage.setItem('riff_ui_lang', code);
      localStorage.setItem('muriel_ui_lang', code);
    } catch (_) {}
    try {
      if (window.MurielI18n && typeof window.MurielI18n.setLang === 'function') {
        window.MurielI18n.setLang(code);
      } else if (typeof window.applyI18n === 'function') {
        window.applyI18n(code);
      } else {
        const opt = document.querySelector(`[data-lang="${code}"]`);
        if (opt) opt.click();
      }
    } catch (_) {}
    render();
  }

  function ensureBackdrop() {
    let el = document.getElementById('nob-backdrop');
    if (!el) {
      el = document.createElement('div');
      el.id = 'nob-backdrop';
      el.className = 'nob-backdrop hidden';
      el.innerHTML = `<div class="nob-modal" id="nob-modal" data-no-i18n></div>`;
      el.addEventListener('click', (e) => {
        if (e.target === el && mode === 'whatsnew') close();
      });
      document.body.appendChild(el);
    }
    // Always ensure #nob-backdrop is the last child of <body> so it floats above Settings & all modals!
    if (el.parentElement !== document.body || document.body.lastElementChild !== el) {
      document.body.appendChild(el);
    }
    return el;
  }

  function markCompleted() {
    try {
      localStorage.setItem(SETUP_DONE_KEY, '1');
      localStorage.setItem(ONBOARD_V1_KEY, '1');
      localStorage.setItem(WHATS_NEW_KEY, '1');
    } catch (_) {}
  }

  function close() {
    markCompleted();
    const el = document.getElementById('nob-backdrop');
    if (el) el.classList.add('hidden');
  }

  function buildWhatsNewFeaturesHtml() {
    const items = [
      {
        ico: '🔊',
        title: tr('Noctra Connect — Cross-Device Control', 'Noctra Connect — Управление устройствами', 'Noctra Connect — Керування пристроями'),
        desc: tr(
          'Transfer music, queue & timestamp between PC and phone in one tap — works even when your phone screen is off.',
          'Переносите звук, очередь и таймкод между ПК и телефоном в одно касание — работает даже в фоне и с выключенным экраном!',
          'Переносьте звук і чергу між ПК та телефоном одним дотиком — працює навіть із вимкненим екраном.'
        )
      },
      {
        ico: '✨',
        title: tr('Noctra Jam — Listen with up to 32 Friends', 'Noctra Jam — Слушайте вместе до 32 друзей', 'Noctra Jam — Слухайте разом до 32 друзів'),
        desc: tr(
          'Create shared rooms online or on one speaker. Invite friends via HTTPS link or QR code from any camera, Discord or Telegram.',
          'Совместные комнаты онлайн или на одной колонке. Приглашайте по HTTPS-ссылке или QR-коду через любую камеру, Discord и Telegram.',
          'Спільні кімнати онлайн або в одній кімнаті за HTTPS-посиланням чи QR-кодом.'
        )
      },
      {
        ico: '☁️',
        title: tr('NoctraCloud 2.0 — Instant Live Sync', 'NoctraCloud 2.0 — Мгновенное облако', 'NoctraCloud 2.0 — Миттєва хмара'),
        desc: tr(
          'Liked songs (sorted newest-first!), playlists, albums, followed artists, XP level & listening streak sync live across all devices.',
          'Избранные треки (всегда сверху!), плейлисты, альбомы, подписки на артистов, уровень и стрик мгновенно синхронизируются между устройствами.',
          'Обрані треки, плейлисти, альбоми, артисти та стрік синхронізуються миттєво.'
        )
      },
      {
        ico: '🎯',
        title: tr('Smart Link Search, Waterfall Engine & Swipes', 'Умные ссылки, точный движок и свайпы', 'Розумні посилання, точний рушій та свайпи'),
        desc: tr(
          'Paste YouTube Music / Spotify / Apple Music links right into Search, enjoy exact ISRC track matching, and swipe left/right on the mobile mini-player.',
          'Кидайте ссылки из YouTube Music / Spotify / Apple Music прямо в поиск, наслаждайтесь точным подбором оригиналов и листайте треки свайпом по мини-плееру!',
          'Вставляйте посилання прямо в пошук і перемикайте треки свайпом на міні-плеєрі.'
        )
      }
    ];
    return items.map((f) => `
      <div class="nob-feat">
        <div class="nob-feat-ico">${f.ico}</div>
        <div>
          <div class="nob-feat-title">${esc(f.title)}</div>
          <div class="nob-feat-desc">${esc(f.desc)}</div>
        </div>
      </div>
    `).join('');
  }

  function render() {
    const wrap = ensureBackdrop();
    const modal = wrap.querySelector('#nob-modal');
    if (!modal) return;

    const sb = window.NoctraSupabaseSync;
    const sess = sb && typeof sb.getSession === 'function' ? sb.getSession() : null;
    const curLang = getLang();

    let headerTitle = '';
    let kickerText = 'NOCTRA 1.2.0';
    let bodyHtml = '';
    let footerHtml = '';

    if (mode === 'whatsnew') {
      kickerText = tr('UPDATE 1.2.0 • WHAT’S NEW', 'ОБНОВЛЕНИЕ 1.2.0 • ЧТО НОВОГО', 'ОНОВЛЕННЯ 1.2.0 • ЩО НОВОГО');
      headerTitle = tr('Meet the New Noctra 1.2.0', 'Встречайте Noctra 1.2.0', 'Зустрічайте Noctra 1.2.0');
      bodyHtml = buildWhatsNewFeaturesHtml();
      footerHtml = `
        <button type="button" class="nob-btn-sec" id="nob-open-full-setup">${esc(tr('Quick Setup', 'Быстрая настройка', 'Швидке налаштування'))}</button>
        <button type="button" class="nob-btn-pri" id="nob-finish">${esc(tr('Awesome, let’s go!', 'Круто, погнали!', 'Круто, поїхали!'))}</button>
      `;
    } else {
      // Multi-step First-Launch Onboarding (3 steps)
      if (step === 0) {
        kickerText = tr('STEP 1 OF 3 • WELCOME', 'ШАГ 1 ИЗ 3 • ДОБРО ПОЖАЛОВАТЬ', 'КРОК 1 З 3 • ЛАСКАВО ПРОСИМО');
        headerTitle = tr('Welcome to Noctra', 'Добро пожаловать в Noctra', 'Ласкаво просимо до Noctra');
        bodyHtml = `
          <div class="nob-card">
            <div class="nob-card-head">
              <div class="nob-card-title">🌐 ${esc(tr('Interface Language', 'Язык интерфейса', 'Мова інтерфейсу'))}</div>
              <span class="nob-tag">${esc(tr('Auto-detected', 'Авто-система', 'Авто-система'))}</span>
            </div>
            <div class="nob-lang-pills">
              <button type="button" class="nob-lang-btn ${curLang === 'ru' ? 'active' : ''}" data-nob-lang="ru">🇷🇺 Русский</button>
              <button type="button" class="nob-lang-btn ${curLang === 'en' ? 'active' : ''}" data-nob-lang="en">🇬🇧 English</button>
              <button type="button" class="nob-lang-btn ${curLang === 'uk' ? 'active' : ''}" data-nob-lang="uk">🇺🇦 Українська</button>
            </div>
          </div>

          <div class="nob-card is-priority">
            <div class="nob-card-head">
              <div class="nob-card-title">☁️ NoctraCloud</div>
              <span class="nob-tag">${esc(tr('Recommended', 'В приоритете', 'Рекомендовано'))}</span>
            </div>
            <div class="nob-card-sub">
              ${esc(tr(
                'Instant real-time sync for favorites, playlists, albums, streaks & Noctra Connect across PC and Android.',
                'Мгновенная синхронизация избранных треков, плейлистов, альбомов, стриков и управления Noctra Connect между ПК и телефоном.',
                'Миттєва синхронізація обраного, плейлистів, стріків та Noctra Connect між ПК і телефоном.'
              ))}
            </div>
            ${sess ? `
              <div style="padding:10px 12px;border-radius:13px;background:rgba(16,185,129,0.15);border:1px solid rgba(52,211,153,0.4);color:#6ee7b7;font-size:13px;font-weight:700;">
                ✓ ${esc(tr('Connected as', 'Подключено:', 'Підключено:'))} ${esc(sess.user.email)}
              </div>
            ` : `
              <div class="nob-auth-row">
                <input type="email" class="nob-input" id="nob-nc-email" placeholder="Email" autocomplete="email">
                <input type="password" class="nob-input" id="nob-nc-pass" placeholder="${esc(tr('Password (min 6)', 'Пароль (от 6 симв.)', 'Пароль (від 6 симв.)'))}" autocomplete="current-password">
              </div>
              <div style="display:flex;gap:8px;">
                <button type="button" class="nob-btn-pri" id="nob-nc-signin" style="padding:10px 14px;font-size:13px;" ${authBusy ? 'disabled' : ''}>
                  ${esc(authBusy ? tr('Connecting…', 'Подключение…', 'Підключення…') : tr('Sign in to NoctraCloud', 'Войти в NoctraCloud', 'Увійти в NoctraCloud'))}
                </button>
                <button type="button" class="nob-btn-sec" id="nob-nc-signup" style="padding:10px 14px;font-size:13px;" ${authBusy ? 'disabled' : ''}>
                  ${esc(tr('Create account', 'Регистрация', 'Реєстрація'))}
                </button>
              </div>
              ${authStatus ? `<div style="font-size:12px;color:#fda4af;">${esc(authStatus)}</div>` : ''}
            `}
          </div>

          <div class="nob-card">
            <div class="nob-card-head">
              <div class="nob-card-title">📁 ${esc(tr('Google Drive Backup', 'Резервная копия Google Диск', 'Резервна копія Google Диск'))}</div>
            </div>
            <div class="nob-card-sub">${esc(tr('Alternative cloud backup in your personal Google Drive.', 'Альтернативная синхронизация через ваш личный Google Диск.', 'Альтернативна синхронізація через Google Диск.'))}</div>
            <button type="button" class="nob-btn-sec" id="nob-gdrive-btn" style="width:100%;">
              ${esc(tr('Connect Google Drive', 'Войти через Google Диск', 'Увійти через Google Диск'))}
            </button>
          </div>
        `;
        footerHtml = `
          <button type="button" class="nob-btn-sec" id="nob-skip">${esc(tr('Skip', 'Пропустить', 'Пропустити'))}</button>
          <button type="button" class="nob-btn-pri" id="nob-next">${esc(tr('Next: Interface →', 'Далее: Интерфейс →', 'Далі: Інтерфейс →'))}</button>
        `;
      } else if (step === 1) {
        kickerText = tr('STEP 2 OF 3 • APPEARANCE', 'ШАГ 2 ИЗ 3 • ИНТЕРФЕЙС', 'КРОК 2 З 3 • ІНТЕРФЕЙС');
        headerTitle = tr('Customize Your Style', 'Настройте интерфейс под себя', 'Налаштуйте інтерфейс');

        const isSideNav = document.documentElement.classList.contains('mobile-side-nav') || localStorage.getItem('muriel_mobile_hidden_nav') !== '0';
        let lgOn = document.body.classList.contains('liquid-glass');
        try {
          const adv = JSON.parse(localStorage.getItem('muriel_adv_settings') || localStorage.getItem('riff_adv_settings') || '{}');
          if (adv && adv.liquid_glass) lgOn = true;
        } catch (_) {}

        const swatches = ['#7C6BF2', '#5B9DF9', '#3DDC97', '#EC4899', '#F59E0B'];
        const curAccent = (localStorage.getItem('muriel_theme_accent') || localStorage.getItem('riff_theme_accent') || '#7C6BF2').toUpperCase();

        bodyHtml = `
          ${isMobile() ? `
            <div class="nob-card">
              <div class="nob-card-title">🧭 ${esc(tr('Navigation Layout', 'Расположение меню', 'Розташування меню'))}</div>
              <div class="nob-two-grid">
                <button type="button" class="nob-choice-btn ${isSideNav ? 'active' : ''}" id="nob-nav-side">${esc(tr('Side Menu', 'Боковое меню', 'Бокове меню'))}</button>
                <button type="button" class="nob-choice-btn ${!isSideNav ? 'active' : ''}" id="nob-nav-bottom">${esc(tr('Bottom Bar', 'Нижнее меню', 'Нижнє меню'))}</button>
              </div>
            </div>
          ` : ''}

          <div class="nob-card">
            <div class="nob-card-title">🎨 ${esc(tr('Accent Color', 'Цветовой акцент', 'Кольоровий акцент'))}</div>
            <div class="nob-card-sub">${esc(tr('Adapts buttons, active glows and player accents.', 'Меняет палитру кнопок, свечения и акцентов плеера.', 'Змінює палітру кнопок та акцентів плеєра.'))}</div>
            <div class="nob-swatches">
              ${swatches.map((hex) => `<button type="button" class="nob-swatch ${curAccent === hex ? 'active' : ''}" data-nob-hex="${hex}" style="background:${hex};"></button>`).join('')}
            </div>
          </div>

          <div class="nob-card">
            <div class="nob-card-head">
              <div>
                <div class="nob-card-title">💎 ${esc(tr('Liquid Glass', 'Жидкое стекло', 'Рідке скло'))}</div>
                <div class="nob-card-sub" style="margin-top:4px;">${esc(tr('Translucent glass surfaces with soft refraction & highlights.', 'Полупрозрачные стеклянные панели с оптическими бликами.', 'Напівпрозорі скляні панелі з відблисками.'))}</div>
              </div>
              <button type="button" class="nob-choice-btn ${lgOn ? 'active' : ''}" id="nob-lg-btn" style="min-width:96px;">
                ${lgOn ? esc(tr('Enabled ✓', 'Включено ✓', 'Увімкнено ✓')) : esc(tr('Enable', 'Включить', 'Увімкнути'))}
              </button>
            </div>
          </div>
        `;
        footerHtml = `
          <button type="button" class="nob-btn-sec" id="nob-prev">← ${esc(tr('Back', 'Назад', 'Назад'))}</button>
          <button type="button" class="nob-btn-pri" id="nob-next">${esc(tr("Next: What's New →", 'Далее: Что нового →', 'Далі: Що нового →'))}</button>
        `;
      } else {
        kickerText = tr('STEP 3 OF 3 • WHAT’S NEW IN 1.2.0', 'ШАГ 3 ИЗ 3 • ЧТО НОВОГО В 1.2.0', 'КРОК 3 З 3 • ЩО НОВОГО В 1.2.0');
        headerTitle = tr('New Superpowers in 1.2.0', 'Новые возможности Noctra 1.2.0', 'Нові можливості Noctra 1.2.0');
        bodyHtml = buildWhatsNewFeaturesHtml();
        footerHtml = `
          <button type="button" class="nob-btn-sec" id="nob-prev">← ${esc(tr('Back', 'Назад', 'Назад'))}</button>
          <button type="button" class="nob-btn-pri" id="nob-finish">✨ ${esc(tr('Start Listening', 'Начать слушать', 'Почати слухати'))}</button>
        `;
      }
    }

    modal.innerHTML = `
      <div class="nob-top">
        <div class="nob-brand-row">
          <div class="nob-logo-orb">
            <img src="assets/icon.png" alt="Noctra" onerror="this.style.display='none'">
          </div>
          <div>
            <div class="nob-kicker">${esc(kickerText)}</div>
            <div class="nob-title">${esc(headerTitle)}</div>
          </div>
        </div>
        <button type="button" class="nob-close" id="nob-close-x">✕</button>
      </div>
      ${mode === 'onboarding' ? `
        <div class="nob-steps-bar">
          <span class="nob-step-dot ${step >= 0 ? 'active' : ''}"></span>
          <span class="nob-step-dot ${step >= 1 ? 'active' : ''}"></span>
          <span class="nob-step-dot ${step >= 2 ? 'active' : ''}"></span>
        </div>
      ` : ''}
      <div class="nob-body">${bodyHtml}</div>
      <div class="nob-footer">${footerHtml}</div>
    `;

    wrap.classList.remove('hidden');

    // Bind handlers
    modal.querySelector('#nob-close-x')?.addEventListener('click', close);
    modal.querySelector('#nob-skip')?.addEventListener('click', close);
    modal.querySelector('#nob-finish')?.addEventListener('click', close);
    modal.querySelector('#nob-next')?.addEventListener('click', () => { step = Math.min(2, step + 1); render(); });
    modal.querySelector('#nob-prev')?.addEventListener('click', () => { step = Math.max(0, step - 1); render(); });
    modal.querySelector('#nob-open-full-setup')?.addEventListener('click', () => {
      mode = 'onboarding';
      step = 0;
      render();
    });

    modal.querySelectorAll('[data-nob-lang]').forEach((b) => {
      b.addEventListener('click', () => setAppLanguage(b.dataset.nobLang));
    });

    // NoctraCloud Sign In / Sign Up
    const runAuth = async (isSignUp) => {
      if (authBusy || !window.NoctraSupabaseSync) return;
      const email = modal.querySelector('#nob-nc-email')?.value || '';
      const pass = modal.querySelector('#nob-nc-pass')?.value || '';
      authBusy = true;
      authStatus = '';
      render();
      try {
        if (isSignUp) await window.NoctraSupabaseSync.signUp(email, pass);
        else await window.NoctraSupabaseSync.signIn(email, pass);
        authStatus = '';
      } catch (err) {
        authStatus = (err && err.message) || 'Auth error';
      } finally {
        authBusy = false;
        render();
      }
    };
    modal.querySelector('#nob-nc-signin')?.addEventListener('click', () => runAuth(false));
    modal.querySelector('#nob-nc-signup')?.addEventListener('click', () => runAuth(true));

    modal.querySelector('#nob-gdrive-btn')?.addEventListener('click', () => {
      const btn = document.getElementById('btn-gdrive-login') || document.getElementById('gd-login');
      if (btn) btn.click();
    });

    // Navigation style (mobile)
    modal.querySelector('#nob-nav-side')?.addEventListener('click', () => {
      if (typeof window.__noctraSetSideNav === 'function') window.__noctraSetSideNav(true, true);
      render();
    });
    modal.querySelector('#nob-nav-bottom')?.addEventListener('click', () => {
      if (typeof window.__noctraSetSideNav === 'function') window.__noctraSetSideNav(false, true);
      render();
    });

    // Accent swatches
    modal.querySelectorAll('[data-nob-hex]').forEach((sw) => {
      sw.addEventListener('click', () => {
        const hex = sw.dataset.nobHex;
        try {
          localStorage.setItem('muriel_theme_accent', hex);
          localStorage.setItem('riff_theme_accent', hex);
        } catch (_) {}
        const inp = document.getElementById('custom-color-input');
        if (inp) {
          inp.value = hex;
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          inp.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          document.documentElement.style.setProperty('--md-sys-color-primary', hex);
        }
        render();
      });
    });

    // Liquid Glass toggle
    modal.querySelector('#nob-lg-btn')?.addEventListener('click', () => {
      const currentlyOn = document.body.classList.contains('liquid-glass');
      const next = !currentlyOn;
      if (typeof window.__noctraSetLiquidGlass === 'function') {
        window.__noctraSetLiquidGlass(next);
      } else {
        const switchBtn = document.getElementById('btn-liquid-glass');
        if (switchBtn) switchBtn.click();
        else {
          document.body.classList.toggle('liquid-glass', next);
          try {
            const k = isMobile() ? 'muriel_adv_settings' : 'riff_adv_settings';
            const adv = JSON.parse(localStorage.getItem(k) || '{}');
            adv.liquid_glass = next;
            localStorage.setItem(k, JSON.stringify(adv));
          } catch (_) {}
        }
      }
      render();
    });
  }

  function openOnboarding() {
    mode = 'onboarding';
    step = 0;
    authStatus = '';
    render();
  }

  function openWhatsNew() {
    mode = 'whatsnew';
    render();
  }

  function autoBoot() {
    // Remove old legacy welcome modal if present
    document.getElementById('noctra-welcome-setup')?.remove();

    const hasExistingData = Boolean(
      localStorage.getItem(SETUP_DONE_KEY) === '1' ||
      localStorage.getItem(ONBOARD_V1_KEY) === '1' ||
      localStorage.getItem('noctra_supabase_session_v1') ||
      (localStorage.getItem('devsize_favorites') && localStorage.getItem('devsize_favorites') !== '[]')
    );

    if (!hasExistingData) {
      openOnboarding();
    } else if (localStorage.getItem(WHATS_NEW_KEY) !== '1') {
      openWhatsNew();
    }
  }

  window.NoctraOnboarding = {
    openOnboarding,
    openWhatsNew,
    close
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(autoBoot, 750));
  } else {
    setTimeout(autoBoot, 750);
  }
})();
