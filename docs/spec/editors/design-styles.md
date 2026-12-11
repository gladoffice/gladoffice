<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors: Design, styles, colours and pictures

Part of [editors.md](../editors.md).

### Changing design items (Design and Slides)

Owner decision, 2026-10-20: restyling a whole document at once ("apply a style") is
abandoned; its results were judged ugly. In the editors the user changes **one design
item at a time**, independent of any style: colour (a palette), fonts (a pairing), lines
and borders, shapes and frames, icons, charts, photos (a treatment) and motion. Texture
and ornaments are not offered. Layout is the editor's existing Change layout (another
template's layout, the content kept: the template library, Keeping content). A style id stays
only as the template gallery's filter (Style picker, below). The editor's side of
stylepick's item engine: the engine (`@gladoffice/stylepick/engine`) writes one or more
items into a document; the editor finishes what needs a browser (fonts, measuring, icon
geometry) and commits the result as one undo step. The code is in
`packages/artboard/src/restyle/`.

- **Items.** `DESIGN_ITEMS` (`packages/artboard/src/types.ts`): `colour`, `fonts`, `lines`,
  `shapes`, `icons`, `charts`, `photos`, `motion`; `DesignItem` is one of them. Artboard
  defines them itself: it never imports stylepick (stylepick.md §5.7).
- **Record** (`ArtboardDocument.design`, template-semantics.md, Design items):
  `{ items, version, photoColour? }`, the option id of each item the user chose (only
  those), the item data's version, and `photoColour: true` once photos take the palette's
  colour. Absent: no item chosen, the template's own values ("As designed").
- **Service** (`restyle/service.ts`): the host passes a `DesignService` in the editor
  context (`ArtboardEditorContext.design`), as it passes the template library. Its types
  mirror the engine's structurally:

  ```ts
  type DesignItems = Partial<Record<DesignItem, string>> // item → option id
  interface DesignApplyOptions {
    pages?: number[] // 0-based; absent: every page and master
    photoColour?: boolean // photos take the colour (default: the record's)
  }
  interface DesignApplied {
    doc: ArtboardDocument
    refit: string[] // texts whose fonts changed: fitted again
    reicon: string[] // icons whose recipe changed: geometry and picture made again
  }
  interface DesignService {
    apply(
      doc: ArtboardDocument,
      items: DesignItems,
      options?: DesignApplyOptions,
    ): Promise<DesignApplied>
  }
  ```

- **The engine** (stylepick.md §5.9, its ownership table):
  `applyItems(doc, choice, { pages?, previousColour?, current?, photoColour? })` with
  `choice = { [item]: { id, values } }` (the `values` of `optionPath(item, id)`) writes
  only the properties the given items own, never texture, ornaments, layout or another
  item's properties. `previousColour` is the values of the recorded colour option
  (`optionPath('colour', doc.design.items.colour)`); `current` the values of the other
  recorded options, so a colour change repaints card shadows, icon tints and chart series
  by the roles those items name. Either is omitted when nothing is recorded or the file
  cannot be read. It merges the given ids into `doc.design.items`, removes an old
  `doc.style`, reports `refit` only for fonts and `reicon` for icons and colour, and writes
  a deck's theme when colour or fonts change.
- **One adapter.** `apps/web/src/stylepick-engine.ts` is the only module that knows the
  engine's API. `createEngine(read).applyItems(doc, items, options)` reads each chosen
  option's file once (`optionPath`; an unknown option is an `Error` naming it) and those of
  the document's other recorded items, passes them as `previousColour` and `current`, and
  calls the engine.
  `apps/web/src/style-service.ts` wraps it as the editors' `DesignService`, loaded on the
  first change, never with the editor. The data is stylepick's static files
  (stylepick.md 5.8.11) beside the template files, in their `stylepick/` folder (the
  template site's in template-site mode, the build's own `templates/stylepick/`
  otherwise, `/templates/stylepick/` on dev servers; `apps/web/config/stylepick-data.ts`).
- **Applying** (`editor.applyDesign(items, options?)`): an open text edit, crop or Edit
  Points session ends first (its own undo step). Then, before anything is committed:
  1. `apply` on the current document;
  2. the `refit` texts' faces load (`loadTextFonts`, keep/measure.ts: each family and its
     script fallbacks, then `document.fonts.load` for the text they draw); ids that are
     not text (a table whose cells changed font) are skipped;
  3. each `refit` text is fitted again **from its nominal sizes** (`refitText`,
     keep/fit.ts): the cached `fontScale` and `lnSpcReduction` are cleared, a box that
     shrinks on overflow takes the largest of PowerPoint's shrink steps whose text fits
     its own height, and a box that grows with its text takes the measured height; width,
     `autofit` and `autoHeight` never change, so ten font pairings and back give the sizes
     one gives. Vertical and multi-column text is left to the canvas (`checkTextFit`).
     Without a canvas to measure with (unit tests, the CLI) the scales are cleared;
  4. the `reicon` icons get their geometry again (`regenerateIcons`) and a new `src` (an
     icon whose geometry is not found keeps its markup and still takes its new colour);
  5. one commit: unchanged pages and elements keep their identity (only what changed
     redraws), and a change that changed nothing makes no undo step.

  If the document changed while the change was loading (the user typed), it runs again on
  the new document (at most three times; then nothing is applied). Slide Master view
  refuses it. The selection keeps the elements that still exist.

- **Whole document or some pages:** without `pages` the items apply to every page and
  master and are recorded. With `pages` (the Design panel's previews) only those pages
  change, masters are skipped, and the document keeps its own record and deck theme.
- **Photos.** Choosing a photos option also turns `photoColour` on (a photo treatment is
  filters and recolour, which the engine writes only with it); the record keeps it.
- **Decks:** a deck's theme follows the colour and fonts items; the engine writes it (only
  for the whole document). PowerPoint export writes `doc.theme` as the deck's theme
  (`writeTheme`).
- **Back to the template's design** (Design panel): the engine cannot take items off, so
  the template the document was made from (`ArtboardDocument.template`) is applied again
  keeping the content (Keeping content, every page, as the template library's "Apply to
  every page"), and in the same commit `doc.design` is removed (and a deck's `theme`, which
  the items wrote; templates carry none): one undo step. A template that cannot be loaded
  leaves the document as it is, with a notice. When the template is unknown (a blank
  document, an opened file, a PowerPoint deck) or there is no library, the action is
  disabled (`aria-disabled`) with a tooltip that says why.
- **Reset design** (`editor.resetDesign(ids = selection)`; the element context menu under
  Copy style and Paste style) makes the selected elements on the
  current page, and every element inside a selected group, follow the document's design
  again: `custom` is removed (every look property, `runs`, and `generated`, `chart`,
  `rows`, `adjust`: `LOOK_KEYS` of utils/custom.ts; a picture chosen by hand stays), the
  recorded items are applied to that page alone (`apply(doc, doc.design.items, { pages:
[current page] })`), and only the selected elements (by id, their subtrees whole) are
  taken from the result; everything else, the masters and the record stay. `refit` and
  `reicon` are cut to those elements. Locked elements are skipped. Without recorded items
  there is nothing to follow: the command is disabled (the menu item greys, the palette
  hides it); the menu lists it only with a design service, and without the Design panel
  only on a document with recorded items.
- **AI:** `restyle_design {items?, palette?, mode?, font?}` (agent-editors.md): `items`
  (design item → option id) runs the same path as Applying, committed as one step of the
  run, so "Undo run" undoes it with the user's own undo; the palette and font apply after
  it. Unknown items, unknown options (the engine's message, with up to 16 of that item's
  options when the host has the picker data) and a host without a design service reject
  the call. `write_content` on a document with recorded items applies them to the written
  pages (agent-editors.md, Design items and the AI).
- **Where it comes from** (`apps/web/src/stylepick-entries.ts`): `loadEngine` is
  `() => import('./stylepick-engine')`, one chunk loaded on the first change, never in
  the initial JavaScript or the template catalogue index's chunk
  (`tools/check-web-build.mjs`, at most 42 KB gzip). The preview worker bundles no engine:
  the page loads the adapter, then sends the worker its chunk's URL and the data folder
  (`{ type: 'engine', url, data }`) and the worker imports that same file.
