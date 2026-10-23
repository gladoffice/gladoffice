<!-- SPDX-License-Identifier: Apache-2.0 -->

# Agent surfaces for Code & Text, Design and Slides

Phase 9b item C3. Code & Text (`apps/code`) and the artboard editor (Design, Web &
App and Slides, `packages/artboard`) expose the shared
[`AgentSurface`](agent-rpc.md) on `EditorHandle.agent` when the shell supplies an
`agentSessionId`. The shell dock already decides availability from the mount's
`agent-ready` announcement, so no dock change is needed: the "not available in this
editor yet" state disappears for these editors because the handle now has a surface.

## Shared catalogs (one source of truth)

- Text ops (`replaceLines`, `insert`, `replaceText`, `applyDiff`) live in
  `apps/code/src/agent/text-ops.ts`. Design ops (`addElement` … `fillFields`) and
  `describeDesign` live in `packages/artboard/src/agent/design-ops.ts`. Both are
  DOM-free and Node-free; the CLI wraps them with file I/O, CLI errors and its
  `node:crypto` fingerprint. The CLI/MCP behaviour, op list and schemas stay as they
  were.
- Generic catalog helpers (`signatureOf`, `didYouMean`, `compactSchema`,
  `opsSchemaFromCatalog` for schema catalogs, the op failure shape) live in
  `packages/platform/src/op-catalog.ts`, a subpath export that the shell index does
  not re-export.
- The template validator's pure rules live in
  `packages/templates/scripts/validate-rules.mjs`; `validate-core.mjs` adds the Node
  catalog loader and template-asset checks. The browser catalog takes the
  GladOffice font manifest and the shape library; `asset:` images are not
  available in a document and are reported.
- The rules know every element type the editor makes: text, shape, line, image,
  group, table, chart and media (tables, charts and media get shape checks only:
  grid sizes, chart type and series, media kind and an inline or blob source). A
  saved document of any kind (design, site, app, deck) may name fonts that are not
  GladOffice fonts, such as a device font ([fonts.md](fonts.md)): each is a warning
  (code `font`: the device face draws it where installed, others may see a
  substitute) and its script coverage is not checked. A GladOffice font may keep words
  in another script among letters it draws (the script fallback draws them,
  [fonts.md](fonts.md)). Templates still need GladOffice fonts: any other family is an
  error. Validation returns errors and warnings
  separately; element IDs and values never determine severity. `design_check`,
  `gladoffice design check` and `gladoffice design apply` use the same verdict (a font
  warning never blocks an apply). Acceptance:
  `a deck with a table, a chart and a video passes design_check`,
  `a design may use a device font with a warning; a template may not`
  (`packages/artboard/src/agent/validate.test.ts`,
  `packages/templates/src/elements-validate.test.ts`, `packages/cli/tests/design.test.ts`).
- In-app tools that share an MCP name (`text_read`, `text_apply`, `design_read`,
  `design_apply`, `design_check`) expose the same `ops` schema the MCP server
  derives from the same catalog (op names for design, typed ops for text; Guides and
  the token budget, below). Both have a `guide` read tool of the same name with an
  input of their own: the in-app one takes a topic of the open editor, the MCP one a
  domain and a group. The MCP tools take a `file` path; the in-app tools
  act on the mounted document and its captured selection instead. MCP-only:
  `design_create` (writes a new file). In-app only, because they need the live
  editor or are generation tools: `write_design`, `restyle_design`,
  `add_slide`, `set_slide_notes` (the CLI has no item engine, so `restyle_design`'s
  design items stay in the app; `gladoffice guide style <style-id>` prints a style's
  brief, Design items and the AI below). The template tools `template_search`, `apply_template` and
  `write_content` ([ai.md](ai.md), Content first and template tools) are in both
  with the same input; the MCP `apply_template` and `write_content` add `file`
  (`template_search` reads the catalogue, not a file).

## Guides and the token budget

