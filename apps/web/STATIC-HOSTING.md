<!-- SPDX-License-Identifier: Apache-2.0 -->

# Static hosting

`bun run build` writes the self-contained root `dist/`. This project does not deploy it. Serve through HTTPS (localhost works for development). Both the root and a subdirectory work because assets, editor frames, service-worker scope, and hash routes are relative. No application backend, account, environment secret, COOP/COEP or SharedArrayBuffer is required.

The generated `gladoffice-build.json` records initial JavaScript Brotli sizes, lazy editor chunks, and their exact browser module graph. The Vite plugin rejects Electron, Node built-ins, main/preload code, and enterprise code while building. `node tools/check-web-build.mjs` independently verifies output and the initial 150 KiB budget.

Use `_headers` as a Netlify/Cloudflare-style starting point. Hosts differ in wildcard matching; configure all `.wasm` resources as `application/wasm`, including nested PDF.js paths. Serve `.js` as JavaScript MIME, `.css` as `text/css`, and `.woff2` as `font/woff2`. The build emits `.br` and `.gz` beside compressible originals. Enable precompressed negotiation, set `Content-Encoding: br` / `gzip` only on compressed responses, and add `Vary: Accept-Encoding`. Do not serve a `.br` file without its encoding header. For nginx, use `gzip_static on;` and `brotli_static on;` if the Brotli module is installed. The original files always remain available.

Cache `/assets/` (content-hashed) and `/pdfjs/<version>/` immutably for a year. Revalidate HTML, service worker, manifest, and other unhashed paths. Never rewrite `.wasm` or missing assets to `index.html`; a missing binary must return 404. Hash routing needs no SPA rewrite.

The About and Privacy pages are plain files (`about.html`, `privacy.html`, `zh/about.html`, …; `docs/spec/site-pages.md`) linked by clean URLs (`/about`, `/zh/about`). Cloudflare Pages and `vite preview` serve them that way; elsewhere add the extension yourself (nginx: `try_files $uri $uri.html $uri/ =404;`). Their canonical and `hreflang` links name `GLADOFFICE_SITE_URL` (default `https://gladoffice.com/`); set it when building for another domain.

The service worker precaches only the shell. Editor assets are cached after requests, so an editor must have been opened or prefetched online before it is available offline. No provider API responses, user files, API keys, query-string URLs, or cross-origin resources enter service-worker caches. User documents and settings use the separate browser-local platform store. Updates wait for consent before reloading. Save important work before clearing site storage or switching browsers.

The default CSP allows HTTPS connections for user-selected direct AI providers and HTTP loopback endpoints for explicitly configured local models. Browser CORS and local-network permission rules still apply. Automatic external image loading is blocked; document images must be local, embedded, or explicitly fetched through an approved action. It never embeds a credential or a fixed proxy. Keep `script-src 'self' 'wasm-unsafe-eval'` for local workers and WASM; do not add `unsafe-eval` to paper over a desktop dependency. Data and blob images/fonts support office media. If serving the app inside another site, adjust `frame-ancestors` intentionally.

Fonts are loaded with the editor that needs them; CJK font CSS must retain `unicode-range` declarations. A build with `GLADOFFICE_FONTS_URL` serves the font files from a separate font site (`dist-font/`, with its own `_headers`: CORS for every file, `Cross-Origin-Resource-Policy: same-site`, immutable caching for the content-hashed `.woff2` files); without it they are in `dist/fonts/` (`docs/spec/architecture.md`, Fonts site). Speculative prefetch waits until after two animation frames and respects Save-Data / 2G. WASM precompilation uses a dedicated worker. The first paint path contains no editor, React, PDF.js or WASM initialization.

Serve every response with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (in `_headers`): the page must be cross-origin isolated for the office-format converter, whose LibreOffice build uses threads (`docs/HANDOVER.md` §3.6). The app loads nothing from other origins, so nothing else changes.

Production `vite preview` applies the shipped `_headers` rules, including CSP, so browser acceptance tests exercise the actual security policy. If deploying under a subdirectory, prefix the asset/cache header rules to match that mount point.