- **Acceptance** (`packages/artboard/src/restyle/restyle.test.ts`, with a fake engine):
  `changing an item is one undo step with its refit and icons`, `only the chosen item is
recorded and the rest of the record stays`, `refit and reicon ids reach the fit and the
icon regeneration`, `fonts of the refit texts load before the text is measured`, `the pages
option reaches the engine and keeps the document's record`, `ten font pairings and back fit
text as one does`, `refit skips table ids and fits text copies like other texts`,
  `refitting from nominal sizes clears the cached scale when the text fits`, `a growing box
takes its measured height and a fixed box keeps its own`, `a change that changes nothing
makes no undo step`, `an edit during a change is kept and the item applied to it`, `Slide
Master view refuses a change`, `choosing a photo treatment turns photo colour on`, `reset
design clears custom only for the selection and re-applies the recorded items to it`,
  `reset design is unavailable without recorded items`, `the menu offers reset design
without the Design panel only on a document with recorded items`; apps/web
  (`apps/web/tests/stylepick-engine.test.ts`, `style-service.test.ts`): `the adapter reads
the chosen options and passes the recorded colour as the previous colour and the other
recorded items as current`, `an unknown option is an error naming it`, `the design service
loads the engine once, on first use`. End to end (`e2e/web/design-panel.spec.ts`, Chromium, real
  data): `colour, then fonts, then lines change a template one undo step each`, `back to the
template's design restores it in one undo step`, `change layout from the Design panel opens
the templates`.

### Start blank in a style (Design and Slides)

Owner decision, 2026-11-02: the one place a whole style still dresses a document (Changing
design items above retired it for documents being edited). A blank document the app starts
from the style site's Start blank in this style (shell.md, Deep links: `?format=&style=`)
opens already in the style, as its starting state: nothing to undo, and the first save asks
where, as for any new document.

- **The blank.** The editor's own blank of the format's size and kind (`DesignBlank` with
  `style`), its first page on the Title Slide layout as a new presentation's is, whatever the
  kind: the empty title and subtitle placeholders show the style's fonts and colours.
- **The style.** The host's design service dresses it (`DesignService.startBlank(doc, style)`,
  `packages/artboard/src/restyle/service.ts`; artboard never imports stylepick): the engine
  adapter (`apps/web/src/stylepick-engine.ts`, `styleBlank`) reads the style's own option of
  every item from its bucket (`stylePath`, stylepick.md 5.8.13), each option's values
  (`optionPath`), and calls the engine's `styleBlank`: places for the style's ornaments, then
  the whole style written as `applyStyle` writes it (the page's ground, the texture, the
  ornaments, the placeholders' fonts and colours, the design record of its eight design items,
  the colour scheme, and a deck's theme). The Design panel then shows those items as the
  document's own.
- **Failure.** A style the data does not know, or data that cannot be read, leaves the plain
  blank (no notice).
- **Acceptance**: `a blank in a style starts dressed by the design service, and a plain blank when it fails` (`packages/artboard/src/mount.test.ts`), `a blank document takes the whole style: ground, texture, ornaments, fonts
and colours`, `the ornaments go where the style has pieces: corners first, then a frame, an
edge or a divider`, `a style's bucket names its own option of every item`
  (`packages/stylepick/tests/engine-blank.test.ts`); end to end
  `/new?format=poster&style= opens a blank poster in the style` (`e2e/web/deep-links.spec.ts`)
  and the style site's `Start blank → poster opens a blank poster in the style's palette and
fonts` (`e2e/styles-site/styles-site.spec.ts`).

### Design panel (Design and Slides)

The left rail's **Design** panel (after Templates; a bottom tab on phones), shown when the
editor has a design service and the picker data (`StylePickerService`, Style picker
below: the panel reads `optionsFor`, `optionName` and the preview worker from it). Code:
`packages/artboard/src/components/panels/DesignPanel.svelte`.

- **Back to the template's design** at the top (Changing design items); disabled with its
  reason when the template is unknown.
- **One section per item**, in the order colour (label "Color"), fonts ("Font pairing"),
  lines ("Lines and borders"), shapes ("Shapes and frames"), icons ("Icon style"), charts
  ("Chart style"), photos ("Photo treatment"), motion ("Motion"). Each row names the item
  and its current option (`optionName(item, id)`), or "As designed" when the document
  records none. One section is open at a time; an open section lists the item's options
  from `optionsFor(item, { items: doc.design?.items })` (the current option first, then by
  popularity), 24 at a time with **Show more**, each drawn as the current page with just
  that option applied (Live previews, below) and named; the current one is marked.
  Choosing one runs `editor.applyDesign({ [item]: option })` on the whole document, one undo
  step; while it runs the options are disabled. A failure says "The design could not be
  changed.". In Slide Master view the options are disabled and not previewed.
- **Layout**, last: "Another template's layout; your content stays." and **Change layout**,
  which opens the editor's template library (design.md, Template library in the editor),
  whose preview page offers Apply to every page (or slide) keeping the content (Keeping
  content). No engine is involved.
- There is no style, no picker, no favourites and no "Also change pictures" in the
  editors any more; Reset design stays a command (Changing design items).
- **Live previews** (`stylepicker/previews.ts`): a worker
  (`apps/web/src/style-preview.worker.ts`) holds the engine;
  `@gladoffice/artboard/style-previews` is its DOM-free protocol: `{ type: 'doc', doc,
value }` sends a document once (the client keeps the last 32 and tells the worker to
  `drop` older ones), `{ type: 'apply', id, doc, look, pages }` asks for those pages with
  `look` = `{ design: items }` (`applyItems` with `pages`, which skips masters; a photos
  option with photo colour) or, for the gallery until its rework lands, a whole style
  `{ id, items? }`; answered by `{ type: 'applied', id, pages }` or `{ type: 'failed', id,
message }`, one at a time in the order asked; `{ type: 'cancel', id }` drops a request
  not yet started (an option scrolled away). The client caches answers by document, look
  and pages. Previews are drawn small with the canvas renderer (`PageThumbnail`), their
  fonts requested as the gallery's cards request theirs; no text is refitted. The worker
  imports the engine's chunk at the URL the page sends and finds the engine in it by
  `createEngine`: the chunk's own exports, or the engine's namespace among them when the
  build shares the chunk with other modules (`moduleWith`).
- **Bundles.** Nothing in the initial JavaScript or the editor's first load: the picker
  data and the engine load when the panel first opens (quality.md, Budgets).
- **Acceptance** (`packages/artboard/src/components/panels/DesignPanel.test.ts`):
  `the Design panel is hidden without a design service or picker data`, `the Design panel
lists the eight items with their current options`, `an option applies just its item in
one undo step`, `options come current first and show more on demand`, `back to the
template's design re-applies the source template keeping content in one undo step`,
  `back to the template's design is disabled without a source template`, `change layout
opens the template library`, `the preview worker answers each request with the asked pages
in order`, `a cancelled preview request is never applied`, `a document is sent to the
worker once`, `a design look previews one item through applyItems`, `the worker finds the
engine module in its chunk, named or as a shared namespace`.

### Light and dark colours (Design and Slides; exported websites and apps)

Owner decision, 2026-10-28 (Alpha): exported websites and mobile apps carry a light and a dark
colour scheme; the exported page follows the visitor's system and has a small toggle. Other
kinds (decks, posters, documents) export one scheme, but any document can be turned dark (or
light) in one step in the editor. Pictures are ignored: they are sample content the user
replaces, and only colours switch.

- **The model.** `doc.colorScheme?: { light, dark, shown?, map? }` (`packages/artboard/src/types.ts`):
  each set gives the eight colour roles of stylepick (`ground`, `surface`, `text`, `muted`,
  `primary`, `accent`, `accent2`, `line`, stylepick.md 4.2) as `#rrggbb`; `shown` is the set
  the document's own colours are written in (absent: `light`). A file without it loads and
  saves as before; its scheme is worked out when needed (below) and stored only when the user
  changes it.
- **Where a scheme comes from.** A recorded colour option (Design panel › Color) is the
  scheme: `applyItems` with a colour choice writes `colorScheme` from the option's two sets,
  `shown` the set most pages use (ties: light). Otherwise the engine works one out from the
  document's own colours by role (stylepick.md 5.10): the roles of the shown set from what
  the document uses, the other set derived from them, readable at WCAG AA. The editor asks
  the host's design service (`DesignService.scheme(doc)`); artboard never imports stylepick.
- **Swapping colours** (`packages/artboard/src/utils/scheme.ts`, pure): each colour of the
  shown set's roles, wherever it is in pages, masters and the deck theme (fills, gradient
  stops, strokes, text and run colours, tables, charts, shadows, generated icons), becomes the
  same role of the other set; alpha is kept. Where a colour is decides which roles it can
  stand for: a text's ink (its colour, run and bullet colours) text, muted, primary, accent,
  accent2 or ground; a card's or ground's fill (and the page background) ground or surface;
  any other fill ground, surface, primary, accent, accent2 or line (a gradient's stops are
  its fill's colours, never inks; so is a nav link's chip, the pill or block of motion/build-policy-and-hovers.md 9.30
  that its glyphs lie on: a fill that carries text, owner decision 2026-11-02, g30864). Two
  roles with one colour:
  the first in that order wins. So a band filled with the text colour, or a card in an accent
  colour, is not a role and stays. Pictures, clips, QR codes and colours inside a picture
  never change, and neither does anything that lies on what stays (`keptElements`): an
  element whose backdrop (the topmost picture or clip painted before it that holds it whole,
  or at least half opaque shape that holds its centre; a cut-out's box is mostly not
  picture, so a text beside its subject is not on it) is a picture, a fill that is not a
  role colour (that fill stays too, as does a gradient that stays), a role whose colour is
  dark (or light) in both sets (white text on an accent that stays dark), or an element
  that keeps its colours; on the page itself, when the page background stays.
