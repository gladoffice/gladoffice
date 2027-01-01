<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors: Design

Part of [editors.md](../editors.md).

## Design (`.glad`)

- **Source:** the owner's design editor, as `packages/artboard`. Its home, gallery and
  document manager are folded into the GladOffice shell.
- **No name field** (owner decision, 2026-11-10). The top bar of Design, Website & App
  and Slides (`packages/artboard/src/components/toolbar/TopBar.svelte`) has no document
  name: the document's name is its tab's, renamed there (docs/spec/shell.md, Header ›
  Tabs › Names). The shell hands the name's stem to the editor (`EditorHandle.rename`),
  which sets the document's `name` without an undo step or an unsaved change; a website's
  exported `<title>` and the export file names keep using it. A separate site title is a
  later decision. Acceptance: `the artboard top bar has no name field`
  (`e2e/web/tab-names.spec.ts`), `rename names the document without an undo step`
  (`packages/artboard/src/mount.test.ts`).
- **Bulk create** (owner decision, 2026-11-09): offered in Design and Slides, never in
  Website & App. It is always in the File menu (and found by command search); the page toolbar
  shows its button only while the page has `{{fields}}`, at the inline end (right in LTR,
  left in RTL), after any Make page responsive control; on phones the bar scrolls
  horizontally to reveal it (`the page toolbar shows Bulk create only on a design or deck
page with fields`). Acceptance (Chromium, `e2e/web/bulk-create-alignment.spec.ts`):
  `Design Bulk create is in the File menu and on the toolbar once the page has fields`,
  `Slides Bulk create is in the File menu and on the toolbar once the page has fields`,
  `Website has no Bulk create`. Replacing a slide moves its section start to the first
  generated slide and puts the generated slides in its custom shows in row order. A CSV or TSV
  file is read in its own encoding, also the GBK of a Chinese Excel (`Bulk create reads a CSV
saved in GBK`, `components/dialogs/dialog-effects.test.ts`).
- **First open** (coordinator decision, 2026-11-15: the Slides first-open CSS budget,
  quality.md, Budgets). Design, Slides and Website & App open without the code and the
  styles of what the opening does not show. These load when they are first shown
  (`packages/artboard/src/components/lazy-parts.ts`, `lazyPart` from
  `@gladoffice/ui/svelte/lazy-part`, the helper Docs uses): the dialogs (Export, Print,
  Header & Footer, Custom Shows, Zoom, Equation, Remove Background, Resize, Bulk create,
  Shortcuts, Insert table, Embed, Chart data, the question with choices), the recording bar,
  the show (Present, the web presentation, Presenter view), the slide sorter and outline
  views, the side panels, the template library (Template library in the editor, below),
  the bars of a mode (Slide Master view, Find, the pen, Annotate) and the colour picker in
  its popover. While one loads nothing shows (a popover that opened empty is placed again
  once its content arrives); a failed load is reported as an error toast and can be tried
  again; a dialog or show that cannot load is closed, so the shortcuts work on. A question that
  cannot be asked is answered as dismissed, but where that would lose work: a show's ink and
  new timings are kept, and a refused recording is offered as a file once more (`the ink of a
show is kept when its question cannot be asked, also after another question`, `a recording
whose question cannot be asked is offered as a file once more`). Once loaded,
  a part stays mounted, so a dialog keeps its choices between openings as before
  (Background music, Document properties and Site settings start anew each time). They are among the artboard
  editor's on-use parts, which the idle preload fetches for an open tab (shell.md, Idle
  preload of the main editors). Acceptance: `a lazy part loads once when first shown and
stays mounted`, `a failed load is reported and tried again`
  (`packages/artboard/src/components/LazyPart.test.ts`), `the resize dialog closes again
when its code cannot load, and the shortcuts work`, `a show whose code cannot load ends, and
the shortcuts work` (`dialog-load-failure.test.ts`), `no first-open artboard module
imports a lazy part statically` (`packages/artboard/src/components/lazy-parts.test.ts`).
- **Storage:** documents are files (`.glad`), with recovery like every other editor.
  The imported editor's own IndexedDB "My designs" store is removed.
  - A save marks the document saved when the shell confirms the write (`saved(file)`),
    and only if it did not change since it was captured (a `.pptx` is written in a
    worker); a cancelled or failed save leaves it unsaved. An edit made meanwhile stays
    unsaved and is reported to the shell again, so the tab stays unsaved. Edits stamp
    `updatedAt` (each its own stamp); display-only changes (a measured text height) do
    not, and are not edits. A recovery capture (`save({ background: true })`) never
    marks it saved. Saving does not stamp the document, so an unchanged document
    serializes to the same bytes. A PowerPoint tab's title keeps its own file's
    extension (`.pptx`, `.pptm`, `.ppsx`). Acceptance: `an edit made while a pptx save is
written stays unsaved and reaches the host`, `a background (recovery) capture leaves
the design unsaved`, `a save the host never confirms leaves the design unsaved`, `a
display-only change during a save does not keep the design unsaved`, `an unchanged
design serializes the same bytes every time`, `a PowerPoint tab and Save As keep the
extension of its own file`.
  - `.glad` is the one file format of every artboard document: a design, a deck, a
    website, an app or a video. It is a ZIP package around a JSON snapshot of the document
    model (The .glad file, below), media type `application/vnd.gladoffice.design+zip`. The document's `kind` decides the editor it opens in:
    a deck opens in Slides, every other kind in Design (Website & App is Design on a website
    or app canvas).
  - The format began as the imported editor's `.oab`; it was renamed before any release, so
    `.oab` files are not read.
  - A file is untrusted: what reaches markup is checked when it is read. Rotation,
    opacity and stroke widths are finite numbers (a bad one takes its default), and a
    picture's `src` is the file's own data (`data:image/…`), a `blob:` URL, a same-origin
    path or empty, never another site (anything else becomes an empty frame); a source
    with a control character (a tab or newline the URL parser drops) is not a path. Font
    weights are integers from 1 to 1000 (else 400), font families plain names (letters,
    digits, spaces, dots and hyphens, else Inter), picture filters finite numbers (else
    neutral). Every colour (page and master backgrounds, text, run colour and highlight,
    fills, outlines and gradient stops, shadows, borders, table text) is a plain colour
    (hex, `rgb()`/`rgba()` or a name) or a gradient of them; a required one takes its
    default (white page, transparent fill, black text), an optional one goes, so a
    `url(…)` never reaches a style. What the canvas writes into a style attribute is a
    known word or a finite number: text and table alignment and text transform, font
    size, line height and letter spacing, shadow offsets and blur, picture corners and
    crop; Set as Default Shape and ruler guides likewise, or they go. The SVG export writes weights and filters as numbers and the HTML export's
    `tokens.css` leaves out a family that is not a plain name, whatever the document holds.
  - Acceptance:
    - `a .glad deck opens in Slides and every other kind in Design`
    - `a .glad file reopens in the editor its kind names`
    - `a crafted stroke width in a .glad file cannot inject markup into a connector`
    - `a picture loads only from the file itself or our origin, never from another site`
    - `a picture path with a tab or a newline cannot load from another site`
    - `a crafted font weight in a .glad file cannot inject markup into the SVG export`
    - `crafted picture filters in a .glad file cannot inject markup into the SVG export`
    - `a crafted font family in a .glad file is not a family`
    - `the SVG export writes font weights and picture filters as numbers`
    - `a hostile font family cannot break out of tokens.css`
    - `every colour from a .glad file is a plain colour: a url() never reaches a style`
    - `crafted text metrics, alignment and picture corners in a .glad file cannot break out of a style`
- **Exports:** PNG, JPG, SVG, PDF and HTML; a design also PowerPoint and Word, a deck
  PowerPoint and handouts (Word); PNG or JPG of all pages is one ZIP
  ([conversions.md](../conversions.md), 7. Slides and Design). A JPG (and every other export without
  transparency: thumbnails, PDF page pictures) shows the page's own background; only
  what the page leaves see-through is flattened onto white. Acceptance: `a JPG export
shows the page's own background colour` (E2E, `e2e/web/design.spec.ts`). An export
  that fails keeps the Export dialog open and says so in it ("Export failed: …" with
  the reason) until the next try or another format is picked. Acceptance: `a failed
export shows its error in the dialog` (`panels.test.ts`).
- **PDF and print page size** (owner, 2026-11-17). A page's size in inches is its px over
  the document's px to the inch (`pxPerInch`, `utils/pages.ts`): a deck's px are
  PowerPoint's (6350 EMU, 144 to the inch), so a 1920 × 1080 slide is PowerPoint's
  13.333 × 7.5 in and matches the deck's own PPTX; every other kind (design, website, app,
  video) is drawn in CSS px, 96 to the inch, so the paper presets export at their real
  size (A4 794 × 1123 px = 595.28 × 841.89 pt, US Letter 816 × 1056 px = 612 × 792 pt;
  A3, A5, A6, Legal and Tabloid likewise). The PDF export (`exportPdf`), the printed
  full-page sheets (`sheetSize`), the canvas rulers, gridlines and guide readouts
  (`components/canvas/ruler.ts`; inches only, there is no cm or mm readout) and the
  PowerPoint export use the same rule. PowerPoint: a deck's px stay 6350 EMU; any other
  kind's are 9525 EMU (96 to the inch), the writer taking the document scaled whole by
  144/96 (`pptxDocument`, `export/pptx-pages.ts`; type, spacing, text margins, strokes, radii and
  effects scale with it, as in Resize, but every element, guide and comment keeps its place,
  `scaledWhole`), so an A4 design is an A4 slide (8.27 × 11.69 in)
  and 16 px type is 12 pt. A PPTX keeps inches, not px, and no document kind: it opens as
  a deck, at 6350 EMU a px, so a design comes back at its own inches but 1.5 times its px
  (A4 794 × 1123 → 1191 × 1685); a deck comes back at its own px. A PDF page side is at most 200 in
  (14,400 pt, the PDF limit): a longer page (a long website page) scales down as a whole.
  The page picture's density is set in dots per PDF inch, not per page px: the Export
  dialog's 1×, 2× and 3× are 144, 288 and 432 dpi on every kind, as the deck's always
  were, so a page picture is never coarser than before; the canvas stays within the
  browser's limits (32,767 px a side, 268 MP). The CLI and MCP export no PDF of a design
  (`convert` lists no .glad → pdf route, `render` writes PNGs), so the app is the one
  place this rule lives. Acceptance (`pdf.test.ts`, `print.test.ts`): `an A4 design
exports at A4: 595.28 × 841.89 pt`, `a US Letter design exports at 612 × 792 pt`,
  `a deck's PDF page is its PowerPoint slide size`, `no PDF page side passes 200 in`,
  `the page picture is never coarser than 288 dpi at 2×`, `a design's full-page print
sheet is its paper size`; (`ruler.test.ts`) `a design's ruler is in real inches: A4 is 8.27
in wide`, `a deck's ruler keeps PowerPoint's inches`, `a guide's readout is its distance
from the centre in the document's inches`; (`pptx-pages.test.ts`) `an A4 design exports as
an A4 PowerPoint slide, 9525 EMU a px`, `a design's elements, guides and comments keep their places on
the slide`, `objects beside the page centre keep their place in
PowerPoint`, `a deck keeps 6350 EMU a px, and its px through
PowerPoint and back`; (E2E `design-pdf-size.spec.ts`) `a design's ruler is in real inches,
a deck's in PowerPoint's`; (`conversion-matrix.test.ts`) `the CLI offers no design PDF of its own`.
- **Export shows its progress at once** (owner rule, 2026-11-12; shell.md, Long actions
  give immediate, visible progress). Export marks its button busy ("Exporting…",
  `aria-busy`) and waits for that frame to paint (`nextPaint`,
  `@gladoffice/platform/yield-to-main`) before any work (fonts, rasterizing, PDF, SVG, HTML,
  PowerPoint, Word). An export of several pages ("Exporting page n/total…") waits for a
  painted frame after each page's progress, so every step shows: in the dialog's PNG and JPG
  loop and in `exportPdf`, `exportDocx` and `exportHandouts` whenever they report progress.
  Copy this page as an image paints the busy Export button before the page is drawn, still
  inside the clipboard promise so Safari keeps the click's permission. Acceptance:
  `Export design paints Exporting… before the page is drawn`, `Export design paints each
page's progress before that page is drawn` (`panels.test.ts`), `each PDF page's progress
paints before the next page is drawn` (`pdf.test.ts`), `each handout slide's progress
paints before the next slide is drawn` (`handouts.test.ts`).
- **HTML export language.** Every page of the HTML export (deck, website, app screens and
  their overview, design pages) declares the language of the document's text, not the
  interface's: `<html lang>` is the language its text is written in, detected without a
  model (`documentLanguage` in `packages/artboard/src/template-rules/detect-lang.mjs`, the detection
  the template catalogue uses), else the interface language when the text is too short to
  tell; a detected language that the interface language narrows keeps the interface's
  region or script (Chinese text with the interface in Traditional Chinese is `zh-TW`).
  A right-to-left language (Arabic, Persian, Urdu, Hebrew …) adds `dir="rtl"`; the pages
  themselves stay laid out as on the canvas (`dir="ltr"` on each page, each paragraph's own
  direction). Designs carry no language field: one copied from a template would go stale
  as the text is rewritten, translated or replaced keeping content, so the text decides.
  Acceptance: `the HTML export declares the language of a Chinese, an Arabic and an
English design`, `the HTML export falls back to the interface language when the text
cannot tell` (`html.test.ts`), `a deck exported as HTML declares its text's language`
  (E2E, `e2e/web/html-media-export.spec.ts`).
