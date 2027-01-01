<!-- SPDX-License-Identifier: Apache-2.0 -->

# The style site: gladoffice.com/styles

Owner decisions, 2026-10-28. A static site with one page for every visual style of the
catalogue (stylepick.md §3) in all 21 interface languages: what the style looks like (its colours, fonts,
sample pictures and a live website made in it) and every GladOffice template that lists it,
each a link that opens the template in the app. It is built from the repository's data.

Owner decision, 2026-10-31: the site moves from `styles.gladoffice.com` to
`https://gladoffice.com/styles/` and is deployed **with the main site**, in the same
origin (architecture.md, Build and hosting), as a static-assets Worker of its own on the
`/styles` routes of that domain (owner decision, 2026-11-13; Hosting, below). The thumbnails stay on their
own site (`thumb0`) and the live previews on theirs (`preview0`). Pages wear the main site's
top bar (Pages, below), and the theme choice is shared with the app, being one origin now.

Names (owner decision, 2026-11-09): the site stays at `/styles/` and is called GladOffice
Styles; a style's prompt is a GladOffice style prompt; the full design guide
(`DESIGN_GUIDE`, ai.md, Design rules) is the GladOffice design guide; a stand-alone Agent
Skill that carries the guide for any harness is the GladOffice design skill
(`skills/gladoffice-design/`). "Design" alone stays the name of the Design editor and of
`.glad` files, so the site is not renamed to `/design/`.

## Build and hosting

- **App and output.** `apps/styles-site` (`@gladoffice/styles-site`), an Astro site with
  `output: 'static'` and `base: '/styles'`. `bun run build:styles-site`
  (`apps/styles-site/scripts/build.mjs`) renders what is missing (Renders, below), runs
  `astro build` into `dist-styles/styles/`, writes the per-language sitemaps
  `dist-styles/sitemap-styles-<lang>.xml` (Search engines, below) and the site's header rules
  `dist-styles/_headers`. `dist-styles/` is thus laid out like the main site's `dist/`: served
  on its own (`node tools/serve-static.mjs dist-styles <port> --pages`) the site answers at
  `http://127.0.0.1:<port>/styles/`. Every page is plain HTML that reads without JavaScript;
  the only islands are the header's search box and the home page's browser (Svelte 5 with
  runes), which enhance pages that already list everything.
