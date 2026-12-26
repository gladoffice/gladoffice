// SPDX-License-Identifier: Apache-2.0
/**
 * The service worker the build writes to dist/sw.js (docs/spec/architecture.md, Service
 * worker), generated from the exact build graph. `templates` is where the build serves
 * template files: the template site, or `templates/` under the worker's scope; `fonts`
 * likewise for the font files (the font sites, or `fonts/`); `pictures` the picture
 * sites, when the template pictures are not with the template files, and the music
 * library's own origin, when it has one: they share the template cache. `onUse` names the
 * heavy files kept on first use (Heavy files on use): the converter's module folders
 * (`convert/<module>.<hash>/`), the OCR language folder (`pdf/tessdata/<hash>/`) and the
 * heavy files' folders (`<path>/<hash>/`, config/heavy-files.ts: Remove Background's model,
 * the onnxruntime-web runtime, speech's files), each kept in its cache `gladoffice-<path>`.
 * `library` is the picture index's folder on the template site (`library/<hash>/`), whose
 * other releases' copies activation drops from the template cache.
 */
export function serviceWorkerSource(
  version: string,
  shellFiles: string[],
  assets: string[],
  templates = '',
  fonts: string[] = [],
  pictures: string[] = [],
  onUse: {
    converter: string[]
    ocr: string
    heavy?: { path: string; folder: string }[]
  } = { converter: [], ocr: '' },
  library = '',
): string {
  return `// SPDX-License-Identifier: Apache-2.0
// Generated from the exact build graph. No user documents, API requests, tokens,
// or URLs with query parameters are ever cached; the only cross-origin responses
// cached are the public template, picture, music library and font sites'
// (docs/spec/architecture.md, Templates, Pictures site and Fonts site).
const VERSION = ${JSON.stringify(version)};
const SHELL_CACHE = 'gladoffice-shell-' + VERSION;
const ASSET_CACHE = 'gladoffice-assets-' + VERSION;
// Not versioned: templates opened once stay available offline across releases.
const TEMPLATE_CACHE = 'gladoffice-templates';
// Not versioned either: a font used once draws again offline across releases.
const FONT_CACHE = 'gladoffice-fonts';
// Not versioned: the converter, the OCR language data and the heavy files (Remove
// Background's model, the onnxruntime-web runtime, speech's files), stored on first use
// (docs/spec/architecture.md, Heavy files on use); Install › Storage measures and clears them.
const CONVERT_CACHE = 'gladoffice-convert';
const OCR_CACHE = 'gladoffice-ocr';
const SCOPE = new URL(self.registration.scope);
// the template site, or the build's own templates/ folder
const TEMPLATES = ${JSON.stringify(templates)} && new URL(${JSON.stringify(templates)}, SCOPE).href;
// this release's picture index folder (library/<hash>/), which the unversioned head names
const LIBRARY = TEMPLATES && ${JSON.stringify(library)} && new URL(${JSON.stringify(library)}, TEMPLATES).href;
// which release was active, so activation keeps that one for its windows rather than whichever
// release installed last (an install that failed or was superseded has no window)
const RELEASE_CACHE = 'gladoffice-release';
const ACTIVE_RELEASE = new URL('active-release', SCOPE).href;
// the picture sites, when the pictures are not with the template files: they share the
// template cache, so a template opened once opens again offline with its pictures
const PICTURES = ${JSON.stringify(pictures)}.map(site => new URL(site, SCOPE).href);
// the font sites, or the build's own fonts/ folder
const FONTS = ${JSON.stringify(fonts)}.map(site => new URL(site, SCOPE).href);
// the converter (convert/) and this release's modules in it; the OCR language files
// (pdf/tessdata/) and this release's folder of them
const CONVERT = new URL('convert/', SCOPE).href;
// its files: the module list and the module folders (<module>.<hash>/); nothing else lives
// under /convert/ (the Help site's conversion pages are /help/conversions/…, SITE_SECTION)
const CONVERTER_FILE = /^(?:manifest\\.json$|[\\w-]+\\.\\w+\\/)/;
const CONVERTER = ${JSON.stringify(onUse.converter)}.map(folder => new URL(folder, SCOPE).href);
const OCR = new URL('pdf/tessdata/', SCOPE).href;
const OCR_FOLDER = ${JSON.stringify(onUse.ocr)} && new URL(${JSON.stringify(onUse.ocr)}, SCOPE).href;
// the heavy files: each one's root (cutout/, ort/, tts/), this release's folder in it ('' when
// the build ships none) and its cache, gladoffice-<path>
const HEAVY = ${JSON.stringify(onUse.heavy ?? [])}.map(h => ({ root: new URL(h.path + '/', SCOPE).href, folder: h.folder && new URL(h.folder, SCOPE).href, cache: 'gladoffice-' + h.path }));
const SHELL = ${JSON.stringify(shellFiles)}.map(path => new URL(path, SCOPE).href);
const ALLOWED = new Set(${JSON.stringify(assets)}.map(path => new URL(path, SCOPE).href));
// the style site, the Help site and the developer docs deployed beside the app, each with the
// language first (/styles/…, /de/styles/…; docs/spec/architecture.md, Hosting): always the
// network's
const SITE_SECTION = /^(?:[a-z]{2}(?:-[A-Z]{2})?\\/)?(?:styles|help|docs)(?:\\/|$)/;
// the build's content-hashed or versioned folders: a file there never changes
const BUILT = ['assets/', 'pdfjs/'].map(folder => new URL(folder, SCOPE).href);
// The mobile app registers sw.js?sites (docs/spec/mobile.md, Offline): it serves its own
// files from its package, so the worker keeps only the sites' files, precaches nothing
// and takes over at once.
const SITES_ONLY = new URL(self.location.href).searchParams.has('sites');
// The host answers a missing path with its index.html (a single-page-app fallback). In
// place of a build file that is not HTML it is a 404: nothing stores it, and the page
// gets a clear failure instead of a wrong MIME type (docs/spec/architecture.md, A release
// removes the previous release's lazy chunks).
function withoutFallbackPage(url, response) {
  if (url.pathname.endsWith('.html') || !isHtml(response)) return response;
  return new Response(null, { status: 404, statusText: 'Not Found' });
}
// The host marks every answer under a hashed folder as kept for a year, a 404 too (its header
// rules know the path only), so a browser that once asked for a file that was gone would never
// see it come back: a failed answer is asked for once more, past the browser's cache.
async function fromHost(url, request) {
  const response = withoutFallbackPage(url, await fetch(request));
  if (response.ok || !BUILT.some(folder => url.href.startsWith(folder))) return response;
  return withoutFallbackPage(url, await fetch(request, { cache: 'reload' }));
}
// Cloudflare's html_handling answers /index.html, /editor.html and a converter's runner.html
// with a redirect to the address without .html. A navigation (a page load, an editor or
// converter frame) refuses a response that went through a redirect, so such a response is
// kept and answered as a fresh one with the same body and headers.
function unredirected(response) {
  return response.redirected ? new Response(response.body, { status: response.status, statusText: response.statusText, headers: response.headers }) : response;
}
function isHtml(response) {
  return (response.headers.get('content-type') || '').toLowerCase().startsWith('text/html');
}
// Every cached answer goes through here: Chromium's garbage collection ends a cached body
// still being delivered (ERR_ABORTED, nothing in the console), one made of a blob arrives.
// Only Chromium has userAgentData: in WebKit a page can wait for ever for one made of a blob.
async function whole(response) {
  // nothing found, an answer without a body, an opaque one
  if (!response || !response.body || !navigator.userAgentData) return response;
  const headers = new Headers(response.headers);
  // a page sees a CORS answer without this header, and an <img> without crossorigin needs it
  if (response.type === 'cors') headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
  return new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers });
}
// The converter frame (convert/<module>/runner.html) is HTML too: the fallback page is
// told apart by not loading runner.js, and never takes the frame's place.
async function withoutFallbackFrame(url, response) {
  if (!url.href.startsWith(CONVERT) || !url.pathname.endsWith('.html') || !response.ok || !isHtml(response)) return response;
  if ((await response.clone().text()).includes('runner.js')) return response;
  return new Response(null, { status: 404, statusText: 'Not Found' });
}
let warned = false;
async function warnCacheUnavailable() {
  if (warned) return;
  warned = true;
  try {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) client.postMessage({ type: 'OFFLINE_CACHE_UNAVAILABLE' });
  } catch { /* Reporting cannot break an otherwise usable online editor. */ }
}
// A response cut mid-body fails its cache write too, and nothing is stored: that is the
// network, not the cache, and the page reports it (docs/spec/quality.md, Bad networks).
// Firefox rejects with a bare network error code (NS_ERROR_NET_PARTIAL_TRANSFER).
function cacheWriteFailed(error) {
  if (error && (['TypeError', 'NetworkError', 'AbortError'].includes(error.name) || /^NS_ERROR_(?:NET_|OFFLINE$|ABORT$)/.test(error.name))) return;
  return warnCacheUnavailable();
}
// Templates: stale-while-revalidate, a cached copy answers at once (offline too) and the
// network refreshes it. Fonts: a WOFF2 file is named by its content hash and never
// changes, so a cached one answers without a request; other font files (face lists) come
// from the network first, and from the cache offline. Only successful CORS or
// same-origin responses are kept, never opaque ones.
// A fresh request by URL carries none of the page's headers, so it never needs a
// CORS preflight, which a static host does not answer. On our own origin the host's
// fallback page never takes the place of a missing file. A request the page cancels
// (Cancel during a first download) cancels the worker's own, so nothing of it is stored.
// A heavy file's folder (the last argument) makes the request part of that folder's download.
function fromFileSite(event, name, strategy, folder) {
  const request = event.request.url;
  const cache = caches.open(name).catch(() => { void warnCacheUnavailable(); });
  const cached = () => cache.then(open => open && open.match(request)).then(whole).catch(() => undefined);
  let stored = Promise.resolve();
  const download = folder && downloading(folder, event.request.signal);
  const network = () => fetch(request, { mode: 'cors', credentials: 'omit', signal: event.request.signal }).then(async answer => {
    const url = new URL(request);
    const response = url.origin === SCOPE.origin ? unredirected(await withoutFallbackFrame(url, withoutFallbackPage(url, answer))) : answer;
    if (response.ok && (answer.type === 'cors' || answer.type === 'basic')) {
      const copy = response.clone();
      stored = cache.then(open => open && open.put(request, copy)).catch(cacheWriteFailed);
      if (download) download.written.add(request);
    }
    return response;
  });
  const settled = () => download && downloaded(name, folder, download, event.request.signal);
  let answer;
  if (strategy === 'cache-first') answer = cached().then(hit => hit || network());
  else if (strategy === 'network-first')
    // offline, or the host answers with an error (or its fallback page): the cached copy
    answer = network().then(
      response => response.ok ? response : cached().then(hit => hit || response),
      error => cached().then(hit => { if (hit) return hit; throw error; }),
    );
  else {
    const fresh = network();
    event.waitUntil(fresh.then(() => stored, () => {}));
    event.respondWith(cached().then(hit => hit || fresh));
    return;
  }
  event.waitUntil(answer.then(() => stored, () => {}).then(settled));
  event.respondWith(answer);
}
// A heavy folder's download: its requests in flight together, and what they wrote. When the
// page cancels it, every piece it wrote goes once the last request has settled, a piece that
// arrived whole before Cancel too: the page forgets what is stored as soon as its own request
// fails, which can be before such a piece's write lands (docs/spec/tts.md, 6). A request after
// Cancel (Retry) starts a download of its own.
const DOWNLOADS = new Map();
function downloading(folder, signal) {
  let download = DOWNLOADS.get(folder);
  if (!download) DOWNLOADS.set(folder, download = { running: 0, written: new Set(), cancelled: false });
  download.running++;
  signal?.addEventListener('abort', () => cancelled(folder, download));
  return download;
}
function cancelled(folder, download) {
  download.cancelled = true;
  if (DOWNLOADS.get(folder) === download) DOWNLOADS.delete(folder);
}
async function downloaded(name, folder, download, signal) {
  if (signal?.aborted) cancelled(folder, download);
  if (--download.running) return;
  if (DOWNLOADS.get(folder) === download) DOWNLOADS.delete(folder);
  if (!download.cancelled) return;
  try {
    const open = await caches.open(name);
    for (const request of download.written) await open.delete(request);
  } catch { /* storage that cannot be read holds nothing to forget */ }
}
async function precache() {
  const cache = await caches.open(SHELL_CACHE);
  await cache.addAll(SHELL);
  for (const url of SHELL) {
    const page = await cache.match(url);
    if (page && page.redirected) await cache.put(url, unredirected(page));
  }
}
// A failed install leaves nothing of its release: activation would otherwise take its
// half-filled cache for a release a window still runs.
self.addEventListener('install', event => SITES_ONLY ? self.skipWaiting() : event.waitUntil(precache().catch(async error => {
  await caches.delete(SHELL_CACHE).catch(() => {});
  await warnCacheUnavailable();
  throw error;
})));
async function activeRelease() {
  try {
    const answer = await (await caches.open(RELEASE_CACHE)).match(ACTIVE_RELEASE);
    return answer ? await answer.text() : undefined;
  } catch { return undefined; }
}
self.addEventListener('activate', event => event.waitUntil((async () => {
  await self.clients.claim();
  // Keep the release that was active for other open suite windows that still reference
  // its hashed lazy chunks. No user document data lives in these caches.
  const names = await caches.keys();
  const versions = [...new Set(names.filter(name => /^gladoffice-(?:shell|assets)-/.test(name)).map(name => name.replace(/^gladoffice-(?:shell|assets)-/, '')))];
  const before = await activeRelease();
  // a worker from before the record: the release whose caches came last
  const previous = before === undefined ? versions.filter(version => version !== VERSION).at(-1) : before !== VERSION ? before : undefined;
  const dropped = names.filter(name => /^gladoffice-(?:shell|assets)-/.test(name) && !name.endsWith('-' + VERSION) && (!previous || !name.endsWith('-' + previous)));
  // a hashed file this release shares with a dropped one, never fetched since (the page
  // counted it as held), would be gone for offline use
  try {
    for (const name of dropped) {
      const old = await caches.open(name);
      for (const request of await old.keys()) {
        if (!ALLOWED.has(request.url) || !BUILT.some(folder => request.url.startsWith(folder))) continue;
        const assets = await caches.open(ASSET_CACHE);
        if (!(await (await caches.open(SHELL_CACHE)).match(request)) && !(await assets.match(request)))
          await assets.put(request, await old.match(request));
      }
    }
  } catch { /* a file not copied is fetched again when next used */ }
  await Promise.all(dropped.map(name => caches.delete(name)));
  try { await (await caches.open(RELEASE_CACHE)).put(ACTIVE_RELEASE, new Response(VERSION)); } catch { /* the next activation keeps the newest other release */ }
  // The converter modules, OCR data and heavy files of another release are gone from the server;
  // whatever this release still uses stays.
  if (!SITES_ONLY) {
    // another build's picture index folder; the unversioned head stays (a window of the
    // previous release whose head names a dropped folder reads the site's head again)
    if (LIBRARY) {
      const root = new URL('../', LIBRARY).href;
      await prune(names, TEMPLATE_CACHE, url => !url.startsWith(root) || !url.slice(root.length).includes('/') || url.startsWith(LIBRARY));
    }
    await prune(names, CONVERT_CACHE, (url, cache) => url === CONVERT + 'manifest.json' ? currentModules(cache, url) : !url.slice(CONVERT.length).includes('/') || CONVERTER.some(folder => url.startsWith(folder)));
    await prune(names, OCR_CACHE, url => Boolean(OCR_FOLDER) && url.startsWith(OCR_FOLDER));
    for (const heavy of HEAVY) await prune(names, heavy.cache, url => Boolean(heavy.folder) && url.startsWith(heavy.folder));
  }
})()));
// Serve the shell version installed with this worker immediately. Mixing a
// fresh network HTML file with an older asset allowlist breaks offline use.
// Browser worker-update checks still discover and offer each new release.
async function shellResponse(event, name) {
  try {
    const cache = await caches.open(SHELL_CACHE);
    const cached = await whole(await cache.match(new URL(name, SCOPE).href));
    if (cached) return cached;
  } catch { await warnCacheUnavailable(); }
  return fetch(event.request);
}
function shellPage(event, name) {
  event.respondWith(shellResponse(event, name));
}
// A window still on the previous release opens an editor of its own release: its frame names
// the shell's entry script (editor.html?shell=…), and the release whose cache holds that
// script answers. This release comes first, so a shell both share gets this editor.
function editorFor(event, entry) {
  event.respondWith((async () => {
    try {
      const others = (await caches.keys()).filter(name => name.startsWith('gladoffice-shell-') && name !== SHELL_CACHE);
      for (const name of [SHELL_CACHE, ...others]) {
        const cache = await caches.open(name);
        if (!(await cache.match(entry))) continue;
        const page = await whole(await cache.match(new URL('editor.html', SCOPE).href));
        if (page) return page;
      }
    } catch { await warnCacheUnavailable(); }
    return shellResponse(event, 'editor.html');
  })());
}
// a hashed file of the build from the cache another release kept (the same name is the same
// bytes), or nothing
async function fromOtherRelease(request) {
  for (const name of await caches.keys()) {
    if (!/^gladoffice-(?:shell|assets)-/.test(name) || name.endsWith('-' + VERSION)) continue;
    const cached = await (await caches.open(name)).match(request);
    if (cached) return cached;
  }
}
async function prune(names, name, keep) {
  if (!names.includes(name)) return;
  try {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) if (!(await keep(request.url, cache))) await cache.delete(request);
  } catch { /* an old entry left behind costs space, never correctness */ }
}
// A kept module list must name only this release's modules: offline, one naming a
// pruned module would offer a converter whose files are gone.
async function currentModules(cache, url) {
  try {
    const list = await (await cache.match(url)).json();
    return Object.values(list.modules || {}).every(folder => CONVERTER.includes(new URL(folder, SCOPE).href));
  } catch { return false; }
}
self.addEventListener('message', event => {
  if (event.data?.type === 'APPLY_UPDATE') self.skipWaiting();
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  // Request URLs keep the fragment, so a reload of the hash-routed shell
  // (e.g. /#/home) must still match the scope and cached asset URLs.
  url.hash = '';
  if (url.href.startsWith(SCOPE.href) && SITE_SECTION.test(url.href.slice(SCOPE.href.length).split('?')[0])) return;
  // a video card's clip goes to the network: browsers fetch video in ranges, which a cache
  // cannot hold (docs/spec/architecture.md, Templates, Motion previews)
  if (request.method === 'GET' && !url.search && !url.pathname.endsWith('.mp4') && (TEMPLATES && url.href.startsWith(TEMPLATES) || PICTURES.some(site => url.href.startsWith(site)))) {
    fromFileSite(event, TEMPLATE_CACHE, 'stale-while-revalidate');
    return;
  }
  if (request.method === 'GET' && !url.search && FONTS.some(site => url.href.startsWith(site))) {
    fromFileSite(event, FONT_CACHE, url.pathname.endsWith('.woff2') ? 'cache-first' : 'network-first');
    return;
  }
  // New links (docs/spec/shell.md, New links): /new/<type> is the shell's hash route
  // /#/new/<type>, offline too, and a query goes with it (Deep links: /new?template=<id> is
  // /?template=<id>). The shell answers the app's own address with a query too.
  if (!SITES_ONLY && request.mode === 'navigate' && request.method === 'GET' && url.origin === SCOPE.origin) {
    const path = url.origin + url.pathname;
    const link = path.startsWith(SCOPE.href) && /^new(?:\\/(.*))?$/i.exec(path.slice(SCOPE.href.length));
    if (link) {
      event.respondWith(Response.redirect(SCOPE.href + url.search + (link[1] ? '#/new/' + link[1] : ''), 302));
      return;
    }
    // Batch convert's and the Other viewers page's paths (shell.md, Batch convert page): exact
    // paths only, never /convert/*, the converter's files
    const page = path.startsWith(SCOPE.href) && /^(convert|viewers)$/.exec(path.slice(SCOPE.href.length));
    if (page) {
      event.respondWith(Response.redirect(SCOPE.href + url.search + '#/' + page[1], 302));
      return;
    }
    const entry = path === SCOPE.href + 'editor.html' && url.searchParams.get('shell');
    if (entry) {
      editorFor(event, new URL(entry, SCOPE).href);
      return;
    }
    if (url.search && path === SCOPE.href) {
      shellPage(event, 'index.html');
      return;
    }
  }
  if (SITES_ONLY || request.method !== 'GET' || url.origin !== SCOPE.origin || url.search || request.headers.has('authorization') || request.headers.has('x-api-key')) return;
  // The converter, the OCR language data and the heavy files, kept once used: a packed converter piece
  // and an OCR file are named by their content, so a kept one answers without a request;
  // the converter's other files come from the network first, and from the cache offline.
  if (url.href.startsWith(CONVERT) && CONVERTER_FILE.test(url.href.slice(CONVERT.length))) {
    fromFileSite(event, CONVERT_CACHE, url.pathname.endsWith('.gz') ? 'cache-first' : 'network-first');
    return;
  }
  if (url.href.startsWith(OCR)) {
    fromFileSite(event, OCR_CACHE, 'cache-first');
    return;
  }
  // the heavy files: a folder named by their content, so cache first too
  const heavy = HEAVY.find(h => url.href.startsWith(h.root));
  if (heavy) {
    fromFileSite(event, heavy.cache, 'cache-first', heavy.folder || heavy.root);
    return;
  }
  if (request.mode === 'navigate' && (url.href === SCOPE.href || url.pathname.endsWith('/index.html') || url.pathname.endsWith('/editor.html'))) {
    shellPage(event, url.pathname.endsWith('/editor.html') ? 'editor.html' : 'index.html');
    return;
  }
  if (!ALLOWED.has(url.href)) {
    // A window still on the previous release asks for its own hashed chunks: the cache
    // kept for it at activation answers (offline too). Only the build's immutable
    // folders, and nothing is stored for another release.
    if (!BUILT.some(folder => url.href.startsWith(folder))) return;
    event.respondWith((async () => {
      try {
        const cached = await whole(await fromOtherRelease(request));
        if (cached) return cached;
      } catch { await warnCacheUnavailable(); }
      return fromHost(url, request);
    })());
    return;
  }
  event.respondWith((async () => {
    let assets;
    try {
      const shell = await caches.open(SHELL_CACHE);
      assets = await caches.open(ASSET_CACHE);
      const cached = await whole(await shell.match(request) || await assets.match(request));
      if (cached) return cached;
      // a file this release shares with the previous one: the page counts it as held
      // (prefetch.ts), so it is copied here and outlives the previous release
      const kept = BUILT.some(folder => url.href.startsWith(folder)) && await fromOtherRelease(request);
      if (kept) {
        event.waitUntil(assets.put(request, kept.clone()).catch(cacheWriteFailed));
        return await whole(kept);
      }
    } catch { await warnCacheUnavailable(); }
    const response = await fromHost(url, request);
    // Answer at once and store the copy meanwhile: the page sees the bytes as they
    // arrive (the shell's download progress), not only once the whole file is stored.
    if (response.ok && response.type === 'basic' && assets)
      event.waitUntil(assets.put(request, response.clone()).catch(cacheWriteFailed));
    return response;
  })());
});
`
}