Every dock request carries the tab's tool definitions and system prompt, and every
harness loads the MCP tool list into its context, so both stay small: tools are
advertised by name and a short description, and the model reads the fields of a group
when it first needs them. Validation is unchanged: every op and tool input is checked
at apply time against its full schema, and a rejected op says which guide topic has
its fields (design: `Usage: … (fields: guide <topic>)`; the CLI: `gladoffice guide
<domain>`).

- **One guide tool per editor.** Docs, Sheets, Design/Website & App/Slides and PDF have a
  read tool `guide {topic}` built by the shared `guideTool` and `readGuide`
  (`@gladoffice/platform/op-catalog`). Its description lists the topics with one line
  each; a topic answers its ops or tools with their fields (JSON schema with the field
  descriptions), notes and examples; an unknown topic is refused with the topic list
  and a did-you-mean. Code & Text has four small ops and keeps its typed schema and no
  guide.
- **Op catalogs by name.** `design_apply` advertises its `ops` as `{op: enum}` items
  (`opNamesArray`) and lists the ops of each topic in its description; the topics are
  the catalog's groups (`opGroupTopics`; the element fields join `elements`). Sheets'
  `propose_operations` lists its ops by guide in its description as before; its guides
  (writing, formatting, layout, …) are the topics (the tool was `load_guide`).
- **Long tools compact.** A tool assigned to a topic is advertised with its first
  sentence, `Fields and rules: guide <topic>.` and its top-level fields only
  (`advertisedTool`: names, types, enums and required; nested objects are a bare
  `object`); the topic holds its full description and schema. Docs: `ops` (the
  apply_ops reference that was in the system prompt: targets, every op signature,
  recipes and known mistakes), `page`, `styles`, `objects` and `review`; PDF: `markup`,
  `forms`, `signature`, `page-files`, `content`, `decoration` and `file`. Topics list
  only the tools the tab offers now.
- **Prompts.** Each editor's system prompt tells the model to read the topic before the
  first op or tool of it.
- **The CLI and MCP.** The MCP `docs_apply`, `sheet_apply`, `slides_apply`,
  `design_apply` and `create_pptx` advertise their ops by name; the MCP `guide` tool and
  `gladoffice guide <domain> [group|op]` return each group's fields (design prints its
  typed signatures), and `guide <domain> --json` keeps each op's JSON schema. The
  `--compact-schemas` option is gone: the default is smaller than it was.
- **Budgets** (bytes of `JSON.stringify(manifest)` or of the MCP `tools/list` result;
  about 4 bytes a token), measured 2026-10-17 with every optional tool offered:

  | Catalog                        | Before   | After   | Test limit |
  | ------------------------------ | -------- | ------- | ---------- |
  | MCP tool list (35 tools)       | 113.6 KB | 45.9 KB | 48 KiB     |
  | Docs                           | 57.1 KB  | 32.7 KB | 36,000     |
  | PDF                            | 35.2 KB  | 23.7 KB | 26,000     |
  | Design, Website & App, Slides  | 27.4 KB  | 12.3 KB | 14,500     |
  | the same, styled, with a brief | —        | 14.9 KB | 15,500     |
  | Sheets                         | 14.2 KB  | 14.1 KB | 15,500     |
  | Code & Text                    | 2.8 KB   | 2.8 KB  | none       |

Acceptance:

- `guide answers a topic, refuses an unknown topic with the list and a did-you-mean`,
  `ops are advertised by name and their fields are in the guide`,
  `a guided tool is advertised with its first sentence and a compact schema`
  (`packages/platform/tests/op-guide.test.ts`)
- `the Docs guide answers the apply_ops reference and the fields of a guided tool`,
  `every registered op is documented in guide ops and named in the apply_ops tool description`,
  `the PDF guide spells out what the compact tools leave out; inputs are still checked in full`,
  Sheets `executeWorkbookTool: guide`
- `the artboard manifest stays within its byte budget`, `the Docs manifest stays within
its byte budget`, `the PDF manifest stays within its byte budget`, `the Sheets manifest
stays within its byte budget`
- MCP: `ops are advertised by name and their fields are in the guide`,
  `emits no schema construct that Gemini or strict clients reject, within the size budget`
  (`packages/cli/tests/mcp.test.ts`)