- **Every other colour** (owner decision, 2026-11-01; the website QA scan found nav hovers,
  hover fills, borders and greys left as they were, pale on pale in the other scheme): a
  colour not tied to a role, on what does not keep its colours, follows the scheme's
  **lightness curve** (`otherColour`, `utils/scheme.ts`). In OKLCH, the roles `ground`,
  `surface`, `line`, `muted` and `text` give points (L in the shown set, L in the other);
  those that keep one order (ground to text) make a piecewise linear curve, extended past
  its ends with the end segments' slope and clamped to 0–1. A colour keeps its hue, chroma
  (within sRGB) and alpha and takes the curve's L, in proportion to how neutral it is: all
  of it up to chroma 0.04, none from 0.12 (a vivid colour stays itself, as an accent does).
  So a pale grey on a dark page becomes a dark grey on the light one, a border keeps its
  place between ground and text, a translucent dark tint becomes a light tint, and a
  gradient's stops, shadows, nav-state accents and hover fills move with everything else.
  A hover fill's colour is paired apart from the element's ink (as a fill, written even when
  it stays), so a label whose hover is its own colour keeps the readable hover of 9.32 in the
  other scheme; the fill a button draws for its label (`data-for`) takes the label's pairs,
  not the button ground's (QA scan 3, E4).
  A shadow's colour moves only where it darkens (a shadow stays a shadow); the page's own
  colour is a role's or stays. A role's colour where it stands for no role stays itself. A
  gradient whose stops were all light (or all dark) and would come out split, because some
  stops stayed as they were (a role the same in both sets), stays on one side: those stops
  take the curve all the way, whatever their chroma.
- **Shader backgrounds** (owner decision, 2026-11-15; the same fault stylepick.md 5.8.5 fixed
  for colour options: a `shader-bg` loop kept its colours over the new fill): a shape's
  `shader-bg` loop (motion.md 9.14) is part of its fill. When the swap changes the shape's fill
  (its first colour), the loop's `colors` follow it by stylepick's rule: the colour that was
  the fill becomes the new fill, every other colour the fill's pair in the new set (a ground's
  `surface`, a card's `ground`; any other shape: the new fill again), so the text on it reads
  as it does on the fill. `preset`, `speed`, `intensity` and `still` stay; unparsable entries
  stay; a shape that keeps its colours keeps its loop's. One helper does it for both
  (`shaderColours`, `packages/artboard/src/animation/shader-fill.ts`). Unlike the rest of the
  swap this is not a round trip: back in the first set the other colours are that set's pair.
- **Readable in both** (`readableTexts`, `utils/scheme.ts`): after the swap, every text that
  does not keep its colours is checked against the colour behind it (its backdrop's fill
  and texture over what lies under that, as the design critic measures, stylepick.md
  5.10; on a gradient, every stop; text on a picture is skipped): an ink below AA (4.5:1, 3:1 for large text) in the
  other set, where it met AA in the shown one, or below its shown contrast where it did not,
  moves in OKLCH lightness away from that colour, keeping its hue, until it passes. An
  active nav link's glyphs are measured on its chip as drawn (`navInk`: the text's colour
  where it reads on the chip, else white or near black), so a chip keeps its text's contrast
  without its ink moving. Hover fills and nav-state accents are held to the same (motion.md,
  9.32).
- **Written out** (owner decision, 2026-11-01: like a design tool's variable modes, both
  values explicit): `colorScheme.map` holds the other set's colours of a document, once:
  per page id, per element id (`''` the page background), per kind (`text`, `fill`,
  `panel`), each shown colour (`#rrggbb`) → its colour in the other set, roles, every other
  colour and the readable fixes alike. `schemeColourMap(doc, scheme)` (`utils/scheme.ts`) works
  it out as the web export would (each page's hovers made readable, then `pageInScheme`
  paired with the shown page, `schemePairs`); it is pure and deterministic (keys sorted), for
  the template batch that writes it into each website and app template (template-semantics.md,
  Light and dark). The web export works the pairs out and lays a written map over them
  (`withStoredPairs`): the map's colour wins where it holds one, and a colour it does not hold
  (an element added or recoloured since it was written) is the live conversion's; for a
  document as it was written the two are the same. A document made from a template takes
  the template's scheme with the map under the document's new page and element ids
  (`docFromTemplate`). A file keeps it when every key and value is `#rrggbb` (other entries
  dropped). **Use these colors** and editing a swatch drop it: it is the old sets' map.
- **Textures** (owner decision, 2026-10-28): a procedural texture (`texture` on the page's
  `backgroundImage` or a shape's `fillImage`) moves with the colour under it, the page
  background or the shape's fill (a gradient's first stop). When that colour u becomes u',
  each colour c of the texture's settings (`base` and both `colors`) keeps its place between
  u and black, or white, per sRGB channel, alpha kept: c' = u' × c / u when c ≤ u, else
  1 − (1 − u') × (1 − c) / (1 − u). A grain that darkens a light paper darkens the dark one
  as much in proportion: marks stay on their side of the ground, never move towards the
  other scheme's text, and nothing clamps. Kind, seed, scale, contrast, blend and opacity
  stay, and the tile is the same marks in the new colours (`retintTile`: the PNG's palette
  rewritten, the bytes `textureSrc` makes for the new settings). Swapping back gives the
  texture back within rounding. The designed scheme's tile is never touched. A
  tile that is not the generator's 4-bit indexed PNG is dropped in the other scheme (the
  plain colour shows). A picture fill without `texture` (a photo, a fixed grain picture) is a
  picture: when it is at least half opaque, what lies on it keeps its colours, on a page and
  on a shape alike.
- **Design panel › Light and dark** (after the items, before Shades): **Preview** Light /
  Dark shows the canvas in that scheme without changing the document (a view state, not
  saved, not an undo step); the eight role swatches of the previewed set, each a colour
  input; **Use these colors** writes the previewed set into the document (one undo step,
  `shown` becomes that set; a deck, poster or document is dark from then on). Editing a
  swatch while previewing changes that set's value: in the shown set the document's colours
  of that role change too, in the other set only the record (one undo step each). For a
  website or app a note says "Exported websites and apps switch between light and dark with
  the visitor's setting.". In Slide Master view the section is disabled.
