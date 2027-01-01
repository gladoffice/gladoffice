<!-- SPDX-License-Identifier: Apache-2.0 -->

# SVG Vector editor (the SVG editor)

**Name** (owner decision, 2026-11-14): the editor is called **SVG Vector** in the
interface, "the SVG Vector editor" wherever an editor is named (Home, the New menu, Open
with, the command palette, the right-click menus of SVG pictures, the CLI, MCP and skill descriptions, the Help page). Other languages keep
"SVG" and translate "Vector" (i18n.md, Glossary). The file format stays **SVG** wherever a
format is meant. The URL and every internal name stay `svg`: the kind id, the new link
`#/new/svg` (aliases `vector`, `drawing`), the Help page `/help/apps/svg`, the package, the
feature switch and the CLI and MCP tool names.

Owner decisions, 2026-10-17 (first version), 2026-11-11 (Beta line) and 2026-11-12 (this
file). A vector editor (Illustrator-like) that also animates its shapes on a keyframe
timeline. It is the owner's own earlier vector editor (Apache-2.0, like the rest of GladOffice), brought into GladOffice.

- **On `next`, behind a switch.** `apps/svg` was copied from the archived `feat/svg` branch
  on 2026-11-12 and the shell integration was redone on today's shell. Since `beta` was
  merged into `next` and retired (2026-11-14), the editor lives on `next` behind
  `FEATURE_SVG`, on by default; it ships in Alpha ([architecture.md](architecture.md),
  Feature switches).
- **Package:** `apps/svg`, `@gladoffice/svg`, Apache-2.0, Svelte 5 runes. A page editor like Code
  & Text, Music and Image: one mount per tab in the shell page, no iframe
  (architecture.md, editor contract). Skeletal animation is in
  [svg-bones.md](svg-bones.md).

## Feature switch

Owner decision, 2026-11-13 (Alpha scope): the SVG editor sits behind `FEATURE_SVG`
(architecture.md, Feature switches), on unless the build sets `GLADOFFICE_FEATURE_SVG=off`.
Alpha ships it on, with no Preview label. With it off:

- Home has no SVG card (so no asset count), the command palette and File › New have no
  New SVG, `#/new/svg?assets` falls back like the other new links, and `#/new/svg`, `vector` and
  `drawing` fall back like an unknown type.
- An `.svg` (or an `image/svg+xml` file) opens as it did before the SVG editor came: in
  Code & Text, with Image the other choice in Open with (`editorChoiceFor`); a remembered
  choice of the SVG editor is ignored.
- No editor offers Edit in the SVG Vector editor and none opens a linked SVG tab
  (`linkedKindFor` gives none); SVG artwork already in a document still places, plays,
  renders and exports (the artwork reader `@gladoffice/svg/artwork` is shared).