- **Deploying beside the app.** `bun run build:site` runs `bun run build:web`, `bun run
build:styles-site`, `bun run build:help-site`, `bun run build:docs-site` and `node
tools/sitemap-index.mjs`, which lists every `sitemap-styles-<lang>.xml` in `dist/sitemap.xml`
  beside the app's sitemap. `dist-styles/` deploys as it is, every language, as the
  static-assets Worker `gladoffice-styles` (`wrangler.styles.toml`, routes
  `gladoffice.com/styles`, `gladoffice.com/styles/*`, the same under each other language's
  code, `gladoffice.com/de/styles/*`…, and `gladoffice.com/sitemap-styles-*`; architecture.md,
  Build and hosting, Hosting; owner decisions, 2026-11-13, replacing the one project of
  2026-11-11, which the 100,000 files of a Worker version could not hold, and 2026-12-01, the
  language first). A route does not strip its path, so the pages stay at
  `dist-styles/styles/…` and `dist-styles/<lang>/styles/…` and the sitemaps at the folder's
  root. The file count does not change with the move (48,766 files on 2026-11-13, within the
  Worker's 99,000). `build:web`
  alone stays as fast as before and never builds the style site; the style site's build reads
  nothing of `dist/`. Decided this way so the long style-site build (renders and all language
  pages) never slows the app's everyday builds and tests. The deploy guard
  (`tools/check-deploy.mjs`) refuses a `dist-styles/` that cannot be deployed: one built with
  `--local-assets` (`styles/_img`, `styles/_font`), and one built without
  `GLADOFFICE_STYLES_THUMBS_URL` or `GLADOFFICE_STYLES_PREVIEWS_URL`, which still holds
  `styles/thumb/` or `styles/preview/` and would put about 18,000 more files in the style
  Worker (`a style site without its thumbnail or preview site is refused`). Local review never
  merges: the app's own servers answer `/styles/` from `dist-styles/` (Local review, below).
  - _Header rules._ The host (Cloudflare static assets, as Pages before) reads the `_headers`
    file of the Worker's own folder and joins the values of every rule that matches a path;
    the app's rules never reach the style pages. So `dist-styles/_headers` carries the whole
    set: a `/*` rule with the app's site-wide headers (`X-Content-Type-Options`,
    `Referrer-Policy` `no-referrer`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`,
    `Strict-Transport-Security`, `Cache-Control: no-cache`, `Vary`), taken at build time from
    the app's `/*` rule in `apps/web/public/_headers`, without the app's
    `Content-Security-Policy`, its Trusted Types report and its `Cross-Origin-Embedder-Policy:
require-corp` (which would refuse the preview site's frames, documents without CORP
    headers), then the style site's own policy (our picture, font and thumbnail sites,
    `frame-src` the preview site, the inline scripts by hash;
    `apps/styles-site/scripts/site-headers.mjs`, `each site's own Worker sends the app's
site-wide headers with the site's own policy`). `/styles/_astro/*` and `/styles/t/*`
    detach the site-wide `no-cache` for a year's `immutable`. The production preview and
    `tools/serve-static.mjs` read `! Name` the same way: a rule first takes the header away
    from the rules matched before it (`apps/web/config/static-headers.ts`; `a rule detaches
what other matching rules set, as Cloudflare Pages does`).
  - _File count._ `check-web-build` counts `dist-styles/` on its own against its Worker's
    99,000 files and 25 MiB a file, never with the app's. The prompt data buckets
    (`styles/prompt/<lang>/`, Style page, Prompt) are 21 × 32 = 672 files since every
    language has its own data (2026-11-08). On 2026-11-13 `dist-styles/` held 48,766 files.
    A style site built without the thumbnail or preview site (Addresses, below)
    keeps them in `styles/thumb/` and `styles/preview/`; the check counts each of these
    folders as the site it stands for, as it counts a local build's `templates/` and `fonts/`
    (architecture.md, Host limits), and counts `dist-styles-thumb/` and
    `dist-styles-preview/` as sites of their own when they exist, failing either above 20,000
    (`a style site without its thumbnail and preview sites counts those folders as their own
sites`). Thumbnails and previews remain on their existing projects.
  - _The app's service worker_ neither precaches nor answers anything under `/styles/`: the
    build leaves the folder out of its file list, and the worker returns at once for any
    request under `<scope>styles/`, so the style pages always come from the network.
- **Addresses** (build-time variables, production defaults):
  - `GLADOFFICE_SITE_URL`, `https://gladoffice.com/`: the origin of canonical, `hreflang`,
    sitemap and JSON-LD addresses (`https://gladoffice.com/styles/…`), and the origin the live
    previews may be framed by. Links into the app are same-origin paths (`/new?template=…`,
    `/?lang=…#/templates/…`, `/about`), never absolute.
  - `GLADOFFICE_IMAGES_URL`, `https://img0.gladoffice.com/,https://img1.gladoffice.com/,https://img2.gladoffice.com/`: the
    picture sites (architecture.md, Pictures site); a picture's site follows its name
    (`pictureSite`), its thumbnail is `<site>thumb/<name>`.
  - `GLADOFFICE_FONTS_URL`, `https://font0.gladoffice.com/,https://font1.gladoffice.com/`: the font sites, in order;
    a family's site follows its slug (`fontSite`, architecture.md, Fonts site).
  - `GLADOFFICE_STYLES_THUMBS_URL`: where the template thumbnails are served. Unset (local
    and test builds), they are in the site's own `/styles/thumb/` folder. A deploy sets it to
    `https://thumb0.gladoffice.com/` and publishes `dist-styles-thumb/` there, with a
    `_headers` file like the picture site's (CORS for every file, `Cross-Origin-Resource-Policy:
cross-origin`, `Cache-Control: no-cache`), a Pages project like the picture sites (decided
    when the main site had 20,000 files; kept by the 2026-11-11 hosting decision). When the thumbnail site fills, `thumb1` takes the
    next ones, as the template sites do.
  - `GLADOFFICE_STYLES_PREVIEWS_URL`: where the live previews are served (owner decision,
    2026-10-31). Unset (local and test builds), they are in the site's own `/styles/preview/`
    folder, so the site works from one server. A deploy sets it to
    `https://preview0.gladoffice.com/` and publishes `dist-styles-preview/` there: about 7,800
    previews (every website hero in each of its languages, Live preview) would not fit beside
    the pages. Its `_headers` gives every file the preview's own Content-Security-Policy,
    whose `frame-ancestors` names the main site's origin, and the style pages' `frame-src`
    names the preview site. The previews are documents shown in a frame, never fetched, so
    they need no CORS headers. The build counts the files of `dist-styles-thumb` and
    `dist-styles-preview` and warns above 20,000, and `check-web-build` fails above it; the
    pages are counted with the main site.
- **URLs.** The site stays at `/styles/` (owner, 2026-11-09), and **the language goes first**
  (owner decision, 2026-12-01, for every multilingual section of the site, as Help and the
  docs; architecture.md, Hosting): English at the section's root, every other language with
  its code before it: `/styles/` and `/styles/<style-id>` (`index.html`, `<style-id>.html`),
  `/zh/styles/`, `/zh/styles/<style-id>`, `/zh-TW/styles/…`; the home's further pages are
  `/styles/page/<n>`, `/zh/styles/page/<n>`… (Home, below); a family's page
  `/styles/c/<family>` and its further pages `/styles/c/<family>/page/<n>` (Family page,
  below; `c/<family>.html`, so it is served without a redirect); a sub-category's page
  `/styles/c/<family>/<sub>`, `/zh/styles/c/<family>/<sub>`… (Sub-category page, below), `c/`
  so no style id can take the name. The files every language shares stay under `/styles/`:
  the browser's and search's indexes `/styles/browse-<lang>.json` and
  `/styles/search-<lang>.json`, the prompt buckets `/styles/prompt/<lang>/…`, the style sheets
  `/styles/_astro/…` and `/styles/f/<font>.css`, today's files `/styles/t/…`. Every path the
  site builds comes from one module, `apps/styles-site/src/lib/urls.ts`
  (`SITE_BASE = '/styles/'`, `site` for the shared files, `langRoot` for a language's pages, `pagePath`,
  `listPath`, `familyPath`, `subPath`, `browseUrl`, `familyLink`, `facetLink`) and Astro's
  `base`. Astro writes a language's pages under the base (`styles/de/…`); the build then moves
  each language's folder before the section (`de/styles/…`, `scripts/build.mjs`), so the
  folder holds every page at the path it is served at. The host serves `<id>.html` at `/<id>`
  (static assets' default `html_handling`, as Pages did); elsewhere add the extension
  (`apps/styles-site/STATIC-HOSTING.md`). A `404.html` per language (`/styles/404.html`,
  `/zh/styles/404.html`…) answers a missing path under the section. The former language
  addresses (`/styles/zh/…`) were never published, so there are no redirects.
- **No third-party requests.** Pages load only their own origin, our picture sites, our
  font site and our thumbnail site. Fonts: only the page style's two families from the font
  site, else the system's. External links are links, never loads, and open in a new tab
  (`target="_blank" rel="noopener noreferrer"`). The `/styles/*` header rule sets a
  Content-Security-Policy that allows exactly those origins and the inline scripts by their
  SHA-256 hashes.

- **Local review.** The app's own local servers, the dev server and `vite preview`, answer
  every path the style Worker's routes take (`/styles`, `/styles/…`, `/<lang>/styles/…`, the
  style sitemaps) from `dist-styles/` when it exists, and the Help and docs Workers' from
  `dist-help/` and `dist-docs/`, with that folder's header rules and the same page lookup as
  the host (`apps/web/config/local-sites.ts`, the routes read from the wrangler files), so one
  port shows the app and every site together, as after a deploy. Nothing is copied; a
  `--local-assets` build serves there too. Test: `the local servers answer the style, Help and
docs paths from dist-styles, dist-help and dist-docs`.

## Languages

English, French, Simplified Chinese, Traditional Chinese, German, Spanish, Japanese,
Korean, Portuguese, Italian, Russian, Arabic, Hindi, Indonesian, Vietnamese, Thai, Dutch,
Polish, Czech, Malay and Hebrew (`SITE_LANGS`, matching `LANGS` from `@gladoffice/i18n`
in menu order). Arabic and Hebrew pages have `dir="rtl"`; all others have
`dir="ltr"`. Layout spacing follows the reading direction. The site's own strings are `apps/styles-site/src/i18n/<lang>.ts`,
English the source, the others translated by Codex `gpt-6.1-sol` at xhigh with i18n.md's
glossary; `zh-TW.ts` is generated from `zh.ts` (`tools/zh-tw.mjs`). A style's words come in
three kinds, kept apart (owner decision, 2026-11-09): its **name** and **aliases** from
`packages/templates/styles` (English from `styles.json`; the aliases are the names after the
official one in `styles/i18n/<lang>.json`), its **keywords** from stylepick
(`packages/stylepick/data/keywords/<lang>.json`: English `styles[id]`, every other language the
aligned `tr` then the local `extra`), and its **tags** (stylepick's `styles.json` `tags`, such
as `maturity-childlike`: one pole of a mood axis), named as Home's mood filter names that pole
and searched also by the tag's keywords (`tags[tag]`, `tr` and `extra`). Keywords leave out
the name and the aliases; zh-TW's aliases and keywords are converted from zh. Category, era and use names from stylepick's taxonomy, template names from the
catalogue (its English base name where it has no name in the page's language), category
labels from the artboard dictionaries; Traditional Chinese is converted from Simplified
at build time wherever a source has no zh-TW. The description is
`packages/stylepick/data/descriptions/<lang>.json` (stylepick.md §7.2); until that data lands
a page leaves the description out, and it shows up on the next build with no code change.

Every dictionary has every English key with identical placeholders and markup; there are
no pending keys. Prompts use each of the 21 site languages' own strings (owner decision,
2026-11-04), with zh-TW generated from zh, and each its own style data (owner decision,
2026-11-08; stylepick.md 8.1, Style data translations): English for a field until it is
translated. No site prompt needs an English-fallback note or an instruction to answer in the
user's language.
Live template previews use the page's language when available, then English, then the
template's original language. Share pictures have no text, so one picture serves every
site language (Search engines, Share pictures).

Hosting (owner decisions, 2026-11-11 and 2026-11-13): the 21-language site (26,145 pages,
more files with assets) deploys whole as a Cloudflare static-assets Worker of its own on the
`/styles` routes of gladoffice.com (and, the language first since 2026-12-01, `/<lang>/styles`),
beside the app's, the Help site's and the docs' Workers (architecture.md, Build and hosting, Hosting). The two-project split by
language and its router Worker (owner decision, 2026-11-04) are gone. Cloudflare setup and
actual deployment remain with the owner; repository work does not deploy them.

## Pages

Every page has a `<title>`, a description, a canonical link to its production URL,
`hreflang` alternates for every language plus `x-default` (English), and the search-engine
and sharing data of Search engines, below.

- **Top bar** (owner decision, 2026-10-31). Every page opens with the main site's top bar,
  the app's own `TopBar.svelte` with the props the static About and Privacy pages give it
  (shell.md, Top bar; site-pages.md): the GladOffice logo (here merged with the style site's
  section, below), the site links, the
  language menu, the theme switch, the Download & storage icon and the GitHub icon (no
  Information menu: shell.md, Header), identical in look and
  behaviour to `/zh/about`. It is rendered at build time by the static pages' own renderer
  (`siteChrome`, `apps/web/config/site-pages.ts`, run by `scripts/data.ts` into
  `.cache/chrome.json`), and the static pages' own inline scripts: the theme script (the reveal from the
  toggle, the choice in `localStorage['gladoffice.ui.theme']`, shared with the app and its
  static pages on this origin) and the language menu. The Download & storage icon is a link
  to the app's `/#/install` (shell.md, Install › Address). Its CSS is the app's `tokens.css`, `topbar.css`,
  `dialog.css` and the static pages' `site/chrome.css` and `packages/ui/src/wordmark.css` (the brand
  wordmark in Open GladOffice, shell.md, Brand wordmark: its two font files are hashed
  assets under `_astro/` with a preload in the head, from the site's own origin).
  - _Site links:_ **Styles** (`aria-current="page"` on every style page), **Help** (the
    Help site's hub in the page's language, help-site.md), **Docs** (the developer docs,
    docs-site.md; owner decision 2026-12-01), Licenses (the short
    label, owner decision 2026-10-31; the page itself keeps its title Licences & credits),
    Privacy, About (in the order of the app's Information menu, owner decision 2026-11-20)
    and Open GladOffice (a pill, class `site-nav-open`; shell.md, Top bar),
    as on the static pages, which gain the same Styles, Help and Docs links (to `/styles/`,
    `/help` in their language, the language first, and `/docs`). Paths are absolute (`/about`,
    `/zh/privacy`; a language without static pages links the English ones, as the app
    does).
  - _Language menu:_ the style site's 21 languages, each a link to the same page in that
    language.
  - _Labels_ are the app's own strings: the shell's top-bar strings
    (`apps/web/src/i18n`, all 21 languages) and the static pages' link labels
    (`apps/web/site`, `navStyles`, `navHelp` and `navDocs`); languages without static pages
    take the link labels from the style site's own dictionaries (`navAbout`, `navPrivacy`,
    `navStyles`, `navHelp`, `navDocs`, `licences`, `openGladOffice`).
  - _The style site's section and search_ (owner decision, 2026-10-31: the style site's own
    bar is merged into the top bar). After the logo the bar names the section: a slash and
    **Styles**, from `TopBar.svelte`'s `section` prop. Logo, slash and **Styles** are one
    compact link (owner decision, 2026-11-01) to the style site's home in the page language
    (`/<lang>/styles/`, English `/styles/`; `data-file-href` its `index.html`, as the Styles
    site link), so the brand reads as "GladOffice / Styles": its accessible name is the style
    site's `siteName` ("GladOffice Styles", in each language), with no `title` (no version
    tooltip, owner decision, 2026-11-02); `aria-current="page"` on Home and its list pages; one hover background and one
    focus ring around the whole unit. The way back to the main site is Open GladOffice among
    the site links. Only the style site passes `section`: the static
    pages' logo still links the main site's home. On every style page
    the search box (Search, below) follows it in the bar, from the `search` snippet prop,
    which the renderer leaves as an empty slot (`data-bar-search`) that the page fills with
    the search island. On a style page the top bar sticks to the top of the window as the
    page scrolls. Home keeps its browser's own search box, beside its filters, and a bar that
    scrolls away, so its sticky filter sidebar and family tabs have the window's top.
  - _Narrow screens._ At 640 px and narrower the search box folds into a field the size of
    an icon button that shows only its magnifier; focusing it (a tap, a click or Tab) opens
    it over the whole bar as a full-width field with its results under it, and it folds
    again when focus leaves it (Esc leaves it too). This is CSS (`:focus-within`), so it
    works before the island runs and without JavaScript. With the search in the bar the
    site links fold into their menu at 1200 px (on Home at 1050 px, as on the static
    pages). At 650 px and narrower the site links' menu, the language menu, the theme
    switch, Download & storage and GitHub are all in the bar's one Menu (shell.md, Header ›
    Narrow bar; owner decision 2026-11-20), while the search and the contents button stay in
    the bar; on a style page the contents button sits between the site links' menu and the
    language menu below 1280 px, and before the Menu on a phone (Style page, Contents); the
    logo keeps its whole wordmark on phones, and at 340 px and narrower shows its mark only, still followed by "/ Styles" in the same link. No page scrolls
    sideways from 320 px (280 px best effort).
  - _The bar wears the style_ (owner decision, 2026-10-31). On a style page the top bar
    takes the style's colours in both schemes, by redefining the chrome tokens it reads
    inside `.shell-bar`: its ground the style's `surface`, its text the style's `text`, the
    secondary text and icons the style's `muted` (both checked at 4.5:1 on `surface`, Each
    style page wears its own style), hover and pressed fills the text colour mixed into the
    surface (12 % and 20 %), the current link and the hovered link the text colour, a
    2 px bottom rule in the style's `primary` (the bar's 1 px border and a 1 px inset
    shadow above it, so the controls stay exactly where `/zh/about` has them; site-pages.spec.ts,
    `the style site wears the static top bar and shares the theme choice`), and the menus that drop from it (site links,
    language list, search results) on the style's `ground` with its `text`. Every other page
    keeps the neutral GladOffice bar without JavaScript and wears the occasion's style with it
    (Today's style).
  - _The bar and its menus are always solid_ (owner bug, 2026-11-17). Every colour the bar
    takes from `--s-*` falls back to the app's own token (`bar.css`, `--bar-*` on `:root`,
    read where the bar's overrides do not reach), so a page with `data-today` whose theme
    sheet is missing (the Help site served alone has no `/styles/t/`; a sheet that
    failed to load) keeps the app's bar: an undefined `--s-ground` once left `--surface`
    invalid and the bar and every dropdown it opens transparent, the page text showing
    through. A menu is a `var(--surface)` panel with a border and `--shadow-menu`, no
    `backdrop-filter`, opacity 1 once open, in both schemes. Acceptance
    (`e2e/styles-site/help.spec.ts`): `every top-bar dropdown is a solid panel, in both
themes, with or without today's theme sheet`.
- **Footer** (owner decision, 2026-11-02). Every page, 404 included, ends with the main
  site's footer (shell.md, Site footer): the GladOffice logo with its wordmark (to the main
  site's home, `/`), Styles (`aria-current="page"` on every page of the style site), Help,
  Licenses, Privacy, About and GitHub (the top bar's order, owner decision 2026-11-20), then
  the licence line (shell.md, Site footer), with the same labels and addresses as the static pages in
  the page language (Portuguese and Italian take the link labels as the top bar does). It
  is rendered with the top bar by `siteChrome` into `.cache/chrome.json` and placed by
  `src/layouts/Page.astro` after `<main>`; its CSS is the app's `site-footer.css`. It
  wears the page's colours as the top bar does: the style's text and muted colours on a
  style page, the occasion's under Today's style (its links in the shape language's link
  manner), the neutral GladOffice look otherwise. The style site has no footer of its own.
- **Home** (`/styles/`, `/zh/styles/`…), full width (no max-width; the side gutters only).
  Read without JavaScript it wears the neutral GladOffice look (`packages/ui/src/tokens.css`);
  with JavaScript it wears today's style (Today's style, below). There is
  no hero (owner decision, 2026-10-31) and no occasion band (owner decision, 2026-11-01): the
  first page opens with the browser (Browsing the styles, below), a sidebar column of filters
  on the left and the results on the right, the search box (not the full width) on top of the
  results with the occasion status and its menu to its right (Today's style, The occasion
  menu), its heading (`homeTitle`) for screen readers and search engines only; the
  further pages (`/styles/page/<n>`) keep a compact heading with "page n of m" at the top of
  the results column. The search box has a magnifier at its start (its end in a
  right-to-left language), decorative only (`aria-hidden`, no pointer events; the search runs
  as the visitor types), in the field's muted colour.
- **Family page** (owner decision, 2026-11-02; `/styles/c/<family>`, one per family of the
  taxonomy that has styles, 13, in every language). Home's browser and layout opened on that
  family: the family current in the sidebar with its sub-categories expanded (the accordion),
  its styles in the default order, 48 to a page, its further pages
  `/styles/c/<family>/page/<n>` with their own pager. Above the browser a compact head, the
  family's name as the page's `h1` ("page n of m" under it from page 2). Title "<family> ·
  GladOffice" ("<family> · page n of m · GladOffice" from page 2), description
  `familyDescription`. Its other filters narrow it in place (`/styles/c/<family>?era=…`);
  choosing a sub-category, another family or All styles opens that page. Every family link
  (the sidebar's tabs, the breadcrumbs of style and sub-category pages, the Family field) is
  `familyLink`, this page, so it lists the family's styles without JavaScript too; an older
  address with `family=` in the query opens it.
- **Sub-category page** (owner decision, 2026-11-01; `/styles/c/<family>/<sub>`, one per
  sub-category of `packages/stylepick/data/taxonomy.json` that has styles, 83, in every
  language). Home's browser and layout (Browsing the styles) opened on that sub-category: its
  family expanded in the sidebar with the sub-category current, every style of it (all fit
  one page: the largest has 39). Above the browser a compact head: a breadcrumb, the family
  (a link, `familyLink`) and the sub-category (current, for screen readers only, as on a
  style page), then the sub-category's name as the page's `h1`. Title "<sub-category> · <family> · GladOffice", description
  `subcategoryDescription`. Its other filters (era, use…) narrow it in place with the
  address `/styles/c/<family>/<sub>?era=…`; choosing another sub-category opens that one's
  page, another family its page and Clear filters Home (a page per sub-category,
  so its heading, title and canonical are always its own). Read without JavaScript: the
  family tabs, the family's sub-categories as a row of links, the sub-category's styles.
- **Favourites page** (owner decision, 2026-11-03; `/styles/favourites`,
  `/<lang>/styles/favourites`; Favourites, below). Home's browser and layout opened on the
  visitor's favourite styles, in the usual grid. Title "<favouritesTitle> · GladOffice",
  `noindex` (its list lives in the visitor's browser) and in no sitemap. Without JavaScript it
  shows a short note (`favouritesNoScript`) where the list would be.
- **Calendar** (`/styles/calendar`, `/zh/styles/calendar`…; Today's style, The calendar).
- **Search** (an island over a prebuilt index, `search-<lang>.json`, fetched on first focus):
  matches the style's name, aliases, keywords and tag words (the tag's name and keywords) in
  the page's language, and its English name, aliases and keywords on the other languages'
  pages, folded for case and accents, and shows the matches as links, each with its first
  alias (else its English name) beside it (owner report 2026-11-09: a Chinese keyword found nothing on the
  Chinese pages; `search finds a style by its keywords and its tags in the page's language`).
  Synonyms (owner decision, 2026-11-09): a query word or phrase also matches the words of the
  concepts it stands for in the template search's lexicon (`packages/templates/lexicon`, the
  shards in `packages/templates/src/search`), in the page's language and English, with the
  template search's query expansion (`packages/artboard/src/search/expand.ts`); the Chinese for
  "humor" finds a style whose words say only the Chinese for "funny". The lexicon comes in `synonyms-<lang>.json`, fetched with the
  index on the first search, and holds only the concepts that can matter for styles: those
  with a word that occurs in some style's search text in that language and at least one other
  word (`styleSynonyms`, `src/lib/synonyms.ts`). Exact hits (every query word in the style's
  text) come first, ranked as before; the hits only a synonym finds follow. Acceptance
  (`tests/search.test.ts`): `a synonym from the lexicon finds a style whose words have only
another word for it`, `exact hits rank above synonym hits`, `the synonyms file keeps only the
concepts that can matter for styles`; with the real data (`tests/style-words.test.ts`): `the Chinese for funny finds
rage-comic on the Chinese pages, and the Chinese for humor finds it through the lexicon`. Sizes on 2026-11-09
  (gzip): 3.9 KB of synonyms on the English pages (only the English terms of styles and looks
  beyond their names), 66–106 KB on the others (3,700–4,700 concepts), beside an index of
  110–290 KB. Since 2026-11-10 English has a synonym table of its own, the lexicon's `en.json`
  (template-semantics.md, Search in every language, Synonym groups): "hilarious", "amusing",
  "goofy" and "wacky" find a style whose words say only "humorous", "comedic" or "silly"
  (`an English synonym finds a style whose words say only another word for it`,
  `tests/style-words.test.ts`). On a style page it sits in the top
  bar; Enter opens the first match. On Home the browser's own search box takes its place;
  without JavaScript the bar's form sends `?q=` to Home, which the browser reads.
  A word typed before the search has loaded shows its results once it has
  (`what is typed before the search has loaded shows its results once it has`).
- **Style page** (`/styles/<style-id>`): a breadcrumb (family › sub-category › the style),
  the style's name, then up to three rows under it (owner decision, 2026-11-09): **Also
  called** (`alsoCalled`, the aliases), **Keywords** (`keywordsLabel`, the keywords) and
  **Tags** (`tagsLabel`, the tags, each a link to Home with the mood filter leaning to that
  pole, `?mood=<axis>:±1`, which every style with the tag passes). Each row lists all its
  items, with no cap, separated as the facts are (`、` in Chinese and Japanese, else `, `);
  a row with nothing is left out, and on a phone the items wrap within the column
  (`the style page shows its aliases, keywords and tags, all of them, as three rows`). Then
  family and sub-category, era and uses, the description, its showcase pictures (still life,
  landscape and person where it has one) shown large and loaded lazily (Alpha LCP check,
  2026-12-21: on a phone they sit below the first screen, and an eager still life, 116 KB from
  the picture site, raced the first paint and added up to 1 s to Lighthouse's mobile LCP; test
  `a style page's pictures load lazily`), its colours (both sets) and fonts named,
  the live preview (below), then, in this order (owner decision, 2026-10-31), the style in
  GladOffice (In GladOffice, below), the prompt (Prompt for an AI)
  and the similar styles (More styles like this), three `h2` headings of one size.
  - _In GladOffice_ (owner decision, 2026-11-02). An `h2` "In GladOffice" after the GladOffice
    mark (`GladMark.svelte`, the top bar logo's ring and smile, `aria-hidden`), then two `h3`s:
    **Templates in this style** (`templatesInStyle`), with the count beside it, **all** templates
    that list the style (Template cards, below) and the templates note; then **Start blank in
    this style** (`startBlankHeading`).
  - _Start blank in this style_ (owner decision, 2026-11-02). A row of format buttons, each a
    link that opens GladOffice in a new tab (`target="_blank" rel="noopener noreferrer"`)
    with a new, unsaved blank document of that format dressed in the style: its palette,
    fonts, texture and ornaments, no AI (shell.md, Deep links:
    `/new?format=<format>&style=<id>&lang=<page lang>`, same origin; editors/design-styles.md, Start blank
    in a style). Twelve formats, the same in the same order on every style page (owner
    decision, 2026-11-02; `FORMATS`, `apps/styles-site/src/lib/formats.ts`, ids of the app's
    `BLANK_FORMATS` and the categories of Home's strip): presentation, website, mobile app,
    flyer, résumé, invitation, infographic, poster, business card, certificate, social post
    and story, each labelled by its name (`formatPresentation`…; the app's own names of its
    template categories). Each button's tooltip says it in full, "Start a new poster in
    `<style>` in GladOffice" (`startPoster`…, `{style}` the style's name in the page language);
    its accessible name is the label it shows, then " — " and the same sentence, with "(opens
    in a new tab)" for screen readers ("Social post — Start a new social media post in …"), so
    it starts with what a speech-input user sees (accessibility.md, Label in name). The buttons wrap, take the style's colours
    and radius, and fill with the text colour on hover.

  - _Contents_ (owner decision, 2026-11-03). The page lists its sections: "On this page"
    (`tocLabel`) over **Intro** (`tocIntro`, a link to `#top`, the top of the page), then
    every `h2`, `h3` and `h4` with an id, indented by level, read from the rendered page
    (`tocFromHtml`, `apps/styles-site/src/lib/toc.ts`, `StyleContents.astro`): In GladOffice,
    Templates in this style, each category group (its count beside it, quieter), Start
    blank in this style, Prompt for an AI and More styles like this. Headings for screen
    readers only (class `sr`) or marked `data-toc="skip"` are left out; the cards' and
    lists' own text is not a heading, so it never appears. The entries are plain anchor
    links, so the list works without JavaScript; a heading lands just under the sticky top
    bar (`scroll-padding-top` of the page), and so does whatever Tab reaches: at the foot of
    the page the list itself stands partly behind the bar, and its links must still show. With JavaScript the section in view is the current entry
    (`aria-current="true"`, in the text colour and bold, with the style's `primary` on its
    rail): the last heading above a line 48 px under the bar, found by an
    IntersectionObserver as headings cross it; Intro above the first heading; at the foot
    of the page the last heading in the window. The list is narrow and quiet: the UI font
    at 13 px (12.5 px for `h4`), the muted colour, an entry wrapping to two lines at most
    and then ellipsized (its full text as its tooltip).
    - _Wide screens_ (1280 px and wider): a 184 px column in the right-hand space, 28 px
      from the content, sticky under the top bar (24 px below it) as the page scrolls. The
      content keeps its 1360 px layout and its place where the space beside it holds the
      column (from about 1700 px, so at 1728 nothing moves) and gives up only the column's
      width below (about 1150 px of content at 1440, 1000 at 1280). A list taller than the
      window scrolls on its own (`max-height` the window under the bar, `overflow-y: auto`)
      under its sticky title, and keeps the current entry in view inside it,
      except while the keyboard is in the list: then the focused link stays in view.
    - _Narrower_: the column becomes a button in the top bar, the list icon (Lucide
      `list`, the bar's icon family) between the site links' menu and the language menu,
      named and titled "On this page", that opens the same list (the `nav` itself, a
      popover) as a menu under the bar at its end, at most 300 px wide, on the style's
      ground with its text, scrolling within the window. `aria-expanded` follows it; Esc
      and a click outside close it, giving the focus back to the button; a link closes it
      and goes to its section. Entries are at least 44 px tall on touch screens. Only style
      pages have contents: Home, the list pages and the calendar have no such sections.
  - _Anchors_ (owner decision, 2026-11-02). The section headings carry short ids, without a
    `-heading` suffix, so a link can point at them: `#in-gladoffice`, `#templates`,
    `#start-blank`, `#prompt`, `#similar` (each `aria-labelledby` names them); no id repeats on
    a page.
  - _Grouped by category_ (owner decisions, 2026-11-02). A style's templates always come in
    groups, whatever their count (`templateGroups`, `apps/styles-site/src/lib/template-groups.ts`):
    one per category with two or more templates in the style, each under an `h4` with the
    category's name (as the app's gallery names it) and its count. The groups come in a fixed
    category order, `CATEGORY_ORDER`, whatever their counts. The owner set the first twelve
    (2026-11-02): presentation, website, mobile-app, flyer, resume, invitation, infographic,
    poster, business-card, certificate, social-post, social-story. The rest follow, related ones
    together: other social and video formats (youtube-thumbnail, mobile-video, video, banner,
    quote, announcement, photo-collage, email), then print and office (doc, letterhead,
    newsletter, brochure, menu, card, calendar, planner, worksheet, whiteboard), then logo. A
    category not in the list comes after them, by id. A category with one template in the style
    has no group of its own: those templates make one last group, "Other"
    (`templateGroupOther`) with their count. A presentation or website group shows ten
    templates at most, any other group, Other too, five (`groupSize`; owner, 2026-11-02), in the
    app gallery's default order for the page's
    language (`rankByLanguage`, `packages/artboard/src/utils/lang.ts`): templates whose own
    language is the page's (its base subtag: zh-TW reads zh) first, then language-neutral ones
    (no language or `und`), then the rest, each tier in the catalogue's order (newest first,
    ties by file name; template-semantics.md, Creation time, Order). A group with more ends
    with a link "See all <n> <category> templates" (`seeAllTemplates`) to the app's gallery
    with the style and the category, `/?lang=<page lang>#/templates?category=<id>&style=<id>`
    (`encodeGalleryFilters`, shell.md, Gallery addresses), a plain link in the same tab; Other's
    says "See all <n> templates in this style" (`seeAllStyleTemplates`, n the style's count)
    and goes to the gallery with the style alone, `/?lang=<page lang>#/templates?style=<id>`.
    A style where no category has two templates shows them all as one list with no heading (no
    Other), by category and name. The thumbnails load lazily.
  - _Template cards_ (owner decision, 2026-10-31). Each card shows its thumbnail, its name in
    the page's language when it has one, and its category. The whole card is one link to the
    template's preview in the app, `/?lang=<page lang>#/templates/<id>` (title "Preview this
    template in GladOffice"); a small **Use** link on the card (title "Use this template in
    GladOffice"; owner decision, 2026-11-01) opens
    the template itself, `/new?template=<id>&lang=<page lang>` (shell.md, Deep links; same
    origin), the address of the preview bar's Use. The two links are siblings, never nested:
    the card link covers the card with a stretched `::after`, and Use sits above it. Both
    open in a new tab and say so to screen readers; Tab reaches the card, then its Use.
  - _Breadcrumb_ (owner decision, 2026-11-01). Above the name, a `nav` (`breadcrumb`, "Breadcrumb")
    with an ordered list: the family, the sub-category and the style's name
    (`aria-current="page"`), split by "›". The last item is for screen readers only: the
    style's name is the heading right under the trail, so it is not shown twice. The JSON-LD's `BreadcrumbList` says the same with
    the styles home first (Search engines).
    The trail sits above the name (a huge name's glyphs, set tighter than their line, never
    cover its links, which stay clickable at every width) and both its links read alike. Where
    the name stands on a picture or a coloured band (the poster, panels and collage
    compositions) the trail is on a small plate of the page's ground in its text colour, so it
    reads at 4.5:1 or more whatever is behind it (owner, 2026-11-02).
  - _Facts are filters_ (owner decision, 2026-10-31). The family, the sub-category, each era
    and each use the page names is a link to Home in the page's language with that filter
    in the address (`facetLink`: `/styles/?era=1920s`, `/zh/styles/?use=culture-arts`); a
    list (two uses) has one link per value. A family link goes to the family's page
    (`familyLink`, `/styles/c/painting`; Family page, owner decision 2026-11-02); a
    sub-category link goes to its page (`/styles/c/painting/oil`).
    The Family field (owner decision, 2026-11-01) names "family › sub-category", both links, for
    every place the style has in the taxonomy; each style has exactly one (stylepick.md,
    Taxonomy), so it names one pair.
  - _Defaults note._ Under the colours a short muted line says the fonts and colours above
    are the style's defaults and can be changed in the GladOffice editor (`defaultsNote`).
  - _Prompt_ (owner decisions, 2026-10-31). The style's prompt for an AI. By default exactly
    what the app's picker copies with Copy prompt (`stylePrompt` over `promptData`, purpose
    `user`, packages/stylepick/src/prompt; stylepick.md 8.1), made at build time in the
    page's own language with that language's data (English for each field not yet
    translated), followed by the full design guide (below). It is shown in a resizable
    `<textarea>` the reader may edit, readable without JavaScript (without the guide, which
    the island adds when it runs). The rest is a Svelte
    island (`StylePrompt.svelte`), its controls hidden until it runs:
    - _Copy prompt_ copies the text as it now stands, edits included (the Clipboard API,
      then "Copied"; where that fails the text is selected instead).
    - _Restore original prompt_ appears once the text differs from the prompt for the
      current choices and puts that prompt back.
    - _Language_: a select of all 21 `SITE_LANGS`, in site order, each named in its own
      language, initially the page's language. The box fetches the selected language's
      data bucket (`promptDataLang`: every site language has its own), each one once.
    - _Made for_: Any (the default, the style-only prompt above) or one of the prompt kinds
      (`PromptKind`: presentation, website, poster, document, social media post, card, video,
      picture, DESIGN.md, in that order after Any (DESIGN.md last: owner decision, 2026-11-13); video: stylepick.md 8.1, Video, owner
      decision 2026-11-13, its examples the templates of the video, mobile-video and
      social-story categories first, as a page kind's; DESIGN.md: stylepick.md 8.1, DESIGN.md, with a Download
      DESIGN.md button next to Copy prompt, owner decision 2026-11-11). A page kind
      gives the user prompt that kind's opening line and page plan (`stylePrompt` with
      `kind` and `plan: true`; stylepick.md 8.1), still
      without the template maker's CJK and picture-subject notes. Picture (owner decision, 2026-11-04) gives
      the single-paragraph image prompt of stylepick.md 8.1. Its Fonts source select,
      example-links checkbox and short-design-guide checkbox are hidden; their values do not
      affect a picture prompt.
      Language, Copy and Restore work as before. There are no picture examples or other
      new controls, text or styles. `promptKindPicture` is present in all 21 site
      dictionaries (Traditional Chinese generated). Acceptance (unit,
      `tests/prompt-picture.test.ts`): `Image comes before DESIGN.md and hides page controls while
composing, copying and restoring an image prompt`; `tests/i18n.test.ts`: `every site
language names the Image prompt choice`, `every site language names the Video prompt
choice` (`promptKindVideo`, translated by Sonnet, Traditional Chinese generated);
      `tests/prompt-video.test.ts`: `Made for Video composes the video prompt with the page
controls`.
    - _Include example links for the AI to study_ (owner decision, 2026-11-02): a checkbox,
      on by default (the page's own text has the links too). It ends the prompt with
      "Examples to study" (stylepick.md 8.1): one line telling an AI that can open web links
      to study them for the look and never copy their content (an AI without web access skips
      them), then at most seven absolute addresses on our own sites
      (`src/lib/prompt-examples.ts`): the style's live web page (its website hero's web
      export on the preview site, in the page's language, Live preview), its showcase
      pictures (picture site) and its templates' thumbnails (thumbnail site). For a kind, up
      to four previews of that kind's categories come first (a website: the live page before
      them); for Any, the pictures and the live page, then a mix of categories, one of each
      before a second. Only websites have a web page to study; other kinds are pictures.
      The label is translated by Sol with the guide (2026-11-03). Acceptance (`tests/prompt-examples.test.ts`): `lists a style's
live web page, pictures and previews, the chosen kind's first, within eight lines`,
      `lists no live web page for a style without a website hero`.
    - _Design guide_ (owner decisions, 2026-11-08, after a blind test where the full guide
      by default scored best; translated, owner decision 2026-11-08). Every page prompt
      ends, after the example links, with the full design guide (`DESIGN_GUIDE`,
      `packages/artboard/src/agent/design-guide.ts`; ai.md, Design rules) under the heading
      "Design guide", both in the prompt's language where translated, else in English
      (`stylePrompt` with `guide`; stylepick.md 8.1). The exported guide, rules and motion
      guide assume the user has not installed GladOffice: they name no GladOffice tool, CLI,
      MCP or check, and the guide opens without the product name (owner rule, 2026-12-02;
      `tests/prompt-guide-translations.test.ts`: `the exported guide, rules and motion guide
name no GladOffice tool, CLI, MCP or check`). The translations are
      `src/guides/<lang>.json` (`packages/stylepick/src/prompt/guide-source.ts`: the guide, the rules, their
      headings, the closing review request, and per item the hash of the English it was made from), one per language,
      each a dynamic import of its own; zh-TW is generated from zh (`tools/zh-tw.mjs`,
      git-ignored). A language without a file, or a text missing from it, gets the English
      text under its English heading. English stays the source; the in-app agent, the CLI and
      the MCP server keep the English guide and rules. Translation jobs and the merge are
      stylepick's (`tools/prompts/translate.ts`, stylepick.md 8.1, Style data translations);
      a translation whose English has changed since is stale and fails
      `tests/prompt-guide-translations.test.ts`, which names the command that lists what to
      retranslate; until it is retranslated, a stale text is taken out of its guide file, so
      the prompt gets the English text under the English heading (2026-11-09). The built prompts and the page's text leave it out (about
      20 KB a page); the island adds it when it runs (`withGuide`), and Copy and Restore use
      the prompt with it. The box's controls stay hidden until that prompt is in place (or
      its guide failed to load), so Copy never copies a prompt without its guide; an edit
      made to the text before then is kept, and Restore puts the prompt with the guide back
      (2026-11-10). Acceptance (unit, `tests/prompt-guide-arrival.test.ts`): `Copy appears
only once the prompt carries the guide, and an earlier edit is kept`. _Short design guide_, a checkbox after the example-links
      one, off by default: checked, the prompt ends with the short design rules
      (`DESIGN_RULES`, `packages/artboard/src/agent/design-rules.ts`, without its first line,
      which points the in-app agent to the full guide) under "Design rules" instead, both
      translated like the guide. All these texts are dynamic imports
      (`src/lib/prompt-guide.ts`), never in the page's initial script. The label
      (`promptShortGuide`) is translated with the guide (its hash in the guide file); until
      then a dictionary keeps "Short design guide (English)", which is what it gets. Either
      text ends with one closing sentence (`REVIEW_REQUEST`, `packages/stylepick/src/prompt/guide-source.ts`; owner
      decision, 2026-11-09; ai.md, Design review) that asks the receiving AI, once it has
      delivered, to render every page (or read its source when it cannot render), review the
      result against the user's words and the guide, write the one Review line and deliver the
      fixed version; translated with the guide (the guide file's `review`), else in English.
      Acceptance (unit, `tests/prompt-short-guide.test.ts`):
      `the prompt ends with the full design guide, or with the design rules when the short
guide is checked`, `either guide ends with the request to render, review and fix`.
      _Video motion guide_ (owner decision, 2026-11-18: every video uses the latest motion
      guide): with Made for Video, the prompt ends with the design guide (or the short rules)
      and then the video motion guide in its tool-neutral form (`VIDEO_MOTION_NEUTRAL`, no
      GladOffice op names, opening with How to make it and holding the recipes too, video.md 6; owner decision 2026-11-18;
      `packages/artboard/src/agent/video-motion-guide.ts`; stylepick.md 8.1, Video) under
      "Video motion guide"; the closing review request moves to the end of the motion guide,
      so it stays the prompt's last sentence. The motion guide is translated like the guide:
      its heading and text (`motionTitle`, `motion`, with the hash of the English,
      `VIDEO_MOTION_NEUTRAL_SOURCE`, whose `{arrowSrc}` and `{handSrc}` stand for the pointer
      pictures and are filled in when the prompt is made) in `src/guides/motion/<lang>.json`, a
      file of its own so a page that never asks for a video never loads it (zh-TW generated,
      git-ignored); a language without it gets the English under the English heading. Both
      are dynamic imports made only for Video. Acceptance (unit,
      `tests/prompt-video.test.ts`): `Made for Video ends with the design guide, then the
motion guide and the review request`; `tests/prompt-guide-translations.test.ts`: `the
motion guide follows the prompt language where translated, else English`; E2E
      (`e2e/styles-site/prompt-video.spec.ts`): `Made for Video ends the prompt with the
tool-neutral motion guide and the review request`.
    - _Remembered options_ (owner decision, 2026-11-09): the box remembers the reader's last
      Language, Made for, Fonts, example-links and short-guide choices in this browser
      (`localStorage['gladoffice.styles.promptOptions']`, read and written in try/catch, ignored when
      unreadable or holding unknown values) and opens every style page's prompt with them;
      untouched, a page starts as before (the page's language, Any, GladOffice fonts, links
      on, the full guide). An edit typed while a choice's prompt loads stays, and Restore gives that
      prompt. Acceptance (unit, `tests/prompt-options-memory.test.ts`): `the
prompt box opens with the options chosen last time`, `an edit typed while the remembered options
load stays`.
    - _Fonts_ (owner decision, 2026-11-02): a select beside Made for, "Link GladOffice fonts"
      (the default; the page's own text has it), "Link Google Fonts" or "Download font
      files". It adds the prompt's Fonts section (stylepick.md 8.1, Fonts) after Type, with
      each family's font site as an absolute address (`PROMPT_FONT_SITES`, `src/lib/data.ts`:
      `GLADOFFICE_FONTS_URL`, else `https://font0.gladoffice.com/,https://font1.gladoffice.com/`; the built prompts hold
      `{FONTS}` until `promptOf` puts each family's site in, `withFontSites`). The labels are translated by Sol (2026-11-03).
      Acceptance (`tests/style-extras.test.ts`): `a style page's prompt is
the picker's and its similar styles the picker's` (with the default Fonts section).
    - A new choice replaces the text, edits included. The island composes it in the browser
      from the style's prompt data, `/styles/prompt/<lang>/<NN>.json` (the stylepick brief
      buckets, `{ [styleId]: StylePromptData }`, 32 per language in all 21 languages, written by
      the build;
      fetched on the first change and cached), so pages carry one prompt, not 42.
    - _Note_ (owner decision, 2026-11-03): under the textarea a short muted line
      (`<p class="note prompt-note">`, the site's `.note` style; `promptNote`), in the
      page's language and without JavaScript: "After copying the prompt, paste it into any
      AI chat, app, or harness (coding tool/agent) to use it." The Chinese is the owner's
      own; the other languages are translated by Sol (2026-11-03). Acceptance:
      `the prompt note is in every language, the Chinese the owner's own` (unit,
      `tests/i18n.test.ts`) and `a style page's prompt box ends with the note in its
language` (build).
    - _Check_ (owner decision, 2026-11-28): a second muted line right after the note
      (`<p class="note prompt-check">`, `promptCheck`): "Check what AI makes from a prompt
      before you use it, including whether it infringes anyone's rights." The prompts are
      CC0-1.0 (NOTICE.md); the Licences & credits page says both (site-pages.md). Acceptance:
      `the prompt check line follows the note in every language` (unit, `tests/i18n.test.ts`).
    - _Size_ (owner decision, 2026-11-11): a small muted count among the actions, before
      Restore and Copy, of the text as it now stands, edits included, updated on every input:
      its size in KB (UTF-8 bytes / 1,024, one decimal) and an estimated number of tokens,
      `promptSize` ("12.4 KB · ≈ 3,100 tokens"), the numbers formatted in the page's
      language (`Intl.NumberFormat`); the tokens as counted below 100, to the nearest 10
      below 1,000, else to the nearest 100. Its tooltip, also read by screen readers
      (`promptSizeNote`), says the token count is an estimate and varies by AI model. No
      tokenizer ships (their vocabularies are megabytes): `estimateTokens`
      (`src/lib/prompt-size.ts`) splits the text into runs as a byte-pair tokenizer's
      pre-splitter does (a word of one script, digits, punctuation, line breaks) and charges
      each run a fixed cost plus a cost per character for its script (ASCII words, other
      Latin, Cyrillic and Greek words, Arabic and Hebrew, Indic scripts, Thai and its
      neighbours, Han, kana, Hangul), digits a token per three, and scales the sum by a
      factor for the prompt's language (scripts alone cannot tell that Polish or Czech words
      split into more pieces than English ones). The constants were fitted once, offline,
      against the `o200k_base` tokenizer on the site's own prompts (Any, with and without the
      guide, presentation and picture) in all 21 languages; on styles left out of the fit a
      prompt with the guide is within ±5 % of it in every language and a picture prompt (a few
      hundred tokens) within ±12 %. Older tokenizers count Thai, Hindi, Arabic and Hebrew up
      to three times higher, hence the note. Acceptance (unit, `tests/prompt-size.test.ts`): `estimates tokens per
script within the calibrated range`, `formats the size and the tokens in the page's
language`, `the count follows the text as it is edited`.
  - _Similar styles_ (More styles like this, the app picker's tooltip on a card's similar
    button; owner decision, 2026-11-01). Eight style cards (Home's card markup) linking to the styles the
    picker calls similar (`similar(id, n)`, packages/stylepick/src/picker/browse.ts: same
    sub-category, then same family, then the nearest temperament), computed at build time.
  - _Templates note._ Under the template cards a short muted line says each template is
    shown in its original language and colours, and that the GladOffice editor changes both
    (`templatesNote`).

### Browsing the styles

Owner decision, 2026-10-31: Home is a search and filter over every style, like the app's
style picker (editors/design-styles.md, Style picker), with the same filters and the same names for them.

- **Filters.** Family (the tabs), sub-category (under its family, Layout), era, region, use, complexity ("up to n") and
  mood (the eight temperament axes, −2…2 each, "at least n towards a pole"), matched as the
  picker matches them (`filterRows`, `apps/styles-site/src/lib/browse.ts`, after
  `packages/artboard/src/stylepicker/filter.ts`). Their options and names are the picker's
  own data, read at build time (`browseData`, `packages/stylepick/tools/picker/data.ts`:
  the taxonomy, regions as UN M49 sub-regions, the temperament poles); their labels are the
  picker's strings in the artboard dictionaries (Era, Region, Use, Complexity, Mood, Any,
  Filters, Clear filters, Up to {n}, No styles found). Nothing is copied into the site.
- **Search.** The search box filters the same list by the header search's matching
  (`matches`, `search-core.ts`, over `search-<lang>.json`, fetched on the first keystroke or
  when the address holds a query); hits come best first, without family headings.
- **Pages.** 48 styles to a page, in the default order (owner decision, 2026-11-09, replacing
  the 2026-11-02 order by templates alone, which filled the first pages with photography): the
  families take turns in the taxonomy's family order, one style each per round, a family that
  has run out skipped; within a family its sub-categories take turns the same way, in the
  taxonomy's order (owner decision, 2026-11-09, so a small sub-category such as Anime and
  manga is not pushed pages back by its family's busier ones); within a sub-category by the
  number of templates in the style, most first, ties by id, A to Z (`orderStyles`,
  `apps/styles-site/src/lib/order.ts`). It is fixed, with
  no randomness, and the same in every language. Home, the family pages and the sub-category
  pages list them so, the static (no-JS) pages as the browser; the list has no family headings
  (the families mix in this order). Acceptance (`tests/browse.test.ts`): `the default order
lets the families and their sub-categories take turns, each by number of templates, ties by
id A to Z`.
  A pager (Previous, page numbers, Next) under the list; changing a filter or the query goes
  back to page 1.
- **The address.** Every filter has its own query parameter, by stable id, never a label:
  `q`, `era`, `region`, `use`, `complexity`
  (1–5), `mood` (`boldness:2,luminance:-1`) and `page` (from 2); a family and a sub-category
  are their page's path (`/c/<family>?era=…`, `/c/<family>/<sub>?era=…`). With nothing else
  chosen, page n's address is the static page itself (`/page/<n>`, `/c/<family>/page/<n>`).
  An older address with `family=…` (and `sub=…`) in the query opens that family's (or
  sub-category's) page. Each change pushes a history entry, Back
  and Forward restore the state, and an address opened directly or shared opens with its
  filters selected (on a phone, with the filter panel open).
- **Index.** The browser reads `browse-<lang>.json` (one row per style in the static order:
  id, name, family and sub-category, eras, region groups, uses, complexity, temperament,
  still-life picture and the card's two colour sets), fetched when the browser starts, and
  `search-<lang>.json` only for a query. The option names travel with the page.
- **The first cards load at once** (Alpha LCP check, 2026-12-21): a list page's thumbnails
  load lazily except its first four static cards, a phone's first two rows and a wide
  screen's first row, which load eagerly with `fetchpriority="high"`: one of them is the
  page's largest paint, and a lazy picture is only requested after layout, about 2 s late
  on Lighthouse's mobile preset. Acceptance: `a list page loads its first four card pictures
at once with high priority and the rest lazily`.
- **Without JavaScript** (and for search engines): the same list as static pages, `/`,
  `/page/2` … `/page/<last>` in every language, each with its own title and description
  ("page n of m"), a self-canonical link, `hreflang` alternates of the same page number and
  `rel="prev"`/`rel="next"`; together they link every style page. The page has the browser's
  layout (Layout) without the search box, the filter panel and the chevrons; the family tabs
  link Home with their filter, as with JavaScript.
- **Layout** (owner decision, 2026-10-31). Wider than 900 px the browser is two columns:
  a sidebar of 260 to 300 px on the left and the results filling the rest, the style cards
  in as many columns as fit (about 220 px each: four at 1,440 px, six at 1,920 px). The
  sidebar holds the families as a vertical list with their counts (the tabs of a narrow
  screen), then the filters stacked: era, region, use, complexity, the mood sliders and
  Clear filters. The family list is an accordion (owner decision, 2026-11-01): choosing a
  family filters to it and opens its sub-categories under it (another family closes again
  unless the visitor opened it with its chevron, below), each a link with its count of styles, indented on a quiet rule; choosing one opens
  its page (Sub-category page). One item is highlighted, the current one: the family while no
  sub-category is chosen (`aria-current="true"`), else the sub-category
  (`aria-current="page"`), its family then marked open (bold, unfilled). Each family also has
  its own show/hide control (owner decision, 2026-11-01): a chevron button at the row's
  trailing edge, after the count, that only opens or closes the family's list (pointing down
  when closed, up when open), without choosing it, so the address and the list of styles stay
  as they are. Several families may be open at once. The chosen family opens by default;
  choosing a family by its name opens it again if the visitor had closed it. The visitor's own
  choices (opened, or the chosen one closed) hold for the browser tab, across Home and the
  sub-category pages (`sessionStorage['gladoffice-styles-open']`, read and written in
  try/catch; `isOpen`, `toggleOpen` and `chooseOpen`, `browse.ts`). The control is a
  `<button>` with `aria-expanded`, `aria-controls` (the open list's id) and a name that says
  what it does ("Show the sub-categories of Painting", "Hide …"); "All styles" has none and
  keeps its count in line with the others. The chevron is small and quiet, with a visible
  focus ring and a hover ground; on a touch screen the rows and the button are 44 px high and
  the button 44 px wide; its turn is not animated under reduced motion. It belongs to the
  sidebar: a phone keeps its row of chips for the chosen family, and without JavaScript the
  static page shows the chosen family's links as before. Nothing is above it in its column
  (a page's heading heads the results column): it starts under the top bar and sticks there
  while the results scroll, so at any scroll its foot is in the window, and it scrolls on its
  own when taller than the window. The search
  box and the result count head the results column, beside the filters they combine with.
  The browser is drawn on the server in this final layout (owner bug, 2026-11-02: the static
  list used to show first, the sidebar appearing once the index had loaded): the sidebar
  from the page's own counts, and the page's static list and pager as the results while the
  view is the page's own, so the first paint is the final layout and the browser's start
  moves nothing (no layout shift); it draws the results itself for any other view. Until the
  island runs, the filter panel and the Filters button are `inert`: they look the same, but
  take no choice that would be lost (`tests/browse-start.test.ts`: `the filters take no input
until the browser runs`). The top bar's theme switch is shown before the first paint for
  the same reason as the layout.
  Until Inter arrives the text is drawn in the visitor's own Arial (Liberation Sans or Arimo on
  Linux) scaled to Inter's widths and line (`font-fallback.css`: `size-adjust`,
  `ascent-override`), so names wrap as they will in Inter and nothing is fetched for it; the
  scripts Inter does not cover, and a device with none of the three (Android), start in the
  system's font as before.
  The families moved into the sidebar because, as a row of tabs, eleven families overflow
  even a wide results column, and as a list they sit right above the sub-category they
  narrow.
- **Phone width** (900 px and narrower). One column: the search box with the Filters
  button, the families as a row of tabs that scrolls sideways, under it, with a family chosen,
  its sub-categories as a second row of chips with their counts that scrolls sideways
  (tap targets at least 44 px high; the current tab and chip scrolled into view), the filter panel folded
  behind the Filters button (with the number of active filters), then the results; 16 px
  gutters and no horizontal scroll from 320 px.

### Favourites

Owner decision, 2026-11-03: the visitor's favourite styles are one list for the app and the
style site, which share an origin in production (`gladoffice.com/`,
`gladoffice.com/styles/`): `localStorage['gladoffice.styles.favourites']`, a JSON array of
style ids, newest first (`@gladoffice/ui/style-favourites`; editors.md, Favourites shared with
the style site). A style favourited in the app's gallery is one here and the other way round.

- **Stars.** Every style card (Home, its pages, the family and sub-category pages, the
  browser's own results, More styles like this) has a star toggle (the app's own: outline when not a favourite, filled when one; owner,
  2026-11-03) at its picture's top
  corner, and the style page has one beside its name, whose room is kept from the first paint
  (the page's script shows the star later, and one name in five would wrap to another line on a
  phone). The star has no round background (owner,
  2026-11-13): it keeps the theme's colours (the text colour as an outline when not a
  favourite, the accent fill when one) and draws its own dark edge and light halo
  (`--on-picture-edge`, `--on-picture-halo`) so it reads on any picture, light, dark or busy;
  every star toggle on the site, the one beside the style page's name included, draws that
  same edge and halo from one shared rule, so a star on a ground of its own colour stays
  visible (owner, 2026-11-17);
  its hit target stays 38 px (44 px on a coarse pointer): a `<button>` with `aria-pressed` and the
  name "Add to favourites" / "Remove from favourites" (`favouriteAdd`, `favouriteRemove`, the
  style's name in it), filled when the style is a favourite. It sits beside the card's link,
  never inside it. The buttons are in the static HTML with `hidden` and shown by the site's
  script (`lib/stars.ts`, one delegated click handler for the page), so without JavaScript
  there is no star.
- **Favourites in the sidebar.** Above the families (and "All styles") a **Favourites** entry
  with a star and the number of favourites links the Favourites page; it is current there
  (`aria-current="true"`). On a phone it is the first tab of the row.
- **The list.** The Favourites page lists the favourite styles from the browse index, newest
  first, 48 to a page, with the search and the filters narrowing it in place
  (`/styles/favourites?era=…`); a family or sub-category opens that page. With no favourites
  it says `favouritesEmpty`. A style taken out of the favourites leaves the list at once.
- **Live.** A change in one tab shows in every other open tab of the origin (the `storage`
  event), and on the page in every star and the sidebar count at once.

### Each style page wears its own style

At build time each style's own design (stylepick's prompt data: the style's light and dark
role colours, its heading and body fonts, its corner radius, outline and shadow, its line
kind; stylepick.md 8.1, 5.10) becomes CSS variables on that page (`--s-ground`, `--s-surface`,
`--s-text`, `--s-muted`, `--s-primary`, `--s-accent`, `--s-accent2`, `--s-line`,
`--s-font-display`, `--s-font-body`, `--s-radius`, `--s-border`, `--s-shadow`). All site CSS
is written against these variables, with `tokens.css` as the fallback; no component has a
raw colour. The light set applies in light mode and the dark set in dark mode (the system's,
or the choice saved in this origin's `localStorage['gladoffice.ui.theme']` by the page's toggle).
Text colours are checked at build time against their grounds (4.5:1 for text, 3:1 for large
text and accents) and nudged toward the text end until they pass.

Until a style's fonts arrive its text is drawn in the visitor's own Arial (Times New Roman for a
serif family, Courier New for a monospaced one; the Liberation or Arimo family of the same widths
on Linux) scaled to the family's widths and line, so the top's lines wrap as they will and the
page does not move. The build measures each family at the weights styles use, its capitals on
their own (`scaled-fallback.ts`), and writes the scaled faces into the family's `f/<slug>.css`; nothing is
fetched for them. As on Home, other scripts and a device with none of these fonts (Android) start
in the system's font.

**Compositions.** Navigation, search and the template list keep the same places and
behaviour on every page; the top of the page (title, description, pictures and preview)
takes one of ten compositions, chosen from the style's family and temperament
(`variantOf`, `apps/styles-site/src/lib/variant.ts`):

| Variant     | Families (taxonomy top level)              | What it is                                                                                    |
| ----------- | ------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `gallery`   | art movements, painting                    | A gallery wall: the pictures hung large in the style's frame, the name as a wall label        |
| `editorial` | literature and mood                        | A book spread: a narrow measure with a drop cap, the pictures as plates with captions         |
| `poster`    | printmaking                                | A print: the name huge over the landscape, overprinted in the accent                          |
| `contact`   | photography                                | A contact sheet: the landscape full-bleed under the name, the other frames as a strip         |
| `panels`    | animation, comics and games                | Comic panels: thick outlines, offset shadows, the name in a caption box                       |
| `specimen`  | graphic design, architecture and interiors | A type specimen: the heading face at display size, the colours as a labelled specimen table   |
| `screen`    | digital and internet                       | A dense screen: a tight grid of panels, data labels, the preview as the main window           |
| `collage`   | aesthetics and subcultures                 | A zine collage: pictures cut and rotated like stickers, the name torn across                  |
| `notebook`  | drawing, crafts and folk                   | A field notebook: pictures taped on, the style's drawn line as rules, handwritten-scale notes |
| `folio`     | professions                                | A folio: a calm split with labelled fields, like a brief                                      |

A style whose temperament is loud (high energy, boldness or intensity) takes the louder
arrangement of its variant (bigger type, pictures overlapping); a quiet one the calmer.
Light depth (soft short shadows, tape) only where the style's shapes have shadows.

### Today's style

Owner decisions, 2026-11-01. Every day Home takes on the style of the day's occasion: the
primary website template of the occasion (template-semantics.md, Occasions,
`packages/templates/occasions/primaries.json`) lends the whole page its colours, fonts, line
weights, corner radii, buttons, link styling and its own picture. There are no pages per
occasion and no occasion descriptions; the calendar page (below) lists the occasions by date.

- **The theme of a template** (`todayTheme`, `apps/styles-site/src/lib/today-theme.ts`), made
  at build time from the template's own JSON, its first style's design (stylepick prompt
  data, as a style page's) filling what the template does not say:
  - _colours_: the template's light and dark sets, `doc.colorScheme` or the scheme the
    engine reads from its colours (`schemeOf`, stylepick.md 5.10), the sets the live
    preview shows, then calmed for a whole page (`calm`, `apps/styles-site/src/lib/readable.ts`;
    owner report 2026-11-10: a template's saturated band or block colour, used as the site's
    ground or surface, left text at 1.1-2.4:1 and the page loud). A template paints such a
    colour on a band; the site would paint it on the whole page and the top bar, so:
    - _grounds are calm_: the ground and the surface keep their hue but become near-neutral
      tints of the mode's lightness (light: ground OKLCH L 0.93-0.99, surface no more than
      0.06 darker; dark: ground L 0.17-0.26, surface up to 0.08 lighter; chroma at most 0.035);
    - _the template's colour stays as the accent_: when the primary (or accent) is much
      greyer than the set's most saturated colour (under half its chroma, which is at least
      0.06), that colour becomes the primary (the accent then follows it), so a red band
      still reads as the occasion's red, in links, buttons, the top bar's rule and focus rings;
    - _text has the mode's polarity_: text dark (L at most 0.35) on light grounds and light (L
      at least 0.9) on dark ones, muted at most 0.5 or at least 0.75, both nearly grey (chroma
      at most 0.06 and 0.08); lines a quiet step from the ground (L 0.1-0.3 away, chroma at
      most 0.08);
    - _every pair is readable_ (WCAG AA): text and muted 4.5:1 on the ground and the surface;
      primary and accent 4.5:1 on the ground (links are body text, and buttons put the
      ground's colour on them) and 3:1 on the surface; the second accent 3:1 on the ground.
      A colour already in range keeps its exact value. Style pages keep `readable` (text and
      muted 4.5:1 on ground and surface, primary and accent 3:1 on the ground): their palettes
      are designed for a page;
  - _fonts_: the heading face is the family and weight most used (by characters) by its
    title, heading, brand, stat and quote texts, the body face that of every other text; a
    family the font site does not host falls back to the style's face, then to the system's;
  - _line weight_: the median stroke of its lines and dividers, else of its outlined cards,
    else the style's (1 to 4 px);
  - _corner radii_: the median radius of its cards (`rect` 0 or its `radius`, `rounded-rect`
    12 % of the shorter side, `pill` round) and of its buttons (the plate of a linked group
    with a `cta` or `button` text), capped at 28 px; a pill button is round;
  - _shape language_: the nearest of stylepick's nine (`packages/stylepick/data/shapes.json`,
    `SHAPE_CSS`: sharp, soft, pill, ink, brutal, paper, sketchy, pixel, glass) by card radius,
    button radius, border width and shadow (none, soft, hard offset); drawn strokes
    (`strokeKind` hand-drawn, chalk, brush) make it sketchy, stitched or cut ones (stitch,
    sashiko, woodcut, cotton-cord) paper, a pixel face pixel, translucent cards glass. The
    shape language gives what the measures do not: shadows, borders and the link style.
    Soft and pill draw no borders (transparent), but the calendar's day card, a sheet on the
    page's own ground, keeps a hairline edge on all four sides (`--today-sheet-border`).
  - _link style_ per shape language: sharp and paper a thin underline, soft and pill none until
    hover, ink a thick underline, brutal a bold underline and a highlight on hover, sketchy a
    wavy underline, pixel a dotted one, glass a faint one that firms on hover.
  - No picture and no ornaments: the template's own pictures stay in the template.
  - _hand fixes_: `apps/styles-site/today-overrides.json`, `{ "<occasion id>": { "template"?,
"shape"?, "display"?, "body"? ("Family 700"), "radius"?, "control"?, "line"? } }`, applied
    over the derived theme.
- **Which occasion is today** (`todayOf`, `apps/styles-site/src/lib/today.mjs`), for the
  visitor's local date (the browser's calendar day, not UTC): a movable occasion on that date
  wins over the day's default fixed-date occasion; of two movable ones the earlier in `MOVABLE_ORDER`
  (major feasts first: Easter, Eid al-Fitr, Eid al-Adha, Chinese New Year, Diwali, …), then
  the vocabulary's order. Where an occasion falls on two dates in a year for two traditions,
  the site (Home and the calendar) uses only the first, the most international
  (`FIRST_DATE_ONLY`: Western Easter, the United States' Thanksgiving, Mother's Day on the
  second Sunday of May (not the United Kingdom's Mothering Sunday), and Vesak, whose
  data has one date a year, the United Nations'); occasions that truly come twice in a Gregorian year (Ramadan, the
  Eids) keep both. A year without movable dates has only the fixed-date occasions. An
  occasion without a primary website, or with a theme that cannot be made, leaves the day in
  the default look.
- **Movable dates, 1901-2100** come from one adapter (`movableDates`): the calendar tables
  of `packages/templates/occasions/calendars/` (template-semantics.md, Occasions, Movable
  dates), decoded at build time, for every movable occasion; a year without a date in them
  (before an occasion's first year, or a year left out as not reliable) has no date, and
  `occasions.json`'s `dates` are used only for an occasion the tables lack.
- **Delivery, without a flash** (owner decision, 2026-11-01: a small head, one small sheet
  per theme). Each occasion's theme is its own stylesheet, `/styles/t/<hash>/<id>.css`, and
  the first fixed-date occasion of each day also has `/styles/t/<hash>/<MMDD>.css`.
  The other fixed-date occasions are selectable by id in the calendar
  (`choosing a regional occasion opens its theme while the shared date uses its default`,
  `apps/styles-site/tests/today.test.ts`). The folder is
  named by the sheets' content and `/styles/t/*` is cached as immutable. Each sheet
  (`themeSheet`) imports the two
  faces' `/styles/f/<font>.css` (`font-display: swap`, from the font site), sets the theme's
  `--s-*` variables (light and dark sets, as a style page's `styleVars`), the shape
  language's `--today-*` variables, and for the occasion menu `--today-id`, `--today-template`,
  `--today-name-<lang>` in every site language and the template's first style
  (`--today-style`, `--today-style-name-<lang>`). Each sheet is about
  1.6 KB (0.8 KB compressed). Every page but a style page inlines one small script in
  `<head>` (`todayHead`, the same on every page, under 4 KB, 1.7 KB compressed): the sheets'
  folder and the movable occasions of the build's year and the next (`{ year: { MMDD: id } }`),
  and the code that picks the sheet (`pickToday`, The visitor's choice, below), sets
  `data-today` on `<html>` and puts the sheet's `<link>` in the head before the body is
  parsed, so the first frame already wears the theme: where the browser supports
  `blocking="render"` (Chromium) a created `<link blocking="render">` is appended, with no
  `document.write`; elsewhere (Firefox, Safari) a created `<link>` blocks nothing and the page
  would flash the default look, so the script still writes a parser-inserted `<link>` with
  `document.write` there (owner decision delegated, 2026-11-12; checked with `Home wears
today's style before the first paint` in Chromium and Firefox). Acceptance: `the head script
is small and adds the render-blocking theme stylesheet before the body`
  (`apps/styles-site/tests/today.test.ts`). It leaves what it picked in `window.gladofficeToday` (the folder, the
  sheet, whether it was chosen and from which day, today's sheet and today's date) for the
  islands (`lib/occasion.svelte.ts`), which read the occasion's names and template from the
  sheets' text, set `data-today` to the occasion's id, swap sheets in place (the new sheet is
  added and the old removed once it has loaded) and, when no sheet answers (an unknown
  occasion, a day without a theme), take `data-today` away so the page keeps the default
  look. Without JavaScript none of it happens: the default look, and no occasion status or
  menu. `?today=YYYY-MM-DD` picks another day as "today", for checking; it is harmless and
  left in. The site is rebuilt with every deploy; a build left a year and more old shows only
  the fixed-date occasions until the next.
- **The visitor's choice** (owner decisions, 2026-11-01): one choice for the whole site, in
  `localStorage['gladoffice.styles.occasion']`: absent, today's template (the day's occasion,
  above); `none`, the default look; `<occasion id>|<YYYY-MM-DD>`, an occasion chosen and the
  calendar day it was chosen from (the day is left empty when the choice came from an
  address). Choosing today's own occasion in the calendar is going back to today's template: the
  stored choice is cleared and "Back to today's template" is not offered; a stored choice of
  today's own occasion also reads as today's template (owner report, 2026-11-09). The head script reads `?occasion=<id>` (or `?occasion=none`) first, shows it and
  stores it, so a shared address keeps working and the choice then follows the visitor; then
  the stored choice; then today. Storage is read and written in try/catch: where it is
  refused the page shows today's template (or the address's). A choice made in the menu or the
  calendar takes `?occasion=` out of the address, so a reload keeps the new choice. Every page
  wears the choice (Home and its further pages, the calendar, 404) except a style page, which
  wears its own style (Each style page wears its own style) and carries none of it: no head
  script, no sheet, no menu (decided so that a style page shows the style it is about).
- **The occasion menu** (`OccasionMenu.svelte`): on Home (each page, and the sub-category
  pages) to the right of the search box, a status line and a calendar icon. The top bar has
  none, on any page (owner decision, 2026-11-02; the calendar's day card offers the same). The
  status: "Using today's template “<occasion>”"
  (`occasionUsingToday`), "Using the “<occasion>” template" (`occasionUsing`) for a chosen one,
  nothing in the default look. The search box is the primary control and keeps at least
  240 px (a phone's row, narrower than 520 px, shares its room with the Filters button and the
  icon); the status takes the room left, on one line cut with an ellipsis, and by the search
  row's width (a container query, not the window's): only the occasion's name
  (`occasionShort`) at 860 px and narrower, the icon alone at 420 px and narrower (the status
  then the menu's first line). The
  status and the icon together are one link to the calendar (owner decisions, 2026-11-01;
  in the default look the icon alone), named by its text and
  "Occasion templates — open the calendar" (`occasionOpenCalendar`, also its tooltip), with
  `aria-haspopup` and `aria-expanded`: a click, a tap or Enter goes to the calendar; its menu
  opens on mouse hover and on keyboard focus (so a touch screen, which has no hover, simply
  goes to the calendar, whose day card has every action), ArrowDown and ArrowUp move into it,
  and it closes on Escape (focus stays on the link), a click outside or when focus leaves it;
  the arrow keys, Home and End move between its items, each a link or a button with a pointer
  cursor, at least 44 px high on a touch screen, with a visible focus ring; it opens over the
  page (no layout shift), and without motion when the reader asks for reduced motion. The
  icon is a calendar (`currentColor`, the top bar icons' 1.6 stroke), also before the menu's
  calendar item. The items, those that apply, in three groups split by quiet rules
  (`OccasionActions.svelte`, shared with the calendar's day card):
  - _change the template_: "Use the default look (no occasion)" (`occasionUseNone`), when a
    template is shown; "Back to today's template “<occasion>”" (`occasionBackToToday`), when
    the default look or another occasion is shown and today has a template; "Calendar: choose
    another occasion's template" (`occasionCalendar`), to the calendar (not on the calendar
    itself);
  - _open it in GladOffice_, when a template is shown, one row (owner decision, 2026-11-02):
    the GladOffice mark (the top bar logo's ring and smile, `aria-hidden`) and "“<occasion>”
    website template in GladOffice:" (`occasionTemplateIn`), then two compact buttons,
    "Preview" (`occasionPreviewShort`, to `/?lang=<lang>#/templates/<id>`) and the filled "Use"
    (`useShort`, to `/new?template=<id>&lang=<lang>`, the primary action), opening in a new
    tab as the template cards' links do; each button is named in full, also its tooltip:
    "Preview the “<occasion>” website template in GladOffice" (`occasionPreviewNamed`), "Use
    the “<occasion>” website template in GladOffice" (`occasionUseNamed`), with "(opens in a
    new tab)". In the menu both are menu items in a `role="none"` row whose label is hidden
    from screen readers (the names say it); the row wraps, the label above the buttons, where
    it does not fit;
  - _its style_ (owner request, 2026-11-01): "Style of this template: <style>"
    (`occasionStyle`, the style's name in the page language) to the style page of the
    template's first style, when that style has a page; the theme sheet carries the style's id
    and names (`--today-style`, `--today-style-name-<lang>`).
    The menu's first line, when the status is not shown beside the icon (and in the default
    look), says what is in use (the status, or `occasionNoneInUse`).
- **The whole page wears it.** All site CSS already reads the `--s-*` variables (Each style
  page wears its own style); under `[data-today]` the top bar wears the theme as a style
  page's does, headings take the display face, the family tabs, search box, filter panel,
  buttons, pager and cards take the shape language's radius, border and shadow, links its
  link style. Style cards keep their own styles' colours. Form fields (the search boxes, the
  filter and calendar selects) keep the site's neutral surface and text in light and dark and
  take the theme only on their border and focus ring, so a bright theme (Halloween's orange)
  never becomes a field's background (owner decision, 2026-11-01).

#### The calendar

`/styles/calendar` in every site language, one static page (no page per month): without
JavaScript a short note (`calendarNoScript`) in the default look, and no day card (a static
card could only show the build's day). With JavaScript a Svelte island (`Calendar.svelte`)
fills the page's full width (owner decisions, 2026-11-01): the month on the left, the **day
card** on the right, which stays in view (sticky under the top bar) while the month scrolls;
under 900 px the card sits above the month. 320 px is required, 280 px best effort
(quality.md). The page's heading (`calendarTitle`) is for screen readers and search engines
only (owner decision, 2026-11-02): it takes no room, and the month and its card start right
under the top bar. Wider than 900 px the card is sticky where it starts, so at any scroll its
foot is in the window, and compact (a short thumbnail, the other calendars in two columns,
the day's first few other occasions) so that it needs no scrolling of its own in a window
700 px high or more. The island draws the month and the card once the theme and the dates are in,
all at once, in a page at least the window's height (the footer below the fold), so nothing
in view moves.

- **The month**: weekday heads and month names from `Intl.DateTimeFormat` in the page
  language, the week starting on Monday in every language (owner decision, 2026-11-01),
  and its header (owner decisions, 2026-11-02): previous month, the month's title ("November
  2026", in the language's own order from `formatToParts`, in the theme's face), next month,
  then **This month** (`calendarThisMonth`) to the right of next (owner decision, 2026-11-02;
  it was first), which only moves the month to today's and never changes the template; the
  whole row mirrored in a right-to-left language. The title's month and
  its year are each the shared Select, its trigger transparent over its text (named `calendarMonth`,
  `calendarYear`; the year 1901-2100, opening on the year shown), with a pointer cursor, a
  small caret, a dotted underline on hover and a focus ring; the title also is announced when
  it changes. Where the month is narrower than 520 px, This month takes a line of its own
  under the others, at its end.
  Each day lists every occasion on it that has a template: the fixed-date occasions every year
  and every date of the movable ones (`FIRST_DATE_ONLY` keeps one Easter, one Thanksgiving and one Mother's Day),
  each a button (title `calendarShow`). Pressing one makes it the site-wide choice with that
  day's date (The visitor's choice) and applies its theme to the page in place; the month
  shown is kept in the address as `?month=YYYY-MM`. The weekday heads are centred over their
  columns; today's cell is outlined.
- **The day card** (`.day-card`, `aria-label` `dayCard`), a desk calendar's sheet: a bound top
  edge, then, top to bottom:
  1. the template in use: "Template in use:" (`occasionInUse`) and the occasion's name, with
     the change actions that apply to their right in the same row, quiet text buttons (owner
     decision, 2026-11-02): "Use the default look (no occasion)" and "Back to today's template
     “<occasion>”" (only when today's template is not the one in use); where the card is too
     narrow for both, the actions take a line above "Template in use" (`flex-wrap:
wrap-reverse`). The occasion's name in the
     theme's display face and the template's thumbnail, a short band of the website's top
     (the site's own, as on the template cards, at the address the calendar data gives, `tb`;
     none when it has not been rendered); in the default look `occasionNoneInUse` instead, and no picture,
     with "Back to today's template “<occasion>”" (the one filled button) under it, before the
     date;
  2. the card's day: today for today's template and in the default look; for a chosen
     occasion the day it was chosen from, or, when the choice came from an address without
     one, the occasion's first date in the current year. The Gregorian date large (the day's
     number alone, the weekday, the month and year, `Intl.DateTimeFormat` in the page language),
     then small labelled rows in two columns, each its label over its date: the Chinese
     lunisolar date (`dayChinese`; `dayLunar` or
     `dayLunarLeap`, Chinese numerals in Chinese, the eleventh and twelfth months named dong and
     la; from the
     HKO-verified table), the solar term when the day is one (`daySolarTerm`, the term's name
     `term<Pinyin>`; from the solar-term table), the Umm al-Qura date only within 1937-2077
     (`dayIslamic`; from the official table, its month named by `Intl`), the Hebrew, Persian
     (Solar Hijri) and Indian national (Saka) dates from the browser's `Intl` (no data
     shipped; `dayHebrew`, `dayPersian`, `dayIndian`; the era left out, the label says it;
     the month always by name: where a language numbers it, as Chinese, Japanese and Korean
     do for these calendars (year 5787, month 02, day 20), the English month name takes its
     place, with the year and day words of the language around it: Heshvan),
     and in Japanese the Japanese era year (`dayJapanese`, Reiwa 8). The tables come with the
     calendar's data (below);
  3. the other occasions with templates on that day (`dayAlso`; `dayOn` in the default look,
     without today's, which "Back to today's template" offers), each a small button that makes
     it the site-wide choice with that day; the first three, then "+n" (named `dayShowAll`),
     which shows the rest;
  4. the same items as the occasion menu but the calendar link (`OccasionActions.svelte`), in
     the card's order: the template's row (Preview, the filled Use); then
     "Style of this template: <style>" (a link); then, quiet, those that apply: "Show this
     occasion's month" (`occasionShowMonth`, only when the month shown is not the card's day's;
     it moves the month there). The default look and Back to today are in item 1.
- **Data.** The movable dates for the whole range and the conversion tables are fetched on the
  calendar only, from `/styles/t/calendar-<lang>-<hash>.json` (`calendarData`: per occasion
  one entry per year, `"MMDD"` or `"MMDD,MMDD"`; the occasions with their names in the language
  and fixed dates; `tb`, the template thumbnails' address; `c`, the Chinese lunisolar, Umm
  al-Qura and solar-term tables of `packages/templates/occasions/calendars/` without their
  notes, read by their decoders; about 75 KB, 13 KB compressed), never on Home.

### Live preview

At the top of every style page, a website made in the style plays live: one website
template that lists the style, exported by the app's own web exporter (both colour schemes,
stylepick.md 5.10) into `<previews>/<lang>/<template-id>.html` (`<previews>` is the preview
site, or `/preview/` locally), shown in a scrolling, sandboxed iframe
(`sandbox="allow-scripts"`, lazy) whose accessible title names the template; there is no
caption under it (owner decision, 2026-10-31). Its pictures load from the picture sites and its fonts
from the font site; the export's own copies are not kept. The template is the website that
lists the style earliest in its `styles` (then the most specific, then by id), one not
already shown by another style when there is one (`pickHeroes`,
`apps/styles-site/src/lib/select.mjs`). A style with no website template yet shows a larger
render of its first poster, flyer, deck… template instead, and its showcase pictures. (`gig-poster`
was poster-only until the owner lifted that rule on 2026-10-28; it shows a website like any style.) The build reads the catalogue, so
a new website template is picked up by the next build with no code change.

**Languages of the preview** (owner decision, 2026-10-31). The website is exported once per
language the template has: its own text (the catalogue's `lang`), and every translation
the catalogue lists among `en`, `fr`, `zh`, `zh-TW`, `es`, `ja`, `ko` (`templateLanguages`,
template-semantics.md, Languages of a template; zh-TW generated from zh). A translation is
applied exactly as the app applies it when it opens the template in that interface
language (`readerTranslation` and `applyTranslation`, packages/templates/scripts: texts,
fonts and sizes, zh-TW's own sizes included). The page shows its own language when the
template has it, else the template's own text (`defaultPreviewLang`,
`apps/styles-site/src/lib/preview.mjs`): what Use opens, since the app loads a template in its
interface language when the template has it, else in its own (shell.md, Deep links), and the
rule of the app's own template preview (shell.md, Home › Templates › Preview language)
(owner decision, 2026-12-17; it was English first, while Use opened the template's own
text). The iframe's `src` is that default, so a page read without JavaScript shows it.

**The preview bar.** Above the frame a bar names the template, "Website template: {name}"
(`websiteTemplateName`, one localized string with a placeholder; the colon as each language
writes it: a no-break space before it and a space after in French, the full-width "："
with no spaces in Chinese and Japanese, ": " elsewhere; owner decision, 2026-11-01), and holds, from left to right
after the name, the language picker, a full-screen button, a colour-scheme button and
**Use**. The controls are icons (owner decision, 2026-10-31): the picker shows only the
translate icon (a CJK glyph beside an A) of the main top bar's language button, the full-screen button only its
icon, each with its words as tooltip (`title`) and accessible name; Use is the one word,
"Use this website template in GladOffice" its tooltip and accessible name (owner decision,
2026-11-01). The name truncates and the controls
stay, from 320 px wide. The buttons and the picker are added by the page's script, so a
page read without JavaScript shows only the name and Use; with it their room is kept from the
first paint, so the bar does not grow to a second row on a phone when they show (E2E: `a style
page's top does not move when the style's fonts arrive after the first paint`).

- _Colour scheme._ The export draws its own scheme toggle; the copy in `preview/` hides it,
  and the bar's button switches the preview between its light and dark schemes instead. The
  preview starts in the page's scheme (the reader's choice or the system's). The frame is
  sandboxed without `allow-same-origin`, so the page tells it the scheme by `postMessage`
  (`{ type: 'gladoffice-scheme', scheme: 'light' | 'dark' }`), when the frame loads and on
  every press; a small listener that the build adds to each copied preview (`withPreviewBar`,
  `apps/styles-site/src/lib/preview.mjs`) sets the export's own `data-theme` from messages
  sent by its parent. The renders in `.cache/` stay as exported, so `build.mjs --no-render`
  is enough to change it. The button shows the scheme the preview is in (a sun or a moon),
  says what a press does and carries `aria-pressed` (pressed: dark).
- _Language._ The translate icon after the name, a `<button>` (`aria-haspopup="menu"`,
  `aria-expanded`, named `previewLanguage`), opens a menu of the languages the preview exists
  in, each named in its own language and script (`lang` on each item, `menuitemradio`), the
  shown one checked. As the occasion menu (owner request, 2026-11-02) it opens on mouse hover
  (closing a moment after the pointer leaves, so the pointer can move into it), on keyboard
  focus and on Enter, Space or ArrowDown (into it, on the language shown), and a tap toggles
  it; the arrow keys, Home and End move between the languages; Escape closes it and gives the
  focus back to the button, as do a click outside and the focus leaving it. Choosing one loads that language's copy into the frame; the frame keeps the
  scheme the bar shows (the page sends it again when the frame loads). It is hidden
  without JavaScript and when the template has one language only. On a narrow bar the name
  truncates first. Use follows the choice: a
  translation opens the app in that language (`lang=<choice>`, so the app applies the same
  translation); the template's own text keeps the page-language link.
- _Full screen._ The button, "Full screen (resizable)" (owner request, 2026-11-09), puts the
  whole frame, bar and preview, into full screen (the Fullscreen API on the frame). In full
  screen the button's tooltip and name read "Exit full screen" and its icon turns inward, and
  leaving by Esc updates it too. Where the browser
  has no Fullscreen API for elements (Safari on iPhone) the button stays hidden.
  _Resizable_ (owner request, 2026-11-09; as the website Present window, editors.md,
  Present): under the bar the preview sits in a window that starts as large as the room
  allows (16 px kept on each side), centred, its right border, bottom border and their
  corner drawn as grips (the style's muted colour, its accent under the pointer, dragged or
  focused) with the `ew-resize`, `ns-resize` and `nwse-resize` cursors. Dragging one changes
  the preview's width, height or both; the window stays centred, so the size changes by twice
  the pointer's travel and the edge follows the pointer. Width and height go from 320 px up
  to the room under the bar. The right and bottom borders are sliders ("Preview width",
  "Preview height", the value in px) in the tab order: the arrow keys step 10 px (Shift:
  100 px), Home and End go to 320 px and the full size. A double-click on a border or the
  corner restores the full size, as does entering full screen again. While a border is
  dragged, under the pointer or focused, the size shows in the window's bottom corner
  ("1280 × 800"). The borders stay physical (right and bottom) in Arabic and Hebrew; no
  motion is involved. Where the room is narrower than 640 px or lower than 352 px (a phone),
  the preview fills the screen under the bar without borders, as before. The colour-scheme
  button and Esc work as outside it. The sizing rules are `PREVIEW_SIZE`
  (`apps/styles-site/src/lib/scripts.ts`), part of the inline script, whose hash the build
  puts in the CSP.

### Pictures lightbox

Each of a style page's showcase pictures is a link to the full picture (the same file the
page shows, from the picture site), so it works without JavaScript. With JavaScript a plain
click opens it large in a lightbox (a modal `<dialog>`): Previous and Next buttons and the
left and right arrow keys step through the page's pictures, wrapping round, with "2 / 3"
beside them; a ✕ button, Esc and a click outside the picture close it. Focus moves into the
lightbox and returns to the picture that opened it, and the page does not scroll behind it.
A modified click (new tab, new window) is left to the browser.

_Zoom_ (owner decision, 2026-10-31). The mouse wheel (and a trackpad pinch, which browsers
send as a wheel with Ctrl) zooms the picture around the pointer, from fit size up to eight
times; zoomed in, dragging pans it (the pointer is a grab hand; a drag never closes the
lightbox), and the picture's edges never leave the stage. A Fit button beside ✕ ("Fit to
screen", shown only while zoomed) and a double-click return to fit size; a double-click at
fit size zooms to twice the size around the pointer. Stepping to another picture starts it at fit
size. The zoom is a CSS transform on the picture; the wheel does not scroll the page.

### Renders

`apps/styles-site/scripts/render.mjs` uses the artboard render harness
(`packages/artboard/dev/render.html`, its own dev server on port 4264 or
`GLADOFFICE_RENDER_URL`) and keeps its output in `apps/styles-site/.cache/` (never committed),
redoing a render only when its template file changed:

- `thumbs/<id>.webp`: every template's first screen, fitted in 360 × 450 px, WebP at 0.72;
- `heroes/<id>.webp`: the fallback heroes, fitted in 960 × 1200 px;
- `previews/<id>/<lang>/index.html`: the web export of each style's website in each of its
  languages, one file with its style sheets inlined and placeholder origins the build
  replaces with the picture and font sites. A preview is redone when its template file or,
  for a translation, the translation the app would apply changed (the job key
  `preview:<id>:<lang>` holds a hash of both; a changed French file redoes only the French
  preview, a changed zh file the zh and zh-TW ones). The original's hash is the template's
  alone, as before, so a cache from before 2026-10-31 (`previews/<id>/index.html`, key
  `preview:<id>`) moves to the original's folder without a render (`migratePreviewCache`).

The full run in this layout waits for the owner (2026-10-31): 1,076 website heroes in
7,754 languages (the 1,076 originals already rendered, 6,678 translations to do), about
206 KB each, 1.6 GB in `dist-styles-preview/`.

Sizes of the first full build (2026-10-28): `dist-styles/` 575 MB in 15,921 files with the
3,621 thumbnails rendered so far (11,060 pages, 1,013 previews of 208.7 MB, about 206 KB each
uncompressed, 84 fallback heroes of 3 MB); all 10,102 thumbnails come to about 95 MB (9.5 KB
each), in `dist-styles-thumb/` on a deploy.

## Search engines

Owner decision, 2026-10-31 (architecture.md, Site metadata):

- **Sitemaps.** `/sitemap.xml` is a sitemap index: `sitemap-app.xml` (the app, About,
  Privacy, Licences & credits and the connector page in every page language) and one
  sitemap per style-site language, `sitemap-styles-<lang>.xml`: that language's home, its
  static list pages, the calendar, its family pages (each of their pages), its sub-category pages and every style page, each URL with its `hreflang` alternates in the
  21 languages and `x-default` (English). One file per language keeps each one small and
  easy to read (about 1,210 URLs; the limits are 50,000 URLs and 50 MB a file, which the
  build tests check). `robots.txt` names only `/sitemap.xml` and disallows nothing under
  `/styles/`. The old subdomain's own robots and sitemap are gone (it had none of its own
  files besides the pages).
- **Head data.** A description is cut to the sentences a results page shows (a style's text is
  about 250 letters; the page and its JSON-LD have all of it), and the Favourites page, which
  is `noindex`, names no canonical or `hreflang` address (architecture.md, Site metadata › Head
  audit; 2026-12-31). Every page has `og:type`, `og:title`, `og:description`, `og:url` (the
  canonical address), `og:locale` and `og:locale:alternate` for each other site language,
  `og:site_name` (GladOffice) and `og:image` with `og:image:type`, `og:image:width`,
  `og:image:height` and `og:image:alt`, and a Twitter `summary_large_image` card with
  `twitter:image` and `twitter:image:alt`. The image is the page's share picture (below), the
  calendar's included (owner decision, 2026-11-02); a page whose picture is not drawn yet
  names its first still life from the picture site instead (`image/webp`, no size), as before.
- **Share pictures** (owner decisions, 2026-11-02 and 2026-11-05). One 1200 × 630 JPEG per
  page, the same in every language: a share picture has no text. A link preview shows the
  page's `og:title` as text beside the picture, so a name or title drawn into it only repeated
  that title, and it made one file per page and language (23,069 files for 21 languages, which
  took `dist-styles-preview` past the 20,000-file limit). Drawn at build time without AI
  (`scripts/share.mjs`, Chromium through Playwright, as the renders; cards and names in
  `src/lib/share.mjs`): a style page's is the style's landscape (else its first picture) over
  the whole picture; Home's (its further pages name it too), a family's (the same), a
  sub-category's and the calendar's are a mosaic of the still lifes of their first six styles in
  the default order (Home and the calendar share one). Each carries the GladOffice logo as it is
  (`apps/web/src/logo.ts`, its wordmark drawn as shapes, no font) on the brand's paper in the
  top corner, in the brand tokens of `tokens.css`; no face is loaded. A card's file is named by
  a hash of what it shows (`<hash>.jpg`), which holds no language, so every language of a page
  names one file, and a picture is drawn once, kept in `.cache/share/` (`--no-render` draws
  none). The files go beside the previews: `share/` on the preview site
  (`<previews>share/<hash>.jpg`), else `/styles/preview/share/`; the page names them by their
  absolute address. `og:title` and `twitter:title` stay in the page's language, and so does the
  alternative text, which describes the picture: `shareStyleAlt` for a style, `shareListAlt`
  for the others.
- **JSON-LD** (`<script type="application/ld+json">`, data the browser never runs, so the
  policy's `script-src` is unchanged). A style page: a `DefinedTerm` (the style as a term of
  the GladOffice styles set: `name` in the page language, `alternateName` its aliases, all of
  them once each (not its keywords; `the JSON-LD alternate names are the aliases only, once each`),
  `description`, `url`, `inLanguage`, `image` the still life, `inDefinedTermSet` the styles
  home) and a `BreadcrumbList` Styles › family › sub-category › style. A family page: a
  `CollectionPage` of that page's styles and a `BreadcrumbList` Styles › family. A sub-category page: a
  `CollectionPage` of its styles and a `BreadcrumbList` Styles › family › sub-category. Home and each list page: a
  `CollectionPage` (`isPartOf` the GladOffice web site) whose `mainEntity` is an `ItemList`
  of that page's styles in order, each with its `url`. `<` is escaped in the JSON so no
  text can end the element.

## Theme, layout and brand

Light and dark follow the system until the reader chooses with the top bar's theme switch
(stored in `localStorage['gladoffice.ui.theme']`, shared with the app and the static pages on
this origin, and set before the first paint by the static pages' theme script, in
try/catch). Pages read well from 320 px wide, every button and link has
a pointer cursor, and the brand is GladOffice: internal project names never appear.
No page scrolls sideways at any width, in any language: text in narrow columns (the
facts, the fonts, the palette) wraps and hyphenates in the page's language (`lang` on
`<html>`, `hyphens: auto`) instead of widening its column, and the facts put their label
above the value when their column is narrow (a container query).

## Acceptance (test names)

Hosting unit tests (synthetic files only):

- `each site's own Worker sends the app's site-wide headers with the site's own policy`
  (`apps/styles-site/tests/site-headers.test.ts`)
- `the sitemap index lists the sitemaps of the style, Help and docs folders`
- `every page lives under /styles/, the language first (owner, 2026-12-01)`
  (`tests/browse.test.ts`)
  (`tools/tests/sitemap-index.test.mjs`)
- `a style site without its thumbnail or preview site is refused`
  (`tools/tests/check-deploy.test.mjs`)

Build (`apps/styles-site/tests/build.test.ts`, against a built `dist-styles/`):

- `every style has a page in every language`
- `every page passes the head audit`
- `the language switch links the same page in every language`
- `pages load nothing from third-party origins and external links open in a new tab`
- `a style page lists every template of the style with links to the app in the page language`
- `a style page carries its own colours and fonts and one of the compositions`
- `the CSP allows the inline scripts by hash`
- `the favourites page is noindex, in no sitemap, and says without JavaScript that it needs it`
- `every style card and the style page carry a hidden star beside the card's link`
- `the static home pages list every style once, with prev and next links`
- `a list page loads its first four card pictures at once with high priority and the rest lazily`
- `a style page's pictures load lazily`
- `Home, its pages, the sub-category pages and the browse index list the styles with the families and their sub-categories taking turns, each by number of templates, ties by id`
- `every page wears the main site's top bar with the Styles link current`
- `the logo, a slash and Styles are one link to the style home in every language`
- `every page ends with the main site's footer with the Styles link current`
- `the sitemaps list every page with its alternates, within the sitemap limits`
- `every sub-category has a page in every language, listing its styles`
- `every page has its sharing data and JSON-LD`
- `every page names its share picture, 1200 × 630 JPEG, at an absolute address beside the previews`
- `a style page offers a blank in its style in every format, ordered by its uses, under In GladOffice`
- `the header rules give the style Worker the site-wide headers and its own policy`
- `the prompt data buckets hold every style's prompt data in every site language`
- `a style page's prompt box ends with the note in its language`

Unit (`apps/styles-site/tests/*.test.ts`):

- `the contents list the h2 to h4 headings with an id, in page order`
- `the contents leave out headings without an id, for screen readers only or marked skip`
- `a contents label is the heading text, entities decoded, comments and spaces folded`
- `the hero is the website that lists the style earliest, else a poster or another template`
- `a website template already shown by another style is used only when none is left`
- `a new website template is picked up without a code change`
- `each family maps to a composition and loud styles take the louder arrangement`
- `style text colours meet contrast in both schemes`
- `small text is never in or on a style's own colour, which is only sure of 3:1`
- `the notebook's name, on the surface, meets 3:1 in every style and both schemes`
- `the poster's picture never takes contrast from the name printed over it`
- `the search says which result the arrow keys are on, and Tab leaves it for the page`
- `a search without results is a sentence, not an empty list`
- `search finds a style by any of its names, folded`
- `search finds a style by its keywords and its tags in the page's language`
- `the build data keeps aliases, keywords and tags apart in every language`
- `the style page shows its aliases, keywords and tags, all of them, as three rows`
- `the JSON-LD alternate names are the aliases only, once each`
- `the browse index holds every style in the static order with its facets`
- `the default order lets the families and their sub-categories take turns, each by number of templates, ties by id A to Z`
- `a style's formats come in the order its uses need them, the app's order for ties`
- `a format links the app with the format, the style and the page language`
- `filters narrow the rows as the picker's do`
- `the address holds the filters by id and reads them back`
- `the favourites page's address holds its filters and reads them back`
- `stars show and toggle the shared favourites, and follow changes from other tabs`
- `the browser lists the favourites newest first and counts them in the sidebar`
- `a sub-category's address is its page, with the other filters in the query`
- `the sub-categories come in taxonomy order, those with styles, with their counts`
- `a family is open when chosen or opened, and the visitor's choices hold in the tab`
- `the static pages split the styles 48 to a page`
- `site paths all come from one base`
- `every path lives under /styles/`
- `a style page's prompt is the picker's and its similar styles the picker's`
- `every language has every English key with the same placeholders and markup`
- `the site supports all 21 interface languages in menu order`
- `the page layout sets the reading direction for Arabic and Hebrew`
- `the generated data has localized style names, descriptions, facets and occasions in all 21 languages`
- `searching in each added language finds a localized style and its page`
- `every page language gets its own prompt frame and its own data`
- `the prompt language select lists all 21 languages and fetches each one's data bucket`
- `the guide and rules follow the prompt language where translated, else English`
- `every design guide translation was made from the English as it is now`
- `template names fall back to English before the original language`
- `a share card has no text and is the same file in every language`
- `there is one share card per page, not per page and language`
- `the website-template label puts the colon as each language writes it`
- `the prompt note is in every language, the Chinese the owner's own`
- `the Use titles name GladOffice untranslated`
- `the occasion strings put the colon and the quotes as each language writes them`
- `the copied preview hides its own scheme toggle and takes the scheme from its parent`
- `the preview's languages are its own and its listed translations, original first`
- `the page shows its own language, else the original`
- `a preview in a language is the template as the app opens it in that language`
- `a changed translation redoes only the previews that use it`
- `an old preview cache moves to the original's language folder`
- `the previews go to their own site when it is set, else under preview/`
- `the preview site's policy lets only the main site frame it`
- `the full-screen preview starts at the room under the bar and keeps 320 px at least`
- `a dragged border changes the size by twice the pointer's travel`
- `the border sliders step 10 px, 100 px with Shift, and Home and End go to the limits`
- `the borders are offered only where the room is 640 px wide and 352 px high`

Today's style (`apps/styles-site/tests/today.test.ts`, `today-theme.test.ts`):

- `today is the visitor's local date, not UTC`
- `a movable occasion wins over the fixed one, and the major movable one over another`
- `only the first date counts for an occasion kept on two dates by two traditions`
- `outside the movable data only the fixed-date occasion is shown`
- `an occasion in the address wins over today, and ?today picks another day`
- `the address wins over the stored choice, which wins over today, and none is the default look`
- `an occasion in the address is stored, with no day`
- `a stored choice that is not an occasion and a day is ignored`
- `the head script reads and stores the choice in try/catch`
- `the movable dates come from one adapter that takes a per-year dataset`
- `the theme of a template takes its own colours, fonts, lines and radii`
- `the theme maps to the nearest shape language`
- `the theme's text colours meet contrast in both schemes`
- `every occasion's theme passes AA for all its pairs in both modes`
- `every occasion's theme has calm grounds of its mode's lightness`
- `a saturated band colour becomes the accent and grounds turn calm`
- `the overrides file corrects a derived theme`
- `an occasion's stylesheet sets the style variables in both schemes and the menu's data`
- `the head script is small and writes the theme stylesheet before the body`

The occasion menu and choice (`apps/styles-site/tests/occasion.test.ts`):

- `the sheet's text gives the occasion's id, template and name in the page language`
- `choosing an occasion stores it with its day and takes it out of the address`
- `back to today clears the stored choice, and the default look stores none`
- `the menu offers the items that apply in each state`
- `the status and the calendar icon are one link to the calendar, named for it`
- `the menu opens on keyboard focus and the arrow keys, Home and End move between its items, Escape closes it`

The calendar's day card (`apps/styles-site/tests/day-card.test.ts`):

- `the card's day is today, the chosen occasion's day, or today in the default look`
- `the card shows the day in the Chinese, Islamic, Hebrew, Persian and Indian calendars`
- `the Hebrew, Persian, Indian and Islamic months are named, never numbered`
- `the solar term and the Japanese era show only where they apply`
- `the Umm al-Qura date shows only within 1937-2077`
- `the card lists the other occasions of its day`
- `the card offers show-month only for a template on another month`
- `This month moves the month and keeps the choice`
- `the card offers show-month, the default look and back to today only when they apply`

Browser (`e2e/styles-site/styles-site.spec.ts`, the top preview's in `preview.spec.ts` and the
contents' in `contents.spec.ts`, Chromium, against the built site served on port 4263 at
`/styles/`):

- `the home page opens with the browser, without a hero`
- `the top bar is the main site's: language menu, theme switch, Download & storage into the app`
- `the top bar names the style site and holds its search, folding to an icon on a phone`
- `the brand link goes to the style site's home in the page language`
- `a style page's top bar wears the style's colours in both schemes`
- `the template, prompt and similar-styles sections come in order with headings of one size`
- `the contents sit beside a style page on a wide screen: Intro goes to the top and the section in view is current`
- `Tab shows every contents link, also from the foot of the page, where the list stands behind the bar`
- `on a phone the contents button sits between the menu and the language button and opens the list`
- `the bar's icons are in the Menu on a phone and in the bar on a wide screen`
- `a template card links to its preview and its Use link opens the template`
- `the prompt can be edited, restored, and shown in another language or for a kind`
- `the preview bar shows icons with their words as tooltips`
- `the lightbox zooms with the wheel, pans by dragging and fits again`
- `on a wide screen the filters sit in a sidebar beside the results`
- `Home paints its final layout first: the sidebar in the first frame and no layout shift`
- `Home does not move when its web font arrives after the first paint`
- `the search box keeps its width beside the longest occasion status`
- `the sticky sidebar and day card show their last item when scrolled to their end`
- `the day card's sheet shows all four sides in every shape language`

- `search finds a style and opens its page`
- `a style page reads without JavaScript and switches language`
- `the theme toggle switches the style's light and dark colours`
- `pages have no sideways scrolling at 320 px`
- `pages have no sideways scrolling at 280 px`
- `long words never widen a page, in any language, from 390 to 1440 px`
- `the preview bar switches the preview's colour scheme`
- `the preview goes full screen with its bar and back`
- `the full-screen preview resizes by its right and bottom borders`
- `on a phone the full-screen preview has no borders`
- `a top picture opens the lightbox; next, previous, Esc, ✕ and a click outside work`
- `the preview language selector swaps the preview and keeps its scheme`
- `a filter narrows the styles and Back restores them`
- `a star on a card and on the style page keeps the style in Favourites`
- `the home search box finds styles by name`
- `the pager moves through the pages`
- `a shared address opens with its filters selected`
- `without JavaScript the static pages link every style`
- `on a phone the filters fold behind a button`
- `a style page's facts link to Home with their filter`
- `the sidebar opens the chosen family's sub-categories and highlights the current one`
- `a family's chevron shows its sub-categories without choosing it`
- `the chevron opens and closes a family from the keyboard, and the choice holds across pages`
- `on a phone the chosen family's sub-categories are a row of chips`
- `a sub-category page lists its styles under its breadcrumb and heading`
- `a family page lists its styles without JavaScript, and the style page's family crumb opens it`
- `the crumbs over a style page's hero are on top at their centre and read at 4.5:1`
- `a style page has a breadcrumb and names its family and sub-category`
- `a style page notes that its defaults and its templates can be changed`
- `Start blank → business card opens a blank business card in the style`
- `templates come by category in a fixed order, ten or five at most each, singles under Other, with See all in the gallery`
- Build: `the headings have short anchors, and no id repeats on a page`
- `Start blank → poster opens a blank poster in the style's palette and fonts`
- `a style page shows its prompt, copies it, and links similar styles`
- `Home wears today's style before the first paint, with the occasion status and its menu`
- `a choice in the menu holds on every page but a style page`
- `without JavaScript Home and the calendar keep the default look and no occasion menu`
- `the calendar lists the occasions of a month and makes one the site's choice; Today restores today's`

Build, also: `every preview language is copied with the preview bar`, `every page but a style
page carries the small today table inline, each theme is its own stylesheet, and only the
calendar loads its dates` (the head script under 4 KB compressed, every sheet under 2 KB compressed).