- **Web export** (Website & App design › Export): a website's or app's pages write each role
  colour of the shown set as `var(--gc-<role>)` by the same rules (CSS `color` is an ink,
  everything else a fill; the elements that keep their colours stay literal), in inline
  styles, SVG paint (`fill`, `stroke`, `stop-color`, `flood-color` move from attributes into
  the element's style, where variables work) and the page's CSS; a translucent one is
  `color-mix(in srgb, var(--gc-<role>) <alpha>%, transparent)`. A texture whose tile differs
  in the other scheme (Textures, above) is written twice: the page's tile layer, a CSS-tiled
  box or an SVG pattern's picture carries `data-gc-set="<shown set>"`, a copy with the other
  tile `data-gc-set="<other set>"`, and the scheme CSS hides (`display: none`) the one whose
  set is not in effect, by the same media query and `data-theme`. `:root` holds the light set
  and `color-scheme: light dark`; `@media (prefers-color-scheme: dark)` on
  `:root:not([data-theme="light"])` and `:root[data-theme="dark"]` hold the dark set. Every
  other colour that differs between the schemes (Every other colour, Readable in both) is
  written per element as `var(--gc-x<n>)`, a variable whose two values are the colour in
  each set, held in the same places as the roles' (`schemePairs`: the element's colours in
  the shown page against the same element in the other, `pageInScheme`). A round toggle
  (sun and moon drawn in `currentColor`, its label "Switch between light and dark" in the
  document's language) sets `data-theme` and keeps the choice in
  `localStorage['gladoffice.export.colorScheme']`, every access in try/catch; a script in the head
  applies a stored choice before the first paint. The toggle never covers the page (owner
  decision, 2026-11-01: it was fixed at the bottom left, 36 px, over text at 320 px): it
  sits in a row of its own after the page, `.gc-scheme-row`, in the colours of the page's
  footer (the fill of the lowest shape that spans the page's width and reaches its bottom,
  else the page background; the icon in that footer's text colour, else black or white,
  whichever reads), so it reads as the end of the footer, at the row's end (right, left in
  a right-to-left language), a 44 × 44 px tap target with 8 px around it. The script sets one
  attribute and never sizes or lays out anything (exports never use JavaScript for layout).
  Without a scheme (the editor's service could not work one out) the page is written as
  before. Decks, designs and an app's overview page carry no scheme. `exportHtmlFiles(doc,
kind, { scheme })`: the editor passes the document's scheme or the one the service works
  out. A shader background (above) draws live on a canvas, where variables do not reach: its
  step's plan carries the other set's colours as well (`o`, with `od` set when that set is the
  dark one; `schemeShaders`, `export/html/scheme.ts`), and the shader runtime draws whichever
  set the page shows, by `data-theme`, else `prefers-color-scheme`, as the CSS does, redrawing
  when the visitor switches. A text that keeps its colours for the picture it lies on, at a breakpoint where that
  picture is hidden or placed in flow (a hero photo above its text on a phone), is on the
  page's ground there: from that breakpoint its colour is written as its role's variable, so
  the other scheme draws it as the page draws its text (QA scan 4, E10; `flow.test.ts`: `a text
kept for its picture follows the scheme where the picture leaves it`). A colour under 3:1 on
  what lies behind the picture (a shape's fill, else the page's background) is written there as
  the shown scheme's text colour instead (Alpha trial, 2026-12-11: a hero title in the ground's
  own colour on a pale arch read cream on cream on a phone; `a text in the ground's colour takes
the text colour where its picture leaves it`).
- **Acceptance** (`packages/artboard/src/utils/scheme.test.ts`): `a scheme map sends each role
colour of the shown set to the other set, the first role winning a shared colour`,
  `swapping the scheme repaints role colours everywhere and keeps alpha and other colours`,
  `swapping to the other set and back gives the document back`, `pictures and QR codes keep
their colours`, `editing a role of the shown set repaints the document, of the other set
only the record`, `what lies on an accent as light or as dark in both sets keeps its
colours`, `what lies on a picture or on a colour of its own keeps its colours`, `a texture
follows the colour under it in the other scheme and the designed tile stays`, `what lies on
a picture fill keeps its colours`, `the colour map written out is what the export works out,
the same every time, and is dropped when the sets change`, `a .glad file keeps a colour map
of #rrggbb pairs and drops the rest`, `a neutral colour outside the roles follows the lightness
curve and a vivid one stays`, `a text that met AA in the shown set meets it in the other`,
  `a gradient stays on one side and the text on it reads against every stop`, `a shader background's colours follow its fill in the other scheme`, `a .glad file keeps its scheme, drops a malformed one and opens without one`. (`packages/artboard/src/export/html/scheme.test.ts`): `a website export
writes role colours as variables with both sets`, `the dark set applies by
prefers-color-scheme and by data-theme, and a light choice wins over a dark system`, `SVG
paint attributes become styles that use the variables`, `colours not tied to a role follow
the lightness curve as variables`, `nav-state accents, hover fills and borders take the other
scheme's colours`, `a written colour map is used in place of the live conversion`, `the toggle is a 44 px button in a row after the page, in the footer's
colours`, `a texture is written in both schemes and each shows only in its own`, `a shader background carries the other scheme's colours in its plan`, `the toggle keeps the choice and survives a storage that throws`, `decks and
designs export without a scheme or toggle`. (`DesignPanel.test.ts`): `previewing dark shows
the dark colours without changing the document`, `a swatch edited while previewing dark
changes only the dark set in one undo step`, `use these colors rewrites the document in one
undo step`. End to end (`e2e/web/export-color-scheme.spec.ts`, Chromium): `an exported
website follows the system scheme and its toggle switches and remembers it`, `an exported
website's page texture switches with the scheme`. (`textures/procedural.test.ts`): `a
retinted tile is the tile the generator makes for the new colours`. (`animation/batch4.test.ts`): `the shader runtime draws
the colours of the scheme the page shows`.

### Style picker (template gallery)

"Choose a style" is only the template gallery's Style filter (owner decision, 2026-10-20;
shell.md, Home › Templates › Gallery filters): it lists every style, the ones the templates
in scope have first (owner decision, 2026-10-21: browse all styles now), and never
restyles anything. The editors do not open it (Design panel above); the
gallery shows every template as designed.

- **Services.** Artboard never imports stylepick. The host passes a `StylePickerService`
  (the gallery's `stylePicker` prop, and `ArtboardEditorContext.stylePicker` for the
  Design panel's data), typed after stylepick.md §7.1:

  ```ts
  interface StylePickerService {
    browse(locale: string): Promise<StyleBrowse> // §7.1 browse data of that language
    searchDocs(locale: string): Promise<{ id: string; terms: string[] }[]> // §7.1 search data
    pictureUrl(name: string, options?: { thumb?: boolean }): string
    prompt(
      style: string,
      options: { lang: string; purpose: 'user' | 'ai'; kind?: StylePromptKind },
    ): Promise<string>
    previews?(): StylePreviewService // live previews of design options; created on first use
    stylePage?(style: string, locale: string): string // the style's page on the style site
  }
  ```

  `StyleBrowse` is §7.1's `browse(file)`, one language: `listStyles()`, `categoryTree()`,
  `facetDefs()`, `recommend`, `similar`, `optionsFor(item, current?: { id?, items? })`
  (the current option first; without a style id the rest by popularity), `optionName(item,
id)` and `startSession(seed)`. A facet region is a UN M49 sub-region
  `{ id: '030', name, codes }`; a style matches when one of its `regions` is in `codes`.
  `apps/web/src/style-service.ts` builds the services over the adapters, the only modules
  that know stylepick's API: `stylepick-engine.ts` (Changing design items) and
  `stylepick-picker.ts`, which reads `browsePath(locale)` and, on the first search,
  `searchPath(locale)` from the same `stylepick/` data folder as the style files (a
  language without its own file reads English) and hands them to `browse` and
  `searchDocs`. Acceptance (apps/web): `the picker reads its language and falls back to
English`, `every build has the picker service, its data loaded only when asked`.

- **Picker** (`StylePicker.svelte`, loaded on demand): a dialog (full screen on phones)
  for the gallery's Style filter. `counts` (style id → its number of templates among those
  the gallery's other filters keep) orders what it lists: every style, each card showing
  its count, All styles (its first tab) by count, most first, then the styles without
  templates (count 0) in the catalogue's order. Choosing a style without templates shows
  the gallery's empty result. The first choice, **Any style**,
  is the default and clears the filter (`onPick(undefined)`). The lists as tabs (Recommended, All
  styles, Favourites, Recently used), search over `searchDocs(locale)` (prefix and fuzzy,
  names first as they are typed, the template search's tokenizer; Search, below), the category tree and
  the facets (era, region, use, complexity, the eight temperament axes), the style cards,
  Not sure?, and the per-viewer favourites and recently used lists (localStorage, every
  access in try/catch). Only the rows near the viewport are in the DOM
  (`stylepicker/virtual.ts`).
- **Search** (owner decision, 2026-11-09: one search across the gallery, the picker and the
  style site). A style's search document (stylepick.md §7.1) holds its names, all its
  keywords, the words of its tags and the names of its family and sub-category in the
  user's language, then the same in English and its aliases. A query expands through the
  template search's lexicon the same way (`search/expand.ts`, shared with
  `templateSearch.ts`): each query word or phrase also matches the English concepts it
  stands for and their words in the languages loaded, so the Chinese for "humor" finds a style
  whose data says only the Chinese for "funny". The gallery hands the picker its lexicon shards
  (`lexicon(query)`, the same shards a template search of the query loads, `searchCatalog`);
  without it the picker searches its documents as they are. Exact hits come first (the
  names as typed, then the index's hits for the query as typed); the hits only a synonym
  finds follow. Acceptance (`packages/artboard/src/stylepicker/search.test.ts`): `the
