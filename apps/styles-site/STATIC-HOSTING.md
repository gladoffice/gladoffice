<!-- SPDX-License-Identifier: Apache-2.0 -->

# Hosting the style site

The style site is `https://gladoffice.com/styles/`, a Cloudflare static-assets Worker of its own
on the `/styles` routes of gladoffice.com, beside the app's and the Knowledge site's Workers
(`docs/spec/architecture.md`, Build and hosting). This project does not deploy it.

**Build.** `bun run build:styles-site` writes `dist-styles/`, laid out like the main site's
`dist/`: the pages in `dist-styles/styles/`, one sitemap per language
(`dist-styles/sitemap-styles-<lang>.xml`) and the site's header rules (`dist-styles/_headers`,
a site-wide `/*` rule with the security headers and the site's policy, then `/styles/…` rules).

**Deploy beside the app.** `bun run build:site` runs `bun run build:web`, `bun run
build:styles-site`, `bun run build:knowledge-site` and `node tools/sitemap-index.mjs`, which lists
the style sitemaps in the sitemap index `dist/sitemap.xml`. Then run `node
tools/check-web-build.mjs`: `dist-styles/` counts against its own Worker's 99,000 files. Publish
with `bun run deploy` (all three Workers) or `bun run deploy:styles` (this one), which check the
folder first (no build command on Cloudflare: build locally or in CI, where Chromium can render;
`wrangler.styles.toml` at the repository root, routes `gladoffice.com/styles`,
`gladoffice.com/styles/*` and `gladoffice.com/sitemap-styles-*`). A route keeps its path, so the
host serves `styles/woodcut.html` at `/styles/woodcut` and `styles/zh/index.html` at
`/styles/zh/`, and answers a missing path with the nearest `404.html` (`/styles/zh/404.html`
under `/styles/zh/`). The Worker reads only `dist-styles/_headers`: its `/*` rule sets the
app's site-wide security headers without the app's policy and `Cross-Origin-Embedder-Policy`,
and the style site's own policy (our picture, font, thumbnail and preview sites, the inline
scripts by hash); `/styles/preview/*`, the live website previews of a local build, carries its
own policy. Elsewhere add the `.html` extension yourself (nginx: `try_files $uri $uri.html $uri/
=404;`, `error_page 404 /styles/404.html;` in `location /styles/`) and apply the same headers.

**Thumbnails.** The 10,000 template thumbnails have a site of their own, a Pages project
like the picture sites. A deploy build sets `GLADOFFICE_STYLES_THUMBS_URL=https://thumb0.gladoffice.com/`
and publishes `dist-styles-thumb/` (with its own `_headers`: CORS, `Cross-Origin-Resource-Policy:
cross-origin`, `no-cache`) as a project of its own. Without the variable the thumbnails are in
`dist-styles/styles/thumb/`, for local use.

**Previews.** Each style's live website preview comes in every language its template has (about
7,800 files): a deploy build sets `GLADOFFICE_STYLES_PREVIEWS_URL=https://preview0.gladoffice.com/`
and publishes `dist-styles-preview/` (`<lang>/<template-id>.html`, with its own `_headers`: the
previews' Content-Security-Policy, framed only by `gladoffice.com`) as a project of its own; the
style pages' CSP then frames it. Without the variable the previews are in
`dist-styles/styles/preview/<lang>/`, for local use.

**Variables** (build time, production defaults): `GLADOFFICE_SITE_URL` (`https://gladoffice.com/`,
the origin of canonical, sitemap and JSON-LD addresses; links into the app are same-origin paths),
`GLADOFFICE_IMAGES_URL` (`https://img0.gladoffice.com/,https://img1.gladoffice.com/,https://img2.gladoffice.com/`),
`GLADOFFICE_FONTS_URL` (`https://font0.gladoffice.com/,https://font1.gladoffice.com/`), `GLADOFFICE_STYLES_THUMBS_URL`,
`GLADOFFICE_STYLES_PREVIEWS_URL`. Deploy the picture and font sites first: the pages name their
files.

**Renders.** The build first renders what is new or changed (`scripts/render.mjs`: the template
thumbnails, the live previews and the fallback heroes, kept in `apps/styles-site/.cache/`, never
committed); a first run takes about two hours. `--no-render` builds from what is there.

**Local.** `node tools/serve-static.mjs dist-styles 4263 --pages` serves the build as the host does,
at `http://127.0.0.1:4263/styles/` (the top bar's links into the app and to About lead nowhere
there). To see the sites together, run the app's dev server or `vite preview`, which answer
`/styles/` from `dist-styles/` and the Knowledge pages from `dist-knowledge/`, any build of
them. `node apps/styles-site/scripts/build.mjs
--local-assets` points the pictures and fonts at the repository's own files (links in
`dist-styles/styles/_img` and `_font`), for looking at pages without the deployed sites;
`tools/check-deploy.mjs` refuses such a build, never deploy it.
