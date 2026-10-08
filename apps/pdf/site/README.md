# gladoffice-pdf.com

The homepage, served by Cloudflare Pages together with the web app:

| Path | Content |
|---|---|
| `/` | English homepage |
| `/fr/`, `/zh-CN/`, `/zh-TW/` | French, Simplified Chinese, Traditional Chinese |
| `/app/` | the web app (the regular Vite build, made with `--base=/app/`) |

Plain HTML, CSS and a small script: no framework, no client-side rendering, no third-party
requests. Every section works without JavaScript; the script adds platform detection, the
before/after slider, the guide tabs and scroll reveals.

## Commands

```bash
pnpm site:build    # site only, into site/dist/
pnpm site:serve    # build and serve on http://localhost:4321
pnpm site:full     # web app with --base=/app/ + site, served together
```

`site/build.mjs` reads the latest GitHub release (set `GITHUB_TOKEN` to raise the rate
limit, or `SITE_OFFLINE=1` to skip it). Without a published release, the download cards say
the first release is coming and the web app is offered instead.

## Layout

```
site/
  build.mjs              build: strings, release data, hashed assets, pages, Cloudflare files
  src/template.mjs       the page, rendered once per language
  src/styles.css         all styles (light and dark follow the system setting)
  src/main.js            progressive enhancements
  src/i18n/*.json        copy: en (source), fr, zh-CN; zh-TW is generated with OpenCC
  src/assets/shots/      WebP screenshots of the real app (per language)
  src/assets/og/         Open Graph images (per language)
  demo/                  the documents shown in the screenshots
  scripts/               how the demo documents, screenshots and OG images are made
```

## Copy and translations

- `src/i18n/en.json` is the source. Keep French and Simplified Chinese in step with it; the
  build fails on a missing key, an unresolved `{{placeholder}}` or an em/en dash.
- Traditional Chinese is converted from `zh-CN.json` at build time with the same OpenCC
  pipeline and Taiwan wording overrides as the app (`src/locales/overrides/zh-TW.json`).
  The slogan comes from the app's own zh-TW strings.
- `{{app:ribbon.tabs.forms}}` inserts the app's own label in the page language, so the guide
  always names buttons exactly as the app shows them. `**bold**` and `{{kbd:Ctrl+S}}` are
  also supported.
- French punctuation gets its no-break spaces automatically.

## Screenshots

All pictures come from the running app, never from mock-ups:

```bash
pnpm exec tsx site/scripts/make-demo-docs.ts   # site/demo/*.pdf from the HTML sources
pnpm dev                                        # in another terminal (port 1420)
node site/scripts/capture.mjs                   # real edits, forms, review... in 4 languages
python3 site/scripts/optimize-shots.py          # WebP files + Poppler before/after renders
python3 site/scripts/make-og.py                 # Open Graph images
```

The before/after comparison is rendered by Poppler, a different PDF engine from the app's,
from the original demo PDF and the file the app saved.

## Deployment

`.github/workflows/site.yml` builds the web app and the site and deploys `site/dist` with
`wrangler pages deploy` on every push to `main` that touches them, and whenever a release
is published (so the download links follow the newest installers). Pull requests only build.

One-time setup:

1. Cloudflare dashboard: Workers & Pages, Create, Pages, Direct Upload, project name
   `gladoffice-pdf` (or `npx wrangler pages project create gladoffice-pdf --production-branch main`).
2. In the project: Custom domains, add `gladoffice-pdf.com` (and `www.gladoffice-pdf.com` if wanted).
3. Create an API token with the **Cloudflare Pages: Edit** permission.
4. GitHub repository secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

`build.mjs` also writes `_headers` (security headers, long caching for hashed assets),
`_redirects`, `404.html`, `robots.txt` and `sitemap.xml` (with `hreflang` alternates).