picker finds a style by any of its keywords, tag words and category names`, `a synonym
from the lexicon finds a style whose data has only another word for it`, `exact hits rank
above synonym hits`; with the real data (apps/web): `the Chinese for funny finds rage-comic in the picker`.
- **Style card** (owner decision, 2026-11-03: simpler cards; `StyleCardView.svelte`). Exactly
  three rows: the style's two or three pictures (drawn whole at 3:2, never cropped); its
  name; and a row of small controls: its number of templates, **More like this** (an icon
  button, the style's similar styles), the favourite toggle (a star icon button, outline when not a favourite, filled when one,
  `aria-pressed`, "Add to favorites" / "Remove from favorites") and **Details**, a link to the
  style's page on the style site (styles-site.md) in the interface language when the style
  site has it, else English (`/styles/<lang>/<id>`, English `/styles/<id>`), which opens in a
  new tab (`target="_blank" rel="noopener noreferrer"`; it is our own origin but another
  app), titled "Open the style page in a new tab". The host gives the link
  (`StylePickerService.stylePage?(style, locale)`; without it there is no Details link).
  Anywhere else on the card chooses the style: the card is a container (a list item) whose
  choosing control is a real `<button>` stretched over the whole card under the other
  controls (no button inside a button); the choosing button, More like this, the star and
  Details are each a tab stop, the choosing button works with Enter and Space, has the tooltip
  "Choose this style" (`title`) and the accessible name "Choose the style <name>", and carries
  `aria-current` when it is the chosen style (owner, 2026-11-03). Pointer cursor on every
  control, theme tokens only. There is no magnifier, no picture lightbox, no description
  bar and no Copy prompt in the picker (all removed, owner decision, 2026-11-03).
  Acceptance (`packages/artboard/src/stylepicker/card.test.ts`): `a style card has its
pictures, its name and a row of count, More like this, favourite and Details`, `clicking the
card body chooses the style and its controls do not`, `the card chooses with Enter and Space
and each control is its own tab stop`, `Details opens the style page in the interface language
or English in a new tab`.
- **Favourites shared with the style site** (owner decision, 2026-11-03). The app and the style
  site are one origin in production (`gladoffice.com/` and `gladoffice.com/styles/`), so both
  keep the viewer's favourite styles in one localStorage entry,
  `localStorage['gladoffice.styles.favourites']`: a JSON array of style ids, newest first,
  without repeats (`@gladoffice/ui/style-favourites`, used by `StyleLists` and by the style
  site; every access in try/catch; a broken entry reads as none). A change in one tab shows
  in the other open tabs and windows of the origin (the `storage` event), and within a page
  in every control at once (a same-window event). Acceptance
  (`packages/ui/tests/style-favourites.test.ts`): `favourites are one list of style ids,
newest first, without repeats`, `a broken or blocked storage reads as no favourites`, `a
change in another tab or this page reaches every listener`; end to end
  (`e2e/web/style-favourites.spec.ts`, Chromium, the app and the style site on one origin):
  `a style favourited in the gallery is a favourite on the style site and the other way round`,
  `Details opens the style page in a new tab`, `clicking a style card's body chooses the style`.
- `StylePickerService.prompt(style, { lang, purpose: 'user' | 'ai', kind? })` stays for the AI
  tools (Design and Slides agents): `apps/web/src/stylepick-prompt.ts` loads through
  `stylepick-entries.ts` only on the first request, reads `promptPath(style, lang)` from
  the same static data folder and returns `stylePrompt` (stylepick.md §8.1). Unsupported
  languages use the entry's English fallback and language note; missing styles fail.
  Every site language reads its own data bucket (stylepick.md §8.1, Style data translations).
  Acceptance: `the prompt adapter reads the requested language, purpose and kind`,
  `the prompt adapter composes a German prompt from the German data bucket`,
  `the prompt adapter uses English with a language note and rejects missing prompts`.
- **Acceptance:** `style search finds styles by name and keyword in any language`, `style
search matches CJK names by part of a word`, `a style name matches as it is typed, before
the index` (apps/web, real data), `favourites and recent lists survive a storage that
throws`, `recently used keeps the last 24, newest first, without repeats`, `a sub-category
of the tree filters by its full path`, `facet filters keep styles of the category, era,
region, use, complexity and temperament`, `only the rows near the viewport render`,
  `person pictures are never square-cropped`, `the Style filter lists every style, those in
scope first with counts, and Any style clears it`
  (`packages/artboard/src/gallery/filters.test.ts`); end to end
  `e2e/web/style-picker.spec.ts` and `e2e/web/template-filters.spec.ts`.

### Library pictures (Design and Slides)

The image library (stylepick.md §6; the records and the browser index:
packages/templates/IMAGES.md §12). Owner decision, 2026-10-20: pictures no longer follow a
style in the editors (there is no style to follow); the library ranks the **Suggested**
pictures of Replace image. The template gallery does not use it: its cards show the
templates as designed.

- **Service.** The template library carries the image library (`TemplateLibrary.pictures`,
  `@gladoffice/templates` implements it over a module loaded on first use,
  `packages/templates/src/picture-library.ts`, never in the initial JavaScript, the
  editor's first load or the catalogue index):

  ```ts
  interface PictureLibrary {
    /** one choice per slot (null keeps the slot's own picture) */
    choose(
      slots: PictureSlot[],
      style: string,
      options: PictureOptions,
    ): Promise<(PictureChoice | null)[]>
    /** the best `n` pictures for one slot, best first */
    candidates(
      slot: PictureSlot,
      style: string,
      options: PictureOptions & { n: number },
    ): Promise<PictureChoice[]>
    /** a picture's URL; with `thumb` its thumbnail when it has one */
    url(name: string, options?: { thumb?: boolean }): string
  }
  interface PictureSlot {
    width: number
    height: number
    picture?: string // the template picture the slot was made with (`pictureOrigin`)
    text?: 'left' | 'right' | 'top' | 'bottom' | 'center' // where the page's text sits on it
    fullBleed?: boolean // it covers at least 80 % of its page
    styles?: string[] // the template's `styles` (never its `looks`), to find the slot's record
  }
  interface PictureOptions {
    seed: string // the template id: the same template ranks the same way
    similar?: (id: string) => string[] // StyleBrowse.similar(id, 24)
    similarSubjects?: (id: string) => string[] // default: the index's (stylepick's similarSubjects)
    exclude?: string[] // pictures the document shows that are not being chosen again
  }
  interface PictureChoice {
    name: string
    aspect: number
    textSide: string
    thumb: boolean
    reused?: boolean // every candidate was taken: shown a second time, cropped differently
  }
  ```

  **All pictures, Suggested unchanged** (owner, 2026-11-11): the index now holds every
  picture with a kind (IMAGES.md §12). `choose` and `candidates` (Suggested, restyle) see
  only the suggested pictures, as before. `search(query, options)` takes `kinds` (default
  `['picture']` among the suggested, as before; with it, the other kinds and the pictures
  that are not suggested too), and
  `browse({ query?, lang?, kinds?, orientation?, colour?, cutout?, offset, n })` pages
  through every picture for the image editor's library browser (image-editor.md,
  Image library): the query's words go through the template search lexicon of `lang`
  to English concepts and match subject, style names and aliases, keywords, colour names
  and kind. Acceptance (`src/picture-library.test.ts`, `src/picture-rank.test.ts`):
  `Replace picture Suggested still excludes non-subject kinds`, `search takes kinds and
finds textures and decorations`, `browse filters by kind, orientation, colour and
cut-out and pages in a fixed order`, `a Chinese query finds a picture whose English
keywords match`.

  It loads `library/index.json` and the shards of the given style, of its 24 most similar
  styles and of the slots' styles (IMAGES.md §12, Browser index).

- **Ranking** (`packages/templates/src/picture-rank.ts`, pure, no DOM or worker APIs). A slot
  is filled only when the picture it was made with is a library picture found in the loaded
  shards. For each slot, candidates in tiers (stylepick.md §6): 1 same subject and style;
  2 same subject, similar style (`similar`); 3 similar subject (`similarSubjects`), same
  style; 4 same style; 5 the rest. A **full-bleed** slot takes the style's own scene picture
  first and counts landscape-like subjects as its own subject, first within each tier.
  Excluded: a picture in `exclude` or already chosen, one `pictureFitsSlot` refuses
  (`crop-square-tight` in a slot narrower than 1.3:1), and a cut-out for a slot whose
  picture is not one and the other way round. Within a tier, fitting pictures come first
  (the aspect keeps at least 60 % when cover-cropped; the text side fits), then by the share
  kept, by the position of the picture's nearest style in `similar`, and last by an FNV-1a
  hash of seed and name, so the order is total and the same everywhere. **Reuse** comes only
  when a slot has no unused candidate left (marked `reused`, cropped differently).
