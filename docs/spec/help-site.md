<!-- SPDX-License-Identifier: Apache-2.0 -->

# Help site

Search landing pages under gladoffice.com/help that explain every app, file format and common
conversion, each with a button into the app. Owner decisions, 2026-11-11 and 2026-11-12. The
approved designed samples (`../tmp/intro-samples/design/`, six pages and the icon sheet) are the
visual reference; this spec is what the built site must do.

**Help, not Knowledge** (owner decision, 2026-12-01). The site has exactly two information
sections: `/help`, for users, in 21 languages (this site, called Knowledge until this
decision), and `/docs`, for developers and AI agents ([docs-site.md](docs-site.md)). There is
no separate "knowledge" name any more: the section, its strings, its files, its Worker, its
scripts and its identifiers are all named Help. Everything of the site lives under `/help`,
the language first (`/de/help/…`, URLs, below), as on the style site.

## Rules

- **Name.** The section is "Help". The top bar has a "Help" link right after "Styles", then a
  "Docs" link to the developer docs (the site links' order: Styles, Help, Docs, Licenses,
  Privacy, About, Open GladOffice; owner decisions 2026-11-20 and 2026-12-01), on the app's
  static pages (About, Privacy, Licences & credits), on the styles site, on the Help pages and
  on the docs. On a Help page the bar's section reads "/ Help" and links to the hub. The site
  footer has a "Help" link right after "Styles" too, wherever it is shown, and the app's
  Information menu lists Help in the same place (shell.md, Site footer; owner decision,
  2026-11-12). The Docs link is in the top bar only.
- **Help menu** (owner decision, 2026-11-16). On the Help pages only, the top bar's
  "Help" link has a dropdown with "Apps", "File formats", "Conversions" and "Guides" (the
  Help strings `wayApps`, `wayFormats`, `crumbConvert`, `wayGuides`), linking to the three
  index pages in the page's language (`/help/apps`, `/de/help/apps`…) and to the hub's list
  of guides (`/help#guides`; Guide pages, owner decision 2026-12-01). It follows the WAI
  disclosure-navigation pattern: "Help" stays a link to the hub; a small chevron button
  beside it (`aria-expanded`, `aria-controls`, named "Help") opens and closes the menu on a
  click, a tap, Enter or Space. Hovering the link or the button opens it, and so does focus
  anywhere in the group (CSS `:hover` and `:focus-within`, so it works without script: the hub
  link still works and Tab reaches the menu's links). Escape closes it and returns focus to the
  button; a press outside or focus leaving the group closes it. In the phone menu (1050 px and
  narrower) the three links are listed indented under "Help" and the button is hidden.
  Targets are at least 44 px on a coarse pointer; theme tokens only; nothing scrolls sideways
  at 390 px. The markup is added to the rendered bar at build time
  (`withSectionMenu` in `apps/web/config/site-pages.ts`, from `sectionChrome`'s `menu`
  option, filled by `apps/styles-site/scripts/help-data.ts`), so the app's own top bar,
  `TopBar.svelte`, and its first-load bundle carry none of it; the classes' CSS lives with the
  bar (`apps/web/src/topbar.css`). The behaviour is a few lines
  (`apps/web/site/site-menu.js`) that only the Help pages' and the docs' script carries (the
  cached `/help/_assets/site.<hash>.js`), so the static pages' inline script, whose hash their
  CSP names, is unchanged. The app's static pages, the style site and the docs pass no menu.
- **One Astro project.** The site is built inside `apps/styles-site`: the same top bar (with
  Download & storage and no Information menu or About dialog, owner decision 2026-11-20;
  shell.md, Header), footer, theme switch, language menu and daily palette as the styles site
  (`.cache/chrome.json`, `todayHeadScript`). It has its own Astro configuration
  (`astro.help.config.mjs`: `srcDir` `src/help`, `base` `/`, `outDir` `dist-help/`, assets in
  `help/_assets/`), because its language folders come before the section (`de/help/…`), which
  Astro's `base` cannot express. `bun run build:help-site` (`scripts/build-help.mjs`) gathers
  the chrome (as the styles build does), runs that `astro build`, and writes `_redirects` and
  `_headers`. It renders nothing with a browser and never needs the styles site's renders, so
  it builds in minutes.
- **Technical specification.** The format page of each of GladOffice's own formats (`glad`,
  `gladdoc`, `gladsheet`, `gladmusic`) keeps its short intro for people and gains a
  "Technical specification" line (`technicalSpec`) under its button, a link to
  `/docs/file-formats/<id>` on the developer docs (`specPathOf`, `src/docs/lib/links.ts`). The
  docs are English until a language is delivered (docs-site.md, Languages), so the link is the
  English page, marked `hreflang="en"` (owner decision, 2026-12-01).