## Lifecycle

Both editors build their surface with `createAgentSurface` from
`@gladoffice/platform/agent-surface` ([agent-rpc.md](agent-rpc.md)): selection
capture, one active run, serialized calls and error sanitizing. Editors supply only
a host: prompt, tools, bounded context, selection, tool execution and run undo.

## Code & Text

- Context: file name, encoding, line ending, line count, the first lines numbered
  (bounded) and the captured selection (line range and bounded text).
- `text_read {from?, count?}` pages numbered lines, at most 400 lines or 24,000
  characters per call, and says where the next page starts.
- `text_apply {ops}` validates the whole batch with the shared `applyTextOps`, then
  installs one CodeMirror transaction (common prefix and suffix trimmed) isolated in
  the editor history, so Ctrl/Cmd+Z undoes it too. Encoding, BOM and line endings
  stay with the mount's save path.
- Run undo: CodeMirror joins history events only by time, so each `text_apply` is
  one isolated history event and a run is that run's events. "Undo run" undoes them
  with the editor's own undo while the document and history still end with them;
  after a later edit it answers `not-latest`.

## Design and Slides

- Edits are refused in Slide Master view.
- Context: name, kind, size, page count, current page and the selected elements.
  `design_read {page?}` returns `describeDesign` (bounded; a large document asks for
  a page); decks add each slide's layout, notes and hidden state and the layout list.
  Each page shows its page role and each element its role (`title`, `subtitle`,
  `body`, …; template-semantics.md) when it has one, so the model can write the text of
  a role with `setText` without touching its look.
- `design_apply {ops}` runs the shared ops atomically on an immer draft of the
  current document and installs the result with one `mapDocument` (one undo step).
  A batch that adds validator errors (a remote picture, a fill that is not a colour)
  is refused with them and changes nothing; errors the design already had stay
  allowed (page numbers aside). `gladoffice design apply` refuses to write the same way.
  The op schemas take plain colours only (fills, gradient stops, text and run colours).
  Optional rendering styles, picture fills and nested table/chart styles are checked
  too, before any edit is installed. Shape `setFill` replaces picture and pattern
  fills, matching the manual fill control. Imported default shapes keep only the
  supported default style fields, so inserting a shape cannot inherit hidden resource
  URLs from a file.
- Fields: `updateElement.set`, `addElement.element` and `write_design` elements take
  only the fields an element of their type has in the editor's controls, each value
  checked by the op schema (`design-ops.ts`, `SETTABLE`): position and size,
  rotation, opacity, name, hidden, locked; text style and list fields; shape, line and
  picture fields; a table's text style, padding and border; a clip's loop and volume.
  `text` and a shape's `fill` go through the editor's setters (runs cleared, picture
  and pattern fills replaced). Everything else is refused with the op that writes it:
  animations (`addAnimation`, `setAnimation`, `removeAnimation`), effects
  (`setEffects`), links (`setLink`), picture fills (`setImageFill`), runs
  (`setRichText`), table cells and charts (their ops), ids, types and children. The
  published schema of `set` and `element` stays small (the field list is in
  `guide elements` in the app and `guide design elements` in the CLI); the fields are
  checked as the op runs.
- **Units and ranges.** `guide elements` lists each field with its unit and range where
  it has one (`letterSpacing (em, -1..2)`, `fontSize (px, 6..600)`, `lineHeight (× the
font size, 0.5..4)`, `rotation (degrees)`, …), and a refused value names the field, its
  unit and its range: `set.letterSpacing: Too big: expected number to be <=2
(letterSpacing: em, -1..2)`; a string where a number goes says so the same way
  (`a refused field names its unit and range`).