- **Slots** (`packages/artboard/src/utils/pictureSlots.ts`, pure): every image with the role
  `picture`, no `deco`, a picture and a `pictureOrigin` (a template's), in page order, its box
  in page coordinates. Its `text` is where the text painted over it sits (the centre of the
  overlapping texts' union against the slot's centre, `center` within 15 %). A picture the
  user chose by hand (`custom` holds `picture`) or replaced with their own is not a slot.
- **Fields.** `ImageElement.picture`: the library picture an image shows, its manifest name.
  `ImageElement.pictureOrigin`: the template picture its slot was made with, so the slot's
  subject stays the template's. `resolveAssetRefs` sets both with the URL; replacing the
  picture with a file or an AI edit of `src` removes both; choosing one in Replace sets
  `picture` and adds `picture` to `custom`; Keeping content carries them with the picture.
  Both are saved in `.glad` (malformed ones are dropped on load), never in PPTX or
  templates. The old `ArtboardDocument.stylePictures` is dropped on load.
- **Replace image › Suggested.** With a image library, the image toolbar's Replace
  opens a menu: Upload image, and **Suggested**: the 12 best `candidates` for the selected
  image as a slot (its `pictureOrigin` or `picture`, box and text side; pictures the
  document shows excluded), ranked by the slot's subject and the **template's real
  `styles`** (the document's `template`, its catalogue metadata's `styles`, read with
  `loadCategory`: the first is the style, all of them the slot's `styles`; the seed is the
  template id), as thumbnails. A document without a known template ranks by the slot's own
  subject alone. Choosing one copies the picture into the document (a data URL) and
  replaces it in one undo step (`setImageSource` with its aspect and name, `picture` added
  to `custom`); when the library cannot load a notice says "Suggested pictures could not
  be loaded.". Without a library the button opens the file dialog as before.
- **Gallery** (its rework): the gallery may fill a card's template with pictures for the
  chosen style (`templateInStylePictures`, `stylepicker/templatePictures.ts`); the editors
  no longer do (a template opens with its own pictures).
- **Acceptance:** `slots are the pictures with a library name, text sides from the text over
them`, `filling replaces src, name, aspect and crop and keeps the frame`, `a reused picture
is cropped differently`, `hand-chosen and uploaded pictures are not slots`
  (`packages/artboard/src/utils/pictureSlots.test.ts`), the ranking's tests
  (`packages/templates/src/picture-rank.test.ts`), `the replace menu suggests pictures ranked
by the template's styles`, `a document without a template still gets suggestions`, `a
library that cannot load says so` (`packages/artboard/src/components/toolbar/StylePictureList.test.ts`).
  End to end (Chromium, `e2e/web/picture-library.spec.ts`): `replace picture suggests
pictures for the template`.

### SVG assets (Design, Slides, Website & App, Video)

Owner decision, 2026-11-14: the Uploads panel has an **SVG assets** button under the
upload button; it opens the SVG assets picker in the panel (a search field over a grid of
thumbnails with names and tags), and choosing an asset places it as an SVG picture, as an
upload is placed (the selected empty placeholder, else a new picture). Animated assets
play and export as every animated SVG picture does; the AI has `svg_asset_search` and
`svg_asset_insert`. The source stays with `FEATURE_SVG` off. Everything is in
[svg-editor.md](../svg-editor.md), SVG assets.

### Shape and picture effects (Slides P3)

- **Model (schema 3, shapes and pictures):** `glow` (`color`, `size` px), `softEdge`
  (px) and `reflection` (`size` 0–1 of the height, `distance` px, `transparency` 0–1),
  beside the existing `shadow`.
- **The Effects popover** (shape and picture toolbars) switches each on and sets it:
  Glow (colour, size), Soft Edges (width), Reflection (size, distance, transparency).
- **Drawing:** glow is a coloured drop shadow around the element, soft edges a feathered
  mask, reflection a mirrored copy below the element that fades out. The canvas, the
  show, thumbnails, print, HTML, `gladoffice render` and the MP4/WebM export draw them; the
  SVG export leaves them out (approx). The glow is drawn on a box inside the element's own
  (around its body and reflection), so an animated filter on the element (a keyframes
  `bright`, `blur` or `glow`) adds to it instead of replacing it, and a clip shape counts it
  in the element's outset (motion/masks-blend.md, 10.2) so `inset: [0, 0, 0, 0]` shows it
  whole (video-gaps items 1 and 6, 2026-11-18).
- **PowerPoint:** `<a:glow>`, `<a:softEdge>` and `<a:reflection>` in the shape's
  `effectLst` import and export as these.
- **Shadow** (`Shadow`, shapes, pictures and text): the offset `x`, `y` and `blur` (px)
  and `color`, plus PowerPoint's `inner` (cast inside the edges) and a perspective
  silhouette: `sx`, `sy` (scale, 1 = 100 %; `sy` below 0 lays it on the ground) and `kx`,
  `ky` (skew, degrees) around `align` (`t`, `b`, `l`, `r`, `tl`, `tr`, `bl`, `br`, `ctr`;
  default `b`). The Effects popover's Shadow section has PowerPoint's presets (Outer 9,
  Inner 9, Perspective 5) and Color, Size (%), Blur, Distance and Angle.
- **Drawing shadows:** an outer shadow at full size is a CSS drop shadow (an SVG
  `feDropShadow` in the SVG export). A scaled or skewed one is the element's silhouette
  in the shadow colour, transformed around its anchor and blurred, under the element;
  an inner one is the inverse of the offset silhouette, blurred and clipped to the shape
  (a picture takes an inset box shadow). Text draws every shadow as a text shadow
  (approx for inner and perspective, which are kept for PowerPoint).
- **Acceptance:** `glow, soft edges and reflection round-trip through PowerPoint`,
  `outer, inner and perspective shadows round-trip through PowerPoint`, `shadow presets
and distance and angle`, `a perspective shadow draws a transformed silhouette`.

### Text glow

Audit B4 (2026-11-18): neon and poster type need a glow on the letters, not only a shadow.
Alpha (owner decision, 2026-11-19); no feature switch,
since it adds no module and no entry point (it is one more section in the Effects popover).

- **Model:** a text element takes the same `glow` as shapes and pictures (`color`, `size`
  px, 1 to 500 in the file). The opacity is the colour's alpha (`#rrggbbaa`), as a shape's
  glow already stores it. Soft edges and reflection stay shapes and pictures only.
- **The Effects popover** (text toolbar) gets the Glow section shapes and pictures have:
  Color, Size (1 to 80) and **Transparency** (0 to 100 %, the colour's alpha). The
  Transparency slider is the same for shapes and pictures. Switching Glow on gives
  `#4472c499` at 10 px times the design scale, as for shapes.
- **Drawing:** the glow is two layers of `0 0 size/2px colour` text shadow around the
  glyphs (after the shadow, when both are set), so the box and its highlight never glow,
  only the letters. A warped or glyph-placed text (an SVG) takes the same as two drop
  shadows. The canvas, the show, thumbnails, PNG and JPEG, the PDF (the glow stays in the
  page picture under the real text) and the website HTML all draw it from the same CSS;
  the SVG export writes it as an SVG filter of two `feDropShadow`s on the text.
- **PowerPoint:** export writes `<a:effectLst><a:glow rad="size">` in every run's
  `<a:rPr>` (PowerPoint's Text Effects › Glow), in schema order (after the fill, before
  the highlight and fonts). Import takes a glow all runs share, or a no-fill box's own
  shape glow, as the text's; runs with different glows keep the first one's and are
  reported approx.
- **Agent:** `setEffects {id, glow: {color, size, opacity?}}` takes text too; `opacity`
  (0 to 1) sets the colour's alpha. Soft edges and reflection on text are still refused
  with a clear error.
- **Acceptance:** `setEffects puts a glow on text`, `setEffects refuses soft edges on
text`, `a text glow draws as a text shadow on the glyphs`, `a text glow survives a .glad
round trip`, `the SVG export draws a text glow`, `a text glow round-trips through
PowerPoint as a run glow`; E2E `e2e/web/design-text-glow.spec.ts`
  (`the Effects popover puts a glow on text`).

### Grain and halftone

Audit K2 (2026-11-18): risograph and print looks need grain and halftone dots on static
designs; `setFilm grain` is for videos only. Alpha (owner decision, 2026-11-19);
no feature switch (no new module in a first-open bundle beyond a
few lines, no entry point of its own).

- **Model:** `grain` (`textures/grain.ts`, `Grain`) on a picture element and on a page:
  `kind` `film` (grey noise laid over with `overlay`) or `halftone` (a 45° screen of black
  dots laid over with `multiply`), `amount` 0 to 1 (the layer's opacity) and `size` px (film:
  the grain's cell, 0.5 to 8, default 1.5; halftone: the dots' pitch, 2 to 48, default 8).
  Out-of-range numbers are clamped; an unknown kind or an amount of 0 means none. The page's
  grain is what the user calls the design's or the frame's texture.
- **Deterministic:** the texture is an SVG made from those numbers alone: film grain is
  `feTurbulence` fractal noise with a fixed seed (7), turned grey; halftone is an SVG
  pattern. The same markup draws the canvas, thumbnails, PNG, JPEG, PDF, the website and
  the SVG export, so every export matches what the canvas shows. The video film grain tile
  (`video/film.ts`) is not reused: it is a 256 px noise PNG (about 190 KB in each exported
  page) that moves every frame, while this one is a few hundred bytes and still.
- **Drawing:** a picture's grain lies inside its frame (clipped like the picture, over it);
  a page's grain is the page's last layer, over every element, and takes no clicks.
- **Exports:** PNG, JPEG and the page picture of a PDF bake it in. In a PDF the real text
  is drawn over the page picture, so a page's grain lies under the text (the text stays
  selectable). The website keeps it as inline SVG (a responsive page moves the page's
  grain over every section). The SVG export writes it as a nested SVG with its blend and
  opacity. PowerPoint: a picture's grain is drawn into the picture (as its filters are,
  pptx-mapping.md); a page's grain is not written. Videos have their own film grain
  (`setFilm`, motion/film-post.md); a design grain in a video is not guaranteed on moving
  parts.
