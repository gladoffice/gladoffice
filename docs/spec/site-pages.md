<!-- SPDX-License-Identifier: Apache-2.0 -->

# Site pages: About and Privacy

Two plain pages beside the app (owner decisions, 2026-10-15): **About**
(`https://gladoffice.com/about`) and **Privacy** (`https://gladoffice.com/privacy`).

## Pages

- **Static HTML, written by the build.** `apps/web/config/site-pages.ts` renders each
  page for each page language and emits it into `dist/` with the bundle. A page needs no
  JavaScript (it has no `<script>`), loads nothing but its own origin (the favicon; its
  style is inline, the logo inline SVG, its font the system's), and follows the system's
  light or dark theme through `prefers-color-scheme` with the palette of
  `packages/ui/src/tokens.css` (inlined). It reads well from 320 px wide up.
- **URLs.** English sits at the root, every other page language under its code:
  `about.html` and `privacy.html`, `zh/about.html`, `zh-TW/privacy.html`. Cloudflare Pages
  serves them at clean URLs (`/about`, `/zh/about`), as does `vite preview`; the dev
  server answers the same paths from the sources.
- **Head.** Each page has a `<title>`, a description, a canonical link to its production
  URL (`GLADOFFICE_SITE_URL`, default `https://gladoffice.com`) and `hreflang`
  alternates for every page language plus `x-default` (English).
- **Body.** A header with the GladOffice logo (a link back to the app) and links to both
  pages; the content; a footer with the page in each other page language (in its own
  script) and, on Privacy, the date it was last changed (`PRIVACY_UPDATED`, a constant
  in the source, never the build date), formatted for the page language.
- **Links.** Inside the site, links are relative. The only links to other sites are
  Cloudflare's privacy policy, the GitHub repository (and its `tools/lo-wasm` folder),
  the LibreOffice source we built from and `mailto:contact@gladoffice.com`.
  The pages name GladOffice and, for the converter, LibreOffice (its licence asks for
  it, owner decision 2026-10-23); other attribution stays in `licenses/NOTICE`.

## Not found (404)

The deploy includes a `404.html` (owner decision, 2026-10-25). Cloudflare Pages answers
a missing path with the nearest `404.html` up the path and status 404, so the build
writes one per page language beside the pages: `404.html`, `zh/404.html`,
`zh-TW/404.html`. It is built like the other pages (no script, inline style and logo,
both themes through `prefers-color-scheme`) but, because it answers at any depth, its
links and favicon are root-absolute (`/`, `/favicon.svg`, `/about`), it has no canonical or
`hreflang` links and it says `noindex`. It shows the logo and the About and Privacy
links, a heading ("Page not found"), one sentence and a link home ("Open GladOffice").
The app's own routes are hash routes, so they never reach it.

## Languages

- The text is UI text: `apps/web/site/en.ts` holds the English source with a key per
  string and `{placeholder}` links; `apps/web/site/zh.ts` is Simplified Chinese, and
  `zh-TW.ts` is generated from it (`tools/zh-tw.mjs`).
- **A page language is a dictionary.** Only languages with a dictionary get pages and
  `hreflang` entries; adding a language is adding its dictionary to `apps/web/site/` and
  to the list in `apps/web/site/index.ts`. For now (owner, 2026-10-15) the pages are in
  English and Chinese only, until the owner has reviewed the text.
- **In the app** the Home panel's footer and the About dialog link both pages. The links
  open the page in the interface language, or the English page when that language has
  none (`apps/web/src/site-links.ts`; the build passes the page languages as
  `GLADOFFICE_SITE_LANGS`). They open in a new tab, so open documents stay.

## Content

- **About.** What GladOffice is (a free office suite in the browser: documents,
  spreadsheets, presentations, PDF, design, web and app mockups, code and text; no
  account; works offline; files stay on the device; opens and saves Word, Excel,
  PowerPoint and PDF files; optional AI with the user's own provider), the version with
  its build commit, the source code, the licence (GladOffice's own code is Apache-2.0; parts from
  other projects keep their own licences) with links to `licenses/LICENSE`,
  `licenses/THIRD-PARTY-NOTICES.txt` and `licenses/NOTICE`, the contact address and a link
  to Privacy.
  - **LibreOffice** (owner decision 2026-10-23), after the licence paragraph: "Older
    Office and OpenDocument files (doc, xls, ppt, odt, ods, odp and rtf) are opened and
    saved with LibreOffice, built for WebAssembly, which is licensed under the Mozilla
    Public License 2.0. Its source code: {libreoffice}. Our changes to it and the scripts
    that build it: {buildScripts}." `{libreoffice}` links the LibreOffice core commit the
    converter is built from (`https://git.libreoffice.org/core/+/<commit>`,
    `LIBREOFFICE_COMMIT` in `apps/web/config/site-pages.ts`, the commit in
    `tools/lo-wasm/README.md` and in each module's `SOURCE.txt`), `{buildScripts}` the
    repository's `tools/lo-wasm` folder on GitHub (the patches are in it). Each converter
    folder also carries LibreOffice's `LICENSE`, `NOTICE`, `CREDITS.fodt`, `SOURCE.txt`
    and `patches/`.
- **Privacy** (the owner's outline in `TODO.md`): what we don't have (analytics, ad and
  social tracking, accounts, cookies or similar sent to a server, external fonts,
  external resources); documents; AI; external content in documents; server logs (the
  owner's text, naming `tmpl0.gladoffice.com`, `font0.gladoffice.com` and the converter
  files); the browser extension and AI tools on the user's computer (the bridge,
  `docs/spec/browser-bridge.md`); desktop and mobile apps and command line; changes; suggestions and questions; the date.

## Acceptance (test names)

Unit (`apps/web/tests/site-pages.test.ts`):

- `every page language has every English key with the same placeholders`
- `each page is written once per page language at its clean URL`
- `each page has a canonical link and hreflang alternates for every page language`
- `pages link to no other site except Cloudflare's privacy policy, GitHub, the LibreOffice source and the contact address`
- `the About page names LibreOffice, its licence and the commit it is built from`
- `pages need no script and name no upstream project`
- `the privacy page ends with its date in the page language`
- `the app links a page in the interface language or else in English`
- `each page language has a 404 page with root-absolute links home, no script and noindex`

Browser (`e2e/web/site-pages.spec.ts`):

- `About and Privacy open in English, Chinese and Traditional Chinese with no third-party request`
- `the About dialog links both pages in the interface language`
- `the Home panel's footer links both pages in the interface language`
- `the header's About button opens the About dialog`
