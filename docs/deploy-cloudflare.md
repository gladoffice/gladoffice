# Deploying to Cloudflare (owner runbook)

The owner's steps to put GladOffice online, in order. The hosting design and its reasons are in
[`spec/architecture.md`](spec/architecture.md), Build and hosting. Every step here is done by
the owner in the Cloudflare dashboard, at the domain registrar or in GitHub. No agent deploys
or calls Cloudflare (AGENTS.md: never deploy).

Owner decision, 2026-11-12: GladOffice gets a Cloudflare account of its own, separate from the
owner's existing account with its other projects and domains.

## 1. A new Cloudflare account for GladOffice

1. Sign up for a new Cloudflare account with an address meant for the project.
2. Turn on two-factor authentication.
3. In the account settings, turn off every optional analytics and tracking feature you can find
   (Web Analytics, Browser Insights and similar). They stay off for every zone and project
   below.
4. Subscribe the new account to **Workers Paid** ($5 a month for each account). The main
   site needs it: one static-assets Worker of up to 100,000 files a version.

## 2. Move gladoffice.com to the new account

Before you remove anything, write down what the old account holds for gladoffice.com: DNS
records, Email Routing rules, Pages projects, redirects and rules. Nothing is deployed yet, so
a short DNS gap does no harm.

1. In the new account, choose Add a domain, enter `gladoffice.com` and take the Free plan. Note
   the two nameservers it gives.
2. Where the domain is registered:
   - **At another registrar:** replace the nameservers with the new pair.
   - **At Cloudflare Registrar:** a domain registered with Cloudflare moves between accounts
     by Cloudflare's own procedure. Check Cloudflare's current documentation, "Move a domain
     between accounts", before you start.
3. Wait until the new account shows the zone as Active.
4. Remove the zone from the old account.
5. Re-create in the new account anything from your list that is still needed.

## 3. Email Routing

1. In the gladoffice.com zone, turn on Email Routing and add your own address as a
   destination.
2. Create the rule `contact@gladoffice.com` → your address.
3. Send a test mail.
4. Tell the coordinator. `SECURITY.md` then names `contact@gladoffice.com` (TODO, Alpha).

## 4. GitHub repository and first push

These are the separate TODO items: create the empty repository `gladoffice/gladoffice`, then
the first push (filter-repo runbook: `../tmp/push-rehearsal/REPORT.md`, outside the repository).
The desktop release assets and the secrets below need the repository.

- Create a Cloudflare API token for deploys, scoped to the new account only: Workers Scripts
  Edit, Pages Edit, R2 Edit, Account Settings Read. If CI deploys, store it as a GitHub secret.
- Set the desktop secrets `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` and
  `APT_GPG_PRIVATE_KEY` (docs/spec/desktop.md, Owner steps for updates). Back up
  `../tmp/desktop-updates/keys/` offline first.

## 5. The deploy build

Build on a machine that has the template pictures and fonts (`bun run assets:fetch` after a
clone), from a clean checkout of `main`:

```bash
GLADOFFICE_SITE_URL=https://gladoffice.com/ \
GLADOFFICE_TEMPLATES_URL=https://tmpl0.gladoffice.com/ \
GLADOFFICE_IMAGES_URL=https://img0.gladoffice.com/,https://img1.gladoffice.com/ \
GLADOFFICE_FONTS_URL=https://font0.gladoffice.com/ \
GLADOFFICE_MUSIC_URL=https://media0.gladoffice.com/ \
GLADOFFICE_STYLES_THUMBS_URL=https://thumb0.gladoffice.com/ \
GLADOFFICE_STYLES_PREVIEWS_URL=https://preview0.gladoffice.com/ \
  bun run build:site
node tools/check-web-build.mjs
```

`media0` is a suggested name for the R2 media domain (music now, videos and 3D models later).
Pick a final name before the first deploy and use it in step 7 too.

The build writes one folder per site:

| Folder                 | Site                                      | Kind                     |
| ---------------------- | ----------------------------------------- | ------------------------ |
| `dist/`                | gladoffice.com (app, /styles, /knowledge) | static-assets Worker     |
| `dist-tmpl/`           | tmpl0.gladoffice.com                      | Pages                    |
| `dist-img/`            | img0.gladoffice.com                       | Pages                    |
| `dist-img1/`           | img1.gladoffice.com                       | Pages                    |
| `dist-font/`           | font0.gladoffice.com                      | Pages                    |
| `dist-styles-thumb/`   | thumb0.gladoffice.com                     | Pages                    |
| `dist-styles-preview/` | preview0.gladoffice.com                   | Pages                    |
| `dist-music/`          | media0.gladoffice.com (suggested)         | R2 bucket, custom domain |

`check-web-build` must pass. It fails a Pages folder over 20,000 files and `dist/` over
99,000.

## 6. The asset sites (Pages, free)

Deploy them in this order, because each site the main site points at must exist first:
`font0` → `img0` → `img1` → `tmpl0` → `thumb0` → `preview0`. For each one:

1. Create a Pages project with Direct Upload, named after the subdomain (for example
   `gladoffice-font0`).
2. Upload its folder from the table. The `_headers` file inside sets the caching and CORS
   headers.
3. Add the custom domain (for example `font0.gladoffice.com`).
4. Open one file in the browser and check the response headers for
   `Access-Control-Allow-Origin` and `Cross-Origin-Resource-Policy`.

## 7. The media bucket (R2)

The full requirements are in docs/spec/music-library.md, Served files, The bucket.

1. Create an R2 bucket, for example `gladoffice-media`, and connect the custom domain
   `media0.gladoffice.com`.
2. Set its CORS policy: allowed origin `https://gladoffice.com`, methods `GET` and `HEAD`,
   allowed headers including `Range`.
3. Add a Transform Rule (Modify Response Header) on that hostname that sets
   `Cross-Origin-Resource-Policy: cross-origin` and `Cache-Control: no-cache`.
4. Upload `dist-music/` with its folders (`pieces/`, `i18n/`). JSON files go up as
   `application/json`; `.gladmusic` files as `application/json` or
   `text/plain; charset=utf-8`.
5. Check that `https://media0.gladoffice.com/catalog.json` loads with those headers.

## 8. The main site (static-assets Worker)

1. From the repository root, with the API token from step 4, run `bunx wrangler deploy`.
   `wrangler.toml` deploys `dist/` as static assets only: no Worker script, 404 pages from
   `404.html`, `_headers` and `_redirects` applied as on Pages.
2. Add the custom domain `gladoffice.com` to the Worker, and `www.gladoffice.com` with a
   redirect to the bare domain if you want it.

## 9. Desktop updates (apt repository)

1. Create a Pages project `gladoffice-apt` with the custom domain `apt.gladoffice.com`.
2. After each desktop release, upload the release workflow's `gladoffice-apt-repository`
   artifact (docs/spec/desktop.md).

## 10. After launch

- Open https://gladoffice.com/, a new document in each editor, /styles and /knowledge. Each
  page should load with no console errors and make no requests to third parties.
- Open a `.doc` online, so that the converter chunks load. Run
  `curl -I https://gladoffice.com/<a converter chunk>` and check the headers.
- Check the style thumbnails on the real template site.
- In the Worker's metrics, invocations should stay near zero, because static assets are free
  and unlimited.
- Add a `Cross-Origin-Resource-Policy` header to `/web-present*` if it is still missing (TODO,
  Alpha).
