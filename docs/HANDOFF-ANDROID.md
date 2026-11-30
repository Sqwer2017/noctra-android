# Noctra Android — handoff для нового чата

## 1. Где что лежит

| Что | Путь |
|---|---|
| Android-проект (основной) | `C:\dev\noctra-android` |
| GitHub Android | https://github.com/Sqwer2017/noctra-android (`main`) |
| PC-версия (репозиторий `noctra`) | `C:\dev\riff` |
| Сайт (в PC-репозитории) | `C:\dev\riff\docs` → https://sqwer2017.github.io/noctra/ |
| Готовые APK | `C:\dev\noctra-android\dist` |
| Gradle APK | `android/app/build/outputs/apk/debug/app-debug.apk` |
| Web-сборка | `C:\dev\noctra-android\www` (генерируется) |
| Android SDK | `C:\Android\sdk` |
| JDK 21 | `C:\Program Files\Eclipse Adoptium\jdk-21.0.13.9-hotspot` |

Не путать с `C:\Users\gasay\OneDrive\Документы\noctra-main` — это отдельный веб-клиент, не Android.

## 2. Архитектура

Android-версия — Capacitor 8 + WebView. Базовое приложение — Muriel (MIT), форк Riff. Внутри WebView работает локальный «сервер» через шимы.

- Базовый UI и логика: `index.html`, `app.js`, `styles.css` (наследие Muriel/Riff).
- Мобильные доработки: `mobile/mobile-ui.js`, `mobile/mobile.css`.
- Дополнительные слои CSS:
  - `mobile/now-playing-polish.css` — стиль плеера от пользователя;
  - `mobile/now-playing-integration.css` — совместимость и фиксы;
  - `mobile/audio-settings.css` — окно «Аудио»;
  - `mobile/edit-profile.css` — окно редактирования профиля.
- Сборка: `mobile/build.mjs` копирует всё в `www`, добавляет `<link>`/`<script>` в HTML.
- Android native: `android/` (package `io.github.sqwer2017.noctra`).
- Google Drive: `mobile/google-drive.js`, конфиг `mobile/google-drive-config.js` (gitignored).
- Импорт `.rfacc`: `backup-core.js`, `backup.js`; перенос с ПК дополнительно обрабатывается в `mobile/mobile-ui.js`.

## 3. Запуск и проверка

```bash
cd /c/dev/noctra-android
npm run mobile:build
npm run mobile:preview
```

`mobile:preview` собирает `www`, поднимает dev-server и открывает окно размером телефона в Edge/Chrome. Это UI-превью; нативные функции (уведомления, фон, OAuth) работают только в APK.

Для ручной проверки через Electron/CDP использовался `C:\temp\mobile-browser` + `C:\dev\riff\node_modules\.bin\electron --remote-debugging-port=9333` и dev-server `node mobile/dev-server.mjs`. Это вспомогательное, не часть проекта.

Проверять интерфейс в размере ~390×844. Полезен встроенный dev-инспектор: Настройки → О приложении → 7 раз по версии; появляется кнопка-жук.

## 4. Сборка APK

```powershell
$env:JAVA_HOME="C:\Program Files\Eclipse Adoptium\jdk-21.0.13.9-hotspot"
cd C:\dev\noctra-android
npm run mobile:build
npx cap sync android
cd android
$env:NOCTRA_VERSION_CODE="5"
$env:NOCTRA_VERSION_NAME="0.1.0-beta.5"
.\gradlew.bat assembleDebug --no-daemon
```

APK: `android\app\build\outputs\apk\debug\app-debug.apk`.

- Сейчас APK **debug-signed** (SHA-1 debug: `4B:9B:BB:8C:52:A7:25:47:BF:58:9E:9E:A8:F9:CE:1F:6E:82:79:04`).
- Release-подпись через env: `NOCTRA_KEYSTORE`, `NOCTRA_KEYSTORE_PASSWORD`, `NOCTRA_KEY_ALIAS`, `NOCTRA_KEY_PASSWORD`. Keystore в git не класть.
- После сборки проверять APK: `apksigner verify`, `aapt2 dump badging`, отсутствие `google-drive-config.js` с секретом.
- APK не публиковать, пока пользователь не попросил.

## 5. GitHub и релизы

`gh` установлен; вход выполнялся в `gh auth login`.

```bash
gh release create v0.1.0-beta.N dist/Noctra-0.1.0-beta.N.apk \
  --repo Sqwer2017/noctra-android --prerelease \
  --title "Noctra Android 0.1.0 Beta N" --notes-file C:\temp\notes.md
```

Текущие релизы: beta.2 (основной на сайте), beta.3 и beta.4 — тестовые сборки Google Drive. После проверки синхронизации можно обновить README и сайт на актуальную бету.

## 6. Google Drive / OAuth

- Android OAuth client: package `io.github.sqwer2017.noctra`, SHA-1 debug выше, **без client secret**.
- Redirect: `com.googleusercontent.apps.<ANDROID_CLIENT_ID>:/oauth2redirect`; в `AndroidManifest.xml` есть intent-filter.
- Android client ID лежит в gitignored `mobile/google-drive-config.js`; в публичный APK секрет не попадает.
- PC Desktop OAuth client требует **client secret**, он передаётся только через `$env:NOCTRA_GOOGLE_CLIENT_SECRET` при запуске; в репозиторий не коммитить.
- PC и Android используют один файл `noctra-account.rfacc` в скрытой `appDataFolder`; последняя загрузка побеждает.
- Если Google вернёт `invalid_request`/`redirect_uri_mismatch` — проверять точное совпадение client-ID схемы, intent-filter и «Enable custom URI scheme» в Cloud Console.
- Секрет, который засветился в чате/скриншотах, перевыпустить.

## 7. Текущее состояние

- Профиль: XP, ранги, 20 достижений, задания, баннер/аватар/эффекты.
- Плеер: новый CSS, фиксированная обложка, таймлайн, Speed & Pitch, караоке, волны.
- Аудио: переработанное окно, пресеты через dropdown.
- Настройки: компактные описания, ПК-слайдеры, скрытые скроллбары.
- Сайт и README пока указывают на beta.2; beta.3/4 — тестовые.
- Открытый вопрос: подтвердить OAuth-возврат на реальном Android после beta.4 и проверить синхронизацию ПК↔телефон в обе стороны.
- Ручной перенос `Noctra-transfer-Sqwer.rfacc` в `Downloads` — запасной вариант, содержит приватные данные, никуда не публиковать.

## 8. Правила работы

- Сначала читать текущие файлы, не переписывать наследие Muriel без необходимости.
- Новые мобильные CSS-слои подключать после существующих и не ломать порядок.
- Не коммитить: `node_modules`, `www`, `android/local.properties`, `android/app/src/main/assets/public`, keystore, `google-drive-config.js`, APK.
- Сохранять MIT-атрибуцию Riff/Muriel в LICENSE/NOTICE/README.
- Не печатать client secret в чат/логи.
- Перед релизом: обновить версию, README, сайт (если просили), проверить APK, только потом `gh release`.
- Пользователь просит изменения по одному и проверяет их; не делать лишних переделок.