- **Never disagrees with the app.** Which app opens, saves and exports which extension comes
  from `apps/web/src/file-kind.ts` (`editors`, `homeCategories`, `viewerKinds`) at build time,
  not from the page texts: an editor's three lists are its Home card's (`opens`, `saves`,
  `exports`; shell.md, Format bubbles), a viewer opens its kind's extensions, saves nothing and
  exports what its Save As converts to (the conversion table) and its `alsoExports` (the Video
  viewer's frame `.png`). `APPS.formatsOf(slug)`
  (`lib/apps.ts`) gives them; no page carries a hand-written list of its formats (owner
  decision, 2026-11-24: the glance rows that listed exports were removed in every language). Which conversions the app does comes from the conversion table,
  `@gladoffice/platform/conversions` (conversions.md, 10.1), generated from the shell registry
  and every editor's and viewer's own lists: `scripts/help-data.ts` reads it into
  `.cache/help.json` as pairs (`readCapabilities`, `lib/app-data.ts`: each kind's sources,
  that is what it opens, what Open with gives it and what a target names in `from`, to each
  target its lists allow for that source; the Alpha switches, 3D off; Export "images" counts as
  PNG; pictures to PDF is the PDF editor's). The conversion maps and an app's Saves row (its
  Home card formats, then every format the table says it writes) come from it; the lists under
  the maps are the conversion pages. Every conversion page's pair is in the table, done by the
  page's app (`appDoes`, `lib/apps.ts`: Presentation also does a `.glad` deck's), and a format
  that some app opens but none writes, its own file included, is open-only (`isOpenOnly`). App
  names come from the shell dictionary (`label_<kind>`, the Home card titles). Tests: `every
conversion page's pair is a real capability`, `an open-only format is never a target and the
map marks it`.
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
- **The GladOffice intro** is on every page (owner, 2026-11-13): one lead
  sentence, "GladOffice is a free and open-source office suite that runs in your browser.", and
  four cards, each a Lucide glyph, a short title and one line:
  1. "Nothing leaves your device": "Frontend-only, just static files: the whole app runs on
     your device, so no server ever sees your documents. Everything is local and not
     uploaded."
  2. "No account, no tracking": "Open it and start. There's no sign-up, and nothing counts what
     you do."
  3. "Works offline": "[Install it](/#/install) from your browser or as a desktop app, then use
     it without a connection." The link goes to the app's Install page (`/#/install`, shell.md;
     owner, 2026-11-16).
  4. "AI only when you connect it": "AI stays off until you connect it: add your own provider's
     key, or let an agent on your own AI subscription, such as Claude Code or Codex, work in
     GladOffice through MCP or the command line. GladOffice has no AI server." (owner,
     2026-11-16, replacing "AI only with your key": AI works with the user's own key in the app
     or through the user's own harness over MCP or the CLI; ai.md, agent-connector.md.)

  In the lead sentence the name is the brand wordmark (shell.md, Brand wordmark; owner,
  2026-11-14): the string has `{brand}` where the name goes, in every language, and
  `GladLine.astro` fills it with `brandHtml`. The wordmark's two font files are hashed assets
  under `help/_assets/`, preloaded in the head, as are "Open GladOffice"'s in the top bar.
  The logo's mark and the wordmark together are one link to the main site's home (`/`, the
  footer logo's address; owner, 2026-11-17): `<a class="glad-brand gladoffice-logo-link">`
  with the mark from `apps/web/src/logo.ts` (`gladofficeMark`, the top bar logo's ring and
  smile). Hovering it or focusing it from the keyboard (`:focus-visible`) redraws the smile
  like the top bar's logo, from the same rule in `apps/web/src/topbar.css`
  (`.gladoffice-logo-link`), which `prefers-reduced-motion` turns off; the pointer is a hand.
  The lockup is the top bar logo's, in `em` so every language and font size works, CJK
  included (owner, 2026-11-17): the logo's name is 77 logo units to the em, so the mark box
  is 1.247em, ends 0.201em before the name and has its centre 0.358em above the baseline, on
  the middle of the name's letters as in the bar. Its margins leave a box of no height and
  the link's `line-height` is 0 (the name's own font would add a pixel under Bricolage
  Grotesque, more under a CJK face), so the link never makes the sentence's line taller;
  `white-space: nowrap` keeps the mark with its name. Acceptance
  (`e2e/styles-site/help.spec.ts`): `the intro's logo sits on its name like the top
bar's logo, scaled to the text` (the centres within 1 px, the ring and the gap within 1 px
  of the bar's scaled by the name's size, the line height unchanged).
  The rest of the sentence stays plain text outside the link, wherever `{brand}` sits in a
  language. Acceptance (`apps/styles-site/tests/help-brand.test.ts`): `the intro's logo
and name are one link to home with the shared smile hook`, `the shared smile rule plays on
hover and keyboard focus and stops for reduced motion`.
  The words are site-wide strings (`introLead`, `intro<Card>` and `intro<Card>Text` in
  `src/help/i18n/en.ts`, rendered with the text marks) and the glyphs one list in
  `components/GladLine.astro`; the intro is the only place the suite's promises are stated:
  no app or format page repeats them in a card, a section or a question (Writing rules,
  No repeats).

  How it shows (owner, 2026-11-16, replacing the compact row with a line on hover): the four
  cards are open by default, on every screen, each its glyph, title and line; wider than
  760 px they sit in a row of four (two by two from 761 to 1100 px) right under the hero. A
  chevron button at the end of the lead line ("Show or hide the details", `introToggle`,
  `aria-expanded`, `aria-controls` the cards) folds the intro to the lead line alone and opens
  it again; the chevron points up while open, down while folded. The choice is remembered per
  viewer in `localStorage['gladoffice.help.intro']` (`closed` or `open`), every access in
  a `try`; a small inline script in the head sets the class `glad-min` on `<html>` before the
  first paint, so a folded intro never flashes open. Without script, or without storage, the
  page shows the intro open and the button stays hidden. At 760 px and narrower it moves to
  the end of the page, just before the end call, the four cards in one column. The page is
  rendered once; the move is CSS alone (`main` becomes a flex column and the intro takes a
  later `order`), in the theme tokens. An app
  page has no promise badges and no privacy section of its own, and a conversion page no
  privacy block (owner, 2026-11-13); a privacy fact that holds
  only for one app (Code & Text's previews run no scripts and load nothing from other sites)
  is one plain item in that app's `features`.

- **No third-party requests.** Fonts, scripts, styles and pictures come from our own origins,
  like the styles site. Links to other sites open in a new tab with
  `rel="noopener noreferrer"`.
- **Brand.** App names are exactly the app's (Document, Spreadsheet, Presentation, PDF, Design,
  Website & App, Video, Code & Text, Music & Scores, Image, SVG, Audio; E-book, Archive, Font,
  Email, Calendar & contacts, Notebook, Video, 3D model, DjVu & XPS, CAD drawing). Two apps are
  called Video: a page tells them apart by what they do (the one that makes videos, the one
  that plays files). Internal names and the former product name
  never appear. The body text says "the Document app", "the PDF app", never "Docs", "Sheets",
  "the PDF editor" as a product name.

## URLs

| Page            | English                            | Other languages                           |
| --------------- | ---------------------------------- | ----------------------------------------- |
| Hub             | `/help`                            | `/<lang>/help`                            |
| All apps        | `/help/apps`                       | `/<lang>/help/apps`                       |
| An app          | `/help/apps/<slug>`                | `/<lang>/help/apps/<slug>`                |
| All formats     | `/help/formats`                    | `/<lang>/help/formats`                    |
| A format        | `/help/formats/<ext>`              | `/<lang>/help/formats/<ext>`              |
| All conversions | `/help/conversions`                | `/<lang>/help/conversions`                |
| A conversion    | `/help/conversions/<from>-to-<to>` | `/<lang>/help/conversions/<from>-to-<to>` |
| A guide         | `/help/<id>`                       | `/<lang>/help/<id>`                       |
| An app's keys   | `/help/shortcuts/<slug>`           | `/<lang>/help/shortcuts/<slug>`           |

- **Everything under `/help`, the language first** (owner decisions, 2026-12-01). The section
  is `/help`; English has no language segment, another language puts its code before the
  section (`/de/help`, `/de/help/apps/pdf`, `/zh-TW/help/formats/epub`), as the style site and
  the developer docs do (styles-site.md, URLs; docs-site.md, URLs). The site's own files are
  under `/help/_assets/`; the only files outside the section are the sitemaps at the root,
  `sitemap-help-<lang>.xml`. The former root addresses (`/knowledge`, `/apps`, `/formats`,
  `/conversions` and their `/<lang>/…` forms) were never published and are no longer the
  site's: they fall to the app's Worker, which answers its 404 page, so there are no
  redirects. One function makes every address (`pathOf`, `lib/links.ts`), which every link,
  canonical, hreflang, sitemap entry, breadcrumb and JSON-LD address goes through. Test:
  `every page lives under /help, the language first (owner, 2026-12-01)`.
