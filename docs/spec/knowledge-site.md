<!-- SPDX-License-Identifier: Apache-2.0 -->

# Knowledge site

Search landing pages under gladoffice.com that explain every app, file format and common
conversion, each with a button into the app. Owner decisions, 2026-11-11 and 2026-11-12. The
approved designed samples (`../tmp/intro-samples/design/`, six pages and the icon sheet) are the
visual reference; this spec is what the built site must do.

## Rules

- **Name.** The section is "Knowledge". The top bar has a "Knowledge" link right after
  "Styles", on the app's static pages (About, Privacy, Licences & credits), on the styles site
  and on the Knowledge pages. On a Knowledge page the bar's section reads "/ Knowledge" and
  links to the hub. The site footer has a "Knowledge" link right after "Styles" too, wherever
  it is shown (shell.md, Site footer; owner decision, 2026-11-12).
- **One Astro project.** The site is built inside `apps/styles-site`: the same top bar, About
  dialog, footer, theme switch, language menu and daily palette as the styles site
  (`.cache/chrome.json`, `todayHeadScript`). It has its own Astro configuration
  (`astro.knowledge.config.mjs`: `srcDir` `src/knowledge`, `base` `/`, `outDir`
  `dist-knowledge/`, assets in `_knowledge/`), because its pages live at the site root while
  the styles pages live under `/styles`. `bun run build:knowledge-site`
  (`scripts/build-knowledge.mjs`) gathers the chrome (as the styles build does), runs that
  `astro build`, and writes the sitemaps and `_headers`. It renders nothing with a browser and
  never needs the styles site's renders, so it builds in minutes.
- **Never disagrees with the app.** Which app opens and saves which extension comes from
  `apps/web/src/file-kind.ts` (`editors`, `homeCategories`, `viewerKinds`) at build time, not
  from the page texts. Which conversions a format or an app page lists comes from the
  conversion pages that exist. App names come from the shell dictionary (`label_<kind>`, the
  Home card titles).