- **UI:** a **Texture** row (None, Film grain, Halftone; then Amount 1 to 100 % and Size) in
  the picture's Filters popover (Reset there resets the filters only) and in Format
  Background for the page. Apply to all pages copies the page's grain with the background.
- **Agent:** `setGrain {id | page, grain: {kind, amount, size?} | null}` (the format group);
  an element that is not a picture is refused.
- **Acceptance:** `a grain is clamped to its ranges and seeded`, `setGrain puts a grain on a
picture and on a page`, `setGrain refuses an element that is not a picture`, `a grain
survives a .glad round trip`, `the page and its pictures draw their grain over them`,
  `the SVG export draws the grain`, `a picture with grain goes with its grain drawn in`;
  E2E `e2e/web/design-grain.spec.ts` (`Format Background puts film grain over the page`).

### Picture filters (Design, Website & App, Slides)

A picture element has `filters` (`ImageFilters`, `packages/artboard/src/types.ts`):
brightness, contrast and saturate (0 to 200 %, 100 unchanged), blur (0 to 20 px),
grayscale and sepia (0 to 100 %, 0 none) and hue rotate (0 to 360 degrees). The picture's
toolbar has a Filters popover with a slider for each and Reset (`ImageControls.svelte`);
every change is one undoable `updateElements` step. Black and white is grayscale 100. The
AI writes the same field through `updateElement` (owner decision #28, 2026-11-14; ai-eval
proposal 4; agent-editors.md, Design and Slides), in the editor and through the CLI and MCP
`design_apply`, which share the op list.

The canvas draws them as a CSS `filter` on the picture (`imageFilterCss`,
`utils/image-filters.ts`), and each export keeps them:

- PNG, JPEG, PDF and DOCX capture the drawn page, so the filter is drawn in;
- SVG writes the same CSS filter on the `<image>`, and the HTML export keeps it on the
  `<img>`: browsers apply it, and it stays a filter;
- video export draws it frame by frame (Video and animated GIF export);
- PowerPoint has no such filters: the picture goes as a PNG with the filters drawn in by
  the browser's canvas, and is no longer adjustable there (pptx-mapping.md, Export).

### Pictures cut to a shape (Design and Slides)

- **Model (schema 3, optional):** `ImageElement.mask`, a shape id from the shape library
  (`data/shapes.ts`, the ids `ShapeElement.shapeId` takes). No schema bump: a reader
  without it draws the picture as before.
- **Precedence:** a known `mask` wins: the picture's outline is that shape and `radius`
  is ignored. A `mask` that is not a library id is ignored (the outline is the radius
  one), and reading a `.glad` file drops it. With no mask, `radius` works as before:
  corner radius in px, or `'circle'`, the ellipse inside the box.
- **`'circle'` stays its own value** (not an alias of a mask): existing documents,
  templates and PowerPoint's `ellipse` keep `radius: 'circle'`. `mask: 'circle'` draws
  the same outline. The toolbar writes `radius: 'circle'` for the circle.
- **The mask belongs to the box:** the shape is stretched over the element's box at its
  pixel size, with the aspect-aware outline where the shape has one (a pill, an arch).
  The picture's crop (pan, zoom, stretch) and flips move the picture inside the shape,
  never the shape.
- **Drawing** (`utils/mask.ts`, one outline for every renderer): the canvas clips the
  picture with `clip-path: path(…)` in px (Chromium, Firefox and WebKit; it survives the
  DOM snapshot that PNG, PDF, print and thumbnails use). The border
  (`borderColor`, `borderWidth`) is a stroke along the outline, inside it, as wide as the
  border (like the rectangle's CSS border). An outer shadow is a drop shadow of the
  clipped picture, so it follows the shape and is never clipped; a perspective shadow is
  the shape's silhouette and an inner one is cast inside the shape, as for shapes.
  Selection and handles stay on the box. The SVG export clips the picture to the same
  path and draws the border and shadows the same way.
  The responsive web export, where CSS resizes the box, clips with the outline as a
  stretched CSS mask instead (docs/spec/auto-layout.md, CSS export).
- **The Crop to shape menu** (picture toolbar, beside Radius; replaces the Circle crop
  button): None (a rectangle), then a curated grid of shape thumbnails (`MASKS` in
  `utils/mask.ts`): rounded rectangle and circle (written as `radius`), squircle, pill,
  arch, blob, blob 2, blob 3, cloud, droplet, leaf, heart, flower, flower 8, star, seal,
  hexagon, diamond, speech bubble. Choosing a shape sets `mask` and resets `radius` to 0;
  None removes the mask and the radius. Each choice is one undoable edit; the menu is
  buttons reached with Tab and closed with Escape. Typing a radius removes the mask.
- **PowerPoint:**
  - Export writes the picture's geometry in `p:spPr`: `ellipse` for the circle,
    `roundRect` with `adj = min(50000, radius / min(w, h) × 100000)` for a radius, and
    for a mask the geometry a shape with that id writes (its preset with its
    adjustments, else `a:custGeom` with the outline at the element's size). PowerPoint
    mirrors a flipped picture's geometry with it; a flipped picture with a mask other
    than a symmetric preset (ellipse, rectangle, rounded rectangle, diamond) is written
    as the outline mirrored in `a:custGeom`, so it shows unflipped as in the editor.
    The border is the picture's `a:ln`, which PowerPoint draws along that geometry
    (centred on it, where the editor draws it inside: approx). Saving onto the original
    writes a resized picture with a mask again (a frame-only change would let
    PowerPoint stretch the outline, and a pill's or an arch's ends would not stay round).
  - Import: `ellipse` gives `radius: 'circle'`; `roundRect` gives its radius in px, or
    the `pill` mask at adj ≥ 50000; any other preset gives `mask` with the library shape
    that draws it (`shapeForPreset`; adjustments are lost, approx). A `custGeom` picture
    whose outline is a library shape of the menu at the picture's size (mirrored back
    for a flipped picture) gives that `mask`; another `custGeom` is drawn as a
    rectangle (approx), as before.
- **Templates and agents:** the template validator accepts `mask` only on pictures and
  only as a library id; the agent ops set it with `updateElement` (`null` removes it).
- **Acceptance:** `a mask shape is drawn at the picture's pixel size, with the
aspect-aware outline`, `a known mask wins over the radius and an unknown one is
ignored`, `a .glad file keeps a known mask and drops an unknown one`, `the SVG export
clips a masked picture and draws its border and shadow along the shape`, `pictures
write their circle, radius and mask as PowerPoint geometry`, `picture geometry imports
as radius, circle or mask`, `masks, circles and radii round-trip through PowerPoint`, `a picture from the file takes a mask when the deck is saved onto it`,
  `the validator accepts a mask only on a picture and only as a library shape`,
  `updateElement sets and removes a picture's mask`, `crop to shape clips the picture and
keeps the shape through a pptx round trip` (E2E).

### Pixel-art pictures (Design, Slides, Video and Website & App)

Owner decision, 2026-12-04 (Alpha). The image library holds native pixel-art pictures
(16–256 px sprites, PNG and APNG); smoothed when they are scaled, they blur. A picture can
say that it is pixel art, and every place that draws it keeps its pixels square and sharp.
No new control: the flag comes with the library picture, and agents set it.

- **Model (optional, no schema bump):** `ImageElement.pixelated?: boolean`, "draw this
  picture with nearest-neighbour pixels at any size". Absent (or `false`): smooth, as
  before; a reader without it draws the picture smooth. It is a core field of `.glad`
  (docs/format/glad.md, Elements), checked as a boolean.
- **Drawing:** the canvas (`ImageBody.svelte`) writes `image-rendering: pixelated` on the
  picture's `<img>` (and on an infinite zoom's copies) only when the flag is set. The same
  renderer draws the thumbnails, the Recent files picture, PNG, JPEG, PDF and print (the
  DOM snapshot keeps the inline style), each layer of the video export (captured from the
  page at the largest scale its frames show it), and the exported website (the `<img>`
  keeps its inline style; the responsive CSS only adds to it, so no script lays it out).
  The SVG export writes `style="image-rendering:pixelated"` on the picture's `<image>`.