- **`/help/conversions`, not `/convert`** (owner, 2026-11-16): `/convert` is the app's (the
  Batch convert tool, `/#/convert`; the app answers the bare `/convert` too), so no Help page
  lives at or links to `/convert…`. Inside the site a conversion keeps its page id
  `convert/<from>-to-<to>`, its content folder `content/<lang>/convert/` and the index id
  `convert`; only the address differs. Test: `conversion pages live under /help/conversions
and nothing links to /convert`.
- **App slugs** are the app's new-link slugs: `doc`, `sheet`, `slides`, `pdf`, `design`,
  `site`, `movie`, `text`, `music`, `image`, `svg`, `audio`, `subtitles`; viewers by kind id: `ebook`,
  `archive`, `font`, `email`, `calendar`, `notebook`, `video`, `model`, `paged`, `cad`. The
  map to `EditorKind` is one table in `src/help/lib/apps.ts` (`doc` → `docs`, `sheet` →
  `sheets`, `text` → `code`, `site` → `design` on a website canvas,
  `movie` → `design` on a video, Home's `movie` card; the others are the kind id). Two slugs'
  new links have another name (the table's `link`, `apps/web/src/new-links.ts`): the Video
  editor's (`movie`) is `video`, and the Video viewer's (`video`) is `player`, because
  `#/new/video` makes a new video in the Video editor.
- **Format ids** are the lower-case extension without the dot, one page per format, not per
  spelling: `jpg` (not `jpeg`), `tiff`, `heic`, `html`, `md`, `mid`, `yaml`, `azw3`, `gz`. The
  other spellings (`ALIASES` in the icon module) are named on the page and get a redirect
  line in `_redirects` (`/help/formats/jpeg` → `/help/formats/jpg`, and the same under each
  language's `/<lang>/help`).
- **Conversion ids** are `<from>-to-<to>` with format ids (`heic-to-jpg`, `docx-to-pdf`).
- **Buttons.** The main button of an app page and of a conversion page is "Open <App name>"
  and goes to `https://gladoffice.com/#/new/<link>` (the site's own origin at build time:
  `/#/new/<link>`; the link is the slug but for `video`, above). A format page's button opens the first app that opens the format.
- Files are written one per page (`help/apps/pdf.html`, `de/help/apps/pdf.html`), as the styles site's
  (`build.format: 'preserve'`).

## Content files

All page texts are data, one JSON file per page and language:

```
apps/styles-site/src/help/content/<lang>/apps/<slug>.json
apps/styles-site/src/help/content/<lang>/formats/<ext>.json
apps/styles-site/src/help/content/<lang>/convert/<from>-to-<to>.json
apps/styles-site/src/help/content/<lang>/guides/<id>.json
apps/styles-site/src/help/content/<lang>/pages.json       hub and the three index pages
```

A page exists when its English file exists. Pages written ahead of the feature they describe wait in
`apps/styles-site/src/help/content-held/` (same layout); the build and the tests never read
that folder, and a page moves to `content/` when its feature is merged. The shared words of the templates (section
headings, the GladOffice intro) are the site's own strings,
`src/help/i18n/<lang>.ts`, English the source.

### Text

A text field is plain text with three inline marks and nothing else:

- `**bold**`
- `` `code` `` for an extension, a file name or a menu path's literal
- `[label](target)` for a link. `target` is a page id (`apps/pdf`, `formats/epub`,
  `convert/heic-to-jpg`, `help`, `apps`, `formats`, `convert`), a path of the main site
  (`/styles/`, `/privacy`, `/licenses`, or an app route such as `/#/install`) or an
  `https://` address. Page ids are resolved to the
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
  /** rows of the "At a glance" box after the generated "Opens", "Saves" and "Exports" rows */
  glance: { label: string; text: T; src: string[] }[]
  /** 6–12 things the app does (the Image page keeps 15, owner decision 2026-11-24); `glyph` is a Lucide name from the icon data */
  features: { glyph: string; title: string; text: T; src: string[]; coming?: boolean }[]
  /** free sections after the features, only the kinds of the app page structure, in its
   *  order (Page templates › App page structure) */
  sections?: Section[]
  /** conversions planned but not built; the built ones are listed from the conversion pages */
  comingConversions?: Fact[]
  /** the page's own questions, or left out (Questions) */
  faq?: Faq[]
  /** 3–6 app page ids (`apps/pdf`): the "Related apps" list */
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
  /** 3–6 format page ids (`formats/jpg`): the "Related formats" list */
  related: string[]
}

interface ConvertPage extends Meta {
  /** the app that does it (slug); its name is on the button */
  app: string
  why: { h2: string; text: T; src: string[] }
  /** 2–5 steps with the app's real menu words; the first opens the file, starting from the page's button (no step of its own for "Open the app") */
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

/** a guide (Guide pages) */
interface GuidePage extends Meta {
  /** a Lucide glyph for the guide's card on the hub */
  glyph: string
  /** app slugs whose generated Opens and Saves rows the page shows after its hero */
  apps?: string[]
  /** the page's own sections, its own headings; a section may have numbered steps */
  sections?: (Section & { steps?: { title: string; text: T; src: string[] }[] })[]
  /** the page's own questions (Questions); a guide has sections, questions or both */
  faq?: Faq[]
  /** 2–6 other guides (`guides/ai`): the "Guides" list at the end; apps and formats are
   *  linked from the text */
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

`src/help/lib/schema.ts` holds these types and a validator; the build and the unit tests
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
- **No repeats** (owner, 2026-11-16): pages are written for search but concise. A fact is
  said once on a page, in the one place the page structure gives it (lead, glance or facts
  box, a card, a section, a question), never again in another. The suite's promises (nothing
  leaves your device, no account or tracking, offline use, AI only when you connect it) are
  said by the GladOffice intro alone: no lead, card, section, question or end call repeats
  them; a page's `title` and `description` may name them, because they are what people search
  for. A sentence that would be the same on several pages belongs once in the page it is
  about (a converter fact on the app's page, not on every format it opens). The test
  `no sentence is said twice on a page or on two app, format or guide pages` refuses a
  sentence of 30 characters or more twice in one page's text (`title`, `description`, `h1`,
  headings, labels, questions and table cells aside) and a sentence of 40 or more on two app,
  format or guide pages or the hub (a facts box's values aside: two formats may share a
  standard), and a sentence of 40
  or more on four conversion pages outside their steps (steps share the app's menu words by
  design: two pages into JPG both pick JPEG Image (.jpg); the Image app's 4096-pixel limit is
  said on its app page, not on every picture conversion).
- Every page differs in substance from its neighbours: `png-to-jpg` and `webp-to-jpg` share a
  shape but each says what is particular to its source format (transparency, animation,
  metadata, colour depth).
- **No boilerplate** (owner, 2026-11-16: no repeated content; concise). A sentence or step that
  would fit every page of its kind is left out: the GladOffice intro states the promises once
  ("the conversion runs in your browser"), and generic Save As or editor behaviour ("the new
  file keeps the name with the new extension", "each change can be undone", an optional "edit
  it if you like" step) says nothing about the pair. A conversion's first step opens the file
  and starts from the page's button ("Press **Open Audio** on this page, then choose File ›
  Open… and pick the `.mp3` file"), with no step of its own for opening the app. Test:
  `no conversion page repeats a boilerplate sentence`.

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
  the "At a glance" box with the generated Opens, Saves and Exports rows, a row without
  formats left out, and the page's own rows); the GladOffice intro;
  features grid; free sections; conversions (generated: the app's conversion map, then the
  list of every conversion page whose `app` is this app, folded; then the coming ones as
  text; Conversion diagrams); questions (left out
  when the page has none, Questions); "Related apps"; end
  call with the button.
- **Format** (`formats-epub.html`): breadcrumb; hero (icon pile, h1 the extension in capitals
  with the full name, lead, button into the first app that opens it; facts box); the
  GladOffice intro; "On this page", a row of jump links to the page's own sections in their
  order (`onThisPage`); sections; apps that open it (generated from `editors` and the File › Open with
  choices, `editorChoiceFor`, the default app first; tiles with the page's line for
  each); conversions from and to it (its conversion map and the folded lists; Conversion
  diagrams); comparison table;
  questions (when there are any); "Related formats"; end call.
- **Conversion** (`convert-heic-to-jpg.html`, `convert-docx-to-pdf.html`): breadcrumb; hero
  (h1, the pair large under it, lead, button, the same source's other conversions; Conversion
  diagrams); the GladOffice intro;
  why; numbered steps; kept and changes side by side; free sections; questions (when there are any); related conversions; links to both format pages and
  the app page (generated);
  end call.
- **Index pages.** `/apps`: the editors (thirteen with 3D off), then the ten viewers, each tile with its name
  and one line (the page's `description` shortened by the template to the `lead`'s first
  sentence). `/formats`: formats by category, each an icon and its name, and above the
  lists a filter (owner, 2026-11-16): one search field ("Find a format", `type="search"`, with
  its label) and a category menu ("Category", a `<select>`: all categories, then each one).
  Typing narrows the list as you type; a format stays when every word of the search is in its
  name (`FormatPage.name`), its extension, another spelling of it (`ALIASES`: `jpeg` finds
  JPG) or its category's name in the page's language, a leading dot ignored and case ignored
  (`formatMatches`, `lib/format-filter.js`); the menu keeps only that category. A category
  with no format left is hidden, and a polite live line says "12 of 90 formats" or "No format
  matches.". The script is small, inline and on this page only; without it the filter stays
  hidden and the page is the whole list. `/conversions`:
  conversions by the source format's category, as icon pairs, after the conversion map; after
  the map ("What converts to what") and before the first list ("From Documents") a row of jump
  links (owner, 2026-11-16; before, under the h1), one per category in the map's order and
  colours, each to its "From <category>" heading, and each map box's heading links there too. Each category's list
  is a `<details>` whose summary is its heading, open in the HTML (so the page is whole
  without script); at 760 px and narrower the page's script closes all but the first, and
  opens a closed one when a jump link leads into it. `/help`: the hub: a short
  introduction with the three ways in (apps, formats, conversions) and their counts in the
  hero's right column, then the GladOffice intro, then the most common pages of each, then
  the guides (Guide pages). What works the same in every app and so has no app page of its
  own is said in the guides; the hub's own sections (`hub.sections`) keep only "How these
  pages are written". The sections the hub had until 2026-12-01 moved into the guides word
  for word (owner decision, 2026-12-01): "Working across the apps" into Getting started,
  "Using the keyboard" and the shortcuts button and zoom keys into Keyboard shortcuts, and
  "AI on your own coding agent", "Copy the prompt to your own AI tool" and "Built-in AI
  models" into Setting up AI. Every language's guides are delivered, so every translated
  hub keeps only that one section too (2026-12-15).
- Every page ends with the styles site's footer.
- **Section headings** (design review, 2026-11-13): a section whose content is a grid or a
  diagram (features, steps, kept and changes, conversions, related) has its heading full width
  above it; a section of prose or a table (free sections, why, apps that open it, comparison,
  questions) has its heading in the left rail (`sec-split`).
- **Related** is one kind per page (owner, 2026-11-16, replacing the lists grouped by kind):
  an app page ends with "Related apps" (its `related`, app pages only), a format page with
  "Related formats" (format pages only), a conversion page with "Related conversions"; an app
  or format page's own conversions are in its conversions section, never in a related list.
  The validator refuses another kind in an app or format page's `related`.
- **Buttons in the dark theme** are the kind's solid light-theme fill (`--kf-l`) with white
  text, which reaches 4.5:1 by construction (`kindTheme`), not a pale tint with dark text.

**App page structure** (owner, 2026-11-16). Every app page has the same parts in the same
order, and each kind of fact has one place:

- `lead`: what the app is for, in one or two sentences.
- `glance` ("At a glance", after the generated Opens, Saves and Exports rows): short facts with a
  value, one line each, never a list of formats (those rows have them): which formats need the
  document converter, sizes and limits as numbers, what a new document is, whether it edits
  (a viewer says it does not), what it needs from the browser.
- `features` ("What you can do"), one capability a card, the title naming what you do or the
  tool you use. A safety fact of this app alone (Code & Text's previews run no scripts) is one
  card. Not in a card: how files from other programs open, what a format keeps when the app
  writes it, what depends on the browser, and what the app cannot do; those are sections.
- `sections`, only these kinds, each at most once, in this order, each only when the app has
  such facts (`APP_SECTIONS`, `lib/schema.ts`):
  1. "Opening <kind> files" ("Opening Word files", "Opening other notation files"): how
     files made elsewhere are read: fidelity, fonts and their stand-ins, conversion reports,
     where a file opens.
  2. "Saving and exporting": what each format keeps when the app writes it, and which format
     a saved file gets.
  3. "With other apps": working on the same file or picture in another GladOffice app.
  4. "Browser support": what the reader's browser decides (decoders, encoders, folder
     access).
  5. "Limits": what the app does not do or open, and the limits behind the glance numbers.
- conversions (generated), `faq` (Questions), `related` ("Related apps"), end call.

The validator refuses another heading or another order in an English app page (`every app
page follows the app page structure`).

**App hero** (owner, 2026-11-13). The two columns end at the same height on a desktop
screen (1280–1440 px), the picture band under the text taking up the difference, and the
whole hero fits a 1440 × 900 screen; on narrow screens they stack (text, picture, facts). The
Opens, Saves and Exports rows show at most six formats as chips (`shortChips`, `lib/parts.ts`): the
page's `fan` formats first, then the formats that have a page, each group in file-kind's
order. The rest sit behind a last chip "+N more", a `<details>` that opens in place without
script; a row of seven shows all seven. The "At a glance" rows share out the box's height
(the list fills the panel and its rows stretch), so a short box leaves no empty band.

**Format hero** (design review, 2026-11-13): the two columns are aligned to the top, the h1
is at most 104 px, and the whole hero fits a 1440 × 900 screen.

**Conversion hero** (design review, 2026-11-13): the "At a glance" box's top lines up with the
top of the pair under the h1, not with the h1.

### Conversion diagrams

Owner decision, 2026-11-13: conversions are also drawn, with the site's own format icons,
arrows and dashed boxes per kind, in the kind colours and the theme tokens. Owner, 2026-11-16:
the maps draw what the app really does (Never disagrees with the app), not only the
conversions that have a page: every conversion of the table between two formats that have a
format page, and every conversion page (`MODEL.conversionMap`); there is no hand list. A
conversion with its own page links to it; one without a page links to the app that does it
(the default editor of its source; on an app page, that app), by the app's new link
(`/#/new/<link>`, as the page's button: no app route opens an editor's file picker, and a
viewer's new link asks for a file; shell.md, New links). A format some app opens but none
writes is drawn with a dashed border and a title, the hint says what that means
(`mapOpenOnly`), and it is never a target.

- **The conversion map** on `/conversions`, between the GladOffice intro and the lists: every
  format a drawn conversion starts or ends at, in one dashed box per kind (the icon
  module's categories, in their order), each box tinted with its kind's colour. A format that
  converts to something is a button (`aria-pressed`); choosing it (click, tap, Enter or Space)
  highlights the formats it converts to with a 2 px ring, draws an arrow from it to each of
  them in another box (an SVG under the boxes; a target in the same box has its ring and no
  arrow), dims the rest, and turns each highlighted format into a link to that conversion's
  page. A dimmed chip stays opaque (its icon and border fade, never the chip; its text turns to the
  muted colour, still 4.5:1, as it can still be chosen), and each
  box heading has the page's background, so an arrow never shows through a chip or crosses a
  label. At 760 px and narrower the map draws no arrows; the boxes sit two to a row (a box of
  more than four formats takes the whole row), and the chosen format's conversions are listed
  as links right under its box (`.cmap-list`). On a coarse pointer every chip and link of the
  map is at least 44 px tall. Choosing it again or pressing Escape clears the choice. A polite
  live region says what was chosen ("PNG converts to 8 formats: …") and when it is cleared.
  Its data is a JSON block in the map's section. Without script the map stays hidden and the
  page is the lists, which are always there, as before.
- **A format page and an app page** draw their own map in their Conversions section (owner,
  2026-11-16), the same component (`ConvertMap.astro`, `nested`) and the same script: a format
  page's map has the format, what converts to it and what it converts to
  (`MODEL.conversionMap({ format })`), and starts with the format chosen, quietly (its arrows
  and linked targets show at once); an app page's has the conversions that app does
  (`MODEL.conversionMap({ app })`). Choosing a format highlights and links its targets as on
  `/conversions`; a target whose conversion has a page links to it, one without a page links
  to the app that does it ("HEIC to TIFF in Image", `mapOpenApp`; the app's new link, as the
  page's button). The plain list of the page's conversions follows the map, in the HTML for
  every reader and search engines but folded in a `<details>` "All N conversions"
  (`moreConversions`), closed; on a format page the conversions into the format on the left,
  the ones from it on the right. Without script the map stays hidden and the folded list is
  the section. The static format diagram of 2026-11-13 (`cdia`, "These become PDF") is gone.
- **One script for every map.** The map's script is one content-hashed file,
  `/help/_assets/cmap.<hash>.js` (`lib/chrome-files.mjs` `cachedScriptPath`, written by the
  build), loaded with `defer` and cached as immutable, like the page script; each map carries
  only its own data, a JSON block inside its section The file is the shared choosing
  (`@gladoffice/ui/convert-map-core`, `mountConvertMap`, which the app's Batch convert page
  uses too; conversions.md, 10.8) with its `export`s dropped, then the site's own part
  (`lib/convert-map.client.js`: links, the narrow-screen list, the live line, Escape), joined
  by `mapScript`. The format categories and the map's boxes (`mapGroups`) are
  `@gladoffice/platform/format-categories`, which the icon module re-exports.
- **A conversion page** shows the pair large under the h1, the source's icon, a thick arrow,
  the result's icon (`role="img"`, named "HEIC to JPG"); the hero's right column is then the
  "At a glance" box alone. Under the button a row "The same file can also become:" links to
  the other conversions from the same source, as icons; it is left out when there are none.

### Batch convert links

Owner item, 2026-11-16: every conversion-related page leads to the app's Batch convert tool
(conversions.md, 10; the route `#/convert`, 10.4), in one line, "Convert many files at
once: Batch convert" (`batchLink`), a plain `<a href>` to the app route on the site's own
origin, drawn by one template part (`components/BatchLink.astro`), never written in content:

- `/conversions`: under the conversion map, `/#/convert`;
- a conversion page: under the steps, prefilled, `/#/convert?to=<to>&from=<from>` (the
  source with its other spellings, `from=jpg,jpeg`, since `from` limits the tool's file
  picker);
- a format page: under its Conversions section's list, `/#/convert?from=<ext>` (and its
  spellings);
- an app page with a Conversions section: under its list, `/#/convert`.

Every pair and format with a page is one the app converts (`every conversion page's pair is
a real capability`), so the tool takes it. The Other viewers page's former "Batch convert
images" button is never linked. Test: `conversion pages link to Batch convert, prefilled`.

### Icons

`src/help/lib/format-icon.ts` is the samples' `format-icon.mjs` as a build module (pure
functions that return SVG text; glyph and letter outlines from `format-icon-data`, generated
by `scripts/make-icon-data.mjs` from `node_modules/lucide` and the Barlow Semi Condensed face
of the font site; Lucide ISC, Barlow OFL, both recorded in `ASSET-MODIFICATIONS.md`). One
folded page per format in its category's colour, shaded per format inside the category; under
48 px the small cut. App tiles are the app's kind tiles; viewer tiles have the soft colours
of the samples' table (`APPS`). No file is written per icon or per page.

Each distinct icon is drawn once for the whole site, in one icon file (owner decision,
2026-11-17): `/help/_assets/icons.<hash>.svg`, a sheet of `<symbol>`s, content-hashed and cached
as immutable like the other `/help/_assets/*` files. A page refers to an icon with
`<svg … width height><use href="/help/_assets/icons.<hash>.svg#ki-…"/></svg>`. The symbol id
encodes the icon's inputs (`ki-fl-epub` a format icon of 48 px and up, `ki-fs-epub` the small
cut, `ki-fsb-epub` the blank small page of a chip, `ki-t-pdf` an app tile, `ki-g-check` a
glyph), so ids are unique by construction. The pages render with `<use href="#ki-…">`; the
build then collects the ids every page refers to, writes their symbols into the file
(`iconSheet`, which fails the build on an id no icon has) and points each reference at the
file. Every reference's `<svg>` carries its width and height, so the page lays out the same
before the file arrives (no layout shift); without the file (it failed or is blocked) the
icons are empty boxes of their size, and the page reads and works the same, since an icon
that means something has its name in `aria-label` and every icon sits beside its text. What
every format icon of a cut shares is drawn once in the file's `<defs>` (Build and hosting, Page weight): the page outline with its edge paint
(`ki-s-page-<cut>`), the label band (`ki-s-band-<cut>`), and the flap with its shadow and
the page's inner hairline as one group (`ki-s-top-<cut>`, the flap's colour from the
reference); a format's symbol holds only its colours and label, so a chip's blank page is two
references. The icon module keeps its pure functions: `formatIcon` returns a whole inline SVG (the hero
art, drawn once, stays inline); `formatIconUse`, `appTileUse` and `glyphUse` return the
reference.

Every format id with a page is listed in the icon module's category table; a test checks it.
The glyph data holds the category and app glyphs and every `glyph` a content file names
(`scripts/make-icon-data.mjs` collects them); a name Lucide does not have fails the build.

## Guide pages

Owner decisions, 2026-12-01: Help gets the "how do I" pages it lacked, in English first, all
other languages from Dot. A guide is about something that works across the apps; it never
repeats an app, format or conversion page and links to them instead.

- **The guides**, in this order (their ids): Getting started (`getting-started`: starting and
  opening documents, saving and recovery, working without a connection, Home, Settings and the
  top bar), Setting up AI (`ai`: a key, the providers, what is sent and when, turning AI off,
  local agents, the copied prompt, the built-in models), What GladOffice sends and keeps
  (`privacy`: every request and when it happens, what stays on the device, how to remove
  it; the privacy page `/privacy` stays the policy), Word, Excel and PowerPoint files
  (`office-files`: fonts that are missing, embedding fonts, macros, older formats), Publish a website
  (`publish-website`: to the user's own Cloudflare account, or through their GitHub repository), Write a
  website's articles (`website-content`: the Website content page), Tools (`tools`: the Tools page; both
  are pages of the shell without an editor, so neither can be an app page), Keyboard
  shortcuts (`shortcuts`), Troubleshooting (`troubleshooting`), and Desktop app and browser
  extension (`desktop`). The desktop guide waited in `content-held/` until the first desktop release,
  1.0.0-alpha.0.dev.7 (owner decision, 2026-12-01);
  its extension part describes what the extension does and links no store until the listings
  exist.
- **The desktop guide goes live**, after the first desktop release (RELEASE.md, step 7):
  1. Name the released systems' tags in `apps/web/src/desktop-releases.json`; upload `dist-apt`.
  2. In `apps/styles-site/src/help`: `for f in content-held/*/guides/desktop.json; do git mv "$f" "content${f#content-held}"; done`
  3. Run `node tools/zh-tw.mjs` and the styles site's tests; commit and deploy the web.
- **The promises.** The guides about files and data (Getting started, What GladOffice sends
  and keeps) may explain how the suite's promises work: where copies are kept, which request
  goes where, which button removes what. They never restate the GladOffice intro's four
  promises (owner decision, 2026-12-01). The question rules hold for guides too.
- **Supported browsers.** Help names no minimum versions; Troubleshooting says "Tested on the
  latest Chrome, Edge, Firefox and Safari; use an up-to-date browser." (owner decision,
  2026-12-01).
- **Addresses.** `/help/<id>` and `/<lang>/help/<id>` (URLs). A guide id is never an index or
  kind name (`help`, `apps`, `formats`, `convert`, `conversions`, `guides`, `shortcuts` is the
  keyboard guide itself). Page id `guides/<id>`, content file `content/<lang>/guides/<id>.json`;
  `pathOf('guides/ai', 'de')` is `/de/help/ai`.
- **Template** (`pages/[...lang]/help/[guide].astro`): breadcrumb (Help, the guide); hero (h1
  and lead; no button); the GladOffice intro; the generated Opens and Saves rows of the
  page's `apps` (each app's Home card lists, `APPS.formatsOf`, as chips, the app's name a link
  to its page); "On this page" when the page has four or more sections and questions together;
  the sections (heading in the left rail; numbered steps as on a conversion page, then the
  paragraphs and the list); the questions; the generated list of the per-app keyboard pages
  on the Keyboard shortcuts guide ("Shortcuts by app"); "Guides", the page's `related`; the
  end call to the app. JSON-LD: `TechArticle`, and `FAQPage` when the page has questions.
- **On the hub and in the menu.** The hub's ways in get a fourth card, **Guides**
  (`wayGuides`, `wayGuidesText`), to the hub's "Guides" list (`#guides`): a card per guide,
  its glyph, h1 and the first sentence of its description, in the order above. The Help menu
  links the same list (Help menu).
- **Keyboard shortcuts of each app** (`/help/shortcuts/<slug>`), generated, never written by
  hand: for each editor with a Keyboard shortcuts button (Document, Spreadsheet, Presentation,
  PDF, Design, Website & App, Video, Image, SVG, Code & Text, Music & Scores, Audio;
  editors.md, Keyboard shortcuts button) the page lists the rows of the app's own list, by group, each with its
  keys for Windows and Linux and for Mac. The data step reads them from each editor's
  `shortcut-list` module (`shortcutList(lang)`; editors.md, Keyboard shortcuts button), which
  builds the list from the same tables, dictionaries and key formatter the app's dialog uses,
  and writes `shortcuts` into `.cache/help.json`. It runs that step twice, as a Mac and as
  another system (`scripts/help-shortcuts.ts`, a preload that sets `navigator.platform`), so
  every key that depends on the system (`IS_MAC`) is the one the app shows there. The row
  names come from the editors' dictionaries, so the pages are in every language the app is;
  only the page's frame words are Help strings. The Spreadsheet page lists a browser tab's
  keys and names the desktop app's where they differ; the Website & App page is a website's
  list; the Document page lists the AI commands too, each marked "needs AI set up"
  (`shortcutsNeedsAi`; owner decision, 2026-12-01). Code & Text (`/help/shortcuts/text`) and
  Audio list their key tables (`shortcut-rows.ts`) as one group (owner decision, 2026-12-08);
  the Audio page says its button is in the toolbar (`shortcutsOpenToolbar`), the others the
  bottom bar (`shortcutsOpenButton`). On a phone the three columns share the width and a
  long key or row name wraps inside its cell, so no keyboard page scrolls sideways
  (`styles/keys.css`). The viewers have no list and no page. JSON-LD: `TechArticle`. A page is translated (canonical, hreflang,
  sitemap) in the languages whose Help strings and editor names are delivered: all 21.
- **Translations.** Guides go to Dot as whole pages, as the other Help pages did; a
  translated guide is the same JSON without `src`. Until a language's guides arrive, its
  guides are fallback pages (Languages).
  `node tools/i18n-untranslated.mjs --list` lists the Help strings left in English and every
  English Help page with no file in a language.

Acceptance (`apps/styles-site/tests/help-guides.test.ts`):

- `a guide lives at /help/<id>, the language first, and no guide id is an index or kind name`
- `every guide matches its schema and every English fact and step names a source`
- `the desktop guide, held or live, is there in every language with the English shape, and its
glyph is drawn`
- `a guide's Opens and Saves rows are its apps' Home card formats`
- `the hub's moved sections are said only in their guides`
- `the hub and the Help menu list every guide`
- `every editor with a Keyboard shortcuts button has a shortcuts page, and only those`
- `a shortcuts page lists every row of the app's own list, with Windows and Linux and Mac keys`
- `a shortcuts page names its rows in the page's language, from the app's dictionary`
- `the Document shortcuts page marks the AI commands as needing AI set up`
- `the untranslated listing names every English Help page without a translation`
  (`tools/tests/i18n-untranslated.test.mjs`)
- `every guide opens in English and German with its headings, its numbered steps in order and
no broken Help link` (`e2e/styles-site/help.spec.ts`)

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
  translated: each `content/zh/…` file gets a git-ignored `content/zh-TW/…` twin, written
  with the interface word fixes (the pages name the app's menus and buttons), except that
  the word for app stays an app (OpenCC's word, never the interface's Apply) and the Slides
  app takes Taiwan's word for a presentation, as its interface name does (2026-11-17).
  Acceptance (`tools/tests/zh-tw.test.mjs`): `the Help pages get zh-TW from zh,
git-ignored, with the app word kept as an app`.
- Translation follows AGENTS.md (the interface translator with `docs/spec/i18n.md`'s
  glossary); nothing in this spec is translated by the coordinating model. The site's own words
  are one dictionary a language, `src/help/i18n/<lang>.ts`, `satisfies Record<HelpKey,
string>` against English, so a missing key is a type error; the zh-TW one is generated from
  zh like the other interface dictionaries (`OPTIONAL_UI_SOURCES` in `tools/zh-tw.mjs`,
  git-ignored), with the word for app kept as an app, as on the pages. Every language has one
  (KT1, 2026-11-17). It is one of the dictionary sets of `tools/i18n-untranslated.mjs`, so a
  value left in English is listed and sent with the next interface translation package (2026-11-20). Acceptance (`apps/styles-site/tests/help-chrome.test.ts`): `every
language has the Help interface strings, with English's placeholders and marks`.
- **App names** in a language are the shell's names in that language (`label_<card>` of
  `apps/web/src/i18n/<lang>.ts`), on buttons, breadcrumbs, cards and maps, so the page names the
  app the way the app's Home does. Acceptance: `app names in a language are the shell's names in
that language`.
- **Right to left** (ar, he). The page is `dir="rtl"`; what is Latin and ordered stays left to
  right inside it: each extension chip and each linked format icon is `dir="ltr"` (so `.pdf`
  never reads `pdf.`), and inline code is `direction: ltr; unicode-bidi: isolate`. Arrows that
  point from one format to the other follow the reading direction: the conversion page's big
  arrow and the small pair arrow are mirrored, so they point at the target, and the breadcrumbs'
  separators sit on the inline-start side. Acceptance (unit): `chips and linked format icons are
left to right`; (E2E, `e2e/styles-site/help.spec.ts`): `a right-to-left page keeps
extensions left to right and points the conversion arrow at the target` (2026-11-17).

## Search engines

- **Head.** `<title>`, description, canonical, Open Graph (`og:type` `website`, site name,
  title, description, url and locale), a Twitter `summary_large_image` card, which takes its
  title, description and picture from the Open Graph ones. The other languages are named by the
  `hreflang` links only: `og:locale:alternate` was 1.2 KB of every page (Page weight). The
  description is cut to the sentences a results page shows, and a title that names GladOffice
  has no brand after it (`the built Help passes the head audit`; architecture.md, Site metadata ›
  Head audit). `og:image` is the main site's share picture (`OG_IMAGE`) until the site draws its
  own (coming).
- **JSON-LD**, one `@graph` per page, `<` escaped: `BreadcrumbList` on every page. App:
  `SoftwareApplication` (`applicationCategory`, `operatingSystem` "Web browser", `offers`
  price 0, `isAccessibleForFree`, `featureList` from the features' titles) and `FAQPage`.
  Format: `TechArticle` (`about` the format with its name, extension and media type) and
  `FAQPage`. Conversion: `HowTo` (the steps) and `FAQPage`. A guide and an app's keyboard
  page: `TechArticle` (Guide pages), a guide's with `FAQPage`. `FAQPage` only when the page has
  questions. Index pages and the hub:
  `CollectionPage` with an `ItemList`.
- **Sitemaps.** `sitemap-help-<lang>.xml` at the site root for each language that has at
  least one translated page (English always), each URL a plain `<loc>`. The alternates are in
  each page's `<head>` (`hreflang`, Languages), which search engines read, so the sitemaps do
  not repeat them (owner decision, 2026-11-17: they were 21 × 658 KB);
  `/sitemap.xml` lists them beside the app's and the styles site's.
- The hub and the index pages are indexed.

## Build and hosting

- `dist-help/` holds its files at the paths they are served at (`help.html`, `help/apps.html`,
  `help/apps/pdf.html`, `de/help.html`, `de/help/apps/pdf.html`, `help/_assets/…`,
  `sitemap-help-en.xml`, `404.html`, `_headers`, `_redirects` lines for the alias spellings).
  It deploys as it is, as a static-assets Worker of its own, `gladoffice-help`
  (`wrangler.help.toml`; owner decisions, 2026-11-13 and 2026-12-01;
  `docs/spec/architecture.md` › Build and hosting › Hosting): routes `/help` and `/help/*` in
  English and under each other language's code (`/de/help`, `/de/help/*`), and the root
  sitemaps `/sitemap-help-*`, nothing else, beside the app's, the style site's and the docs'
  Workers on gladoffice.com. The routes are the list `sectionRoutes('help', LANGS)` makes
  (`apps/web/config/site-workers.ts`), which `tools/tests/wrangler-config.test.mjs` holds the
  wrangler file to. `/convert` and everything under it are the app's (Batch convert and the
  converter's files, `convert/manifest.json`, `convert/<module>.<hash>/`); the deploy check
  fails a file another Worker would answer. `bun run build:site` builds it, and
  `dist/sitemap.xml` lists its sitemaps (`tools/sitemap-index.mjs`).
- **Not found.** A missing page under the Worker's routes answers with `dist-help/404.html`
  (the nearest `404.html` of every path) and status 404 (`not_found_handling = "404-page"`):
  the site's own layout (top bar, footer), a heading, one line and two links, to the hub
  (`/help`) and to the app (`/`). English
  only for now; its words sit in `src/help/i18n/en.ts` with the site's other strings, so
  translation follows the rest. It is `noindex` and has no canonical, hreflang, JSON-LD or
  sitemap entry; the top bar's language links lead to the hub in each language. The deploy check
  lets a `404.html` sit outside the Worker's routes: it is the folder's not-found page, never
  an address (`misroutedFiles`, `apps/web/config/site-workers.ts`). Acceptance:
  `the Help 404 page links to the hub and the app and is not indexed`
  (`apps/styles-site/tests/help.test.ts`, on the built site when it is there),
  `a 404 page is no misrouted file` (`tools/tests/wrangler-config.test.mjs`).
- **File count.** One HTML file per page and language, one stylesheet, one icon file, no per-page assets:
  pages × 21 + a few. With about 230 pages that is about 4,900 files; the build prints the
  count and a test refuses more than 9,000.
- **Page weight.** Landing pages stay light: the typical (median) English format and
  conversion page under 60 KB of HTML and no English format or conversion page over 100 KB (a
  format that is a hub, such as PDF, lists dozens of conversions), the conversions index (`/help/conversions`)
  under 400 KB, and `dist-help/` under 400 MB. The build prints the sizes and the largest
  pages and fails over these numbers; the test `a help page stays under its weight
budget` checks the built site when it is there. The 100 KB line holds for the English pages
  only (owner decision, 2026-11-17): a translation of the same page in a script that UTF-8
  writes with two or three bytes a character (Arabic, Hebrew, Hindi, Thai, Chinese, Japanese,
  Russian) is heavier for the same text, and the PDF format page in those languages is 100 to
  118 KB while its English page is 98 KB; the site total and the conversions index still count
  every language. The target for the whole site is 250 MB:
  the main site's chrome (top bar with the logo, then an About dialog, footer with the logo again,
  the theme and page scripts inline) was about 38 KB of every page, about 230 MB over the
  site's 6,000 files. On 2026-11-14 the site passed its budget (402 MB, the typical
  conversion page 62.6 KB, after the diagrams and the intro landed), so the site's layout
  now draws two parts of that chrome once (`lib/chrome-files.mjs`): the main site's page
  script (6.6 KB) is one content-hashed file, `/help/_assets/site.<hash>.js`, loaded with
  `defer` and cached as immutable, and the logo's wordmark (4.5 KB) is one hidden path that
  the top bar and the footer refer to with `<use>`. The head scripts (the theme, today's
  palette) stay inline, because they must run before the first paint. On 2026-11-17 the 21
  languages took the site to 415.7 MB and the English PDF page to 101 KB; the icon sheet now
  draws what every format icon of a cut shares once (Icons), the label outlines lose the
  space before a minus sign, and the chrome's copies drop the main site's hydration markers
  (`<!--[-->`, `<!---->`: the Help pages never hydrate the chrome). That took it to 394
  MB; then (owner decision, 2026-11-17) the icon sheet that every page carried inline (68 MB
  over the site) became the one cached icon file (Icons), and the sitemaps lost their
  per-language alternate links (13 MB; Search engines). On 2026-12-31 the site had 7,141 pages
  and 409 MB; the inline head scripts (the theme, today's style) are now minified, in the
  style site and the docs too (`scriptCode`, `apps/web/config/inline-script.ts`; the static
  pages keep theirs as written, because their policy names the hashes), GitHub's mark is one
  path like the wordmark, and the head's repeated tags are gone (Search engines). The chrome itself is
  shared with the style site and changes there. Test: `the logo wordmark is drawn once and
the page script is one cached file`.
- **Headers.** Its own Worker serves only the Help pages, so `_headers` has one
  site-wide `/*` rule: the app's site-wide security headers and the site's own content
  security policy (inline scripts allowed by hash), built as the style site's
  (`apps/styles-site/scripts/site-headers.mjs`; styles-site.md, Header rules), and
  `/help/_assets/*` immutable. (Per-path rules for 21 languages would pass the host's 100
  rules.)
- Local review: `node apps/styles-site/scripts/build-help.mjs --local-assets` (the fonts
  from the repository on the site's own origin), then the app's dev server or `vite preview`,
  which answer the Help paths from `dist-help/` (architecture.md, Build and hosting,
  Local review), or `node tools/serve-static.mjs dist-help <port> --pages` alone;
  `tools/check-deploy.mjs` refuses a `--local-assets` build. End-to-end tests:
  `e2e/styles-site/help.config.ts` (port 4900).
- **Links to pages that do not exist** fail the build. `GLADOFFICE_HELP_ALLOW_MISSING=1`
  shows such a link as its plain label and lists them at the end of the build (while content
  is merged in parts). Generated links (format chips, a conversion page's format and app
  links) are made only to pages that exist.
- **Today's style.** The build takes today's head script from the style site's data of the
  same build (`apps/styles-site/.cache/site-data.json`, `src/lib/today-build.ts`), so both sites
  name the same theme sheets under `/styles/t/`; built alone, the pages keep the default look.
- **Header look** (owner, 2026-11-12): the top bar's site links have a rounded hover
  background and "Open GladOffice" is a pill in the text colour. The rules live with the bar
  (`apps/web/src/topbar.css`, class `site-nav-open` from `apps/web/src/topbar.ts`), so the
  app's static pages, the styles site, the Help site and the docs all get them.
- **Solid bar and menus** (owner bug, 2026-11-17). The language list, the Help menu and
  the phone's menu of site links are opaque `var(--surface)` panels with a border and
  `--shadow-menu`, in light and dark, with or without today's theme sheet: the sheets are the
  styles site's, so a Help build served alone has none, and the bar then keeps the app's
  colours (styles-site.md, Top bar, The bar and its menus are always solid; `bar.css`).

## Page list

Apps: the 23 slugs above (`subtitles` since 2026-12-31). The apps merged from Beta on 2026-11-14 (the SVG editor, the
Video editor, the DjVu & XPS and the CAD drawing viewers) have English pages written from
their specs (`svg`, `movie`, `paged`, `cad`), waiting for the owner's review before they are
translated; the 3D editor (off in Alpha) has none. No app carries a "Preview" label (owner
decision, 2026-11-14: SVG Vector and Video ship in Alpha).

Formats (one page each): `docx doc docm dotx odt rtf gladdoc` · `xlsx xls xlsm xlsb xltx csv tsv ods gladsheet` ·
`pptx ppt pptm ppsx potx odp key` · `pdf` · `png jpg webp gif avif tiff psd bmp ico heic tga jxl dng` ·
`svg glad` · `mp3 wav m4a flac ogg aac opus` · `musicxml mxl mid abc gladmusic` ·
`mp4 webm mov m4v` · `epub mobi azw3 fb2 cbz` · `zip 7z tar gz` · `ttf otf woff woff2` ·
`eml msg` · `ics vcf` · `ipynb` · `glb gltf obj stl` ·
`md txt html css js ts json xml yaml toml py sql srt vtt tex ini log sh` · and since 2026-12-31
`ass lrc` · `mscz` · `gladimage gladaudio gladsound`.

Owner decision, 2026-11-25: the candidate pages TGA (`formats/tga`), camera RAW (one page,
`formats/dng`, for DNG and the makers' RAW extensions the Image app opens; a page id is an
extension the app opens), JPEG XL (`formats/jxl`) and `convert/glad-to-docx` (Design →
Word) are added, in English first.

Conversions: the common directions the app does today, decided per area while writing (each
checked against the code); the list is the set of files in `content/en/convert/`.

## Acceptance (test names)

Unit (`apps/styles-site/tests/help*.test.ts`):

- `every help content file matches its schema`
- `no text in any language leaves a code mark open`
- `every English fact names a source`
- `the local-agent section names the interface's own labels in every language` checks that
  all five bold labels match the language's interface strings exactly, in its AI guide.
- `a translated page has the English page's number of sections, list items, steps and
questions`: the same count at every array of the page, the hub included (the test's
  `ENGLISH_AHEAD` names the pages whose English gained items the translations still owe, and
  for each the arrays and how many items they are short by; any other difference fails, a
  translation ahead of the English or one that caught up included; it only shrinks). A
  translation never has an item the English has dropped; an item is removed from every
  language in the change that removes it from the English.
- `a page has any number of its own questions, or none`
- `no question asks about a promise of the whole suite`
- `no question duplicates a conversion page`
- `no question repeats the page's hero, glance or facts`
- `every help link names a page that exists`
- `every app slug maps to an editor kind and a new link`
- `an app page lists what its Home card opens, saves and exports, a viewer what it opens and exports`
- `a format page's apps are the editors that open its extension`
- `a format page lists the conversions that have a page`
- `an app's Opens row shows six common formats and the rest behind +N more`
- `the conversion map draws every conversion the app does between formats with a page, each format once`
- `every conversion page's pair is a real capability`
- `an open-only format is never a target and the map marks it`
- `every format with a page has an icon category`
- `every glyph a page names is in the icon data`
- `a conversion page names two formats and an app that exist`
- `conversion pages live under /help/conversions and nothing links to /convert`
- `every page lives under /help, the language first (owner, 2026-12-01)`
- `no conversion page repeats a boilerplate sentence`
- `app names are the shell's names`
- `app names in a language are the shell's names in that language`
- `every language has the Help interface strings, with English's placeholders and marks`
- `chips and linked format icons are left to right`
- `no page text names an internal project or the former product name`
- `a fallback page has the English canonical and no hreflang of its own`
- `hreflang lists only the translated languages`
- `the help sitemap lists translated pages only`
- `the text marks render links, bold and code and nothing else`
- `the format icon is the same SVG for the same input`
- `titles and descriptions are unique across the site`
- `the built site stays under the file budget`
- `a help page stays under its weight budget`
- `each icon is drawn once in the site's icon file and every reference has its symbol`
- `the top bar has Help and Docs links after Styles and the footer a Help link`
- `the Help link has a menu of Apps, File formats and Conversions on Help pages only`
  (`help-chrome.test.ts`)
- `an app page relates apps only and a format page formats only`
- `every app page follows the app page structure`
- `no sentence is said twice on a page or on two app, format or guide pages`
- `a format matches its name, extensions and category`
- the guides' and keyboard pages' tests (Guide pages)

End to end (`e2e/styles-site/help.spec.ts`, against `dist-help` on a port from
4900 to 4929):

- `an app page shows its hero, features, conversions and FAQ`
- `an app page's hero fits a 1440 x 900 screen with both columns ending together`
- `the Open button goes to the app's new link`
- `a format page links to its apps and conversions`
- `a right-to-left page keeps extensions left to right and points the conversion arrow at the target`
- `a conversion page shows steps, kept and changes`
- `the conversion map highlights a format's targets as links and clears with Escape`
- `without script the conversion map is hidden and the lists remain`
- `the conversion map has its room before its script runs` (nothing below it moves)
- `on a phone the intro shows only once the page above it is here` (it would be pushed down)
- `a format page draws its conversions as an interactive map`
- `an app page's conversions map links pages and opens the app for the rest`
- `the conversion list is collapsed but in the HTML`
- `conversion pages link to Batch convert, prefilled`
- `the conversion map keeps dimmed chips opaque and draws no arrow inside a box`
- `on a phone the conversion map lists the targets under the chosen box and draws no arrows`
- `the GladOffice intro shows its four points under the hero on a desktop and at the end on a phone`
- `the GladOffice intro collapses to one line and remembers it`
- `a format hero fits a 1440 x 900 screen and a conversion's glance lines up with its pair`
- `long pages have jump links to their sections`
- `the formats index filters by name, extension and category`
- `the help pages follow the theme switch`
- `no help page scrolls sideways at 390 px`
- `a keyboard page shows each row's Windows and Linux and Mac keys and fits 390 px`
- `the language menu opens the same page in another language`
- `a help page makes no request to another origin`
- `the JSON-LD of each page type parses and names its type`
- `the Help menu opens on hover, focus, keyboard and tap`