- **Verified facts only.** Every statement about GladOffice in a page is backed by a spec, the
  code or a test, and the English content file records where (`src`, below). What the specs
  plan but the app does not do yet is either left out or marked **coming**; a page never says
  a planned thing works. Facts about the outside world (a format's history, who uses it) are
  marked `general:` and kept to what is not in dispute.
- **No thin pages.** A page exists only when it has something of its own to say: a conversion
  page has real steps with that pair's own menu words and options, and says what is kept and
  what changes for that pair (at least one of each, about that pair's formats, not about
  conversion in general); a format page says what the format is and what GladOffice does with
  it. Questions never make a page less thin and are never written to fill one (Questions). A
  conversion the app cannot do today has no page.
- **The GladOffice intro** is on every page, under the hero (owner, 2026-11-13): one lead
  sentence, "GladOffice is a free and open-source office suite that runs in your browser.", and
  a row of four cards, each a Lucide glyph, a short title and one line:
  1. "Nothing leaves your device": "Frontend-only, just static files: the whole app runs on
     your device, so no server ever sees your documents. Everything is local and not
     uploaded."
  2. "No account, no tracking": "Open it and start. There's no sign-up, and nothing counts what
     you do."
  3. "Works offline": "Install it from your browser or as a desktop app, then use it without a
     connection."
  4. "AI only with your key": "AI stays off until you add your own provider's key, and then it
     talks only to that provider."

  The words are site-wide strings (`introLead`, `intro<Card>` and `intro<Card>Text` in
  `src/knowledge/i18n/en.ts`) and the glyphs one list in `components/GladLine.astro`; the
  intro is the only place the suite's promises are stated. Four cards in a row on wide
  screens, two by two on tablets, stacked on phones, by CSS alone, in the theme tokens. An app
  page has no promise badges and no privacy section of its own, and a conversion page no
  privacy block (owner, 2026-11-13); a privacy fact that holds
  only for one app (Code & Text's previews run no scripts and load nothing from other sites)
  is one plain item in that app's `features`.

- **No third-party requests.** Fonts, scripts, styles and pictures come from our own origins,
  like the styles site. Links to other sites open in a new tab with
  `rel="noopener noreferrer"`.
- **Brand.** App names are exactly the app's (Document, Spreadsheet, Presentation, PDF, Design,
  Website & App, Code & Text, Music & Scores, Image, Audio; E-book, Archive, Font, Email,
  Calendar & contacts, Notebook, Video, 3D model). Internal names and the former product name
  never appear. The body text says "the Document app", "the PDF app", never "Docs", "Sheets",
  "the PDF editor" as a product name.

## URLs

| Page            | English                   | Other languages                  |
| --------------- | ------------------------- | -------------------------------- |
| Hub             | `/knowledge`              | `/<lang>/knowledge`              |
| All apps        | `/apps`                   | `/<lang>/apps`                   |
| An app          | `/apps/<slug>`            | `/<lang>/apps/<slug>`            |
| All formats     | `/formats`                | `/<lang>/formats`                |
| A format        | `/formats/<ext>`          | `/<lang>/formats/<ext>`          |
| All conversions | `/convert`                | `/<lang>/convert`                |
| A conversion    | `/convert/<from>-to-<to>` | `/<lang>/convert/<from>-to-<to>` |

- The language segment is the main site's (`/<lang>/about`), not the styles site's.
- **App slugs** are the app's new-link slugs: `doc`, `sheet`, `slides`, `pdf`, `design`,
  `site`, `text`, `music`, `image`, `audio`; viewers by kind id: `ebook`, `archive`, `font`,
  `email`, `calendar`, `notebook`, `video`, `model`. The map to `EditorKind` is one table in
  `src/knowledge/lib/apps.ts` (`doc` → `docs`, `sheet` → `sheets`, `text` → `code`, `image` →
  `picture`, `site` → `design` on a website canvas; the others are the kind id).
- **Format ids** are the lower-case extension without the dot, one page per format, not per
  spelling: `jpg` (not `jpeg`), `tiff`, `heic`, `html`, `md`, `mid`, `yaml`, `azw3`, `gz`. The
  other spellings (`ALIASES` in the icon module) are named on the page and get a redirect
  line in `_redirects` (`/formats/jpeg` → `/formats/jpg`).
- **Conversion ids** are `<from>-to-<to>` with format ids (`heic-to-jpg`, `docx-to-pdf`).
- **Buttons.** The main button of an app page and of a conversion page is "Open <App name>"
  and goes to `https://gladoffice.com/#/new/<slug>` (the site's own origin at build time:
  `/#/new/<slug>`). A format page's button opens the first app that opens the format.
- Files are written one per page (`apps/pdf.html`), as the styles site's
  (`build.format: 'preserve'`).

## Content files

All page texts are data, one JSON file per page and language:

```
apps/styles-site/src/knowledge/content/<lang>/apps/<slug>.json
apps/styles-site/src/knowledge/content/<lang>/formats/<ext>.json
apps/styles-site/src/knowledge/content/<lang>/convert/<from>-to-<to>.json
apps/styles-site/src/knowledge/content/<lang>/pages.json       hub and the three index pages
```

A page exists when its English file exists. Pages written ahead of the feature they describe wait in
`apps/styles-site/src/knowledge/content-held/` (same layout); the build and the tests never read
that folder, and a page moves to `content/` when its feature is merged. The shared words of the templates (section
headings, the GladOffice intro) are the site's own strings,
`src/knowledge/i18n/<lang>.ts`, English the source.

### Text

A text field is plain text with three inline marks and nothing else:

- `**bold**`
- `` `code` `` for an extension, a file name or a menu path's literal
- `[label](target)` for a link. `target` is a page id (`apps/pdf`, `formats/epub`,
  `convert/heic-to-jpg`, `knowledge`, `apps`, `formats`, `convert`), a path of the main site
  (`/styles/`, `/privacy`, `/licenses`) or an `https://` address. Page ids are resolved to the
  page's address in the reader's language; a page id that names no page fails the build.

Menu paths are written with the app's own menu words and a `›` (File › Save As). No HTML, no
headings, no lists inside a text field: lists are arrays.

### Sources

In the English files every item that states a fact has `"src"`: an array of short references,
each a repository path with a place in it (`docs/spec/editors.md › PDF ribbon`,
`apps/pdf/src/app/convert/convertActions.ts toImages`, `e2e/web/new-links.spec.ts`), or
`general: <what and where it is documented>` for a fact about the outside world. `src` is
never rendered and never translated; translated files leave it out. A fact that could not be
verified is not written. `"coming": true` on an item marks a planned thing; its text says
"coming" in words too, and its `src` names the spec that plans it.

### Shapes

`T` is a text field. Fields with `?` are optional. Lengths are guides for a full page, not
padding targets.

```ts
interface Meta {
  /** <title>, 50–65 characters, ends with " | GladOffice" */
  title: string
  /** meta description, 120–160 characters */
  description: string
  h1: string
  /** one or two sentences under the h1 */
  lead: T
}
interface Fact {
  text: T
  src: string[]
  coming?: boolean
}
/** a question with an answer of this page's own (Questions) */
interface Faq {
  q: string
  a: T
  src: string[]
}
interface Section {
  h2: string
  paragraphs?: T[]
  list?: Fact[]
  src?: string[]
}

interface AppPage extends Meta {
  /** three to five format ids for the hero's fan of pages, the best known in the middle */
  fan: string[]
  /** rows of the "At a glance" box after the generated "Opens" and "Saves" rows */
  glance: { label: string; text: T; src: string[] }[]
  /** 6–12 things the app does; `glyph` is a Lucide name from the icon data */
  features: { glyph: string; title: string; text: T; src: string[]; coming?: boolean }[]
  /** free sections after the features (limits, how it compares, browser support) */
  sections?: Section[]
  /** conversions planned but not built; the built ones are listed from the conversion pages */
  comingConversions?: Fact[]
  /** the page's own questions, or left out (Questions) */
  faq?: Faq[]
  /** 3–6 page ids */
  related: string[]
}

interface FormatPage extends Meta {
  /** the format's full name: "Office Open XML document" */
  name: string
  /** the facts box: extension(s), media type, made by, first released, kind of file, standard */
  facts: { label: string; value: T; src: string[] }[]
  /** 2–4 sections: what it is, what is inside, where it is used, its limits */
  sections: Section[]
  /** one line per app that opens it, saying what that app does with it; the list of apps
   *  itself is generated from file-kind.ts and must match */
  apps: { app: string; text: T; src: string[] }[]
  /** a comparison with the formats people confuse it with */
  compare?: { columns: string[]; rows: { label: string; cells: string[] }[]; src: string[] }
  /** the page's own questions, or left out (Questions) */
  faq?: Faq[]
  /** 3–6 format ids or page ids */
  related: string[]
}

interface ConvertPage extends Meta {
  /** the app that does it (slug); its name is on the button */
  app: string
  why: { h2: string; text: T; src: string[] }
  /** 3–5 steps with the app's real menu words */
  steps: { title: string; text: T; src: string[] }[]
  /** what survives the conversion */
  kept: Fact[]
  /** what changes or is lost, honestly */
  changes: Fact[]
  /** free sections (browser support, options, other ways to do it) */
  sections?: Section[]
  /** the page's own questions, or left out (Questions) */
  faq?: Faq[]
  /** 3–6 page ids, mostly neighbouring conversions */
  related: string[]
}

/** pages.json */
interface IndexPages {
  hub: Meta & { sections: Section[] }
  apps: Meta
  formats: Meta
  convert: Meta
}
```

`src/knowledge/lib/schema.ts` holds these types and a validator; the build and the unit tests
run it on every content file.

### Writing rules

- Plain, exact English that translates well: short sentences, the reader as "you", no
  marketing words ("seamless", "powerful", "effortless", "unlock"), no exclamation marks, no
  em-dash asides, no rhetorical questions outside the FAQ's own questions.
- Say what happens, with the app's own words for menus and buttons. Numbers (sizes,
  resolutions, limits, quality) only from the spec or the code.