- **Video export:** a pixelated picture is a layer of its own (split.ts: never grouped with
  smooth neighbours), and the compositor draws that layer with `imageSmoothingEnabled =
false` (draw.ts), so a sprite moved by fractional output pixels or scaled by its motion
  keeps square pixels; its trail copies (a ghost piece, Window Drag's trail) too. Inside a
  group with opacity below 1 (at any depth) it stays in its group's layer, as the canvas
  composites the group first and fades it as one picture (split apart, each child would
  carry the opacity and a shape behind the sprite would show through it); that sprite is
  captured sharp but composited with smoothing. **An animated raster picture (APNG, GIF,
  animated WebP) plays in the video export** as it does on the canvas, in the show and on
  the website: a shown picture whose source may hold an animation (a PNG, GIF or WebP data
  URL, a blob URL, or an address ending in `.png`, `.apng`, `.gif` or `.webp`; never a JPEG
  or an SVG) is read by the image editor's own decoder through the `imageEditor` capability
  (`pictureFrames`: the browser's ImageDecoder or the editor's APNG and WebP readers, the
  GIF reader in its format worker; a still picture is told by its first bytes and not
  decoded), loaded only when a page has such a picture (`export/video/animated-picture.ts`).
  An animation is a clip of its own like an animated SVG editor picture (layers.ts,
  `openArtwork`): its clock starts with its time, else its group's; each frame shows for its
  delay; it loops forever, or plays its file's number of times and holds its last frame; its
  frames are drawn in its box (crop, flips, corners, adjustments) without smoothing when it is
  pixelated. A picture the decoder cannot read stays a still layer, and so does one whose
  clip frame would lose part of its look or cost too much (split.ts, at the walk): below full
  opacity or in a see-through group, with a border, shadow, mask or rounded corners
  (`plainFrame`), moved inside its frame (Ken Burns), or with decoded frames over 256 MB
  (checked after decoding, which the image editor bounds by its own MAX_SIDE, as when it
  opens the file); the plays are the image editor's, at most 100. The CLI's page registers
  no image editor (its script would carry the editor's codecs), so `convert --to mp4` draws
  such a picture still, as it does an SVG editor picture. Acceptance
  (`packages/artboard/src/export/video/animated-picture.test.ts`,
  `packages/image-editor/tests/animation-formats.test.ts`):
  `an APNG, GIF or animated WebP picture plays in the video export`,
  `an animated picture shows each frame for its delay and holds the last after its plays`,
  `a picture the decoder cannot read, or without the image editor, stays still`,
  `another editor's video export reads an animated picture's whole frames`.
- **PowerPoint and Word** (`export/pixel-scale.ts`, loaded with the export): Office smooths
  every picture, so a pixel-art picture is written **pre-scaled by a whole factor with
  nearest-neighbour pixels**, every k × k block one source pixel. k is the smallest whole
  number with k × the natural size at least the size the picture is drawn at
  (`cropGeometry`, page px) times 2 (the export's 2 px per page px, as an SVG picture's PNG
  fallback), in both directions; capped so the longer side stays at most 2,048 px; and 1
  when the picture is already that large, when the original bytes are written. An APNG
  goes as its first frame (Office shows an APNG as a still PNG of its first frame anyway).
  An SVG picture is vector and is left alone. PowerPoint: before the filters are baked
  (`withStills`, pptx-file.ts), so a filtered pixel picture is filtered at its pre-scaled
  size. Word (design-docx-export.md): the same pre-scale before the pages render, on the
  exported pages only; an upright pixel picture with nothing drawn over it (no mask,
  radius, border, shadow, filter, recolour, grain, flip, crop or stretch, fully opaque) and
  no group around it that clips, masks, blends or adds an effect (a group's `clipShape`,
  `blend`, shadow, glow, soft edge or reflection, or any node above it with a CSS clip
  path, mask, filter or blend), and wholly on the page (the page hides what lies past its
  edges) is written as the pre-scaled PNG itself at its box; any other one as its rendered
  capture (which draws its pixels sharp as well), always a PNG (an opaque capture of
  another picture may be a JPEG; pixel art keeps its exact colours), so the file never
  shows pixels the page hides. The flag is not written into the Office file: a picture opened
  again from PowerPoint is a plain picture (approx). The CLI's `convert <file>.glad --to docx`
  and `--to pptx` run the same exports (conversions.md, Headless exports); acceptance
  (`packages/cli/tests/pixel-art-export.test.ts`):
  `a pixelated picture exports to Word pre-scaled by a whole factor`.
- **Insert from the image library** (libraries.md, 5): a pick the browser marks
  `pixelated` is placed with `pixelated: true` at a whole multiple of its pixel size, as a
  pixel SVG asset is (svg-asset-library.md, 15): 4× its size (a 16 × 24 sprite is 64 × 96)
  where a picture goes; into the selected empty frame at the largest whole multiple that
  fits the frame (at least 1×), centred in it; one undo step either way. The scale rule is
  one function for both (`pixelScale`, `utils/pixel-art.ts`).
- **Agents** (AI parity): `updateElement` and `addElement` take `pixelated` (boolean) on a
  picture (`false` removes it); `design read` shows `pixelated: true`; the `design` guide's
  field list names it. `design_apply` on the CLI and the MCP server take it through the
  same ops (slides_apply edits `.pptx` files, which have no such field).
- **Acceptance** (test names): `a pixelated picture round-trips through .glad and the
schema accepts it only as a boolean` (`export/pixel-art.test.ts`), `the canvas draws a
pixelated picture with nearest-neighbour pixels, a plain one smooth`
  (`components/canvas/ImageBody.test.ts`), `the SVG export writes image-rendering only for
a pixelated picture` (`export/pixel-art.test.ts`), `the pre-scale factor is the smallest
whole multiple that covers the drawn size, capped at 2048 px`, `a 16 x 16 pixelated
picture placed at 256 x 256 px goes to PowerPoint as a whole-factor nearest-neighbour
upscale`, `a picture without the flag keeps its original bytes`, `a plain pixelated
picture goes to Word as its pre-scaled PNG at its box`, `only the pages exported are
pre-scaled` (`export/pixel-scale.test.ts`), `a finished .pptx holds the whole-factor
nearest-neighbour upscale of a pixelated picture`, `a finished .docx takes a plain sprite as
its upscale, and never a sprite a group clips` (`export/pixel-office.test.ts`), `a
pixelated picture is a layer of its own, drawn without smoothing`, `a pixelated picture's
trail copies are drawn without smoothing too`, `a pixelated picture in a group that fades
stays in its group, which fades as one` (`export/video/composite.test.ts`),
  `a pixelated library pick lands with the flag at a whole multiple of its size, in a frame
at the largest that fits` (`library-insert-pixel.test.ts`), `updateElement and
addElement set and remove pixelated, and design read shows it`
  (`agent/pixel-art-ops.test.ts`), `a pixelated pick goes into the insert payload`
  (`apps/web/tests/library-choose.test.ts`); in a real browser, through the app's own export,
  `a pixelated picture exports to PNG with crisp pixels`, `a pixelated picture exports to PDF
with crisp pixels`, `a pixelated picture exports to MP4 with crisp pixels`
  (`packages/cli/tests/pixel-art-export.test.ts`).
