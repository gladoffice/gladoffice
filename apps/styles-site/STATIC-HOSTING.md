<!-- SPDX-License-Identifier: Apache-2.0 -->

# Hosting the style site

`bun run build:styles-site` writes `dist-styles/`, the static site of
`https://styles.gladoffice.com/` (`docs/spec/styles-site.md`). This project does not deploy it.

**Cloudflare Pages.** One project for `dist-styles/` (build output directory `dist-styles`, no
build command on Cloudflare: build locally or in CI, where Chromium can render). Pages serves
`woodcut.html` at `/woodcut` and `zh/index.html` at `/zh/`, and answers a missing path with the
nearest `404.html` (`zh/404.html` under `/zh/`). The shipped `_headers` sets the
Content-Security-Policy (our own picture, font and thumbnail sites, the inline scripts by hash)
and lets `/preview/*`, the live website previews of a local build, carry their own policy (`! Content-Security-Policy`
detaches the site-wide one). Elsewhere add the `.html` extension yourself (nginx:
`try_files $uri $uri.html $uri/ =404;`, `error_page 404 /404.html;`) and apply the same headers.

**Thumbnails.** About 11,000 pages and 1,000 previews leave no room for 10,000 template
thumbnails under Pages' 20,000 files per project. A deploy build sets
`GLADOFFICE_STYLES_THUMBS_URL=https://thumb0.gladoffice.com/` and publishes `dist-styles-thumb/`
(with its own `_headers`: CORS, `Cross-Origin-Resource-Policy: same-site`, `no-cache`) as a second
project. Without the variable the thumbnails are in `dist-styles/thumb/`, for local use.

**Previews.** Each style's live website preview comes in every language its template has (about
7,800 files), too many beside the pages: a deploy build sets
`GLADOFFICE_STYLES_PREVIEWS_URL=https://preview0.gladoffice.com/` and publishes `dist-styles-preview/`
(`<lang>/<template-id>.html`, with its own `_headers`: the previews' Content-Security-Policy, framed
only by the style site) as a third project; the style site's CSP then frames it. Without the variable
the previews are in `dist-styles/preview/<lang>/`, for local use.

**Variables** (build time, production defaults): `GLADOFFICE_STYLES_URL`
(`https://styles.gladoffice.com/`), `GLADOFFICE_SITE_URL` (`https://gladoffice.com/`, the app the
template links open), `GLADOFFICE_IMAGES_URL` (`https://img0.gladoffice.com/,https://img1.gladoffice.com/`),
`GLADOFFICE_FONTS_URL` (`https://font0.gladoffice.com/`), `GLADOFFICE_STYLES_THUMBS_URL`,
`GLADOFFICE_STYLES_PREVIEWS_URL`.
Deploy the picture and font sites first: the pages name their files.

**Renders.** The build first renders what is new or changed (`scripts/render.mjs`: the template
thumbnails, the live previews and the fallback heroes, kept in `apps/styles-site/.cache/`, never
committed); a first run takes about two hours. `--no-render` builds from what is there.

**Local.** `node tools/serve-static.mjs dist-styles 4263 --pages` serves the build as Pages does.
`node apps/styles-site/scripts/build.mjs --local-assets` points the pictures and fonts at the
repository's own files (links in `dist-styles/_img` and `_font`), for looking at pages without the
deployed sites; never deploy such a build.