- Say plainly what does not work: unsupported variants, browsers that cannot decode a format,
  what a conversion loses.
- Never compare with a named competitor. "Online converters upload your file" is allowed as a
  general statement.
- Titles are what people search for: "Convert HEIC to JPG free, in your browser, no upload |
  GladOffice", "DOCX file: what it is and how to open or convert it | GladOffice".
- Every page differs in substance from its neighbours: `png-to-jpg` and `webp-to-jpg` share a
  shape but each says what is particular to its source format (transparency, animation,
  metadata, colour depth).

### Questions

Owner decision, 2026-11-13: a page's questions answer only what that page alone can answer.
The site says everything else once, in its own place.

1. **No question duplicates a conversion page.** "How do I turn a Markdown file into a Word
   document?" belongs to `convert/md-to-docx`, not to the Code & Text page; an app or format
   page lists its conversions already (generated), and a conversion page's questions are about
   its own pair. An answer never sends the reader to another conversion page as its point.
2. **No question about the suite's promises.** Offline use, uploads, privacy, accounts, price,
   open source and the like hold for all of GladOffice and are stated under the hero (the
   GladOffice intro). They are never asked on any page, and there are no
   shared answers.
3. **No question repeats the page itself.** Not the hero (the lead, the "Open" button), the "At
   a glance" box, the facts box, the steps, or the generated lists: "Which files can Code &
   Text open?" repeats the Opens row; "How do I convert HEIC to JPG?" repeats the steps; "What
   is an EPUB file?" repeats the lead.