- **Your own ids.** `addElement`'s `element.id` names the new element (unique in the
  document, else the op is refused); later ops of the same batch may target it, so a
  batch that adds a card and styles it needs no second call. Each record of a batch
  answers in op order, `created` being the new id (`addElement takes the caller's id and
later ops of the batch use it`).
- Ops beyond elements (one catalog for the dock, the bridge and the CLI; names and
  shapes follow `packages/pptx-ops` where they fit; px and page refs instead of EMU
  and slide targets). Each runs the editor's own edit, the code the UI command runs:
  - Arrange (`utils/arrange.ts`, the store's commands): `reorderElement {ids, dir}`,
    `groupElements {ids}`, `ungroupElement {id}`, `alignElements {ids, mode, to?}`,
    `distributeElements {ids, axis}`, on top-level elements of one page (a group child
    is refused: its group moves it).
  - Layout helper: `arrange {ids, layout, box?, gap?, columns?, fit?}` places elements in
    order in equal cells of a box: `row` (one row), `column` (one column) or `grid`
    (`columns` per row, default the square root of the count rounded up). `box` (page
    px, default the elements' bounding box), `gap` (px between cells, default 24). With
    `fit: true` (the default) each element takes its cell's size (a group keeps its own
    size: its children are not scaled); with `fit: false` each keeps its size and sits at
    its cell's top left. Cards, timelines, logo rows and numbered lists need no
    hand-computed coordinates. It places once (stored geometry); auto layout
    (`auto-layout.md` on `feat/responsive-web`) is the live layout for websites
    (`arrange places elements in a row, a column and a grid inside a box`).
  - `renameDocument {name}`: the document's name, which is the tab's title and, for a
    document never saved, the file name of its first save (`<name>.glad`, or the Save
    As format's extension); a saved document keeps its file name until Save As
    (`renameDocument renames the document and its first save`).
  - Format: `setEffects {id, shadow?, glow?, softEdge?, reflection?}` (null removes
    one; shadow presets are the Shadow gallery's, sized to the page; text takes a
    shadow only), `setImageFill {id, picture}` and `setLink {id, link}` (a URL is
    normalized as the Link box does; `{page}` links a page by index or id).
  - Pictures (`setImageFill`, `setBackground.picture`) are an embedded `data:image`
    URL or the picture of an image element already in the document; nothing is fetched.
  - Tables and charts (`utils/table.ts`, `chart/data.ts`): `addTable` (Insert ›
    Table's size, centred, optional cell text and style), `setTableCell`,
    `tableStructure`, `tableMerge`, `setTableStyle`, `addChart` (Insert › Chart's
    size, the data given), `setChartData`. Both chart ops take the chart style fields
    (`lineWidth` 0.5–24, `barRadius` 0–0.5, `gridColor`, `fontSize` 8–120, `marker`;
    [editors.md](editors.md) › Charts › Style fields) within the ranges `.glad` keeps;
    a value outside them is refused, and `setChartData` removes a field with null.
  - Animations (the Animations pane's edits, `animation/effects.ts`,
    `animation/timeline.ts`): `addAnimation` (after everything on the page; the
    element's first effect plays with the page, later ones on a click; default
    durations as the gallery's), `setAnimation`, `removeAnimation`,
    `reorderAnimation` (the pane's arrows: a step one place earlier or later) and
    `setTransition` (effect, duration, advance timing, optionally to every page).
    Media effects are for clips, `byParagraph` for text boxes, a motion path needs
    its path data.
  - Slides and document: `setSlideLayout` (Change Layout), `moveSlide`, `setHidden`,
    `setBackground` (Format Background: reset, fill, picture, hide background
    graphics, Apply to All), `applyTheme` (Design › Themes: a built-in theme and
    colour or font overrides), `findReplace` (Replace All, optionally one page),
    `applyHeaderFooter` (the dialog; unset fields keep what the slide shows),
    `addSection`, `renameSection`, `removeSection`, `moveSection`.
  - `design_read` shows what these change: each page's transition, advance timing,
    background picture and animation play order (`animationSteps`, the steps
    `reorderAnimation` counts), each element's animations, effects, picture fill,
    table cells and chart data, the sections and a deck's theme.
- The validator knows every animation effect the editor plays (entrance, emphasis,
  exit, media, motion path; 0–20000 ms, as an imported Appear is an instant fade) and
  checks every effect of an element, not only the first; an empty layout placeholder
  or field box (an automatic date) is not empty text. An error the design had stays
  allowed when an op only changes the value it quotes (renumbering an imported
  animation's order).
- An op that removes the page on show (a page, a section with its slides) shows the
  last page left.
- Slide Master view stays read-only to the agent: there are no master ops yet.
- `write_design {document}` ("Describe a design"): pages of elements built with the
  editor factory (missing fields take the editor defaults, images become
  placeholders), checked with the shared validator. Schema errors reject the call
  with their messages; layout heuristics are reported as warnings. A valid design
  replaces the current pages in one undo step.
- `restyle_design {items?, palette?, mode?, font?}` ("Restyle") maps the design onto a
  palette with the Recolor panel's mapping (and contrast repair for whole mode) and
  optionally sets one self-hosted font family. `items` (design item → option id) changes
  those design items as the Design panel does (editors.md, Changing design items), before
  the palette and font; it needs the app's design service. "Fill content" is
  `fillFields`.
- With a template library (the app passes the one the Templates panel uses):
  `template_search`, `apply_template` and, for decks, `write_content`
  ([ai.md](ai.md), Content first and template tools). Keeping content runs as in the
  Templates panel: the template's fonts and Pretext load first, the result is one
  `mapDocument`, and the canvas checks the shrinking boxes once.
- Decks only: `add_slide {layout?, after?}` adds a slide from a layout,
  `set_slide_notes {page, text}` writes speaker notes.
- `measure_text {text | id, width?, fontFamily?, fontSize?, fontWeight?, lineHeight?,
letterSpacing?}` (read): the size a text takes before it is placed, measured as Keeping
  content measures (Pretext with the faces loaded; the estimate where there is no canvas):
  `{ width, height, lines }`. Without `width` the text is one line per paragraph and
  `width` is its natural width; with `id` the element's text and style are measured,
  the other fields overriding them (`measure_text measures a text's lines and height at a
width`).
- **Library pictures** (with a template library that carries the picture library):
  `picture_search {query?, id?, limit?}` (read) lists library pictures: `query` words
  match the pictures' subjects (`business/finance`, `food/desserts-baking`, …) and styles
  (`watercolor`, `bauhaus`, …), `id` (an image element) ranks them for that frame as
  Replace › Suggested does (its subject, the template's styles, its shape); each hit
  has its `name`, `subject`, first styles and `aspect`. `picture_replace {id, name}`
  (edit) puts a library picture into an image element as Replace › Suggested does (copied
  into the document, `picture` recorded, centred crop), one undo step. Nothing is
  generated; outside harnesses that cannot make pictures swap a template's topic-bound
  art this way, and the system prompt says so (`picture_search finds library pictures by
subject and for a frame`, `picture_replace puts a library picture into a frame`).
- **Fonts.** The context names the fonts the document uses; `guide fonts` lists the
  self-hosted families by script (Latin, Chinese, Japanese, Korean, others), most used
  first, so the context stays short (`the context names the document's fonts and guide
fonts lists the families`).
- One run is one undo step: when the run ends and the history still ends with its
  steps, they are merged into one history entry. "Undo run" undoes it with the
  editor's own undo while it is the latest entry; otherwise `not-latest`.

## Creation briefs and local edits

Owner decision, 2026-10-20. These prompt rules apply only to the artboard agent
(Design, Slides and Website & App), with or without a template library:

- Before creating a design, page or deck from an underspecified request, ask one
  short message covering only the missing essentials: audience; task or purpose;
  sections or modules; real content, data and names; constraints (size or format,
  style or colours, and exclusions). Use what the conversation already supplies;
  do not ask again for it. Wait for the answer before generating.
- If the request is already specific or the user says "just do it", proceed without
  another clarification. Fill gaps with sensible, specific choices and write
  natural, real-sounding content in the user's language. Never use placeholder text
  or generic filler (lorem ipsum, "Your title here"), or add unrequested sections or
  modules. Template roles describe the requested content, not a checklist of extra
  pages to generate.
- For an edit, change only what was requested, one thing at a time, and preserve the
  rest. Document-wide colours, fonts, lines and shapes use `restyle_design {items}`
  with only the requested design item, rather than per-element edits. Recreate the
  whole document only when the user says the overall direction is wrong; ordinary
  edits do not call `write_design` or `write_content`, or switch templates unasked.
- Keep content editable through the existing undoable operations. These are concise
  system-prompt and tool-description rules, not another generation or edit path.

Acceptance (`packages/artboard/src/agent/surface-prompt.test.ts`):

- `the creation prompt asks once for only the missing five-element brief`
- `the creation prompt proceeds on a specific request or just do it with concrete content`
- `the edit prompt limits changes to the request and uses design items across the document`
- `the generation tools preserve the requested scope instead of suggesting extra modules`

The assembled manifest still satisfies
`the artboard manifest stays within its byte budget`
(`packages/artboard/src/agent/surface-templates.test.ts`), measured as UTF-8 bytes
including all template and slide tools. Measured 2026-10-20: the prompt is 2,764 bytes
(previously 1,987), and the manifest is 13,460 bytes within the unchanged 13,500-byte
limit. 2026-10-23: `measure_text`, the `arrange` and `renameDocument` ops and the prompt's
layout line bring it to 14,186 bytes; the limit is 14,500. The picture tools, offered only
with a picture library, add about 0.8 KB. Prompt assertions are the acceptance for these instructions; no provider
output or E2E is required.

## Design items and the AI

Owner decision, 2026-10-20: the editors change one design item at a time (editors.md,
Changing design items); the AI does the same. Only the user's own provider is called;
every tool below is hidden with the rest of the AI until a provider is configured, and
every edit is the same undoable operation the Design panel runs.

- **`restyle_design {items}`** takes design items (`colour`, `fonts`, `lines`, `shapes`,
  `icons`, `charts`, `photos`, `motion`) → option ids. `design_read` shows the document's
  recorded items (`design`). An unknown item is rejected with the list of items; an
  unknown option is rejected with the engine's message and, when the host has the picker
  data, up to 16 of that item's options (`optionsFor`, `{id, name}`), so the model can
  pick one. There is no style search and no style brief in the system prompt any more.
- **`style_prompt {style, kind?}`** is a read-only Markdown reference for a style id,
  with purpose `ai`, the live interface language and optional kind (`deck`, `poster`,
  `site`, `doc`, `social`, `card`). It is offered only when the host supplies picker data,
  the same condition as the gallery's Style filter. It neither changes the document nor
  adds an undo entry; missing styles or unavailable data return an actionable error.
  The prompt module and its bucket load only when the tool runs. The CLI already reads
  the same static data, so MCP offers the same read-only `style_prompt` tool without a
  file parameter, with optional `lang` (default `en`). It invokes
  `gladoffice guide style <id> --prompt [--kind <kind>] [--lang <lang>]`, which prints
  the AI prompt as Markdown. Without `--prompt`, the existing command still prints
  the brief. Missing data names the checkout build or `GLADOFFICE_STYLEPICK_DATA` fix.
  CLI acceptance: `guide style prints an AI prompt from the local data`,
  `MCP style_prompt returns Markdown from the shared local data`.
  Acceptance: `style_prompt reads a localized AI prompt without changing the document`,
  `style_prompt is offered only with picker data`, `style_prompt rejects invalid inputs
and reports missing prompt data` (`packages/artboard/src/agent/surface-styles.test.ts`).
- **Content by role.** `write_content` writes content by role (ai.md, Content first); on a
  document with recorded items the written pages take those items again (the same
  `redesignDocument` path, before the commit, so it stays one undo step). On a single
  page, `design_read` shows the roles and `setText` writes one.
- **Style briefs for outside agents.** stylepick gives each style a short brief (tone of
  copy, layout tendency, what to avoid), static files in buckets in the `stylepick/` data
  folder: `briefPath(id, lang)` = `<hash>/brief/<lang>/<NN>.json`, each `{ [styleId]:
text }`, read by `styleBrief(file, id, lang)`; six languages (`en`, `zh`, `fr`, `es`,
  `ja`, `ko`) have their own text, any other reads English with "Answer in the user's
  language." `apps/web/src/stylepick-brief.ts` is the one adapter (`createBriefs(read)`).
  `gladoffice guide style <style-id> [--lang <lang>]` prints that style's brief (useful for
  prompts); `--lang` (default `en`) is the user's language. The CLI reads stylepick's data
  in a built checkout (`packages/stylepick/dist/static`) or the folder
  `GLADOFFICE_STYLEPICK_DATA` names. A style without a brief there is refused with a
  message saying so.
- Acceptance (`packages/artboard/src/agent/surface-styles.test.ts`,
  `packages/cli/tests/guide-style.test.ts`, `apps/web/tests/stylepick-brief.test.ts`):
  `restyle_design with items changes them in one undo step`, `restyle_design with items is
rejected without a design service`, `an unknown option is rejected with the item's options`,
  `an unknown item is rejected with the list of items`, `design_read shows the recorded
design items`, `write_content keeps the document's design items in one undo step`, `the
system prompt carries no style brief`, `design_read shows page and element roles`, `guide
style prints a style's brief`, `guide style refuses a style without a brief`, `the brief
adapter reads a style's brief from its language bucket`, `a language without its own
briefs reads English and is told to answer in the user's language`; browser
  (`e2e/web/style-ai.spec.ts`, mocked provider): `the AI changes the colour item in one undo
step`, `the AI reads a style prompt only when asked`.

## Render

Every editor's catalog has a read tool `render` that returns pictures of the open
document for the model to look at (layout, overflow, overlap, colours, what the user
sees). It is a normal catalog entry with `effect: 'read'` (also offered on read-only
documents and in Slide Master view), its input has the shared `scale` (0.25 to 2, a
multiplier on the default long side of 1,568 px), and its result carries the
pictures as tool-result images ([agent-rpc.md](agent-rpc.md#images-in-tool-results)).
The name matches the MCP server's `render` (which renders a PDF file on disk); the
helpers live in `@gladoffice/platform/agent-render` (`renderTool`, `renderScale`,
`renderRatio`, `renderPages`, `canvasImage`, `pixelsImage`, `bytesImage`,
`svgCanvas`). Each editor's renderer is the one its exports use; every executor is
its own file.

| Editor                        | Input                                                                  | Drawn by                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Design, Website & App, Slides | `pages`: 0-based, up to 4 (default the current page)                   | `rasterizePageToCanvas` (the image export's `PageRenderer` capture), `packages/artboard/src/agent/render.ts`                                                                                                                                                                                                                                                                 |
| PDF                           | `pages`: one-based, up to 4 (default the page in view)                 | PDFium `renderPage` with annotations and forms; needs the copy permission like `pdf_read_pages` (`apps/pdf/src/app/ai/render-executor.ts`)                                                                                                                                                                                                                                   |
| Docs                          | `pages`: one-based, up to 4 (default the first page in view)           | the pagination preview's sheets through the PDF export's picture pipeline with their text (`sheetPictures`); a closed preview opens for the render and closes again (`apps/docs/src/renderer/ai/render.ts`)                                                                                                                                                                  |
| Sheets                        | nothing: the visible grid; `range` (A1 on the active sheet) or `print` | the grid: Univer's canvas with the floating charts and pictures drawn over it (WebKit taints that canvas: there the visible cells are laid out as printed instead); `range`/`print`: the Print/Export PDF layout in a frame of its own (`preparePictureFrame`; the user's print frame is never used or removed), its first 4 pages (`apps/sheets/src/renderer/ai/render.ts`) |
| Code & Text                   | nothing                                                                | the preview pane in view (Markdown, HTML, CSV: the frame through modern-screenshot's foreignObject SVG decoded in the editor's document; SVG: the picture). Offered only for a file type with a preview (`apps/code/src/agent/render.ts`)                                                                                                                                    |

Pages outside the document, more than four pages, a malformed range or a scale out of
range are refused with `invalid` and a short message; a hidden Code preview or a grid
that is not on screen answer `unsupported`. Rendering never changes the document.

- `render pictures default to a 1568 px long side, scaled by the scale input`
- `render pages are bounded, in range and numbered as the editor numbers them`
- `render is a read tool with the shared scale input`
- `render draws the current slide at the default size`,
  `render draws the listed pages at the asked scale`,
  `render rejects pages that do not exist and scales out of range`,
  `render stays available in Slide Master view, where edits are refused`
- `PDF render draws the listed pages with PDFium at the default size`,
  `PDF render defaults to the page in view and refuses pages outside the document`
- `Docs render opens the page preview for the pages and closes it again`,
  `Docs render leaves an open preview open and refuses pages it does not have`
- `Sheets render lays a range out as it prints and returns its pages`,
  `Sheets render returns the first four printed pages and says how many there are`,
  `Sheets render refuses a malformed range and a grid that is not on screen`
- `text render is offered only for a file type with a preview`,
  `text render draws the preview frame in view`,
  `text render draws an SVG preview at its own size`
- Browser (`e2e/web/agent-render.spec.ts`, mocked provider; the picture in the
  provider request is decoded and must have ink): `render shows the AI a slide`,
  `render shows the AI a PDF page drawn by PDFium`, `render shows the AI the visible grid`,
  `render shows the AI a range laid out as printed`,
  `render shows the AI Docs pages from the page preview`,
  `render shows the AI a Markdown preview`

## Acceptance

- `the MCP server lists the same tools as the in-app catalog`
- `text surface pages reads and captures the selection`
- `text surface applies ops as one undoable CodeMirror transaction`
- `text surface rejects an invalid batch without changing the document`
- `text surface undoes a run only while it is the latest change`
- `text surface keeps UTF-16 encoding through an agent edit`
- `design surface applies catalog ops and undoes the run as one step`
- `design_apply refuses ops that leave the design invalid, such as a remote picture or a CSS fill`
- `design validation rejects invalid edits even when IDs or values contain warning text`
- `opening default shapes cannot inject resource URLs into inserted shapes or exports`
- `design_apply rejects remote picture fills and unsafe optional rendering styles`
- `design setFill replaces picture and pattern fills in the rendered and saved shape`
- `design apply rejects invalid warning-like IDs and rendering styles without changing the file`
- `design setFill writes the requested solid fill over saved picture and pattern fills`
- `design apply refuses to write a design its ops leave invalid`
- `design ops take plain colours only: a url() fill is rejected by the op schema`
- `AI design generation produces a schema-valid document`
- `generated design is schema-valid or rejected with a message`
- `design surface restyles and fills content`
- `run undo answers not-latest after a later manual edit`
- `a run whose history is gone is forgotten`
- `a surface that failed to load is loaded again on the next use`
- `slides surface adds a slide from a layout and writes notes`
- `design surface refuses edits in Slide Master view`
- `design_apply <op> changes the document and undo run restores it`, one per op
  (`packages/artboard/src/agent/surface-ops.test.ts`)
- `chart ops set the chart style fields within their ranges and remove them with null`
- `updateElement writes only checked fields: animations and effects go through their ops`
- `write_design takes the fields addElement takes, nothing else`
- `design_read shows what the ops change`
- `an imported deck keeps its animations editable: an instant Appear, an error it had`
- `an op that removes the page on show shows the last one left`
- `a template may use every animation effect the editor plays`
  (`packages/templates/src/assets-validate.test.ts`)
- Browser (`e2e/web/agent-editors.spec.ts`, mocked provider): Code edit and run
  undo; Design describe, restyle and fill with undo; Slides text edit and undo;
  two tabs keep separate sessions.
