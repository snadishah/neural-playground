import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import type { Plugin } from 'vite';

const POLICY = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "font-src 'self'", "img-src 'self' data: blob:",
  "connect-src 'self'", "worker-src 'self'", "base-uri 'none'", "form-action 'none'",
].join('; ');

/**
 * Production only. Adds a content security policy that forbids any outside
 * resource, and emits a service worker that precaches this exact build.
 * KaTeX positions glyphs with inline styles, hence 'unsafe-inline' for styles.
 */
export function offline(): Plugin {
  return {
    name: 'offline',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' },
    ],
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        // Every supported browser reads woff2, so the older font formats stay out of the cache.
        const files = ['./', ...Object.keys(bundle), ...readdirSync('public')].filter((f) => !/\.(woff|ttf|map)$|^index\.html$/.test(f)).sort();
        const version = createHash('sha256');
        for (const [name, item] of Object.entries(bundle)) version.update(name).update(item.type === 'chunk' ? item.code : item.source);
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: worker(`neural-playground-${version.digest('hex').slice(0, 12)}`, files) });
      },
    },
  };
}

const worker = (cache: string, files: string[]) => `const CACHE = ${JSON.stringify(cache)};
const FILES = ${JSON.stringify(files)};
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('neural-playground-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  if (request.mode === 'navigate') {
    e.respondWith(fetch(request).catch(() => caches.match('./', { cacheName: CACHE, ignoreVary: true })));
  } else {
    e.respondWith(caches.match(request, { cacheName: CACHE, ignoreVary: true }).then((hit) => hit || fetch(request)));
  }
});
`;