4. **As many as are the page's own, or none.** There is no count (owner, 2026-11-13, replacing
   the first "two to four"): a page has every question whose answer is specific to that page
   (its format's quirks, the pair's options and pitfalls, the app's limits), one or many, and
   no other. A page with none leaves out `faq`; its questions section and its `FAQPage` data
   are then not shown. Questions are never written to fill a page.

The validator checks what can be checked mechanically: an empty `faq` list (leave the field
out instead); no question matches the suite-wide patterns (`SUITE_QUESTION` in `lib/questions.ts`: offline,
upload, account or sign-up, free or price, open source, tracking, privacy); an app or format
page's answer links to no conversion page, and its question does not ask to turn one format
into another when a conversion page exists for that pair; a conversion page's answer links to
no other conversion page; no app page asks which files it opens, no format page asks what the
format is, no conversion page asks how to convert; and no answer is mostly the words of the
page's lead, a glance row or a facts row.

## Page templates

The four templates follow the samples section by section. All take their accent from the
page's kind or category colour (`kindTheme`), in light and dark; the bar and the page frame
take the daily palette.

- **App** (`apps-pdf.html`, `apps-ebook.html`): breadcrumb; hero (h1, lead, "Open <App>"
  button, and under them a fan of three to five format icons around the app tile; beside them
  the "At a glance" box with the generated Opens and Saves rows and the page's own rows); the GladOffice intro;
  features grid; free sections; conversions (generated: every conversion page whose `app` is
  this app, as icon pairs; then the coming ones as text); questions (left out
  when the page has none, Questions); related; end
  call with the button.
- **Format** (`formats-epub.html`): breadcrumb; hero (icon pile, h1 the extension in capitals
  with the full name, lead, button into the first app that opens it; facts box); the
  GladOffice intro; sections; apps that open it (generated from `editors` and the File › Open with
  choices, `editorChoiceFor`, the default app first; tiles with the page's line for
  each); conversions from and to it (generated from the conversion pages); comparison table;
  questions (when there are any); related formats; end call.
- **Conversion** (`convert-heic-to-jpg.html`, `convert-docx-to-pdf.html`): breadcrumb; hero
  (h1, the pair large under it, lead, button, the same source's other conversions; Conversion
  diagrams); the GladOffice intro;
  why; numbered steps; kept and changes side by side; free sections; questions (when there are any); related conversions; links to both format pages and
  the app page (generated);
  end call.
- **Index pages.** `/apps`: the ten editors, then the eight viewers, each tile with its name
  and one line (the page's `description` shortened by the template to the `lead`'s first
  sentence). `/formats`: formats by category, each an icon and its name. `/convert`:
  conversions by the source format's category, as icon pairs. `/knowledge`: the hub: a short
  introduction, the three ways in (apps, formats, conversions) with their counts, and the
  most common pages of each.
- Every page ends with the styles site's footer.

**App hero** (owner, 2026-11-13). The two columns end at the same height on a desktop
screen (1280–1440 px), the picture band under the text taking up the difference, and the
whole hero fits a 1440 × 900 screen; on narrow screens they stack (text, picture, facts). The
Opens and Saves rows show at most six formats as chips (`shortChips`, `lib/parts.ts`): the
page's `fan` formats first, then the formats that have a page, each group in file-kind's
order. The rest sit behind a last chip "+N more", a `<details>` that opens in place without
script; a row of seven shows all seven.

### Conversion diagrams

Owner decision, 2026-11-13: conversions are also drawn, with the site's own format icons,
arrows and dashed boxes per kind, in the kind colours and the theme tokens. Everything is
generated from the conversion pages (`MODEL.conversionMap`, `conversionsFrom`,
`conversionsTo`); there is no hand list.

- **The conversion map** on `/convert`, between the GladOffice intro and the lists: every
  format that a conversion page starts or ends at, in one dashed box per kind (the icon
  module's categories, in their order), each box tinted with its kind's colour. A format that
  converts to something is a button (`aria-pressed`); choosing it (click, tap, Enter or Space)
  highlights the formats it converts to, draws an arrow from it to each of them (an SVG over
  the map), dims the rest, and turns each highlighted format into a link to that conversion's
  page. Choosing it again or pressing Escape clears the choice. A polite live region says what
  was chosen ("PNG converts to 8 formats: …") and when it is cleared. The map's script is
  small, inline and on this page only; its data is a JSON block in the page. Without script
  the map stays hidden and the page is the lists, which are always there, as before.
- **A format page** draws its conversions without script: a dashed box of the formats that
  convert to it on the left, the format's own icon in the middle, a dashed box of the formats
  it converts to on the right, joined by a line with an arrowhead each way; each icon links to
  its conversion page. A side with no conversions is left out. On narrow screens the three
  parts stack, joined by downward arrows. The lists with each conversion's line follow it,
  as text: the diagram has drawn the icons.
- **A conversion page** shows the pair large under the h1, the source's icon, a thick arrow,
  the result's icon (`role="img"`, named "HEIC to JPG"); the hero's right column is then the
  "At a glance" box alone. Under the button a row "The same file can also become:" links to
  the other conversions from the same source, as icons; it is left out when there are none.

### Icons

`src/knowledge/lib/format-icon.ts` is the samples' `format-icon.mjs` as a build module (pure
functions that return SVG text; glyph and letter outlines from `format-icon-data`, generated
by `scripts/make-icon-data.mjs` from `node_modules/lucide` and the Barlow Semi Condensed face
of the font site; Lucide ISC, Barlow OFL, both recorded in `ASSET-MODIFICATIONS.md`). One
folded page per format in its category's colour, shaded per format inside the category; under
48 px the small cut. App tiles are the app's kind tiles; viewer tiles have the soft colours
of the samples' table (`APPS`). No icon files are written, so the file count stays one HTML
file per page.

Each distinct icon is drawn once per page: the page refers to it with
`<svg …><use href="#ki-…"/></svg>`, and a hidden `<svg>` sheet of `<symbol>`s at the top of
`<body>` holds the drawing. The symbol id encodes the icon's inputs (`ki-fl-epub` a format
icon of 48 px and up, `ki-fs-epub` the small cut, `ki-fsb-epub` the blank small page of a
chip, `ki-t-pdf` an app tile, `ki-g-check` a glyph), so ids are unique per page by
construction; the layout renders the page's body, collects the ids it refers to and writes
their symbols (`iconSheet`). The icon module keeps its pure functions: `formatIcon` returns a whole inline SVG (the hero
art, drawn once, stays inline); `formatIconUse`, `appTileUse` and `glyphUse` return the
reference.

Every format id with a page is listed in the icon module's category table; a test checks it.
The glyph data holds the category and app glyphs and every `glyph` a content file names
(`scripts/make-icon-data.mjs` collects them); a name Lucide does not have fails the build.

## Languages

The 21 site languages (`SITE_LANGS`). English content is the source. A page in another
language is built from `content/<lang>/…` when that file exists, else from the English file:

- A **translated** page has `<html lang>` of its language, its own canonical address, and is
  listed in `hreflang` and in its language's sitemap.
- A **fallback** page (no file in its language) shows the bar, footer and template words in
  its language where translated and the English body in an element with `lang="en"
dir="ltr"`; its canonical address is the English page; it has no `hreflang` lines of its
  own and is in no sitemap.
- `hreflang` on any page lists English, `x-default` (English) and exactly the languages that
  have a translated file for that page.
- Traditional Chinese content is generated from Simplified Chinese (`tools/zh-tw.mjs`), never
  translated.
- Translation is a later step (a Sonnet translator with `docs/spec/i18n.md`'s glossary);
  nothing in this spec is translated by the coordinating model. Until then the new interface
  strings (`navKnowledge` and `src/knowledge/i18n`) hold the English text in every dictionary,
  which `tools/i18n-untranslated.mjs` lists.

## Search engines

- **Head.** `<title>`, description, canonical, Open Graph (`og:type` `website`, site name,
  title, description, url, locale and the alternates of the translated languages), a Twitter
  `summary` card. `og:image` is the main site's share picture (`OG_IMAGE`) until the site
  draws its own (coming).
- **JSON-LD**, one `@graph` per page, `<` escaped: `BreadcrumbList` on every page. App:
  `SoftwareApplication` (`applicationCategory`, `operatingSystem` "Web browser", `offers`
  price 0, `isAccessibleForFree`, `featureList` from the features' titles) and `FAQPage`.
  Format: `TechArticle` (`about` the format with its name, extension and media type) and
  `FAQPage`. Conversion: `HowTo` (the steps) and `FAQPage`. `FAQPage` only when the page has
  questions. Index pages and the hub:
  `CollectionPage` with an `ItemList`.
- **Sitemaps.** `sitemap-knowledge-<lang>.xml` at the site root for each language that has at
  least one translated page (English always), each URL with its `hreflang` alternates;
  `/sitemap.xml` lists them beside the app's and the styles site's.
- The hub and the index pages are indexed.

## Build and hosting

- `dist-knowledge/` is laid out like the main site's `dist/` (`knowledge.html`, `apps.html`,
  `apps/pdf.html`, `de/apps/pdf.html`, `_knowledge/…`, `sitemap-knowledge-en.xml`, `_headers`,
  `_redirects` lines for the alias spellings). A deploy merges it into the one static-assets
  project (`docs/spec/architecture.md` › Hosting decision); the merge into `dist/` is part of
  the deploy tool when that project exists and is not built now.
- **File count.** One HTML file per page and language, one stylesheet, no per-page assets:
  pages × 21 + a few. With about 230 pages that is about 4,900 files; the build prints the
  count and a test refuses more than 9,000.
- **Page weight.** Landing pages stay light: the typical (median) English format and
  conversion page under 60 KB of HTML and none over 100 KB (a format that is a hub, such as
  PDF, lists dozens of conversions), the conversions index (`/convert`)
  under 400 KB, and `dist-knowledge/` under 400 MB. The build prints the sizes and the largest
  pages and fails over these numbers; the test `a knowledge page stays under its weight
budget` checks the built site when it is there. The target for the whole site is 250 MB:
  the main site's chrome (top bar with the logo, About dialog, footer with the logo again,
  the theme and page scripts inline) is about 38 KB of every page, about 230 MB over the
  site's 6,000 files, so the site reaches 250 MB only once that chrome is lighter (for example
  its scripts as cached files and the logo drawn once); that chrome is shared with the style
  site and changes there.
