// Builds the iOS web bundle into www/: Noctra's desktop frontend + server.js running in-app.
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInfoScript } from '../tools/build-info.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'www');
const shim = (n) => join(root, 'mobile', 'shims', `${n}.js`);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// server.js requires './platform', './tools', './logger' and './audio-output'; on phones those resolve to the shims.
const swapLocal = {
  name: 'muriel-ios-swaps',
  setup(b) {
    b.onResolve({ filter: /^\.\/(platform|tools|logger|audio-output)$/ }, (a) => (a.importer.endsWith('server.js') ? { path: shim(a.path.slice(2)) } : undefined));
  },
};

await build({
  entryPoints: [join(root, 'mobile', 'bridge.js')],
  outfile: join(out, 'mobile-bridge.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['safari16'],
  minify: true,
  sourcemap: 'linked',
  legalComments: 'none',
  alias: {
    fs: shim('fs'), http: shim('http'), https: shim('https'), child_process: shim('child_process'),
    os: shim('os'), url: shim('url'), string_decoder: shim('string_decoder'), crypto: shim('crypto'),
    electron: shim('electron'), dns: shim('dns'), net: shim('net'), path: 'path-browserify', events: 'events', buffer: 'buffer',
  },
  inject: [join(root, 'mobile', 'globals.js')],
  define: { 'process.env.NODE_ENV': '"production"', 'require.main': 'undefined' },
  plugins: [swapLocal],
  logLevel: 'warning',
});

// Private local config wins; otherwise use the committed public Android OAuth client
// (client ID only, no secret) so CI/release APKs still have Google Drive sign-in.
const localDriveConfig = join(root, 'mobile', 'google-drive-config.js');
const publicDriveConfig = join(root, 'mobile', 'google-drive-public-config.js');
const driveConfig = existsSync(localDriveConfig) ? localDriveConfig : (existsSync(publicDriveConfig) ? publicDriveConfig : null);
if (driveConfig) {
  cpSync(driveConfig, join(out, 'google-drive-config.js'));
  mkdirSync(join(out, 'mobile'), { recursive: true });
  cpSync(driveConfig, join(out, 'mobile', 'google-drive-config.js'));
}
for (const f of ['app.js', 'cloud-sync-core.js', 'supabase-sync.js', 'connect-jam.js', 'connect-jam.css', 'onboarding.js', 'onboarding.css', 'rewind.js', 'rewind.css', 'level8.js', 'level8.css', 'styles.css', 'audio-engine.js', 'm3shapes.js', 'lyrics-rtl.js', 'track-sort.js', 'search-text.js', 'track-match.js', 'library-tools.js', 'library-pages.js', 'update-notifier.js', 'lyrics-match.js', 'encore.js', 'share-link.js', 'profiles-core.js', 'profiles.js', 'lastfm-core.js', 'lastfm.js', 'backup-core.js', 'backup.js', 'i18n.js', 'lyrics-sources.js', 'track-trim.js', 'download-batch.js', 'track-audio.js', 'now-playing.js']) cpSync(join(root, f), join(out, f));
// iOS or Android is read at runtime; CI fills in the commit and run number
writeFileSync(join(out, 'build-info.js'), buildInfoScript(''));
cpSync(join(root, 'assets'), join(out, 'assets'), { recursive: true });
cpSync(join(root, 'mobile', 'mobile.css'), join(out, 'mobile.css'));
cpSync(join(root, 'mobile', 'now-playing-polish.css'), join(out, 'now-playing-polish.css'));
cpSync(join(root, 'mobile', 'now-playing-integration.css'), join(out, 'now-playing-integration.css'));
cpSync(join(root, 'mobile', 'audio-settings.css'), join(out, 'audio-settings.css'));
cpSync(join(root, 'mobile', 'edit-profile.css'), join(out, 'edit-profile.css'));
cpSync(join(root, 'mobile', 'mobile-ui.js'), join(out, 'mobile-ui.js'));
cpSync(join(root, 'mobile', 'google-drive.js'), join(out, 'google-drive.js'));
if (existsSync(join(root, 'mobile', 'supabase-config.js'))) {
  cpSync(join(root, 'mobile', 'supabase-config.js'), join(out, 'supabase-config.js'));
}

// profiles-core.js stays the first script: everything after it (mobile-bridge.js too) sees the open profile's storage
let html = readFileSync(join(root, 'index.html'), 'utf8');
html = html
  .replace('<meta name="viewport"', '<meta name="viewport-desktop"')
  .replace('<head>', '<head>\n  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover">')
  .replace('<link rel="stylesheet" href="styles.css">', '<link rel="stylesheet" href="styles.css">\n  <link rel="stylesheet" href="rewind.css">\n  <link rel="stylesheet" href="level8.css">\n  <link rel="stylesheet" href="connect-jam.css">\n  <link rel="stylesheet" href="onboarding.css">\n  <link rel="stylesheet" href="mobile.css">\n  <link rel="stylesheet" href="now-playing-polish.css">\n  <link rel="stylesheet" href="now-playing-integration.css">\n  <link rel="stylesheet" href="audio-settings.css">\n  <link rel="stylesheet" href="edit-profile.css">')
  .replace('<script src="audio-engine.js"></script>', '<script src="mobile-bridge.js"></script>\n  <script src="cloud-sync-core.js"></script>\n  <script src="audio-engine.js"></script>')
  .replace('<script src="app.js"></script>', '<script src="app.js"></script>\n  ' + (existsSync(join(out, 'supabase-config.js')) ? '<script src="supabase-config.js"></script>\n  ' : '') + '<script src="supabase-sync.js"></script>\n  <script src="assets/jsQR.js"></script>\n  <script src="connect-jam.js"></script>\n  <script src="onboarding.js"></script>\n  <script src="rewind.js"></script>\n  <script src="level8.js"></script>\n  ' + (existsSync(join(out, 'google-drive-config.js')) ? '<script src="google-drive-config.js"></script>\n  ' : '') + '<script src="google-drive.js"></script>\n  <script src="mobile-ui.js"></script>');
writeFileSync(join(out, 'index.html'), html);
console.log('www/ ready');