- **HTML export formats** (owner, 2026-11-02). Every artboard kind (website, app,
  design and slides) exports either **Website folder (.zip)** or **Single HTML file**.
  The folder contains `index.html`, the other pages, shared `css/site.css`, per-page
  CSS, `js/site.js`, `tokens.css`, and the used `fonts/` and `assets/` files. Relative
  references work after extraction; fonts keep their licences. An SVG picture is a file
  of the folder (`assets/n.svg`, as a raster picture is; owner request, 2026-12-09: inlined
  art made a page weigh a megabyte) only when it is inert (`inertSvg`, `export/html/assets.ts`:
  `safeFlyThroughSvg`'s gate, and no character reference, `xml-stylesheet`, `<set>`,
  `<animate>` or XHTML namespace), since opened by its address it runs in the site's
  origin; any other SVG stays its data URL in its `<img>`, where it runs no script.
  Acceptance (`html.test.ts`): `an inert SVG picture becomes a file of the folder`,
  `an SVG picture that could run script stays its data URL, never a file of the site`. The README.md writes the document's names and text with `<`, `>` and `&` as
  entities, so a code host that shows it as Markdown shows them as text. Its page summaries
  follow the exported slides and their link numbers and omit hidden content. Acceptance
  (`outline.test.ts`): `deck README links use the shown slide numbers`, `hidden groups leave no text, links or effects in the README`.
  **Credit link**
  (owner, 2026-12-07): every README an export writes (this README, the Astro project's
  and the Hugo project's
  README and their `DESIGN.md`, the Remotion project's README) names GladOffice as a link to
  `https://gladoffice.com/`: `[GladOffice](https://gladoffice.com/)` in Markdown,
  `GladOffice (https://gladoffice.com/)` in plain text. The exported pages and their CSS
  (which the single file inlines) carry no credit beyond
  `<meta name="generator" content="GladOffice">`. Acceptance: `tokens.css and README describe
colors, fonts and pages` (`html.test.ts`), `an Astro project has package.json with a
caret range of astro, a static config, a layout and a page per page file` (`astro.test.ts`), `a video
exports a Remotion project with its files` (`remotion/write.test.ts`). The single file
  carries all styles, scripts, fonts, pictures, clips and slide sounds inline, including
  large files. It reuses Present's inlining, while keeping live embeds as exports do.
  Multiple website, app or design pages become sections of one HTML document, with
  links to pages and elements rewritten to in-page links. Each section keeps its own
  layout, colours and motion; external links retain their existing behaviour. A combined
  app keeps viewport coverage when any screen reaches under the device's bars.
  The export dialog has a two-way choice directly under its HTML tile, remembered
  across openings and sessions. Until the user chooses, websites/apps default to the
  folder and designs/slides to the single file. No additional controls are introduced.
  Acceptance:
  - `HTML website folders carry shared CSS and JavaScript plus page styles and assets`
  - `single HTML exports inline fonts, pictures, large clips and slide sounds`
  - `single HTML exports join pages with in-page links and independent page runtimes`
  - `single HTML exports keep embeds live while Present keeps placeholders`
  - `each page in a single HTML export plays its own motion and follows in-page links`
  - `single HTML app links play their destination screen's arrival`
  - `the HTML format choice uses kind defaults and exports the remembered choice: site`
  - `the HTML format choice uses kind defaults and exports the remembered choice: app`
  - `the HTML format choice uses kind defaults and exports the remembered choice: design`
  - `the HTML format choice uses kind defaults and exports the remembered choice: deck`
    (`packages/artboard/src/export/html/formats.test.ts`,
    `packages/artboard/src/export/html/runtime.test.ts` and
    `packages/artboard/src/components/panels/panels.test.ts`).
- **Templates:** 11,688 templates in 31 categories (2026-11-12; the current count is
  `packages/templates/src/counts.json`), searchable from Home and inside the
  editor. Inside the editor, "Replace the whole design" never moves a document between
  editors: a deck stays a deck (Slides) and a design, website or app stays in Design.
  Acceptance: `replacing the whole design keeps a deck in Slides and a design out of
it`. A template applied to a document with content keeps the content when the
  template is of the document's kind: a presentation template on a deck, a design
  template on a design, a website template on a website, an app template on an app
  ([template-semantics.md](../template-semantics.md), Keeping content). The choices that
  bring the template's own text in come with the template's Language list, as its
  preview has (template-semantics.md, The template's language). The library's preview
  page, opened from the editor, offers a "Preview: Template | My content" switch that draws
  the template's pages with the current page's own content (template-semantics.md,
  Preview).
  - **Template library in the editor** (owner decisions, 2026-12-05): there is one template
    browser. The side Templates panel is gone; the rail's (and a phone's tab bar's)
    **Templates** button opens the template library, the Home gallery's own view
    (`TemplateGallery` and its preview, `@gladoffice/artboard/gallery`), in a full-size
    overlay over the editor (`packages/artboard/src/components/library/`, a lazy part:
    it loads on first use, `onUseAfterOpen`, never in first open). The overlay is the
    editor's own (no address of its own; Escape or Close returns to the editor), and every
    way in (the rail, Slides' Choose a template pill, an empty page's Choose a template)
    shows it over the whole window, centred, like File › New from template's (shell.md,
    Editor dialogs over the whole window); the
    gallery's rail and the preview's facts (size, style, use, author, tags) filter it in
    place. The library is scoped to the editor's kinds exactly as the panel was
    (`editorLibrary`, `components/library/scope.ts`), in every language:
    - Slides: presentations, with the gallery's size filter; My templates first (below).
    - Website & App: websites and mobile-app screens, the rail starting on the open
      document's kind.
    - Design: every other category except the video ones, with the gallery's category
      rail and size filter. The size filter starts on **This size** (the open design's
      shape, `a:<w>x<h>`, the templates of the same aspect; with none of that shape the
      library shows every size). Its "All" view interleaves the categories: it takes them
      in turn, in the library's category order (`catalogCategories`), each giving its next
      template in the library's ranked order (template-semantics.md, Importance and the
      library's order), so no single category fills the first screens (owner decision,
      2026-12-05). The size filter filters before the interleave; a single category, a
      search query, Slides, Website & App and Video keep the ranked order, and so does the
      Home template library.
    - Video: `video`, `mobile-video` and `social-story`, then presentations, whose slides
      become scenes (video.md, 1, Presentations as videos).
    - **My templates** (Slides; design-slides-more.md, My templates): the user's saved
      templates are a category of the library, listed first, shown only when there are
      some. Their preview page has a Delete template button; deleting the last one shows
      every template again. A template file opened again (File › Open template file…)
      replaces the cached copy, so its preview shows the new version.
    - The overlay is a modal dialog (`aria-modal`, through the shared `modal` action of
      `@gladoffice/ui/modal`): the editor's keys and clipboard (Delete, Ctrl+Z, S in Video,
      Ctrl+V…) never reach the document behind it. Every editor key and clipboard handler on
      the window or the document goes through one guard, `inModal` (`@gladoffice/ui/modal`),
      or is listed with its reason in `packages/artboard/src/components/editor-keys-modal.test.ts`.
      With no hosted catalogue (the editor mounted without one) a deck's library holds its
      own templates, so File › Open template file… still previews and applies.
    - Category names (owner decision, 2026-12-05): the `doc` category is called
      "Printable page" and the `worksheet` category "Worksheet" (until then "Doc" and
      "Worksheet & Sheet"); the ids stay.
    - Categories follow catalogue counts, largest first, with their previous order
      breaking ties (shell.md, Home, Category order).
    - The preview page offers the choices of template-semantics.md (The choice) directly,
      and each page of the template its own buttons (template-semantics.md, One template
      page). The Design panel's Change layout opens the library too.
    - **No side panel on open** (owner decision, 2026-12-05): every design-based editor
      (Design, Slides, Website & App, Video) opens with no side panel open, as Slides and
      phones did; the rail opens one.
    - **Empty states:** an empty page of a design, website, app or video shows a **Choose
      a template** button under "Your page is empty" (or "Your scene is empty"), which opens
      the library (`data-command="canvas.Choose a template"`); an empty deck shows its own
      (presentation.md, Choose a template).
    - Acceptance: `each editor offers its own kinds of template`, `the library starts
scoped to the editor's kinds and size`, `My templates is the first category of a deck's
library, only when there are some`, `the Design library's All view takes the categories in
turn, each in its ranked order` (`packages/artboard/src/components/library/scope.test.ts`),
      `every design-based editor opens with no side panel`, `the rail's Templates button
opens the library over the editor, scoped to it`, `the empty page's Choose a template opens
the library`, `the preview page shows the choices instead of Use this template`, `the
Design library's All view filters by size before it takes the categories in turn`, `This
size keeps the open design's shape, and every size when there is none`, `the library over
the editor keeps the editor's shortcuts from the selection behind it`, `deleting the last of
My templates leaves its category for all templates`, `the New slide menu offers the pages of
a deck made from My templates`, `a template file opened without a hosted catalogue previews
in My templates`
      (`packages/artboard/src/components/library/TemplateLibrary.test.ts`; `every editor key
and clipboard handler on window or document skips a modal dialog`
      (`packages/artboard/src/components/editor-keys-modal.test.ts`); `S in a modal dialog over the
video (the template library) never splits the clip behind it`
      (`packages/artboard/src/components/video/Timeline.test.ts`); `This size…` also in
      `packages/artboard/src/gallery/sizes.test.ts`), `change layout opens the template
library` (`packages/artboard/src/components/panels/DesignPanel.test.ts`), `a template file
opened again after an edit previews and applies the new version`
      (`packages/artboard/src/components/panels/myTemplates.test.ts`), `says aria-modal, which the
editors' window shortcuts skip`, `inModal tells an event inside an open modal dialog from the
editor's own` (`packages/ui/tests/modal.test.ts`), `the doc category is called Printable
page and the worksheet category Worksheet` (`packages/templates/src/categories.test.ts`),
      `the rail's Templates button opens the library over the editor` (E2E,
      `e2e/web/editor-template-library.spec.ts`).
  - Search works in every UI language whatever the UI language is set to: a query word
    maps to the English tags through a concept lexicon (`packages/templates/lexicon`).
    The lexicon covers every tag at least two templates share, so a template's subject
    (porcelain, salt marsh, a city, a festival) is found from any of the 21 UI
    languages, not only its category or style. Every style of the style vocabulary is a
    concept too, and so is every look (template-semantics.md, Styles and looks).
    `scripts/build-lexicon.mjs` fails when a language covers less than 95 % of the
    concepts, of the styles or of the looks. The lexicon comes one
    language at a time (`searchCatalog`): the UI language's, those of the query's writing
    systems, English's (style and look terms beyond their names, template-semantics.md) for
    a query with a Latin letter, and every Latin-script language once a Latin word matches
    nothing, so a word typed in another language than the UI's is still found. These
    languages and buckets are chosen in one place, `@gladoffice/artboard/search/expand`
    (`queryLangs`, `lexiconBuckets`, `LATIN_LANGS`), which the picture library's search uses
    too (`lexiconExpander`; IMAGES.md §12, Searching), and so do the SVG asset, music, sound
    effects and 3D libraries through `@gladoffice/templates/lexicon` (`expandQuery`, the one
    expander over the template files' shards) and `@gladoffice/platform/search-lexicon`
    (libraries.md, 9, Search in any language). Acceptance: `loads
the shards of the query's writing system`, `a Latin word that matches nothing loads
the Latin-script shards` (`packages/artboard/src/gallery/catalogSearch.test.ts`).
  - A search reads the index of each category in its scope (`search/<category>.idx`),
    adding its `.cjk` for a CJK query and using the search text on failure (Prebuilt below).
    Each file has its own budget (quality.md,
    Budgets: per category, no ceiling over all of them). A search in Template library
    reads every category's file, in parallel, and ranks them as one catalogue, so its
    results are those of one index over every template.
  - The catalogue derives search words from each template's pictures, by the kind the
    asset manifest records: "illustrated" only for illustrations, "photo" only for
    photographs, "with images" for any artwork, and "photo frames" for empty frames
    the user fills. A photograph never makes a template "illustrated".
  - **A topic in a sentence** (2026-12-31; TODO, Without AI, the rest). A topic as people and
    agents write it ("a talk about coral reefs for my biology class") holds more words than any
    one template has, and found nothing: 6 of 9 such sentences on the catalogue of that day.
    When a query has four words or more besides the function words and the search above finds
    fewer than 8 templates, the templates near the topic follow them, nearest first; all of
    them, so that the gallery's filters choose among all. Each word, with the lexicon's
    synonyms, counts by how few templates have it and by where a template has it (its name
    before its text). A template is near only when it shares a subject: a word of the lexicon,
    or a word that stands exactly in its tags or uses, in no more than 5 % of the templates.
    A typo, a word found only in names or texts (they hold every language's function words), a
    word of two letters that is not itself a tag ("me" is sesame in the lexicon) and a single
    Korean syllable are no subject, so an unknown topic finds nothing. A style and a category
    named stay conditions; of two categories, either will do. It is part of
    `TemplateSearch.search`, so the gallery, the editor's library, the in-app agent
    (`template_search`, and `write_content` without a template) and `design search` /
    `design_templates` give the same list; no control and no text of its own. Budget: 60
    source lines. Acceptance: `a topic in a sentence finds the templates nearest to it`, `a
topic no template shares a subject with finds nothing`, `a topic keeps the category it names`,
    `every near template is given, for the gallery to filter`, `a short query never takes the nearest
templates` (`packages/artboard/src/search/templateSearch.test.ts`).
  - **Names first** (owner, 2026-11-27: "The Lantern Below" listed 362 templates with that
    template buried among them; review of 2026-12-02: whole words only). The search finds the
    same templates as before, but for the names below; only their order changes. The templates the query names come
    first, by the rule of libraries.md, 10, Search order: a name that is the query (case,
    diacritics, punctuation and spacing aside), then a name that starts with the query at a
    word boundary, then a name that holds every query word but the function words as a
    whole word (in Chinese, Japanese and Korean, a word of two characters or more anywhere in
    a run, and a boundary wherever Latin meets these scripts: libraries.md, 10); then every
    other template the search found, each group in the search's own order. A word inside another word never counts ("cat" does not name
    "Catalogue", "pet" not "Petit-déjeuner"); a query of one character or of function words
    alone keeps the search's order and builds no index. A template's names are its name, its
    English name (`i18n.en`: a base name may be Chinese, with "Reed Window Courtyard" as
    its English name) and its names in the interface language (the catalogue's names file for that
    language, which `searchCatalog` loads beside the search for the scope's categories, and
    the metadata's `i18n`). `searchCatalog` applies it to the search's ranked ids
    (`templateNamesFirst`, a names index per catalogue engine and language, built in slices
    that yield to the page while the search data loads; a query then costs what the names
    holding its first word cost), so the gallery's All view, a category, the editor's template
    library, the agent and the CLI all list them so. The results never wait for the names files: when
    they are not in by the time the search has its results, that search keeps the search's
    order, and a file that fails (one category's, in one language) is not asked for again,
    in any scope, until the interface language changes (to English too, with or without a
    search in between) or the page reloads; a query typed over neither starts the names
    index nor ranks by it. The CLI's and MCP's `design search` take the query's language
    (`--lang`, `lang`; default English). A template the query names by id still comes
    before them.
    Acceptance: `a template named by the query comes first, then names holding the phrase`,
    `a name matches without its function words required`, `names first changes only the
order`, `a short query does not promote names that only contain it inside a word`, `a
one-letter query keeps the engine order`, `a name from the names files counts`, `a failed
names file is asked for again after a change to English and back, not for another scope`,
    `a search replaced while its names index builds ranks no names`, `a failed names file is
asked for again after a language switch with no search between`, `a search replaced before
its names arrive builds no names index`
    (`packages/artboard/src/gallery/catalogSearch.test.ts`), `CLI search names a template by
its name in --lang first` (`packages/cli/tests/catalog-search.test.ts`), `"The Lantern Below" typed into
the gallery shows its template first` (`packages/artboard/src/gallery/names-first-gallery.test.ts`),
    `"The Lantern Below" lists its
template first` and `a name in another language comes first`
    (`packages/templates/src/search.multilingual.test.ts`); over the real catalogue, a table of
    45 queries (short words, mixed Latin and CJK names, a Chinese base name, stop words alone, exact and multi-word names, names typed in
    French, Spanish, Chinese, Japanese and Korean, one- and two-character CJK, typos), each
    the engine's set in the rule's order, and `a warm query costs at most 10 ms of names
first` (`packages/templates/src/search.names-first.test.ts`).
    The names in the names files (Spanish, Japanese, Korean, Traditional Chinese) are not in
    the search index (adding them grew the search data by 17.6 %, 2026-12-02). Instead the
    interface language's names file, already loaded for the order, is matched by the same
    rule: a template whose name there the query names is added to the results in its name
    tier, after the templates of that tier the search found (owner decision, 2026-12-02).
    This is the only way names first adds templates; it downloads nothing more, and a name
    in a names file of another language than the interface's is not matched.
    Acceptance: `a name in the interface language's names file finds its template` and `a
names file of another language adds nothing` (`packages/artboard/src/gallery/catalogSearch.test.ts`),
    `a name typed in the interface language finds its template`
    (`packages/templates/src/search.names-first.test.ts`).
  - A query matches every word it names, function words aside. When no template does,
    results missing any one word are shown: the results missing each word take turns,
    starting with those that keep a category the query names, so "flyer for a bakery"
    lists flyers and bakery templates alternately, a flyer first. A word naming a style
    that the searched templates have, in any language, is never the missing word: results
    in another style would look like matches, so the Chinese for "blue watercolor wedding invitation" (no watercolor
    wedding invitation exists) lists watercolor templates only. When nothing keeps the
    style words and all but one other word, the style words alone are searched. A style
    no searched template has, and a profession or literary style (`prof-*`, `lit-*`:
    "Weddings", "Cafe", "Bakery", "Haiku"), is no condition: its words stay subject words.
  - Acceptance: `a template's subject is found from every UI language`,
    `keeps the named category when no template matches every word`,
    `the results missing one word never miss a style word`,
    `keep the style and drop the category when nothing in it has the style`,
    `keep only the style words when nothing else matches with them`,
    `a profession style names a subject, never a condition`
    (`packages/artboard/src/search/templateSearch.test.ts`), `keep the style word`
    (`packages/templates/src/search.multilingual.test.ts`),
    `a photograph never makes a template illustrated` (`packages/templates/src/facets.test.ts`)
  - The search index is built in the browser when a search first needs it, in chunks
    that keep typing responsive (`lazyTemplateSearch`, `prepare`). Its radix tree
    compares a word's first character with each child of a node in turn, so a node with
    thousands of children makes indexing slow: the catalogue's CJK unigrams and bigrams
    once gave the root 5,051 children, and indexing all 5,754 templates took 15 s in
    JavaScriptCore (Bun; about 26 s to the first results in WebKit) and 4.5 s in V8
    (2026-10-20). These rules preserve the full index's hits and scores. See **Gallery order**
    below for how prebuilt files order tied results.
    - The index stores each CJK character as four characters of a 32-character
      alphabet (U+0080–U+009F, which `tokenize` never leaves in a word): no node has
      more than 32 CJK children, and a CJK word's coded length is four times its
      length, so prefix weights stay those of the uncoded word.
    - A query without CJK is answered by an index without the CJK words, half of the
      catalogue's. They still count in its field lengths, so every other word scores as
      in the full index, and a word without CJK can match no coded CJK word, by prefix
      or with a typo. The first query with CJK adds the CJK words to that index, in
      slices too, never indexing the other words again; the index then answers every
      query.
    - The index is built the way MiniSearch builds it, into the same structure, at a
      fraction of the cost (`quickIndex`). MiniSearch adds each occurrence of a word on
      its own, a walk down the radix tree and three map updates, 3.2 million times for
      the catalogue, and counts each field's words in a set of its own. Instead each
      word looks up a plain list of its occurrences once per occurrence (a word met again
      in the same field adds to its last entry, which also counts the field's different
      words), the CJK characters are counted by their codes without making a string of
      each, and the words go into the tree once all documents are in. The text path
      inserts them in first-occurrence order, which gives the tree the same shape. A word's
      per-field document map is built from its list when a search first looks it up, with its fields and
      documents in MiniSearch's order: a search reads a few words, never most of the 2.9
      million (word, field, document) entries. With the multilingual data loaded, CJK
      words (one or two characters) are only ever looked up whole, so they stay in a
      hash map keyed by their character codes beside the tree; a prefix lookup
      (`unknownWords`) finds the word and the bigrams it starts. Without that data a CJK
      word is a prefix whose matches score in the tree's order, so the words go into the
      tree. Indexing runs in slices of 12 ms, each in a new task (a message, not a timer,
      which browsers hold back 4 ms when nested).
    - Measured 2026-11-10 on the whole catalogue (11,688 templates; about 3.2 million
      index words, 1.35 million of them CJK) on an idle development machine (load
      average 1.0–1.4), against the code before both changes, every result list the
      same:
      - Chromium page, the data already fetched, all categories, time to the results:
        first Latin search ("resume", "invitación boda") 2.2 s → 0.75–0.79 s, first
        CJK search (Chinese "poster" and "wedding invitation", Japanese "poster") 3.3–3.4 s → 1.0–1.1 s, a CJK search after a
        Latin one 3.2–3.4 s → 0.28–0.30 s.
      - Node CPU time, a fresh process, all categories with their lexicon shards: first
        search for "resume" 2.63 s → 1.13 s, "invitación boda" 2.67 s → 1.15 s, Chinese "poster"
        4.14 s → 1.57 s, Chinese "wedding invitation" 4.14 s → 1.69 s, Japanese "poster" 4.16 s → 1.69 s (data parsing
        and module loading included).
      - Node CPU time of the index alone, best of six in one process: Latin 2.21 s →
        0.72 s, the CJK words added afterwards 3.51 s (a second full index) → 0.28 s.
        Under the E2E load of the same day (load average 50–60) the browser had taken 37 s
        for a first Chinese search and 5.8 s for a Latin one. Budget: a first search answers
        within about 1 s of CPU time on an idle machine in any script, and the first CJK
        search costs at most about 1.5 times the first Latin one.
    - **Prebuilt** (coordinator, 2026-11-29: a first search in All still took 6–10 s on a
      loaded machine after the staging in workers and a category at a time, 21 s before
      them). The template-site build counts the words for the browser.
      Measured with `node --import tsx tools/bench-template-search.mjs` (a fresh Node
      process, every category, "birthday", the index staged on the main thread; load average
      15–26, so read the CPU time): 12,258 templates, CPU 7.2–7.9 s, of it 1.0 s reading and
      parsing 21 MB of search text; the profile of a run: counting the words (`Stager`,
      `toIndexed`, folding and splitting) 2.4 s, joining the parts 0.5 s, filling the tree
      0.45 s, garbage collection 0.4 s. A browser spreads the counting over up to eight
      workers and still pays it in CPU time, which a loaded machine and a slow laptop
      count in full; what is left on the main thread is joining and filling. Counting the words
      is a function of the data alone, so it moves to the template-site build, and the
      browser only reads the result:
      - **Files.** `writeTemplateFiles` calls `buildSearchIndexFiles` on the committed
        `src/catalog/<category>.json` and `src/search/<category>.json`. It writes
        `search/<category>.idx` (words without CJK) and `search/<category>.cjk` (CJK words)
        into the build output, `dist-tmpl/` or `dist/templates/`. These files live only in
        the built site. Generating all 64 takes 10–20 s on one core (10 s idle, 22 s under load). The gallery's tag
        filter reads the search text's `t` lists from a third file per category,
        `search/<category>.tags.json` (template id → its translated tags, plain JSON the
        host compresses; 1.27 MB Brotli for All against the text's 4.0 MB), through
        `loadTranslatedTags`, and from the search text where that file is missing (a
        checkout, an older template site). Acceptance: `the tag filter reads each
category's translated tags from its tags file, the search text only without one`
        (`packages/templates/src/search-index.test.ts`). The `.idx` and `.cjk` each hold what `Stager` makes
        (`StagedWords`, `StagedCjk`: each word's postings, (document, field, count)
        triples in the order `Stager` meets them, the words in the order they first occur,
        every document's field lengths), with documents numbered by their place among the
        category's templates in the summary's order (`src/index.json`, which is also the
        order of `catalog/<category>.json`), and is gzipped by us (level 9): the template
        site's host compresses text types only, and a browser unzips with
        `DecompressionStream('gzip')`. Unzipped, a file is one line of JSON, the header
        (`v: 1`, `docs`, `fields` (10), `keys`, the byte length of each section after it,
        and for `.idx` `styles`, the lowercased English names of the styles and looks the
        category's templates have, which `styleWords` made of the text, and `ids`, a
        fingerprint of the templates' ids in order), then its sections, all numbers
        unsigned variable-length integers (seven bits a byte, low first): the words (`.idx`:
        UTF-8, a line each; `.cjk`: each word's number as `cjkPairKey` gives it), the
        field lengths (`.idx`), each word's number of postings, then the postings as two
        columns that unzip better than three numbers in turn: the documents (each
        relative to the word's previous posting) and the fields with the counts
        (`field + 10 × (count − 1)`). One module, shared by the build and the
        browser (`packages/artboard/src/search/staged-file.mjs`, beside `stage-core.mjs`,
        the words' code moved out of `stage.ts` so that the plain Node build scripts import
        it, as they do `lexicon-shards.mjs`), encodes and decodes it. Totals over the 32
        categories (12,258 templates): `.idx` 3.02 MB gzip against the search
        text's 3.7 MB Brotli, `.cjk` 2.22 MB gzip, fetched only by a query with CJK;
        a category's `.idx` is at most 1,024 KiB (Presentation 0.64 MiB, Website 0.54
        MiB), the same ceiling as its search text had.
      - **The browser.** A search fetches the `.idx` of every category of its scope,
        no text and no worker. A file is decoded as it comes (variable-length integers into the `Int32Array`s of `StagedWords`, the
        documents renumbered into the scope's) and joined as before (`Joined`): the parts
        join as they come, the tree is filled once all are in, a word's entries are read
        when a search first looks it up. The results have the same documents and scores as
        the text index, with the tie order described below. The `.cjk` files are fetched for the first query with CJK
        only (no CJK file is fetched for another query, which the staging in workers did
        once the index was in), joined in slices, and the index then answers every query,
        as before. The library offers `loadSearchIndex(category)` for the built site's
        files. A dev checkout, unit tests and the CLI stage the text on the main thread.
      - **Gallery order.** The browser ranks the summary by importance and the day's occasions
        before searching (`rankTemplates`), so the scope's order is not the files' (the
        summary's: newest first). The library gives each category's ids in the files' order
        (`fileIds`, which make the fingerprint); the browser numbers the files' documents by
        the scope's order (`renumber`) and puts each word's postings in it, so documents score
        and tie as in the text path. The tree's words go in the order they first occur in the
        files' order, not in the scope's, so equal scores reached through different words of
        one prefix or typo can list in another order than the text path lists them, never
        different documents or scores. Compared with the text path on the ranked index
        (2026-11-28, a day with the Christmas boost, and 2026-02-05; 309 queries in eight
        languages and 274 prefix, typo and pair queries): one list in 583 differed, at rank 166
        of 200, the same documents.
      - **Falling back to text.** The prebuilt files are an optimisation, never a
        requirement: a category whose `.idx` is missing, damaged, of another format version
        or made for other templates than the app's summary lists (the fingerprint of the
        ids, or the number of documents, differs: the template site is deployed first, and
        an app that is cached or not yet deployed has an older summary) is staged from its
        search text on the main thread in slices, as before, and a `.cjk` file that fails
        leaves its category's CJK words to the same staging. A library without
        `loadSearchIndex` (a test's, an embedder's) searches its `loadSearchResources` text the same way. The
        search fails only when the text cannot be had either.
      - **Removed.** The Web Worker pool (`stage-pool.ts`, `stage.worker.ts`,
        `stageInWorkers`, `StageOffThread`): nothing is left to count in the browser, and a
        worker per category part and eight of them were the load the staging added.
      - Taken up again from the rejection of 2026-11-10 (an index in advance was 5,793 KiB
        Brotli against the text's 3,730 KiB, and turning it into the index's maps still
        cost 2.3–2.7 s): the words' lists are the staging's own output, not the maps, which
        are built from a word's list when a search first looks it up, as they have been
        since the staging was moved to lists; the words cost 3.02 MB gzip, not more than
        the text, and the data is still fetched at a search, not on opening the gallery
        (quality.md, Template library).
      - Measured 2026-11-29 (`node --import tsx tools/bench-template-search.mjs`: a fresh
        process per run, every category, 12,258 templates, the catalogue loaded as the gallery
        has it; the search text staged as it was (`--text`) and the prebuilt files alternated,
        load average 15–17, the same hits): "birthday" in All, CPU 10.1 s (7.7–11.6, five
        rounds) → 3.3 s (3.1–3.9), wall 7.5 s (5.6–9.0) → 2.1 s (2.0–2.7); the Chinese word for birthday under the
        Chinese UI, CPU 9.3 s (7.6–10.1, four rounds) → 3.5 s (3.2–3.9), wall 6.5 s
        (5.1–7.3) → 2.3 s (2.1–2.7). A second query costs 40–80 ms either way. Bytes: a
        Latin search fetches 3.02 MB of `.idx` (gzip) instead of the text's 3.7 MB Brotli,
        and a CJK search the `.cjk` files' 2.22 MB more. Where a prebuilt run's CPU goes:
        filling the tree 0.47 s, joining the parts 0.39 s, decoding 0.14 s, unzipping
        0.09 s, garbage collection 0.17 s. Decoding all 32 `.idx` files takes 105 ms warm
        (227 ms cold), all `.cjk` 65 ms (223 ms). The benchmark then took the summary in its
        file order; the app ranks it for today (template-semantics.md, Importance), and
        since 2026-12-02 the benchmark does too (see the next point).
      - **First search in All.** The first search in All shows its results within a few
        seconds, on a Fast 4G network too (DevTools' preset), with the same results as on a
        fast network. Every category's catalogue and index file are asked for at once, never
        one after another; a failed index file is answered from that category's search
        text; a query typed again while the files load waits for the same files and shows
        only its own results, and the query it replaced reads no index once its files are in
        (reading a word sorts its postings on the main thread; `searchCatalog`'s `replaced`).
        A category's `.idx` and `.cjk` both carry the fingerprint of its build (its ids in
        order and each one's indexed text, `buildFingerprint`): a `.cjk` from another build
        (the site updated after the words arrived, even by a title alone), or a pair that
        names no build (the earlier format), is answered from the text (retro review,
        2026-12-02; second and third reviews, 2026-12-03). A category file's documents are in the summary's file order,
        the scope's in the ranked order, so a word's documents come out of order once
        renumbered. They are sorted when a search first reads the word (`Joined.data`,
        `sortDocuments`), never all at once on arrival: sorting each of the catalogue's
        words took 2.6 s of the main thread, most of a first search in the browser, and a
        search reads a few words. Measured 2026-12-02 on a production preview in Chromium
        (`node tools/measure-template-search.mjs <url>`, with and without `--network
fast-4g`; "birthday" typed key by key, 12,270 templates; a loaded machine, load
        average 17–44, so times are wide): the main thread's work from the first key to the
        results went from 8.0 s to 4.6 s (CPU profile; renumbering 2.6 s → 0.06 s); the
        first results came after 7.2–8.9 s before (load 28) and 4.0–4.9 s after (load 17–20)
        on the local network, after 9.6–11.4 s before and 7.2 s after on Fast 4G, where the
        `.idx` files take about 3.5 s to arrive. What is left is joining the parts (0.8 s),
        filling the tree (0.7 s) and decoding (0.4 s) at that load, the next place to look;
        an idle machine's numbers wait for the final build (TODO.md).
      - **Filling the tree** (2026-12-02). The catalogue's tree holds 70,432 words (262,000
        keys over the 32 categories) and its root 485 children. MiniSearch's `set` finds a
        node's child by comparing the word's next character with each child's edge in turn,
        so most of the fill was spent scanning the top nodes. The tree is now filled by
        `treeFiller` (`packages/artboard/src/search/fill-tree.ts`), which makes the same
        edits in the same order (a split edge still moves behind its node's other edges) and
        keeps, for a node of eight children or more, its edges by first character while the
        tree fills: the same nodes, with their children in the same order, so the same
        results in the same order. The words' order (`Joined.ordered`) is a counting sort by
        first document, each document's words then by their place among its category's keys,
        instead of a comparison sort of every word. Node CPU time, the catalogue's 70,432
        words, twelve rounds alternated at load 55–70: `set` 1,463 ms, `treeFiller` 614 ms
        (median). The first search ("birthday" in All, `tools/bench-template-search.mjs`, a
        fresh process a run, five rounds alternated with the code before, load 2–4): CPU 991 ms
        → 882 ms, wall 651 ms → 552 ms (medians), RSS after the first search and a second one
        ("birthdays") 320 MB → 235 MB (the first search's and the peak RSS are not measured);
        every result list of 25
        queries (prefixes, typos, several words, Chinese, Japanese, Russian, none) the same,
        id for id. Joining the parts is left: 262,000 lookups of a word in a map of strings
        (the postings' scan is a tenth of it); a shared word list across the categories'
        files would make them numbers, a change of the file format, not taken up.
        - Acceptance: `fills the tree as SearchableMap.set does, child order included`
          (`packages/artboard/src/search/fill-tree.test.ts`), `orders the words by their
first document, then by their place in its category` (`packages/artboard/src/search/joined.test.ts`).
        - Acceptance: `the first search in All shows its results within a few seconds, on
Fast 4G too` (`packages/artboard/src/gallery/catalogSearch.test.ts`, structural, and
          `e2e/web/template-search-time.spec.ts`, timed with room for a loaded machine: 10 s,
          and 15 s on Fast 4G), `a category's failed index file is answered from its search
text`, `a query typed again while the first one loads shows only its own results`
          (`e2e/web/template-search-time.spec.ts`), `a search whose query was replaced reads no
index` (`packages/artboard/src/gallery/catalogSearch.test.ts`), `a CJK file built for other
templates or another order is staged from the text`, `a CJK file built from other text for
the same templates is staged from the text`, `a CJK file without a build fingerprint is staged
from the text` (`packages/artboard/src/search/templateSearch.test.ts`),
          `sorts a word's documents only when it
is read` (`packages/artboard/src/search/joined.test.ts`), `a loaded category can be
searched again offline` (`e2e/web/catalog-split.spec.ts`).
      - **On a slow CPU** (2026-12-10). The idle-machine check of build b38u met both targets
        unthrottled (first results 0.46 s) but, with the page's CPU slowed four times
        (`--cpu-throttle 4`, a mid-range laptop), the first results took 1.68–2.04 s against
        1.5 s. Everything from the first key to the results is main-thread work: a CPU profile
        of that search counts decoding and joining the 32 files at about 0.5 s of the slowed
        thread, filling the tree 0.3 s, the names index 0.13 s and setting up the scope 0.08
        s, with the gallery's own rendering and the files' unzipping around them. No step can
        answer before all the files are joined: a word's place in the tree is its first
        document in the whole scope, and the tree's order is what makes equal scores list as
        the full index lists them. So the work itself is made smaller, with the same index:
        - A file's postings keep its own document numbers until they are joined: `Joined`
          renumbers them into the scope's as it joins the part and finds each word's first
          document in the same pass (one pass over the postings instead of two), and keeps each
          word as a number into plain lists, not an object of its own. A word's documents are
          put in order when a search reads it, as before, without a flag per word: the check
          is the sort's own scan.
        - The scope's documents are split by category in one pass, not one pass a category.
        - Measured 2026-12-10: renumbering and joining the 32 files in a cold Node process
          93 → 68 ms (five runs each); in Chromium slowed four times
          (`node tools/measure-template-search.mjs <url> --cpu-throttle 4`, the build before
          and after alternated, 15 runs each, load average 5–10 from other work) first results
          2.96 → 2.50 s and the longest task 241 → 199 ms (medians); the result lists of 30
          queries in seven languages, asked in both orders, the same id for id. The
          idle-machine number against 1.5 s is left to TODO.md. Not taken up: answering from
          part of the files (it changes the ties), a worker for decoding (it was removed with
          the staging pool), fetching the files before the first key (quality.md, Template
          library: the data is fetched at a search).
        - Acceptance: `renumbers a part's documents as it joins them` (`packages/artboard/src/search/joined.test.ts`),
          with the tests above that compare the joined index with the full one.
      - Acceptance: `a prebuilt category file decodes to what the text stages`, `encodes
and decodes words and CJK words, empty files and documents without words`
        (`packages/artboard/src/search/staged-file.test.ts`), `the search index files built from the text
decode to what the text stages` (`packages/templates/src/search-files.test.ts`),
        `joins prebuilt categories, in any order, like the full index`, `a category's
prebuilt file that does not match its templates is staged from the text`, `a damaged
prebuilt file is staged from the text`, `fetches no CJK file for a query without
CJK`, `a CJK file that fails leaves its CJK words to the text` (`packages/artboard/src/search/templateSearch.test.ts`),
        `a search fetches each category's index file and no text` (`packages/artboard/src/gallery/catalogSearch.test.ts`),
        `a search in All fetches each category's own index file and no combined file`
        (`e2e/web/catalog-split.spec.ts`)
    - Kept as it is (2026-11-28): reading a text search file on the main thread
      (`downloadJson`), now only the fallback's and the tag filter's.
    - Rejected (2026-11-28): first results from the templates staged so far (a second
      term tree on the main thread, about half the full one's cost, never shown before the
      full results were nearly in) and a worker of its own for joining the parts (the
      main thread was nearly idle, but the one worker became the slowest step and the first
      search took 9.0–12.6 s against 7.2–8.4 s). With the words prebuilt, joining the parts and
      filling the tree are what is left on the main thread (0.4 and 0.5 s of CPU at load
      15–17) and are the next place to look.
    - The lexicon shards a search needs (UI language, query's writing systems) are
      fetched while the catalogue's search data loads and its index builds.
  - With these, the index for a query without CJK takes 1.3 s in Bun and the full one
    1.7 s. On the development machine (2026-10-20), the first results of a French
    reader's search for "Atlas" in Template library, typed once the gallery has drawn its
    cards, show after 1.9–2.0 s in WebKit, 2.1–2.5 s in Firefox and 1.4–1.5 s in
    Chromium (before: 29–32 s, 13–15 s and 4.4–4.8 s). Typed at once, while the gallery
    still draws its first cards, they take about 1.5–2 s longer in WebKit. A test run
    is too noisy for a time limit; the structural tests below stand in for one, and the
    E2E search (`e2e/web/template-translations.spec.ts`) keeps its time limits.
    Acceptance:
    `codes CJK words in 32 characters, one to one`, `answers every query like the full
index`, `indexes no CJK word for a query without CJK`, `a query with CJK after one
without adds only the CJK words`
    (`packages/artboard/src/search/templateSearch.test.ts`), `no node of the
catalogue's search index has more than 1,000 children`, `the index without CJK words
answers every other query like the full index`, `a first search in any script answers
like the full index` (prefixes and typos included)
    (`packages/templates/src/search.multilingual.test.ts`), `fetches the lexicon shards
while the index builds` (`packages/artboard/src/gallery/catalogSearch.test.ts`).
  - A finished index looks each query word up once (`memoizeTerms`) and remembers its
    documents and scores, the most recently used first, up to 200,000 documents over
    all its words (12 bytes each). Finding a word's typos walks the radix tree of every
    word in every language, and scoring a common word ("day", "de") reads thousands of
    documents; together they were nearly all of a search's time, and the same words come
    back: from each key typed, from the all-but-one-word retries, and from the lexicon's
    concepts (every language's name for an occasion stands for the same English words).
    The results are the same, in the same order. A word without CJK also looks for its
    typos among the words without CJK only: a coded CJK word shares no character with
    it, so it is at least the word's length away, more than a typo's edits. Over the
    test catalogue's 10,800 occasion-name searches (2026-11-01, a loaded machine) a
    search took 8.3 ms instead of 44 ms, with the same ranked list for every query.
    Acceptance: `looks a query word up once and answers the same`, `looks for typos
without walking the CJK words` (`packages/artboard/src/search/templateSearch.test.ts`).
- **Mounting** (`@gladoffice/artboard/mount`): `mountEditor(container, context)` takes the
  shared `EditorContext` plus `theme`, `request`, `templates` (the `templateLibrary` of
  `@gladoffice/templates`), and, when there is no `file`, either `template` (a template id)
  or `blank` (size, name, kind). One artboard editor is mounted at a time; mounting a
  second one disposes the first. Disposing closes its dialogs, views (sorter, outline,
  presenter view, the show) and modes (Find, pen, Format Painter, a shape to draw) and
  stops a screen recording under way, dropping what it recorded, so nothing carries over
  to the next document. Acceptance: `closing the editor leaves no view, mode or
recording behind for the next document`. Its CSS is scoped under `.gladoffice-artboard`.
- **Gallery** (`@gladoffice/artboard/gallery`): `TemplateStrip` and `TemplateGallery`
  take the template library and an `onOpen` callback; the shell decides how a template
  opens. `TemplateStrip` is one scrolling row of equal-height cards whose scroll arrows
  show only when there is more to see that way, also after its cards change.
  Acceptance: `the scroll arrows follow the cards, not only the row’s size`.
- **Fonts:** the picker lists device fonts and GladOffice fonts ([fonts.md](../fonts.md)).
  Templates use only GladOffice fonts, self-hosted in `packages/fonts` (written by
  `packages/templates/tools/fonts/fetch.mjs`). Static CJK families ship one whole file per weight, limited to their
  most used regular and bold weight; other weights render with the nearest one. Emoji
  use the system font. HTML exports carry their font files; SVG exports embed them;
  both carry a granted device font whose license allows it, and the export notice
  names the fonts they cannot carry ([fonts.md](../fonts.md), Exports).
- **AI (with a key):**
  - "Describe a design" creates a document that follows the template JSON schema, and
    it is validated before it opens.
  - "Restyle" and "Fill content" are agent operations on the open design.
- **Acceptance:**
  - `a template opens as a design and saves as .glad`
  - `a design exports as PNG and JPG at its size, and copies as an image` (E2E)
  - `sizes every PDF page to that page's own height, at the document's px to the inch`
  - `fonts load only from our origin`
  - `AI design generation produces a schema-valid document (mocked provider)`

### The .glad file (schema 6)

Owner decisions, 2026-11-23 and 2026-11-25, before the first public release. Nothing was
released with an earlier `.glad` (the plain JSON of schema 3, the single `document.json` of
schemas 4 and 5), so the reader reads schema 6 only: one format, everywhere. `.glad` is the file of the four artboard kinds (Design, Slides, Website & App,
Video).

- **Element types added later** (docs/format/glad.md, Element types added later). A new
  element type must carry a `poster`. The editor and every export draw the poster of an
  element whose type this version does not know, or a neutral box labelled "Needs a newer
  GladOffice", also inside groups. The element can be selected, moved, resized, rotated,
  duplicated, copied and pasted, reordered, locked, hidden, renamed and deleted; its content
  has no editor and no formatting controls, and a content edit through the AI or the command
  line reports the unknown type. Saving keeps the original JSON in its key order, with the
  media files it refers to, changing only the common fields the person changed; an unknown
  type alone leaves the file editable. The type `code` is the code layer
  ([code-layer.md](../code-layer.md)): an element whose own script draws on a canvas in a
  sandboxed frame, in Design, Slides, Website & App and Video; Insert › Code in the Elements
  panel, the Code button in the context toolbar; its poster wherever the code does not run.
  - `an unknown element type shows its poster and survives a save`
  - `an unknown element without a poster shows the newer-version placeholder`
  - `an unknown element can be moved and deleted but not edited`
  - `a future element can be selected and copied without entering a content editor`
  - `design check warns about an unknown element`
  - `an element of an unknown type is accepted at any minor version`
  - `any element may carry a poster and a reader keeps it`
  - `the JSON Schema accepts an element of an unknown type and keeps known types strict`
  - `an unknown element is drawn by the PDF, PNG and PPTX exports`
- **Names from a growing list** (owner decision, 2026-11-27; docs/format/README.md): a role,
  section kind, decoration kind, ornament kind, placeholder role, effect, easing, transition,
  camera move, built-in sound or mask shape this version does not know is kept verbatim and
  written back; only its display degrades (no role; no motion; a fade; linear; still; silent;
  a rectangle). A value that is not a name (letters, digits, `.`, `_`, `:`, `-`) is dropped.
  - `every name GladOffice knows today is a catalogue name`
  - `the reader keeps unknown names verbatim and the writer writes them back`
  - `an unknown effect degrades to an entrance without motion`
- **A ZIP package**, written by `writeGlad` and read by `readGlad`
  (`packages/artboard/src/export/glad-package.ts`, loaded only when a file is saved or
  opened), in this order:
  1. `mimetype`, stored (not compressed), no extra field: `application/vnd.gladoffice.design+zip`
     (`GLADOFFICE_MIME`), as EPUB and OpenDocument do. It is also the file's media type
     everywhere (the shell's type map, the web app manifest's file handler, the desktop
     file association, the CLI and MCP tools; owner direction, 2026-11-23): a ZIP does not
     claim `+json`, so the plain-JSON type `application/vnd.gladoffice+json` is gone.
     This entry decides that the bytes are a design: `sniffMagic` names it `glad`, never a
     DOCX, PPTX or XLSX (which have `[Content_Types].xml` and no such entry).
  2. `kind`, stored, only when the document names its kind (`deck`, `design`, `site`,
     `app`, `video`): the same word as `document.json`'s `kind`. It is there for a real
     need: the shell routes a file to Slides, Design, Website & App or Video and draws its
     Recent tile synchronously from the bytes, before any editor or unzip code loads, and
     a stored entry at a known place is read without decompression (`gladPackageKind`,
     `@gladoffice/platform/zip-head`, small enough for the shell's first load). The reader
     ignores it; `document.json` is the truth: for a package without the entry (another
     tool wrote it) the shell reads `document.json`'s `kind` before it routes the file, and
     Recent files redraws the tile once read (`learnGladKind`, its unzip loaded only then).
  3. `document.json`, deflated: the document's own fields, `schema: 6`, and `pages`, the
     page order as a list of page file names (Pages apart from their order, below), laid out
     for git (Layout, below), defaults left out (below), every embedded file a `media/…`
     path.
  4. `media/<…>` and `pages/<name>.json` by name (the entries after `kind` are written in
     name order): each page, deflated, laid out and with its defaults left out as
     `document.json` is.
     `media/<first 16 hex of the SHA-256 of the bytes>.<ext>`, one per distinct embedded
     file (picture, audio, video, 3D model, music score), deduplicated by hash, in name
     order (so a folder's files zip to the same bytes, The folder form, below). A format that is already compressed (WebP, JPEG, PNG, GIF, AVIF, MP3, M4A,
     AAC, Ogg, Opus, FLAC, MP4, WebM, QuickTime; the sound of an audio-only WebM or
     QuickTime clip as `audio/webm` `.weba` and `audio/quicktime` `.qta`, video.md, 11) is
     stored; the others (SVG, WAV, GLB,
     `.gladmusic`, and the fonts' TTF and OTF) are deflated. A document names fonts by family;
     it carries their files only when its user chose to embed them (`fonts.files`).
     The reader checks every name it uses against its bytes and refuses a mismatch
     ("media/… does not match its contents"): a hash costs little next to the unzip, and a
     file whose media were changed or swapped behind its names is not the file it says.
     Every entry's sizes are in its local header (no data descriptors), as `zipSync` writes
     them; the reader requires it of `mimetype` and `kind`, which it reads by their local
     headers. Nothing else (no thumbnail: Recent files draws its own). A HyperFrames composition the
     shell routes to Video under a `.glad` name (typed `text/html` or `application/zip`) is
     told apart by these bytes: a package with this `mimetype` is never imported as one. Every entry has the same fixed
     date (1980-01-01), so an unchanged document saves to the same bytes.
- **Pages apart from their order** (owner decision, 2026-11-25, schema 6; the format
  review found that moving slide 7 to 3 rewrote 2651 lines of `document.json` and that
  moving a page conflicted with any edit inside it). `document.json` holds the document's
  own fields and `pages`, the page file names in page order, one a line; each page lives in
  `pages/<name>.json` (`packageJson`, `assemblePackage`,
  `packages/artboard/src/export/glad-files.ts`). Moving a page changes one or two lines of
  `document.json` and no page file; editing a page changes only its file; adding a page adds
  a line and a file. A page's file is named after its id when the id is 1 to 64 of
  `A-Z a-z 0-9 _ -` starting with a letter or digit and no earlier page took that name
  ignoring case (case-insensitive file systems); otherwise `page-` and the 8 hex digits of
  the FNV-1a hash of its id (`-2`, `-3` … on a clash), so the name follows the page wherever
  it moves. The page's `id` is inside its file and stays the page's id. Masters' pages stay
  inline in `document.json` (they are not reordered). The reader refuses a list that is not
  page file names, a name listed twice (ignoring case), a listed file that is missing and a
  file under `pages/` the list does not name (a merge that kept one side of the list: never
  dropped unseen), each with the file named. In memory the model is unchanged: one
  `ArtboardDocument` with every page inline. Acceptance (`glad-files.test.ts`,
  `glad-git.test.ts`):
  - `document.json lists the pages and each page is its own file pages/<id>.json`
  - `moving a page changes at most two lines of document.json and no page file`
  - `editing a page changes only its file`
  - `a page id that is not a file name gets a hashed file name that follows the page`
  - `a page file the list does not name, a missing one, or a name listed twice is refused`
  - `git merges a branch that moves a page with one that edits that page`
- **App fields** (owner decision, 2026-11-25, schema 6). GladOffice's own bookkeeping sits
  in an `app` object at its level, apart from the core fields another program needs to draw
  the document (`APP_FIELDS`, `packages/artboard/src/export/glad-schema.ts`): on the
  document `defaultShape`, `design`, `guides`, `motion`, `ramps`, `template`; on a page
  `custom`, `role`; on an element `custom`, `deco`, `ornamentKind`, `role`, `section` and,
  on the types that have them, `assetId`, `assetPack`, `generated`, `picture`,
  `pictureOrigin`, `slot`. They round-trip unchanged; in memory they stay flat (`nestApp` on
  write, lifted on read). One of them outside `app`, or anything else inside it, is refused
  with its file and path. Acceptance: `GladOffice's own fields are written in app objects
and read back`, `an app field outside app, or an unknown field inside it, is refused with
its file and path`.
- **The name is the document's** (owner decision, 2026-11-25). `name` is a field of
  `document.json`, set by the user (Rename) or by the tool that made the file; it is never
  taken from the file's or the folder's name, and no entry's name carries it, so renaming a
  `.glad` folder or file changes no byte inside it. Acceptance: `renaming the document
changes one line, and no file name carries the name`.
- **Git-friendly** (owner decision, 2026-11-24, Alpha; the research behind it is the
  `.gladdoc` proof of concept: stable random ids, no global counters, one item per line).
  A `.glad` kept in git diffs by lines and merges with plain `git merge` when two people
  change different things. The same document always saves to the same bytes.
  - **Layout** (`formatGladJson`, `packages/artboard/src/export/glad-json.ts`, through the shared
    `formatJsonLines` of `@gladoffice/platform/json-lines`):
    `document.json` and each page file are UTF-8 with LF line ends, two spaces of indent, no trailing
    whitespace and a final newline. Keys come in one fixed order at every level: `schema`,
    `id`, `type`, `kind`, `name`, `x`, `y`, `width`, `height` first, the rest in code-point
    order, then `app`, `extensions`, `masters`, `page`, `pages`, `elements`, `children` (the
    long lists last); the contents of `extensions` keep their own order. An object or a list is
    written on one line (`{"width": 333, "height": 333}`, `", "` and `": "` between its
    parts) when that line, indent included, is at most 120 characters and holds no list of
    pages or elements; otherwise a field (an item) per line. The document, every page
    (its file, and master pages) and the lists `pages`, `masters`, `elements` and `children` are
    always a field or an item per line, so adding an element adds lines and changing a
    field changes that line only. Numbers are JSON's shortest text that reads back to the
    same number (`JSON.stringify`); the writer rounds nothing (the model's edits round as
    they always did). The reader reads any valid JSON, minified included.
  - **No save times, no counters.** `createdAt` and `updatedAt` are in-memory only (an
    edit stamp for the editor); `document.json` does not carry them, since two branches
    would always change that line. They are not fields of the format (format freeze,
    2026-11-27): no published schema has them and a reader ignores them (the model's own JSON,
    which has them, still reads); else 0. A deck's `layouts` are written only when it has no `masters`; with
    `masters` the reader derives them from the layout pages (`layoutOfPage`). Every id the editor, the agent tools, imports and
    templates make (document, page, element, master, layout, section, custom show, audio
    clip, caption cue, comment) is a random 10-character `uid()`
    (`packages/artboard/src/utils/id.ts`, about 59 bits): two branches that each add things
    never make the same id, and no "next id" counter is stored anywhere. Names such as
    "Custom Show 2" are labels, never keys.
  - Acceptance (`glad-json.test.ts`, `glad-package.test.ts`, `glad-git.test.ts`):
    - `document.json is laid out one field or element per line, keys in a fixed order`
    - `a small object stays on one line and a long one is a field per line`
    - `the contents of extensions keep their own key order`
    - `document.json has LF line ends, no trailing whitespace and a final newline`
    - `an unchanged document saves to the same bytes after a reopen`
    - `document.json carries no createdAt or updatedAt`
    - `createdAt and updatedAt are no fields of the published schema, and the reader ignores them`
    - `a deck with masters writes no layouts and reads them back from its layout pages`
    - `a minified document.json reads as the laid-out one`
    - `git merges two branches that add elements to different pages`
    - `git merges two branches that change different elements of one page`
    - `git merges two branches that add different media`
    - `two branches that both add a page or an element at the same place conflict, never
merge into a broken file`
    - `a clean merge always reads with the real reader`
- **The folder form** (owner decision, 2026-11-24). The same package can be a folder: a
  folder (GladOffice names it `<name>.glad`) whose files are exactly the package's entries,
  `mimetype`, `kind` (when the document has one), `document.json`, `media/<hash>.<ext>` and
  `pages/<name>.json`, with the same bytes. It is the form to keep in git: each picture is a file of its own and
  `document.json` diffs by lines.
  - **One folder IO for every package** (owner direction, 2026-11-24): the `.glad` folder
    uses `@gladoffice/platform/package-folder` ([gladdoc.md](../gladdoc.md), Package
    folders), the module `.gladdoc` folders use, and the command line its Node counterpart
    (`packages/cli/src/package-folder.ts`).
  - **Telling it apart:** a folder is a `.glad` folder when it has a `mimetype` file whose
    text is `application/vnd.gladoffice.design+zip` (a final newline, LF or CR LF, is
    allowed and is not part of the entry); the name is a convention, as with EPUB's and
    OpenDocument's unpacked forms.
  - **Reading** (`readPackageFolder`) gives every file below the folder by its `/` path,
    dot-files and dot-folders (`.git`, `.gitattributes`) left out; the document is read
    from them by the same reader as a ZIP's (`readGladEntries`), with the same checks (a
    media file must match its hash: check a folder out with media as binary,
    `docs/format/glad.md`, Keeping a design in git). Other files are ignored by the reader.
  - **Writing** (`writePackageFolder`) writes only the files whose bytes change and removes
    the files the package no longer has (a `media/` file no longer used, a `kind` the
    document lost), never a dot-file or dot-folder; an unchanged document changes no file.
  - **ZIP and folder are one package:** `packPackage` writes `mimetype` and then `kind`
    first and stored (the shell reads `kind` without unzipping), the other entries by name,
    with fixed dates and levels, so zipping a folder GladOffice wrote gives the very bytes
    of the `.glad` GladOffice writes for that document (`writeGlad` is `packPackage` of
    `gladEntries`), and unzipping gives the folder.
  - Acceptance (`packages/platform/tests/package-folder.test.ts`, `glad-git.test.ts`):
    - `a .glad keeps kind second and stored, so the shell reads it without unzipping`
    - `a folder written from a package zips back to the same bytes`
    - `a final newline in a folder mimetype file is not part of the entry`
    - and those of gladdoc.md, Package folders (changed files only, dot-files kept).
  - **In the app** (owner decision, 2026-11-24, Alpha). As for `.gladdoc` (gladdoc.md,
    Folder form): the editor works with `.glad` ZIP bytes only and the platform packs and
    unpacks the folder. Save as type of a `.glad` document lists "GladOffice Design (.glad)"
    and "GladOffice Design Folder (.glad)" (`glad_folder`, `SaveFormat.folder`,
    `GLAD_SAVE_FORMATS` in `packages/artboard/src/export/formats.ts`); the shell leaves the
    folder type out where `platform.files.canSaveFolders()` is false (Firefox, Safari, the
    mobile app), so there Save writes the ZIP and Open takes the ZIP. A `.glad` folder opens
    by dropping it on the window, from the desktop app's File › Open folder… and from Recent
    files, like a `.gladdoc` folder; reopened, it stays a folder (Save as type starts on the folder type and
    Save writes the folder: gladdoc.md, Folder form, A file opened from a folder remembers it). Recovery copies and versions stay in the app's own
    storage as ZIP bytes; nothing but package entries is ever written into the folder.
    Acceptance: `a .glad document's Save as type lists the ZIP and the folder`
    (`packages/artboard/src/export/formats.test.ts`; the shell's filtering is gladdoc.md's), `a design saved as a folder in
Chromium holds mimetype, kind, document.json and media and reopens from Recent` (E2E,
    `e2e/web/glad-folder.spec.ts`).
- **Media.** In memory the model keeps `data:` URLs as before; the change is at the file
  boundary. The writer moves every string of the document that is a
  `data:<type>;base64,<data>` URL into `media/` when `<type>` is in the table of
  `glad-package.ts` (one extension per type, so the URL comes back exactly) and the base64
  is canonical; any other `data:` URL stays inline in `document.json`, which the reader
  also accepts. The editor passes `writeGlad` a media cache of its own (one per open
  document): each moved data URL's decoded bytes and `media/` name, by its base64, so
  a recovery copy or save of a document whose media did not change decodes, re-encodes
  and hashes none of them again. Each write keeps only the media of the document it wrote,
  so a picture removed from the document leaves the cache with that write (acceptance:
  `a second write of an unchanged document decodes and hashes no medium again`,
  `the media cache keeps only the media of the last write`,
  `packages/artboard/src/export/glad-package.test.ts`). The reader turns every string that is exactly the path of an entry under
  `media/` back into that `data:` URL before the document is checked, so the document's
  checks (a video plays only from inside the file, a picture's source, a GLB) apply
  unchanged. A `media/` path with no entry stays a plain string, and the checks then
  clear or refuse it as any other foreign source.
- **Strict fields** (owner decision, 2026-11-24). A document, page or known element has
  only the fields this version knows: those of the model's types (`ArtboardDocument`,
  `Page`, each element type), listed in `packages/artboard/src/export/glad-fields.ts`, which
  `bun run gen:glad-fields` writes from `packages/artboard/src/types.ts` (a test keeps it
  current), its `app` fields inside `app` (App fields, above). Any other field is refused
  with its file and path: "Not a valid .glad design file: unknown field pages/intro.json:
  elements[3].note; another tool's data belongs in "extensions"" (`glad-files.ts` and
  `glad-strict.ts`, the reader, the CLI and the MCP tools alike), except in a file of a newer
  minor version (Forward safety, below); the design
  check (`checkDesign`: `gladoffice design check`, the MCP `design_check` and every design
  write) names such a field as an error, so a tool never writes a file the reader refuses. A new field
  always comes with a new schema. The exception is `extensions`, allowed at document, page
  and element level: a JSON object (anything else is refused) whose contents are kept
  verbatim, written back on save, and never read or checked. The published JSON Schema
  says the same (`unevaluatedProperties: false` at each level, `extensions` an object).
  Nested objects (an animation, a chart, a cell) keep their own rule: their malformed values
  are reset or dropped, and a key they do not define is kept and written back (owner
  decision, 2026-11-30; docs/format/glad.md, Unknown keys inside a field): only the document,
  page, element and `app` levels are strict. The keys each nested object may have are
  generated with the levels' fields (`NESTED_FIELDS`, `glad-nested-fields.ts`, by
  `bun run gen:glad-fields`); the reader lists the others (`GladReadNotes.unknown`,
  `unknownNestedKeys`), and `gladoffice design check` warns about each with its file and
  path (`unknown_field`). A caption cue keeps such a key too; a caption style, an embedded
  font face and a caption word are rebuilt and drop it, which the check names
  (`value_reset`). Entries of the package that are not part of it (a file put in the folder,
  a media file nothing uses), which a save leaves out, are listed (`GladReadNotes.extra`) and
  warned about (`unknown_entry`). Acceptance (`glad-nested.test.ts`): `a key inside a field
the format does not define is kept, written back and named`, `a document with only the keys
the format defines has none`, `a key of an embedded font face is dropped when the file opens,
and named`, `a file someone put in the package is named: a save leaves it out`. The
  repository's own data follows it: every template
  of the library opens (`glad-package.integration.test.ts`) and every fixture is clean. The
  template validator (`scripts/validate.mjs`, so an import's own checks) refuses the same
  fields in a template's pages and elements, with their path
  (`tools/stray-fields-check.ts`, which asks the reader's `strayField`): a picture's `filters`,
  `borderColor` or `shadow` on the group that holds the picture is such a field (acceptance:
  `a group carrying a picture's fields is named with its path`, `a template whose pages the
reader keeps whole has no problem`, `packages/templates/src/stray-fields-check.test.ts`).
- **Defaults left out.** One table (`GLAD_DEFAULTS`,
  `packages/artboard/src/export/glad-defaults.ts`) gives the default of each field every
  element has (`rotation` 0, `opacity` 1), of each element type's required fields (text
  style, picture crop and filters, shape and line stroke) and of a page's `background`.
  The writer leaves out a field equal to its default; the reader fills a missing one back
  first, and the checks reset a malformed one to the same value, so there is one source
  for both. Optional fields keep their own rule (absent means unset). Position and size,
  ids and the document's own fields are always written.
- **Forward safety** (owner direction, 2026-11-23; minor versions, owner decision,
  2026-11-25; the rule of all four formats is docs/format/README.md, Versions and
  extensions). Later versions add fields (6.1's are listed in docs/format/CHANGELOG.md); a version that reads only some of a file must never open it
  and drop the rest on the next save. The version is `schema` (major, 6) and `minor`
  (absent: 0; GladOffice writes it only above 0; this version knows minor 1,
  `GLAD_SCHEMA_VERSION` and `GLAD_MINOR` in `glad-schema.ts`).
  - A higher major is refused whole with the newer-file error every format gives
    (`NewerFormatError`, `format: "glad"`): "This design was made with a newer GladOffice
    (file schema N; this version reads 6). Update GladOffice to open it." The app shows the
    shell's newer-file panel in the user's language (shell.md, A file of a newer version);
    the CLI and the MCP tools give the `newer_format` error. Another major is "Not a valid
    .glad design file: schema is not 6".
  - The same major and a higher minor opens: the reader drops the fields it does not know
    at every level (`app` included) instead of refusing them and reports them
    (`GladReadNotes.newer` and `.ignored`, `readGlad(bytes, notes)`). The app shows the
    import strip's notice "This file was made by a newer version of GladOffice…" and keeps
    the file read-only: the tab's first save is a Save As (`saveAsFirst`), so the file
    itself is never written and its newer data never silently dropped. The CLI and the MCP
    tools say the same (a warning on read and check) and refuse to write such a file in
    place: their result goes to another path.
  - The same or a lower minor: an unknown field is an error (Strict fields, above).
  - Acceptance: `a newer minor opens with the fields it does not know dropped and says so`
    (`glad-files.test.ts`), `a file made with a newer GladOffice is refused, never opened
with fields dropped` (`glad-package.test.ts`), `a file of a newer minor reports newer to
the shell, which keeps it read-only` (`mount.test.ts`: the editor sends
    `ImportSummary.newer` through `onImportReport`), `a file of a newer version shows its
notice with nothing to list` (`apps/web/tests/import-report.test.ts`: the strip's
    headline `importNewer`, no Details button).
- **Resets are named** (owner decision, 2026-11-25). The reader still opens a file with a
  malformed optional value (`fontSize: "huge"`, `opacity: 7`): it resets the value to its
  default or drops it. With `notes` it lists each reset with its file and path
  ("pages/intro.json: elements[0].fontSize: "huge" was reset to 24"; `resetsOf`, a
  comparison of the document before and after the checks, written in the file's shape), and
  `gladoffice design check` and the MCP `design_check` report each as a warning. A file
  GladOffice wrote resets nothing: `writeGlad` runs the reader's checks on what it is about
  to write (`readableObject`), writes the document as they leave it, and tells what they reset
  or dropped (`notes.resets`): the app in a toast on the save or export ("Left out or reset,
  as the .glad format cannot hold them (values): 2"; a recovery copy says nothing, the next
  save does; an export an agent asks for has it among its notices), the CLI and MCP with the warning `value_reset`. A field the model does not know (Strict fields), as a
  template may carry, is left out and named the same way, so the saved file opens (`a save leaves
out an unknown field, names it and writes a file that opens`). A document the reader would
  refuse (a width that is no number) is written as it is, and the reader's sentence is told
  the same way: a save never fails with the person's work only in the editor. Library templates that name the flat stroke cap as SVG does (`strokeCap: "butt"`) lose
  nothing, and the save drops the word without telling (`says nothing of a flat cap under SVG's name,
which a template may have`). A library
  picture's address (`asset:<file>`, [ai.md](../ai.md), Template pictures) is written as it is. The ops and the editor's fields take the reader's own limits (`LIMITS`,
  `glad-limits.ts`; `isFontFamilyName`; `safeLinkUrl`), so a value past one is refused where it
  is given (a chart's fields: design-objects.md, Charts). Acceptance (`glad-limits.test.ts`): `an op takes no value
the file does not keep` (every op at each limit of its schema and one past it), `a chart takes
1,000 categories and 255 series, and refuses one more`, `a save names what the file cannot
hold and writes a file that opens`, `a save says nothing of what is only tidied: a style equal
to its text, an empty list`, `a save of a document its reader refuses is still
written, and says why`, `a save keeps a library picture's address, also when it resets something
else`. Acceptance: `the reader names each value it resets or
drops in its notes`, and `read(write(doc)) equals doc for templates of every kind` with no
  reset.
- **The published JSON Schema** (`gladSchema()`, `/schema/glad.json` and
  `/schema/glad-6.1.json`; architecture.md, Site metadata) describes `document.json` at its
  root and a page file at `#/$defs/page`, with the `app` objects: a video, audio or 3D
  model's `src` is a `media/<16 hex>.<ext>` path or a `data:` URL. The optional fields have
  their types and ranges, as the reader's checks accept them, so a value the reader would
  reset fails the schema (the reader stays lenient and names it, Resets are named, above).
  It checks values, not relations between them: the page list against the page files, and a
  text's runs against its `text` (Rich text, Reading files), which the reader still resets.
  Acceptance (`apps/web/tests/site-meta.test.ts`): `a damaged template the schema accepts
opens with nothing reset`, but for runs that no longer join to their text, whose drop is
  the one reset named.
  Each element type's fields are a def of their own (`#/$defs/type-<type>`), so a common
  validator with its default options checks deeply nested groups: inlined into every type,
  the shared values made Ajv's element function too large for 13 levels of groups on Node's
  stack, and real websites nest 15 (acceptance: `a validator with its default options checks
groups nested 40 deep`, `glad-schema.test.ts`).
- **Limits** (quality.md, Malformed files): the package is read through `unzipCapped`, at
  most 20 000 entries, 1 GiB an entry, 2 GiB in all; a file that is not a ZIP, has no
  `mimetype` entry with this type first, or has no `document.json` is refused as "Not a
  valid .glad design file: …", as are a schema other than 6 and the checks of the document.
- **The repository's own design data stays text** (owner decision, 2026-11-23). The
  template library (`packages/templates/templates/*.json`, its shards and catalog) is not
  `.glad` and keeps its JSON format, its pictures named by `asset:` and served from the
  release packs. Test fixtures are JSON sources in git; tests build the package from them
  (`writeGlad` in unit tests, the helper `e2e/web/glad-file.ts` in E2E). Only a
  test of a malformed package keeps a tiny hand-made one. Only files people save and open,
  and the files tools write for them (`gladoffice design create|write`, the MCP `design_*`
  tools, exports and conversions), are packages.
- **Acceptance** (`packages/artboard/src/export/glad-package.test.ts`,
  `glad-defaults.test.ts`, `packages/templates/src/glad-package.integration.test.ts`,
  `packages/platform/tests/zip-head.test.ts`):
  - `a .glad is a zip whose first entry is the stored mimetype`
  - `pictures move to media once per hash and come back as the same data URLs`
  - `compressed media are stored, others deflated`
  - `an unchanged document saves to the same bytes`
  - `the writer leaves out defaults and the reader fills them back`
  - `read(write(doc)) equals doc for every element type`
  - `read(write(doc)) equals doc for templates of every kind`
  - `refuses a plain JSON file, a zip without the mimetype and schema 5`
  - `a file made with a newer GladOffice is refused, never opened with fields dropped`
  - `an unknown field is refused with its path, at document, page and element level`
  - `extensions round-trip verbatim at document, page and element level`
  - `the design check names an unknown field, as the reader refuses it`
  - `glad-fields.ts is generated from the model's types`
  - `sniffMagic names a .glad and reads its kind without unzipping`
  - `a media file whose bytes do not match its name is refused`
  - `a deck without a kind entry opens in Slides once its document.json is read`
  - `the package's document.json passes the published JSON Schema, media paths and all`

### Rich text (phase 8a)

Text boxes carry per-run styling, so one word can be bold or another colour. It is the
text model of Design, Website & App and Slides (PPTX text runs map onto it).

- **Model** (`TextElement`, `.glad` schema 3):
  - The element keeps its base style (`fontFamily`, `fontSize`, `fontWeight`,
    `fontStretch`, `italic`, `underline`, `strike`, `color`, `letterSpacing`, `baseline`,
    `textTransform`) and its
    box-level properties (`align`, `lineHeight`, `listStyle`, `shadow`, `backgroundColor`,
    outline, `autoHeight`). Those stay where they are.
  - `paragraphs?: { runs: TextRun[] }[]` holds the styled text. A run is `{ text, ...overrides }`;
    an override is any of the base-style fields above and wins over the base for that
    run. One paragraph is one line of `text` (lists number paragraphs).
  - `text` stays: it is the plain text, always equal to the paragraphs' run texts joined
    with `\n`. Search, layer names, bulk fields, the template validator and the CLI read it.
  - **Canonical form** (written on every change and on save): adjacent runs with the same
    overrides merge, an override equal to the base is dropped, empty runs go (an empty
    paragraph keeps one empty run), and `paragraphs` is omitted when no run has an
    override. Plain text is therefore stored exactly as before.
- **Reading files:** runs arrived with schema 2; `.glad` files are schema 6 only (The
  .glad file, above; `serializeDoc` and `parseGladOfficeFile` are the model's JSON with
  every page inline, for round trips without a package).
  Malformed run overrides are dropped. If the runs do not join to `text` (an outside tool
  rewrote `text`), the runs are discarded and `text` wins; the reader names the dropped
  `paragraphs` as a reset (The .glad file, Resets are named). Each value of such a file is
  well formed, so it passes the published JSON Schema, which cannot compare two strings.
  Template runs set at most a font family, weight and width (a display face for the digits, a bolder word) and a
  contact link (`mailto:`/`tel:`, template-semantics.md, Contact details are links), and
  template paragraphs at most an alignment and a right-to-left direction (`rtl`, which also
  reaches PowerPoint exports); a translation replaces the whole text and drops its runs,
  except a link on words the translation carries unchanged;
  `docFromTemplate` makes a schema 6 document. The template validator accepts templates
  at schema 1 (plain) and 2 (with runs) and checks run fonts, colours, sizes and script
  coverage, and that the runs join to `text`.
- **Editing:**
  - Double-click edits in place, in a `contenteditable` box with one block per paragraph
    and one `span` per run. While editing, the DOM owns the text; every `input` is read
    back into runs by a small serializer (`<div>`/`<p>`/`<br>` end a paragraph, a run's
    style comes from its span) and stored without a new undo step. That includes a word an
    input method still composes: a phone keyboard keeps each word open until a space or a
    suggestion, so the document must already hold it when a tap, another page, Present, Save
    or a recovery copy comes first. Escape during a composition belongs to the input method.
  - The DOM is rewritten from the model only for a style command, never while an IME
    composition is open; the selection is restored by character offsets. Paste inserts
    plain text in the style at the caret.
  - With part of the text selected, the text toolbar (font, size, colour, bold, italic,
    underline, strikethrough, letter spacing, uppercase) and Ctrl/Cmd+B/I/U style only the selection,
    and the toolbar shows the selection's common style. Without a selection (or outside
    editing) they style the whole box and clear that property's run overrides; the keys do so
    for every selected text box. Acceptance (`shortcuts-keys.test.ts`): `Ctrl+B, Ctrl+I and
Ctrl+U style the selected text boxes, and one undo takes a key back`.
    "Clear formatting" removes every run override.
  - Ctrl/⌘+K in the box opens the Link popover for the selected text, as the text's
    context menu shows.
  - Inside the box, Ctrl/⌘+Z, Ctrl/⌘+Y and Ctrl/⌘+Shift+Z (and the browser's own Edit ›
    Undo and Redo) step through the session in order: the typing since the last style
    command is one step, each style command another (a slider's whole drag is one). The browser's text history is not
    used, as it knows only the typing. Each step restores the box's text, runs and selection.
  - An edit session, including its style commands, is one undo step once it ends (Steps and
    sessions); one that
    leaves the document as it was (`a composition cancelled with Escape leaves no undo step`)
    is none.
- **Rendering and exports:** the canvas, thumbnails, PNG/JPG, PDF and HTML export use the
  one `PageRenderer`, which renders runs as spans with only their overrides. SVG export
  reads glyph positions from that renderer and writes one `tspan` per run segment with the
  run's attributes. Exports embed every face the runs use. Box effects (outline, highlight,
  shadow, lists, auto-height) apply to all runs; resizing and scaling a box scale run sizes
  too, and recolouring maps run colours.
- **Acceptance:**
  - `a text box without runs loads with the same text`
  - `per-run text styles survive save and export`
  - `runs normalise: equal neighbours merge, base-equal overrides drop, plain text has no paragraphs`
  - `runs that do not match the text are discarded`
  - `the editor DOM serializes to runs and back`
  - `styling a selection changes only its runs`
  - `uppercase on a selection changes only its runs`
  - `styling the whole box clears the property's run overrides`
  - `scaling a text box scales run font sizes`
  - `recolour maps run colours`
  - `svg export writes a tspan per run`
  - `html export renders run spans`
  - `fonts of every run are embedded`
  - `template runs set only fonts, weights and widths, paragraphs only alignment and direction`
  - `a text edit session with style commands is one undo step`
  - `a word still being composed is kept when %s ends the text edit`, `a save and the unsaved
mark have the word still being composed; the box is not redrawn`, `Escape of an input method
keeps the text edit open; the next Escape ends it` (`canvas/habits-text.test.ts`), `a word the
phone keyboard still composes is kept when a tap ends the text edit`
    (`e2e/web/phone-touch.spec.ts`)
  - `undo inside a text box steps back through its typing and style commands in order`,
    `undo in a text box takes back typing and Ctrl+B in order` (`e2e/web/slides-text.spec.ts`)
  - `Ctrl+K in a text box opens the Link popover and Ctrl+P the Print dialog`
    (`e2e/web/slides-text.spec.ts`), `Ctrl+P opens the Print dialog from a text field too,
never the browser print`
  - `a link or highlight every run shares stays on the runs`

### Steps and sessions

What is one undo step in Design, Slides, Video and Website & App (`store/steps.svelte.ts`); Undo
goes back 100 steps (`HISTORY_LIMIT`), or fewer where they hold more than 256 MB, as in the SVG
editor (svg-editor.md, Undo history):

- **What a step holds** (`store/history-size.ts`) is what the document before it has and the one
  after it does not: about nothing for a large picture that is moved, grouped or copied, the whole
  old data of one replaced (each Save of a linked Image tab replaces it). Beyond 256 MB the oldest
  steps go; the newest two always stay. Acceptance (`store/history-size.test.ts`): `a picture
replaced again and again leaves the oldest steps behind, never the newest two`, `a large picture
that is only moved, grouped or copied costs the history nothing`, `small steps end at 100`.
- **Every edit is a step.** A gesture (a drag, a slider, a colour being dragged) is one. A
  change with no gesture open is a step of its own: a click on a swatch, a typed HEX value, the
  eyedropper.
- **A session** is the editing of a text or table cell, a crop, Edit Points or typing speaker
  notes. It lasts until Esc, a click elsewhere, the notes losing the focus, another selection,
  another page chosen or Slide Master view, and what it changed is then one step. A slider, the
  colour picker or an arrow key used in it never ends it. An emptied text box goes in the step
  that emptied it.
- **An edit beside it**, of anything else, is a step of its own and leaves the session open; what
  the session changed before it is a step too, and Undo in the box no longer goes back past it.
- **A page command** (a page added, deleted, moved or duplicated) ends the session first, as its own
  step. The page on show stays on show; when the AI removes it, the session on it ends.
  Acceptance: `%s ends the session first, each its own step`, `that removes another slide leaves the
text open on its slide`, `that removes the slide being typed on ends the session`.
- **What lands late** (a picture file read, a linked tab's save) is a step of its own, also in a
  drag. Acceptance: `a linked change that lands during a drag is its own step`.
- **Cancel** in a crop gives back what was there when it began; saved meanwhile, the document is
  unsaved again. Acceptance: `a crop saved while open and then cancelled is unsaved`.
- **Undo** in a session with no step of its own left takes back the last step of the document and
  ends the session; typing notes after it begins a new one. During a drag it takes back the drag so
  far, and the drag goes on. Undo and Redo show the page they brought back, or the one page they
  changed. The Undo button is on as soon as the open session or drag changed something, the first
  one after opening included. Acceptance: `Undo is on for the first words typed after opening, while
their box is open` (`toolbar/top-bar.test.ts`).
- **What is no edit** (the name the tab gives, the font setting, folded sections) is no step, and
  stays through Undo and Redo. Acceptance: `Undo and Redo keep the new name, the font setting and
folded sections`, `a new name during a text session is no part of its step`, `Slide Master view
closed with no edit keeps the new name`.
- **Save** reads the document with the words typed so far and changes neither it nor the session.
- **The AI's edit** is a step of its own, in a session and in a drag, which both go on after it. A
  text it changed is drawn again in the open box. Undo run ends the session, takes back the run alone, and answers
  `not-latest` once the person changed something after it, words still being typed included.
- **Acceptance** (`store/sessions.test.ts`): `a colour picked with a click on a swatch, or typed as
HEX, is one undo step`, `a pixel picture put in an empty frame is one undo step`, `%s ends the text
session, and later edits are their own steps`, `another page ends a crop and Edit Points as steps
too`, `an emptied text box goes in the step that emptied it`, `New Slide takes an emptied text box
away, in the step before the slide`, `a slider or the colour picker pressed
during a text session leaves it open`, `speaker notes: other edits stay out, and typing after an undo
is one step`, `are steps of their own, a drag one of them, and the session goes on`, `Undo in the box
never takes back what came beside it with the typing`, `a late part of an earlier step joins it while
a text is typed`, `is its own step, and Undo run takes back that alone`, `Undo run never takes back
words typed after it`, `during a drag is its own step too`, `redraws the text being typed when it
changed it; once it removed it, later edits are steps`, `is the page it changed, when that is one other
page`; `random edits, sessions, drags, AI edits and saves: every undo gives back the document before`
  (`store/sessions-random.test.ts`); in a browser `a swatch click is one undo step`, `typing, then
another slide and a new shape: Undo takes back one at a time` (`e2e/web/slides-undo.spec.ts`)