- **Headers.** The same security headers and content security policy scheme as the styles
  site (inline scripts allowed by hash), for `/knowledge`, `/apps*`, `/formats*`, `/convert*`
  and their language paths; `_knowledge/*` is immutable.
- Local review: `node apps/styles-site/scripts/build-knowledge.mjs --local-assets` (the fonts
  from the repository on the site's own origin) and
  `node tools/serve-static.mjs dist-knowledge <port> --pages`; end-to-end tests:
  `e2e/styles-site/knowledge.config.ts` (port 4900).
- **Links to pages that do not exist** fail the build. `GLADOFFICE_KNOWLEDGE_ALLOW_MISSING=1`
  shows such a link as its plain label and lists them at the end of the build (while content
  is merged in parts). Generated links (format chips, a conversion page's format and app
  links) are made only to pages that exist.
- **Today's style.** The build takes today's head script from the style site's data of the
  same build (`apps/styles-site/.cache/site-data.json`, `src/lib/today-build.ts`), so both sites
  name the same theme sheets under `/styles/t/`; built alone, the pages keep the default look.
- **Header look** (owner, 2026-11-12): the top bar's site links have a rounded hover
  background and "Open GladOffice" is a pill in the text colour. The rules live with the bar
  (`apps/web/src/topbar.css`, class `site-nav-open` from `apps/web/src/topbar.ts`), so the
  app's static pages, the styles site and the Knowledge site all get them.

## Page list

Apps: the 18 slugs above.

Formats (one page each): `docx doc docm dotx odt rtf` · `xlsx xls xlsm xlsb xltx csv tsv ods` ·
`pptx ppt pptm ppsx potx odp key` · `pdf` · `png jpg webp gif avif tiff psd bmp ico heic` ·
`svg glad` · `mp3 wav m4a flac ogg aac opus` · `musicxml mxl mid abc gladmusic` ·
`mp4 webm mov m4v` · `epub mobi azw3 fb2 cbz` · `zip 7z tar gz` · `ttf otf woff woff2` ·
`eml msg` · `ics vcf` · `ipynb` · `glb gltf obj stl` ·
`md txt html css js ts json xml yaml toml py sql srt vtt tex ini log sh`.

Conversions: the common directions the app does today, decided per area while writing (each
checked against the code); the list is the set of files in `content/en/convert/`.

## Acceptance (test names)

Unit (`apps/styles-site/tests/knowledge*.test.ts`):

- `every knowledge content file matches its schema`
- `every English fact names a source`
- `a page has any number of its own questions, or none`
- `no question asks about a promise of the whole suite`
- `no question duplicates a conversion page`
- `no question repeats the page's hero, glance or facts`
- `every knowledge link names a page that exists`
- `every app slug maps to an editor kind and a new link`
- `an app page lists the extensions file-kind gives its editor`
- `a format page's apps are the editors that open its extension`
- `a format page lists the conversions that have a page`
- `an app's Opens row shows six common formats and the rest behind +N more`
- `the conversion map lists every format of every conversion page once, in its kind's box`
- `every format with a page has an icon category`
- `every glyph a page names is in the icon data`
- `a conversion page names two formats and an app that exist`
- `app names are the shell's names`
- `no page text names an internal project or the former product name`
- `a fallback page has the English canonical and no hreflang of its own`
- `hreflang lists only the translated languages`
- `the knowledge sitemap lists translated pages only`
- `the text marks render links, bold and code and nothing else`
- `the format icon is the same SVG for the same input`
- `titles and descriptions are unique across the site`
- `the built site stays under the file budget`
- `a knowledge page stays under its weight budget`
- `each icon is drawn once per page and every reference has its symbol`
- `the top bar and the site footer have a Knowledge link after Styles`

End to end (`e2e/styles-site/knowledge.spec.ts`, against `dist-knowledge` on a port from
4900 to 4929):

- `an app page shows its hero, features, conversions and FAQ`
- `an app page's hero fits a 1440 x 900 screen with both columns ending together`
- `the Open button goes to the app's new link`
- `a format page links to its apps and conversions`
- `a conversion page shows steps, kept and changes`
- `the conversion map highlights a format's targets as links and clears with Escape`
- `without script the conversion map is hidden and the lists remain`
- `a format page draws its conversions as linked icons`
- `the knowledge pages follow the theme switch`
- `no knowledge page scrolls sideways at 390 px`
- `the language menu opens the same page in another language`
- `a knowledge page makes no request to another origin`
- `the JSON-LD of each page type parses and names its type`
