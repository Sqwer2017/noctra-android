# Noctra Android — сборка и публикация APK

## Важно: APK не коммитится в Git

APK — бинарник на ~13 МБ. Его не кладут в обычные коммиты: `.gitignore` уже исключает `*.apk` и `dist/`.
APK публикуется в **GitHub Releases** — это тот же GitHub, но отдельное хранилище файлов.

В репозитории хранится только исходный код. APK прикрепляется к релизу.

## 1. Что нужно один раз

- Node.js 22+
- JDK 21: `C:\Program Files\Eclipse Adoptium\jdk-21.0.13.9-hotspot`
- Android SDK: `C:\Android\sdk`
- `gh` CLI и вход:
  ```powershell
  gh auth status
  gh auth login
  ```
- `android/local.properties` уже создан:
  ```
  sdk.dir=C:/Android/sdk
  ```

## 2. Сборка debug APK локально

### PowerShell

```powershell
cd C:\dev\noctra-android

npm run mobile:build
npx cap sync android

$env:JAVA_HOME="C:\Program Files\Eclipse Adoptium\jdk-21.0.13.9-hotspot"
cd android
$env:NOCTRA_VERSION_CODE="7"
$env:NOCTRA_VERSION_NAME="0.1.0-beta.5"
.\gradlew.bat assembleDebug --no-daemon
```

### Git Bash

```bash
cd /c/dev/noctra-android
npm run mobile:build
npx cap sync android
export JAVA_HOME="/c/Program Files/Eclipse Adoptium/jdk-21.0.13.9-hotspot"
cd android
NOCTRA_VERSION_CODE=7 NOCTRA_VERSION_NAME=0.1.0-beta.5 ./gradlew assembleDebug --no-daemon
```

APK:

```text
C:\dev\noctra-android\android\app\build\outputs\apk\debug\app-debug.apk
```

`NOCTRA_VERSION_CODE` обязательно увеличивать для каждого нового APK — Android не установит обновление с тем же или меньшим кодом.
`NOCTRA_VERSION_NAME` — то, что видит пользователь.

## 3. Проверка APK перед публикацией

```powershell
& "C:\Android\sdk\build-tools\36.0.0\apksigner.bat" verify --print-certs `
  "android\app\build\outputs\apk\debug\app-debug.apk"

& "C:\Android\sdk\build-tools\36.0.0\aapt2.exe" dump badging `
  "android\app\build\outputs\apk\debug\app-debug.apk" | Select-Object -First 1
```

Проверить, что в APK нет приватного Drive-конфига с секретом:

```powershell
tar -tf android\app\build\outputs\apk\debug\app-debug.apk | Select-String google-drive
```

В публичной сборке допустим `google-drive-config.js` с `clientSecret: ''`. Секрета `GOCSPX-...` там быть не должно.

## 4. Публикация на GitHub вручную

### Вариант A: обычный версионный релиз

```powershell
cd C:\dev\noctra-android

Copy-Item "android\app\build\outputs\apk\debug\app-debug.apk" `
  "dist\Noctra-0.1.0-beta.5.apk"

gh release create v0.1.0-beta.5 "dist\Noctra-0.1.0-beta.5.apk" `
  --repo Sqwer2017/noctra-android `
  --prerelease `
  --title "Noctra Android 0.1.0 Beta 5" `
  --notes "Что нового..."
```

### Вариант B: обновить постоянный `android-latest`

Сайт использует стабильную ссылку:

```text
https://github.com/Sqwer2017/noctra-android/releases/download/android-latest/Noctra-debug.apk
```

Поэтому файл надо загрузить именно под именем `Noctra-debug.apk`:

```powershell
Copy-Item "android\app\build\outputs\apk\debug\app-debug.apk" `
  "dist\Noctra-debug.apk"

gh release upload android-latest "dist\Noctra-debug.apk" `
  --repo Sqwer2017/noctra-android --clobber
```

Ссылка на сайте после этого менять не нужно.

## 5. Автоматическая сборка через GitHub Actions

В репозитории есть:

```text
.github/workflows/android.yml
```

Он запускается на push в `main` и:

1. собирает web-часть;
2. делает `cap sync`;
3. собирает APK;
4. обновляет релиз `android-latest`.

Тебе достаточно:

```powershell
cd C:\dev\noctra-android
git add .
git commit -m "Update Android app"
git push origin main
```

Проверить сборку:

```powershell
gh run list --repo Sqwer2017/noctra-android --limit 5
gh run watch --repo Sqwer2017/noctra-android
```

Важно: CI собирает APK с **публичным** OAuth-конфигом из `mobile/google-drive-public-config.js`. Локальный `mobile/google-drive-config.js` в Git не попадает.

## 6. Подписанный release APK

Сейчас публичные APK — debug-подписанные. Для нормального release:

### Создать keystore (хранить вне репозитория)

```powershell
keytool -genkeypair -v `
  -keystore C:\keys\noctra-release.jks `
  -alias noctra `
  -keyalg RSA -keysize 2048 -validity 10000
```

### Локальная сборка

```powershell
$env:JAVA_HOME="C:\Program Files\Eclipse Adoptium\jdk-21.0.13.9-hotspot"
$env:NOCTRA_KEYSTORE="C:\keys\noctra-release.jks"
$env:NOCTRA_KEYSTORE_PASSWORD="..."
$env:NOCTRA_KEY_ALIAS="noctra"
$env:NOCTRA_KEY_PASSWORD="..."
$env:NOCTRA_VERSION_CODE="8"
$env:NOCTRA_VERSION_NAME="0.1.0"

cd C:\dev\noctra-android\android
.\gradlew.bat assembleRelease --no-daemon
```

APK: `android\app\build\outputs\apk\release\app-release.apk`.

### Секреты для GitHub Actions

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\keys\noctra-release.jks")) | Set-Clipboard

gh secret set NOCTRA_KEYSTORE_B64 --repo Sqwer2017/noctra-android
gh secret set NOCTRA_KEYSTORE_PASSWORD --repo Sqwer2017/noctra-android
gh secret set NOCTRA_KEY_PASSWORD --repo Sqwer2017/noctra-android
```

Вставлять значения в терминал через буфер; не печатать в чат и не коммитить keystore.

После добавления keystore workflow начнёт собирать `Noctra.apk` вместо `Noctra-debug.apk`. Тогда нужно либо обновить ссылку на сайте на `Noctra.apk`, либо оставить в workflow копию с именем `Noctra-debug.apk` для стабильной ссылки. Иначе текущая ссылка на `Noctra-debug.apk` станет 404.

Release-подпись должна быть добавлена в Android OAuth client (SHA-1), иначе Google Drive не будет работать в release-сборке.

## 7. Чего не делать

- Не коммитить APK, keystore, `google-drive-config.js`, `local.properties`, `www`, `android/app/src/main/assets/public`.
- Не понижать `versionCode` — обновление не установится.
- Не публиковать APK с `clientSecret` внутри.
- Не менять подпись между обновлениями: Android потребует удалить приложение.
- Не пушить в `main` без проверки сборки и `gh run` статуса, если хочешь, чтобы `android-latest` обновился.
