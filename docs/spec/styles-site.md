<!-- SPDX-License-Identifier: Apache-2.0 -->

# The style site: styles.gladoffice.com

Owner decisions, 2026-10-28. A static site with one page for every visual style of the
catalogue (stylepick.md §3) in ten languages: what the style looks like (its colours, fonts,
sample pictures and a live website made in it) and every GladOffice template that lists it,
each a link that opens the template in the app. It is a separate Cloudflare Pages project
beside the app (architecture.md, Build and hosting), built from the repository's data.

## Build and hosting

- **App and output.** `apps/styles-site` (`@gladoffice/styles-site`), an Astro site with
  `output: 'static'`. `bun run build:styles-site` (`apps/styles-site/scripts/build.mjs`)
  renders what is missing (Renders, below), runs `astro build` into `dist-styles/` and
  writes its `_headers`. Every page is plain HTML that reads without JavaScript; the only
  islands are the header's search box and the home page's browser (Svelte 5 with runes),
  which enhance pages that already list everything.
- **Addresses** (build-time variables, production defaults):
  - `GLADOFFICE_STYLES_URL`, `https://styles.gladoffice.com/`: canonical and `hreflang` links.
  - `GLADOFFICE_SITE_URL`, `https://gladoffice.com/`: the app the template links open.
  - `GLADOFFICE_IMAGES_URL`, `https://img0.gladoffice.com/,https://img1.gladoffice.com/`: the
    picture sites (architecture.md, Pictures site); a picture's site follows its name
    (`pictureSite`), its thumbnail is `<site>thumb/<name>`.
  - `GLADOFFICE_FONTS_URL`, `https://font0.gladoffice.com/`: the font site.
  - `GLADOFFICE_STYLES_THUMBS_URL`: where the template thumbnails are served. Unset (local
    and test builds), they are in the site's own `thumb/` folder. A deploy sets it to
    `https://thumb0.gladoffice.com/` and publishes `dist-styles-thumb/` there, with a
    `_headers` file like the picture site's (CORS for every file, `Cross-Origin-Resource-Policy:
same-site`, `Cache-Control: no-cache`): about 11,000 pages and 1,000 previews leave no
    room under the 20,000-file limit of one Pages project for 10,000 thumbnails. When the
    thumbnail site fills, `thumb1` takes the next ones, as the template sites do.
  - `GLADOFFICE_STYLES_PREVIEWS_URL`: where the live previews are served (owner decision,
    2026-10-31). Unset (local and test builds), they are in the site's own `preview/` folder,
    so the site works from one server. A deploy sets it to `https://preview0.gladoffice.com/`
    and publishes `dist-styles-preview/` there: about 7,800 previews (every website hero in
    each of its languages, Live preview) would not fit beside the pages. Its `_headers` gives
    every file the preview's own Content-Security-Policy, whose `frame-ancestors` names the
    style site (`GLADOFFICE_STYLES_URL`'s origin), and the style site's `frame-src` names the
    preview site. The previews are documents shown in a frame, never fetched, so they need no
    CORS headers. The build counts the files of each site (`dist-styles`, `dist-styles-thumb`,
    `dist-styles-preview`) and warns above 20,000.
- **URLs.** English at the root, every other language under its code: `/` and
  `/<style-id>` (`index.html`, `<style-id>.html`), `/zh/`, `/zh/<style-id>`, `/zh-TW/…`; the
  home's further pages are `/page/<n>` (`page/<n>.html`), `/zh/page/<n>`… (Home, below). Every
  path the site builds comes from one module, `apps/styles-site/src/lib/urls.ts` (`SITE_BASE`,
  `langRoot`, `pagePath`, `listPath`, `browseUrl`, `familyLink`, `facetLink`), so the site can
  move under a prefix (`/styles/`) by changing `SITE_BASE`.
  Cloudflare Pages serves `<id>.html` at `/<id>`; elsewhere add the extension
  (`apps/styles-site/STATIC-HOSTING.md`). A `404.html` per language answers a missing path.
- **No third-party requests.** Pages load only their own origin, our picture sites, our
  font site and our thumbnail site. Fonts: only the page style's two families from the font
  site, else the system's. External links are links, never loads, and open in a new tab
  (`target="_blank" rel="noopener noreferrer"`). The `_headers` file sets a
  Content-Security-Policy that allows exactly those origins and the inline scripts by their
  SHA-256 hashes.

## Languages

English, French, Simplified Chinese, Traditional Chinese, German, Spanish, Japanese,
Korean, Portuguese and Italian (`SITE_LANGS`, in this order), the languages of the style
descriptions (stylepick.md §7.2). The site's own strings are `apps/styles-site/src/i18n/<lang>.ts`,
English the source, the others translated by Codex `gpt-6.1-sol` at xhigh with i18n.md's
glossary; `zh-TW.ts` is generated from `zh.ts` (`tools/zh-tw.mjs`). Style names and search
terms come from `packages/templates/styles` (English from `styles.json` and stylepick's
keywords), category, era and use names from stylepick's taxonomy, template names from the
catalogue (the template's own name where it has none in the page's language), category
labels from the artboard dictionaries; Traditional Chinese is converted from Simplified
at build time wherever a source has no zh-TW. The description is
`packages/stylepick/data/descriptions/<lang>.json` (stylepick.md §7.2); until that data lands
a page leaves the description out, and it shows up on the next build with no code change.

## Pages

Every page has a `<title>`, a description, a canonical link to its production URL and
`hreflang` alternates for every language plus `x-default` (English). The header holds the
brand (to the site's home), the search box, a language switch (a native disclosure of
real links to the same page in every language, each in its own script) and the theme
toggle; it is the same on every page.

- **Home** (`/`, `/zh/`…), in the neutral GladOffice look (`packages/ui/src/tokens.css`):
  a headline with the number of styles over a scattered wall of style pictures; the family
  tabs (the taxonomy's top level); then the styles, 48 to a page, grouped by family, each a
  card with its name and its still-life thumbnail (Browsing the styles, below).
- **Search** (an island over a prebuilt index, `search-<lang>.json`, fetched on first focus):
  matches the style's name and other names in the page's language and in English, folded
  for case and accents, and shows the matches as links. On a style page it sits in the
  header; Enter opens the first match. On Home the browser's own search box takes its place
  (the header's is hidden once the browser runs); without JavaScript the header's form
  sends `?q=` to Home, which the browser reads.
- **Style page** (`/<style-id>`): the style's name, its other names (the i18n terms), family
  and category, era and uses, the description, its showcase pictures (still life,
  landscape and person where it has one) shown large, its colours (both sets) and fonts named,
  the live preview (below), and **all** templates that list the style, each a card with its
  thumbnail, its name in the page's language when it has one, and its category. A card
  links to `<site>/new?template=<id>&lang=<page lang>` (shell.md, Deep links); a second link,
  Preview, to `<site>/?lang=<page lang>#/templates/<id>`. Both open in a new tab.
  - _Facts are filters_ (owner decision, 2026-10-31). The family, the sub-category, each era
    and each use the page names is a link to Home in the page's language with that filter
    in the address (`familyLink`, `facetLink`: `/?era=1920s`, `/zh/?use=culture-arts`); a
    list (two uses) has one link per value. A family or sub-category link goes to the static
    page where the family starts (`/page/3?family=painting&sub=oil#f-painting`), so it lands
    on that family without JavaScript too.
  - _Defaults note._ Under the colours a short muted line says the fonts and colours above
    are the style's defaults and can be changed in the GladOffice editor (`defaultsNote`).
  - _Prompt_ (owner decision, 2026-10-31). The style's prompt for an AI, exactly what the
    app's picker copies with Copy prompt (`stylePrompt` over `promptData`, purpose `user`,
    packages/stylepick/src/prompt; stylepick.md 8.1), made at build time in the page's
    language (languages without prompt strings get the English prompt with its "answer in
    the user's language" line, as in the app). The prompt does not change with the document
    kind for this purpose, so the page offers no kind choice. It is shown in a scrolling
    pre-wrapped box, readable and selectable without JavaScript; with JavaScript a Copy
    prompt button copies it (the Clipboard API, then "Copied"; where that fails the text is
    selected instead).
  - _Similar styles._ Eight style cards (Home's card markup) linking to the styles the
    picker calls similar (`similar(id, n)`, packages/stylepick/src/picker/browse.ts: same
    sub-category, then same family, then the nearest temperament), computed at build time.
  - _Templates note._ Under the template cards a short muted line says each template is
    shown in its original language and colours, and that the GladOffice editor changes both
    (`templatesNote`).

### Browsing the styles

Owner decision, 2026-10-31: Home is a search and filter over every style, like the app's
style picker (editors.md, Style picker), with the same filters and the same names for them.

- **Filters.** Family (the tabs), sub-category, era, region, use, complexity ("up to n") and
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
- **Pages.** 48 styles to a page, in the static order (families in taxonomy order, styles by
  their name in the page's language); without a query the results keep their family
  headings. A pager (Previous, page numbers, Next) under the list; changing a filter or the
  query goes back to page 1.
- **The address.** Every filter has its own query parameter, by stable id, never a label:
  `q`, `family`, `sub` (a sub-category of `family`), `era`, `region`, `use`, `complexity`
  (1–5), `mood` (`boldness:2,luminance:-1`) and `page` (from 2). Unfiltered, page n's
  address is the static page itself (`/page/<n>`). Each change pushes a history entry, Back
  and Forward restore the state, and an address opened directly or shared opens with its
  filters selected (on a phone, with the filter panel open).
- **Index.** The browser reads `browse-<lang>.json` (one row per style in the static order:
  id, name, family and sub-category, eras, region groups, uses, complexity, temperament,
  still-life picture and the card's two colour sets), fetched when the browser starts, and
  `search-<lang>.json` only for a query. The option names travel with the page.
- **Without JavaScript** (and for search engines): the same list as static pages, `/`,
  `/page/2` … `/page/<last>` in every language, each with its own title and description
  ("page n of m"), a self-canonical link, `hreflang` alternates of the same page number and
  `rel="prev"`/`rel="next"`; together they link every style page. The filter panel is not
  shown; the family tabs link the static page where each family starts.
- **Phone width.** The filter panel folds behind a Filters button (with the number of
  active filters); 16 px gutters and no horizontal scroll from 320 px.

### Each style page wears its own style

At build time each style's own design (stylepick's prompt data: the style's light and dark
role colours, its heading and body fonts, its corner radius, outline and shadow, its line
kind; stylepick.md 8.1, 5.10) becomes CSS variables on that page (`--s-ground`, `--s-surface`,
`--s-text`, `--s-muted`, `--s-primary`, `--s-accent`, `--s-accent2`, `--s-line`,
`--s-font-display`, `--s-font-body`, `--s-radius`, `--s-border`, `--s-shadow`). All site CSS
is written against these variables, with `tokens.css` as the fallback; no component has a
raw colour. The light set applies in light mode and the dark set in dark mode (the system's,
or the choice saved in this origin's `localStorage['gladoffice-theme']` by the page's toggle).
Text colours are checked at build time against their grounds (4.5:1 for text, 3:1 for large
text and accents) and nudged toward the text end until they pass.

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
template has it, else English, else the template's own text (`defaultPreviewLang`,
`apps/styles-site/src/lib/preview.mjs`); a German, Portuguese or Italian page thus shows the
English translation unless the template is written in that language. The iframe's `src` is
that default, so a page read without JavaScript shows it.

**The preview bar.** Above the frame a bar names the template and holds, from left to right
after the name, a full-screen button, a colour-scheme button and "Use this template". The
name truncates and the buttons stay, from 320 px wide. Both buttons are added by the page's
script, so a page read without JavaScript shows only the name and the link.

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
- _Language._ A native `<select>` after the name lists the languages the preview exists
  in, each named in its own language and script (`lang` on each option), the shown one
  selected. Choosing one loads that language's copy into the frame; the frame keeps the
  scheme the bar shows (the page sends it again when the frame loads). It is hidden
  without JavaScript and when the template has one language only. On a narrow bar the name
  truncates first, then the selector. "Use this template" follows the choice: a
  translation opens the app in that language (`lang=<choice>`, so the app applies the same
  translation); the template's own text keeps the page-language link.
- _Full screen._ The button puts the whole frame, bar and preview, into full screen (the
  Fullscreen API on the frame); the preview fills the screen under the bar. In full screen
  the button reads "Exit full screen", and leaving by Esc updates it too. Where the browser
  has no Fullscreen API for elements (Safari on iPhone) the button stays hidden.

### Pictures lightbox

Each of a style page's showcase pictures is a link to the full picture (the same file the
page shows, from the picture site), so it works without JavaScript. With JavaScript a plain
click opens it large in a lightbox (a modal `<dialog>`): Previous and Next buttons and the
left and right arrow keys step through the page's pictures, wrapping round, with "2 / 3"
beside them; a ✕ button, Esc and a click outside the picture close it. Focus moves into the
lightbox and returns to the picture that opened it, and the page does not scroll behind it.
A modified click (new tab, new window) is left to the browser.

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

## Theme, layout and brand

Light and dark follow the system until the reader chooses with the toggle (stored in
`localStorage['gladoffice-theme']` on this origin, read by a tiny inline head script before
the first paint, in try/catch). Pages read well from 320 px wide, every button and link has
a pointer cursor, and the brand is GladOffice: internal project names never appear.

## Acceptance (test names)

Build (`apps/styles-site/tests/build.test.ts`, against a built `dist-styles/`):

- `every style has a page in every language`
- `every page has a title, a description, a canonical link and complete hreflang alternates`
- `the language switch links the same page in every language`
- `pages load nothing from third-party origins and external links open in a new tab`
- `a style page lists every template of the style with links to the app in the page language`
- `a style page carries its own colours and fonts and one of the compositions`
- `the CSP allows the inline scripts by hash`
- `the static home pages list every style once, with prev and next links`

Unit (`apps/styles-site/tests/*.test.ts`):

- `the hero is the website that lists the style earliest, else a poster or another template`
- `a website template already shown by another style is used only when none is left`
- `a new website template is picked up without a code change`
- `each family maps to a composition and loud styles take the louder arrangement`
- `style text colours meet contrast in both schemes`
- `search finds a style by any of its names, folded`
- `the browse index holds every style in the static order with its facets`
- `filters narrow the rows as the picker's do`
- `the address holds the filters by id and reads them back`
- `the static pages split the styles 48 to a page`
- `site paths all come from one base`
- `a style page's prompt is the picker's and its similar styles the picker's`
- `every language has every English key with the same placeholders`
- `the copied preview hides its own scheme toggle and takes the scheme from its parent`
- `the preview's languages are its own and its listed translations, original first`
- `the page shows its own language, else English, else the original`
- `a preview in a language is the template as the app opens it in that language`
- `a changed translation redoes only the previews that use it`
- `an old preview cache moves to the original's language folder`
- `the previews go to their own site when it is set, else under preview/`
- `the preview site's policy lets only the style site frame it`

Browser (`e2e/styles-site/styles-site.spec.ts`, Chromium, against the built site served on
port 4263):

- `search finds a style and opens its page`
- `a template card links to the app with the template and the page language`
- `a style page reads without JavaScript and switches language`
- `the theme toggle switches the style's light and dark colours`
- `pages fit a 320 px wide screen`
- `the preview bar switches the preview's colour scheme`
- `the preview goes full screen with its bar and back`
- `a top picture opens the lightbox; next, previous, Esc, ✕ and a click outside work`
- `the preview language selector swaps the preview and keeps its scheme`
- `a filter narrows the styles and Back restores them`
- `the home search box finds styles by name`
- `the pager moves through the pages`
- `a shared address opens with its filters selected`
- `without JavaScript the static pages link every style`
- `on a phone the filters fold behind a button`
- `a style page's facts link to Home with their filter`
- `a style page notes that its defaults and its templates can be changed`
- `a style page shows its prompt, copies it, and links similar styles`

Build, also: `every preview language is copied with the preview bar`.
