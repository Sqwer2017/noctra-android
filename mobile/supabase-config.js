/* Noctra Cloud (Supabase) bundled client configuration (obfuscated public publishable key; RLS protects user rows server-side). */
(() => {
  try {
    const encoded = 'FU0WBh5DF0EEGwEUXkweAhkVFAUXBggQFRhYAQUNHRdeB15fQxIGGw8NAgcXT04MTkNXBUMZX2YIGFFRTBwBKwIUTw8FHB0FTxpUcgsWAFkbXCcZGgRgKi0rDy1JRQEfPgYsICUcEgJFDmVBEQ==';
    const mask = 'noctra-cloud-v1-mask';
    const raw = atob(encoded);
    let out = '';
    for (let i = 0; i < raw.length; i++) {
      out += String.fromCharCode(raw.charCodeAt(i) ^ mask.charCodeAt(i % mask.length));
    }
    const parsed = JSON.parse(out);
    if (parsed && parsed.url && parsed.anonKey) {
      window.__NOCTRA_SUPABASE_DEFAULTS__ = {
        url: String(parsed.url).trim().replace(/\/+$/, ''),
        anonKey: String(parsed.anonKey).trim()
      };
    }
  } catch (_) {}
})();
