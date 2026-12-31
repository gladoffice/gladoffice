<!-- SPDX-License-Identifier: Apache-2.0 -->

# Site pages: About, Privacy and Licences & credits

Three plain pages beside the app (owner decisions, 2026-10-15): **About**
(`https://gladoffice.com/about`), **Privacy** (`https://gladoffice.com/privacy`) and
**Licences & credits** (`https://gladoffice.com/licenses`, owner decision 2026-10-25).

## Pages

- **Static HTML, written by the build.** `apps/web/config/site-pages.ts` renders each
  page for each page language and emits it into `dist/` with the bundle. A page needs no
  JavaScript to read or choose a language, loads nothing but its own origin (the favicon; its
  style is inline, the logo inline SVG, its font the system's), and uses the saved
  light or dark theme, otherwise the system's, with the palette of
  `packages/ui/src/tokens.css` (inlined). It reads well from 320 px wide up.
- **URLs.** English sits at the root, every other page language under its code:
  `about.html`, `privacy.html` and `licenses.html`, `zh/about.html`, `zh-TW/licenses.html`. Cloudflare Pages
  serves them at clean URLs (`/about`, `/zh/about`), as does `vite preview`; the dev
  server answers the same paths from the sources.
- **Head.** Each page has a `<title>`, a description, a canonical link to its production
  URL (`GLADOFFICE_SITE_URL`, default `https://gladoffice.com`) and `hreflang`
  alternates for every page language plus `x-default` (English), and the Open Graph
  and Twitter tags in the page language (`docs/spec/architecture.md`, Site metadata ›
  Head tags).
- **Body.** Home and every static page render the same `TopBar.svelte` component
  with the brand, language, theme, Download & storage and GitHub controls. Static pages
  have no AI settings button and no Information menu (owner decision, 2026-11-20: the
  Information menu is the app's; the site links name the same pages). The build uses
  `svelte/server`'s `render` with language, theme
  and link props; there is no second top-bar template or client framework on static
  pages. Home supplies its live actions and editor tabs. The Download & storage button
  is a link into the app at `#/install`, which opens the Install dialog over Home
  (shell.md, Header and Install › Address). There is no About dialog (shell.md, Version).
  Acceptance (`apps/web/tests/site-pages.test.ts`): `static pages link Download & storage
to the app's Install address and carry no About dialog`.
  The component owns the language disclosure markup too: app choices switch live,
  static choices link to the same page in another language.
  Styles (the style site, `/styles/` in the page language, the language first; styles-site.md),
  Help (help-site.md), Docs (the developer docs, docs-site.md; owner decision 2026-12-01),
  Licenses (the short label `navLicenses`, "Licenses" in English, owner
  decision 2026-10-31; the page keeps its title Licences & credits), Privacy, About and Open
  GladOffice, in that order (the app's Information menu's, owner decision 2026-11-20), sit
  inside the bar, before
  the language button, with `aria-current="page"` on the current page. At 1050 px
  and narrower they fold into a native compact disclosure; keyboard, touch, Escape
  and outside dismissal work, including native navigation without JavaScript. At 650 px and
  narrower they and the bar's icons are in the one Menu (shell.md, Header › Narrow bar),
  whose Language submenu the page's script fills from the language menu.
- **Body links** (owner, 2026-10-31) keep the site link blue with no underline at
  rest. On hover or keyboard focus an underline (a `currentColor` background gradient,
  cloned on every line of a wrapped link) slides in from the start of the line and slides
  out towards its end when the pointer leaves; with `prefers-reduced-motion` it appears
  and disappears without animation. The focus ring stays. The top bar's site links are
  in docs/spec/shell.md.
  The bar fits phones and both text directions. Content follows the bar directly,
  with the Privacy update date (`PRIVACY_UPDATED`, never the build date) formatted
  for the page language. After the content every page, 404 included, ends with the site
  footer (shell.md, Site footer): the logo, Styles, Help, Licenses, Privacy, About and GitHub
  (the top bar's order, owner decision 2026-11-20),
  with the current page's link marked `aria-current="page"` (owner decision, 2026-11-02).
- **Links.** Inside the site, links are relative. External links lead to
  Cloudflare's privacy policy, the GitHub repository (and its source folders),
  the LibreOffice source we built from, `mailto:contact@gladoffice.com` and, on
  Licences & credits, the official sites of the named projects, libraries, engines,
  licences, organisations and sources. These are links only; no external resource loads.
  GenOffice and Genspark appear only as attribution on Licences & credits. The former
  brand and internal project names never appear in public notices or UI.
  Every HTTP or HTTPS link to another origin opens with `target="_blank"`
  and `rel="noopener noreferrer"`, including the GitHub control, translated
  placeholders and the Licences name-to-URL map. Only text links in page content
  have a small inline SVG external-link icon after their content (`currentColor`,
  `aria-hidden="true"`); top-bar icon links keep their single existing icon, and the
  footer's GitHub link stays text. Every
  external link has the localized accessible description "opens in a new tab". Link colours
  inherit the page's theme tokens. Same-origin and `mailto:` links keep their
  existing navigation. This also applies to every localized 404 page.

## Theme controls

The two-state toggle shows Home's sun in light mode and moon in dark mode, with the
same translated accessible name and next-action tooltip. Its explicit choice is
`light` or `dark` in `localStorage['gladoffice.ui.theme']`, so navigating between the app
and any static page preserves the choice in both directions. Before a choice, the
page follows the system, including system changes during the visit. A tiny inline
script in `<head>`, before styles and body, sets `data-theme` before the first paint
and handles the toggle. The toggle uses Home's shared circular View Transition:
520 ms with `cubic-bezier(0.4, 0, 0.2, 1)`, starting at the button and reaching the
farthest corner. The reveal implementation and CSS are shared with Home; reduced
motion or no View Transition support switches immediately. A blocked storage API
still allows switching for the visit.
Without JavaScript the theme button is hidden and CSS follows the system. No app
runtime or external script is loaded; only this script and the language-menu script
run, each allowed by an exact CSP hash. Local files keep working; the language script
also resolves local navigation, Home and favicon paths for 404 pages.

## Development

The dev middleware loads the current site renderer and dictionaries through Vite's
module loader for each site-page request. Editing `config/site-pages.ts` or a dictionary
under `site/` must show the new content on About, Privacy and Licences, including after
Vite restarts its configuration. Unrelated app and asset requests do not render pages.
The top bar and footer compile in-process without opening a listening socket.
Acceptance tests are `site pages show current strings and renderer after source edits` and
`the site page components compile without opening a listening socket`.

## Not found (404)

The deploy includes a `404.html` (owner decision, 2026-10-25). Cloudflare Pages answers
a missing path with the nearest `404.html` up the path and status 404, so the build
writes one per page language beside the pages: `404.html`, `zh/404.html`,
`zh-TW/404.html`. It is built like the other pages (inline style and logo,
the shared top bar and both themes) but, because it answers at any depth, its
internal links and favicon are root-absolute (`/`, `/favicon.svg`, `/about`), it has no canonical or
`hreflang` head links and it says `noindex`. It shows the logo and the About, Privacy and Licences & credits
links, a heading ("Page not found"), one sentence and a link home ("Open GladOffice").
The app's own routes are hash routes, so they never reach it.

## Languages

- The text is UI text: `apps/web/site/en.ts` holds the English source with a key per
  string and `{placeholder}` links; `apps/web/site/zh.ts` is Simplified Chinese, and
  `zh-TW.ts` is generated from it (`tools/zh-tw.mjs`).
- **A page language is a dictionary.** Only languages with a dictionary get pages and
  `hreflang` entries; adding a language is adding its dictionary to `apps/web/site/` and
  to the list in `apps/web/site/index.ts` and the translated shell labels in
  `apps/web/config/site-pages.ts`. The owner approved the English and Simplified
  Chinese source text (2026-10-26). About, Privacy, Licences & credits and 404 ship
  in all 21 app languages (generated Traditional Chinese included), in the app's menu
  order. Their clean URLs follow the same pattern, for example `/fr/privacy` and
  `/ko/licenses`. pt, it, ru, ar, hi, id, vi, th, nl, pl, cs, ms and he were translated
  by Dot (2026-11-01).
  Each dictionary satisfies the English shape and preserves its placeholders,
  markup, URLs, email addresses, product, project, company and licence names.
  Privacy and Licences preserve the approved source's legal meaning.
- **Language picker** (owner, 2026-10-26). About, Privacy, Licences & credits and 404
  use Home's language icon and dropdown styling: a 32 px icon control, rounded surface,
  border, shadow, three columns on desktop and two on phones, hover/focus feedback and
  the current language highlighted. Colours come from the shared theme tokens; the
  menu fits a 320 px viewport in light/dark themes and in both text directions,
  including Arabic and Hebrew. The compact site navigation
  keeps each label on one line. Every interactive control
  has a pointer cursor. A native `details`/`summary` contains real links to the same
  page in every page language, in the app's language order and each language's own
  script. The existing canonical and `hreflang` alternates stay unchanged. Language
  links include `.html` so local files work too, without a script as well. The host redirects
  such an address, so on the web the inline script gives each link the address the site serves
  (`data-web-href`). On 404 the links are root-absolute;
  the inline script changes them to relative paths when opened through `file://`.
  The small inline script adds Home's mouse-hover, tap, keyboard-focus, arrow-key,
  Home/End, Escape and outside-dismiss behaviour, without fetching anything.
  The site's CSP permits both exact inline scripts by SHA-256 hash, without allowing
  arbitrary inline scripts. Without JavaScript the native disclosure and links still work
  on the hosted pages; local 404 language links need the inline path adjustment.
- **In the app** the top bar's Information menu links all three pages, the style site and
  the Help site, and the Home panel's footer links
  them and the style site's home with the top bar's labels (shell.md, Home › Footer). The links
  open the page in the interface language, or the English page when that language has
  none (`apps/web/src/site-links.ts`; the build passes the page languages as
  `GLADOFFICE_SITE_LANGS`). They open in a new tab, so open documents stay.

## Content

- **About.** What GladOffice is (a free, open-source office suite for the browser and the
  desktop: documents, spreadsheets, presentations, PDF, design, web and app mockups, video,
  images, vector drawings, music, audio, code and text; no account and no tracking; works
  offline; files stay on the device; opens and saves Word, Excel, PowerPoint and PDF files;
  optional AI with the user's own provider, while text recognition, background removal,
  object removal and text to speech run on the device; 2026-11-20), the version with
  its build commit (inserted as a left-to-right isolate, `<bdi dir="ltr">`, so Arabic and
  Hebrew show `1.0.0-alpha.1 (…)` in order; the same in the Install dialog's title; 2026-11-01), the
  contact address and a link to Privacy. The former source and
  licence section becomes one short sentence linking to Licences & credits; converter
  attribution and source offers move there too. The page's title and its lead line show the
  name as the brand wordmark (shell.md, Brand wordmark; owner, 2026-11-14): `aboutTitle` and
  `aboutIntro` have `{brand}` in every language, the `<title>` and the description fill it
  with the plain name, and the inline style sheet carries the two font subsets as data URLs.
  The page's description (`aboutDescription`) says what the page tells; the app's own
  description is the app page's (architecture.md, Site metadata › Head tags; 2026-12-31).
- **Privacy** (the owner's outline in `TODO.md`): what we don't have (analytics, ad and
  social tracking, accounts, cookies or similar sent to a server, external fonts,
  external resources; what stays in the browser: settings, including the name given for
  comments, recent files and recovery copies; the settings export and import, optionally with
  the browser's documents, never with AI provider keys, shell.md › Settings › Back up); documents (the offline cache holds the app and
  the files of our own sites, never documents; a file another website sent goes back to it on a
  save, [open-api.md](open-api.md); the desktop app's Phone remote sends slides and notes over the
  local network without encryption, [phone-remote.md](phone-remote.md)); AI (the user's own provider,
  on Send or an AI command, with a short test on Test connection and Use these settings; and the tools
  that run on the device with files downloaded from our own origin on first use: text and speech
  recognition, background removal, AI fill, Smart Upscale & Enhance, Smart Denoise, text to speech); external content in documents
  (linked images are not loaded, embeds the user added load after Preview
  ([design-objects.md](editors/design-objects.md#embeds-design-website--app-slides-owner-decision-2026-11-03)),
  a PDF timestamp sends only the signature's hash to the server the user names); publishing a website
  (what goes to Cloudflare or GitHub and when, where the token stays, what the document and the
  repository keep, [publish-site.md](publish-site.md)); server logs (the
  owner's text, naming the template, font, image, style-picture and apt sites and the converter
  files); the browser extension and AI tools on the user's computer (the bridge,
  `docs/spec/browser-bridge.md`); desktop and mobile apps and command line (the desktop
  update check on GitHub and its setting, [desktop.md](desktop.md#updates)); changes;
  suggestions and questions; the date (2026-11-20 for the Alpha text).
  AI requests go only to the user's own provider; no separate decision service is
  named (owner, 2026-10-26).

## Licences page

`licenses.html`, `zh/licenses.html` and generated `zh-TW/licenses.html` use the same
head, theme, language fallback and navigation as About and Privacy. The page has these
short sections: open source (Apache License 2.0, LICENSE and repository), ownership of users'
files, additional permission, templates, website text and prompts (owner decision, 2026-11-28;
NOTICE.md: the text only on the websites, style descriptions and Help articles, is
CC BY-SA 4.0, text that also ships in the app or the CLI is Apache-2.0 with the code, the
prompts to copy are CC0-1.0, each licence name a link to its legal text on
creativecommons.org, then the line "Check what AI makes from a prompt before you use it,
including whether it infringes anyone's rights."), pictures (CC0; and the people of the SVG asset library's
four set styles credited to their CC0 sets, Humaaans and Open Peeps by Pablo Stanley and
Toon Characters 1 and Shape Characters by Kenney, as "re-cut and rigged for GladOffice",
Open Peeps also "coloured with its official palette", with a link to the asset modification
record; owner decision 2026-11-21, svg-asset-library.md 14), icons (Phosphor Icons, Octicons and Fluent UI
System Icons under MIT, Lucide under ISC; release audit 2026-11-17), 410 font families (OFL or Apache,
embedding, reserved names and OFL's ban on selling fonts alone), music and sounds, the
desktop app's Electron and Chromium licences (`LICENSE.electron.txt`, `LICENSES.chromium.html`,
shipped in every desktop package; desktop-electron.md, Packaging and signing), upstream and
third-party credits, source offers, trademarks and copyright contact.

**GladOffice's own copyright line** reads `© Tom Chen & GladOffice contributors` everywhere
it appears, with the year where the line has one (owner decision, 2026-11-17); NOTICE.md and the
Apache-2.0 licence files of the PDF editor and the style picker say `Copyright 2026 Tom Chen and
GladOffice contributors` (owner decision, 2026-11-28), the template library's MIT licence
`Copyright (c) 2026 Tom Chen & GladOffice contributors`; so do the desktop installers' and bundles'
copyright (`apps/desktop/electron-builder.json`, `copyright`) and the crate
authors, and the `author` of the npm packages, without an address (decision 2026-12-24). Lines
about others never change: NOTICE.md's GenOffice attribution, fonts, libraries
and vendored code keep their own. Acceptance: `GladOffice's own licence files name the owner
and the contributors` (`tools/web-notices/tests/generator.test.mjs`).

The additional permission lets users use documents, slides, sites, videos, music and
other works made with GladOffice's templates, pictures, icons, music and sounds for any
purpose, including commercial use, without attribution or licence notices. Fonts and
third-party components retain their own licences; the permission covers users' works.

The music section distinguishes CC0 score data (`.gladmusic`, notes, rhythm and
instrument choice) from the Apache-2.0 synthesizer code, instrument parameter files and
over 1,000 sound effect recipes (sound-effects.md). No recordings ship; instrument models and five sound
recipes were analysed from references kept outside the repository. Thank the score
sources (OpenScore, PDMX, Mutopia and those in NOTICE.md). Exported MP3, WAV, FLAC, M4A,
PDF/PNG/SVG scores and videos fall under the additional permission.

Credits name GenOffice (Apache-2.0, Genspark), PDFium, PDF.js, HarfBuzz, QuickJS,
Tesseract (PDF, and text recognition in images), three.js (3D models and scenes), ONNX
Runtime and U²-Net (Remove Background, editors.md), MI-GAN (the image editor's AI fill; trained on Places2 under its research terms, said on
the page as Kokoro's LongMaoData is, owner decision 2026-11-20) and
Kokoro with its pronunciation data (text to speech). The PDF and design editors are GladOffice code (Apache-2.0), with no separate
internal-project attribution in public notices, READMEs or generated licence files. Links
lead to `licenses/LICENSE` (the Apache-2.0 text), `licenses/NOTICE.md` (what is under
which licence, and the attributions) and `licenses/THIRD-PARTY-NOTICES.txt`.
Source offers link to the MPL-2.0 MTX decoder's `packages/pptx-engine/src/vendor/mtx`
repository path, the optional LibreOffice converter's pinned source commit and our
`tools/lo-wasm` patches and build scripts. The contact uses `CONTACT`.

The renderer applies one name-to-HTTPS-URL map to the escaped Licences body in all
page languages, without changing dictionaries. It matches whole names, including
Latin names next to Chinese text, and links only the first mention of each destination
in a paragraph, list item or heading. Existing anchors and their contents stay intact.
External anchors use `target="_blank" rel="noopener noreferrer"`.
Official destinations are checked against installed package metadata and NOTICE.md or
the build's licenses/THIRD-PARTY-NOTICES.txt where possible.

The build keeps the page `licenses.html` alongside the `licenses/` directory, without
an `index.html` inside that directory. Cloudflare Pages serves a matching HTML file at
its extensionless URL ([Serving Pages](https://developers.cloudflare.com/pages/configuration/serving-pages/));
`/licenses` is the page and `/licenses/LICENSE`, `/licenses/NOTICE.md` and
`/licenses/THIRD-PARTY-NOTICES.txt` remain files, all served as `text/plain; charset=utf-8`
(`_headers`). The names before 2026-12-19 redirect (`_redirects`, 301):
`/licenses/NOTICE` to `/licenses/NOTICE.md`, `/licenses/LICENSE-APACHE` to
`/licenses/LICENSE`, and `/licenses/LICENSE-UNICODE.txt` to
`/licenses/THIRD-PARTY-NOTICES.txt`, which carries the Unicode License V3. Check this layout in Vite preview. The page also links the shipped asset modification
record and the music score CC0 dedication; these files follow the same public naming rule.

Acceptance (existing site-page test files):

- `the Licences page explains permissions, assets, music and credits in every page language`
- `About points to Licences instead of repeating licence details`
- `site navigation links all three pages in every page language`
- `Licences opens from About and its licence files remain accessible beside the clean URL`
- `Licences stays readable on narrow screens in both themes`

## Connector page

`https://gladoffice.com/connector` (`connector.html`, in every page language; owner
decision 2026-10-28, [agent-connector.md](agent-connector.md#standalone-connector)) is
where the browser extension's popup sends users whose computer lacks the agent connector.
It says in two sentences why AI tools need a small program on the computer and how to
install it. The site's top bar does not link it; the popup, About and `llms.txt` do.

- **Alpha** ([agent-connector.md](agent-connector.md#alpha-scope)): one install command
  per system, each with Copy: macOS and Linux
  `curl -fsSL https://gladoffice.com/connector.sh | bash`,
  Windows (PowerShell)
  `irm https://gladoffice.com/connector.ps1 | iex`,
  and for developers `npx gladoffice setup`. The two scripts are on our own domain, not on
  GitHub Releases, whose "latest" is the newest desktop release (2026-12-14): the build copies
  `packages/cli/connector/install.sh` and `install.ps1` to the site root as `connector.sh`
  and `connector.ps1`, served as `text/plain` (`_headers`), so every web release deploys
  them with the version it carries. It says that the connector needs Node.js
  22.12 or newer, that AI tools started before must restart and the extension's Try
  again then connects, gives the removal command `npx gladoffice setup --remove` and links
  the releases on GitHub (new tab). Commands are `<code dir="ltr">` and never inside a
  translated string. Copy is a button the page's language script reveals and wires
  (`data-copy`); without JavaScript the commands stay readable and selectable.
- **After Alpha:** one download per system instead (Windows, macOS, Linux `.deb` and
  `.tar.gz`; static, no script picks the system), a line saying that the desktop app
  already contains the connector, and the developer line `npx gladoffice setup`.
  Download links lead to the release files and open in a new tab; the page loads nothing
  from them.

Acceptance: `the connector page gives the install command per system and the setup
command`, `the build serves the connector's install scripts from the site`, `the connector
page links open in a new tab`, `the connector page is not in
the top bar and About links it`.

## Acceptance (test names)

Unit (`apps/web/tests/site-pages.test.ts`):

- `every page language has every English key with the same placeholders`
- `new site translations preserve product, project, company and licence names`
- `site pages ship in all 21 languages in app menu order`
- `every static page, 404 included, starts with a skip link to its content in the page language`
- `each page is written once per page language at its clean URL`
- `each page has a canonical link and hreflang alternates for every page language`
- `pages link only to official credit destinations and existing site contacts without loading third-party resources`
- `the Licences page links named projects, licences and organisations to their official sites in every page language`
- `credit links preserve escaping and existing anchors and link each destination once per paragraph or list item`
- `the Licences page offers the MTX and LibreOffice sources`
- `pages need no external script and reserve upstream attribution for Licences`
- `the site language dropdown uses Home's icon and links to the same page in every page language`
- `the site language dropdown opens by hover and keyboard and dismisses like Home`
- `the language links name the files, and on the web the addresses the host serves`
- `the 404 language dropdown resolves local files without changing deployed root links`
- `the site language dropdown supports all app languages and both text directions`
- `the site CSP allows the exact theme and language scripts without arbitrary inline scripts`
- `static pages share Home's top bar, icons and translated theme controls`
- `the static top bar markup equals the shared component server render`
- `static pages put current-page navigation before the language button without an AI control`
- `static pages end with the site footer in the page language with the current page marked`
- `the static pages and the style site share one footer with the same links in every language`
- `the head script applies the saved or system theme before the body and toggles persistently`
- `the theme toggle works when storage is unavailable`
- `all static page external links open safely in a new tab`
- `static page external text links have a decorative icon and all external links have a localized new-tab hint`
- `external-link decoration preserves same-origin and mailto navigation`
- `the privacy page says what publishing a website sends and where its token stays`
- `the privacy page ends with its date in the page language`
- `the About page isolates the version as left-to-right text in every page language`
- `the privacy page names no decision service in any page language`
- `the app links a page in the interface language or else in English`
- `each page language has a 404 page with root-absolute links home and noindex`

Browser (`e2e/web/site-pages.spec.ts`):

- `built site pages keep every external link safe and describe the new tab`
- `following a static external link opens a new tab and keeps the page in place`
- `About, Privacy and Licences open in every page language with no third-party request`
- `the Information menu opens on hover, by keyboard and by tap and links the pages in the interface language`
- `the Home panel's footer links all four pages in the interface language`
- `the header's Download button opens the Install dialog in the app`
- `the site language dropdown navigates the same page with and without JavaScript`
- `the site language dropdown fits phone screens in both themes and text directions`
- `static page themes follow the system and share explicit choices with the app`
- `static page themes paint correctly before content and work from local files`
- `the shared top bar fits desktop and phone widths in both themes and text directions`
- `static top bars share Home controls without AI and open About in the app`
- `static top bar navigation works on desktop and folds into a keyboard and touch menu on phones`
- `static navigation works without JavaScript on desktop and phones`

Theme transitions (`e2e/web/theme.spec.ts`):

- `static page themes spread from the toggle with Home timing`
- `static page themes switch immediately with reduced motion or without View Transitions`