- **The SVG assets source stays** (owner decision, 2026-11-14) in Design, Slides, Website
  & App, Video and Docs: it only inserts SVG pictures, which need no SVG editor (SVG
  assets, below). Only Edit in the SVG Vector editor and the SVG Vector editor's own way
  to the assets (File › New from asset…, Home's asset count) go with the switch.
- The workspace control's `document_new` has no `svg` kind; the CLI has no `svg` command
  and the MCP server no `svg_*` tools, no `svg` guide domain or resource and no SVG lines
  in its instructions.
- The editor (`pageEditors.svg`, `editorSources.svg`) is in no chunk;
  `tools/check-web-build.mjs` refuses it in an off build. The assets manifest
  (`@gladoffice/svg/samples`) and its picker stay, in the lazy chunk of each host's assets
  source; the asset files are copied beside the template files in every build.

## Shell

- The editor kind is `svg` (`EditorKind`, `editorKinds`). Label **SVG Vector**, new-file
  action **New SVG Vector**, description "Vector drawings, icons and animations", untitled
  name "Untitled drawing";
  a new file is `Untitled.svg`, a blank 800 × 600 artboard.
- **Home:** an SVG card that opens `.svg .ai .lottie .json` (`.ai` as new
  drawings, Import of .ai and PDF; Lottie through File › Import
  Lottie…, `imports` in the shell registry, never routed by the shell), saves `.svg` and
  exports `.png .pdf .json .lottie .mp4 .webm .gif .apng .webp` (shell.md, Format bubbles; owner
  decisions, 2026-11-12 and 2026-11-24; `.apng .webp` in Beta), placed after Image (before Audio) in the create cards and wherever the kinds are listed in that order (New menu, new-file links
  `/new/svg` with the aliases `svg`, `vector`, `drawing`). It follows whatever the Image
  card does on narrow screens.
- **Editor choice:** `.svg` is a three-editor format (`editorChoices`, id `svg`). On
  beta **SVG** is the default (edit as a drawing; owner decision, 2026-11-12), then
  **Code & Text** (source with a preview), then **Image** (rasterised); `next`, which has
  no SVG editor, keeps Code & Text first. File › Open with and Home's recent files offer
  the three, and the choice is remembered per format (`gladoffice.shell.openWith:svg`), like
  Markdown and CSV. `image/svg+xml` files without a `.svg` name follow the same choice
  (`fileKind` maps the type to the default). No strip
  above the tab (the strip stays for Markdown and CSV only).
- **Tabs, icon:** the tile glyph and the tab icon are Lucide's `PenTool` (vendored like the
  shell's other glyphs, white on the tile).
- **Kind colour: brown** (owner decision, 2026-11-12, Beta palette). The first
  choice, orange `#EF6C00`, was nearly the 3D editor's `#F57C00`; brown is the one dark,
  warm tile in the suite (shell.md, Kind colours, Beta palette). Tokens `--kind-svg*` in
  `packages/ui/src/tokens.css`:

  | Kind | Base (tile) | Accent, light | Hover, light | Accent, dark | Hover, dark |
  | ---- | ----------- | ------------- | ------------ | ------------ | ----------- |
  | SVG  | `#795548`   | `#6D4C41`     | `#5D4037`    | `#BCAAA4`    | `#D7CCC8`   |

  Text on the accent is white in the light theme and `#18191D` in the dark one; every pair
  passes the checks of `apps/web/tests/kind-colours.test.ts`.

- **Lazy:** the editor is a lazy chunk (`pageEditors.svg`, `editorSources.svg`); nothing of
  it enters the shell's initial JS (`tools/check-web-build.mjs`). It is not in the idle
  prefetch of the main editors; it is prefetched like Image (when used before, or on
  intent). First-open time budget `FIRST_OPEN_MS.svg`: 1,270 ms (quality.md, Budgets,
  First-open time; 13 files measured on 2026-11-12). Exporters (Lottie, animated SVG, PNG, video, GIF, frame
  sequence), the Lottie importer, the export dialog, the easing editor and the shortcuts
  list load on first use. So do (build 26, `src/lazy-parts.ts`; the build-26 shape merges had
  put the first open at 1,294 ms of 1,270): the parts only some layers or the Node tool need
  (`hooks/handles-kit.ts`, one chunk of their own, as no existing chunk loads with a selected
  rectangle), loaded with the first of them shown and fetched ahead while idle
  (`likelyAfterOpen`): the rectangle's and the ellipse's handles with their overlay and the
  Properties section Rectangle or Ellipse (until they are there the shape scales by the
  selection box), the Node tool's points and Properties › Path, a line's or a path's markers,
  an embedded HTML layer's section, and Properties' Effects, font field and dropdowns (any
  selection; 2026-12-07, when those dropdowns became LazySelects: until the parts are there a
  dropdown's label stands alone), and since 2026-12-31 the edits the Bone tool, Delete and
  Properties make to bones, and Edit › Reverse path direction and Simplify path; a library
  item's insertion loads with the first one; since build 34 also the box a text layer is typed in
  on the canvas (`TextEditBox.svelte`, its own chunk), and since 2026-12-24 Animate mode's
  timeline (`components/Timeline`, the `svg-timeline` chunk with the number field the onion
  skin's settings share, about 9 KB Brotli): a drawing without tracks opens in Design mode,
  which shows none, and one that opens in Animate mode waits for it, so its timeline is there
  from the start. The Basic shapes flyout's thumbnails and a gallery shape's yellow
  handles join the shape gallery's chunk, which they wait for anyway; the canvas's right-click
  layer menu the Layers panel's chunk, which shows it too; a selected bone's Properties section
  the Bones panel's chunk (`onUseAfterOpen`, so the offline copy holds them, the Layers panel
  too). Acceptance (`lazy-parts.test.ts`): `no first-use part is in the first open`, `a
rectangle's handles and Properties section load with the first selected rectangle`, `the
Node tool's points load with its first use`, `the timeline loads with the first Animate
mode, never in Design mode`, `the canvas layer menu loads with the first right-click`;
  `SVG first open holds no timeline` (`tools/tests/check-web-build.test.mjs`).
- **Editor contract:** `mountEditor(container, context)` returns the `EditorHandle`. The
  shell owns the File menu, Quick access, the title bar, autosave and recovery, the close
  guard, theme and language. The editor reports dirty state and title through
  `EditorContext`, serialises for Save and recovery through the handle, asks for Save with
  `request('save')` on Mod+S, exports through `context.exportFile`, and opens a derived
  document (an imported Lottie file) through `context.openNew`.
- **A large drawing opens in steps** (2026-12-23), so the window answers between them: the
  markup is parsed once (one task, the browser's own parser) and imported element by element
  in 12 ms slices (`readSvgFileInSlices`: one generator, which the CLI, the agent and Code mode
  run at once as `readSvgFile`, so the model is the same; it needs the DOM and measures text and
  kept markup in the page, so it cannot run in a worker). The editor mounts once the whole
  drawing is read: until then the tab is loading, with nothing to edit, undo or save. A tab
  closed meanwhile stops the reading (`EditorContext.closed`) and shows no notice. Kept markup is
  measured in one hidden, unanimated copy per file, so two files opened together do not disturb each
  other. The canvas then first draws 500 layers of the whole drawing,
  whatever groups they are in, then in drawing order, until it is whole, as many more a turn as the
  time the last one took lets fit in 100 ms: 250 at least, half as many again as the last at most
  (`CanvasStage/first-draw.svelte.ts`). A layer added meanwhile, and every change after it or
  in a smaller drawing, draws at once. The model, the Layers panel, undo, saving and exports have
  every layer from the first step; the drawing ends the same. A file saved by this editor is
  checked against its model (`markupDiffers`) in one task, not split. Acceptance:
  `a long layer list: drawn in steps, in order, then whole`, `many short groups: drawn in steps,
in order, then whole`, `an edit and its undo during the first draw show at once, and the rest
still comes`, `a turn that took long is not followed by a larger one`, `a layer added after the
first draw shows at once` (`CanvasStage.first-draw.test.ts`), `the import parses the markup once`, `a file read in slices
is the same drawing, two at once too, and the page gets turns` (`io/svg-file.test.ts`), `a file
still being read has no editor yet, and none that shows a part of it`, `a tab closed while its file is read stops the
reading and shows no notice` (`mount.test.ts`), `two drawings imported in turn are each mounted once,
still, and one stopped leaves none` (`utils/svg-measure.test.ts`); E2E
  (`e2e/web/large-open.spec.ts`): `a large SVG opens whole in the SVG Vector editor and as a
picture`, `large SVGs opened together, one closed while it loads, open whole`.
- **Deep nesting:** the import, the canvas and the exports recurse, and Chromium's canvas fails
  first: it draws 130 levels, not 140 (Firefox 200, WebKit 400; the root and the shape counted). The
  limit is less than half of that, 50 levels (`MAX_LEVELS`, `model/levels.ts`). Deeper markup is refused with a
  sentence, in the app, Code mode, the assistant and the CLI, and so is a Lottie file. An edit that
  nests a drawing deeper than the limit (Group, a move into a group, paste, an asset, an op) is
  refused with the same sentence and changes nothing. A deeper drawing an earlier version saved still
  opens from its model and can be edited, only not nested deeper. Tests:
  `groups nested as deep as an import reads open and save, one more is refused with a sentence`
  (`io/svg-file.test.ts`), `groups nested 2,000 deep are refused with a sentence` (`mount.test.ts`),
  `a group past the nesting limit is refused with a sentence, however it is made`,
  `a drawing already past the nesting limit is still edited, only not deepened`
  (`store/structure-commands.test.ts`),
  `group past the nesting limit is rejected with the sentence of the import`
  (`agent/svg-ops.test.ts`), `an SVG nested as deep as the limit opens, a deeper one says why not`
  (`e2e/web/large-open.spec.ts`).
- **State:** all editor state is per instance (several SVG tabs at once), created by
  `mountEditor` and released by `dispose()`: no module-level stores, window listeners or
  timers outlive a tab.

## File format

- A saved file is an ordinary `.svg` that every browser shows, and plays when it is
  animated (CSS animations). It carries the editor's project model as JSON in `<metadata>`
  in a GladOffice namespace, so keyframes, easing, layer names, locked or hidden layers
  and bones survive save and reopen. An opened file saved without edits returns its
  original bytes.
- **Model version** (owner decision, 2026-11-27): the JSON starts with
  `"format": "glad-svg"` and `"schema": 1`. The optional `minor` follows them and is
  written only above 0: a file writes the lowest minor its content needs. Minor 1
  (2026-12-04) adds the gallery `shape` layer (Basic shapes), minor 2 (2026-12-24) a
  layer's `origin` (Source coordinates), minor 3 (2026-12-30) a bone's stretch
  (svg-bones.md, Stretch), minor 4 (2026-12-31) a path that bends over several bones
  (svg-bones.md, Mesh skinning); a file with none of them stays minor 0. The metadata element uses the namespace
  `https://gladoffice.com/ns/svg/1` without a `version` attribute. Pre-Alpha files with
  no `format` and `version: 1` in the JSON or `version="1"` on the element open as schema 1.
  A higher major does not read the model (the reader's `NewerFormatError`, format
  `glad-svg`): the drawing opens from its markup alone, read-only, and the editor tells the
  shell (`onNewerFormat`), which shows the newer-file notice and makes the first Save a Save
  As (shell.md, A file of a newer version), so the newer model's bones and keyframes are
  never written over (owner decision, 2026-11-30). A higher minor opens the drawing from its
  model, ignores unknown fields, and tells the shell to show the newer-version notice and
  make the first Save a Save As; a model of a higher minor that this version cannot read even
  so (a later version's node type) opens from its markup in the same read-only way, never as
  an editable plain SVG. At minor 0 the reader warns about unknown fields and ignores them:
  the one exception to the strict rule of the formats (docs/format/README.md), since a model
  refused there would open as its plain markup. The optional `info` (Info, below) is part of
  glad-svg 1.0: nothing was released before it, so it needs no minor (owner rule,
  2026-12-03). The command line refuses a drawing of a
  higher major (`newer_format`), and never writes one of a newer minor over itself (`svg
apply` without `--out` is `unsupported`; acceptance: `svg apply never writes over a drawing
of a newer version; another path gets the result`, `packages/cli/tests/svg.test.ts`).
  Acceptance (`io/svg-file.test.ts`, `mount.test.ts`, `io/svg-roundtrip-corpus.test.ts`):
  `writes format and schema first in the model JSON`,
  `a newer major opens its drawing alone, read-only with the newer-file notice`,
  `a newer minor whose model cannot be read opens its drawing alone, read-only`,
  `opens a newer minor and ignores its unknown fields`,
  `opens a legacy schema 1 drawing`, `a newer minor opens and asks the shell for Save As`,
  `a newer major opens its drawing read-only and asks the shell for the newer-file notice`,
  and `has the metadata JSON that the writer produces` for each sample.
- **Info** (the common metadata, docs/format/README.md, Common metadata; owner decision,
  2026-12-03): the model's optional `info` holds `title`, `description`, `keywords`,
  `authors`, `license`, `licenseText`, `source` and `language`, read by
  `@gladoffice/gladformat/metadata` (`io/svg-info.ts`); the Dublin Core below is written
  and read by `@gladoffice/gladformat/metadata-dc`. It is written only when one field
  is set, a field per line in the order of that table (`keep`), so the same info gives the
  same bytes; nothing records a time. A malformed value refuses the model like any other
  field; a key `info` does not define is warned about and ignored (Model version, above).
  - **In the markup:** the saved file, the static and animated SVG exports and the
    Optimized SVG with **Remove metadata** off also carry the info as Dublin Core RDF, the
    form Inkscape writes and reads, so other programs show it: a second `<metadata>` right
    after the model's, holding `rdf:RDF` › `cc:Work` with `dc:title`, `dc:description`,
    `dc:subject` (an `rdf:Bag` of the keywords), `dc:creator` (an `rdf:Seq`, a `cc:Agent`
    with its `dc:title` per author name), `dc:rights` (a `cc:Agent` with `license`, else
    `licenseText`), `dc:source` and one `dc:language` per tag, an element per line. Roles
    are not written there. Nothing is written without info.
  - **The model wins:** a file with the model takes its info from the model and never
    reads the Dublin Core block; a block changed in another program makes the markup differ
    from the model (When the markup and the model disagree, below), and **Open the markup
    instead** reads it.
  - **Import** of an SVG without the model (Inkscape's, or the markup of the notice's
    action) reads the root's `<metadata>` › `rdf:RDF` › `cc:Work` into `info`, as data:
    the same elements, each value plain text or a `cc:Agent`'s `dc:title`, a list an
    `rdf:Bag`, `rdf:Seq` or `rdf:Alt` of `rdf:li` (a plain `dc:subject` split at `;` or `,`,
    a plain `dc:creator` at `;`); every author has role `author`; `dc:rights` is `license`
    when it is an SPDX expression, else `licenseText`, and without it a `cc:license`'s
    `rdf:resource` is `licenseText`; a language that is not a BCP 47 tag is dropped, and the
    common limits apply. A field of one value (`dc:title`, `dc:description`, `dc:rights`,
    `dc:source`) takes the first element's value; of an `rdf:Alt` (or other list) that is
    the item with `xml:lang="x-default"`, else the first item.
    Without a `dc:title` or `dc:description` the root's own `<title>`
    and `<desc>` give them (those stay in the drawing as they were). The work read is the
    one about the document: the first `cc:Work` with `rdf:about=""` (Inkscape's) or no
    `rdf:about`, else the first `cc:Work`; other works (about an embedded picture, say) are
    not read and stay as they were. Only what the info holds is taken out of the drawing's
    kept head, so the next save writes the info's block once, not the old one beside it:
    the values read from the work's `dc:title`, `dc:description`, `dc:subject`,
    `dc:creator`, `dc:rights`, `dc:source` and `dc:language` (and its `cc:license` when it
    gave `licenseText`); such an element goes when nothing is left in it (an empty one goes
    too, unless it has an attribute other than `xml:lang`). What was not read stays: the
    other alternatives of an `rdf:Alt` (a German title beside the English one read) with
    their `xml:lang`, in the same container, a second `dc:title`, a `dc:source` given only
    by `rdf:resource`. The work's other fields (`dc:format`, `dc:type`, `dc:date`, a
    `cc:license` beside `dc:rights`, …) and what was not read stay as an `rdf:Description`
    with the work's attributes, about the same document, so the saved file has one
    `cc:Work` about it; a work left with an attribute of its own (any but `rdf:about` and
    namespace declarations) stays too, as such a description. Acceptance: `a title's other
alternatives stay with their language`, `a work's own attribute stays` (`io/svg-info.test.ts`).
    Everything else in that
    `<metadata>` (a `cc:License` with its `cc:permits` and `cc:requires`, other RDF, other
    namespaces' elements) is kept markup like any other (never rendered, kept by the rules
    of Import safety). A `cc:Work`, `rdf:RDF` or `<metadata>` left with nothing in it goes.
    Acceptance: `only the work's Dublin Core is taken; the rest of <metadata> is kept once`,
    `of two works the one about the document is read and the other kept`.
  - **Editing:** the editor has no Info dialog, and its Artboard settings show none. The
    agent sets it, in the app and on the command line alike: `svg_apply`'s
    `setDocumentInfo` (group `document`, the shared op of document-info.md, Agents) is an
    op of the editor's catalog, so in the app it is part of the batch's one step of the
    editor's history (undone with it, the drawing unsaved), and `svg_read` gives `info`.
    Acceptance: `svg_apply setDocumentInfo is one history step and svg_read shows it`
    (`agent/surface.test.ts`).
  - Acceptance (`io/svg-info.test.ts`): `a model without info writes no info and no Dublin
Core`, `info round-trips through the model in field order`, `a malformed
info value refuses the model and an unknown info key is ignored`, `the saved file
carries the info as Dublin Core that reads back the same`, `an Inkscape drawing's Dublin
Core becomes info and is not kept twice`, `a plain title and desc give the title and
description`, `the model wins over a changed Dublin Core block`, `the static and animated
exports carry the Dublin Core block and the optimized one follows Remove metadata`.
- **Structure check:** a model whose group contains itself, directly or through its
  descendants, is refused like any unreadable model (no walk up a layer's groups could
  end); the drawing then opens from its markup. Acceptance: `refuses a group that contains
itself, directly or through its descendants (review 2026-12-05)`
  (`io/project-file.test.ts`), `a saved model whose group contains itself is refused, and
opening it ends (review 2026-12-05)` (`io/svg-file.test.ts`).
- **Recovery copy off the page** (2027-01-01): the recovery copy has the bytes a Save writes, made
  in a worker of its own (`io/svg-copy.ts`, `io/svg-copy-worker.ts`; quality.md, Saves and opens
  off the page), as writing 30,000 paths takes half a second and more. The drawing is the one of the
  moment the copy is asked for: an edit makes a new project and leaves that one as it is. The page
  sends it without its layers, then 1,000 layers a task, so no task grows with their number. A Save
  stops the copy (`stopRecoveryCopy`), as does closing the tab. A hidden page writes the copy itself
  at once, as it may be gone the next moment; so does a page whose worker fails. Save writes on the
  page. Acceptance (`mount-recovery.test.ts`): `a recovery copy is made in a worker, in parts, with
the bytes of a Save`, `an edit made during a recovery copy is not in it, and is in the next`, `a Save
stops the recovery copy being made`, `a hidden page, and one whose worker fails, makes the recovery
copy itself`.
- **Git-friendly layout** (owner decision, 2026-11-24): the same project always saves to
  the same bytes, laid out for git's line diffs and merges (`io/svg-file.ts`,
  `io/svg-pretty.ts`, `@gladoffice/platform/json-lines`):
  - the artwork one element per line, two spaces of indent per level, attributes in the
    order the exporter writes them (fixed by the code, never sorted), a line break inside
    an attribute value written as a space (what XML reads it as), numbers as the exporter
    writes them (at most 6 decimals, the shortest text), LF line ends, no trailing spaces
    and a final newline. The content of `<text>`, `<tspan>`, `<textPath>`, `<style>`,
    `<script>`, `<title>`, `<desc>`, `<foreignObject>` and `<metadata>`, of an element with
    `xml:space`, and of any element holding text, is written exactly as it is;
  - the `<metadata>` element on the lines right after the root's start tag, the model's
    JSON inside it in the layout `.glad`'s `document.json` uses: keys in a fixed order
    (`format`, `schema`, `minor`, `id`, `type`, `name` first, the long lists `nodes`,
    `rootIds`, `tracks`, `children`, `keyframes` last, the rest in code-point order), two spaces of indent, a
    small object or list on one line (100 columns), every node, track and bone a field per
    line and the lists of nodes, ids, tracks, keyframes, bones and IK one item per line;
    `nodes` is keyed by id in code-point order, so two shapes added on two branches land
    on different lines;
  - ids are random UUIDs (`crypto.randomUUID`, no counter), and nothing records the time
    of the save;
  - no artwork hash: a single digest line changed by every edit would make every git merge
    conflict. Whether the markup still matches the model is checked by writing the artwork
    of the model again and comparing it with the file's (line ends read as LF). A file of
    an earlier version that has a `hash` attribute is checked by its hash.
- **When the markup and the model disagree** (changed in another app, merged by git with a
  conflict resolved in the markup only, or written by another version of GladOffice; owner
  decision, 2026-11-24): the model wins whenever its JSON parses and is valid, so the
  timeline, bones and layer names are never lost, and a notice says so: "This drawing's
  markup differs from the editor's own copy (changed in another app or merged by git). It
  opened from the editor's copy, so its animation is kept; saving rewrites the markup."
  with the action **Open the markup instead**, which replaces the drawing by an import of
  the markup as one undoable step (Undo goes back to the model). A model that does not
  parse or is not valid opens the markup, as any SVG, except that a model of a newer
  version (a higher major, or a higher minor) opens the markup read-only (Model version,
  above). A file with unresolved merge
  conflict markers is not well-formed XML and does not open. A design or video that
  places such a file draws its markup still (the sampler uses only a model that matches).
  Acceptance (`io/svg-file.test.ts`, `io/svg-git-merge.test.ts`): `the same project saves
to the same bytes whatever its key order`, `the artwork is one element per line and
text content stays as it was`, `a file whose markup differs opens from its model with a
notice offering the markup`, `an old file with a matching hash opens from its model`, and
  over real `git merge`s of two branches in a temporary repository: `edits to different
shapes merge cleanly and open from the model`, `shapes added on both branches merge once
the conflict on the top of the stack is resolved`, `one branch animates and the other
recolours: the merged model keeps both`. Every animated sample, library asset and
  fixture `saves, opens to an equal project and saves the same bytes again`
  (`io/svg-roundtrip-corpus.test.ts`).
- **Imported size:** the artboard takes the `viewBox`'s size; without one, the root's
  `width` and `height` in CSS px, with physical units converted as a browser does (96 px
  to the inch: `in`, `cm`, `mm`, `pt`, `pc`), so a drawing of `width="100mm"` keeps its
  look. Acceptance (`io/svg-import.test.ts`): `width and height in physical units become
CSS px when there is no viewBox` (test depth, 2026-11-19).
  **A save writes the root's own size back** (2026-12-24): its `width` and `height` as they
  were written, units and percentages included, and none where the file had none; a size of 0
  is not kept. The `viewBox` is the artboard; a root that had none gets one where its size is
  fixed (px or a physical unit), and the artboard's px as its size too unless it gave both sides. A resized artboard scales the lengths, each side by its own
  factor (a percentage stays), so undoing the resize gives the first size again; a root with
  neither a `viewBox` nor a fixed size then gets the artboard's px. The model keeps them in
  `preserved.rootAttributes`, where `viewBox` is the artboard they were written for (two
  numbers in place of four when the file had none); older versions read past them. The CLI,
  Code mode and SVG exports write the same; frames for PNG and video, and of an
  animated drawing in a Design video (`artwork.test.ts`), have the artboard's px. Acceptance: `io/svg-save-keeps.test.ts`, `a Save keeps the root's own size`.
- **No namespace:** an SVG whose root has none, as inline SVG copied out of a web page, opens with its
  shapes and is saved with the namespace; one whose `xlink:` links have no declaration, as HTML needs
  none either, opens too, also in Code mode. Acceptance (`io/svg-file.test.ts`): `a drawing copied out
of a web page, without its namespace, opens with its shapes`, `a drawing copied out of a web page
with xlink links it does not declare opens`.
- **Import safety** (2026-11-23 audit of opened files; owner decisions 2026-11-23 and
  2026-11-24). Everything an opened, pasted or library SVG brings that reaches the canvas
  (markup the editor keeps as it is, `<defs>`, kept attributes, the metadata model's
  markup, the off-screen copy measured on import) passes one allowlist
  (`apps/svg/src/io/svg-preserve.ts`):
  - elements: known SVG elements (shapes, structure, paint servers, filters, text, SMIL,
    `<style>`, `<foreignObject>`); inside a `<foreignObject>` only inert HTML (text, lists,
    tables, `<img>` with an embedded picture; draw.io and similar tools write labels this
    way) with a short attribute list; prefixed metadata elements (`sodipodi:namedview`,
    `rdf:RDF`). Dropped: `<script>`, `<iframe>`, `<frame>`, `<embed>`, `<object>`, `<link>`,
    `<meta>`, `<base>`, `<form>`, `<textarea>`, MathML, any unknown SVG element (an
    `<img>` given the SVG namespace would become a real HTML element when parsed into the
    page), and unprefixed elements of other namespaces;
  - **drawn from data** (2026-12-31): no HTML parser ever reads a file's markup in the
    editor's page. The canvas (kept layers and `<defs>`), the ghosts of the onion skin and the
    copy measured on import build it from its parsed elements, one element and one attribute at
    a time, each checked against the allowlist again (`drawnElement`, `drawnMarkup`). The
    canvas leaves out `class` and `data-*` of kept markup: no stylesheet of the drawing is
    there to read them, only the app's own stylesheet and click handlers would. The file keeps
    them. Acceptance: `kept markup is drawn from its parsed elements, each checked again`,
    `markup that changes is drawn anew, and markup that does not is left alone`
    (`CanvasNode.test.ts`), `no stylesheet of the drawing is mounted for measuring`
    (`utils/svg-measure.test.ts`);
  - no comment or processing instruction, and a CDATA section becomes its text: a page that
    holds a saved drawing inline parses it as HTML, which reads `<!-->` as a whole comment where XML opened one,
    so what followed would become elements the allowlist never saw (Opus security audit
    2026-12-16, P1-1; `svg-import-safety.test.ts` › `a comment in an opened file smuggles no
frame onto the page`). Dropping them is no stripping: no notice;
  - attributes: no event handler (`on*`, any namespace), no `xml:base`, `srcdoc`,
    `srcset`, nothing with `javascript:`; an address (`href`, `xlink:href`, `src`) only a
    fragment (`#id`), on `<image>`/`<feImage>`/`<img>` also an embedded picture
    (`data:image/…`, `blob:`) or a path next to the file, on `<a>` also an `http(s):` or
    `mailto:` link (it loads nothing until clicked); a `url(…)` in any value only a
    fragment or an embedded picture. A modelled `<image>` from another
    site (or with a `file:` or root path) shows nothing and keeps its address as inert data
    (`data-gladoffice-href` in the layer's `attrs`), which the canvas, previews and rendered
    frames never have as an `href`; a saved file, an exported SVG and Code mode's text do,
    and `svg_read` reports it; kept markup loses an attribute of that name
    (2026-12-24, `io/svg-save-keeps.test.ts`: `a Save keeps a web picture's address`). An
    `<image>` or `<feImage>` in a `<pattern>`, a `<symbol>` or other kept markup keeps it the
    same way (`a pattern keeps it too, and says the picture is not loaded`). A drawing with
    such pictures says on opening how many are not loaded, as they show empty. An `<img>`
    inside a `<foreignObject>`, a `url(…)` in CSS and an address of any
    other element (a `<use>` of another file) still go, with a notice of their own (below);
  - SMIL stays (`<animate>`, `<animateTransform>`, `<animateMotion>`, `<mpath>`,
    `<set>`), except an animation of `href`, `xlink:href`, `src`, `style` or an event
    attribute, or one whose `values`/`to`/`from`/`by` hold `javascript:` or a remote
    `url(…)`;
  - CSS (`<style>`, `style=""`, the kept stylesheet): `@keyframes`, `animation` and
    every other rule stay; `@import`, `url(…)` and `src(…)` to anything but a fragment or an
    embedded picture or font, `image-set()`, `expression()`, `behavior` and `-moz-binding` go. Every
    `url(` and `src(` is judged by what follows it, wherever it stands and whether it closes; escaped
    letters are read first, and an address with any other escape at its start goes (`no outside
address stays unsaid in CSS`). An embedded font is `data:font/…`, `data:application/font-…` or
    `data:application/x-font-…`, as Excalidraw and the Optimized export
    with Embed fonts write it (`an embedded font keeps its bytes through an edit and a Save`,
    `io/svg-import-safety.test.ts`; `svg apply keeps the bytes of an embedded font`, the CLI's
    `svg.test.ts`). What goes from the kept stylesheet has its own notice, "Parts of the stylesheet
    that load from outside the file, such as a linked font, were removed."
    The importer consumes every rule whose selector the drawing alone decides:
    tags, classes, ids, attributes, combinators, `:is()`, `:not()`, `:where()` and the
    `:nth-child()` family, matched on the document as written. So the canvas and the command
    line show what it sets, and the saved file has it as attributes with no rule left that
    outranks an edit (`io/svg-save-keeps.test.ts`: `an edit of css.svg shows in every program:
no rule of the file outranks it`). A rule of a state (`:hover`, `:focus`…), one with a
    namespace or an escape, and every at-rule stay as written; of a list that mixes both, only
    the states stay (`keeps only the state of a list that holds one`). An edit changes the
    look at rest: a kept `:hover` or `@media` rule still shows in its own state, over the
    edit too. Limit: a kept rule weaker than a resolved one (dark mode's `path{fill}` against
    `.a{fill}`) wins over it after a save, as the resolved one is an attribute then. A `font` shorthand is read as its longhands (`reads a font shorthand as its
longhands`); `font: caption` and other forms the model has no parts for stay CSS. A
    consumed rule writes onto the elements only the declarations that work as attributes: SVG 2's presentation attributes (but
    `transform-origin`, which pairs with `transform-box`), `mix-blend-mode` (the blend mode)
    and custom properties. Every other declaration (`animation`, `-webkit-animation`,
    `transition`, `transform-box`, `transform-origin`, `offset-*`…) stays a rule of the
    kept stylesheet, in source order, so a later `@media` or `:hover` rule and an inline
    `style` still override it as in the original; such a declaration in an inline `style`
    stays in `style`. The kept rule keeps its declarations as written, in their order, so a
    property it repeats (`animation-name: a; animation: …; animation-name: b`) still ends
    with the same value (`a kept rule that repeats a property keeps the order of its
declarations`). An ellipse with equal radii is saved as a `<circle>`, unless the kept
    stylesheet names `ellipse` as a tag and not `circle`: then it stays an `<ellipse>`, so
    those rules still match it (`a kept ellipse rule still matches an ellipse with equal
radii`). Kept rules are not rewritten: an id the save renames (the second of two equal
    ids gets `-2`) or a tag an edit changes (a closed polyline, a partial ellipse) no longer
    matches them. Only the rules the importer cannot apply are named in its notice
    (`every element keeps its CSS animation binding after open and save`, `a rule's
animation stays in the stylesheet, so later rules and inline style still win`, `a prefixed
animation stays in the stylesheet before its reduced-motion override`, `a property repeated in a
rule keeps its last place after a shorthand`, `a spinner keeps
transform-box and transform-origin with its animation`, `a rule's declarations kept as CSS
are sanitised like the rest of the stylesheet`, `open, save, open and save again writes the
same file`); a `<style>` inside a `<foreignObject>` stays in the file but is never
    drawn on the canvas or mounted for measuring, where it would style the editor's own
    controls (`a foreign label's stylesheet never reaches the editor's page`);
  - the off-screen copy measured on import (the whole document, or a kept fragment on its
    own) is built detached and carries only drawn geometry: no `<metadata>`, no `<style>` (the
    importer has applied the drawing's own), no SMIL and no element outside the SVG namespace
    (but inert HTML inside a `<foreignObject>`), so the RDF a file keeps and other programs' private
    elements never reach the editor's page (`an import with RDF metadata and a switch
attaches no metadata or foreign element to the page`, `io/svg-import-safety.test.ts`);
  - the import says "Scripts and event handlers were removed" when anything that runs went,
    and "Parts of the drawing that load from outside the file, such as a picture named in a
    style, were removed." for a style or an address that only loads (`that loads from outside
says so, not that a script went`, `io/svg-save-keeps.test.ts`).
    `<script>` at the top level stays in the file's kept head, never run in the editor
    (owner, option A, 2026-11-24). **View › Run script preview** (enabled when the drawing
    has such a script) plays the saved drawing with its scripts in a dialog whose frame is
    the content origin's `svg-run` page: `sandbox allow-scripts`, no same origin, its own
    policy `connect-src 'none'`, pictures and fonts only `data:` and `blob:`
    ([architecture.md](architecture.md), Outside content). Saving or exporting an SVG
    with such a script says in one line "The file's own script is saved with it."
    Lottie import keeps an expression's static value and never runs it, and loads no image
    asset (all are skipped with a notice). Its notice ("Lottie animation imported.", or
    what was skipped) offers **Preview original animation**: a dialog whose frame is the
    content origin's `lottie` page, which plays the imported file with lottie-web's full
    build (MIT, inlined into that page only, loaded only there; NOTICE.md), expressions
    included: that page's policy alone allows `'unsafe-eval'`, with `connect-src 'none'`
    and pictures only `data:` and `blob:`. The dialog is the shared
    `@gladoffice/ui/content-preview` (`openContentPreview`), drawn at the end of the page. Its
    keyboard stops are the close button and the frame: the focus starts on the button, Tab goes
    into the drawing's own controls and from the last one back to the button, Shift+Tab the
    other way (`Tab goes from the close button into the preview and on to the button again, both
ways`, `packages/ui/tests/content-preview-dialog.test.ts`; the frame gets the focus after the key, as
    Firefox gives a frame none while it handles one; E2E `the keyboard reaches a
control of the drawing in Run script preview and leaves it`). A key pressed in the frame,
    Escape too, belongs to the drawing. Acceptance: `apps/svg/src/io/svg-import-safety.test.ts`
    (`an imported SVG keeps no frame`, `drops every element that loads or runs, in any
namespace`, `drops SMIL that rewrites a link, an event handler or a style, or writes a
remote value`, `a stylesheet keeps @keyframes and its rules but loads nothing`, and every
    animated sample, library asset and fixture `opens with nothing stripped and saves with
its animation`), `never runs an expression and never loads a remote picture`
    (`io/lottie-import.test.ts`), Chromium and Firefox `frames nothing, runs nothing and loads
nothing from another site`, `Run script preview plays the drawing's script on the content
origin only`, `Preview original animation plays the Lottie on the content origin`
    (`e2e/web/outside-content.spec.ts`).
  - **A script that never returns** hangs the app where the browser runs the content frame in the
    app's process (WebKit). So before Run script preview, Record script as animation (its op too)
    and Preview original animation the shell writes every tab's unsaved work to its recovery copy
    (quality.md, Before a file's own script); while one cannot be kept, the shell says so and the
    script does not run. And the loops of a drawing's script end: `io/loop-guard.ts` reads each
    script with the JavaScript parser Code & Text uses and puts a call to `__gladLoop` (the page's
    guard, `page-policy.mjs`) first in every `for`, `while` and `do` body, on the same lines. Once
    the script has held the page for 5 s without a pause, each call throws, past the script's own
    `catch` too, until the page has had a turn. A script without loops, or one the parser cannot
    read, runs as it is. Not ended: a Lottie's expressions, a slow regular expression, endless
    promises; the recovery copy is what those leave. Acceptance (`io/loop-guard.test.ts`): `a loop
that never returns`, `a script with loops does what it did, and as long as it returns it may run
again and again`, `a script without loops, one the parser cannot read and the rest of the drawing
stay as they are`; (`record/keep-work.test.ts`): `Run script preview frames the script only once
the unsaved work is kept`, `a script does not run when the unsaved work could not be kept`.
- **Library assets:** an SVG with `<gladoffice:asset>` metadata and no editor metadata
  opens rigged (bones, IK, swatches; svg-asset-library.md, 11); the model keeps the
  optional `swatches` and `asset` fields, and the Bones panel offers the rig's motions.
- **Loop or play once:** the file's CSS animations repeat forever unless the document's
  **Loop** is off (`loop: false` in the model; absent means on, so older files loop):
  then each animation runs once and stops on its last frame
  (`animation-iteration-count: 1`, `animation-fill-mode: forwards`), so a logo reveal or a
  tick plays once wherever the file is shown (the gallery preview, a web page, an `<img>`).
- **Clean markup:** a circle stays a `<circle>` (an ellipse with equal radii that came from
  a `<circle>`, or was drawn with the Ellipse tool as a circle, is written as `<circle>`
  with `r`; it becomes `<ellipse>` only when its radii differ); a pure move folds into
  `cx`/`cy` or `x`/`y` where nothing else depends on the local coordinates (a kept
  `<animateTransform>` does; a layer with an `origin` is written there instead, Source
  coordinates; `svg-roundtrip.test.ts` › `an animated coordinate stays the shape's own, so
the animation moves it where it did`); other
  transforms leave out identity parts; default attributes (`opacity="1"`, `rx="0"`, an
  initial `stroke="none"`) are not written, except below a group that sets a stroke, where a
  layer's own initial stroke parts (`stroke-dasharray="none"` too) are written so it does not
  take the group's (`io/svg-import.test.ts`: `a kept url() stroke exports its paint as written
and its parts from the model`). Ids the canvas renders are scoped to the tab;
  saved and exported files keep their own stable ids.

## Editing and animation

- Three modes: **Design** (the static artwork; no timeline), **Animate** (timeline,
  playhead, auto-key) and **Code** (below). A document with animation opens in Animate.
  Entering Animate turns auto-key on, so Animate records by default (the user may turn it
  off); Design and Code turn it off. Every mode change fits the artboard into the view
  again, as the canvas changes size. The top bar's mode switch is three icon buttons (owner
  decision, 2026-12-16), each named only by its tooltip and accessible name, "Design mode",
  "Animate mode", "Code mode": Design an anchor on a curve with its two handles, Animate a
  running figure with three speed lines (both drawn in `Icon.svelte` in Lucide's 24-unit,
  2-px stroke style), Code Lucide's `code-xml` (`</>`); tests select them by
  `data-command="svg.mode.<mode>"`. The View menu shows the same three as checked items with
  their text labels. Shift+A toggles Design and Animate (from Code it goes to Animate); Code
  has no key of its own.
- <a id="code-mode"></a>**Code mode** (owner decisions, 2026-12-16): Design mode with the
  drawing's markup in a code pane beside the canvas (canvas left, code right; on a phone,
  under the canvas). The canvas keeps Design's tools, selection and Properties.
  - **What it shows:** exactly what Save writes (`serializeSvgFile`), in Code & Text's code
    field (`CodeField` of `@gladoffice/code`: CodeMirror with Code & Text's colours and keys, the
    XML syntax and line numbers; no search panel, whose labels CodeMirror does not
    translate). It follows every edit, undo and redo included, about 200 ms after the last
    one; the new text replaces each changed run of lines on its own (a line diff), so the
    scroll position stays, and so does a cursor on a line that did not change, even between
    two changes (a property edit changes both the model and the artwork).
  - **Editing:** the user types in the pane; nothing reaches the drawing until **Apply**
    (the pane's button, or Ctrl/Cmd+Enter in the pane). Apply reads the text as an opened
    `.svg` is read, through the core `drawingFromMarkup` (`io/svg-file.ts`): the markup is
    parsed into the model, never put into the page. When its artwork still matches its
    GladOffice model, the model is kept (animation and bones too); when the artwork was
    edited, the artwork wins and is imported as any SVG, as **Open the markup instead**
    does. The result replaces the drawing as ONE undoable step, in the same tab and file,
    under the drawing's own name. Markup that does not parse changes nothing: the pane
    shows the parser's message (the browser's own text) until the next Apply.
  - **Unapplied edits:** while the pane's text differs from the drawing, the pane says
    "Not applied" beside Apply and **Discard** (back to the drawing's markup), and edits on
    the canvas do not overwrite it. Leaving Code mode keeps the pane and its text (with its
    own undo history) for the tab's life, hidden; coming back shows it as it was. Typing
    taken back to the shown text catches up with the drawing again. Each time the pane shows
    the drawing (an edit followed, Apply, Discard) its own undo history starts again, so
    undoing typing never puts pieces of two texts together. The draft is not part of the
    document: Save writes the drawing, and closing the tab drops it (the simplest correct
    behaviour: no extra dialog).
  - **Keys:** in the pane Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y undo and redo the
    typing, not the drawing; Escape (with the search panel closed) moves the focus to the
    canvas. The pane is a labelled region ("Code"), after the canvas in the focus order.
  - **Lazy:** the pane, its code field and CodeMirror load the first time Code mode is
    entered (`codePane`, `src/lazy-parts.ts`), in no first open. The field comes from
    Code & Text's entry (`@gladoffice/code`), so the pane loads Code & Text's own chunk and
    CodeMirror is never split out of it: Code & Text's first open has no request more.
    Offline, before the pane's own chunk or Code & Text's was cached, the editor says "The
    code editor could not be loaded. Reload the page to try again." (a toast on each entry into Code
    mode while the pane's own chunk is missing, else in the pane). Trying the import again
    cannot help: Chromium, Firefox and WebKit all keep a failed module fetch for the page's
    life, back online too (checked headless 2026-12-17), and Vite never asks again for a
    style sheet that failed; a reload loads both (`CodePane.offline.test.ts`: `offline, the
pane says to reload the page`; `CodePane.chunk-offline.test.ts`: `offline, the pane's chunk
failing says to reload the page, on each entry`). Strings are in the editor's dictionaries
    (`code.*`).
  - Acceptance: `store/mode.test.ts`: `Code mode is Design with the pane, and Design or
Animate leaves it`; `io/svg-markup.test.ts`: `markup round trip keeps the drawing`, `edited
artwork wins over the model`, `invalid markup throws the parser's message`;
    `components/CodePane/CodePane.test.ts`: `the pane shows what Save writes and follows an
undo`, `Apply replaces the drawing in one undo step`, `invalid markup shows the error and
changes nothing`, `unapplied edits are marked and kept across a canvas edit`, `typing taken
back after a canvas edit catches up with the drawing`, `undo in the pane after Discard never
mixes two texts`, `a canvas edit keeps the cursor on its line`;
    `e2e/web/svg-code-mode.spec.ts`: `Code mode shows the markup, Apply changes the drawing and
Undo brings it back`.
- **Loop** (play once): a **Loop** checkbox beside Duration and Frame rate in the
  timeline's settings, on by default. It is part of the document: undoable, saved in the
  metadata (File format, Loop or play once), set by the agent's `setTiming` op (`loop`).
  It is not the transport's Loop playback button, which only repeats the preview while
  editing. The exports follow it: the Animated SVG tab's Loop option starts as the
  document's; the GIF loops forever, or plays once (no repeat); the dotLottie manifest
  says `loop` for its animation; Lottie JSON has no loop field (the player chooses), nor
  do MP4, WebM and frame sequences; placed artwork's clock (Artwork in Design and Video)
  holds the last frame after one pass.
- **Onion skin and motion paths** (Animate mode; View › Onion skin, Shift+O, and View ›
  Motion paths): ghosts of the frames around the playhead and the path of the selected
  bone or layers, drawn on the canvas only, never in the file or an export (svg-bones.md,
  Onion skin and motion paths).
- Leaving Duration or Frame rate untouched keeps fractional milliseconds and fps from
  an imported animation. Retyping the displayed number commits that number.
- **Auto-key** writes a keyframe at the playhead for each changed animatable value. When it
  creates a track at a time after 0, it also writes a key at 0 with the value before the
  edit, so the change animates from the start (bones the same way, svg-bones.md).
- **Fits a laptop:** the timeline is as tall as its rows, at least 120 px and at most a
  third of the editor's height; its top edge drags (or takes the arrow keys) to resize it,
  between 120 px and the editor's height less 240 px, kept per tab. The tool rail scrolls
  when the window is short, so no tool is hidden. The Export dialog fits the window: at
  most `100dvh - 32px` high and centred, its body scrolls and its footer (Download) stays
  in sight.
- Shapes: rectangle, ellipse, line, polygon, path (pen and node editing), text, image,
  groups; fill (solid, linear or radial gradient), stroke, opacity, transforms; align; layers with
  lock and hide; undo and redo per tab, after which layers and keys that are gone are no longer
  selected (`store/history.test.ts`: `undo and redo leave no layer selected that is gone`; Undo of a step that added or removed layers,
  such as Group, Ungroup, Delete or Duplicate, selects what was selected before it: `undo of a step
that added or removed layers selects what was selected before it`). Redo restores the layers
  selected when Undo was pressed unless the user has since changed the selection
  (`redo restores the layer selection through duplicate, group, ungroup and delete`).
  Undo and Redo also drop the selected points of a
  path that has more or fewer; undo and redo never make a step, so with the Node tool a shape they
  leave selected becomes a path only when it or the tool is chosen again
  (`hooks/node-tool.test.ts`: `undo and redo drop the selected points of a path whose points
changed`, `undo with the Node tool makes no step, so Redo brings every layer back`). A disabled Add node (Node tool) says how to add a
  point: "Double-click the path to add a point".
- **Undo history** (`store/history-size.ts`, on `@gladoffice/platform/history-size`, which Design,
  Slides, Video and Website & App share): at most 256 MB, as the picture editor's, counted by
  what each step alone keeps alive: what the drawing before it has that the one after it does not
  share (about 1 KB for a moved layer, 4 KB in a drawing of 200; a removed picture's whole data).
  A step keeps the two drawings, never its command. Beyond the limit the oldest
  steps go; the newest two always stay, whatever they weigh. There is no limit in steps. An
  assistant's run whose first step has gone is not undone in part (`gone`). Acceptance
  (`store/history-size.test.ts`): `a step counts what it alone keeps: a removed picture, not one
that only moved`, `heavy steps leave the history, the step just made can be undone and the drawing
stays unsaved`, `thousands of small steps all stay`; (`agent/surface.test.ts`): `a run whose first
step left the undo history is not undone in part`.
- **Shape handles** (owner decision, 2026-12-04; Inkscape's rectangle and ellipse handles):
  when exactly one rectangle or ellipse is selected, with the Select tool and with the Node
  tool, its own handles show on the shape, in the shape's own (rotated, scaled) coordinates
  and drawn apart from the eight scale handles and the rotate circle (squares and circles
  filled in the selection colour with a light rim, the scale handles' colours swapped;
  `data-shape-handle`); their hit targets
  are those of the other handles (a 24 px square or circle, 44 px with a coarse pointer).
  They are drawn above the scale handles and win where the two overlap. The Node tool
  shows only these handles on a rectangle or ellipse, no scale box. Only the editor's own
  overlay counts as a handle: artwork carrying a `data-shape-handle`,
  `data-transform-handle` or `data-bone-id` attribute stays artwork. Each drag
  is one undo step; each handle edits the base values, also in Animate mode (width,
  height, the radii and the angles are not animated).
  - **Rectangle:** a square handle at the top-left corner and one at the bottom-right
    corner resize it, the opposite corner staying put (at least 1 px a side), the dragged
    corner snapping like a resized edge (View › Snap; Ctrl suspends it); two circle
    handles near the top-right corner round it: the one on the top edge sets `rx` (dragged
    along the edge), the one on the right edge `ry`. Ctrl (⌘ on a Mac) while dragging one
    makes `rx` and `ry` equal; Ctrl+click on either removes the rounding. The circles stay
    at least 16 screen px in from the corner (within half a side), so a square corner
    still shows both apart from the scale handle there; a drag counts from where it was
    pressed, so a press alone changes nothing, and the first rounding of a square corner
    is circular (`ry` left out). The radii stay within half the width and half the
    height; equal radii (Ctrl) within the smaller half. The model has `ry` beside `rx`; an
    absent `ry` equals `rx`, as in SVG (a `<rect>` with only `ry` rounds with it on both
    axes; a percentage is of the viewport's width for `rx`, its height for `ry`; a physical unit
    is converted to user units, em and ex at the element's own font size), and only
    a differing `ry` is kept and written. The top-left handle moves the rectangle's origin, so it is not shown while
    auto-key records (Animate mode with auto-key on) or when the shape has position,
    rotation or scale keys or is attached to a bone: there it would key a move
    while the size changed everywhere; the bottom-right handle stays.
  - **Ellipse:** a square handle on the right sets `rx` and one on the top `ry` (the centre
    stays); Ctrl makes a circle (both radii the dragged one). Two circle handles on the
    outline set the start and end angle of an arc (degrees, clockwise from the right, as
    SVG draws): released with the pointer itself inside the ellipse the shape is a **slice** (a
    pie: the arc closed through the centre), outside an open **arc** (a chord stays a
    chord when released inside); Ctrl snaps the angle to 15° steps. Equal angles (to six
    decimals, the file's precision) make the whole ellipse again. Where handles sit on one
    spot the first move decides: outward or inward the radius, round the outline the arc
    handle (either way); on a whole ellipse, where both arc handles sit on the `rx` handle
    at 0°, the start handle when moved clockwise, the end handle when moved anticlockwise.
    Properties › Ellipse adds **Start** and **End** (degrees) and an **Arc type** switch
    (Slice, Arc, Chord; disabled on a whole ellipse); typing an angle digit by digit
    starts from the arc as the typing found it, so an in-between value that makes the
    ellipse whole loses neither the other angle nor the type.
  - **Storage:** a partial ellipse is written as a plain `<path>` (its outline: `M` the
    start point, two `A`s of half the sweep each to the end point, so a nearly whole arc
    never has ends that meet once rounded, then `L` to the centre and `Z` for a slice, `Z`
    for a chord, nothing for an arc; also as a clipping shape) with its parameters in
    `data-gladoffice-arc` (`start end
type`, degrees) and `data-gladoffice-cx`, `data-gladoffice-cy`, `data-gladoffice-rx`,
    `data-gladoffice-ry`, like Inkscape's `sodipodi:type="arc"`; the importer opens such a
    path as an editable ellipse when its `d` is exactly the one those values give, and as
    a plain path otherwise (edited elsewhere). A whole ellipse stays `<ellipse>` or
    `<circle>`. The model keeps `startAngle`, `endAngle` (degrees, 0 to 360) and `arcType`
    (`slice`, `arc` or `chord`) on the ellipse; all three are absent on a whole one. An
    arc's box reaches its outline's extremes as its matrix turns them (rotated too).
  - **No implicit conversion:** the Node tool and a double-click on a rectangle or ellipse
    no longer turn it into a path; they show these handles. Edit › Convert to Path
    (Ctrl+Shift+C) and the `toPath` op still convert, an arc to its own outline.
  - **Resize keeps corners and stroke:** dragging a scale handle of a single selected
    rectangle or ellipse (unrotated or rotated; the factors act along the shape's own
    axes, as they did on its scale) changes its width and height or its radii, its origin
    and its anchor, never its scale, so the rounding and the stroke are not stretched
    (Inkscape's default; the corner radii stay). A skewed shape, a shape attached to a bone
    or with position, rotation or scale keys, a resize while auto-key records, a group, a
    path and a selection of several layers scale as before (scale X and Y), so a recorded
    resize keys the scale as it always did.
  - AI parity: `addRect` and `update` take `ry`; `addEllipse` and `update` take
    `startAngle`, `endAngle` and `arcType`; `svg_read` shows them (AI, below).
  - Acceptance (`model/shape-handles.test.ts`, `hooks/shape-handles.test.ts`,
    `io/svg-arc.test.ts`, `agent/svg-ops-shapes.test.ts`,
    `components/PropertiesPanel/ShapeSection.test.ts`):
    `the rectangle's corner handles resize it in its own axes, also rotated`,
    `the rounding handles set rx and ry; Ctrl makes them equal; Ctrl+click removes them`,
    `a square corner rounds on both axes, its handles kept in from the corner`,
    `on a whole ellipse the first move picks the radius or the arc`,
    `the ellipse's radius handles keep the centre; Ctrl makes a circle`,
    `an arc handle dropped inside makes a slice and outside an open arc`,
    `Ctrl snaps an arc angle to 15 degrees; equal angles make the whole ellipse`,
    `the shape handles show for one rectangle or ellipse with the Select and Node tools`,
    `the top-left handle is hidden while auto-key records`,
    `the Node tool and a double-click no longer convert a rectangle or ellipse`,
    `a scale handle resizes a single rectangle or ellipse without stretching it`,
    `a skewed, keyed or recorded shape still scales`,
    `a rectangle's ry round-trips and an absent ry equals rx`,
    `a partial ellipse saves as a plain path with its arc data and reopens as an ellipse`,
    `a path whose d no longer matches its arc data opens as a path`,
    `addEllipse and update take an arc; addRect and update take ry`,
    `Properties edits the rectangle's radii and the ellipse's angles and arc type`,
    `a layer whose id is a property name keeps its size when a radius changes`,
    `typing an angle digit by digit keeps the other angle and the arc type`,
    `inside or outside is where the pointer is, not where the grabbed handle is`,
    `an arc handle counts the release point, not the last move`,
    `a release past the drag threshold counts after a tiny move`,
    `artwork carrying a shape-handle attribute is artwork, not a handle`,
    `artwork carrying a transform-handle attribute is artwork, not a handle`,
    `artwork carrying a bone attribute is artwork, not a bone`,
    `a nearly whole arc never collapses on export: it draws as two halves`,
    `a rotated arc's box reaches the outline's extremes`,
    `a clipping slice keeps its arc data in a plain SVG`;
    `CanvasInteraction.snap.svelte.test.ts`:
    `a rectangle's corner handle snaps the corner it drags`.
- **Basic shapes** (owner decision, 2026-12-04): the tool rail's **Basic shapes** button,
  after Line, opens a flyout with the Design editor's shape gallery
  (`@gladoffice/artboard/data/shapes`: its groups, Rectangles, Basic shapes, Block arrows,
  Equation shapes, Flowchart, Stars and banners, Callouts, Action buttons and the library's
  own, the shapes it shows and the same thumbnails). Stars of 4 to 32 points and hearts come
  from it; there is no star tool. The gallery data (about 170 KB of sources) is loaded with
  `import()` the first time the flyout opens, or a shape layer is selected, or an agent's
  batch adds a shape or works on a drawing that has one (an update, a copy or a reused id
  may reach it), or an agent reads the guide's shapes topic (the `onUseAfterOpen` tier):
  never in the editor's first open, and never for `svg_read` or a batch with no shape
  anywhere. An agent run stopped while it
  loads changes nothing: every agent commit checks the run after its last wait. The flyout closes
  on Escape, on a click outside and when a shape is picked. Shape and group names are the
  Design editor's translations, read from its dictionary of the UI language
  (`@gladoffice/artboard/strings-in`, which fetches only that language's artboard locale
  chunk, the one the Design editor loads, when the flyout opens; never a copy) and
  following a language switch live; English until the first dictionary has arrived and where
  it has none or cannot be fetched, the names shown so far while a switch's dictionary loads.
  - Picking a shape chooses the **Shape** tool with it (the button shows as active). A drag
    on the canvas draws the shape in the dragged box, Shift keeps it square; a click inserts
    it at 100 × 100 centred on the click. The new layer is selected and the tool returns to
    Select, as after a rectangle.
  - **Parametric**: the layer is a `shape` node `{shapeId, width, height, adjust?, d}`
    (an even-odd outline, a ring, keeps `fill-rule` in its `attrs`); `d` is the outline the gallery draws at width × height, in the layer's own
    coordinates (0,0 to width,height), and the canvas, every export and the booleans draw
    that `d`, so nothing but editing needs the gallery. A shape layer is not a clipping
    shape until it is converted to a path. A PowerPoint
    preset's shaded parts and inner lines are not drawn (one path: its filled outline); an
    outline shape (bracket, brace, arc) is inserted with a stroke and no fill.
  - **Resize** with the selection handles changes width and height and draws the outline
    again at the new size (round ends stay round where the gallery has an aspect-aware
    outline); the scale stays ±1, a flip kept as its sign, and a skew turns with the ratio of
    the two scales so the corners stay where the resize put them. The Properties panel's W
    and H do the same through the same function (a scaled layer's scale becomes its size
    first), keeping the top left corner. A width or height is 1 to `MAX_SHAPE_SIZE`
    (10,000,000 px), one rule for a resize gesture of one layer or several: every shape
    layer the gesture bakes (a selected one, not inside another selected layer, whose
    outline the bake draws again, `bakesOnResize`: any id of the loaded gallery, a hidden
    preset such as `prst:funnel` too, in Design mode; any other is resized by its transform) allows, per axis, the factors that keep its shown side within those limits;
    the gesture takes one factor per axis (one for both with Shift) within what every layer
    allows, the same for all of them about the shared fixed point, so the size is final
    before the pivot moves and the fixed edge stays; when no factor fits every layer the
    gesture holds at its last one that did (at the start, it changes nothing). The agent and
    both file readers refuse more; the redraw scales the pivot by the
    ratio of the sizes, so a large size never overflows. Each axis is baked on its own: a
    zero scale stays, the other axis still becomes its size. Before the gallery has loaded (a file just opened), and in Animate
    mode, where the scale is keyed, a resize stretches the layer like any other.
  - **Yellow adjust handles** on a single selected shape layer whose shape has adjustments
    (the gallery's `ADJUSTABLE`, `@gladoffice/artboard/data/adjust`: a rounded rectangle's
    corner, an arrow's head, a star's inner radius…): a drag sets `adjust` with the Design
    editor's own formulas, one undo step. The 10 px diamond sits on the hit target of the
    other handles (a 24 px square, 44 px with a coarse pointer; Look, Hit areas), drawn above
    the scale handles, so it wins where they overlap; every target is drawn before every
    diamond, so a target never covers another handle's diamond. A press beside the diamond
    moves it by the pointer's motion, without a jump; a middle-button or Space drag pans as
    anywhere on the canvas; the pointer that pressed drives the drag, a second finger takes
    nothing over. None on a shape in a locked or hidden group. In
    Animate mode the drag changes the base shape (an outline is never keyed). A file keeps
    the `d` it was saved with (formats need no backward compatibility before the release).
  - **Convert to Path** (and the agent's `toPath`, a boolean, the Node tool) turns the shape
    into a plain path with the same `d` and every other field of the layer (effects, blend,
    markers, its bone; a boolean's result keeps the bottom layer's, through the same
    type-checked field list, its model fill and stroke exactly as the SVG writer writes them
    (width, caps and dashes with them), and of its unmodelled attributes only the paint
    ones that mean the same at any position (`fill-opacity`, `stroke-opacity`, `opacity`,
    `mix-blend-mode`, the stroke's caps, joins and dashes, `paint-order`…); a clip, mask or
    filter reference, anything in coordinates and its kept children (an animation such as a
    `<set>`) are dropped; when the bottom layer shows a fill or stroke the model does not
    hold, a kept attribute such as `currentColor`, the boolean is refused with "The bottom
    shape's colour is kept from the file as written; set its fill and stroke, then try
    again." rather than guessed): explicit, the only way the parameters are dropped.
    Shape layers animate like any layer (position, rotation, scale, opacity, colours, stroke)
    but not their outline (`pathD` is a path's).
  - **File**: in the model, the `shape` node with its fields; in the markup, a plain
    `<path d>` (in the layer's coordinates, placed by its `transform`) with
    `data-gladoffice-shape="<shapeId>"`, `data-gladoffice-shape-size="<width> <height>"` and,
    when set, `data-gladoffice-shape-adjust="adj=16667;adj2=50000"`. A `<path>` with a
    valid id and size opens as the shape (its `d` as written) when the file has no model
    (an SVG another tool kept them in); otherwise it is a plain path and the attributes stay
    as unknown attributes. A size must be two finite numbers above zero and at most
    `MAX_SHAPE_SIZE` and every adjustment one finite number; the adjustments are written in key order, as the model writes them. A
    model whose shape has no size is refused like any broken model. Optimized SVG leaves them
    out like every `data-gladoffice-*`. A file with a shape layer is model minor 1 (Model
    version): an older editor opens it read-only, its first Save a Save As. A gallery id is
    only ever looked up among the gallery's own entries. Lottie export writes a gallery
    shape with several contours (a ring; contours as SVG splits them, a drawing command after
    `Z` starting one at the closed one's start, SVG 2 §9.3.4, by a splitter of the exporter's
    own for gallery shapes only, the shared path parser unchanged) as one `sh` per contour under its fill (`fl` or
    `gf`) with `r: 2` when `fill-rule` is even-odd, so players keep the hole; paths, keyed or
    not, export as before. Lottie import joins those contours again (2026-12-31): still `sh`
    items of match name `gladoffice:path` without an `smId` that directly follow one with it
    are one path, even-odd when the list's `fl` or `gf` has `r: 2`. A list with any modifier
    (`tm`, `rd`, `mm`, `rp`), an inherited one or a group, and every Lottie of another program,
    imports as before. The ring comes back as a path, not as a gallery shape.
  - Acceptance: `hooks/shape-tool.test.ts`: `the flyout lists the gallery groups and
shapes, and picking a shape chooses the shape tool`, `the flyout's shape and group names are
the Design editor's translations`, `a drag draws the shape at the
dragged size and shift keeps a dragged shape square`, `a click inserts the shape at the
default size`, `resizing draws the outline again at the new size`, `a yellow handle sets
the shape's adjustment`, `a press beside a yellow handle moves it without a jump, and a
middle press leaves it`, `in Animate mode a yellow handle drag keeps the outline with the
handle`, `a shape in a locked or hidden group shows no yellow handles`, `the width in
Properties draws the outline again, as the handles do`, `W in Properties on a scaled
shape stores the size with scale 1, as the handles do`, `a resize looks shapes up by own
id: a rectangle named constructor keeps its geometry`, `W in Properties with a zero scale
on the other axis sets the shown width`, `a resize past MAX_SHAPE_SIZE stops there, its fixed
edge in place`, `a proportional resize clamps one factor for both axes`, `a resize at the
1 px floor keeps the fixed edge`, `a Shift resize of several layers takes one factor they all
allow`, `a Shift resize no factor fits changes nothing`, `a resize holds the last size
every shape allowed`, `a shape inside a selected group does not limit the resize`, `before
the gallery loads a shape does not limit the resize`, `a shape the gallery does not list
does not limit the resize`, `a hidden preset limits the resize as the bake draws it again`, `Escape on the button closes the
flyout it opened`, `convert to path keeps the outline and drops the parameters`;
    `shapes/shape-path.test.ts`: `a handle resize turns the scale into the size, the layer
covering the same box`, `a skewed shape covers the same box once its scale is baked`,
    `a name that is no entry of the gallery has no handles`, `another shape with its own
adjustments keeps them`, `each axis is baked on its own: a zero scale stays and the other
axis still bakes`, `a shape size stays within MAX_SHAPE_SIZE and the redraw maths
stays finite`; `io/shape-file.test.ts`: `a shape layer round-trips through
the saved file`, `a saved outline and its track open as written, not drawn again`, `a shape path opens as the shape without the model`, `a path whose
shape attributes are broken stays a plain path`, `a file with a shape layer is marked as
the newer model it is`, `a model shape with no size or a size beyond the numbers does not
open`, `a clean save of adjustments in any order matches its markup`, `a tiny size is
written as a size the markup reader takes`;
    `store/path-commands.test.ts`: `keeps effects, blend, markers and the bone a gallery
shape had`; `agent/boolean.test.ts`: `a boolean result keeps the bottom layer's effects,
as Convert to Path does`, `a boolean result drops the bottom layer's clip, mask and filter`, `a boolean result paints
as the bottom layer's model fill and stroke`, `a boolean is refused when the bottom layer's
paint is kept from the file`, `the kept-paint refusal comes before the outlines are read`, `a boolean result drops the bottom
layer's kept animations`; `io/lottie-export.test.ts`: `a gallery ring exported to Lottie comes back as one path with its
hole`, `a gallery ring keeps its hole: each subpath,
filled even-odd`, `a nonzero square frame path round-trips as before`, `an imported frame whose hole starts after Z keeps
its hole`, `a plain path drawn after Z exports every vertex as before`; `agent/shape-ops.test.ts`: `addShape adds a parametric shape`,
    `update changes a shape's size and adjustments`, `a shape size beyond MAX_SHAPE_SIZE is
refused`; `agent/surface.test.ts`: `the gallery loads for a drawing or a batch with shapes, never
for one without`, `a Stop while the shape gallery loads adds nothing`; `store/move.test.ts`: `a
layer named after an inherited key with no patch of its own stays as it is`;
    `shapes/lazy.test.ts`: `the gallery
loads on the flyout's first open, not with the editor`, `the agent loads the gallery only
for a batch or a guide that needs it`.
- **Standard commands** (Edit menu, the shortcuts the other editors use, all listed in the
  Keyboard Shortcuts list): Undo (Ctrl/Cmd+Z), Redo (Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y), Cut
  (Ctrl/Cmd+X), Copy, Paste, Duplicate, Delete, Select All (Ctrl/Cmd+A: every visible,
  unlocked top-level layer, never the page's text; the Node tool keeps Ctrl/Cmd+A for
  anchors), Group, Ungroup, and the stacking order: Bring Forward (Ctrl/Cmd+]), Send
  Backward (Ctrl/Cmd+[), Bring to Front (Ctrl/Cmd+Shift+]), Send to Back (Ctrl/Cmd+Shift+[),
  each within the layer's own group. The arrow keys move the selected unlocked layers by 1
  unit, with Shift by 10; each press is one undo step.
  Cut and copied layers paste into any drawing open in the app, also after the one they came
  from closed (`store/clipboard.ts` keeps them in `sharedCopy`, as Design keeps its elements:
  editors/design-editing.md, Copied elements and the clipboard), without bones and keyframes. A
  copy whose data has a million characters or more is not kept once the last tab closes. The
  kept `<defs>` the layers use (a pattern, a gradient the model cannot hold, a symbol, a clip
  path…) come with them, and with an inserted asset (`store/brought-content.ts`): those the drawing
  has already are not added again, and all of them get new ids when one id is used there for
  something else. What names an id (`href`, `url(…)`, a SMIL `begin`…) is known in one place,
  `io/render-ids.ts`. A layer that is not among them but is named (by a `<use>`, say) comes as such
  a definition too, as the saved file writes it, with the gradients, clips and markers it uses. The
  ids the layers themselves have, in their attributes and kept markup (`<switch>`, `<animate>`),
  are renamed with what names them where the drawing has them already. A prefix the layers' attributes
  use (`inkscape:label`) is declared on the drawing's root, or on the layer where the root has it
  for another namespace, so the saved file stays XML; an attribute of an unknown one goes. A layer whose group is not in the
  drawing goes on top of the root layers. The system clipboard gets the copy's id
  (`application/x-gladoffice-svg-layers`) through Design's own `markCopy`, and a paste takes the
  layers only while it holds that id or nothing; anything copied elsewhere since wins. Where the
  clipboard could not be marked, the layers paste. The menu's Paste follows Design's rule where
  it may not read the clipboard: it names the keys, and only the apps paste the layers. In the
  desktop app, which reads it for that click, Paste is on with nothing copied here
  (`MenuBar.svelte.test.ts`: `Paste waits for a copy made here, but in the desktop app, which may
read the clipboard`).
  Acceptance (`store/clipboard.test.ts`): `layers cut in a
drawing that is closed paste into another, 10 units further each time`, `a layer copied out
of a group pastes on top of a drawing without that group`, `a pattern fill pastes into another
drawing with what the pattern uses, once`, `a name the drawing uses for another definition is
changed on the pasted one`, `a paste into the drawing they came from adds none`, `a motion path and an animated paint
come along, renamed with what names them`, `a renamed animation is still the one the next waits
for`, `attributes of other programs bring their namespace, so the saved drawing opens again`;
  `a <use> brings the layer it shows, with that layer's own paint`;
  (`store/insert-asset.test.ts`) `two inserted assets whose kept markup has the same ids keep their
own`, `an asset brings the kept definitions its shapes use`, `a drawing
with an Inkscape file's layers inserted opens again`; E2E
  (`e2e/web/svg-clipboard.spec.ts`): `shapes copied, cut and pasted with the keys, also into
another drawing with their pattern`.
- **Snapping** (owner decision 4, below): while a move or a resize drags, the selection's
  left, centre and right snap to the left, centre and right of every other visible shape
  (locked ones too; not the moving shapes or their own parts) and of the artboard, and
  its top, middle and bottom the same way, within 6 screen pixels (6 / zoom units). A
  move snaps its box; a resize snaps the dragged edge (the handle's sides only). Each
  edge or centre that lines up is shown by a guide line across the shapes it lines up
  with (the artboard's full side for an artboard line), drawn over the canvas in the
  `--svg-snap` token colour, the same in both themes; the guides go when the drag ends.
  View › Snap turns it on and off: on by default, kept per tab for the session (a view
  option like Show bones, never saved in the file). Holding Ctrl (Cmd on a Mac)
  suspends snapping for as long as it is held, as in Design.
- **Move modifiers** (as in Design): Shift constrains a move to the axis it has moved
  most along (snapping then works on that axis only), also when the shape was already
  selected: a Shift-press on a selected shape starts the move, and only a Shift-click
  without a drag takes it out of the selection (on release). Alt held when a move starts
  duplicates the selection in place and moves the copies, leaving the originals; the
  duplicate and the move are one undo step, and an Alt-click without a drag copies
  nothing. Alt is the duplicate key and Ctrl/Cmd the snap-suspend key, so the two never
  clash. The "Artboard · 800 × 600" label above the artboard takes no pointer events,
  so a marquee can start on it.
- **Boolean operations** (owner decision 1, below): Union, Subtract, Intersect and Exclude,
  in the Edit menu (after Convert to Path) and as four icon buttons (Lucide
  `squares-unite`, `squares-subtract`, `squares-intersect`, `squares-exclude`) in Align &
  distribute, shown from two selected layers. They run the AI op's own `agent/boolean.ts`
  (loaded with its clipper on first use, never in the editor's first chunk) as one undo
  step (`store/boolean-actions.ts`). Rectangles, ellipses, polygons and paths take part;
  lines, groups, text, images and kept markup do not and stay as they are (one list,
  `model/boolean.ts`, which the menu and the AI op both read). The shapes
  are taken in layer order, the bottom-most first, which is the AI op's "first shape":
  Subtract takes every shape above it from the bottom-most one, and the result is one path
  with the bottom-most shape's style, bone and place in the layer order (in its group);
  the shapes used are removed with their keyframes, and the result alone is selected.
  With fewer than two such shapes the menu items and the buttons are disabled (the shared
  disabled look) and the buttons' tooltip says why; an empty result (Intersect of shapes
  that do not overlap) changes nothing and says so in a toast. No shortcuts: the other
  editors have none.
- **Place image** (owner decision 3, below): File › Place image… (the first of the
  editor's own entries in the shared File menu, before Import Lottie…), a picture file
  dropped on the canvas, and a picture pasted with Ctrl/Cmd+V each add an image node
  (`createImage`, `store/place-image.ts`). PNG, JPEG, WebP, GIF and SVG are accepted; an
  SVG is placed as a picture, not as editable shapes. The picture is kept in the node as
  a `data:` URL, so the document stays one self-contained file and saves and opens
  unchanged. It takes its natural size, scaled down (aspect kept) to fit the artboard; a
  picture without a natural size (an SVG with no width or height) gets 300 × 150. It is
  centred on the drop point, or on the artboard for the menu and paste, goes on top of
  the root layers as one undo step, and is selected. The canvas is a file drop zone
  (shell.md, File drop zones): any other file dropped on it opens in the shell as
  before. Paste takes the picture the system clipboard holds, unless shapes
  copied in the app are the newer copy (Standard commands, above).
  A file that cannot be read shows "Unable to place that picture." Acceptance
  (`store/place-image.test.ts`):
  - `a placed picture is a data URL image node fitted into the artboard`
  - `a placed picture centres on the drop point and is one undo step`
  - `a placed picture saves and opens unchanged`
  - `File › Place image adds the picked picture`
  - `a picture dropped on the canvas is placed at the drop point`
  - `Ctrl+V pastes a picture when no shapes are copied`
  - `a picture copied elsewhere after shapes pastes as the picture, also in another drawing`
  - `shapes paste where the clipboard could not be marked, and in an app that may not read it from the menu`
  - `Edit › Paste names the keys where the clipboard may not be read, and pastes no older shapes`
  - `a picture that cannot be read shows a toast`
- **Context menu:** a right-click on a layer row or on a shape on the canvas opens the same
  menu (Duplicate, Delete, Group, Ungroup, Make artboards, the four stacking commands, the bone entries); a
  shape is selected first unless it is already part of the selection. The menu stays inside
  the window. An entry pressed gives the focus back to the canvas, so Ctrl/Cmd+Z right after it
  (or after Trace image's dialog, which it opened) undoes it. Acceptance (`mount.test.ts`):
  `after an entry of the right-click menu the keys are still the drawing’s`.
- **Align** with two or more layers aligns them to each other; with one layer it aligns it
  to the artboard. Distribute horizontally and vertically show beside Align with two or
  more layers and act from three; with two they are disabled.
- **Navigation:** the wheel pans the canvas (Shift + wheel sideways), Ctrl/Cmd + wheel (and
  a trackpad pinch, which arrives as Ctrl + wheel) zooms at the pointer, as in the design
  editor.
- <a id="zoom"></a>**Zoom** (owner request, 2026-11-20): the zoom runs from 10 % to 800 %.
  - **Keys**, the shared `editorZoomKey` (`@gladoffice/ui/zoom-keys`, editors.md, Zoom
    keys, loaded with the zoom group), wherever focus is in the editor or on nothing,
    except in a field and a modal dialog, and read on the window's way down so no control
    keeps them: Ctrl/Cmd+=
    (or +) and Ctrl/Cmd+− zoom in and out by 125 %, Ctrl/Cmd+0 is Fit width & height,
    Ctrl/Cmd+Alt+0 Fit width and Ctrl/Cmd+Alt+1 100 % (Ctrl/Cmd+1 too, as before). They
    match the key codes too (`Equal`, `Minus`, `NumpadAdd`, `NumpadSubtract`, `Digit0`,
    `Numpad0`, `Digit1`), so any layout works, and keep the browser from zooming the page.
  - **The zoom group** at the canvas's bottom right, in place of the old −/percent/+/Fit
    widget (no status bar): the shared `@gladoffice/ui/svelte/ZoomGroup.svelte`, as in the
    design editor: Zoom out, the slider (10 % at the left end, 100 % at the centre tick,
    800 % at the right), Zoom in, the editable percentage (clamped to 10–800 %), **Fit
    width** and **Fit width & height**, with the fits' keys in their tooltips. Below 640 px
    the slider is hidden. The group (and with it the keys) loads after the editor's first
    open, so the first open does not grow (quality.md, Budgets).
  - **Hand and Zoom** (owner decision, 2026-11-23, item 8) are in the zoom group, not the
    tool rail: the shared view tools (`@gladoffice/ui/svelte/ViewTools.svelte`, editors.md,
    View tools) between the Keyboard shortcuts button and Zoom out. Hand pans with a drag,
    as before; **Zoom** is a tool now: a click on the canvas zooms in one 125 % step about
    the pointer, Alt-click zooms out, and the Zoom button's menu (a press held 350 ms, a
    right-click or ArrowDown) sets its mode, Zoom in or Zoom out (Zoom out swaps the two,
    and the button shows the zoom-out icon). Its key is **Z** (free: Ctrl/Cmd+Z stays
    Undo); H chooses Hand, Space-drag and a middle drag still pan. The shortcuts list has a
    Zoom tool row. The tool rail has no groups; its one flyout is Basic shapes (Editing and animation).
  - **The fits** mean what they mean in the design editor: Fit width & height puts the
    whole artboard inside the canvas, Fit width fills the canvas's width with the
    artboard's width (a taller artboard then starts at the top, where a fitted one would),
    both at most 200 %. Both fit in the canvas above the floating zoom controls (their
    measured height and their 14 px offset from the bottom are left out), so a fitted
    artboard never sits under them, and keep a 24 px margin on every side of that area, the
    image editor's fit margin (owner request, 2026-12-05; it was 56 px across and 97 px
    down); a canvas smaller than 240 px along an axis keeps a tenth of its size instead,
    so the drawing keeps most of a small canvas. A new file, an opened file, a new artboard
    size, another drawing in the open canvas (**Open the markup instead**, a Lottie import)
    and a mode change come up with **Fit width & height** (owner request, 2026-12-05; it was
    the whole artboard capped at 100 %). A view still fitted (nothing zoomed or panned it
    since) fits again in the same way as the canvas resizes, as in the design editor (the
    inspector opening on a phone); a zoom by hand stays. Tests (`CanvasStage.fit.test.ts`):
    `a fitted artboard fits again as the canvas resizes; a zoom by hand stays`, `Open the
markup instead fits the drawing it opens`, `a fitted artboard keeps clear of the zoom
controls`, `a small canvas shrinks the margin to a tenth of its size`, `a new or opened
artboard comes up with fit width & height and a 24 px margin`, `a mode change fits the
artboard into the view`.
  - **Scrollbars** (owner request, 2026-11-24): while the artboard is not wholly in view,
    a horizontal and a vertical scrollbar over the canvas show and pan it, the scrollable
    area the artboard with a 56 px margin (the shared `CanvasScrollbars`, editors.md,
    Canvas scrollbars); they stay clear of the zoom group, which floats 14 px from the edges.
- **New documents** are white (`background` `#ffffff`). **Add stroke** gives a dark
  neutral stroke (`#171a21`, 2 px), never the fill's blue, so the click shows.
- **Artboard settings** (owner decision, 2026-11-12): with nothing selected, Properties
  shows an **Artboard** section in place of "No selection": Width, Height and Background
  (the colour picker with None and Solid only; None is transparent). Each change is one
  undoable project command; typing in a field merges into one step. The canvas paints the
  background, a checkerboard for None. Every export and the export preview agree with
  it: the saved file, static and animated SVG write a background `<rect>` first
  (`data-artboard-background`, which the importer reads back as the background, not as
  a layer); PNG, frame sequence and video use it as the "Project color"; Lottie writes a
  solid layer at the bottom. None writes nothing (transparent; video stays white).
- **Empty canvas** (owner decision, 2026-12-03): a new drawing shows no hint or card on the canvas.
- **Properties layout:** the Transform section is two equal columns, X and Y, then W and
  H, then Rotation on a row of its own; Skew, Scale X, Scale Y and Anchor are in a
  collapsed **More** group. Labels are full words (Rotation, Skew, Scale X, Scale Y),
  never symbols or cut words. In every section a field with a word for its label is a row of its
  own (a shadow's, a stroke's, a rectangle's and an ellipse's too): two beside each other left no
  room for the label and the number in most languages.
- **Several layers selected:** in the Layers list a Shift-click or a Ctrl- or ⌘-click adds a
  layer to the selection or takes it out. An edit changes the one value edited on each layer and
  keeps each layer's others: a shadow field leaves the other shadow fields, a stroke width,
  dash, cap or join changes only the layers with a stroke (leaving Dash without typing
  sends nothing: `PropertiesPanel.multi.test.ts`, `tabbing out of Dash edits nothing`), and Add shadow or Add stroke
  leaves a layer that has one. A stroke paint the importer keeps as written (`url(…)`,
  `context-stroke`) stays in the layer's kept attributes, as a kept fill does, and exports
  as it came; the panel shows the paint read-only: Mixed, with only None and Solid, which
  replace it (Remove stroke too: the paint and every `stroke-*` attribute kept with it go,
  so a kept `stroke-opacity="0"` never hides the new stroke; Solid keeps the stroke's
  width, cap, join and dash). Its width, cap, join and dash are the model's stroke and are
  edited as any stroke's (Kept paints). The fill or stroke picker of
  several layers offers only None and Solid, and the colour and alpha of a solid paint they
  share; Solid starts from the paint's own colour and alpha (a gradient's first stop). A
  shared gradient is shown, not edited (its angle and centre are one layer's box):
  gradients are edited one layer at a time, and a gradient without stops not at all.
  Different paints (two gradients differing only in a stop included) show Mixed, with
  nothing to edit but None and Solid. A gradient stop's colour reads its own alpha
  (`rgba()`, `#rrggbbaa`) with its opacity, and a new colour keeps it. Every number field
  of Properties and the colour picker is one component (`NumberInput`): typing changes
  nothing in the document; leaving the field or Enter sends only a typed number as one undo step (with a tidy-up such as leaving out an `ry` equal to `rx` in the same step), and empty
  or invalid text sends nothing and shows the value again. What is typed is for the document
  and the selection as they are: any change to either before the field is left (an AI
  edit, an undo or redo, another file, a layer or bone selected by a shortcut or the AI)
  drops the text, and the field shows the value again (the store's `revision` counts
  every change of the project, undo then redo included; the field also keeps the revision
  and the selection its typing started at, so a leave that comes before the reset, as Chromium blurs a field
  its panel removes on a redo or a new selection, sends nothing). Closing the colour popover leaves a field focused in
  the popover first (Firefox removes a focused field with no blur; the swatch keeps its
  focus). Ctrl or Cmd+S in a field of the editor leaves the field and asks for the save
  itself, so the shell saves what was typed (a number, a bone's new name) and the tab ends
  clean, and no field that keeps its keys can swallow it; a key an input method composes
  stays the composition's, and nothing saves on it. Text typed and not yet sent is not part of the
  document: a tab closed or a document read some other way (an AI's save, a recovery
  copy) leaves it out, as before. A path's outline is measured
  once per path data and kept by that data (its convex hull; least recently used first
  out; each entry costs its measured points, at least one, plus an eighth of its data's
  length, two million together, and one costing more than that is measured each time,
  never kept; emptied when a document opens), so a colour drag or a move measures no
  outline again, and a reshape's passing outlines age out.
  Acceptance (`PropertiesPanel.multi.test.ts`, `ShapeSection.test.ts`,
  `model/geometry-cache.svelte.test.ts`, `io/svg-import.test.ts`, `mount.test.ts`,
  `ColorPicker.svelte.test.ts`, `BoneSection.test.ts`, `hooks/bones-shortcuts.test.ts`, `hooks/tools-and-keys.test.ts`,
  `apps/web/tests/components/svg-save-draft.test.ts`): `one shadow field changes only
that field on each layer`, `adding a shadow leaves a layer that has one alone`,
  `different paints offer no gradient edit, and a solid colour replaces them all`, `a
gradient shared by several layers is shown, not edited`, `two gradients differing only in
stops are Mixed, with nothing but None and Solid`, `a kept pattern stroke is read-only:
only None or Solid, which replace it whole`, `a kept url() stroke exports its paint as
written and its parts from the model`, `a kept stroke paint's width is edited in Properties
and keeps the paint`, `Solid from a shared gradient starts from its
first stop's colour and alpha`, `a solid paint shared by several layers keeps its colour
controls`, `a stop's rgba() alpha is the picker's alpha, and a new colour keeps it`, `a
gradient without stops reads and turns Solid without failing`, `Enter ends a gradient
angle's undo step, as in every number field`, `a stroke edit never gives an unstroked layer
a stroke`, `adding a stroke leaves a layer that has one alone`, `typing Radius X digit by
digit keeps a differing Radius Y`, `an empty or invalid field left sends nothing and shows
the value again`, `Enter ends an undo step: the next typing in the field is one of its
own`, `a paint-only edit does not measure a path again`, `a recently used outline outlives
older ones`, `an outline without points still counts against the budget`, `4,097 paths
measured twice in turn are measured once`, `moving a path does not measure it again`,
  `opening a document empties the outlines`, `Solid or None on a kept stroke drops the
stroke parts kept with it`, `a number typed and not left is sent when a click outside
closes the popover`, `typed text is dropped once another layer is selected without leaving the field`,
  `typed text is dropped once the document has changed some other way`, `typed text is dropped
by an undo and redo, though they bring the document back`, `typed text is dropped once
another bone is selected without leaving the field`, `Ctrl+S with a typed number not yet
left saves that number`, `Ctrl+S in an SVG number field saves the typed number and leaves
the tab clean`, `a field left as a redo removes it sends nothing`, `a field left as a new selection removes
it sends nothing`, `saves nothing while an input method composes in a layer rename`, `a
recovery capture holds a committed edit and leaves out a pending one`, `Ctrl+S in a bone rename
keeps the new name and saves`, `closing the popover from its swatch keeps the focus on the
swatch`, `a save asked for in code leaves a number typed and not left out, and it still
counts`, `an outline larger than the whole budget
leaves the others kept`.
- **Colour picker:** the popover stays inside the window and the panel: it opens below its
  swatch, above it when there is more room there, and scrolls inside itself when neither
  side has room. It draws above the later sections of the panel. Escape closes the
  picker only (the selection stays) and returns focus to its swatch. Its square, hue and alpha
  bars and hex field are the suite's picker core (@gladoffice/ui `HsvPicker` and `HexField`,
  architecture.md, Colour picker core), loaded on the first opening, not with the editor;
  the popover is placed again once they are in (`the colour controls load on the first
opening`).
- **Menus:** Edit and View close on Escape (focus back on the menu's button, the
  selection kept); while one is open, pointing at another opens that one.
- **Layers:** renaming a layer (double-click) selects the old name, so typing replaces it.
  The panel makes only the rows in view and a few around them, as the artboard's does
  (`visibleWindow`, `@gladoffice/ui/in-view`), besides the row with the focus, the one on
  each side of it (`besideFocus`, so that Tab goes on to the next layer) and the one being
  dragged: the 30,000 rows of a large drawing held the page for 20 s (`a long layer list makes
only the rows in view, and keeps the one with the focus or the drag`).
- **Text:** a double-click on a text layer with the Select tool edits it in place: an input
  over the text on the canvas, its words selected. The text is found under the pointer
  through the selection's handles, which cover a small text once the first click selects it. Enter or a click elsewhere keeps the
  change as one undo step; Escape, or an empty input, keeps the old text. Properties › Text
  holds Content, **Font** (a button with the family's name that opens the suite's shared
  font picker, fonts.md: On this device, GladOffice fonts, then the document's other
  fonts, loaded on first open; it opens below the button, or above it when there is more
  room there, as the colour popover; a GladOffice font is loaded from the font base for the
  canvas when it is picked and when a document that names it opens), Size, **Weight**
  (Regular 400 or Bold 700; another weight, from an imported file, shows as its number
  until changed) and **Alignment** (Left, Center, Right, for `text-anchor` start, middle
  and end) as a labelled segmented control.
  **The editing box draws the text where the drawing shows it** (owner report,
  2026-12-05): every letter shown while a text is edited lies within 1 CSS px of where the
  canvas drew it, at any zoom, so nothing moves when editing starts or ends. Over a drawn
  text the canvas itself draws what is typed, live (the layer drawn with the box's value,
  the model unchanged until the edit is kept), and the box is clear: it gives the caret,
  the selection and its frame. The box's own letters, which a press and a drag inside it are
  read from, are laid out to fall on the drawn ones within 2 CSS px (the browser may hint
  HTML letters a pixel apart from SVG ones). The caret and the selection are drawn by the box
  itself, where the drawing says each letter is (`getStartPositionOfChar`), so they are right
  too where the input lays its letters out otherwise: spaces the drawing makes one, letters
  spaced out to a `textLength`, a line squeezed to one, a letter under a pixel wide at a small
  zoom. After spaces the drawing leaves out, the caret waits at the last drawn letter. A press
  in such a text can land a letter off, the caret then shows where. A text with right-to-left
  letters keeps the input's own caret (WebKit gives their places mirrored), as an emptied one
  does. A font that arrives while the box is open has the run measured again. The box takes the drawn text's font as the canvas resolved it
  (family, weight, style, stretch, kerning, features, letter and word spacing, an imported
  file's attributes and its groups' included; each property set on its own, never as style
  text) at its size on the screen, its direction (a right-to-left text's box is
  right-to-left) and its white space (collapsed, as SVG draws it, unless the text has
  `xml:space="preserve"` or `white-space: pre`), and its turn, skew and uneven scale (the
  text's own transform, its groups', the zoom) as a CSS transform about the text's anchor.
  Over a drawn text the box spans the drawn run (its anchor, direction, `dx` and
  `textLength` included): its line is the run's height (the font's ascent and descent
  around the baseline as the drawing sets it, a `dominant-baseline` or `baseline-shift`
  included), so CSS puts the baseline where the drawing has it, and its left edge and
  width are the run's, measured again whenever the drawing changes (a keystroke, a style).
  Where the letters' places span the set length, the run is theirs: Chromium's `getBBox` gives
  a short stretched text too wide at a small zoom (80 as 177 at 10 %), its drawing does not. A text
  with a set length (`textLength`) has the box's letters scaled across to the run, by their
  laid-out width to the fraction of a pixel (a whole-pixel width, scaled with them, moves the
  last letter by pixels). Known limit (Windows Chromium, CI 2026-12-21): the box's letters of
  a text stretched by `textLength` keep their edges' rendering at their own size, so the CSS
  stretch widens the first letter's anti-aliased edge with it (`AB` stretched 5.35 times:
  5–6 px at the left edge, the same at 51, 100 and 195 % zoom, so not a placement error); the
  letter boundaries, where the caret and the selection go, stay within 2 CSS px, and what
  the screen shows is the canvas's drawing, within 1 px. The test allows that edge 6 px there.
  This reading comes from the CI runner's screenshots; it is not yet confirmed on a real
  Windows machine (TODO.md). Firefox on macOS gives a text's box 2 px more before its first
  letter and after its last (CI, 2026-12-31); the run is measured without them (`a browser that
gives the run more room at both ends has the box on the letters`).
  The box follows its layer as drawn while it is open: animated, it is placed again on each
  frame while playing or seeking. The edited layer's
  selection handles are hidden while its box is open, so they cover no letter; a press
  inside the box places the caret and keeps it open. Its frame is an outline, so it moves
  no letter; its input reaches an em past its end and a quarter em above and below (its
  line as much taller), so it never clips or scrolls a letter. A new text (the Text tool)
  has no drawing yet: the box shows its letters itself, as wide as its text plus 2 px for
  the caret, shifted by the anchor's share (none, half, all), so a centred or end-anchored
  text grows about its anchor; its line is 1.25 em with the baseline where CSS sets it,
  half the leading plus the font's ascent (the Image editor's rule, image-editor.md,
  Tools › Text; the shared `@gladoffice/ui/css-baseline`), starting at the click.
  **Keeping the edit:** Enter or a press outside keeps it, Escape drops it; while an input
  method composes, Enter and Escape belong to it and leave the box open. A box left
  untouched keeps nothing, so an undo while it is open stays undone. Any change to the
  layer from outside while it is open (undo, redo, an agent; the layer replaced, even by
  one with the same id and text, moved, restyled, hidden, locked or deleted, or a parent
  hidden or locked; another document) ends the edit without keeping it, and a draft kept
  in that moment goes nowhere; the box closes and the canvas takes the focus. One line only.
  CDATA contributes ordinary text. Only plain, attribute-free `<tspan>`s without child
  elements are joined into the editable line. A span with attributes or child elements,
  a link or a text path keeps the whole text as imported markup, outside in-place editing
  (`io/svg-save-keeps.test.ts` › `adding a rectangle keeps imported text in the saved drawing`).
- **A new gradient** (Gradient chosen in the picker) runs across the shape's own box from its
  left side to its right one, at any width and under any transform (from top to bottom where
  the box has no width, an upright line). Tests: `a new gradient runs across the shape's own
box`, `Gradient on a turned and scaled shape starts at one side of it and ends at the other`.
- **Gradient direction:** the gradient editor has an **Angle** field (degrees, 0 runs left
  to right, 90 top to bottom) and presets every 45°, in place of From and To numbers. An
  angle sets the gradient's line (`from`, `to`, the model is unchanged) through the
  centre of the shape's own box, as long as the box's extent in that direction; without
  a box (the artboard background) it turns the current line about its middle.
- **Gradient handles:** while the Fill picker of one selected layer is open and its fill is a
  gradient, the gradient's own points show on the canvas, over the layer's other handles: a
  linear gradient's start (`from`) and end (`to`) with the line between them, a radial one's
  centre and a point of its circle, which sets the radius, with the circle. They are shown
  only then, because the centre handle sits where a press moves the shape. They are points of
  the shape's own coordinates, so they turn and scale with it. A drag moves the point by the
  pointer's move (a press alone changes nothing), is one undo step and leaves the picker
  open; its Angle, Center and Radius fields follow. Escape, the focus then on the canvas,
  closes the picker and keeps the selection. The radius handle stays where it was let
  go, and a drag leaves at least 0.1 px of radius; the centre takes the highlight
  (`focal`) along. Hit targets are those of the other handles (24 px, 44 px with a coarse
  pointer), and a second finger starts nothing (Look). They are the picker's fields in another
  form, so the keyboard uses the fields, and the AI, CLI and MCP `setStyle`'s paint. Not in
  this version: the stops and the highlight on the canvas, the stroke's gradient, a snap of
  the angle. Tests (`components/CanvasStage/GradientHandles.test.ts`): `a linear gradient's
start and end are dragged on the canvas as one undo step`, `a radial gradient's centre and
radius are dragged on the canvas`, `the gradient handles follow a turned and scaled shape`,
  `the gradient handles show only while the Fill picker is open`, `Escape after a gradient handle's
drag closes the picker and keeps the selection`, `a colour undone while a gradient handle is held
stays undone`, `the gradient handles lie above the points of the Node tool`; E2E
  (`svg-handles.spec.ts`): `a gradient's end is dragged on the canvas and the picker stays
open`.
- **Gradient stops:** **+ Stop** adds a stop at 50 % in the current colour and selects it,
  so the Stop field and the colour controls then edit the new stop; **Remove** takes the
  selected stop away while more than two are left.
- **Radial gradients:** a paint can be a radial gradient: `center` and `radius` (px, more
  than 0) of the end circle and an optional `focal` point (the start, default the centre),
  in the shape's own coordinates like a linear gradient's `from` and `to`, with the same
  stops. Export writes `<radialGradient gradientUnits="userSpaceOnUse" cx cy r>`, with `fx`
  `fy` only when the focal point differs from the centre; the canvas draws the same. Import
  maps a plain `<radialGradient>` (userSpaceOnUse or objectBoundingBox; `cx`, `cy`, `r`
  default 50 %, `fx`, `fy` default to `cx`, `cy`; an objectBoundingBox radius is measured
  on the box's longer side, so an ellipse in a non-square box becomes a circle); one with
  `href`, `gradientTransform`, `spreadMethod`, `fr` or another attribute stays in the
  preserved definitions and the shape keeps its original `fill`, as before. A boolean
  result moves the centre and focal point like `from` and `to` and scales the radius. The
  Lottie export writes linear and radial gradients as Lottie gradients (`gf`, `gs`; the
  focal point as the highlight `h` and `a`), without a warning. The paint picker has a **Radial** button
  beside Gradient; Radial shows the stop ramp and stop controls of the linear gradient and
  **Center X**, **Center Y** and **Radius** (px, the shape's own coordinates) in place of
  Angle; switching to Radial centres it in the shape's box with half the box's longer side
  as radius, its stops from the current colour. AI ops: `setStyle` fill and stroke paint
  take `{"type":"radial","center":{x,y},"radius":n,"focal"?,"stops":[...]}`; a linear
  gradient may say `"type":"linear"` (the old form without `type` stays valid); `svg_read`
  shows a radial paint as `{type:"radial", center, radius, focal?, stops}`.
- **Source coordinates** (one rule for every paint and reference of an imported layer): a
  layer's own coordinates start at its shape's 0,0, so the import moves a `<rect>`'s,
  `<text>`'s or `<image>`'s `x` and `y`, a circle's or ellipse's centre and a `<line>`'s
  first end into the layer's transform.
  - What the model holds moves with the shape: a `userSpaceOnUse` gradient is stored in the
    layer's own coordinates.
  - What stays as written (a kept `url()` pattern, gradient, clip, mask or filter; a kept
    animation) is measured where the source put the shape. Such a layer keeps that point as
    its `origin`: the canvas and every export draw the shape at `origin` and its transform
    takes it back (`translate(-origin)` last), with its gradients and its filter region
    there too. An unmoved layer is so written with its source `x` and `y` and no transform; a
    move, turn or scale carries the reference along, as in a browser. A layer without a kept
    reference has no `origin`, but in a drawing with a script of its own every layer has one:
    the script sets `x`, `cx` or `rotate(40 100 20)` by the values the file had
    (`io/svg-source-space.test.ts`: `a drawing with a script is saved with the coordinates its
script reads`).
  - A path made from such a layer (Convert to Path) keeps the `origin` and its `x` and `y`; its
    `d` is written at that point. A boolean's result has none, and replacing the last kept
    reference (a new fill, say) drops it.
  - A size edit from the right or bottom side leaves the paint and the references in place. The
    top-left handle and a `<line>`'s first end move the layer's own 0,0, and they go with it.
  - A kept `<animateTransform>` that replaces the transform (no `additive="sum"`) gets
    `additive="sum"` where it is the only one in the drawing that animates the element, names no target
    (`href`) and the element has no transform: that is
    the same there, and it goes along when the layer is moved, turned or scaled. Limit: any other
    one that replaces plays where the source had it.
  - An `objectBoundingBox` gradient is mapped on the shape's box; a path's is its curve's own
    box, whatever way its `d` is written (relative, `H` and `V`, arcs, also with their flags
    unspaced, `a5 5 0 01-5 5`). A slanted linear one in a box that is not square gets the end point
    that paints the same, as its colours do not run at right angles to its line there.
  - Limit: the region of a filter the model takes over (a blur, a shadow) becomes the
    editor's own (svg-effects.md, Filters).
  - Acceptance (`io/svg-source-space.test.ts`, by pixels, each shape with each kind of
    reference and transform): `a kept animateTransform that replaces the transform goes along with
its layer`, `a diagonal gradient of the box keeps its angle`, `the canvas and the saved file draw it as the source does`,
    `moved, turned and scaled, its paint and references go along`, `a path made from it looks
the same`, `resized from its right and bottom sides, its paint and references stay`, `the
gradient spans the path itself`.
- **Clones** (`io/svg-import-clones.ts`, `io/svg-clones.test.ts`): a `<use>` stays as written, a
  kept layer, and shows the element with the id it names, on the canvas as in the file: there the
  element with the id carries its layer's transform.
  - A viewBox that does not start at 0 0 moves every layer at the root, by its transform. A clone
    of such a layer would show that move once more, so its `x` and `y` take it back, wherever the
    clone is (`a clone is where the source has it, whatever its viewBox`).
  - Where they cannot (a clip, mask or filter of the clone's own, which is measured from its `x`
    and `y`, an animation of these, or one in `em` or `ex`), the original is kept as it was
    written, a kept layer.
  - A clone's own fill or stroke shows where its original sets none. So in what a clone shows, a
    paint nothing sets, from the element up to the root, stays unset, as in the groups around it
    (`a black its group says stays when that group goes`): the model holds what the original
    shows (black, no stroke), and a kept attribute (`fill` or `stroke`: `inherit`) leaves it out
    of the file until the paint is edited, which drops it. A stroke that is said to be none is written there (`none`). A group's
    paint is on its canvas element too, as in the file, for a clone in it (`a clone has the paint
the source gives it`, `an unset fill the user sets reaches the original and its clones, as SVG
has it`).
  - An original stays as written, a kept layer, where a clone stands in another style than it
    does: another paint, stroke or font around it (`an unrelated edit keeps each use’s inherited
style`). Where both stand in the same style the original can be edited (`an original stays
editable where its clone stands in the same style`).
  - Limit: a clone's own gradient in user space starts at the original's `x` and `y`. A paint set on
    a group reaches the unset layers of a clone's original in it, which the model does not show.
  - Limit: the same move is not taken back in a `<textPath>` or `<mpath>` that names a path at the
    root, nor for a root with a `transform`.
- **Kept paints:** a fill or stroke the model cannot hold (a pattern, an unmapped gradient,
  `context-stroke`, `currentColor`) on the element itself stays verbatim in the layer's kept
  attributes, and the model's paint is none. A layer's own kept stroke paint is a normal
  stroke whose paint string is kept: the model has a stroke with paint none, and its width,
  cap, join, dash and dash offset are read, shown in Properties, edited (Properties,
  `setStyle`) and written exactly as any stroke's; the export and the canvas use the kept
  paint string as the stroke value. Such a layer draws no editor marker (its colour is
  unknown); its markers stay as they were, one of this editor's too, as kept attributes
  (`io/svg-markers.test.ts`: `an arrowhead of this editor on a currentColor line stays as it was
written`). A new marker, gradient, filter or clip id never
  takes an id a kept definition has. A gradient, filter, clip or marker the model took over also
  stays a kept definition while a mask, a pattern, other kept markup or the kept stylesheet
  names it (`io/svg-save-keeps.test.ts`: `a Save leaves no reference without its definition`).
  - **Edits:** an edit of other things, or of the width, cap, join or dash, keeps the kept
    paint. Another paint (None in the stroke picker too) drops it, as does Remove stroke or
    `setStyle` `stroke: "none"`; the model's stroke is then written as for any stroke.
  - **Width units** (every stroke): a `stroke-width` in a physical or font unit (`2mm`,
    `0.75pt`; `em` and `ex` of the layer's font size) is converted to user units, a percentage is of the viewport's normalised
    diagonal (`sqrt((w² + h²) / 2)`), as SVG resolves them; a value that is no CSS length
    (`4foo`) is ignored with a warning, the inherited width kept (`io/svg-stroke-import.test.ts`:
    `a width in mm or pt is converted to user units`, `a percentage width is resolved
against the viewport`).
  - **Shape lengths:** a `<rect>`'s and an `<image>`'s `x`, `y`, `width` and `height`, a
    `<circle>`'s or `<ellipse>`'s `cx`, `cy`, `r`, `rx`, `ry` and a `<line>`'s ends are read
    the same way: a percentage of the viewport's width (x lengths), height (y lengths) or
    normalised diagonal (`r`), so a `width="100%"` background stays full size
    (`io/svg-import.test.ts` › `a shape sized in percent keeps the viewport's size`).
    A `<text>` without a `font-family`, its own or inherited, draws in the browser's default,
    `serif`, and is saved without one until it gets a font (`io/svg-save-keeps.test.ts` › `a text without a font keeps
none until it gets one`). A `<text>`'s `x` and `y` too (`em` of its own size; of a list, the first). A
    `font-size` in `%`, `em` or `ex` is of the parent's size, in `pt` and the like it is
    converted, and an `opacity` or `stop-opacity` may be a percentage
    (`io/svg-import.test.ts` › `text sizes and places read their units`, `an opacity in percent
is read as one`).
  - **Cascade** (every property the importer reads): presentation attribute < stylesheet
    rule < inline `style` < stylesheet `!important` < inline `!important`; in one block
    comments are dropped and of duplicates the last wins unless an earlier one is
    `!important`. A paint keeps a `var()` as written: a kept paint the browser resolves
    live, so a theme, a `:root` palette or a hover rule still works in the saved file; an
    inherited one is not copied onto a layer that sets custom properties itself (a `var()`
    computes where it is declared). A `var()` in a width, dash or offset is not resolved:
    the model holds numbers, so the inherited value is used, with a warning
    (`io/svg-stroke-import.test.ts`: `the stroke cascade follows CSS`).
  - **Inheritance:** the importer resolves every paint per layer, as it does for a
    modelled paint: a layer (a group too) keeps the fill or stroke it inherits from a group
    or the root, when the model cannot hold it, as its own kept attribute, with its stroke
    parts as above. A layer therefore never depends on its group for a paint, so Group,
    Ungroup, moves and Copy need nothing more, and a boolean on a layer that inherited a
    kept paint is refused as for its own (Basic shapes). `color` is not copied: a
    `currentColor` paint follows the colour where the layer is, as CSS means it (a hover
    rule on a group keeps working). Saved files repeat the inherited paint on each layer; a
    browser draws them the same (`io/svg-kept-stroke.test.ts`: `a child inheriting a kept
stroke gets no stroke="none"`, `a layer leaving its group takes the kept paint it
inherited`; `agent/boolean.test.ts`: `a boolean on a layer inheriting a kept paint is
refused as for its own`).
  - Limit: stroke parts a group sets without a stroke paint are resolved onto its modelled
    layers, which draw as in the source; kept markup inside the group (a `<text>` with
    positioned `<tspan>`s, a `<use>`) loses them. Writing them on the `<g>` instead makes
    the layers below write resets (`stroke="none"`, `stroke-dasharray="none"`) that block a
    `<use>`'s stroke and an inherited dash animation (Codex r1–r2 of fix/svg-stroke). A
    `rem` width is of 16 px whatever the root's font size, an `em` one of the font size as
    the importer reads it (a named size such as `larger` is ignored with a warning), and an inline
    custom property loses its `!important` on save (Codex r2–r3).
  - Acceptance (`io/svg-kept-stroke.test.ts`): `an unedited save writes the stroke parts as
for a black stroke`, `an edit of other things keeps the kept paint and the parts`, `an edit
of one part keeps the kept paint and the other parts`, `a new paint, None or no stroke
drops the kept paint as for any stroke`, `a kept stroke paint draws no editor marker, as
before`, `copy, paste, a keyed width, undo and redo keep the paint and the width`;
    `io/svg-markers.test.ts`: `a new marker takes no id a kept definition has`.
- **Path points:** the Node tool's rail icon is Lucide `spline-pointer` (an arrow on a
  curve), so it is not mistaken for the Pen. In Properties › Path the point type is a
  labelled segmented control: Corner, Smooth, Symmetric.
- **Shortcut labels:** menus and the Keyboard Shortcuts list show the system's keys through
  the shared formatter (quality.md, Shortcut display): Ctrl+Shift+Z on Windows and Linux,
  ⇧⌘Z on macOS, never "Ctrl/Cmd"; the dictionaries write them in Mac notation (`⇧⌘Z`,
  `⌥-drag`). The dialog lists the shortcuts in groups: Tools, Edit, View, Timeline, Path;
  Edit includes the move modifiers (Shift+drag constrains a move, Alt+drag duplicates,
  Ctrl+drag, ⌘-drag on a Mac, moves without snapping). Ctrl+wheel (⌘-wheel) zooms the
  canvas and the timeline.
  View shows Shift+A once, on the mode it would switch to.
- **Keyboard Shortcuts list** (owner request, 2026-11-20): the shared button and list
  (editors.md, Keyboard shortcuts button). The button is the zoom bar's first control, the
  last before Zoom out; `?` opens the list too. The Help menu, which held only this list,
  is gone. Test (`hooks/edit-commands.test.ts`): `the shortcuts button, File › Export and
the mode switch open what they name`.
- **Drawing tools:** while a shape, text or pen tool is active, a hint at the bottom of the
  canvas says how to use it. On a phone it sits above the zoom controls. The pen draws a line from the last point to the
  pointer between clicks; while its draft has points, Ctrl/Cmd+Z and Backspace remove the
  last point instead of undoing the document.
- **No Polygon tool** (owner decision, 2026-12-04): the tool rail has no Polygon tool and G
  chooses no tool. Polygon layers stay: they import, export, edit and draw as before, and
  the AI op `addPolygon` still adds one.
- **Pen** (owner decision, 2026-12-04): a click places a corner, a drag a curve point. A
  click on the first point closes the shape (a filled closed path), and so does a
  double-click once two or more points are placed: it adds the point under it (once: the
  point of the double-click's second click goes, wherever it landed) and closes the shape.
  Only a double-click on the canvas itself counts; one on a control over it (the zoom
  group) leaves the draft as it is. Enter or Escape finishes an open path (a stroked line);
  an open path needs at least two points, so with fewer (none too) nothing is added and
  the tool goes back to Select. Tests (`hooks/tools-and-keys.test.ts`): `the Pen tool
finishes an open path with Enter and a closed one on its first point`, `a double-click with
the Pen adds its point and closes the shape`, `a double-click keeps one Pen point even when
its presses land apart`, `a double-click on the zoom controls leaves the Pen draft open`,
  `Enter or Escape with one Pen point adds nothing`, `Enter or Escape with no Pen point goes
back to Select`; `G chooses no tool and the rail has no Polygon`.
- **Rotate handle** (owner decision, 2026-12-04): hovering and dragging the rotate handle
  shows a rotate cursor, an open three-quarter circle with an arrowhead (a dark stroke in a
  white outline, readable on light and dark), as a CSS `url()` cursor that falls back to
  `grab` (the token `--svg-rotate-cursor`, `styles/theme.css`); a second pointer that takes
  over the gesture takes the cursor away. Ctrl (⌘ on a Mac) while rotating, or pressed
  before the release, turns in 15° steps, as in Inkscape. Tests
  (`hooks/tools-and-keys.test.ts`): `Ctrl while rotating turns in 15° steps`, `Ctrl pressed
just before the release still snaps the rotation`;
  (`components/CanvasStage/CanvasStage.test.ts`): `the rotate handle shows the rotate cursor`.
- Animated properties: position, rotation, scale, opacity, fill and stroke colour, stroke
  width, dash offset (line drawing) and the path itself (morph: the editor's own
  resampling interpolator). The editor's own sampler (`engine/`) drives the canvas and
  every export, so they show the same numbers. No GSAP, no Remotion, no animation library.
- **Export** (File › Export, through `context.exportFile`): static SVG at the playhead,
  animated SVG without the metadata, PNG, **PDF** (below), Lottie JSON, **dotLottie** (below); **Video** (MP4 or WebM), **Animated
  GIF** and **Frame sequence** (PNG frames in a ZIP) from the same sampler, encoded with
  the Design editor's encoder module (editors.md, Encoding: WebCodecs, MediaRecorder
  fallback, gifenc; loaded on export only; no new dependency; `io/video-export.ts`,
  `io/frames-export.ts`). Frames are painted and encoded on the page, yielding between
  frames; the dialog shows "Frame n of total" with Cancel, which saves nothing. Video
  frames have even pixel sizes and a white ground when no background is chosen; the frame
  sequence keeps the exact size and transparency. Lottie JSON opens as a new SVG document.
  The tabs run Static SVG, PNG, PDF, then the animated ones (Animated SVG, Optimized SVG, Lottie, dotLottie,
  Video, GIF, Frame sequence); the strip wraps to a second row where they do not fit in one,
  so every tab stays visible. Without animation the Video, GIF and Frame sequence tabs are disabled
  and say why ("Add animation to export video or GIF."). Options that do not apply to a
  tab are hidden, not disabled (Loop only for Animated SVG, starting as the document's
  Loop; Copy not for PNG, PDF, video, GIF and frames). The file name starts as the tab's name ("Untitled SVG" for a new drawing);
  the animated SVG adds "-animated", so it never replaces the static one, and it writes two
  keys at one time, a jump, 0.1 ms apart (CSS merges two keyframes at one percentage;
  `two keys at one time stay a jump in the animated SVG`): the key whose value the canvas shows
  at that time keeps it, the first of them, or at the track's end the last (`at the time of a jump
the animated SVG shows the value the canvas shows`). A frame export
  says "Preparing…" until its first frame. The preview frame is sandboxed with no script:
  nothing of the editor runs in it.
- **Export of a part** (Beta, 2026-12-31; `io/export-part.ts`, `io/drawn-bounds.ts`): on the
  still tabs (Static SVG, PNG, PDF, Optimized SVG) **Area** chooses the Whole drawing (what the
  dialog opens with), the **Selection** (only when something is selected) or **All artboards**
  (only when there are any; Artboards, below). A part is a still picture at the playhead, made
  as a drawing of its own that the same exporters write:
  - The picture is the box of what the layers draw, on whole pixels: a stroke by its width,
    joins and caps, markers, blur and shadow (three deviations), a kept filter's region, cut
    by clips and masks. A text counts by its glyphs' outlines, or by a generous estimate where
    no carried font draws it. The file's own markers count by their full size whichever way
    they turn, so an edge may stay empty; kept markup nobody could measure (a clone in the CLI,
    which has no layout) gives the whole drawing's size. Hidden layers do not count; a selection that draws nothing says
    so and cannot be saved.
  - The selected layers come with the groups round them (their transform, opacity and effects)
    and what clips or masks those groups; other layers stay out. A clipping shape or a mask
    chosen alone brings its group. Kept definitions (gradients, clips, symbols, filters) and
    the original of a clone come when a kept layer refers to them, stylesheets always; title,
    description and keywords stay out, author and licence come.
  - The background stays out of a selection; PNG follows its own Background choice.
  - The file is named after the one selected layer, else the document; a typed name stays.
  - Acceptance: `export-part.test.ts` (`the picture is the drawn box of the chosen layers, and
the rest stays out`, `a stroke counts by half its width, its miters by their tips and its
caps by their kind`, `what the layers refer to goes with them, and other definitions stay
out`), `ExportDialog.area.test.ts` (`the selection is written cropped, in every still
format`).
- **Artboards** (Beta, 2026-12-31; `model/artboards.ts`): one file holds many icons, each
  exported under its own name. An artboard is an ordinary rectangle layer without paint that
  carries `data-gladoffice-artboard=""`; its layer name is the artboard's. So moving,
  resizing, renaming, deleting, undo, copying and snapping are those of any layer, the format
  needs no new version, and an older GladOffice, a browser or another program shows the whole
  drawing as before. (Inkscape keeps its pages as `inkscape:page` in `sodipodi:namedview`,
  also outside the SVG standard; reading and writing those is not built.)
  - **Making one:** **Make artboards** in the layer menu puts one round each selected layer, of
    its size and with its name, in one undo step; or **Artboard** in Properties › Rectangle
    turns a drawn rectangle into one (its paint goes, or it would cover the icon) and back.
  - **On the canvas** each shows a dashed edge and its name; the name selects and drags it. Its
    contents stay where they are. The overlay is in `hooks/handles-kit.ts`, so it appears once
    the idle editor has fetched that chunk, and costs the first open nothing.
  - **Export:** All artboards writes a ZIP with a file for each in the tab's format, named
    after it (characters a file system refuses become "-", a second same name gets "-2").
    Each holds what meets the rectangle, cropped to it, with the drawing's background. A hidden
    artboard is left out; one selected alone exports itself; in a wider selection artboards
    draw nothing. A turned artboard exports its upright box.
  - **CLI and MCP:** Samples, (f). The agent's `addRect` takes `artboard: true`.
  - Acceptance: `hooks/artboards.test.ts` (`Make artboards puts one round each selected layer,
named as it, in one undo step`, `an artboard's name on the canvas selects it and drags it;
Delete removes it, undo returns it`), `all artboards go into a ZIP, each under its own name`,
    `an artboard comes back from the saved file, and the file draws nothing for it`.
- **APNG and animated WebP** (Beta, owner 2026-11-12):
  two tabs after GIF, **Animated PNG (APNG)** and **Animated WebP**, with the GIF's options
  (Scale, Background, Frames per second; disabled without animation, as GIF). The frames
  come from the same loop as GIF, Cancel and the progress line included; the browser encodes
  each frame (PNG or still WebP) and the artboard's animated picture sink
  (`@gladoffice/artboard/export/video/animated-image`, over the shared writer
  `@gladoffice/platform/animated-image`, Design's and Slides' own) puts them together, so no
  encoder is added. Unlike video and GIF they keep the exact size and transparency: None or
  a see-through ground stays transparent. They repeat as the drawing's Loop, as the GIF
  (play once: the APNG's `acTL` plays and the WebP's `ANIM` loop count are 1). The APNG is
  a `.png` named "-animated", so it never replaces the still PNG (`exportAs`, the CLI and the
  batch name it `<stem>.apng`, the conversion table's `ext`); the WebP tab, and its command
  in the editor's command search, show only where the canvas writes WebP (the artboard's
  `canEncodeWebpFrames`, as Design; not in Safari). `exportAs` offers them as `apng` and `animated-webp` (`webp` is the picture
  batch's still frame), with the GIF option group.
  **Memory:** unlike a video or GIF encoder, the writer holds every distinct encoded frame
  until the file is written, then writes the file once into one buffer of its size (no
  further copies; the editor hands those bytes to the save as they are). So an export has a
  budget: it stops as soon as its distinct frames pass 512 MB (artboard `MAX_FRAME_BYTES`;
  repeated frames cost nothing), and is refused before the first frame when its raw pixels
  (frames × width × height × 4 bytes) pass 16 GiB, which would need more than 32:1
  compression to fit, or a WebP side passes 16,383 px (WebP's limit). Both say "This
  animation is too large to save as an animated picture. Choose a smaller scale or fewer
  frames per second, or export a video." (`export.animated.tooLarge`) and save nothing; the
  CLI fails with the same reason. An APNG frame held longer than 65.5 s counts its delay in
  hundredths of a second. No frame is shorter than 20 ms: Chrome and Firefox play a frame of
  10 ms or less for 100 ms, so above 50 fps a frame holds on through the next ones (some are
  dropped) and the length stays the same (Design's animated pictures too).
  Acceptance (`io/video-export.test.ts`): `an APNG and an animated WebP have every frame,
the exact size, the transparency and the Loop`, `Cancel stops an APNG export and returns
nothing`, `an APNG or WebP too large to hold is refused with the dialog message, before its
first frame when surely so`; (`components/ExportDialog/ExportDialog.test.ts`) `APNG and animated WebP save
beside GIF with its options, transparency kept`, `a browser that writes no WebP frames is
not offered the WebP tab`, `an APNG or WebP too large to hold says so and saves nothing`; (`mount-export.test.ts`) `a headless APNG and animated WebP take
the GIF settings and are named as the conversion table says`; (`command-search.test.ts`) `a browser that writes no WebP frames has no Animated WebP command`; (`packages/artboard/src/export/video/animated-image.test.ts`)
  `an APNG or animated WebP asked to play once says so`, `above 50 fps frames hold for at least 20 ms, so browsers play them at their speed`, `an animated picture stops past its
frame budget, counting each distinct frame once`; (`packages/platform/tests/animated-image.test.ts`)
  `an APNG frame held past 65.5 s keeps its length in hundredths of a second`. E2E
  (`e2e/web/svg-export.spec.ts`): `the APNG and WebP tabs download animated
pictures that keep transparency`.
- **Optimized SVG** (owner decisions, 2026-11-24, Alpha; like Inkscape's "Optimized SVG"):
  a tab after Animated SVG that writes the drawing as the saved file's artwork (animated
  when it has tracks or attached parts, else static; the Text choice applies) run through
  **SVGO** 4.1.0 (MIT; `io/svg-optimize.ts`, its browser build `svgo/browser` loaded with
  `import()` only when the tab is chosen; its options panel `OptimizeOptions.svelte` loads
  the same way, with its strings as a set of their own, `src/i18n/optimize/`, so the
  editor's first open carries only the tab's name). The editor's model and editor-only attributes (`data-name`,
  `data-gladoffice-*`) are always left out; CSS `@keyframes`, SMIL, `<title>` and `<desc>`
  stay. It is an export, lossy for editing: reopening it gives a plain SVG without the
  timeline, bones or layer names, and the tab says so in one line ("A smaller plain SVG for
  the web: reopening it loses the timeline, bones and layer names."). Copy is offered;
  the file name adds "-optimized". Listed under Exports as `.svg (optimized)`.
  - **Options** (`io/svg-optimize-options.ts`, data only, shared with the CLI): Precision
    (SVGO `floatPrecision`, 0-8, default 3), Multipass (off) and Pretty print with Indent
    (off, 2) on the tab; under a collapsed **Advanced** section the plugins, grouped
    Document, Ids, Numbers and paths, Colours, Styles, Structure and Attributes, each a
    checkbox with a short label and an info tip saying what it does, plus Transform
    precision (`transformPrecision`, default 5). **Reset to defaults** sets them all back.
    The last choices are remembered per browser (`localStorage['gladoffice.svg.optimizeOptions']`
    through `@gladoffice/platform/local-pref`); a stored option that no longer exists is
    ignored.
  - **Defaults** are SVGO's own `preset-default`, except where it breaks the editor's files
    (checked by drawing every sample before and after at three moments in Chromium):
    `collapseGroups` off (it merges a bone's wrapper group into its part, so characters
    lose their pose); `removeHiddenElems` off (it removes a shape that starts at opacity 0
    and fades in by CSS or SMIL); `convertShapeToPath` off (a rect or circle whose `x`,
    `width` or `r` SMIL animates stops moving once it is a path); `inlineStyles` off (it
    changed the look of an Inkscape stylesheet in that check). `convertPathData` is
    skipped by itself for a drawing with a SMIL `d` animation written with `to` or `by`
    only (its start would no longer match). `cleanupIds` keeps every id a stylesheet,
    script, `url(#…)`, `href` or SMIL `begin` refers to (SVGO's own rule: it renames none
    when a `<style>` or `<script>` is present).
  - **Exposed, off by default** (SVGO's non-default plugins a user may want): Remove title
    (`removeTitle`), Remove width and height (`removeDimensions`), Remove viewBox
    (`removeViewBox`), Use href instead of xlink:href (`removeXlink`), Styles to attributes
    (`convertStyleToAttrs`), Round lists of values (`cleanupListOfValues`), One-stop
    gradients to colours (`convertOneStopGradients`).
  - **Fixed, not offered**: `removeScripts` off (a file's own script goes with every SVG
    export, Import safety), `removeStyleElement` off (the animations live there),
    `removeXMLNS` off (a standalone SVG needs it), `removeOffCanvasPaths` off (animations
    move shapes in from outside), `removeRasterImages`, `reusePaths`, `prefixIds`,
    `removeAttrs`, `removeElementsByAttr`, `removeAttributesBySelector`,
    `addAttributesToSVGElement` and `addClassesToSVGElement` off (they need values only a
    build tool knows).
  - **CLI/MCP**: `gladoffice svg export <file.svg> --format optimized --out <file.svg>
[--svgo <json|file>]`, where the JSON holds the same option names as the dialog
    (`{"floatPrecision": 2, "multipass": true, "plugins": {"removeTitle": true}}`; an
    unknown name is refused, naming it), and the MCP `convert` tool's `.svg` → `svg`
    route with `options.svgo`. Same code, same defaults. `--text embed|outline|names` (MCP
    `text`, the workspace's `document_export` option `text`) is the dialog's Text; without
    it, font names only (2026-12-09; conversions.md 10.7). With `embed` each text also names,
    after its font, the script fallbacks embedded for it.
  - Acceptance (`io/svg-optimize.test.ts`, `ExportDialog.optimize.test.ts`,
    `packages/cli/tests/svg-export.test.ts`, `e2e/web/svg-export.spec.ts`: `the Optimized SVG
keeps the bone animation playing and drops the editor model`): `the optimized SVG has no editor model or editor
attributes and keeps keyframes, SMIL, title and desc`, `a shape that fades in from opacity 0
is kept`, `a bone character keeps its wrapper groups`, `an animated rect keeps its
geometry attributes`, `the options are SVGO's defaults but for the documented ones`,
    `unknown options are refused, numbers are clamped`, `the tab loads SVGO only when chosen and
downloads the optimized file`, `the choices are
remembered and Reset to defaults restores them`, `svg export --format optimized writes the
same bytes as the dialog`.
- **PDF** (agent Alpha pack, 2026-11-18; audit V10): the drawing at the playhead (the
  static SVG's pose, Design mode in the setup pose) as **one vector PDF page the
  artboard's size in points** (1 px = 0.75 pt, 96 px to the inch, as the other editors'
  PDFs), written by `io/pdf-export.ts` (`exportPdf(project, { timeMs, setupPose, text })`)
  with the pdf-lib already in the suite, loaded with `import()` on Download. It needs no
  DOM, so the app and the CLI (`svg export --format pdf`, `convert --to pdf`) run the same
  writer and write the same bytes. Shapes and paths are PDF paths (arcs and quadratics as
  cubics, `fill-rule` kept), strokes keep width, cap, join, dash and offset (miter limit 4,
  SVG's), solid colours and their alpha, layer opacity (multiplied down the group tree),
  linear and radial gradients as PDF shadings (axial and radial, padded), the artboard
  background when it has one, and PNG and JPEG pictures (fitted as `xMidYMid meet`).
  PDF uses fixed root dimensions at 96 px per inch and fits the viewBox inside them.
  `fill-rule`, `clip-rule`, `fill-opacity`, `stroke-opacity` and `stroke-miterlimit` also come
  from the groups round a layer and the root. The result's `exact` is true when nothing was left
  out or simplified, a see-through group of several layers included (its opacity goes to each
  layer): Batch convert writes vectors only then (conversions.md 10.3).
  Text keeps its fill and stroke even in Helvetica. Text is drawn as outlines from the fonts the export carries (the Convert to outlines
  code); text no carried font draws is written in Helvetica, and characters Helvetica
  cannot write are left out. What a PDF page cannot hold is left out or simplified, and
  each kind is said once (a notice in the app, a result warning with code `pdf_export` in
  the CLI): `export.pdf.keptMarkup` (clip paths, masks, filters, blur, shadow, blend modes,
  markers and other kept SVG markup are left out), `export.pdf.textFont` (text in {fonts} is drawn in Helvetica; not said of
  Helvetica itself),
  `export.pdf.leftOut` (names the characters left out, once each, five at most, and is there
  only when a character that shows was: `names five characters at most, no invisible one, and
no font for text in Helvetica`),
  `export.pdf.pictures` (pictures other than PNG and JPEG are left out),
  `export.pdf.stopOpacity` (gradient stop transparency is drawn opaque). The PDF tab has
  the file name only (no scale or background: the page is the artboard and its ground);
  its preview is the static SVG at the playhead. Its File size is the real PDF's: the tab
  writes the PDF once when it opens (Preparing… until then) and Download saves those bytes.
  The notices are one toast above the open dialog (the shared toast, one notice per line;
  shell.md › One editor toast), so they can be read there.
  - Acceptance (`io/pdf-export.test.ts`): `PDF sizes the page from fixed SVG lengths and scales the viewBox`, `Helvetica keeps stroke alone and with fill`, `the page is the artboard in points`, `shapes
are vector paths with their fill and stroke`, `a linear and a radial gradient become
shadings`, `opacity and colour alpha become graphics states`, `the drawing is posed at
the playhead`, `text without a carried font is Helvetica with a notice`, `kept markup and
other pictures are left out with a notice`, `layers take fill rule, opacity and miter limit
from the groups round them`, `a page is exact only when nothing was left out or simplified`, `on
paper the drawing is fitted inside the margin, cut at its artboard`; (`ExportDialog.test.ts`) `the PDF tab saves a
PDF through the shell`, `the PDF tab shows the size of the PDF it saves`.
- **Sprite sheet** (owner decisions, 2026-11-19: Alpha adds no UI and no strings; the
  sheet tab, a frame-size control, pixel-art whole-pixel scaling and the CLI/MCP export are
  Beta). The **Frame sequence (ZIP)** also holds the same frames as one sheet for games,
  beside `frame-0001.png …`, named after the ZIP (`<name>.zip` → `<name>.png` and
  `<name>.json`; `<name>` is the file name's stem):
  - **Grid:** every cell the frame's exact size (the dialog's Scale), 2 px apart, no outer
    margin, no trimming, no packing; `ceil(√n)` columns while the sheet fits **4096 px** a
    side. More frames than fit become pages, each the same column count, the last page
    only as tall as its rows: `<name>-1.png` + `<name>-1.json`, `<name>-2.png` … (a cell
    larger than 4096 px gets a page of its own). Background as the frames (transparent by
    default).
  - **Atlas JSON:** the common JSON-hash atlas shape that game engines' loaders (Phaser,
    PixiJS) read: `frames` keyed `<name>-0001` … (the PNG files' numbering) with `frame`
    `{x, y, w, h}`, `rotated: false`, `trimmed: false`, `spriteSourceSize`, `sourceSize` and
    `duration` (ms, `round(1000 / fps)`); `animations: { <name>: [frame keys] }`; `meta`:
    `app: "GladOffice"`, `version: "1"`, `image`, `format: "RGBA8888"`, `size {w, h}`,
    `scale` (as a string), `fps`, `frameTags: [{ name, from, to, direction: "forward" }]`,
    `travel: { x }` (px per second at the sheet's scale; 0 when the drawing does not
    travel) and, on pages, `related_multi_packs` (the other pages' JSON files). A page's
    JSON names only its own frames (`from`/`to` count within the page). No third-party
    code; the UI names no engine or tool.
  - **In place:** a travelling motion (svg-asset-library.md, 10: `walk`, `run`) is drawn in
    place on the sheet only: each frame shifted as a whole by `−travel(t)`, the rig root's
    artboard `x` at `t` minus at 0 (`rootTravel`, `library/motion.ts`), so the IK feet stay
    on the legs and the root stays put; `meta.travel.x` is the drawn speed, so a game moves
    the sprite at the pace the feet give. Applies when the document comes from an asset
    with a standard rig and the root has an `x` track. The `frame-NNNN.png` files stay as
    drawn (they travel, as before).
  - Same chunk as the frame sequence (`io/frames-export.ts`); each sheet page is one canvas
    the frame PNGs are drawn into (`createImageBitmap`), encoded when full.
- **dotLottie** (owner decision, 2026-11-12; the SVG line owns Lottie): the `.lottie`
  container of the public dotLottie format, **version 1** layout, which both the current
  player (dotlottie-web and its runtime) and the older Lottie web players read (version 2
  moves the files to `a/` and `i/` and is read by the new player only):
  a ZIP with `manifest.json` (`{ version: "1", generator: "GladOffice", animations: [{ id, loop }] }`,
  `loop` the document's Loop),
  `animations/<id>.json` per animation and `images/<file>` per picture. The writer lives in
  the lazy entry `@gladoffice/svg/dotlottie` (`apps/svg/src/dotlottie.ts`; fflate; no
  Svelte, store or artboard module): `toDotLottie(animations, assets?)` builds the
  container from Lottie JSON (DOM-free), `artworkToDotLottie(svgText)` takes an SVG editor
  file through its metadata (the artwork entry's project reading) and the Lottie writer
  (`exportLottie`) into it, null for an SVG without the editor's metadata, and
  `dotLottieAnimation(bytes)` reads back the manifest's first animation, through
  `@gladoffice/platform/unzip-capped` (at most 64 MB an entry, 256 MB in all, 1,000
  entries declared: fflate allocates what an entry declares; security review 2026-11-13,
  acceptance `a dotLottie whose entries declare more than the caps is refused before it is
unpacked`). The id is the file
  name's letters, digits, `-` and `_`, else `animation`. The Export dialog's **dotLottie**
  tab sits after Lottie: the same Lottie warnings and JSON source preview, no Copy (a binary
  file), the file named `<tab>.lottie`, saved as `application/zip` (the type players and
  hosts serve `.lottie` files with; the format has no registered type), the writer loaded
  with `import()` on Download. **File › Import Lottie…** also opens a `.lottie` file: its
  first animation (the manifest's first, else the first JSON under `animations/` or `a/`) is
  imported as a Lottie JSON is; the other animations, themes and state machines are left
  out. The shell does not route `.lottie` files (a Lottie `.json` is not routed to the
  editor either; both come in through Import Lottie…). The manifest's `loop` is still
  written, but dotlottie-web ignores a manifest's per-animation `loop` and `autoplay`
  (the page embedding the player chooses looping).
- **Lottie conventions** (checked in lottie-web 5 with expressions and dotlottie-web; the
  writer `io/lottie-export.ts` and the reader `io/lottie-import.ts` follow them both ways,
  so an export imports back in the same draw order):
  - In a shape list the first item is on top: root layers and a group's children are
    written top first (the reverse of SVG order), the group's transform (`tr`) last; the
    reader reverses them back.
  - A shape's items are `[geometry, stroke, fill]`, so the stroke is drawn over the whole
    fill, as in SVG; the reader takes a node's one fill and one stroke in any order and
    draws the stroke over the fill.
  - Dash entries carry names as After Effects writes them (`n` `d`, `g`, `o` with `nm`
    `dash`, `gap`, `dash2`, `gap2`, …, `offset`); lottie-web's expression builds draw
    nothing for unnamed entries.
  - Acceptance (`lottie-export.test.ts`, `lottie-import.test.ts`): `dash entries are
named dash, gap and offset`, `a group's children are written top first with the
transform last`, `a shape writes its stroke before its fill`, `a Lottie group's first
item imports on top`, `export then import keeps the draw order and the stroke over the
fill`.
- **Text in exported SVGs** (owner decision, 2026-11-12): Static SVG and Animated SVG show
  a **Text** choice, shown only for those two tabs and only for a drawing with text:
  - **Embed fonts** (the default): the fonts go into the file as `@font-face` rules with
    data URLs, in a `<style>` in `<defs>`; the text stays text. It is the Design and
    Slides SVG export's own code (`collectFonts`, `embeddedFontCss`, `fontDataUrl` from
    `@gladoffice/artboard/export-fonts`; fonts.md, Exports › HTML and SVG): of a GladOffice
    font, the WOFF2 files of the faces the text needs, each a unicode-range slice, so
    only the slices its characters fall in (Latin text never carries the Cyrillic or
    Greek file); of a device font, a subset of the installed face cut to the text with
    `sfntBytes`, when access is already granted and its license allows embedding. Script
    fallbacks (fonts.md, Script fallback) are carried the same way. Under the list of
    families, **How much of each font** (font-embedding.md, sections 3 and 7): Whole font,
    **Used slices** (the default, described above) or Used characters (each slice cut to
    the text); remembered per drawing for the session, like the families.
  - **Convert to outlines:** each text layer becomes one `<path>` of its glyphs (same
    place, fill, stroke, opacity, id and animation; no longer editable as text). The
    glyphs come from the same font files as Embed fonts, laid out with the suite's
    fontkit (`@gladoffice/pdf-text`, as the PDF writers; kerning included), anchored as
    the text's Left, Center or Right. An imported `letter-spacing` (the layer's own, else
    its nearest group's; `normal`, a number, `px` or `em`) adds its space after every
    character, as browsers do (ligatures off then); another unit keeps the layer as
    `<text>`. Limits: outlines draw the joined plain spans described under Text.
    Text kept as imported markup stays as written, and a text layer with kept child markup (a `<title>`, an animation) stays
    `<text>`.
  - **Font names only:** today's output, byte for byte: `font-family` names, smallest
    file, may draw in another font where the font is not installed.
  - A family the export cannot carry (a device font without granted access or whose
    license forbids embedding, a file that cannot be fetched) stays a font name in both
    Embed fonts and Convert to outlines, and the dialog says so under the choice: "Kept
    as font names, so other devices may show another font: {fonts}". CSS generic
    families (`sans-serif`) are never named. No canvas tracing: text in such a family
    stays `<text>`.
  - The fonts load with `import()` only when the choice is Embed fonts or Convert to
    outlines and the drawing has text; the preview, the file size, Copy and Download all
    show the chosen output (the preview shows Font names only until the fonts are ready).
    The Embed fonts list and its string keys (`utils/font-embed-keys.ts`) load with the
    export dialog, never at the editor's opening (`SVG first open holds no font embedding
list`, tools/check-web-build).
  - The choice is remembered per browser (`localStorage['gladoffice.svg.exportText']`),
    for both SVG tabs.
  - Other formats: **Lottie** has no text layers in this exporter: a text layer is
    skipped with its warning, as before. **PNG, Video, GIF and Frame sequence** draw each
    frame from an SVG in an image, which sees no page fonts, so they always carry the
    embedded fonts (as Embed fonts, not shown as a choice) and draw the text in its font.
- **Timeline:** a click or drag on the ruler moves the playhead to the nearest frame; times
  in labels and tooltips are whole milliseconds; ruler labels read `0:00.5`, `0:01`. The
  auto-key button shows its "Auto-key" label beside the dot; the snap-to-frames mark is a
  plain icon, not a button. The easing name on a key segment is a button that opens the
  key's menu (Delete, Easing) as a right-click does. "No keyframes yet…" shows once, in the
  first layer row without keys. In Animate the shortcut hint (Space Play, `,` `.` Step
  frame) sits in the transport bar. Shortened labels show an ellipsis and a tooltip.
- **Curve editor** (owner, 2026-12-02; Beta): the transport bar's **Curves** button
  (`svg.timeline.curves`, pressed while on; editor UI state, not saved) shows a graph in place
  of the timeline's rows: the value of each number track of the selected layers and the
  selected bone over the whole duration (else of the tracks with a selected key), overlaid,
  each scaled to its own range with its easing's overshoot (a flat track ±1), in one of four
  colours named in a legend; the playhead is a line. A **value axis** at the left shows round
  ticks (1, 2 or 5 times a power of ten, about five) with grid lines for one track, in its
  colour: the one clicked in the legend (its name pressed), else the one last dragged or
  focused, else the first. Path data, colours and an IK bend have
  no curve. Each segment is drawn through its own easing (a hold as a step); a linear, preset
  or Bézier segment shows its two Bézier handles at the easing's points of the segment, hold,
  bounce and elastic none (the Easing menu still sets those). **Drag** a handle: the segment
  becomes a Bézier easing (x kept inside the segment, 0 to 1; y −1 to 2 of the value change, as
  the easing editor; a flat segment keeps the handle's y). Drag a key: its value and its time, the time on whole frames inside the animation and never onto another key of its track (it stops at the last free frame); the value (opacity and IK mix 0 to 1, stroke width ≥ 0); the scale holds still during a drag. A drag is
  one undo step. **Keys:** a key or handle takes focus (Tab); on a key ↑ ↓ change its value by a
  hundredth of the track's range (Shift a tenth) and ← → move it a frame, never past 0 or the
  duration nor onto another key; on a handle the arrows move it 0.01 (Shift 0.1); each press
  is one undo step. **F** (the graph focused: a click on it, or a key or handle) frames the
  selected keys, or every shown key when none is selected: the time window spans them with a
  tenth more each side (at least 2.5 frames), and each track's range fits the keys drawn in it
  and their neighbours; F again on the same keys shows the whole animation. Focusing or dragging a key selects it in the timeline, so Delete, copy and
  paste work as there. The model is unchanged (the keys' `easing`); the agent's `setEasing`
  (`node|bone, property, times, easing`) sets the same easing without the app (CLI `svg
apply`, MCP `svg_apply`). The graph loads on first use, in the easing editor's chunk; the rows
  stay until it is there. Acceptance
  (`components/CurveEditor/CurveEditor.test.ts`): `shows the selected layer's number tracks
overlaid, with keys and easing handles`, `with nothing selected it says how to show curves`,
  `dragging a handle shapes the easing as a Bézier, in one undo step`, `dragging a key changes
its value at its time, in the property's range`, `arrows nudge a key by a hundredth of its range
or a frame, and a handle by 0.01`, `a hold, bounce or elastic segment has no handles`, `a scale
holds the easing's overshoot, and a flat track is never zero high`, `a hold segment draws a
step`, `a handle keeps its x inside the segment and its y in the easing range`, `dragging a key moves it in time on frames too, never onto another key`, `the axis shows the dragged or chosen track's values with round ticks`, `F frames the selected keys, and F again shows the whole animation`, `axis ticks are round values inside the range`, `a key lands on a frame inside the animation, never on another key`, `framing pads the keys, and a window fits the values of the keys it shows`;
  (`agent/svg-ops.test.ts`) `animate: timing, keys with easing, moving and removing keys and
tracks` (setEasing). E2E (written, to run at the next Chromium run,
  `e2e/web/svg-curve-editor.spec.ts`): `the curve editor shapes a key's easing by dragging its
handle, and undo takes it back`.

## Trace image

Turns a picture (an image node) into editable vector shapes: one group per colour, in the
editor's own paths, rectangles and ellipses (owner, 2026-11-27; Alpha, all three phases).
Everything runs on the device, in a worker, with no network request. The UI and public text
never name the tracing library or any other tracer.

- **Entry:** one command, **Trace image…** (`svg.edit.traceImage`), in the image's
  right-click menu and in the Edit menu beside Convert to Path (the editor has no Object
  menu; coordinator decision, 2026-11-27). It is enabled when one image node is selected
  (or right-clicked); command search finds it. No other entry.
- **Dialog** (like Remove Background): the picture and its trace with a before/after
  slider; live figures (shapes, nodes, colours, size in KB) under them; the settings
  beside them; **Find the best settings** (with Ignore background › Subject it scores only
  the subject, `scores only the subject when Ignore background is Subject`); Cancel and Trace. A settings change re-traces
  after a short pause. Cancel (button, ×, Escape, scrim) terminates the worker at once.
  A worker that cannot load says that the trace failed, also when its error comes before the
  first request (`a trace worker that cannot load is told before the first request`,
  `packages/trace-wasm/tests/client-error.test.ts`).
  When the picture is larger than the Quality limit, the dialog says it traces a scaled
  copy (`trace.scaled`). Above the node warning limit it says so before Trace
  (`trace.manyNodes`).
- **Settings:** Preset (Automatic, the default, picks one of Logo & flat, Illustration,
  Photo, Line art from the picture, and turns Gradients on, with little smoothing, for a
  graphic that is mostly colour ramps, such as an icon (owner review, 2026-11-27); or Custom); Mode (Colour, Black & white); Colours
  (Automatic, or 2–32); Detail 0–100 (40); Smoothness 0–100 (60); Corners (Smooth: a turn
  over 135° is a corner, Automatic: over 90°, Sharp: over 60°, so a gentle curve's pixel
  steps never are); Layers (Stacked: shapes lie on the colour under them, no gaps; Cut out: shapes
  share their edges and do not overlap); Ignore background (Off; By colour: the corner
  colour, everywhere; Subject: what the subject model does not keep);
  Draw (Fill, Outline only, Centreline: line art only); Perfect shapes (on); Gradients
  (off); Quality (Low 1024, Medium 1600, High 2048 px on the long edge); Advanced: custom
  palette (at most 254 colours, the first kept: a label is a byte and 255 is no colour; Snap within ΔE 12, or Strict: only its colours, so no gradient fills either, and in Black & white its darkest
  colour is the ink, `Black & white with a strict palette inks in its darkest colour`), decimals (2), node warning (50,000), keep the
  original visible (off: it is hidden). Presets set Detail, Smoothness, Corners, Mode,
  Perfect shapes and Ignore background (`packages/trace-wasm/src/settings.ts`, PRESETS);
  a setting changed after the preset wins, so Line art in Colour mode keeps its ink's
  colours (`Line art in Colour mode keeps the colour of its ink`, `a strict palette keeps
its colours with Gradients on`).
- **Picture:** a placed SVG picture is drawn to pixels first (through an `<img>`, which runs
  none of its scripts), at its box's size on screen, the long edge at most High quality's;
  a raster picture goes to the worker as it is.
- **Keep text as text** (off; 2027-01-01): the lines of the picture that text in one of our fonts
  can stand for, looking as they did, become text layers in that font, at the measured size,
  place, turn and colour, above the colour groups; their ink is taken out of the picture first
  and the rest is traced. All other letters are traced as before.
  - It is the Image editor's Recognize text core (image-editor.md, Recognize text; fonts.md,
    Identify a font) with `liftText` over it (`apps/svg/src/trace/lift.ts`: the image editor does
    not use it), for the dialog, the op and the command line. The ground is repaired by
    Content-aware fill's patch search (never by the AI model), or stays transparent where the
    picture is.
  - **The proof** (`takeOut` in `trace/take-out.ts`, in a worker in the app): each line's text is drawn
    over the repaired ground, in its font, colour, size and place, and compared with the picture's
    own pixels, alpha included. The difference is taken where it is largest, in a stretch of half
    the line's height, as a share of the ink there; over 0.25 the line stays shapes. The two best
    upright fonts are drawn, each in its weights within 300 of the one found, and the nearest counts:
    for Lato's letters as Windows draws them the finder names Commissioner (0.57) just before Lato
    (0.15 in Firefox, 0.19 in Chromium).
  - Measured on 52 lines (2027-01-01). Right ones: eight of our fonts at 22 and 48 px in a JPEG at
    quality 60 give 0.131 to 0.213; clean, turned by 4°, over a gradient, white on dark and
    see-through ones at 32 to 60 px 0.023 to 0.150. Wrong ones: "Garden Panty" read for "Party"
    0.276, a second word in another dark colour 0.311 and in a far colour 0.806, half-transparent
    letters 0.607, one letter misread 0.639 to 1.013, a number drawn backwards in Hebrew 0.826,
    letters set apart 0.832, a full stop not read 0.974, ten fonts we do not serve 0.364 to 0.974.
    A right line that is lost: 14 px letters (0.288, in the wrong font).
  - So a line in two colours, half-transparent letters, italics (the editor's text has none) and
    fonts that are not ours stay shapes. A line read less surely than the op's `replace` asks is not
    tried, and at most 30 lines are, the tallest.
  - The recognizer, its language file and the fonts load when it is first chosen, from our own
    origin. The language is the one last chosen in an OCR dialog, else the interface's, with
    English. The status line shows the share done; turning it off, or Cancel, stops the reading.
    The text is read once, at High quality's size; other settings then re-trace only.
  - With no such line, or when the reading fails (no connection, no language data), the choice goes
    off again and a note says why; the op and the command line trace on without the text
    and say why in the warning `no_text_kept`.
  - In Black & white a text is black or white, with a strict palette it takes the one of its
    colours the tracer would give it. The preview draws the text as its outlines, since an image
    loads no fonts.
- **Trace** stays off while a re-trace is pending or after one failed, so it never inserts a
  result of older settings.
- **Result:** one group "Traced image" over the picture as its box draws it (SVG's
  `preserveAspectRatio`: the default `xMidYMid meet` and the other alignments scale the trace
  once and align it as the picture, `slice` past the box as the picture is; `none` stretches
  it to the box), holding one group
  per colour (named by its colour, the background colour at the bottom), each holding that
  colour's shapes (gradient fills keep their gradient). Inserted and the original hidden
  (or kept) as **one undo step**; the new group is selected.
- **How it traces** (`packages/trace-wasm`): decode in the worker
  (`createImageBitmap`, `OffscreenCanvas`, long edge capped by Quality; the page reads the
  picture's size through an `<img>` first, so the worker asks for a larger picture's bitmap
  at the traced size, its long side only so the bitmap keeps its own aspect (no full-size
  bitmap; Chromium also decodes a JPEG scaled down: `a picture larger than the quality limit
is decoded at the traced size`, `a photo the <img> measured rotated keeps its aspect and
the quality limit`); detect the picture
  kind; pre-pass (flat: 3×3 median that leaves lines one or two pixels wide and dots; illustration: light bilateral; photo: bilateral and a
  light mean shift, then a 3×3 vote; line art: background estimate and division, then an
  adaptive threshold); palette: OKLab k-means++ whose K grows while the error still drops
  (≤ 24 automatic, 2–32 set; a flat picture clusters only its flat pixels and the middles
  of its thin lines, and K also grows while some of them are far from every colour, so a
  thin stroke's ink and near shades keep colours of their own; each of its other pixels is
  a blend of a flat colour within two pixels and the ink of that neighbourhood (its pixel
  farthest from that colour) and takes the nearer of the two, never a third colour; a thin
  stroke's fainter pixels count as ink so it does not break; a colour with few flat pixels
  is a blend, not an ink, and goes); small regions merge into the neighbour they share most border
  the closest colour (thin lines stay; in flat pictures a compact speck that stands out from
  all around it and has the colour of a large region close by stays: an i-dot, an accent, a
  full stop); in graphics an anti-aliased edge pixel takes the
  label of the side it is closer to; Gradients: neighbouring bands that together fit one
  linear or radial gradient (a ramp) merge into one region filled with it, tried from the
  closest colours, kept when the fit misses its pixels by little; a colour covering 15 % of
  the picture or more whose inner pixels fit one gradient (a gently shaded background the
  palette caught as one colour) is filled with it, and Automatic counts it as a ramp
  (flat colours on such a background, as text on a shaded panel, trace as a flat picture
  with Gradients on); a **shine** (owner, 2026-11-28: the icon's white highlight over its
  gradient background, pixels of the background's ramp blended towards white by an opacity
  that itself fades along a line) is one shape filled with a white gradient whose stops
  carry an opacity (`Stop.opacity`, 0–1, absent 1; written as `stop-opacity`, drawn by the
  metric and carried into the editor's gradient stops), above the background's one
  gradient, which is fitted to the pixels together with the fade (the ramp by least squares
  on the observed colours taken as the ramp blended with white by the fade, not on the
  shine's pixels alone), and kept only when the two together fit the pixels at least as
  well as the bands do; otherwise the bands stay as they were; sub-pixel edges for flat
  pictures and illustrations (soft coverage of each colour, upsampled ×2: the 0.5
  iso-line, read from the bands before their ramps merge); each connected region becomes one
  shape, in paint order: the picture's background (a region along a quarter of its border)
  first, then from the largest (stacked: a region also covers, inside its bounds, or
  anywhere when it is large, the regions above it that it reaches, so it has no holes and
  no gap shows; cut out: the shapes share their edges); the
  WebAssembly curve tracer (corner detection, cubic fit, simplification; in the desktop app
  its native copy on several cores, native-compute.md, Trace image); in a flat picture
  with Corners other than Smooth, sharp corners: the tracer's fit folds a right-angle corner
  of a glyph into the curves beside it, so where two straight sides meet at 75–105° and the
  outline passes within 1.5 px (and a third of either side) of their crossing, the corner
  moves to the crossing and the curves' handles lie along the sides; a curve that rounds a
  corner within itself becomes the two sides (a dot or a short arc turns as much over too
  short a distance and stays round; `src/corners.ts`; an outline under 6 px both
  ways, a full stop, keeps its curves; a circle, an ellipse and a rounded rectangle are
  fitted from the outline as traced, except a rectangle whose fitted radius is under
  3.5 px: that is how the tracer rounds a square corner (a square glyph at an em of 24
  fits 2.9 px, a true 2 px radius 3.7 px), so its corners go sharp, a true radius under
  about 1.5 px with them); straight-line snap and collinear merge; perfect circles, ellipses, rectangles and rounded rectangles
  (stacked only; an outline of up to 64 commands that keeps within 1.2 % of its size of the
  shape, gradient fills included unless turned; sides at the median of their points, the
  corner radius by least squares; a long thin outline tries the rectangle first, within a
  fifth of its short side; in flat pictures an outline of 3–12 straight sides becomes that
  polygon (its sides straight, every corner turning 35° or more, so a curve is never one),
  its sides by least squares, and a colour split into pieces by one region that
  fills their joint hull lies under it, as a star on a disc; in a stacked flat picture a
  region of the background's colour inside one other region that lies on the background
  alone, a letter's counter, is an even-odd hole in that region's shape, its fitted outline
  kept, not a shape of the background colour on top); Find the best
  settings traces six settings on a reduced copy and keeps the lowest error + λ·nodes;
  Centreline turns line art into stroked centre lines.
- **Code:** `packages/trace-wasm` (Rust core in `rust/`, the vendored tracer in `vendor/`
  with its MIT/Apache-2.0 licence; `generated/trace.wasm` is built by
  `bun run --filter @gladoffice/trace-wasm build`, not committed, zero imports); the
  dialog and the insert in `apps/svg/src/trace/`. The dialog, client, worker and WASM load
  only when the dialog opens.

**Quality targets** (MAE on white, 0–255; nodes: M, L and C commands, a perfect shape
counts none). The tests draw an icon, a logo and a scan in code (`tests/scenes.ts`), so CI
checks every acceptance test; the real pictures (the logo and icon rendered from our own
SVGs, a cartoon, a photo and a scan) stay outside git and run locally with
`TRACE_FIXTURES` (`packages/trace-wasm/README.md`, Tests). Icon (owner review,
2026-11-27, shine 2026-11-28): at most 7 shapes (it had 8 at MAE 1.94 before the shine):
the page, the background one rounded rectangle with one linear gradient, the shine one shape
with a white gradient that fades in opacity, the bars rounded rectangles with gradients, the
sphere a circle with a radial gradient, MAE ≤ 2.0, a straight side within 0.5 px; logo ≤ 220 nodes with MAE < 0.55; photo ≤ 6,000 nodes
with MAE ≤ 8.2; cartoon ≤ 9,000 nodes with MAE ≤ 9. `tests/quality.test.ts` holds them. Text logos (owner
review, 2026-11-27; twelve, local with `TRACE_TEXT`, `tests/text.test.ts`): each within
its MAE budget, and their small marks (i-dots, accents, full stops) kept in
their colour, at least 80 % (the first version kept 38 %). Glyph corners (2026-12-09,
`tests/corners.test.ts`, drawn in code): eleven square-cornered glyphs, Latin (D, P, U, L,
T, E, H) and CJK (U+53E3, U+7530, U+5DE5, U+5341), navy on cream, at an em of 24, 48 and 96 px; a corner's
rounding is how far the traced outline passes from where its own traced sides cross. Before
the corner pass the mean was 0.61, 0.46 and 0.45 px; now under 0.52, 0.36 and 0.3 px, the
glyphs' MAE no higher, and a ring's outline within 0.5 px of its circles as before. The
pass lowered every text logo's MAE (by up to 0.13) and left the drawn and real pictures'
figures as they were.

**Acceptance** (unit in `packages/trace-wasm` and `apps/svg`, E2E `e2e/web/svg-trace.spec.ts`):

- `a flat logo traces to at most 450 nodes with a mean error under 2`
- `a traced picture never exceeds the node warning limit without saying so`
- `a gradient icon keeps its bars as linear gradients`
- `the icon traces to at most 7 shapes: one gradient rounded rectangle behind, its shine as one white shape with an opacity fade, gradient rounded-rectangle bars and a circle with a radial gradient`
- `a shine's opacity stops are drawn, written as stop-opacity and reach the editor's gradient`
- `a picture with no shine traces as before`
- `a snapped straight side strays at most half a pixel from the true edge`
- `a glyph's right-angle corners trace sharp at three sizes, Latin and CJK`
- `a ring traces as true to its circles with the corner pass`
- `a rounded corner between two curves becomes the crossing of their sides`
- `a curve that rounds a corner on its own becomes the two sides`
- `a circle, a small dot and an open path keep their curves`
- `a traced full stop keeps its curves`
- `a rounded rectangle of a 2 px radius keeps its rounding`
- `Automatic turns Gradients on for an icon made of colour ramps`
- `a scan with uneven light traces to black shapes on a transparent background`
- `Trace image inserts one group per colour as one undo step`
- `a trace lies over its picture as the image box draws it: one scale, centred`
- `a placed SVG picture is drawn to pixels at its box size before it is traced`
- `Trace never inserts a result of older settings: it waits for the re-trace, and a failed one blocks it`
- `Keep text as text reads the text once, traces the picture without it and hands the text on`
- `Keep text as text goes off again and says why when there is no text to keep or it cannot be read`
- `Keep text as text turned off while the text is read stops the reading`
- `a line kept as text is a text layer above the colours, at its size, place, turn and colour`
- `kept text is scaled to the size the picture was traced at and previewed as its outline`,
  `kept text takes only the colours the trace may use`, `text that cannot be read leaves the trace
to go on, and a stop ends it` (`packages/trace-wasm/tests/texts.test.ts`)
- `a line is lifted out with its font, weight, size, place and colour, its ground repaired`,
  `a line whose font the finder names second is lifted out in it`,
  `a line stays in the picture when its text would not look as it did`, `text on a transparent
ground leaves it transparent, and half-transparent letters stay`, `slanted letters and those read
unsurely stay in the picture`, `a picture read turned gives its text turned`, `the work on the
pixels is done in a worker, and a stop ends it`, `a picture without text gives nothing and loads no
font` (`apps/svg/src/trace/lift.test.ts`)
- `Keep text as text turns a line into a text layer, as one undo step` (E2E): only our own origin
  is asked, and nothing of the recognizer before the choice
- `a strict palette keeps its first 254 colours` (the dialog; the engine: `a strict palette keeps its first 254 colours, so no colour becomes a hole`; the op schema refuses more)
- `a full heap or a trap fails the trace, and the next trace starts a fresh tracer`
- `a stopped run stops its trace: the tracer gets the run signal and ends its worker`
- `Cut out shapes share their edges and leave no gap`
- `Ignore background by colour clears the corner colour from the trace`
- `Cancel stops the worker within a second` (E2E)
- `Trace image turns the picture into one group per colour, as one undo step` (E2E): it
  makes no network request, and the trace chunk loads only when the dialog opens and stays
  within its size budget (also `tools/check-web-build.mjs`)
- `a 4000 px picture is scaled to the quality limit and the dialog says so` (E2E)
- `the logo's star is one polygon of ten straight sides, above the disc`
- `a graphic's thin line takes its own ink, not a nearer third colour`
- `a dot beside a large region of its colour stays a mark; the same dot alone merges`
- `a letter counter is a hole in the letter, not a shape of the background colour`
- `a letter with counters is one path with even-odd holes`
- `Automatic traces a gently shaded background as one gradient, under its text`

## Lottie import

File › Import Lottie… (a `.json` or the first animation of a `.lottie`; a DragonBones skeleton
too, by its own importer: svg-bones.md, DragonBones import), a Lottie dropped
in Design and Video (Artwork in Design and Video) and `lottieToSvg` share one importer,
`io/lottie-import.ts` (the entry, the layers, masks and mattes), `lottie-import-shapes.ts`
(a shape list), `lottie-import-style.ts` (fills, strokes, gradients),
`lottie-import-read.ts` (JSON access, keyframes, the layer transform) and
`lottie-import-sample.ts` (baking). It is our own code (no Lottie library) and loads on
demand. It reads the bodymovin 5.x format that After Effects, LottieFiles and other tools
write (owner, 2026-11-24: common real-world files import without losing content). What
the editor's model has is mapped to it; what it lacks is baked into what it has (keys at
the source's own key times when the result moves in a straight line with one animated
source, else one linear key per frame between the first and last key); what can still not
be kept leaves a warning (one per message), shown as toasts and returned by `lottieToSvg`.
Expressions are never evaluated: the static value (or the keys) under them is used, with a
warning. Nothing is fetched: an image whose data is not inside the file is left out.

- **Time.** Key times are the document's: a layer's keys are moved by its start time `st`,
  a precomposition's layers by the precomposition layer's `st` and stretch `sr`, nested.
  A layer is drawn only from its `ip` to its `op` (in its composition's time): outside, an
  opacity track with hold keys hides it (on its outermost node, or a group around it when
  that node already animates its opacity). A layer that never shows in the document's
  time range is left out.
- **Layers** (`ty`):

  | Lottie                        | Imported as                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
  | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | shape (4)                     | its shapes (below), in a group per layer when it has more than one                                                                                                                                                                                                                                                                                                                                                                                                                                   |
  | solid (1)                     | a rectangle `sw` × `sh` filled with `sc` (the editor's own background layer stays the background)                                                                                                                                                                                                                                                                                                                                                                                                    |
  | image (2)                     | an image node `w` × `h`, its `href` the asset's `data:image/png`, `jpeg`, `gif` or `webp` URL; a `.lottie`'s `images/` or `i/` file is read into such a URL; any other source is left out with a warning                                                                                                                                                                                                                                                                                             |
  | null (3)                      | nothing drawn; its transform reaches the layers parented to it                                                                                                                                                                                                                                                                                                                                                                                                                                       |
  | precomposition (0)            | a group with the layer's transform holding the asset's layers (with their own times, masks, mattes and parents); time remapping `tm` keeps the plain time with a warning; a precomposition that contains itself, or nests deeper than 16, is left out with a warning                                                                                                                                                                                                                                 |
  | text (5)                      | one text node per line (`\r` or `\n`), in a group when there are several: the first text document's text, font (the `fonts` list's family and weight), size, fill `fc`, stroke `sc`/`sw`, justification (left, right, centre: start, end, middle) and line height `lh`; later text documents, text animators and text on a path are left out, and a paragraph box `sz` is placed at its edge without wrapping, with one warning; glyph shapes (`chars`) are not used (the fonts are), with a warning |
  | audio, camera and other types | left out with a warning                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

  Parenting, hidden layers (`hd`), 3D layers (as 2D, with a warning) and blend modes are
  as before.

- **Transform:** position (also split into `x`, `y`), anchor, scale, rotation, opacity
  and skew. An animated anchor is baked into the position tracks (the editor's anchor is
  fixed: `x(t) = p(t) − a₀ + L(t) · (a₀ − a(t))`, `L` the rotation, scale and skew at
  `t`). Skew along axis 0 is the editor's `skewX`; an animated skew whose
  `tan(sk) · sy / sx` changes, and a skew along another axis, keep their first value with
  a warning.
- **Masks** (`masksProperties`): the layer goes into a clipping group with the layer's
  masks as its clipping path, which takes the layer's transform and tracks (mask paths are
  in the layer's space). Add masks are joined into one path (its subpaths); an animated
  mask path becomes the clipping path's path track. Masks of mode none are skipped;
  subtract, intersect, lighten, darken and difference masks, inverted masks, mask opacity
  under 100 and mask expansion are left out with a warning (the content stays clipped by
  the add masks, or unclipped when there is none).
- **Track mattes:** a matte source layer (`td`) is not drawn; the layer after it with an
  alpha matte (`tt` 1) goes into a clipping group with the matte layer as its clipping
  shape. A matte layer that imports as one shape is that shape; one of several static
  shapes is joined into one path; otherwise, and for an inverted alpha matte (`tt` 2) and
  a luma matte (`tt` 3, 4), the layer stays unclipped with a warning, except that a luma
  matte (`tt` 3) of a matte layer that imports as a shape clips like an alpha matte, with
  a warning that it was approximated.
- **Shapes:** groups, rectangles, ellipses and paths as before. An animated rectangle or
  ellipse (position, size, roundness) becomes a path with a path track. A polystar (`sr`:
  star or polygon, points, radii, roundness, rotation) becomes a path, animated through a
  path track. Rounded corners (`rd`) round the sharp corners of the shapes before them as
  players do (a rectangle without its own roundness takes it as its radius). Trim paths
  (`tm`) on stroked shapes without a fill become a dash (start and end as dash lengths and
  a dash offset track; a draw-on animates the offset only); otherwise, or when both ends
  or the offset change at once, the trimmed path is baked into a path track. Trimming
  shapes individually (`m` 2) is approximated by trimming each shape. A repeater (`rp`)
  becomes its copies (each a group with the repeater's transform composed `i` times and
  its opacity from start to end), on top or below as `m` says; an animated copy count
  keeps its first value with a warning. Merge paths (`mm`) join the shapes before them into
  one path (merge mode) or combine them with the editor's boolean ops when the shapes do
  not move (add, subtract, intersect, exclude; only where the boolean module is loaded:
  File › Import Lottie… loads it when a file has merge paths); otherwise the shapes stay
  separate with a warning, as lottie-web draws them. Offset path, pucker and bloat, twist
  and zig zag are left out with a warning.
- **Style:** fills and strokes as before; an animated fill or stroke opacity is baked into
  the colour track's alpha. Gradient fills and strokes (`gf`, `gs`) become linear or
  radial gradients in the shape's own coordinates (radial: centre `s`, radius `|e − s|`,
  the highlight `h`, `a` as the focal point), the opacity stops folded into the colour
  stops; an animated gradient keeps its first value with a warning.
- **Round trip:** the Lottie export writes gradients as `gf` and `gs`, so an import, an
  export and another import give the same drawing for everything the export writes;
  clipping groups are still written unclipped (`io.lottie.clipIgnored`).
- **Corpus:** `apps/svg/src/io/__fixtures__/lottie/` holds small Lottie files written for
  these tests, one per feature (JSON, in git); `lottie-import-corpus.test.ts` imports each,
  checks the drawing at chosen times through the editor's own sampler against the numbers a
  player draws, its warnings, and that import → export → import keeps it.
- Acceptance (`io/lottie-import*.test.ts`, `dotlottie.test.ts`):
  `a layer's keys follow its start time and it shows only between its in and out points`,
  `a solid layer imports as a filled rectangle`,
  `an image layer imports its embedded picture and leaves out a linked one`,
  `a dotLottie's image files are read into the animation`,
  `a precomposition imports as a group of its layers in its own time`,
  `a text layer imports as text in its font, size and colour`,
  `an animated anchor is baked into the position`,
  `add masks clip the layer and other mask modes warn`,
  `an alpha matte clips the next layer with the matte layer's shape`,
  `an animated rectangle and ellipse become paths with a path track`,
  `a polystar imports as a star or polygon path`,
  `rounded corners round the sharp corners before them`,
  `trim paths become a dash or a trimmed path`,
  `a repeater imports as its copies`,
  `merge paths join or combine the shapes before them`,
  `an animated fill and stroke opacity become the colour's alpha`,
  `gradient fills and strokes import as linear and radial gradients`,
  `a gradient exports as a Lottie gradient and imports back`,
  `every corpus file imports, draws as a player draws it and round-trips`.

## Import of .ai and PDF

Beta (owner, 2026-11-14; TODO.md, Vector editor: import Illustrator `.ai`, PDF and maybe
EPS). File › Import Illustrator or PDF… reads an Illustrator `.ai` or a PDF into editable
layers. An `.ai` from Illustrator CS on, saved with "Create PDF Compatible File" (the
default), holds a whole PDF; that PDF is what is read, with PDFium, so the same code opens
a PDF's vector art. One importer, `@gladoffice/pdf-vector` (core: no browser, no UI), turns
each page into SVG, which the editor imports as any SVG; the editor, `gladoffice convert`
and the MCP `convert` tool all call it. It reuses pdf2docx's document loader (through
pdf2docx's root entry, as pdf2docx exports no loader subpath and stays as upstream has it)
and `@gladoffice/platform`'s PNG writer and base64. PDFium's API says nothing of patterns,
shadings or blend modes, so the page's content streams are also read with pdf-lib, into one
paint event per object PDFium makes, paired in order by kind; a file pdf-lib cannot read
still imports, without those.

**The rule: every painting operator is drawn right or leaves a note, never dropped silently.**
The clips, blend mode, opacity and visibility of an object or a group are applied in one place
(`place`, `src/convert.ts`), on the outermost element. A file pdf-lib cannot read, such as an
encrypted one, it reads from PDFium's own copy of it, saved without the encryption. Where the
two readings do not have the same objects, an effect may be missing or misplaced, so the page
gets the note `io.vector.simplified`.

- **Pages.** The editor has one artboard per drawing, so each page (Illustrator: each
  artboard, which its PDF writes as a page) opens as a drawing in its own tab, named after
  the file with the page number (`logo 2.svg`), the size of its crop box (media box when it
  has none). At most ten open at once; a longer file opens its first ten with a note saying
  so (the CLI's `--pages n` writes any one page). A host that cannot open tabs (the editor
  embedded alone) replaces the drawing in its one tab with the first page, as one undoable
  step. No choice dialog: none is needed for the
  usual one-artboard file, and closing extra tabs is the choice.
- **Paths:** each path object becomes a `<path>`: moves, lines and cubic curves, closed
  where the PDF closes them, in the page's space (y down, origin at the crop box's top left;
  the object's and its forms' matrices applied to the points). Fill colour and opacity
  (`fill-opacity`), the even-odd rule (`fill-rule="evenodd"`), stroke colour, opacity,
  width, caps, joins and dashes (`stroke-dasharray`, `stroke-dashoffset`), widths and dashes
  scaled with the drawing; a zero width is 1. A miter join has the PDF's limit, 10 by default
  (`stroke-miterlimit`, 4 in SVG). A stroke stretched more one way than the other is drawn
  evenly, with `io.vector.simplified`. A path that neither fills nor strokes is
  only a clip and is left out.
- **Text, the rule:** a run (a text object) stays editable text only when our own layout of it
  puts every glyph where the PDF has it, and each code is one plain character. Everything else
  is outlined by the font's own glyphs, by code, never by character; what cannot be outlined
  leaves the note `io.vector.text`.
  - _Our layout_ sets each glyph as far after the last as the PDF's font says, without kerning
    or ligatures, which the `<text>` turns off (`font-kerning`, `font-variant-ligatures`).
    The tolerance is 2 % of the font size (and the rounding of `TJ`) for every glyph of the run, not from one to the next
    (`PLACE_TOLERANCE`). So letter spacing (`Tc`), word spacing and larger `TJ` gaps are
    outlined.
  - _One plain character:_ the font maps the code to one character that is no control or private
    one, no other code of the font on the page has the same character (as a letter and its small
    capital do), and no `ActualText` says other text for it.
  - _By code:_ PDFium's API gives a glyph's outline and width by character only. So the pages
    with text are copied with pdf-lib, each font's `ToUnicode` replaced by one that maps code c
    to a character of its own (`src/codes.ts`), and PDFium is asked in that copy. No other font
    reader is used. The copy is only read, never drawn: pictures are left out of it, a font
    written inside the resources is mapped like any other, and before it is read, each text object
    is put at a place of its own, as PDFium's text page leaves out one that repeats another in
    nearly the same place. Glyph places are read in the text object's own space, and the file's
    matrix places them.
  - _The codes D800 to EAFF_ of a composite font (rarer Han characters in a GBK-coded one, high
    glyph numbers in Identity-H) are more than PDFium has characters it leaves alone: the copy
    gives them characters past U+FFFF, which PDFium tells but does not take, so each composite
    font is in the copy a second time, on a page of its own, where these codes have plain
    characters (`the codes D800 to EAFF of a composite font are outlined`).
  - _Not outlined, so noted:_ a Type 3 font's text, a composite font that is not embedded,
    and all text where the copy cannot be made: a file over
    `paintMegabytes`, a page past `paintCharacters`.
  - _Known limit:_ a font that has only the small capital of a letter, and says it is the plain
    letter, cannot be told from the plain font by what PDFium gives.
- **Text that stays:** a run whose font GladOffice draws as itself (a hosted family, a
  metric-compatible face, or an Office name one stands in for: `drawsAsItself`,
  `@gladoffice/fonts/hosted`) stays text: its string, family, size, weight, italic, fill and
  stroke (width, opacity and gradients as a path's), placed by `x`/`y` or by a `transform` when it is turned, slanted or mirrored. Outlines
  are one path per run, each glyph at its origin, so the drawing looks as it did
  (Illustrator's text is mostly in Adobe fonts GladOffice does not have). Invisible text (render mode 3, OCR layers) is left out.
  Text that clips (modes 4 to 7) does not: what it would have cut is drawn whole, with
  `io.vector.simplified`.
- **Pictures:** each image object becomes an `<image>` of a PNG `data:` URL at its own
  pixel size (at most 16 megapixels, scaled down past that), its masks applied, placed by
  its matrix, its clip a clipping group (turned with the picture for the render, as PDFium cuts
  a soft-masked picture by it), and with its fill opacity (ExtGState `ca`) as `opacity`. A stencil painted with a pattern
  has `io.vector.pattern`.
- **Gradients:** an axial or radial shading (types 2 and 3), whether a pattern fills or
  strokes with it or `sh` paints it, becomes a `linearGradient` or `radialGradient` in user
  space, its points placed by the pattern's matrix, which starts from the page or form that
  sets it (`sh`: from the matrix in force). A linear gradient under a slanting matrix gets the
  axis that keeps its colour lines. A radial one runs between two circles, SVG's from a point:
  the circles run on to the point where their radius is 0, the focus, and the stops start
  further out (one that shrinks is turned round); equal radii, or circles not inside one
  another, are no SVG gradient (`io.vector.shading`). One that becomes an ellipse has a
  `gradientTransform`, which the editor keeps as written. An end without `Extend` gets a clear
  stop; a `Background` or `BBox` is noted (`io.vector.simplified`). Stops are sampled from the shading's function (exponential,
  stitching and sampled functions; RGB, grey, CMYK by the plain device formula, ICC by its
  component count, spot colours through their tint transform). `sh` paints a page-sized
  rectangle under the object's clip. A pattern fill PDFium reads as white or grey is never
  painted solid: a tiling pattern or a shading that is no gradient here leaves the shape
  unfilled with `io.vector.pattern`; a mesh (types 4–7) with `io.vector.mesh`.
- **Blend modes:** an ExtGState blend mode (`BM`) becomes the object's `mix-blend-mode`
  (svg-effects.md, Blend modes), on its clip group when it has one, as SVG isolates a clipped
  group; Normal and unknown modes add nothing.
- **Budget:** one import (all its pages) converts at most 100,000 objects and 64 megapixels
  of pictures (`DEFAULT_BUDGET`); past it the rest of the file is left out with
  `io.vector.budget`; so are path segments, gradient stops, dashes and text characters
  past 5 million together (`parts`), as one form drawn many times could write a drawing
  without a limit. The editor runs the conversion in a worker it can stop. A file over
  100 MB (`paintMegabytes`) is drawn by PDFium alone, without its gradients, blend modes,
  soft mask notes and picture opacity, with `io.vector.large`: reading them parses and copies
  the whole file before any budget can stop it. So is a page past 64 million characters of
  decoded content, all pages together (`paintCharacters`: every stream's decoded bytes, a
  form's each time it is drawn, and 100 per paint event, saved state and function); a stream
  stops decoding there.
- **Clipping paths** become clipping groups (`<g clip-path>`, svg-effects.md, Clipping),
  one per clip path of the object, nested, an even-odd one with `clip-rule="evenodd"` (PDFium
  does not say the rule: the `W*` paths are known by where they start); a rectangle around the whole page (the artboard
  clip Illustrator puts on everything) is left out.
- **Groups:** a form XObject (Illustrator's groups, placed art) becomes a group. A transparency
  group takes the opacity and blend mode it is drawn with as a whole, any other form's objects
  one by one. The clips of a form with blending objects go on those objects, so that they
  blend with the page; an isolated group has `isolation: isolate`. A knockout group, or
  objects that blend with the page out of a faded or blended group, have
  `io.vector.simplified`.
- **Layers:** what is in a layer (OCG) that is off as the file opens, or that an OCMD rule
  hides, comes in hidden (`display="none"`): marked content (`/OC … BDC`) and forms and pictures
  with `/OC`.
- **Left out, with a note** (once per kind per import): a shading the content streams do not
  explain (`io.vector.shading`), other patterns (`io.vector.pattern`), meshes
  (`io.vector.mesh`), a picture PDFium cannot read (`io.vector.picture`), a page's rotation
  (`io.vector.rotated`), what is past the budget (`io.vector.budget`), soft masks
  (`io.vector.mask`: an ExtGState `SMask`, luminosity or alpha, is not imported as an
  opacity mask yet, so what it faded or cut out is drawn whole; `/None` turns it off), text without outlines
  (`io.vector.text`), and what is drawn simpler (`io.vector.simplified`, above). Not kept:
  Illustrator's live effects and symbols (they arrive as the PDF draws them), Acrobat layers
  (the objects arrive, the layers do not).
- **Files that cannot be read**, each with its message: an `.ai` saved without "Create PDF
  Compatible File" (its only page says it "was saved without PDF Content"): re-save it with
  that option (`io.vector.aiWithoutPdf`); an EPS or an `.ai` from before CS (PostScript;
  the only interpreter, Ghostscript, is AGPL): save it as PDF or as a PDF-compatible `.ai`
  (`io.vector.postscript`); a PDF locked with a password (`io.vector.locked`); anything
  else (`io.vector.importFailed`). There is no `.ai` export: Illustrator opens our SVG and
  PDF.
- **CLI and MCP:** `gladoffice convert x.ai --to svg` and `convert x.pdf --to svg` write one
  page's SVG, the first or `--pages n`; a range is refused (an SVG holds one page). The
  notes are warnings; `detail` has `page`, `pages` and `warnings`. The MCP `convert` tool
  takes the same `to` and `pages`. A file that cannot be read exits with the same reason as
  above (`import_error`: `ai-without-pdf`, `postscript`, `not-pdf`).
- **Loading and Cancel:** each import runs in a worker of its own (`io/vector-worker.ts`),
  which loads the importer and PDFium (the build's own `pdfium.wasm`, no outside request,
  through the one loader the PDF editor, the image editor and the CLI share,
  `@gladoffice/platform/pdfium`),
  so a large file never holds up the editor. While it runs a toast says "Importing
  <name>…" with a Cancel button; Cancel terminates the worker and nothing opens. When it
  ends, the notes (or "<name> imported.") replace that toast.
- **From Home and by drop:** an `.ai` opened from Home, from the file list or dropped opens
  in SVG Vector (`.ai` is an open-only format of the SVG kind: the Home card lists it,
  nothing saves it). Its first page becomes the tab's drawing, the others open in tabs of
  their own as above; the tab is named and saves as a new `.svg`, never over the `.ai`.
  Save and export (the dialog's Download and Copy, and `exportAs`, for Batch convert and the CLI)
  wait for the import and fail when it fails, unless the user drew something since. Closing the tab
  stops the import. What the user draws in the tab while it runs stays: every
  page then opens in a tab of its own. A PDF
  still opens in the PDF editor; File › Import Illustrator or PDF… reads one as art.
- **Assistant:** svg_apply's `importVector` `{file: "attachment:<index>", page?}` (1-based,
  the first when absent) replaces the drawing with that page as one undoable step, as
  importLottie does; the notes are its warnings (`vector_import`), and a file that cannot be
  read is the op's failure, with the message above. The app reads the page in the import
  worker; `gladoffice svg apply` reads a local `file` path and hands `applySvgOps` the same
  page reader on its own PDFium.
- Acceptance (editor): `Cancel on the importing toast stops the import and opens nothing`,
  `an .ai the shell opens fills this tab with its first page and opens the rest`,
  `an .ai import whose tab closes stops and opens nothing`,
  `an .ai the shell opens keeps what was drawn meanwhile and opens every page in a tab`
  (`utils/vector-import.test.ts`), `the pages asked for are the ones converted`
  (`io/vector-file.test.ts`), `an .ai opens as a new drawing that saves as .svg, never over
the .ai`, `Save and export wait for the import, and fail when it fails`,
  `a drawing made after a failed import saves again and exports after its first save`
  (`mount-ai.test.ts`), `a drawing still being imported, or whose import failed, is not saved or
copied blank` (`ExportDialog.test.ts`), `routes Logo.ai to svg` (`apps/web/tests/file-kind.test.ts`);
  assistant: `replaces the drawing with the page asked for, keeping its name; later ops edit
it`, `a file it cannot read, a missing page or no reader is a message, and nothing
changes` (`agent/vector-op.test.ts`), `importVector replaces the drawing with a page of an
attached .ai in one undo step` (`agent/surface.test.ts`), `svg apply importVector replaces
the drawing with a page of an .ai` (`packages/cli/tests/svg.test.ts`); E2E
  (`e2e/web/svg-import-vector.spec.ts`): `File › Import Illustrator or PDF opens each page in
its own tab`, `an .ai dropped on Home opens in SVG Vector`.
- Later: Acrobat layers as groups, soft masks as opacity masks (svg-effects.md, Opacity
  masks).
- Acceptance (`packages/pdf-vector/tests/rule.test.ts`):
  `a blend mode inside a clip is on the clipped group, which is isolated`,
  `an even-odd clip keeps its rule, a plain one beside it has none`,
  `what a hidden layer holds comes in hidden, by marked content or on a form`,
  `a transparency group fades and blends as one, any other form object by object`,
  `what blends inside a clipped form reaches the page; an isolated group keeps it in`,
  `a miter join keeps the limit of the PDF, 10 when it sets none`,
  `stroked text keeps its width, opacity and pattern, as text and as outlines`,
  `a stroke stretched one way is noted`, `text without outlines is noted; spaces are not`,
  `a plain line stays editable, laid out without kerning or ligatures`,
  `letter spacing and kerning gaps become outlines, each glyph where the PDF has it`,
  `a ligature and a small capital are outlined by their codes, not their letters`,
  `text that says other text than it shows is outlined as it shows`,
  `text drawn twice in nearly one place is drawn twice`,
  `a font written inside the resources is outlined as one with a number of its own`,
  `a full-width comma of a Unicode-coded font has its label`,
  `the copy by code holds no pictures`,
  `a page over the object budget keeps the text before the limit, pictures or not`,
  `text used as a clip is noted on what it would have cut`,
  `a soft-masked picture under a slanted clip keeps its pixels`,
  `a radial gradient that ends at a point or starts at a circle keeps its colours`,
  `circles beside one another are no SVG gradient: left out with the note`,
  `a gradient that does not go on past its ends is clear there`,
  `a slanted linear gradient keeps its colour lines, a stretched radial one its ellipse`,
  `sh is placed by the matrix in force and takes the opacity`,
  `a pattern set in or before a form with a Matrix stays where it is`,
  `an encrypted file keeps its gradients and blend modes`,
  `content streams that cannot be read are noted, never silently drawn plain`; in the editor
  `what an imported page says of clips, blending, layers and strokes reaches the drawing`
  (`io/vector-file.test.ts`).
- Acceptance (`packages/pdf-vector/tests/convert.test.ts`):
  `a filled path keeps its colour, its curves and the page size, y down`,
  `a stroke keeps its width, caps, joins, dashes and colour`,
  `an even-odd fill keeps its rule and a scaled drawing scales its stroke`,
  `fill and stroke opacity become fill-opacity and stroke-opacity`,
  `a clipping path becomes a clip group around what it clips`,
  `a clip around the whole page is left out`,
  `text in a font the editor has stays text in its font, size and colour`,
  `turned text keeps its turn as a transform`,
  `text in a font the editor lacks becomes outlines where the glyphs are`,
  `invisible text is left out`,
  `an embedded picture keeps its pixels, transparency and place`,
  `an axial pattern fill becomes a linear gradient placed by the pattern matrix`,
  `a shading painted with sh becomes a gradient box under its clip`,
  `a tiling pattern or a mesh fill is left out with its note, never painted solid`,
  `a blend mode and a picture opacity are kept`,
  `a soft mask is noted and its object kept whole; SMask None turns it off`,
  `one import stops at its budget and notes what is left out`,
  `a file past the paint budget is drawn by PDFium alone and noted`,
  `segments, stops and text past the budget are left out and noted`,
  `forms that multiply end at the paint work, and the page is drawn plain and noted`,
  `a stream that expands past the paint work stops there`,
  `a colour space that names itself leaves its gradient out`,
  `many inline pictures are read in one pass`,
  `an operator PDFium draws nothing for does not move later effects onto other objects`,
  `a form XObject starts from the graphics state at its Do: opacity and pattern`,
  `every page becomes its own drawing, or the listed ones`,
  `an .ai saved without PDF content asks to re-save it with Create PDF Compatible File`,
  `an EPS or a pre-CS .ai is refused as PostScript`,
  `a PDF-compatible .ai opens without its artboard clip and keeps its drawing` (a 1 KB
  hand-written `.ai`, `tests/fixtures/artboard.ai`: Illustrator's PieceInfo with an
  AIPrivateData stub), `an .ai with PDF content opens like a PDF`,
  `a damaged PDF throws the PDF load error`; the editor (`io/vector-file.test.ts`):
  `paths, text and clipping paths become editable layers`,
  `every page opens as its own drawing, at most ten at once`,
  `an .ai without PDF content and a PostScript file say why`; the CLI
  (`packages/cli/tests/pdf-vector.test.ts`, and the `pdf→svg`, `ai→svg` rows of
  `conversion-matrix.test.ts`): `--pages picks the page an SVG holds`,
  `a page range or a missing page is refused`, `MCP's convert turns an .ai into SVG`.

## AI

Owner-delegated decision, 2026-11-12: every editor integrates with AI. The SVG editor
follows the existing agent surface and the `*_read` / `*_apply` / `guide` conventions
([ai.md](ai.md), Operation catalogs; [agent-editors.md](agent-editors.md);
[agent-rpc.md](agent-rpc.md)), like the artboard editor, Music and Code & Text.

- **One catalog** in `apps/svg/src/agent/` (`svg-ops.ts`), DOM-free, Svelte-free and
  Node-free, shared by the in-app agent and the CLI/MCP: every op has a name, a JSON
  schema and a short description, is validated against its schema, and is a pure
  `project → project` step. A rejected op names its index, reason and usage; a batch is
  applied whole or not at all.
- **Reading** (`describeSvg`): a compact outline of the document — artboard (size,
  background, fps, duration), the layer tree (id, type, name, geometry, fill, stroke,
  opacity, transform, hidden or locked, the bone it is attached to), bones (tree, setup
  pose, length), IK constraints, and the tracks (target, property, each key's time, value
  and easing) — with the current selection and playhead in the app. Path data is cut to a
  length limit unless the node is asked for by id. A read of the whole document adds the
  animation's `checks` (warnings with a `fix` op) and a next-step `hint` for a half-made
  rig, and `svg_apply`'s result the `checks` a batch brought in
  ([svg-bones.md](svg-bones.md), Checks for agents, 2026-12-02).
- **Op groups** (the `guide` topics; fields are read on demand):
  - `shapes`: add a rectangle, ellipse, line, polygon, path, text, image (data URL; in
    the app also a picture the user attached to the message, `addImage {href:
"attachment:<index>"}`, owner-approved 2026-11-30: a PNG, JPEG or WebP checked by its
    bytes and decoded, embedded as its data URL, never SVG markup; resolved after the ops
    are read under their accepted spellings, and nothing is added after a Stop while it
    decodes; workspace-agent-host.md, Run attachments; `addImage embeds an attached
picture as its data URL`, `addImage refuses an attachment that is not a picture`,
    `addImage takes an attachment under any accepted spelling of the op`, `a Stop while
an attached picture decodes adds nothing`; on the CLI and MCP also a picture file, absolute
    or relative to the working directory, read into its data URL as `design apply` reads an
    image's `src`, for `addImage` and `update`'s `href`; test `svg apply reads a picture file
into an image's href`) or group; update geometry and text; remove, duplicate, rename, hide, lock, reorder,
    group, ungroup, move into a group. A rectangle takes `ry` beside `rx` (absent: equal
    to `rx`); an ellipse takes `startAngle` and `endAngle` (degrees, clockwise from the
    right) and `arcType` (`slice`, `arc`, `chord`; default `slice`) for an arc; `addEllipse`
    takes both angles or neither, `update` may change one (a whole ellipse counts as 0 to
    360), and equal angles make the whole ellipse again (Editing, Shape handles);
    `addShape {shapeId, x, y, width, height, adjust?}`
    adds a parametric shape of the gallery (Editing and animation, Basic shapes; `shapeId`
    resolved like the Design editor's: a gallery id, an everyday name or an OOXML preset,
    `resolveShapeId`), and `update` takes `width`, `height`, `adjust` and `shapeId` for a
    shape layer and draws its outline again (a size above 0 and at most 10,000,000 px;
    adjustments in PowerPoint units: a length in 1/100000, an angle in 1/60000°); the `shapes` guide lists the ids (the gallery's
    own note, `SHAPE_ID_NOTE`, shared with the Design editor's guide);
  - `style`: fill (none, solid, linear or radial gradient), stroke (paint, width, cap, join,
    dash),
    opacity; `setSwatch {swatch, color}` recolours a swatch of an opened library asset
    (`id`, or `id.tone` for one tone) and every use of it, as the Swatches panel does
    (`SetSwatchCommand`; svg-asset-library.md, 12); `svg_read` lists the drawing's
    `swatches` (2026-12-07, parity audit S6; `setSwatch recolours a swatch and every use of
it, a tone alone by id.tone`);
  - `arrange`: transform (position, rotation, scale, and the anchor `ax`, `ay`: the pivot
    in the layer's own coordinates, moved first with `compensateTransformForAnchor` so the
    layer stays where it is, as the Properties panel's Anchor X / Y; 2026-12-07, parity
    audit S2; `transform ax, ay move the anchor and keep the layer in place; rotation then
turns about it`), align and distribute (the editor's
    own `model/align.ts`). A transform of a property that has keys is rejected, naming
    `setKeys` (and `removeTrack`): the keys override the base value, so it would change
    nothing visible (decision, 2026-11-18, capability audit b-16; rejecting is simpler and
    clearer than rescaling keys the agent did not name). Moving the anchor writes the base
    position, so `ax`/`ay` on a layer with `x` or `y` keys is rejected the same way
    (`transform ax, ay on a layer with position keys is rejected`);
  - `path`: replace path data, convert a shape to a path, **boolean** (union, subtract,
    intersect, exclude) of two or more shapes: curves are flattened within 0.1 px and
    clipped with `polygon-clipping` (MIT), loaded only when a boolean op runs; the result
    is one path with the first shape's style;
  - `animate`: duration, fps and Loop (`setTiming`); set, move and remove keyframes of a
    node's or a bone's animated properties with easing; remove a track;
  - `bones`: add, change, remove and reparent bones, attach and detach parts, add and
    remove IK, flip the bend ([svg-bones.md](svg-bones.md); the same pure edits as the
    editor's commands). `addIk` takes `id` (the constraint) and `target` (the new target
    bone, the one to key); the guide shows
    `{"op":"addIk","bone":"shin","id":"legIk","target":"foot"}`. When bones of the new chain
    already have rotation keys, the keys stay (removeIk brings them back) and the result
    carries a warning `ik_ignores_keys` listing them (decision, 2026-11-18, audit b-17,
    b-18). An op's warnings go into its record (`SvgOpRecord.warnings`), the CLI and MCP
    result's `warnings` and the in-app tool's output. `applyMotion {motion, at?}` writes a
    motion of an opened rigged asset or a pixel asset's clip at `at` ms, as the Bones
    panel's Motion menu does (`ApplyMotionCommand`; svg-asset-library.md, 10 and 15);
    `svg_read` lists the drawing's `motions` (`motionsFor`), and an unknown one is refused
    naming them (2026-12-07, parity audit S1; `applyMotion writes a motion svg_read lists as
the Motion menu does, and names the drawing's motions when refused`). On a rigged asset it
    also takes `mask`, `crossfade`, `additive` and `weight` to blend the motion with the keys
    already there (svg-asset-library.md, 10, Blending; owner, 2026-12-02); the same op and
    `ApplyMotionCommand` serve the app's AI, the CLI and MCP, and the Motion menu applies a
    motion without them;
  - `document`: artboard size and background; `importLottie {file}` replaces the drawing
    with a Lottie JSON or dotLottie file, as File › Import Lottie does in a host that cannot
    open a new tab (`importLottieBytes`, the menu's own reading; the drawing keeps its name,
    the importer's notes are the op's `lottie_import` warnings). `file` is
    `"attachment:<index>"` in the app (a `.json` or `.lottie` the user attached) and a file
    path on the CLI and MCP; the surface reads it into a data URL before the batch, and
    `lottieBatch` imports it before the ops run, as `traceBatch` traces (2026-12-07, parity
    audit S5; `importLottie replaces the drawing with a Lottie JSON or dotLottie file,
keeping its name; later ops edit it`, `importLottie replaces the drawing with an attached
Lottie file in one undo step`). `replaceMarkup {markup}` replaces the drawing with SVG
    markup through the same `drawingFromMarkup` as Code mode's Apply (the drawing keeps its
    name; the importer's notes are `svg_import` warnings; markup that does not parse is
    rejected with the parser's message; `replaceMarkup replaces the drawing as Code mode's
Apply does`, `replaceMarkup rejects markup that does not parse`).
    `recordScript` runs the drawing's own script once in the sandbox and keeps its motion as
    tracks ([svg-record.md](svg-record.md)).
- **In the app:** `EditorHandle.agent` is the shared `AgentSurface` with the tools
  `svg_read`, `svg_apply` and `guide {topic}`. A batch of ops is ONE undo step through
  the editor's command history, like the user's own edits; the selection and playhead are
  kept where they still exist. When the configured model reads pictures, `svg_read` can
  return a PNG of the artboard at a given time (the editor's own rasteriser). The surface
  and the catalog are a lazy chunk loaded when the dock first asks; every AI control is
  hidden until a provider is configured (the shell's rule; the editor adds none of its
  own).
  Each step's summary in the dock's change list is in the interface language from the
  editor's dictionaries ("Edited the drawing (5 operations)", "Read the drawing"), never
  the tool name ([ai.md](ai.md)); the prompt sends saving and exporting to the workspace
  tools (`SAVE_THROUGH_WORKSPACE`).
- **Trace and assets in the app** (2026-12-01, AI gaps item 12). Three more in-app tools,
  each one undo step in the editor's history like an `svg_apply` batch, undone with the run:
  - `svg_trace {image, preset?, colors?, keepOriginal?}` is `svg_apply`'s `traceImage` op
    under its own name (one op, no second code path; 2026-12-06): it traces a picture with
    the Trace image engine (`@gladoffice/trace-wasm`, its worker) and inserts the result as
    Trace image › Trace does (one group per colour above the picture, named "Traced image",
    the picture hidden unless `keepOriginal`). `image` is an image layer of the drawing.
    `preset` is `auto` (the default: the settings Automatic picks for the picture), `flat`,
    `illustration`, `photo` or `lineart` (the dialog's presets); `colors` fixes the colour
    count (2-32). The dialog's other settings go over the preset's, with the dialog's
    values and ranges (Trace image, Settings): `mode`, `detail`, `smoothness`, `corners`,
    `layers`, `ignoreBackground` (`off` or `color`; Subject needs the subject model, which
    runs in the app's dialog only), `draw`, `perfectShapes`, `gradients`, `quality` (the
    long edge the picture is opened at), `palette {colors, strict?}` and `decimals`
    (2026-12-07, parity audit S4; `traceImage passes the dialog's settings over the preset,
its palette as channels`). `keepText: true` is Keep text as text, in `language` (a Tesseract
    code; by default the dialog's, on the command line English); a trace that kept no text has the
    warning `no_text_kept`, which says why. `svg_trace`'s input is the op's fields. The answer is
    `svg_apply`'s, the new group in `created`.
  - `svg_asset_search {query, limit?, style?, category?}` and `svg_asset_insert {asset}` are the design
    agent's tools (SVG assets below): the same search (names and tags in the reader's
    language or English, the lexicon, the set styles' assets first), the same hits and the
    same description, from one module of `@gladoffice/artboard`
    (`agent/svg-asset-tools.ts`), which both agents use. `style` and `category` keep the
    hits of one of the picker's styles or categories (the lists live with the tool's
    definition, `@gladoffice/platform/library-search-tools`), each hit names its
    `category`; the CLI's `svg assets` takes `--style` and `--category` (2026-12-07, parity
    audit S8; `svg assets keeps the hits of one style or category, as the picker's filters
do`). Here the insert is the Assets
    button's (`insertAsset`): one group of editable shapes, centred, at most 80 % of the
    artboard, selected; the answer gives the group's id for `svg_apply`.
  - Outside agents trace with the op `traceImage {image, preset?, colors?, keepOriginal?}`
    of `svg_apply` (group `path`; 2026-12-06, SV1), not an MCP tool `svg_trace` (the tool
    list's size budget; `packages/cli/tests/catalog-parity.ts`, AS_OP). The op has
    `svg_trace`'s fields and result (the new group in `created`, named "Traced image").
    Because the trace is async, `applySvgOps` traces the picture of every traceImage op
    first, from the drawing as the batch finds it, so the image must be in the drawing
    before the batch (`agent/trace-op.ts`). In the app the op runs in `svg_trace`'s worker.
    On the command line the same pipeline runs in Node (`@gladoffice/trace-wasm/headless`:
    the asked Quality's long edge, Automatic or the preset, the WASM tracer, which the
    CLI ships as `trace.wasm`) on the picture decoded as `image read` decodes it. The
    picture must be embedded (a `data:` URL); a JPEG or WebP needs the local browser's
    decoder. The asset tools are MCP tools
    of the same names with their own input (2026-12-04): `svg_asset_search` reads the
    library from disk and `svg_asset_insert` takes the file, an `.svg` (this Assets
    button's insert, `withAsset`) or a `.glad` (the design agent's insert); ai.md,
    Outside agents, Library SVG assets.
- **Outside agents** (`packages/cli`): MCP tools
  `svg_read {file, ids?, time?}`, `svg_apply {file, ops, dry_run?, out?, force?}` and
  `svg_create {out, width, height, background?, force?}` (`out`, as every create tool
  names its output; `<domain>_create`, as `design_create` and `model3d_create`);
  `guide {domain: "svg", topic}`; the same as `gladoffice svg read|apply|create` and
  `gladoffice guide svg [group]`. They read and write the editor's own file format (the
  project in `<metadata>`, the artwork playable in any browser), importing plain SVG
  files as the editor does (the CLI's DOM). Repeated reads of an unchanged plain SVG
  return the same layer IDs for use in `svg_apply`. `svg_read` returns `describeSvg` (path data
  in full for the `ids` asked) and the drawing's `info` when it has one (File format, Info);
  `svg_apply`'s `setDocumentInfo` (group `document`) sets it, the same op as the other
  domains' (`@gladoffice/gladformat/metadata-op`) with the common fields only, no
  `subject`, `category` or `company` (acceptance: `svg apply setDocumentInfo sets the info
and svg read shows it`, `svg setDocumentInfo refuses an Office-only field`,
  `packages/cli/tests/svg-info.test.ts`); a rejected op names its index, reason and usage and
  leaves the file's bytes alone. `info` describes an `.svg` (size, layers, bones,
  tracks, and whether the editor's model was in it); `render` takes no `.svg` and says
  to open it in a browser or edit it with `svg_apply`; `convert` and `export` write the
  editor's exports (Samples, (f)).
- **Acceptance** (`apps/svg/src/agent/*.test.ts`, `packages/cli/tests/svg.test.ts`,
  `apps/web/tests`): `every svg op has a schema, a description and a guide group`,
  `svg_apply adds, styles, aligns and animates shapes in one undo step`,
  `the change list names each step in the interface language, never by tool name`,
  `a rejected op names its index and usage and changes nothing`,
  `svg_apply styles a plain SVG using a layer ID from svg_read`,
  `svg_apply rigs a two-bone leg with IK and keys it`,
  `transform of a keyed property is rejected, naming setKeys`,
  `addIk warns about the rotation keys its chain ignores`,
  `svg apply warns when addIk ignores rotation keys of its chain`,
  `a boolean union of two overlapping circles is one path`,
  `svg_read describes shapes, bones and keyframes within the token budget`,
  `the CLI and the app apply the same ops to the same result`,
  `svg create writes a blank drawing that the editor opens`,
  `guide svg lists the op groups and a group's fields`,
  `a plain SVG from another tool is imported, edited and saved`,
  `the svg agent surface loads on first use and stays out of the editor's first chunk`,
  `svg_trace traces an image layer into one group per colour as one undo step`,
  `svg_trace refuses a layer that is not an image and an attachment for now`,
  `svg_apply traceImage inserts one group per colour above the image and hides it`,
  `traceImage refuses a layer that is not an image before the batch and a picture it cannot read`,
  `svg apply traceImage traces an embedded picture into one group per colour`,
  `keepText reaches the tracer with its language, and a trace that kept no text says so`,
  `svg_trace keepText reads in the interface's language unless one is named`,
  `svg apply traceImage keepText turns a line into text in its font and traces the rest`,
  `traceImage keepText traces on without the language data and says why`,
  `a trace without keepText is of the whole picture, scaled down once`,
  `svg_asset_search finds the same assets as the design agent`,
  `svg_asset_insert inserts an asset as one group, undone with the run`,
  `svg apply runs an asset's motions and swatches, an anchor and a Lottie import headless`,
  `the dock is available in an SVG tab once AI is configured` (E2E).

## Look

- Chrome colours come from `packages/ui/src/tokens.css` and follow the theme live; the
  editor's accent is the SVG kind colour (`--kind-svg-accent*`), as Image uses its own.
  Bar heights, control sizes, radii and type sizes are the suite's shared tokens. All
  editor CSS is scoped to the editor's root and overrides no suite token but `--accent`
  and `--accent-dark`, set to the kind colour as in every editor (shell.md, UI
  consistency); controls take the shared focus ring. Artwork, the artboard and exports
  are document content and are the same in both themes.
- **File row:** the shared File button and Quick access (Save, Undo, Redo, and the
  editor's own entries) above the editor, exactly as in Image and Code & Text
  (shell.md, Shared editor File menu). Save is on from the start in a tab that opens with
  unsaved work (`a drawing restored with unsaved edits can be saved before the next edit`). The editor draws no title bar, File menu, theme
  switch or language picker of its own. Its menu buttons, menus and tool buttons are the
  reference for the SVG family (shell.md, Editor families) and are drawn by the shared
  pieces in `packages/ui` (`menu-bar.css`, `MenuBar.svelte`); its look is unchanged.
- **Canvas focus:** the canvas takes focus on a press so its keys work, and shows no focus
  ring for a pointer focus (as the timeline); a keyboard focus (Tab into the canvas) shows
  the ring. Keys pressed while the canvas holds a pointer focus (Escape, tool letters, the
  arrows…) do not bring the ring up (owner decision, 2026-12-04); it stays off until focus
  leaves the canvas or Tab moves it (also to a control inside the canvas and back with
  Shift+Tab). Tests: `the canvas shows no focus ring after a press`, `keys after a press
keep the focus ring off and Tab focus shows it`, `Tab to a control inside the canvas and
Shift+Tab back shows the focus ring`.
- **One pointer at a time:** while a finger is down on the canvas (a handle, a layer, a
  drawing tool), a second one starts nothing of its own. Tests: `a second finger during a drag
starts nothing of its own`; E2E (`e2e/web/svg-handles.spec.ts`): `a second finger during a handle
drag changes nothing`.
- **Disabled look:** a control that cannot act now is `disabled` (or `aria-disabled`) and
  takes the suite's shared disabled look (shell.md, Disabled controls), never hidden and
  with no disabled styling of its own.
- **Pointer cursor** on every button and dropdown.
- **Hit areas:** what takes the pointer is at least 24 × 24 px with a mouse and 44 px with
  a coarse pointer (`pointer: coarse`), as the suite's rows (editors.md). Canvas handles keep
  their drawn size and sit on a larger transparent target with the same data attribute,
  sized in screen pixels: selection resize handles a 24 px square and the rotate handle a
  24 px circle, a gallery shape's yellow handle (drawn 10 px) a 24 px square; path anchors (drawn 9 px) r 11, Bézier handles (drawn 7 px) r 10, a path
  segment a 16 px stroke (a double click within 8 px inserts a point); bone joint, tip and
  IK target r 12, a bone body a 10 px stroke. With a coarse pointer every canvas target is
  44 px (r 22, strokes 44 px). A selection under 40 px on a side hides the two edge handles
  of that side (n and s for the width, e and w for the height); the corners stay. Panel and
  timeline controls: timeline keyframes a 24 px button around the 10 px diamond, the
  Properties keyframe button 24 px, stroke add/remove 28 px, layer and timeline
  disclosures 24 × 28, layer eye and lock and the IK flip and remove 28 px, swatches 24 px
  (two rows of five), gradient stops a 24 px button around the marker, hue and alpha
  sliders a 10 px track in a 24 px input, checkbox rows 28 px high, None / Solid /
  Gradient, the zoom controls, the timing fields and the export Close 28 px high, the
  playhead head 16 px. With a coarse pointer the tool, transport, toggle and menu buttons
  and the layer, bone and timeline rows are 44 px, and the timeline's transport row grows
  to fit its buttons (one `@media (pointer: coarse)` block at the end of the editor
  stylesheet). Layer eye and lock show on hover or focus with a
  mouse (a hidden or locked layer keeps its mark) and always with a coarse pointer, as the
  shell's hover controls (shell.md, Home choices).
- **Inspector tabs, loading:** Properties is in the editor's first open; Layers, Bones and
  Swatches load when their tab is first chosen (`@gladoffice/ui/svelte/lazy-part`), so the
  first open does not carry them (quality.md, Budgets; `SVG first open holds no inspector
tab but Properties`, tools/check-web-build).
- **Phone layout** (owner, 2026-11-12): at 720 px and narrower the inspector (Properties,
  Layers, Bones) is a band under the canvas, as the annotate bar on a phone (editors.md),
  so the canvas keeps the width beside the tool rail. An **Inspector** button
  (`aria-expanded`) at the top of the band opens and closes it; it starts closed, and open
  it is 40 % of the window's height, its panel scrolling. The File row wraps, so the mode
  switch and Export stay in sight; the tool rail scrolls; in Animate the timeline spans the
  width under the band and scrolls inside itself (its label column stays, narrowed from
  264 to 160 px: the `--svg-timeline-label-width` property, which the timeline's pointer
  and position maths read too), its transport
  row scrolling sideways and with no shortcut hint. The editor never scrolls sideways, also after a drag (its root
  clips). Wider windows keep the three columns and show no button. One
  `@media (max-width: 720px)` block, before the coarse-pointer block.
- **Language:** every string has a key in `apps/svg/src/i18n`, in all 21 languages; the English
  only late parts say (`en-late.ts`: Export, the timeline, the shortcuts list, the imports,
  bones) loads with them (`the English of late parts loads with them, and no first word is
among it`); English
  is in the editor chunk, the others load on demand, switching is live. zh-TW is generated.
  The editor's root names the language with the region tag the shell's page uses
  (`htmlLang`, `@gladoffice/i18n`: `zh-CN`, `ar-SA`), so the browser picks the same face for
  a script as the shell does.
- **No third-party requests:** text uses GladOffice fonts and device fonts only.
- **Text contrast** (UI sweep 2026-11-18): the editor's blanket button rule leaves the dialog
  primary its `--on-accent` text; the timeline ruler draws its ticks as a 1 px border, so
  the time labels sit on `--surface`; the Auto-key button and the "Auto keyframe on" badge
  are the record state in both themes, `--danger` filled with `--on-danger` text; the
  canvas hints take `--text-secondary`; the Duration and Frame rate fields are number
  fields without spin buttons (`appearance: textfield`). All reach 4.5:1 in both themes.

## Artwork in Design and Video

Lead decisions, 2026-11-12 (Beta line; the `packages/artboard` parts are agreed with the
Video lead). The SVG editor's artwork is placed in Design and Video documents as an ordinary
picture (`ImageElement`, `src` the file as a `data:image/svg+xml` URL). Nothing new in the
document model and the `.glad` schema; nothing new in the shell's initial JS or the
artboard's first chunk; no new dependency.

- **Found (2026-11-12, before this step):**
  - Every way in (Uploads, canvas drop, paste, a placeholder's upload, Replace image) goes
    through `importImageFile` (`packages/artboard/src/export/images.ts`), which starts with
    `createImageBitmap(file)`. Browsers do not decode an SVG Blob there (Chromium rejects;
    the others to be confirmed by the E2E below), so an `.svg` is not placed: Uploads shows
    "Could not import"; drop and paste (`CanvasViewport.svelte`, `onDrop`, `pasteRest`)
    have no catch and fail silently. Elements offers no file input.
  - Where an SVG picture is in a document (a template's, a HyperFrames import's inline
    `<svg>`, an equation, an icon): the canvas, show and thumbnails draw it as an `<img>`
    (`ImageBody.svelte`), so its CSS and SMIL animation plays on the browser's own clock,
    looping as the file says, ignoring the timeline. PNG, JPG, PDF, Word page pictures and
    the video's still layers capture the page with modern-screenshot
    (`export/rasterize.ts`, `mountRenderedPage`): one frame the browser chooses. The SVG
    export writes an `<image href>` of the file; PowerPoint gets a PNG at 2× plus the
    file as `asvg:svgBlip` (`island.ts`, `rasterizeSvg`). The website export writes the
    file as its own asset (`export/html/assets.ts`), where it plays from page load.
  - The video export (`export/video/split.ts`, `layers.ts`, `run.ts`) captures a picture
    once as part of a still layer: an animated SVG is frozen. Only video clips
    (`MediaElement`, decoded per frame by `clipReader`) and sampled steps change per frame.
  - `choreo/timing.ts` `isSvg` (used by `choreograph.ts`) tests `src` for an `.svg` name, which a data URL never has.
  - A Lottie `.json` dropped on the canvas goes on to the window and opens as text.
- **Placing:** `importImageFile` takes an SVG (`image/svg+xml`, or an `.svg` name) as it
  is: its bytes unchanged as a base64 data URL (no rasterising, no downscaling; the
  metadata stays), its aspect from the `viewBox`, else `width` and `height`, else 1.
  Uploads, drop, paste, a placeholder and Replace image all take it so; a file that cannot
  be read shows "Could not import {name}" on every path. An SVG in an `<img>` loads no
  outside resources and runs no script, so the markup is not cleaned.
- **Which artwork moves** (`media/artwork.ts`, a string test, no parse):
  `svgArtworkOf(src)` is null for anything but an SVG data URL; otherwise
  `{ animated, sampled }`: `animated` when the file has `@keyframes` or SMIL
  (`<animate`, `<animateTransform`, `<animateMotion`, `<set`); `sampled` when it carries
  the editor's metadata (namespace `https://gladoffice.com/ns/svg/1`), so this editor's
  sampler can draw any moment of it.
- **The artwork's clock:** it starts when the element first shows, the page's start in a
  design, the element's `time.start` in a video (video.md, 1, Element time), and runs at
  the document's speed; a file that loops (the editor's saved files do, unless their Loop
  is off) repeats every `project.duration`, any other holds its last frame.
- **Canvas, show and preview:** unchanged, an `<img>` the browser plays. The show and the
  video preview mount a page when it shows, so the artwork starts with it. Frame-exact
  scrubbing of artwork in the editor's timeline is not in this step.
- **Still media** (PNG, JPG, PDF, Word, handouts, PowerPoint, the SVG export, page
  pictures for the AI): `artworkStill(src)` takes the animation out of an animated SVG
  picture (a closing `<style>*{animation:none!important}</style>` and the SMIL elements
  removed), so every still shows the un-animated drawing, the same in every browser: for
  the editor's files, the Design-mode artwork. It is applied to the page in
  `mountRenderedPage` and to the document in the SVG export; it needs no sampler. In
  PowerPoint an animated SVG picture is its still PNG only, with no `asvg:svgBlip` (whether
  PowerPoint honours the file's `<style>` rules is unknown); a still SVG keeps both. Live
  thumbnails stay `<img>` as now.
- **Patterns in placed artwork:** the canvas zooms by a CSS scale on a layer of its own
  (`will-change`), and WebKit draws the tile of an SVG's `<pattern>` without that scale and the screen's, so
  its pixels showed when zoomed in. There a picture on the editing canvas with a `<pattern>`
  is laid out at its size in screen pixels and scaled back about its centre (`ImageBody.svelte`); one
  with a Blur adjustment is not. Chromium and Firefox draw the tile at the size shown and
  keep the layout. Exports draw a picture once, at its final size, and need nothing. Not
  covered: a page's background picture and a shape's own pattern fill. Tests
  (`ImageBody.test.ts`): `in WebKit a picture with a pattern is laid out at the zoomed size`,
  `in Chromium a picture with a pattern keeps its layout at every zoom`; E2E
  (`svg-artwork.spec.ts`): `a pattern in a placed SVG stays sharp when the canvas zooms in`.
- **Text in placed artwork:** an SVG picture drawn as an image sees none of the page's
  fonts, so where Design, Slides and Video draw one into a picture (`mountRenderedPage`:
  PNG, JPG, PDF and Word page pictures, thumbnails, the video's still layers; the video's
  artwork frames, `layers.ts`; PowerPoint's PNG of an SVG picture, `island.ts`) its text's
  fonts go into its markup first: `artworkFonts(src)` (`media/artwork.ts`) reads each
  `<text>` and `<tspan>` (the first family of its `font-family`, its `font-weight` and
  `font-style`, as attributes or inline `style`, inherited from its parents; rules in the
  file's own `<style>` are not read) and embeds them with the SVG export's own code
  (`@gladoffice/artboard/export-fonts`: `collectFonts`, `embeddedFontCss`, `fontDataUrl`;
  fonts.md, Exports) as an `@font-face` `<style>` in the picture's `<defs>`. Device fonts
  follow fonts.md (bytes only with access and a license that allows it; otherwise the
  name stays and the machine draws it). A picture without text, or one that already
  carries `@font-face` rules (the SVG editor's export with Embed fonts), is left as it is,
  and the font code loads only for a picture with text. Each picture's result is kept
  per `src`, so the pages and frames of one export embed it once. The document is not
  changed; the website and SVG exports keep the file as it is.
- **Website export:** unchanged: the file is its own asset in an `<img>` and plays from
  page load, looping as the file says (no script added).
- **Video export:** an animated, `sampled` picture is a layer of its own, as a playing
  clip is (`split.ts`), drawn under the element's own effects by the compositor. For each
  frame, the artwork's moment (its clock above) is asked of the page (the worker cannot
  decode SVG), which draws it with the editor's sampler: `exportStaticSvg(project, ms)`
  decoded through a Blob URL, as `paintSvg` does, at the layer's output size; a moment
  already drawn is reused. A frame is fitted into its box as the canvas's `<img>` fits the file:
  by its `viewBox`, never stretched, also where the box has another shape (PowerPoint's stretch
  crop, a picture whose aspect is not known yet); only a file without a `viewBox` stretches, as
  it does in an `<img>`. An animated picture without the metadata (another app's, or
  this editor's animated SVG export) is drawn still (`artworkStill`) and the export notice
  says so ("An animated picture from another app is shown still in the video."; the
  editor's saved `.svg` plays).
- **The sampler, on demand:** `apps/svg/src/artwork.ts`, exported as
  `@gladoffice/svg/artwork`, holds `artworkClock(svgText)`: the project from the metadata
  (`readSvgFile`, only when `fromMetadata`) as `{ duration, loop, frameAt(ms) }` (`loop` the
  document's Loop; when off, a moment after the end is the last frame), or
  null; and `lottieToSvg(json)`: `importLottie`, then `serializeSvgFile`, with the import's
  warnings. It imports no Svelte component, store or `@gladoffice/artboard` module. The
  artboard loads it with `import()` only when an export or a drop needs it.
  `@gladoffice/artboard` lists `@gladoffice/svg` as a dependency, as it already lists
  `@gladoffice/docs` and `@gladoffice/music` (the two workspaces then name each other;
  modules do not cycle, as the entry imports nothing of the artboard).
- **Lottie:** a `.json` dropped or pasted on the canvas or picked in Uploads (its picker
  also accepts `.json`) that is a Lottie animation (`isLottie`: an object with numeric
  `fr`, `ip`, `op`, `w`, `h` and a `layers` array) is converted with `lottieToSvg` and
  placed as an animated, `sampled` SVG picture; what the import left out is one toast
  ("Some parts of {name} could not be imported."). Any other `.json` goes on to the
  window, as now. A Lottie animation in a HyperFrames import (video.md, 5) can take the
  same converter later; until the Video lead takes it, it stays left out with its note.
- **Edit in the SVG Vector editor** (owner decisions, Tom, 2026-11-12 and 2026-11-14): in
  Design, Slides, Website & App and Video, the right-click menu of **any** placed SVG
  picture (`svgArtworkOf(src)` not null: an `image/svg+xml` data URL, with or without the
  editor's metadata), not locked, offers "Edit in the SVG Vector editor" beside Edit
  image, when the host has linked tabs and `FEATURE_SVG` is on. A plain SVG (no metadata)
  opens as an ordinary SVG document, which the editor imports from its markup; Save
  writes the editor's file back, so the picture carries the metadata from then on. Docs
  offers the same on its SVG pictures (docs-insert-ui.md, SVG pictures). Sheets and PDF
  hold no SVG pictures (2026-11-14: Sheets shows an xlsx picture's PNG and never reads
  its `asvg:svgBlip`; PDF embeds every inserted picture as pixels), so they offer none. It opens the picture in a linked SVG editor
  tab (shell.md, Linked tabs; image-editor.md, Linked tab): `openLinkedArtwork`
  (`media/linked.ts`, loaded on use) hands over the file's own bytes as `image/svg+xml`
  named `<picture name>.svg` (no rasterising), and `linkedKindFor` opens a linked `.svg`
  in the SVG editor whatever editor `.svg` files were last opened with. Save writes the
  editor's saved file (its metadata, so its tracks and bones, included) back as the
  picture's `src`, a base64 SVG data URL, as one undoable change, and the host shows its
  usual "Image updated from its editing tab" note with Undo. A host that closed, a picture that was deleted
  and a host edited meanwhile are handled as for every linked picture. Raster pictures
  keep Edit image only.
- **Not in this step:** frame-exact scrubbing of artwork in the editor's timeline.
- **Acceptance** (`packages/artboard` unit, `apps/svg` unit, `tools/check-web-build.mjs`,
  E2E `e2e/web/svg-artwork.spec.ts`): `an svg file becomes a picture with its own bytes
and aspect`, `an svg that cannot be read shows the could-not-import toast on drop and
paste`, `svgArtworkOf tells a still, an animated and an SVG editor file apart`,
  `artworkStill takes CSS and SMIL animation out of an svg picture`,
  `artworkClock samples an SVG editor file at a time and loops`,
  `artworkClock is null for an svg without the editor's metadata`,
  `the artwork entry imports neither Svelte nor the artboard`,
  `lottieToSvg turns a Lottie file into an animated SVG editor file`,
  `a Lottie file dropped on the canvas becomes an animated svg picture`,
  `a video export draws an SVG editor picture at its clock for every frame`,
  `a frame is fitted into its box as the canvas shows it, whatever the picture’s fit`,
  `an animated SVG in a stretched box keeps its shape in the video, as on the canvas` (E2E),
  `an animated picture from another app is still in the video export with a notice`,
  `the svg artwork code loads only when a document needs it`,
  `an animated SVG from the SVG editor plays in a design and moves in its video export`
  (E2E), `an animated svg picture goes to PowerPoint as its still PNG only`,
  `artworkFonts embeds the fonts an svg picture's text names`,
  `an svg picture without text loads no font code`,
  `a page picture hands the rasteriser svg pictures carrying their text's fonts`,
  `a text artwork placed in a design exports to PNG in its own font` (E2E),
  `an SVG editor picture opens in a linked tab as its own svg file`,
  `saving the linked svg replaces the picture as one undoable change and keeps its tracks
and bones`, `the menu offers Edit in the SVG Vector editor on every svg picture with linked
tabs`, `a plain svg picture opens in a linked tab as its own svg file`, `a linked svg opens in the SVG editor whatever editor svg files last used`
  (`apps/web/tests/file-kind.test.ts`),
  `Edit in SVG editor saves the artwork back into the design and undo restores it` (E2E),
  `a plain SVG icon in Slides is edited in the SVG Vector editor and the slide shows the
change` (E2E, `e2e/web/svg-assets.spec.ts`).

## SVG assets

Owner decision, 2026-11-14: the drawings and animations of `apps/svg/samples` (icon sets,
rigged animated characters, loaders, badges and stickers, patterns, maps, small
illustrations, logo reveals, a chart kit) are **SVG assets**, not templates. They are not
in the template gallery (`#/templates`, Home's template shelf, the gallery's counts); they
are a picture source of the editors that place pictures, and the SVG Vector editor opens
them as new documents. The files, manifest, translations and checks are the samples
contract below (Samples, (a)–(f)), unchanged but for the manifest's `animated` field.
The larger library of rigged, recolourable assets drawn from 2026-11-16 has its own
format: [svg-asset-library.md](svg-asset-library.md).

- **The source** (`@gladoffice/svg/samples`): `loadSvgAssets(lang)` gives each asset with
  its name and tags in the reader's language (English where a translation is missing),
  its size, `animated`, its thumbnail and file URLs; `searchSvgAssets(assets, query)`
  keeps the assets that have every word of the query in their names or tags, in the
  reader's language or English; `fetchSvgAsset(asset)` fetches the file and names it
  `<name>.svg`. The picker `@gladoffice/svg/asset-picker` (`AssetPicker.svelte`) is a
  search field over a grid of tiles (the thumbnail, `<img loading="lazy">`, the name and
  the tags); the host passes its strings and the language. Since 2026-11-17 it is in the
  gallery frame, with the categories as its rail ([gallery-frame.md](gallery-frame.md), The
  SVG assets picker). Its module, the manifest and
  every thumbnail load only when a host opens the source, never in a first open (each
  editor's first-open time budget, `tools/check-web-build.mjs`, is unchanged).
- **Design, Slides, Website & App and Video** (`packages/artboard`): the Uploads panel
  (the panel every picture is inserted from) has an **SVG assets** button under the
  upload button; it opens the picker in the panel (the button again closes it).
  Choosing an asset fetches the file and places it as every SVG file is placed
  (`importImageFile`: its own bytes as an `image/svg+xml` data URL, its aspect): into the
  selected empty placeholder, else as a new picture element, as an upload is placed. The
  picture is named after the asset. An animated asset is an animated, `sampled` SVG
  picture (it carries the editor's metadata), so it plays on the canvas and in the show,
  plays in the website export, moves frame by frame in the video export and is a still
  (`artworkStill`) in every still export, as Artwork in Design and Video says; nothing
  new is built for it. Edit in the SVG Vector editor works on it as on any SVG picture.
- **The AI** (the artboard's agent surface, Design, Slides, Website & App and Video):
  `svg_asset_search` (`query`; up to 20 hits: `id`, `name`, `tags`, `style` (a library
  asset's), `animated`, `aspect`; the set styles' assets first; its description gives the
  owner's rule for people, svg-asset-library.md 4, The AI and the people sets) and `svg_asset_insert` (`asset`; `id`, an image element whose picture it
  becomes, cropped as `picture_replace` does; else a new picture element on the current
  page, centred, `width` px wide, default 40 % of the page) as one undo step. They are
  offered in every build, like the source.
- **Docs**: its picture insert offers the same source (docs-insert-ui.md, SVG pictures).
- **The SVG Vector editor:** File › **New from asset…** (in place of New from template…,
  which the SVG Vector editor no longer offers) opens the picker in a shell dialog over
  the current tab (`SvgAssetsDialog.svelte`, loaded on use); choosing an asset opens it in
  a new SVG tab, named `<name in the reader's language>.svg`, whose first save asks where.
  The new link `#/new/svg?assets` opens the same dialog over Home.
- **Since 2026-11-18** the dialog is the shell's SVG asset library at `#/svg-lib`
  (libraries.md); File › New from asset… opens it with `new=` this tab and a chosen asset
  follows its rule (3).
- **Since 2026-12-03** the library's mode dropdown (libraries.md, 3) can insert into any SVG
  Vector tab, and every inserted asset (the Assets button's too; review round 4, which
  removed the `pickSvgAsset` promise) comes as `insertLibraryItem` through the shell's one
  write gate (libraries.md, 3, One write gate) and is inserted as below (`insertAsset`); an
  asset the drawing cannot read is refused and opens as a new file. Acceptance: `a library
asset sent to the SVG editor joins the drawing as one group`, `a file taken by another
window while the item was prepared gets nothing` (`apps/svg/src/store/insert-asset.test.ts`).
- **The SVG Vector editor's Assets button** (owner decision, 2026-11-17; shell.md, Editor
  families › Library button): right after Quick access, **Assets** (tooltip "Insert from
  SVG assets", `data-library-button`) opens the same library in insert mode (the editor
  context's `openLibrary('svg-assets', { insert: true })`). The chosen asset is read as an opened `.svg` is
  (`readSvgFile`, rigged assets included) and joins the drawing as **one group** of
  editable shapes named after the asset: fresh ids, its bones and animation left out,
  centred on the artboard, scaled down to at most 80 % of it, selected, one undo step
  (`apps/svg/src/store/insert-asset.ts`). Closing the dialog inserts nothing. Acceptance:
  `an asset is inserted as one centred, selected group of editable shapes`, `the Assets
button opens the shell library to insert here` (`apps/svg/src/store/insert-asset.test.ts`);
  E2E `svg: the library button sits right after quick access`
  (`e2e/web/quick-access.spec.ts`).
- **Home:** the SVG Vector card's count reads "{n} assets" (`assetCount`) and is a link to
  `#/svg-lib` (handled in-app on a plain click, `plainClick`); the count is every
  asset the picker offers, the samples plus the library (`SVG_ASSET_COUNT`: the manifest's
  length plus the library index's, which the build reads into
  `GLADOFFICE_SVG_LIBRARY_COUNT`, so every import and fetch shows on the next build or dev
  server start; the samples alone in a checkout without the library pack), read when Home
  loads its template counts (idle, not in the first paint). With `FEATURE_SVG` off there is no SVG card.
- **Acceptance:** (`apps/svg/src/samples.test.ts`) `assets load with names and tags in the
reader's language`, `search finds every word in the names or tags, in the reader's
language or English`, `a search with words lists the set styles' assets first, each group in
its own order`, `every asset says whether it moves, as its file does`, `an asset file
is fetched with a name in the reader's language`; (`packages/artboard`)
  `an SVG asset is placed as a new svg picture with its own bytes`, `an SVG asset fills the
selected placeholder`, `svg_asset_search finds assets by name and tag`, `svg_asset_search puts the set styles' people
first, names each hit's style and gives the rule for people`,
  `svg_asset_insert places an asset as one undo step`, `svg_asset_insert puts an asset into
an image element`; (`apps/web/tests`) `the template gallery has no svg category`,
  `New from asset opens an asset in a new SVG tab`, `the svg card counts assets`, `the svg
card counts the library's assets at build time`, `Home's SVG Vector count matches the list
in the SVG assets dialog`; E2E
  (`e2e/web/svg-assets.spec.ts`) `an animated SVG asset plays in a design and exports a
still`, `an animated SVG asset moves in a video export`, `the template gallery no longer
lists the SVG assets`, `Home's SVG Vector card counts assets and opens them`.

## Samples (the SVG assets' files)

The SVG assets (above) are about 40 drawings and animations (some with bones), made on the
Beta samples line (`feat/samples-svg`), and two pointers (`svg-cursor-arrow`,
`svg-cursor-hand`) for software demo videos (video.md, 6, Pointers; 2026-11-15). Until 2026-11-14 they were a category of the
template gallery; they are now SVG assets, and the files keep the contract below, which is
what the samples line delivers and what the hosts read. Their files are served beside the
template files like the music and model libraries'.

- **(a) Where the files go.** Everything is in `apps/svg/samples/`, in git:
  - `samples.json`, the manifest (c);
  - `files/<id>.svg`, one per sample (b);
  - `files/thumbs/<id>.webp`, one per sample (e) (`tools/check-binaries.mjs` allows this
    folder, like the app's own pictures);
  - `translations/<lang>.json` and `translations/pending.json` (d).

  The manifest is bundled into the gallery's lazy chunk (`@gladoffice/svg/samples`,
  `apps/svg/src/samples.ts`; it is small and the gallery's category list needs its ids at
  once); a translations file is a dynamic import per language. Every build copies
  `files/` as it is (`writeMusicLibrary`) into the template files' `svg/` folder:
  `dist-tmpl/svg/` on the template site (`https://tmpl0.gladoffice.com/svg/`) with
  `GLADOFFICE_TEMPLATES_URL`, else `dist/templates/svg/` (`writeSvgSamples`,
  `apps/web/config/music-library.ts`; nothing while there are none). The template site's
  headers and the service worker's template cache apply as for templates; a build with a
  template site always allows it as an image source (the samples, their thumbnails and the
  model library's), also when picture sites serve the template pictures. Dev servers and unit tests read `apps/svg/samples/files/`
  (a `/@fs/` URL). `sampleUrl(id)` and `sampleThumbUrl(id)` (`src/samples.ts`) are the one
  place a build turns a sample into a URL; nothing names a third-party host.

- **(b) A sample file** is the SVG editor's own saved `.svg` (File format, above), written
  by the editor's Save or by `gladoffice svg create` / `svg apply`, never edited by hand
  afterwards (its metadata hash must still match: `artworkProject(text)` is not null).
  Required:
  - artboard: width and height whole px, each 64–2048, the longer side at most 3 times
    the shorter; it equals the manifest's `width` and `height`;
  - frame rate 24, 30 or 60 fps; an animated sample (one track or more) lasts
    500–30,000 ms; static samples (no track) are allowed, as many as wanted (the owner's
    scope, 2026-11-12: about 25 stills, 10 animations and 5 with bones);
  - bones as svg-bones.md makes them; every sample exports to dotLottie, and to Lottie
    with **no export warning**, still or animated (the export writes linear and radial
    gradients as Lottie gradients, so samples can use both);
  - **vector only: no text node and no image node.** The Lottie export skips both with a
    warning (2026-11-12, found while building the check), so the rule above leaves them
    out: a word, a number or a monogram is drawn as paths (the artwork is never
    translated anyway), and a picture is drawn, not placed;
  - self-contained and safe, checked in the file itself (not only through the Lottie
    warnings): no `<script>`, no `on*` attribute, no `<foreignObject>` or other markup the
    editor keeps without drawing it (a foreign node), no clip (`<clipPath>`, `clip-path`),
    mask, filter, `<pattern>` or `<use>`, no `@import`, no `@font-face`; every `href` and
    `url()` is a `#id` fragment;
  - at most 340 KiB (348,160 bytes) per file, all files together at most 6 MB. The
    per-file limit includes the git-friendly project JSON, which brings the scallop
    waves sample to 345,852 bytes;
  - the artwork is GladOffice's own (CC0-1.0, like its other pictures): drawn for the library,
    nothing copied from elsewhere.
- **(c) The manifest** `apps/svg/samples/samples.json`:
  `{ "version": 1, "samples": [ … ] }`, the samples in gallery order. A sample:
  - `id`: `svg-` then lower-case letters, digits and single `-` (`svg-bouncing-ball`),
    unique, never changed (translations are keyed by it); the file paths follow from it
    (`files/<id>.svg`, `files/thumbs/<id>.webp`), so there is no path field;
  - `name`: English, sentence case, at most 40 characters;
  - `tags`: 3–8 English search words, lower case, each at most 24 characters, no
    repeats (template-semantics.md's tag sense: what a user types to find it);
  - `width`, `height`: the artboard's (cards and the size filter read them without
    fetching the file);
  - `thumbTime`: the moment the thumbnail shows, in ms, 0 to the duration (0 for a static
    sample);
  - `animated`: `true` when the file has a track (it moves), else `false`; the check
    compares it with the file (2026-11-14, so pickers and the AI know without fetching);
  - `author`: the model and effort that made it, as templates' `author`
    (`Opus 5.5 high`), for the gallery's Made with filter;
  - `uses` (optional): use-case ids from `packages/templates/uses/uses.json`
    (template-semantics.md, Uses), most fitting first, at most 3;
  - `styles` (optional): style picker ids (template-semantics.md, Styles and looks), at
    most 2.

  No other field. `uses` and `styles` are kept for a later asset filter; nothing reads
  them now. The loader is `loadSvgAssets` (SVG assets, above).

- **(d) Names and tags in 21 languages**, exactly as the model library's (scene3d.md,
  Model library): the manifest is English; `apps/svg/samples/translations/<lang>.json`
  for the 19 translated interface languages (`ar cs de es fr he hi id it ja ko ms nl pl
pt ru th vi zh`), each `{ "license", "names": { "<id>": "…" }, "source": { "<id>":
"<first 12 hex digits of the SHA-256 of the English name>" }, "tags": { "<English
tag>": "…" } }`, keys sorted. zh-TW is generated from zh by `tools/zh-tw.mjs` (an
  optional source, git-ignored), never translated. `translations/pending.json`
  (`{ "pending": [ … ] }`) lists the languages not done yet. A missing name or tag falls
  back to English. The samples line writes English only; the translations are delegated
  (AGENTS.md, Who does what) through the model library's tool, which takes the samples
  with `--samples` (`node tools/model-library/translate.mjs export|merge|check --samples
[<dir>]`; the same checks, "an SVG drawing or animation" in its rules).
- **(e) The thumbnail** `files/thumbs/<id>.webp`: one still frame at `thumbTime`, the
  pose the animation has then (bones included), drawn over the sample's background, or
  over white when it has none (`--background #ffffff`); 480 px on its longer side, the
  other in proportion; WebP, at most 32 KB (32,768 bytes): lossy at quality 80, else the
  first of quality 70, 60 and 50 that fits, else lossless if that fits (a flat pattern
  can be smaller lossless), else the sample is too detailed and is simplified. Made with
  (f): `gladoffice svg export files/<id>.svg --format webp --time <thumbTime>
--width 480 --max-bytes 32768 --out files/thumbs/<id>.webp` (`--height 480` for a
  portrait sample), which takes these steps itself. The check reads the size and the
  pixel size, not the quality.
- **(f) Headless render and export:** `gladoffice svg export` (run from a checkout as
  `node packages/cli/bin/gladoffice svg export …`):

  ```text
  gladoffice svg export <file.svg> --format png|webp|pdf|lottie|dotlottie|gif|apng|animated-webp|mp4|webm|frames
    --out <file|folder> [--time <ms>] [--width <px> | --height <px> | --scale <n>]
    [--ids <a,b> | --artboards]
    [--fps <n>] [--background #rrggbb|none] [--max-bytes <n>] [--force] [--json]
  ```

  - `--ids` (`png`, `webp`, `pdf`, `optimized`): only these layers, or what one artboard shows
    (Export of a part). `--artboards` (the same formats): every artboard under its own name,
    into the `--out` folder or `.zip`; `svg read` lists them as `artboards`. `convert` and the
    MCP tool `convert` take both (`ids`, `artboards`), the artboards always as a `.zip`.
    Acceptance: `svg export --ids writes only those layers, cropped to what they draw`, `svg
read lists the artboards, and svg export --artboards writes each under its name`.

  - `png`, `webp`: one frame at `--time` (default 0) in the animation's pose at that
    time (`frameSvg`, as the editor's PNG export; drawn as an image, its text in the GladOffice
    fonts the CLI has, carried in the frame with the fallbacks of its scripts, else in the
    browser's; a family the drawing has its own `@font-face` of keeps that one);
    the size is the artboard's times `--scale` (0 < n ≤ 4, default 1), or `--width` or
    `--height` px with the other side in proportion; the background is the project's
    (none: transparent), or `--background`. Drawn in a local Chrome, Chromium or Edge,
    as `gladoffice render` (no browser: exit code 4, code `unavailable` with `detail.needs: "browser"`, as there). WebP is lossy at
    quality 80 with alpha. `--max-bytes <n>` caps the file: a WebP steps down to quality
    70, 60 and 50, then lossless, and the first that fits is written (`detail.quality`:
    0.8 … 0.5, or `lossless`); a PNG must fit as it is; when none fits, nothing is written
    (exit code 2, code `resource_limit`, the smallest size in the message).
  - `pdf` (agent Alpha pack, 2026-11-18): the frame at `--time` (default 0) as the
    editor's vector PDF (Export › PDF above: the same `exportPdf`, run in Node, no browser
    needed); its notices are result warnings (code `pdf_export`). Text is outlined from the
    GladOffice fonts the CLI has (the hosted fonts folder, as `render`), else Helvetica.
  - `gif`, `mp4`, `webm`, `frames` (agent Alpha pack, 2026-11-18; audit V10, b-23): the
    animation through the editor's own exporters (`exportMedia`: frames sampled with
    `frameSvg`, the Design editor's encoder module; `exportFrameSequence` for frames), run
    on the CLI's design page in the local Chrome through the shared headless export
    (`formats/headless-export.ts`: a secure page for WebCodecs, progress watchdog, the file
    read back in chunks). Size: `--width`/`--height` px or `--scale` (0 < n ≤ 4), default
    the artboard's size, as the Export dialog starts (video sizes are made even); `--fps`
    (1–120, default the drawing's own, as the dialog); `--background` as for PNG (video and GIF draw a see-through
    ground white, frames keep transparency). `frames` writes one PNG per frame
    (`frame-0001.png` …) into the `--out` folder (created; an existing non-empty folder
    needs `--force`), or the dialog's ZIP when `--out` ends in `.zip`. An MP4 the browser
    cannot encode falls back to WebM as in the app, written beside it as `.webm` with a
    warning. A drawing that does not move is refused (`invalid_argument`, "add animation
    first: svg apply setKeys"), as the dialog disables those tabs; no browser: exit code 4,
    code `unavailable`.
  - `apng`, `animated-webp` (Beta, owner 2026-11-12): the Export dialog's APNG and Animated
    WebP (Export, APNG and animated WebP above) through the same `exportMedia` on the
    design page, with the GIF's options; transparency kept (`--background none` or a drawing
    without a ground), the drawing's Loop. The APNG is named `.apng` or `.png`, the WebP
    `.webp`. `convert` takes `--to apng`, and `--to webp --animated` for the animated WebP
    (`--to webp` alone stays one frame; MCP: the `convert` tool's `animated`); `--animated`
    with another target is refused. Acceptance (`packages/cli/tests/svg-export-media.test.ts`):
    `svg export names APNG and animated WebP files, and --animated is only for svg→webp`,
    `svg export --format apng|animated-webp writes every frame, the Loop and the transparency`.
  - `lottie`: the editor's Lottie JSON; `dotlottie`: the `.lottie` container. Both are the
    app's headless export (`exportSvgAs` in `apps/svg/src/io/headless-export.ts`, the
    Export dialog's `lottieText` and `dotLottieBytes`), the one path for `svg export` and
    the `convert` route, so the files are the app's byte for byte: the JSON indented by two
    spaces, the dotLottie's animation id from the input file's name without `.svg`, as the
    editor names it from the tab (parity, 2026-11-18; before, the CLI wrote compact JSON
    and took the id from the drawing's title). Each export warning is a result warning
    (code `lottie_export`), listed under `warnings` with `--json`; the exit code stays 0.
    Acceptance (`packages/cli/tests/svg-export.test.ts`): `svg export writes Lottie and
dotLottie as the app's headless export`.
  - The input must be an SVG editor file or an SVG the editor imports (a notice as for
    `svg read`); the output's extension must match the format; an existing output needs
    `--force`.
  - `gladoffice svg read <file.svg>` already prints the size, layers, bones, tracks,
    duration and fps.
  - **`convert` routes** (`packages/cli/src/exports/svg-routes.ts`, the CLI's
    headless export routes): `.svg` → `pdf`, `png`, `webp`, `gif`, `mp4`, `webm`, `json`
    (Lottie), `lottie` (dotLottie), `svg` (Optimized SVG) and `zip` (the frame sequence as the
    dialog's ZIP). Each route runs `svg export` itself with the same options (`--time`,
    `--width`, `--height`, `--scale`, `--fps`, `--background`, `--max-bytes`, `--svgo`;
    `--resolution` sets the output height in px, `page` the artboard's; CLI/MCP parity,
    2026-12-06).
  - **MCP** (decision, agent Alpha pack 2026-11-18): no `svg_export` tool; the `convert`
    tool takes these routes with `svg export`'s options as its `time`, `width`, `height`,
    `scale`, `fps`, `background`, `max_bytes` and `svgo` fields (2026-12-06), so the tool
    count stays as it is and agents learn one export door. `guide("svg")` names it.
    Acceptance (`packages/cli/tests/mcp.test.ts`): `the MCP convert tool exports an SVG to
PDF`; (`packages/cli/tests/svg-export.test.ts`): `convert runs svg export with its
options: Lottie JSON, a PDF's time, a frame's size`.
  - Acceptance (`packages/cli/tests/svg-export-media.test.ts`): `svg export writes a
vector PDF without a browser`, `svg export --format gif|mp4 runs the editor's exporter
in the browser` (skipped without a browser), `svg export --format frames writes a folder
of PNG frames` (skipped without a browser), `svg export refuses video for a drawing that
does not move`, `convert routes .svg to pdf and the media formats`.

- **The check:** `bunx vitest run src/samples.test.ts` in `apps/svg` checks every sample
  against (a)–(e) (the manifest's fields and limits, a file and a thumbnail per sample
  and nothing else in `files/`, the metadata, the artboard, fps and duration, the
  content rules, the Lottie warnings, the sizes, the thumbnail's WebP header and size,
  the translations outside `pending.json` complete and fresh). It passes with an empty
  manifest; the samples line runs it before every commit.
- Acceptance: (`apps/svg/src/samples.test.ts`) `every sample keeps the samples
contract`, `sample URLs follow the template files in a build and the package otherwise`;
  (`packages/cli/tests/svg-export.test.ts`) `svg export writes Lottie and dotLottie with
the export warnings`, `svg export draws a frame at a time as PNG and WebP` (skipped
  without a browser), `svg export refuses a format its output name does not have`,
  `svg export steps the WebP quality down to fit --max-bytes, then lossless, else fails`;
  (`apps/web/tests/template-site.test.ts`) `writes the svg samples beside the template
files`; E2E (`e2e/web/svg.spec.ts`) `File › New from asset in the SVG Vector editor
applies an asset in the blank SVG tab`.

## Owner decisions from the usability review (2026-11-12)

The review (2026-11-12, Chromium, laptop and phone sizes) found the editor tidy but not
yet easy for a first-time user. Everything it lists that needed no approval is being
built; the owner decided the rest (Tom, 2026-11-12). Each item gets its own spec bullet
and acceptance tests when it is built.

- **Approved, to build on beta:**
  1. **Boolean operations** (Union, Subtract, Intersect, Exclude) in the Edit menu and as
     four buttons in the multi-selection section of Properties, beside Align, through the
     existing `agent/boolean.ts` as one undoable command.
  2. **Artboard settings:** with nothing selected, Properties shows the artboard's width,
     height and background (a colour or None) in place of "No selection". New documents
     are white, and the canvas, every export and the export preview agree on the
     background.
  3. **Place image:** File › Place image…, a picture file dropped on the canvas, and a
     pasted picture become an image node (`createImage`).
  4. **Snapping with guide lines:** while moving or resizing, edges and centres snap to
     other objects' edges and centres and to the artboard's edges and centre, with guide
     lines shown; View › Snap turns it on and off (on by default, per tab; Editing,
     Snapping).
  5. **Phone layout:** below about 720 px the inspector (Properties, Layers, Bones) becomes
     a panel under the canvas, opened and closed by a button, so the canvas keeps the
     width.
  6. **Bones panel:** each bone lists its attached parts under it, and selecting a bone
     highlights its parts on the canvas ([svg-bones.md](svg-bones.md)).
  7. **`.svg` opens in the SVG editor by default** on beta (Shell, Editor choice).
- **dotLottie** (owner decision, 2026-11-12): the SVG editor exports dotLottie (`.lottie`)
  beside Lottie JSON; the SVG line owns Lottie and the container (`@gladoffice/svg/dotlottie`).
  Design and Video get no dotLottie entry of their own, and a whole Design or Video document is
  not exported as dotLottie. A placed SVG editor picture reaches that export through Edit in
  SVG editor (Artwork in Design and Video; owner decision, 2026-11-12).

## Acceptance

Unit (`apps/svg`), shell (`apps/web/tests`), E2E (`e2e/web/svg.spec.ts`):

- `svg opens, edits and saves` (E2E)
- `an svg opened and saved without edits returns its original bytes`
- `an animated svg round-trips through save and open`
- Loop: `a drawing with Loop off saves an animation that plays once and holds its end`
  (`io/svg-file.test.ts`), `Loop beside duration and fps toggles the document's loop as one
undo step` (`Timeline.ux.test.ts`), `setTiming sets the loop` (`agent/svg-ops.test.ts`),
  `the dotLottie manifest says whether the animation loops` (`dotlottie.test.ts`),
  `artworkClock holds the last frame of a drawing that plays once` (`artwork.test.ts`),
  `a GIF of a drawing that plays once does not repeat` (`io/video-export.test.ts`)
- `two svg tabs keep separate documents and undo histories`
- `a circle round-trips as a circle with no identity transforms`
- `a drawn circle saves as a circle and a drawn ellipse as an ellipse`
- `an svg edited outside the editor opens from its markup, not stale metadata`
- `SVG editor follows language and theme live` (E2E)
- `an svg opens in the SVG editor by default and File › Open with offers Code & Text and Image`
  (`apps/web/tests/file-kind.test.ts`; E2E
  `an SVG opens in the SVG editor and Open with offers Code & Text and Image`)
- `Home shows the SVG card and it creates a blank drawing` (E2E)
- `the svg kind has its tile, tab icon and File button colour`
  (`apps/web/tests/kind-colours.test.ts`, `e2e/web/kind-colours.spec.ts`)
- `the SVG editor stays out of the initial shell` (`tools/check-web-build.mjs`)
- `a disabled control takes the suite's disabled look`
- Hit areas (Look): `canvas handles sit on transparent hit targets with their data attributes`
- Text contrast (Look): `the blanket button rule leaves the primary button its on-accent
text` (`styles/dialog-frame.test.ts`), `ruler labels sit on the ruler surface: the ticks
draw their line as a border`, `the auto-key record state is the danger fill with its text
colour in both themes`, `the canvas hints take secondary text that reaches 4.5:1 on the
canvas`, `the timing fields take the number field look, with no spin buttons`
  (`styles/contrast.test.ts`)
- `a coarse pointer raises the canvas hit targets to 44 px`
- `a yellow handle has the hit target of the other handles` (`HitAreas.test.ts`)
- `a small selection hides the edge handles of its short side`
- `panel and timeline controls are 24 to 28 px`
- `a coarse pointer raises buttons and rows to 44 px`
- `a coarse pointer always shows layer eye and lock`
- `a coarse pointer grows the transport row to fit its buttons`
- Phone layout (Look): `below 720 px the inspector is a band under the canvas`,
  `below 720 px the timeline label column is 160 px` (`styles/phone.test.ts`), `the
timeline reads its label column width from CSS` (`Timeline.layout.test.ts`), `the Inspector button opens and closes the inspector`
  (`SidePanel.test.ts`), `on a phone the canvas keeps the width and the inspector opens
under it` (E2E)
- `bring forward, send backward, to front and to back reorder within the parent`
- `Ctrl+] and Ctrl+Shift+[ change the stacking order`
- `Ctrl+X cuts the selection`
- `Ctrl+A selects every visible unlocked top-level layer`
- `the arrow keys nudge the selection by 1 and by 10 with Shift`
- `Ctrl+Y redoes`
- Snapping (`model/snap.test.ts`): `an edge or centre within the threshold snaps to the
nearest target`, `nothing snaps beyond the threshold`, `a guide spans the shapes it lines
up with`; (`hooks/CanvasInteraction.snap.svelte.test.ts`): `a move snaps to another shape's edge
and shows a guide`, `a move snaps to the artboard centre`, `a resize snaps the dragged
edge`, `Ctrl suspends snapping and View › Snap turns it off`, `the guides go when the drag
ends`
- Move modifiers (`hooks/CanvasInteraction.snap.svelte.test.ts`): `Shift constrains a move to its
axis`, `Shift-dragging a shape that is already selected moves it along its axis`,
  `Alt-drag duplicates and moves the copies as one undo step`, `an Alt-click without a
drag copies nothing`
- Place image: the seven tests listed under Editing (`store/place-image.test.ts`)
- Boolean operations (`store/boolean-actions.test.ts`): `union of two overlapping shapes is
one path with the bottom-most shape's style and place, as one undo step`, `subtract takes
the upper shapes from the bottom-most one`, `text and images do not take part and stay`,
  `the result alone is selected`, `an empty intersection changes nothing and says so`;
  (`agent/boolean.test.ts`): `the menu and the AI op combine the same layer types`;
  (`PropertiesPanel.test.ts`): `the boolean buttons are disabled with fewer than two shapes
and say why`; (`MenuBar.svelte.test.ts`): `Edit offers Union, Subtract, Intersect and
Exclude for two shapes`
- `the shortcuts dialog lists the move modifiers`
- `a right-click on a shape selects it and opens the layer menu`
- `the context menu stays inside the window`
- `one layer aligns to the artboard`
- `the wheel pans and Ctrl+wheel zooms`
- `Ctrl+0, Ctrl+Alt+0, Ctrl+Alt+1, Ctrl+1 and Ctrl+= set the zoom, by key code and wherever focus is in the editor`
- `the zoom group reads −, slider, +, percentage, Fit width and Fit width & height`
- `the zoom bar has Hand and Zoom before Zoom out and the rail has no Hand` (`hooks/edit-commands.test.ts`)
- `the Zoom tool zooms in about the pointer, Alt-click and the Zoom out mode zoom out` (`hooks/tools-and-keys.test.ts`)
- `H chooses Hand and Z the Zoom tool` (`hooks/tools-and-keys.test.ts`); E2E (`e2e/web/svg-view-tools.spec.ts`): `the SVG zoom bar's Hand and Zoom choose the tools, and H and Z still do`
- The Inkscape-style handles in a browser (Rotate handle, Shape handles, Canvas focus, Pen,
  Basic shapes), E2E (`e2e/web/svg-handles.spec.ts`): `the rotate handle shows the rotate
cursor`, `a rectangle's size and corner handles resize and round it`, `an ellipse's radius
handles and its arc handles make an arc and a slice`, `Escape after a press on the canvas
leaves the focus ring off`, `a double-click with the Pen adds its point and closes the shape`,
  `a Basic shape is inserted and its yellow handle changes it, also when pressed beside the
diamond`
- `the pen draws a line to the pointer between clicks`
- `Ctrl+Z and Backspace remove the last pen point`
- `the active drawing tool shows its hint`
- `entering Animate turns auto-key on and Design turns it off`
- `auto-key writes a start key at 0 with the old value when it creates a track later`
- `a mode change fits the artboard into the view`
- `the timeline is as tall as its rows, between 120 px and a third of the editor`
- `dragging the timeline edge resizes it`
- `the tool rail scrolls when the window is short`
- `the export dialog fits the window with its footer in sight`
- `export tabs run SVG, PNG, then the animated formats, and say why video is off`
- `export options that do not apply are hidden`
- `the export file name is the tab's name, with -animated for the animated SVG`
- `a frame export says Preparing until its first frame`
- `the export preview runs no script`
- dotLottie (`dotlottie.test.ts`): `a dotLottie file holds the manifest, the animation and
its images`, `toDotLottie round-trips the Lottie JSON`, `artworkToDotLottie writes an SVG
editor file's animation`, `dotLottieAnimation reads a version 2 container and rejects
other files`, `the id is the name in letters, digits, - and _`, `artworkToDotLottie is null for an svg without the editor's
metadata`, `the dotlottie entry imports neither Svelte nor the artboard`;
  (`ExportDialog.test.ts`): `the dotLottie tab saves a .lottie with the Lottie warnings`;
  (`utils/file-operations.test.ts`): `Import Lottie opens the first animation of a .lottie
file`; E2E (`e2e/web/svg-export.spec.ts`): `an SVG exports to dotLottie with its manifest`
- Text in exported SVGs (`io/svg-text-export.test.ts`): `embedded fonts carry only the
font slices the text needs`, `every character of the text is in an embedded face`,
  `outlines leave no text element`, `outlines apply letter-spacing and keep other units as
text`, `font names only equals the plain export`, `a family
the export cannot carry stays a name and is reported`, `each font scope carries its
characters`; (`ExportDialog.test.ts`): `the
text choice shows only for the SVG tabs and is remembered`, `raster exports carry the
embedded fonts`; E2E (`e2e/web/svg-export.spec.ts`): `an SVG export embeds fonts,
converts text to outlines or keeps font names`
- `the ruler seeks to the nearest frame`
- `ruler labels read 0:00.5`
- `keyframe labels give whole milliseconds`
- `the auto-key button shows its label`
- `the easing label on a segment opens the easing menu`
- `No keyframes yet shows once`
- `a disabled Add node says how to add a point`
- `the playback shortcuts hint sits in the transport bar`
- `a new document is white and Add stroke gives a dark stroke`
- `with nothing selected Properties edits the artboard size and background in undoable steps`
- `the artboard background is written to every export and read back on import`
- `a background of None exports transparent and imports as None`
- `the transform section shows full labels with Skew and Scale under More`
- `the colour popover flips above its swatch when there is no room below`
- `Escape in the colour picker closes it and keeps the selection`
- `Escape closes the Edit menu and hovering another menu opens it`
- `renaming a layer selects its old name`
- `a double-click on text edits it in place as one undo step`
- `a double-click on a small selected text edits it through its handles`
- `the drawing shows what is typed while the box is open, and the old text after Escape`
- `Escape or an empty input keeps the old text`
- `an untouched box commits nothing, so an undo while it is open stays undone`
- `a change to the layer's text from outside ends the edit without committing`
- `a layer replaced, moved, hidden or locked from outside ends the edit without committing`
- `deleting the layer being edited closes the box and gives the focus to the canvas`
- `a press inside the box keeps it open`
- `Enter and Escape while an input method composes leave the box open`
- `the edited layer's selection handles are hidden while its box is open`
- `a font family is set as one property, never as style text`
- `a double-click on a canvas control over a text does not edit the text`
- `the box follows its layer as drawn while the playhead moves`
- (`src/hooks/text-edit-box.test.ts`) `the box's baseline starts at the text's anchor at any
zoom`, `a turned and scaled text keeps its turn in the transform and its scale in the type
size`, `a new centred or end-anchored text is shifted by its share of the box, caret room
aside`, `over a drawn text the box spans the drawn run, whatever its anchor, direction or
textLength`, `a new text's baseline is where CSS puts it: half the leading plus the
ascent`, `a drawn text's box is measured from its drawn run and its resolved font`,
  `repeated spaces typed in the box keep the caret on the drawn letters`, `line breaks in the
file's text, which the box leaves out, take no caret place`, `a text set to a length
by spacing puts the caret between the drawn letters`, `a squeezed text's caret reaches the end
of its drawn run`, `right-to-left letters, and a browser without the letters' places, keep the
input's caret`; (`CanvasStage.test.ts`) `the caret and the selection are drawn at the letters of
the drawing`, `the box is measured again when the text's font finishes loading`, `a keystroke
looks up only the edited layer`; E2E
  (`e2e/web/svg-text-edit-position.spec.ts`, the selection's handles shown, the ink of each
  text before and while it is edited, within 1 px, and of the box's own letters, within
  2 px, in an imported file with sans, serif and monospace, bold and italic, sizes 13 to
  30, start, middle and end anchors, `dominant-baseline`, `letter-spacing`, a turned and
  scaled text, one in an unevenly scaled group, a right-to-left text and one stretched by
  `textLength`): `the editing box draws the text where the drawing
shows it at 100 %`, `… at 195 %`, `… at 51 %` (100 % and three zoom steps in and out),
  `the caret stands at the drawn letters where the box lays its own out otherwise` (within
  1 px, a one-letter text at 10 % included)
- `the font button opens the shared font picker and picks a family`
- `the font picker opens above its button when there is more room there`
- `weight is Regular or Bold and alignment is Left, Center or Right`
- `the gradient angle sets from and to across the shape's box`
- `a gradient angle preset turns the line`
- `the Fill picker sets a colour by hex or swatch, a gradient with stops, or none`
- Radial gradients: `a radial gradient exports as radialGradient with its centre, radius
and focal point`, `a radial gradient without a focal point writes no fx or fy`, `a
radial gradient imports from userSpaceOnUse and objectBoundingBox`, `a radial gradient
with a gradientTransform or href keeps the original fill`, `a radial gradient
round-trips through export and import`, `a radial gradient in a project file reads back`,
  `the Lottie export draws a radial gradient in its first stop with a warning`,
  `setStyle takes a radial gradient fill and svg_read shows it`, `a radial gradient with
radius 0 is refused`, `a linear gradient may carry type linear`, `a boolean result keeps
a radial gradient in place`, `Radial in the Fill picker centres a gradient in the shape's
box`, `the radial centre and radius fields edit the gradient`
- `the canvas shows no focus ring after a press`
- `the Node tool wears the spline pointer and point types are labelled`
- `distribute shows disabled with two layers`
- `shortcut labels show Ctrl or ⌘ for the platform`
- `the shortcuts dialog is grouped`
- `View shows Shift+A once`
- `an animation exports to MP4, WebM, GIF and a frame sequence with the planned frame
count` (E2E: the ZIP also holds the sheet and atlas JSON, and the sheet's cells are the
  frames)
- Sprite sheet (`io/frames-export.test.ts`): `a sprite sheet lays frames on an even grid
with 2 px gaps`, `a sheet over 4096 px splits into pages`, `the atlas JSON names every
frame with its rect and duration`, `a travelling motion is drawn in place on the sheet with
its speed in meta`; `library/motion.test.ts`: `a travelling motion shifted by its root
travel stays in place with its feet on its legs`
- Artwork in Design and Video (that section names the rest): `an svg file becomes a
picture with its own bytes and aspect`, `artworkStill takes CSS and SMIL animation out
of an svg picture`, `a video export draws an SVG editor picture at its clock for every
frame`, `a Lottie file dropped on the canvas becomes an animated svg picture`, `an
animated SVG from the SVG editor plays in a design and moves in its video export` (E2E)
