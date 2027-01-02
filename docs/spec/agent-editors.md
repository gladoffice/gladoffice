<!-- SPDX-License-Identifier: Apache-2.0 -->

# Agent surfaces for Code & Text, Design and Slides

Phase 9b item C3. Code & Text (`apps/code`) and the artboard editor (Design, Web &
App and Slides, `packages/artboard`) expose the shared
[`AgentSurface`](agent-rpc.md) on `EditorHandle.agent` when the shell supplies an
`agentSessionId`. The shell dock already decides availability from the mount's
`agent-ready` announcement, so no dock change is needed: the "not available in this
editor yet" state disappears for these editors because the handle now has a surface.

## Shared catalogs (one source of truth)

- Text ops (`replaceLines`, `insert`, `replaceText`, `applyDiff`, and, by the Text tool's code
  (`@gladoffice/tools-core/text`), `changeCase`, `sortLines`, `removeDuplicateLines`,
  `removeEmptyLines`, `trimLines`) live in `apps/code/src/agent/text-ops.ts` (the catalog) and
  `text-apply.ts` (what runs them). Design ops (`addElement` … `fillFields`) and
  `describeDesign` live in `packages/artboard/src/agent/design-ops.ts`. Both are
  DOM-free and Node-free; the CLI wraps them with file I/O, CLI errors and its
  `node:crypto` fingerprint. The CLI/MCP behaviour, op list and schemas stay as they
  were.
- `bulkCreate { page, rows }` uses Design's Bulk create on the specified template page.
  Each of 1–100 rows supplies up to 32 string fields (names of 1–128 characters,
  values up to 2,048 characters). Each row must match at least one `{{field}}`, ignoring
  case. The filled pages replace the template in row order. The op returns their `ids`
  and a single Undo restores the template. Send the op alone so confirmation and replacement
  address the same page. Generated pages share a 16 MiB budget for template data and
  substituted text. A video must fit its visible scenes into 30 minutes. In Slides, the
  first copy starts the template's section and every copy takes its place in custom shows.
  Acceptance tests in `surface-ops.test.ts` include:

  - `bulkCreate returns the filled page ids in row order and one undo restores the template`
  - `bulkCreate requires its own batch when a slide moves before replacement`
  - `bulkCreate budgets copied media and repeated field values across rows`
  - `bulkCreate keeps the generated slides in their section and custom show`
  - `bulkCreate keeps visible video scenes within the playback limit`

- The Image editor shares `packages/image-editor/src/agent/catalog.ts` with
  `gladoffice guide image` and MCP. The `layer` topic documents `layerViaCopy` and
  `deleteSelected`, `adjust` explains how to update an existing adjustment layer,
  and `paint` documents `editText` and `shapeLayer`. The latter creates editable
  geometry, including rounded rectangles, polygons, stars, lines and arrows. For
  `editText`, the file-based CLI and MCP guide direct the agent to an open Image
  tab. See [Image editor AI](image-editor.md#ai-owner-delegated-decision-2026-11-12).
- The document's Info (title, authors, description, keywords, license, source, language and
  a domain's own fields) is one op in every domain's catalog, the app's and the CLI's alike:
  `setDocumentInfo` (`pdf_metadata_set` in PDF), defined once in
  `@gladoffice/gladformat/metadata-op` and run through the path of the editor's Document
  properties OK ([document-info.md](document-info.md), Agents). Each domain's read gives
  the Info.
- Generic catalog helpers (`signatureOf`, `didYouMean`, `compactSchema`,
  `opsSchemaFromCatalog` for schema catalogs, the op failure shape) come from
  `@gladoffice/platform/op-catalog`, a subpath export that the shell index does
  not re-export. What running an op needs (its refusal, the unknown-field check, the typo
  suggestion) is in `op-check.ts`; the tool schemas and guides stay in `op-catalog.ts`, which
  loads with the agent surface, not with an editor's first open.
- The template validator's pure rules live in
  `packages/artboard/src/template-rules/validate-rules.mjs`; `validate-core.mjs` adds the Node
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
  `design_apply`, `design_check`) take the same `ops`, of the same catalog (typed for text
  in the app, by name elsewhere; Guides and the token budget, below). Both have a `guide` read tool of the same name with an
  input of their own: the in-app one takes a topic of the open editor, the MCP one a
  domain and a group. The MCP tools take a `file` path; the in-app tools
  act on the mounted document and its captured selection instead. MCP-only:
  `design_create` (writes a new file). In-app only, because they need the live
  editor or are generation tools: `write_design`, `restyle_design`,
  `add_slide`, `set_slide_notes` (the CLI has no item engine, so `restyle_design`'s
  design items stay in the app; `gladoffice guide style <style-id>` prints a style's
  brief, Design items and the AI below). The template tools `template_search`, `apply_template` and
  `write_content` ([ai.md](ai.md), Content first and template tools) are in both
  with the same input; their MCP forms add `file` (the template search reads the
  catalogue, not a file). Over MCP they are named after the
  command, as every tool is (`<command>_<verb>`; 2026-11-19, before the Alpha freeze):
  `design_templates`, `design_apply_template` and `design_write`, and the picture search
  is `design_pictures`; the in-app tools keep their names, and the MCP server rewords an
  in-app name a shared guide text uses to the MCP one. The MCP tool names' only
  exceptions to `<command>_<verb>` are `create_docx`, `create_xlsx` and `create_pptx`
  (`create --type …`), `style_prompt` (`guide style --prompt`), the
  `music_library_search`/`music_library_open` pair (`music search|open`) and the MCP-only
  `deck_*` tools.

- Speech (`tts`, [tts.md](tts.md), 9): an op of the audio catalogue (`audio_apply` in the
  app, the CLI and MCP) and of the in-app video op group; the MCP tool `tts` (the CLI's
  `gladoffice tts`) writes a WAV and, on request, SRT, VTT or ASS captions and returns the
  word times. The speech is made by the host before the batch runs (`@gladoffice/tts/client`
  in the app, `@gladoffice/tts/node` in the CLI), so the op catalogues stay synchronous.

## Headless parity (owner decision, 2026-12-06)

Every feature of an editor is also an op or tool an outside agent can run without the app
(one core, thin shells: the logic sits in a package the editor and the CLI both call; the
CLI and MCP only parse arguments). A gap closes as an op inside an existing `*_apply` tool
or a route of an existing tool, not as a new MCP tool (the tool list is near its size
budget, MCP coverage below).

- **The guard.** Every tool and op of the Docs, Sheets and Image assistants (Image:
  `image_read`, `image_apply` with its ops, `picture_search`, `guide`, read from its
  surface), every tool of the Slides assistant (the artboard surface's tools for an open
  deck; its design ops are `design_apply`'s, under the catalog parity above), every tool of
  the PDF assistant, and every target of the conversion table
  (`packages/platform/src/conversions.json`) runs headless: an MCP tool or an available op
  of the domain's catalogue with the same name (or its camelCase form), a CLI route for the
  target, or a listed twin. Otherwise it is a gap in `packages/cli/tests/headless-parity.json`
  with its reason: Alpha (closed in this release), Beta, owner decision, switched off, or
  no op in the app. The text, design, music, SVG, audio and 3D catalogues have the stricter
  catalog parity above. A target in a kind's own format counts when the kind opens other
  formats of its own (FB2 → EPUB, WebM → MP4). An op a domain's apply refuses is a listed
  gap or twin in every guide domain, since the name checks see its name in the catalogue:
  `available: false` in the catalogue (the image editor's model and frames ops), and the
  design ops the app draws before a batch (`needsPictures`: `addEquation` and `setEquation`,
  which the catalogue keeps unmarked so the API contract stays as it is; `removeBackground`
  runs headless too).
- **Live connection.** Each reason says whether an outside agent connected to the running
  app (`live_connect`, then `live_tab_execute` with the tab's in-app tool) can still do it:
  "headless only; offered through the live connection" when the in-app assistant has it,
  else why not (secrets are by design never offered through an AI; owner decision,
  2026-12-07).
- **The other direction** (`appGaps`): every op of the Docs, Sheets and Image catalogues
  and every PDF headless op is the in-app assistant's (its tools, the ops `apply_ops` names
  in its description, `propose_operations`' ops, `image_apply`'s ops), or listed with its
  reason.
- **Not offered** (`notOffered`, owner decision 2026-12-07): a UI command that an AI
  surface does not offer, as `<coverage area>:<command id>` (`<prefix>*` for a group) of
  `docs/testing/coverage/`, with its reason: secrets (Docs protection and passwords; PDF
  passwords, signing and certificates; applies to Sheets too: no op takes a sheet's password),
  reading state the app keeps outside the file
  (e-book highlights, notes and bookmarks), session or view state (PDF object lock, the
  Code syntax menu, Save with note, the history folder, rename), low value or composable
  from existing ops (Docs shapes and WordArt, Distribute Rows, Sheets Consolidate, the hex
  dump on the command line), the switched-off 3D commands, and Living Photo's mask tools (they
  paint and read the photo in the browser). Since the
  owner decision of 2026-12-09 it also holds the remaining UI-only commands (picture
  editing in Docs and Sheets, slicers, timelines, icons and equations, the video poster
  frame, Image Reselect, Magnetic lasso, Liquify and Mesh warp,
  Music's reference mix, Code's encoding and line endings, the video viewer's Save frame and
  marks, Batch convert and hidden data in the in-app agent). Every key must name a command of
  its coverage map. The list only grows by an owner decision (Only shrinks, below).
- **Not run** (`notRun`): an op of the PowerPoint engine that every surface refuses, with its
  reason. `setRedaction` only marks a picture as hidden from GenOffice's assistant and leaves it
  in the file, which people would take for a real redaction.
- **Twins** (`same`): an in-app name mapped to the headless tool or op that does its job
  (`get_document_context` → `docs_read`), or `n/a: <why>` when the job has no meaning on a
  file (the user's selection, the editor's view, the app's web search). A twin that is an
  MCP tool must open the domain's files (`docs_*` and `create_docx` for Docs, `sheet_*` and
  `create_xlsx` for Sheets, `image_*`, `slides_*`, `deck_*`, `design_*` and `create_pptx`
  for Slides, which edits a deck as a design, `pdf_*` for PDF) or be a tool for any file or
  none (`render`, `convert`, `export`, `inspect`, `clean`, `info`, `guide`,
  `design_pictures`, `svg_asset_search`).
- **Only shrinks.** A gap that closes fails the guard until it leaves the list; `max`
  equals the number of gaps and comes down with them. A new gap needs the owner's reason:
  the guard refuses a gap that the baseline list does not have, so raising `max` with it
  does not pass. The baseline is the list at `GLADOFFICE_PARITY_BASE`, the change's base
  revision (CI's test job sets it to a pull request's merge-commit first parent, the push's
  previous tip, or else `HEAD^1`; an unreadable revision fails, and a base without the list means the change adds
  it). Without it: `next`'s list, or, before the list reaches `next`, the list as first
  committed (never in a shallow clone). A checkout with no baseline fails the guard unless
  `GLADOFFICE_PARITY_NO_BASE=1` is set (CI sets it only for a root commit). A gap added after the baseline is named in the test with its decision
  (`OWNER_ADDED`: `clean:pdf` and `slides:restyle_design`, 2026-12-06; the refused design
  ops and four own-format conversion targets, listed when the guard began seeing them,
  2026-12-07; `sheets:merge_attached_workbooks` is `n/a`: it needs chat attachments, so it
  stays with the in-app assistant, owner decision 2026-12-07). `appGaps` only shrinks the
  same way, and so does `notOffered`, except for keys whose reason ends with a dated owner
  decision the test lists with the number of keys it added (`OWNER_NOT_OFFERED`: the parity
  recount's 14 UI-only commands, 2026-12-09).

Acceptance (`packages/cli/tests/headless-parity.test.ts`):
`every in-app tool and op runs headless, has a headless twin or is a listed gap`,
`every conversion-table target has a CLI route or is a listed gap`,
`every twin is a headless tool or op, and every listed gap is still a gap`,
`every op an apply refuses is a listed gap, and every listed one is still refused`,
`an engine op that no surface runs is in no catalogue, and its apply refuses it`,
`every headless op is in the in-app assistant or a listed app gap`,
`every command no AI surface offers names a command of the coverage map`,
`a twin is one of the domain's own tools or a shared one`,
`the baseline is the list at GLADOFFICE_PARITY_BASE, and an unreadable base fails`,
`the gap list only shrinks`; (`apps/pdf/tests/app/headless-parity.test.ts`):
`every PDF assistant tool runs headless, has a headless twin or is a listed gap`,
`every headless PDF op is a PDF assistant tool or a listed app gap`.

### New files

A blank document is an op, not a create tool: `*_apply` on a path that does not exist yet
makes the file when the batch's first op creates the document; with any other first op a
missing file is `file not found`, as before. The rest of the batch edits the new document,
and the file is written as the apply writes any file (its format from its extension, or
`--out`).

- Image: `newImage {width, height, background?, transparent?}`, the start card's Start
  drawing (image-editor.md, AI › document). The op itself refuses a picture opened from a
  file (`image apply` on a file that exists, or an opened picture in the editor), so no
  batch shape or best-effort retry replaces a picture with a blank one. On a new image in
  the editor's assistant it is an undo step of the batch: a rejected batch keeps the
  picture, and Undo brings it back.
- Audio: `setLength {seconds}` on a missing `.wav`, `.flac` or `.mp3` starts from the app's
  New audio (48 kHz stereo, one empty track), so the sound ops then place sounds on it
  (audio.md, Blank sounds).
- Subtitles: `addCue` on a missing subtitle file starts from an empty one of its extension's
  format (subtitles.md, 8).

Acceptance (`packages/cli/tests/new-files.test.ts`): `image apply makes a blank picture and
edits it in one batch`, `a missing file without a creating first op is not found, and newImage
comes first`, `newImage on an existing picture is refused and the picture is kept` (and
`packages/image-editor/tests/agent.test.ts › newImage is an undo step: a rejected batch keeps
the picture, an applied one undoes`), `audio apply makes a blank sound and places sounds on it in one batch`.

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
  and a did-you-mean. Code & Text has nine small ops and keeps its typed schema and no
  guide in the app.
- **Op catalogs by name.** `design_apply` advertises its `ops` as `{op: string}` items
  and lists the ops of each topic in its description, the one list of its op names (no
  enum since 2026-12-01, as in the MCP schemas: an unknown name is refused with the
  supported ops and a guess, `an unknown op name is refused with the supported ops and a
guess`); the image and 3D agents keep `opNamesArray`. The topics are
  the catalog's groups (`opGroupTopics`; the element fields join `elements`). Sheets'
  `propose_operations` lists its ops by guide in its description as before; its guides
  (writing, formatting, layout, …) are the topics (the tool was `load_guide`).
- **Long tools compact.** A tool assigned to a topic is advertised with its first
  sentence, `Fields and rules: guide <topic>.` and its top-level fields only
  (`advertisedTool`: names, types, enums and required; nested objects are a bare
  `object`); the topic holds its full description and schema. Docs: `ops` (the
  apply_ops reference that was in the system prompt: targets, every op signature,
  recipes and known mistakes), `page`, `styles`, `objects` and `review`; PDF: `markup`,
  `objects`, `redaction`, `forms`, `signature`, `pages` (the page tools but
  `pdf_pages_list`), `page-files`, `content`, `decoration` and `file`. Topics list
  only the tools the tab offers now.
- **Prompts.** Each editor's system prompt tells the model to read the topic before the
  first op or tool of it.
- **The CLI and MCP.** The MCP `docs_apply`, `sheet_apply`, `slides_apply`,
  `design_apply`, `music_apply`, `model3d_apply`, `svg_apply`, `audio_apply`,
  `image_apply`, `create_pptx` and, since 2027-01-01, `text_apply` (its description gives the
  fields of the four editing ops) advertise `ops` as `{op: string}` items, without the op
  names (owner decision, 2026-11-19): the names were the only part of the tool list that
  grew with every new op (about 7.6 KB of the then 79 KiB cap; 80 KiB since 2026-11-25; 96 KiB since 2026-12-03, owner decision: about 4k more tokens, as trimming would invalidate 20 translated docs pages). Each tool's description says
  `guide("<domain>")` lists the ops; the MCP `guide` tool and
  `gladoffice guide <domain> [group|op]` list every group with its ops and fields (design
  prints its typed signatures), and `guide <domain> --json` keeps each op's JSON schema.
  The CLI validates every op server-side as before: an unknown op name is the structured
  `unknown_op` failure with `did_you_mean` and the supported names, never a client-side
  schema refusal. An op that the verb's synonym names exactly comes first (`removeTrack` →
  `deleteTrack`, not `moveTrack`: `closestOp`, in every domain; agent trial, 2027-01-01). Where
  spelling distance finds nothing, a verb synonym (`remove` →
  `delete`, `copy` → `duplicate`, `new`, `insert` and `create` → `add`, `change` and
  `update` → `set`) and then an op with that verb and the same ending are tried (`addSlide` →
  `addBlankSlide`; second trial, 2026-12-11; `unknown_op suggests an op of the same verb
and ending`, `packages/cli/tests/errors.test.ts`). No MCP tool schema enumerates op names, so a new op costs no tool-list
  bytes. The image and 3D agents keep `opNamesArray` (their own catalogs and budgets). The
  `--compact-schemas` option is gone: the default is smaller than it was.
- **Budgets** (bytes of `JSON.stringify(manifest)` or of the MCP `tools/list` result;
  about 4 bytes a token), measured 2026-10-17 with every optional tool offered:

  | Catalog                                         | Before   | After   | Test limit |
  | ----------------------------------------------- | -------- | ------- | ---------- |
  | MCP tool list (35 tools)                        | 113.6 KB | 45.9 KB | 48 KiB     |
  | MCP tool list with music (2026-10-25, +8 tools) |          | 55.0 KB | 56 KiB     |
  | MCP tool list with SVG (2026-11-12, +3 tools)   |          | 68.6 KB | 68 KiB     |
  | with audio, viewers and image (2026-11-12)      |          | 69.5 KB | 71 KiB     |
  | MCP tool list on beta after next (2026-11-12)   |          | 78.3 KB | 79 KiB     |
  | MCP tool list, ops without names (2026-11-19)   | 80.9 KB  | 74.2 KB | 79 KiB     |
  | MCP tool list with the build-24 tools (12-03)   |          | 82.2 KB | 96 KiB     |
  | MCP tool list with `everyday` (2027-01-01)      | 97.9 KB  | 98.1 KB | 96 KiB     |
  | Docs                                            | 57.1 KB  | 32.7 KB | 36,000     |
  | Docs with the Word dialog ops (2026-12-07)      |          | 37.7 KB | 37,700     |
  | PDF                                             | 35.2 KB  | 23.7 KB | 26,000     |
  | PDF with object, link and area tools (12-01)    |          | 26.0 KB | 26,000     |
  | PDF with the parity tools (12-09, see below)    |          | 28.5 KB | 28,600     |
  | Design, Website & App, Slides                   | 27.4 KB  | 12.3 KB | 15,250     |
  | the same, styled, with a brief                  | —        | 14.9 KB | 15,500     |
  | Design, with the design rules and guide (11-08) |          | 40.7 KB | 41,000     |
  | the same, with the review sheet (11-09)         |          | 41.9 KB | 42,500     |
  | the same, with the P2 guide (11-09)             |          | 37.8 KB | 39,300     |
  | Sheets                                          | 14.2 KB  | 14.1 KB | 15,500     |
  | Sheets with the workbook prompt (2026-11-05)    |          | 19.1 KB | 20,000     |
  | Code & Text                                     | 2.8 KB   | 2.8 KB  | none       |

  The PDF parity row: parity-media added 4 PDF agent tools and new fields on 6 more, required
  by the AI-parity rule, with short first sentences (owner decision 2026-12-09, option A).

Acceptance:

- `guide answers a topic, refuses an unknown topic with the list and a did-you-mean`,
  `ops are advertised by name and their fields are in the guide`,
  `a guided tool is advertised with its first sentence and a compact schema`
  (`packages/platform/tests/op-guide.test.ts`)
- `the Docs guide answers the apply_ops reference and the fields of a guided tool`,
  `every registered op is documented in guide ops and named in the apply_ops tool description`,
  `the PDF guide spells out what the compact tools leave out; inputs are still checked in full`,
  Sheets `executeWorkbookTool: guide`
- `every op's guide fields are its own schema's` (Design and Slides, also with the video
  ops registered; `packages/artboard/src/agent/guide-fields.test.ts`)
- `the artboard manifest stays within its byte budget`, `the Docs manifest stays within
its byte budget`, `the PDF manifest stays within its byte budget`, `the Sheets manifest
stays within its byte budget`
- MCP: `ops are advertised without their names and the guide lists them`,
  `no tool schema enumerates op names`,
  `an unknown op name gets the structured error with a did-you-mean in every apply tool`,
  `emits no schema construct that Gemini or strict clients reject, within the size budget`
  (`packages/cli/tests/mcp.test.ts`)

## Guides per surface

The command line and the MCP server share their guides and result hints, but each reader
gets only names it can call (2026-10-28, MCP test pass: the MCP guides named
`gladoffice slides render`, `gladoffice search`, the app assistant's `generate_deck` and
`insert_web_image`, and an op `setTextStyle` that does not exist).

- **`guide --surface cli|mcp`** (default `cli`; the MCP `guide` tool, the
  `gladoffice://guide/*` resources and `deck_start` pass `mcp`). A guide source marks a
  passage for one surface with `<!-- cli -->…<!-- /cli -->` or `<!-- mcp -->…<!-- /mcp -->`
  (`packages/pipelines/src/slides/guides/design.md`: over MCP the staged deck is
  `deck_start`, `deck_page`, `deck_build`, `render`, `slides_audit` and `deck_replace`, and
  there is no web search, image search or image generation); licence comments are left
  out of every guide (`packages/cli/src/surface.ts`).
- **The app assistant's tools** that the shared slides op reference names (`read_slide`,
  `execute_slide_script`, `generate_deck`, `regenerate_slide`, `insert_web_image`,
  `replace_image`, `set_slide_background`, `apply_ops`, `web_search`, the comments pane)
  are rewritten for both surfaces to what an outside agent uses (`outsideApp`); the
  pptx-ops markdown stays as the app's assistant reads it.
- **Names that exist in another domain only** pass the scan above, so they are rewritten
  by name (capability audit, 2026-11-18): the slides op reference sends a chart edit to
  the app's `edit_chart` tool, which the CLI has only for Word and Excel; outside the app
  it reads `setChart`, whose `patch` (the engine's chart edit: kind, barDir, categories,
  series, title, colorScheme, legendPos, dataLabels, gridlines, axis titles, gapWidthPct,
  holeSizePct, switchRowCol, pointColors) is documented in the table group
  (`packages/cli/src/formats/pptx-file-ops.ts`), listed in the slides vocabulary and
  `--index`, and named by a rejected op's usage line. The design critic's colour advice
  names the `applyTheme` op instead of the app's `restyle_design` in `design check`.
- **MCP wording** (`packages/cli/src/mcp/wording.ts`): every result (summary, hints such
  as `hint` and `suggestion`, errors) and guide the server returns has each backticked
  `gladoffice …` command turned into its tool call, found from the tool table
  (`slides_check {"file":"deck/outline.json"}`; inline ops as `[…]` and deck specs as `{"pages":[…]}`), and the
  Docs assistant's `get_document_context` named `docs_read`. Document content (text,
  cells, runs, HTML, Markdown) is never rewritten. Errors and reading hints, including those from staged tools, name tool
  parameters, not the command's flags (`--force` → `` `force` ``), and the file the server
  wrote for an inline parameter by that parameter's name, never its scratch path
  (`words command errors in MCP terms: parameter names, never a scratch path`).
- **`guide <domain> --index`** lists each group's ops with one line each, for every
  domain (it was slides only); the music guide lists the instrument presets once.

- **The scan covers everything an MCP client reads**: the server instructions, every tool
  description and input-schema description, every resource, every guide (each domain, its
  index, each group and each op, the slides design and spec guides, the design critic), the
  results and errors of every tool called without its file, and statically every
  `gladoffice …` command the CLI sources write into a hint (each must turn into a tool
  call; a command outside backticks is not rewritten, so it fails). The text must not name
  a `gladoffice` command, a tool of an app assistant that no MCP tool or op shares (the
  Docs, Sheets, Code & Text, artboard, music and SVG catalogs, plus the slides list above:
  `read_revisions` and `read_notes` read as `docs_read` with revisions or notes,
  `measure_text` is dropped), a tool-shaped name that is no tool or op, or an
  `"op": "…"` that no domain has (2026-10-28: the docs op schemas named `read_revisions`
  and `read_notes`, the design critic `measure_text`, and the spec-deck hint
  `gladoffice slides render`, which does not exist).

Acceptance (`packages/cli/tests/mcp-wording.test.ts`):
`mcp guides name MCP tools, never gladoffice commands or the app assistant tools`,
`the command line keeps its own wording, without the app assistant tools`,
`mcp results name the tool to call next`, `turns a gladoffice command into its tool call`,
`keeps one surface of a guide and rewrites the app tools for each`,
`every tool, schema and resource text names MCP tools and real ops`,
`every guide of every domain, group and op over MCP names MCP tools and real ops`,
`hints in results and errors over MCP name MCP tools and real ops`,
`every gladoffice command a hint in the sources names becomes a tool call over MCP`;
`packages/cli/tests/surface-tool-names.test.ts`:
`the slides guide documents setChart and its patch fields, never the app edit_chart tool`,
`a rejected setChart gives its patch usage, not the app edit_chart tool`,
`design check fixes name design ops, not the app restyle_design tool`.

- **Per domain, on both surfaces** (audit, 2026-11-18): a name a guide, an apply record or a
  check finding points an agent at (after "use" or "call", before "tool", or any app
  assistant's tool name) must be an MCP tool, a `gladoffice` command, or an op or field of
  that domain: an op of another domain does not count (the app's `edit_chart` named in the
  slides guide is a Sheets and Docs op, not a slides one). The CLI surface is checked as
  well as MCP, with the records of a docs write, a rejected `setChart` and the design
  critic's colour fix. Acceptance (`packages/cli/tests/guide-names.test.ts`): `finds tool and
op names in prose`, `every guide of every domain and group names only tools and ops that
exist there`, `hints in apply results and check findings name only tools and ops that
exist there`.

## Guide completeness

The Docs block op `setTableCell {target, row, col, text}` replaces the text in one
native table cell. `row` and `col` are zero-based, and refer to the table after
earlier ops in the batch. The edit keeps nested tables, anchored boxes and the cell's
text formatting. A display-only grid slot has no Word cell and rejects the edit.
Acceptance (`packages/cli/tests/mcp-workflows-docs.test.ts`):
`fills a newly inserted native Word table cell through docs_apply` and
`keeps nested content when replacing a cell caption and rejects a display-only slot`.

The Docs `setPageSetup` guide shows how to put one paragraph in a section of its own.
A continuous break occupies a block index. Acceptance
(`packages/cli/tests/guide-features.test.ts`): `shows the updated paragraph index in the Docs columns recipe`.

The root guide advertises the CLI's `--index` and MCP's `index: true`, which
list operation signatures without the full reference. The Slides MCP spec guide
shows the inline `{pages: […]}` object and `spec_dir` for ordered page files.
The Design guide reports missing template catalogues as `needs: "library:templates"`
and lists hosted families with a local font file under `design fonts`. An unpacked design folder opens regardless of its suffix. Design checks report
the renderer's font availability alongside catalogue validity. The website
creation example uses the canonical `site` kind (`website` is an alias) and
exports a single HTML file. The arrange guide explains fixed-artboard scaling
and shows phone stacking when the auto layout ops are available. The Image
picture guide and cutout errors point to `live_status` and the connected Image
tab. The Sheets sort example uses the primary key and `thenBy` tie breakers.

Acceptance (`packages/cli/tests/guide-features.test.ts`):
`shows the compact index and the installed design capabilities`,
`shows how to create and export a website`,
`shows how to use a connected Image tab for cutout`,
`shows how to break Sheets sort ties with thenBy`.
Design file acceptance (`packages/cli/tests/design.test.ts`):
`design check reports export font availability for default text` and
`creates a website using the website alias and routes HTML edits to text tools`.

Every op catalogue the CLI and MCP guide serves (slides, docs, sheets, design, text, music,
3d, svg, audio, image, pdf) documents what an agent needs to write a valid op without
probing it by trial and error (agent Alpha pack, 2026-11-18; audits media-cli U3/U10,
image-svg b-12/b-14, office U-D6). Full naming unification (one name for a gain, a
volume, a length) is Beta; no op or field is renamed here.

- **Units and ranges.** Every numeric field (type number or integer, or a union with one;
  nested objects, array items and union variants included) states its unit and its
  range. Unit: a unit word in its description (px, pt, EMU, twips, %, dB, LUFS, Hz, s,
  ms, degrees, semitones, MIDI, BPM, 0-1 fraction, multiple, count, 0-based or 1-based
  index, …) or a unit suffix in its name (`widthPx`, `gainDb`, `durationMs`). Range:
  real `minimum`/`maximum` in the schema (zod `.min()/.max()`; zod's safe-integer bounds
  do not count) where the code enforces them, else the description says it ("0 to 1",
  "-60..12", "≥ 0", "any"). Descriptions stay short (`'dB, -60 to 12, default 0'`): the
  in-app AI reads the same schemas. Signature-only catalogues follow the same rule in
  their text: the docs block ops annotate each numeric field (`spaceAfter?:
twips(≥0)|"12pt"|null`; a run of bare names shares the next annotation, as in
  `row, col: n(0-based)`), the slides op reference states unit and range in each table
  row. A field where a unit does not apply (a cell value, chart data: the user's own
  numbers; a text or boolean field of a docs block op) is listed with its reason in
  `packages/cli/tests/guide-completeness-allowlist.json`.
- **The compact signature shows them.** `signatureFromSchema` prints a number as
  `n(<range> <unit>)`: `gainDb?: n(-60..12 dB)`, `from?: n(≥0 seconds)`, `pan?: n(-1..1
fraction)` (the range from the schema's bounds or the description's "a to b", the unit
  as the description names it).
- **Examples.** Every op group with an op that runs headless shows at least one example
  (the catalogue entry's `examples`, printed under `Examples:` in the group guide), and
  every example passes a dry run of its domain's apply on a fixture made with the CLI's
  own create commands (`packages/cli/tests/guide-fixtures.ts`; the slides examples' ids
  `e_TEXT`, `e_SHAPE`, … and `SECTION_ID` are mapped to a real deck's ids).
- **Lengths.** Where a domain takes lengths as numbers in one unit, it also takes a string
  with a unit, converted to the field's unit by the domain's one length parser: docs
  paragraph lengths (`setParagraphFormat` indents and spacing, twips), table widths and
  margins, page setup, pictures and text boxes (`docs-core` `lengths.ts`); slides
  offsets and sizes (`pptx-ops` units). `"12pt"`, `"2.54cm"`, `"0.5in"`, `"80px"`. The
  guide index states the rule once. Design and SVG lengths stay page px numbers.
- **Navigation.** `gladoffice guide` without a domain lists every domain with its groups
  and extra topics, the field notation and the length rule. The command help directs
  readers to this list for topic arguments. As with the MCP guide tool, the 3D domain is listed and
  served only with the 3D switch on, the SVG domain only with the SVG switch on
  (docs/spec/scene3d.md, Feature switch). `guide <domain> <op>` prints
  the op's typed signature, its field descriptions and examples (the JSON schema stays in
  `--json`). The Music and Sheets guides resolve former op names to their canonical
  entries. Every domain's guide shares one field-notation line and one examples renderer
  (`FIELD_NOTATION`, `groupExamples` in `packages/cli/src/op-catalog.ts`).
- **Search.** `gladoffice guide search "<words>"` and MCP `guide` with `query`
  search the installed domains in one call. Each case-insensitive query word must
  match a word prefix. The CLI build derives one Brotli-compressed offline table from the
  shared template lexicon. It keeps all languages for a concept when its English name or
  an English synonym occurs as a word or phrase in the index, and includes the PDF editor's
  translated watermark labels.
  Op and group names rank above descriptions, fields, notes and examples.
  A group description leads to the group guide.
  The first ten results give the domain, group, op, one-line summary and
  `guide(domain, topic)` call. Group matches have no op. Standalone guides and long
  topics have no op or group.
  `--json` exposes the list as `detail.matches`. An empty list points back to `guide()`.
  The index comes from the same catalogues and topics as the browsing guide.

Acceptance includes `music and sheets guides return canonical entries for the former op names`
(`packages/cli/tests/guide.test.ts`).

Search acceptance (`packages/cli/tests/guide-search.test.ts`):
`finds the PDF watermark op in English and Chinese and opens its guide`,
`finds both Sheets AutoFit ops first`,
`ranks name and group prefixes before guide text and returns at most ten matches`,
`finds fields, examples and long topics`,
`returns an empty result with a hint to run guide without arguments`.
MCP acceptance (`packages/cli/tests/mcp.test.ts`):
`searches with guide query and opens the returned topic`.
Packaged acceptance (`packages/cli/tests/dist.test.ts`):
`ships a current guide lexicon under 1 MiB without the template shards`,
`searches the shipped guide and lexicon in Chinese`.

Acceptance (`packages/cli/tests/guide-completeness.test.ts`):
`every numeric op field documents its unit and range` (the failure lists every offender
grouped by domain with the field to fix),
`every group shows an example and every example passes a dry run of its domain apply`;
`packages/cli/tests/guide.test.ts`: `guide without a domain lists every domain with its
groups`, `the 3D guide is hidden with the 3D switch off`, `renders signatures from a
schema` (with ranges and units); `packages/cli/tests/docx.test.ts`: `paragraph lengths
take a unit`.

## Tool and parameter names (MCP)

Fixed before the Alpha freeze (API review, 2026-11-19); `packages/cli/src/mcp/tools*.ts`.

- **Tool names** are `<command>_<verb>` of the command they run (`design_templates` is
  `design search`, `music_create` is `music create`, `live_status` is `live status`); the
  exceptions are listed under Shared catalogs. The viewers all read: `archive read` and
  `font read` (the CLI still takes `archive list` and `font info`).
- **Parameter keys** are snake_case (`design_md`, `sample_content`, `page_id`). An option
  the CLI spells with a hyphen is the same word with `_`.
- **Inline or a path.** The bare name takes the value inline; `<name>_file` and
  `<name>_dir` take a path (`ops` / `ops_file`, `spec` / `spec_dir` on `create_pptx`,
  `slides_replace.spec_file`, `outline_file` on `create_pptx`, `slides_check` and
  `slides_replace`). `deck_start.outline` is the outline inline.
- **One name per concept.** A template is `template` on every tool that takes one
  (`design_create`, `design_apply_template`, `design_write`); a part of a file is `part`
  (`image_read.part`, as the viewers').
- **Types.** An integer parameter is an integer with its real minimum: 1 for a count
  (`limit`, `max_chars`, `max_rows`, `max_lines`, `cols`, `tile`) and for a 1-based
  number (`pdf_read.page`, `music_harmonize.bar`, `to_bar`, `voice` up to 8), 0 for a
  0-based index and an offset. `convert.quality` is the image quality, an integer 1–100;
  `video_quality` (`medium`, `high`, `very-high`) is the MP4's; both are the CLI's
  `--quality`, and giving both is refused like any two parameters for one option.
  Booleans default to false (a `false` is never sent to the command).
- **`merge.on_missing`** (`keep`, the default, or `error`; CLI `--on-missing keep|error`)
  says what an unresolved placeholder does; it replaced the boolean `strict`, so `strict`
  is only ever a batch `mode`.
- **Descriptions in MCP terms.** A parameter's description comes from the command's help
  and is put in MCP terms: a flag is the parameter that sets it (`--out` → `out`),
  "(required)" is left to the schema, and a clause for another verb of the command
  (`; create: the new .glad`) is dropped. Every `*_apply` describes `mode`.
- **Writers are not read-only.** `readOnlyHint` is true only for a tool that writes no
  file: `render`, `music_render`, `audio_render` and `design_check` (its `overlay` PNGs)
  are not read-only.
- **Public text.** Tool descriptions, command help, guides and errors name no repository
  path, internal package or build step: a missing part is "not in this installation".
  "Atomic" is gone with the batch modes: a batch is strict by default, or best-effort.
- **Deck output.** `deck_build` overwrites its default deck on rebuild. An explicit existing `out` requires `force: true` (`walks the deck stages in order and refuses to skip one`).
- **Dry runs.** Besides every `*_apply`, the in-place writers `slides_replace`,
  `design_apply_template` and `design_write` take `dry_run` (CLI `--dry-run`): the same
  checks and report, `summary` starting "dry run:" and saying what it would do ("would
  write 16 slide(s)", never "wrote"), `detail.dry_run: true`, no `output_path`, nothing
  written. `design write`'s hint names slides for a deck and pages for anything else.
- **Over HTTP** (`gladoffice mcp --http`): every tool whose `out` is required on stdio
  gets one in the session's scratch folder when the client leaves it out, with the
  extension the tool writes (`merge` keeps the template's name, `music_render` and
  `audio_render` take `format`'s extension, WAV by default; `music_create`,
  `music_library_open`, `svg_create`, `design_create`, `model3d_create` their own type,
  `audio_pack` the folder's name as a `.gladaudio`).
  Every parameter that names a file takes an http(s) URL instead: `file`, convert's
  `files` (each entry), `from`, `ops_file`, `outline_file`, `spec_file`, `template`
  (a `.json` path) and `brief`; a `_dir` folder never does. The upload is `PUT
/files/<name>`. Only the files a call wrote come back as links (agent-connector.md,
  Results and errors, Downloads over HTTP).

Acceptance (`packages/cli/tests/mcp-params.test.ts`): `public help and tool texts name no repository
path, internal package or build step`, `names every parameter in
snake_case; a path to a spec or outline ends in _file or _dir`, `types integers with their
minimum: 1 for a 1-based number or a count`, `convert takes an image quality as an integer
and a video quality by name`, `merge says what an unresolved placeholder does with
on_missing`, `every apply describes its mode`, `describes parameters in MCP terms: no
flags, no "(required)", no other verb's clause`, `marks every tool that writes a file as
not read-only`, `the in-place writers take dry_run; design write --dry-run leaves the file
alone`; `packages/cli/tests/mcp-http.test.ts`: `fills out for every tool that writes PNGs or
creates a file`, `takes a URL for every parameter that names a file, a list too, never for
a folder`; `packages/cli/tests/args-bool-value.test.ts`: `a flag that is boolean in
one command takes a value in another (music harmonize --track)`.

## MCP coverage

Every tool the MCP server registers is called through the server (`tools/call` over an
in-memory transport) by at least one test, with fixed inputs and a meaningful check (read
back, structure, or a clear error for a bad input); a CLI test of the same command does
not count (owner request, 2026-10-28). `packages/cli/tests/mcp-coverage.test.ts` keeps an
explicit list of tool → test file and fails when a registered tool is missing from it or
its file does not call it, so a new tool cannot land untested. The `live_*` tools count
too: `live_status` and `live_connect` without an app, and the mirrored tools against the
fake app of `tests/live-helpers.ts` (each tool `live.ts` handles itself must be listed).

- **Op batches**: every op-batch tool (`docs_apply`, `sheet_apply`, `slides_apply`,
  `design_apply`, `text_apply`, `music_apply`, `model3d_apply`, `svg_apply`, and
  `create_pptx` with ops) refuses an
  unknown op and a misspelt field with the op's index, a reason and a did-you-mean or
  usage hint on the failure itself, and writes nothing (modes, `ops_file` and the
  failure shape: Op batches below).
- **Unknown fields and every rejection at once** (capability audit, 2026-11-18): the slides
  executor and the design op schemas dropped fields they do not read (`addChart` with
  `gridlines`; `setTransition` with `duration`; a design `move` with any extra field).
  `slides_apply`, `create_pptx` and `design_apply` refuse them with the closest field
  (`closestField`: a did-you-mean or the field it shortens, `legnd` → `legend`), as
  `docs_apply` does, through one helper (`unknownFieldError`,
  `packages/cli/src/op-errors.ts`). A slides op's fields are its op reference (signature,
  field table, examples) plus the fields its handler reads that the reference leaves out
  (`packages/cli/src/formats/pptx-fields.ts`; a test scans the pptx-ops handlers so the
  list stays complete); an `addChart` field only `setChart`'s patch takes (`gridlines`, the
  axis titles) points at it, and the patch's fields (from setChart's signature in the
  pptx-ops reference) are checked too. A design op's fields are its schema's. Either batch mode and a
  dry run run every op (a rejected op changes nothing, so the ops after it run on what the
  ones before made) and report every rejected op with its index in `detail.failures`,
  the message counting them (Op batches below; `slides ops refuse unknown fields with a did you mean, and addChart points chart
options at setChart`, `a setChart patch with an unknown field is refused with the closest
patch field`, `a dry run and an atomic batch report every rejected op with its index`,
  `every slides op example passes the field check`, `every field a slides op handler
reads is a field the check allows`; `packages/cli/tests/design-batch.test.ts`: `design ops
refuse unknown fields with a did you mean`, `a design dry run reports every rejected op
with its index`).
- **Chart alternative text.** `addChart` writes only the supplied `descr`. Editing keeps
  it. Earlier chart marks enable the same drawing without appearing as alternative text
  (`addChart and setChart keep alternative text separate from chart editing`).
- **Slide footers.** Only supplied settings change. A slide text box with the exact
  Header and Footer name for its shape id counts as the corresponding placeholder
  (`applyHeaderFooter updates only the requested Slides boxes`).
  `slides_apply` with `applyHeaderFooter` reports “nothing changed”
  and leaves the file untouched when every slide already has the requested footer,
  slide-number visibility and date, including whether the date is fixed or automatic
  (`applyHeaderFooter refuses settings that are already in place`,
  `applyHeaderFooter changes the date mode even when its text stays the same` and
  `applyHeaderFooter refuses to clear placeholders a second time`,
  `packages/cli/tests/slides-ops-core.test.ts`).
- **Created ids** (capability audit, 2026-11-18): a `slides_apply` (and `create_pptx`)
  record's `created` is the new element's durable id, computed from its bytes as
  `slides_read` computes it (`e_95295372`), not the executor's parse-time id (`chart_x`,
  `spnew_1_…`) that no read lists (`created ids are the durable ids slides read shows,
and later batches target them`, `packages/cli/tests/slides-apply-batch.test.ts`).
- **Render outputs**: `render` (PDF; `.pptx` and its `.pptm`, `.ppsx` and `.potx` forms, `.glad`, `.docx` and `.xlsx` when a local browser is found) and
  `music_render` (WAV, MP3, M4A, FLAC, PDF, SVG, PNG) are checked by magic bytes, page or
  image count, pixel size, and audio length from the WAV and FLAC headers.

Acceptance (`packages/cli/tests/mcp-coverage.test.ts`):
`every registered tool is called through the server by a test`,
`every live tool, static or mirrored, is called through the server by a test`.

## Docs block ids (owner decision, 2026-11-24)

A block index moves when an earlier block is added or removed, so an agent that reads,
edits and edits again aimed at the wrong block. Docs blocks have a stable id, Word's own
paragraph id (`w14:paraId`), and the docs ops take it as a target.

- **Read.** `docs read` (MCP `docs_read`) gives each block its `id`: the `w14:paraId` of
  its paragraph, upper case (a table, the id of its first paragraph). A block with none (a
  file no Word or GladOffice save wrote, a block added since the last save) has no `id`.
  Two blocks holding the same id (a paragraph split in the editor) give it to the first.
  `docs read`, `docs check` and `convert` from `.docx` draw no page (2026-12-24): only an
  edit opens the editor with one, whose drawing cost most of the time and memory of a long
  document (`docs read, docs check and convert to text draw none of the paragraphs`,
  `packages/cli/tests/docx-read-undrawn.test.ts`).
- **Target.** Every op that takes a `target` takes `{ "id": "1A2B3C4D" }` or
  `{ "id": ["1A2B3C4D", "…"] }`, 8 hex digits in either case, next to `blockIndexes`,
  `nodeType`, `headingLevel`, `containsText` and `scope`; conditions are ANDed as before.
  The ops catalogue is shared, so the CLI's `docs apply`, MCP `docs_apply` and the in-app
  `apply_ops` all take it (in the app a `blockIndex` stays with its block as well:
  [docs-shared-agent.md](docs-shared-agent.md), Block numbers). An id is looked up in the document as the ops before it left it, so it
  survives an earlier op's added or removed blocks; an id no block has is refused
  (`target_not_found`, naming the id and `docs read`). Ids are read from the opened file
  (`OpContext.paraIdOf`, from the parsed blocks); a host without the file refuses an id
  target and says to use `blockIndexes`.
- **Save.** A save that writes the body (any change; an unchanged document keeps its
  bytes) in Docs, the CLI and the Markdown export (`SaveOptions.paraIds`) gives every body paragraph without a `w14:paraId` one, as Word does on its first
  save: 8 upper-case hex digits, above 0 and below 0x80000000, unique among the part's
  paragraph ids and the comments' ids. They are derived from the paragraph's place and
  XML (the same save gives the same bytes). The part's root declares `w14` (and `mc`,
  with `w14` in `mc:Ignorable`, read in either quote style) when it did not. An edited paragraph keeps its id
  ([gladdoc.md](gladdoc.md#engine)); a new block gets a new one on that save, so the next
  `docs read` lists it.
- **Ids kept and never reused** (trial 2026-12-11). A regenerated table keeps the id of
  its first paragraph, so a table op leaves the table's id as it was. A save never gives a
  new paragraph the id of a paragraph the opened file had (one the save removed, such as
  the blocks a cover page replaced): an agent may still hold it. Its words count too, so a new
  paragraph in the place of one an earlier save removed has another id. An id two paragraphs
  share (from the file, or a copied raw block) stays with the first; a save gives every
  later copy a new one. A new id is also none of the headers' and footers' paragraph ids
  (Word wants one id per paragraph in the whole file).
- **Ids where an index is taken.** In `docs apply` (CLI and MCP) every op field
  `blockIndex` also comes as `blockId` and every `afterBlockIndex` as `afterBlockId`
  (`addComment`, `insertFootnote`, `insertChart`, `insertPicture` and the rest), resolved
  to the index the block has when the op runs; an unknown id is `target_not_found`.
- **Read.** A picture block in `docs read` carries `picture: {widthPx, heightPx, wrap,
alt?}` (`wrap` in insertPicture's names, `inline` when it is in line with the text).
- **Fields.** `docs read --fields` (MCP `fields`) lists the body's fields by block. One that spans
  blocks, such as a table of contents, is one entry with `blockIndex` and `lastBlockIndex` and
  without `result`, which is the blocks between. `detail.headerFooterFields` lists those of the
  headers and footers by their `part` (`footer1.xml`), as they have no block. A field in a text
  box is listed once, without its fallback's copy; a field deleted as a tracked change and those
  in footnotes and endnotes are not listed.
- **Guide.** `guide docs` and the `docs_apply` description name the `id` target and say
  to prefer it to an index across reads. `guide docs` also says how to make tracked
  changes (`--track --author`, MCP `track` and `author`; `author` also signs comments and replies whose op names none) and that headings are numbered
  with `defineList headings`; `guide docs track-changes` covers making, accepting and
  rejecting tracked changes and comments, and `guide search "track changes"` finds it first.

Acceptance:

- `docs read lists each block's w14:paraId as its id` (`packages/cli/tests/docx-block-ids.test.ts`)
- `docs read --fields lists a table of contents once and the fields of headers and footers`, `docs read --fields lists a field in a text box once and no deleted field` (`packages/cli/tests/docx.test.ts`)
- `an op targets a block by id after earlier ops moved its index` (`packages/cli/tests/docx-block-ids.test.ts`)
- `an unknown id is refused with target_not_found` (same file)
- `a save gives every body paragraph without a paraId a unique one below 0x80000000` (same file)
- `a new block gets a fresh id on save and keeps it on the next save` (same file)
- `assigns paragraph ids on a changed save and declares w14 in mc:Ignorable`,
  `an unchanged save keeps the original bytes and adds no ids`,
  `a paragraph id is added beside a single-quoted mc:Ignorable`,
  `a table with a nested one is known by all its words`
  (`packages/docx-engine/tests/para-id.test.ts`)
- `matches a target by id through OpContext.paraIdOf`, `an id target without paraIdOf is refused`
  (`packages/docs-core/tests/ops-block-ids.test.ts`)
- `a table keeps its id through table ops in separate batches`,
  `setCoverPage gives the cover fresh ids, never those of the blocks it replaced`,
  `addComment, insertFootnote, insertChart and insertPicture take a block id`
  (`packages/cli/tests/docx-block-ids.test.ts`)
- `a regenerated table keeps the id of its first paragraph`,
  `a new paragraph never gets the id of a paragraph the save removed`,
  `a save gives every copy of a duplicated id after the first a new one`,
  `a new paragraph id is none of the headers' and footers' ids`
  (`packages/docx-engine/tests/para-id.test.ts`)
- `track changes finds how to make tracked changes, not only how to accept them`
  (`packages/cli/tests/guide-search.test.ts`)

Docs answers (trial 2026-12-11):

- A rejected op's message names its own index in the batch, never the in-app executor's
  `op #0`; an unknown op name gets the closest op, a shortened name (`setHeading`) the op
  it starts (`setHeadingLevel`) (`errors.test.ts`, `reports docs op failures the same way`).
  The list of ops stands once in the answer, in the failure's `supported`, not in its message.
- `setCoverPage` answers which blocks the cover is and how far the blocks after it moved.
- `info` counts a chart as `chart`, not as the engine's `passthrough`; `docs check` counts
  unresolved comment threads, not their replies.
- A chart `insertChart` makes has its data labels off, written out as Word writes them
  (`c:dLbls` with every `show*` 0), so no reader shows them
  (`a new chart has its data labels off, as Word writes them`,
  `packages/docx-engine/tests/chart-insert.test.ts`).
- `insertChart` takes `colors` (Chart colours below) and `width` and `height` (lengths as for
  a picture; one alone keeps the default 6 by 3.5 in proportions). `editChart` changes data only
  (`takes colours and a size, which the saved chart has`, `apps/docs/tests/ai-chart-tools.test.ts`;
  `a new chart keeps the own colours of its series and slices`, `chart-insert.test.ts`). A series
  read from a file has its stroke's colour in a line and an unfilled radar chart, its fill's
  elsewhere (`a line has the colour of its stroke, a filled shape that of its fill`, same file).

## Op batches (every `*_apply`)

One contract for every op batch, CLI `<domain> apply` and MCP `<domain>_apply` alike
(docs, sheet, slides, design, text, music, audio, svg, image, model3d, and every apply
added later). The shared code is `packages/cli/src/batch.ts`.

- **Ops from a file.** The CLI takes `--ops <file|->`. Every MCP `*_apply` takes the ops
  inline (`ops`, a JSON array) or as a path (`ops_file`, the same path rules as `file`:
  absolute or relative to the server's working directory, inside
  `GLADOFFICE_ALLOWED_ROOTS`; over HTTP also an uploaded file's URL). Giving both is
  refused (`invalid_argument`) before anything runs; giving neither is `missing_argument`.
- **Modes.** One parameter (owner decision, 2026-11-18): `mode`, `strict` (the default) or
  `best-effort`. CLI: `--mode strict|best-effort`; MCP: `mode: "strict" | "best-effort"`.
  Any other value is `invalid_argument`; there are no other names or flags for it (no
  `--best-effort`, `--stop-on-error`, `--isolation`).
  - strict: a rejected op writes nothing; the error lists every rejected op (below).
  - best-effort: every op that can apply does, the file is written, the answer is
    `status: "partial"` with the rejected ops. In `image` and `audio` it stops at the first
    rejected op, as their ops act on what the ones before them left (the selection, the active
    layer, the selected track and range, the clipboard, every time after a cut): the ops before
    it are written, `failures` names it alone, `batch.skipped` counts the ops after it, which
    were not run, and `retry.indexes` lists it and them. The other domains' ops name their
    targets. The in-app Image and Audio assistants have no such mode: a batch with a rejected
    op changes nothing there.
  - Any mode where no op applied is an error, and nothing is written.
- **One shape.** Every rejected op is an entry of `detail.failures`:
  `{ index, op, code, message, usage?, did_you_mean?, field?, valid_range?, available?,
supported?, needs?, run_in? }` (`index` is the op's place in the batch as sent, `code`
  the error code, `message` the sentence, `op` the canonical name when the op was sent
  under an alias: Op aliases below; agent-connector.md, Results and errors). The
  engines shared with the in-app agent keep their own `error` + `reason`; the batch runner
  turns them into this shape (`opFailure`, `packages/cli/src/op-errors.ts`). `detail.batch`
  is `{ total, applied, failed, skipped }`. A partial answer also carries
  `detail.retry: { indexes, note }`: the ops that were not applied, so the agent fixes and
  resends only those. Ids and
  block indexes the applied ops changed must be read again before the resend; after a dry
  run the note says that nothing was written.
- **All errors at once.** A strict batch and a `--dry-run` / `dry_run` validate every
  op and report all rejections in one answer, not just the first. The ops run in order
  against the simulated state: a rejected op is left out and the run goes on with the
  rest (the same pass best-effort makes), so ids created earlier in the batch exist for
  later ops. An op that depends on a rejected one (it targets an id the rejected op
  would have created, or an index it would have shifted) is reported with its own code
  (usually `target_not_found` or `out_of_range`); fixing the first op fixes it. Checks
  that judge the whole batch (a design left invalid, a mix of sheet ops that cannot share
  a batch) stay one batch-level error. A strict batch still writes nothing.
- **Suggestions.** A rejection's `suggestion` names the real ways on: fix op N (and the
  others in `detail.failures`) and resend the batch, or resend with `mode: "best-effort"`
  (`--mode best-effort`) so the valid ops apply and only the rejected ones come back. It never
  says "resend the whole batch".
- **Wiring a new apply.** The command lists `...BATCH_OPTIONS` among its options and runs
  its ops through `runApplyBatch(args, ops, attempt, suggest)` (one call); the MCP tool gets
  `ops_file` and `mode` from `resolveTool` for any tool with verb `apply`, with no line of
  its own.

Acceptance (`packages/cli/tests/batch-domains.test.ts`, one parameterized suite over every
apply domain, CLI and MCP; the modes' details per domain in `batch-modes.test.ts`):

- `<domain> apply reads the ops from a file on the CLI and from ops_file over MCP`
- `<domain> apply best-effort applies the ops around a bad one and lists it for retry`
- `<domain> apply dry run reports both bad ops at once`
- `<domain> apply strict reports both bad ops and writes nothing`
- `every MCP apply tool takes ops_file and mode`
- `ops and ops_file together are refused before anything runs`
- `a rejection suggests best-effort instead of resending the whole batch`
- in `packages/cli/tests/batch-in-order.test.ts`: `a refused selection stops the batch, so the
fill after it does not paint the whole layer`, `the ops after a refused cut, which moves every
later time, do not run`, `a refused first op writes nothing`, `strict lists every op at fault`

## Op aliases and unknown fields (every `*_apply`)

Canonical op names are camelCase across domains, with PDF retaining its `pdf_`-prefixed
names. Music and Sheets accept their former snake_case names as aliases. The CLI and MCP
report the canonical names in `detail.aliased` (owner decision, 2026-11-27). Op names and fields are
frozen at Alpha; a better name later is added as an alias
([agent-connector.md](agent-connector.md#op-names-and-compatibility)). The alias layer is one function,
`normalizeOps` in `packages/platform/src/op-alias.ts` (exported by `@gladoffice/platform/op-catalog`), that the CLI (every `*_apply`,
`create_pptx` ops; `packages/cli/src/ops-input.ts`) and each editor's own apply (the in-app
agent and `live_tab_execute`, which runs the tab's tool) call before validating, so an op is
read the same way everywhere; an editor that loads an op's code on use decides that by the
canonical name too (`a first apply_ops with find_replace loads its code and runs`,
`packages/docs-core/tests/more-ops-alias-load.test.ts`). `op-alias.ts` is bundled in the op checks' chunk
(`opCheck` in `apps/web/config/shared-helpers.ts`): every opening that loads one loads the
other, and a chunk of its own was one request more for Code, Music and Audio (2026-11-20;
acceptance: `the op aliases join the op checks' chunk`). It turns each op into its canonical form:

- **Name.** In this order: the exact name; an entry of the op's `aliases`
  (`OpEntry.aliases` in the domain's catalogue); the same name in the other casing
  (`insertContent` for `insert_content`, `setCell` for `set_cell`), and for PDF the name
  without its `pdf_` prefix (`pages_rotate`, `pagesRotate`). A spelling that could stand for
  two ops matches none, and the op goes on to the usual `unknown_op` with `did_you_mean`.
- **Fields.** `OpEntry.fieldAliases` maps an alias to the field it stands for; a dotted key
  names a nested field (`paragraph.indentFirstLine`), and a target starting with `!` takes a
  boolean inverted (`hidden: true` is `visible: false`). An alias given together with its
  field is left as it is, so the unknown-field check below reports it.
- **Answers echo the canonical name**, so a client learns it: an answer whose batch had ops
  sent under another name lists them in `detail.aliased: [{ index, sent, op }]`, and
  `detail.failures[].op` and `detail.records[].op` (where a domain's records name ops) carry
  the canonical name. Using an alias adds no warning. The MCP tool list stays the same
  because apply schemas carry no op names.

The first aliases (API review, 2026-11-19):

| Domain | Canonical                                                                                    | Also accepted                                               |
| ------ | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| docs   | content ops in camelCase (`insertContent`, `defineStyle`, `addComment`, …), as the block ops | the in-app tool names (`insert_content`, …), permanently    |
| docs   | `target.nodeType` `heading`, `paragraph`, `listItem` in the guide                            | the editor's `docHeading`, `docParagraph`, `docListItem`    |
| docs   | `setParagraphFormat.indentFirstLine`, `defineStyle.paragraph.firstLineIndent`                | each other's spelling                                       |
| slides | `deleteElement`, `deleteSlide`                                                               | `removeElement`; `removeSlide`, `removePage`                |
| design | `removeElement`, `removePage`                                                                | `deleteElement`; `deleteSlide`, `deletePage`, `removeSlide` |
| image  | `setLayer.visible`                                                                           | `hidden` (inverted)                                         |
| design | `setMediaClip.muted`                                                                         | `mute`                                                      |
| audio  | `gain.db`                                                                                    | `gainDb`                                                    |
| slides | `setTransition.kind`, `addChart.kind`, `addMedia.bytes`                                      | design's `effect`, `type`; `src` and `path`                 |
| design | `setTransition.effect`, `addChart.type`, `addElement.element.src`, `updateElement.set.src`   | the slides words `kind`, `kind`; `bytes`                    |

**Recolour a deck** (agent trial, 2027-01-01). `recolorDeck {palette, mode?}` of a .pptx is what
`recolorDesign` is for a design, with the same mapping (`packages/platform/src/palette-map.ts`):
by lightness rank, `whole` or `accents`. It moves the slots of every theme part and every
`srgbClr` of the slides, layouts, masters, charts and diagrams; what refers to the theme follows.
A theme's six accents and a chart's series stay apart, a series in a theme colour among them.
What stands inside a picture (its duotone, its transparent colour) stays. A text of a shape or text box below 3:1
on its shape, the shape under it or the slide's plain background takes the palette's colour that
reads best; over a picture or a gradient, and in a table, it is left to `slides check`. The answer
counts `colors` and `texts`. Acceptance (`packages/pptx-ops/tests/glad/recolor.test.ts`): `moves
the theme and the colours of its own, in the saved file`, `"accents" leaves blacks, whites and
greys`, `keeps the series of a chart apart`, `keeps a series apart from one in the theme's
colour`, `leaves the colours inside a picture`, `a text over a picture or a blank slide keeps its
colour`, `a text that would be hard to read takes the colour that reads best`.

**Chart colours** (agent trial, 2027-01-01). A chart's colours are `colors` in every op and spec:
slides `addChart` and `setChart.patch`, the deck spec's `chart`, sheets `addChart` and
`editChart`, design `addChart` and `setChartData`. A list colours the series in order, repeated
when it is shorter; on a pie or doughnut, the slices. `{"<index>": "#RRGGBB"}` colours single ones
by 0-based index and leaves the others. The older names stay and mean the same everywhere:
`colorScheme`, `palette` and `seriesColors` (in design a `palette` that is a word is still the
named palette, and the `seriesColors` of `setChart.patch` and of sheets `editChart` is still a
series' colour on a pie). In `setChart` the indices count the series the patch leaves, new ones
included. Slides and the deck spec also read a series' own `color`, as design does. One module
reads the field, `packages/platform/src/chart-colors.ts`. Acceptance: `chart colours go by one name, and the older
names mean the same` and `setChart colours a series it adds`
(`packages/pptx-ops/tests/glad/ops.test.ts`), `addChart and editChart take
colors, and the older names mean the same`, `a pie's colors are its slices'`
(`packages/cli/tests/xlsx-chart-series.test.ts`), `chart ops take colours under every editor's
name, a list or by index, and the gap width` (`packages/artboard/src/agent/surface-ops.test.ts`).

A design box (`x`, `y`, `width`, `height` in page px) and a slides `offset` (`{x, y, cx, cy}`
in EMU) are not aliases of each other: the units differ, so a renamed field would land at the
wrong size (trial, 2026-12-11).

Unknown fields: every domain refuses an op field it does not take, with the failure
`code: "unknown_field"`, `field` (the first unknown one, with its path for a nested field) and
`did_you_mean` (the closest allowed field, or the one it shortens), after field aliases are
resolved. One helper builds the refusal (`unknownFieldError` in
`packages/platform/src/op-check.ts`; the CLI's checks for slides, docs and design use it
too), so the message reads `unknown field "colour" (did you mean "color"?); fields: …` in
every domain.

Units in the guide: a number field shows the unit its description names (`n(-60..12 dB)`);
a word in the description is not a unit (`in` is never read as inches, so
`transpose.steps` prints `n(-28..28)`). The image editor's `setLayer.opacity` is 0..100 while
the other domains use 0..1: a value below 1 that is not a whole number is applied as given
and warned with `opacity_scale` (did you mean that value times 100?).

Acceptance (`packages/platform/tests/op-alias.test.ts`, `packages/cli/tests/batch-domains.test.ts`,
`packages/cli/tests/op-aliases.test.ts`, and each editor's own test):

- `an op name resolves exactly, by alias, by the other casing and without the pdf prefix`
- `a spelling that could mean two ops resolves to none`
- `field aliases rename top-level and nested fields and invert a boolean`
- `an alias given with its canonical field is left for the unknown-field check`
- `<domain> apply accepts the other casing of an op name and answers the canonical name`
- `<domain> apply refuses an unknown field with unknown_field, field and did_you_mean`
- `docs content ops are camelCase and the tool names stay accepted`
- `every domain catalogue uses camelCase op names with the PDF prefix exception`
- `music apply runs add_track and reports addTrack as its canonical name`
- `sheet apply runs set_cell and reports setCell as its canonical name`
- `docs nodeType heading, paragraph and listItem target the editor's blocks`
- `slides and design accept each other's delete and remove words`
- `slides and design accept each other's transition, chart and video field names`
- `the in-app <editor> apply accepts the same aliases` (design, music, svg, audio, image,
  text, docs, sheets)
- `a unit is never read from a word in a description`
- `image setLayer opacity below 1 warns opacity_scale`

## Choices

A field that takes one of a list of values refuses any other value, and the refusal names the
values it takes; an op never falls back to a default (an unknown `tableStructure.kind` once
deleted a column). Slides ops have no schemas: their choices are in `CHOICES`
(`packages/pptx-ops/src/glad/choices.ts`), checked before the op runs. Only a value that may have
several shapes (a colour, a fill) is refused without the names. Two tests send a nonsense value
to every such field; they take the fields from the catalogs, so a new op is covered or fails:

- `packages/cli/tests/op-choices.test.ts` (every domain but Slides):
  `a field with a list of values refuses another value and names the choices`
- `packages/pptx-ops/tests/glad/choices.test.ts` (Slides)

## Lifecycle

Both editors build their surface with `createAgentSurface` from
`@gladoffice/platform/agent-surface` ([agent-rpc.md](agent-rpc.md)): selection
capture, one active run, serialized calls and error sanitizing. Editors supply only
a host: prompt, tools, bounded context, selection, tool execution and run undo.

An editor whose surface is large loads it with the first agent call:
`lazyAgentSurface(load)` from `@gladoffice/platform/lazy-agent-surface` wraps the
editor's own `import('./surface')` (so the chunk split stays in the editor's package).
A failed import is tried again on the next call; after `dispose` every call replies
`disposed`, and a surface that finishes loading after that is disposed at once; a
method the loaded surface lacks replies `unsupported`; `execute` passes its call
options (progress) through; `ready()` gives the loaded object, for an editor's own calls
beyond the surface (Docs' selection capture and queue). SVG, Image, Audio, the artboard
editors (Slides, Design, Video) and Docs use it. Acceptance
(`packages/platform/tests/lazy-agent-surface.test.ts`):
`nothing loads before the first call and the surface loads once`,
`a failed load is tried again on the next call`,
`after dispose every call replies disposed and a late surface is disposed`,
`a method the surface lacks replies unsupported`,
`execute passes its call options through`,
`the before hook runs beside the load on every call`,
`ready loads the surface once and gives the loaded object`.

### A document still opening

Docs and Sheets hand over their surface before the file is open; the other editors return
from their mount, and so announce it, with the document open. In the two, `inspect` and
`beginRun` wait until it is (`openingWait` in the same module), so a message sent meanwhile
is answered over the file, never over the empty page or grid that stands in for it. The
wait ends at once when the open fails, the tab closes or the user presses Stop, and is
refused after 20 seconds as still opening; the dock shows "Preparing your request…" with
Stop during it (2026-12-22). A workbook also finishes opening where the browser draws no
frames (a hidden page, a background tab in Firefox), and an outside call canceled during the
wait edits nothing. A workbook is open once its first cells are in: where a scroll has
already asked for them, the opening waits for that read, and so does an assistant's read of a
range on its way, which asks again itself if that read did not bring it. A scroll never waits
for another's read. The wait ends when the read comes back or fails, and when the workbook
closes. Acceptance:
`apps/sheets/tests/range-on-its-way.test.ts`:
`the opening waits for the read a scroll has on its way; another scroll does not`,
`a failed read ends the wait`,
`closing the workbook ends the wait for a read that never comes back`,
`an assistant’s read of a range on its way is answered, and asks again if that read fails`;
E2E, `sheets-agent-ops.spec.ts`:
`a message sent while a workbook opens is answered over the workbook`;
`apps/sheets/tests/open-without-frames.test.ts`:
`a workbook opened where no frames are drawn still reports its first range`;
`apps/web/tests/control.test.ts`:
`a call canceled while its run begins edits nothing, and the run serves the next call`;
`openingWait ends every wait at release, or after 20 s, and waits again afterwards`;
Docs: [docs-shared-agent.md](docs-shared-agent.md), Browser adapter mount;
`apps/sheets/tests/shared-agent-binding.test.ts`:
`a request while the workbook opens waits for it and never reads the placeholder grid`,
`a workbook that fails to open, or closes, refuses a waiting request at once`;
`packages/ai-web/tests/agent-session.test.ts`:
`Stop ends the wait for a document still opening at once, and the wait shows as preparing`.

## Code & Text

- Context: file name, encoding, line ending, line count, the first lines numbered
  (bounded) and the captured selection (line range and bounded text).
- `text_read {from?, count?}` pages numbered lines, at most 400 lines or 24,000
  characters per call, and says where the next page starts.
- `text_apply {ops}` validates the whole batch with the shared `applyTextOps`
  (`apps/code/src/agent/text-apply.ts`, which the first edit loads: with the case rules and the
  sorting it put Code's first open at 1,661 ms of 1,650; `what runs the AI's text ops is out of
Code's first open and kept for a first offline use`, `apps/web/tests/shell-registry.test.ts`), then
  installs one CodeMirror transaction (common prefix and suffix trimmed) isolated in
  the editor history, so Ctrl/Cmd+Z undoes it too. Encoding, BOM and line endings
  stay with the mount's save path. Its step summary, which the dock shows as given, is
  in the interface language and says what changed where ("Inserted 3 lines at line 12",
  "Deleted …", "Changed …"), as are the read and render summaries (`text step summaries
say which lines changed, in the interface language`).
- `text_diff {}` returns the unified diff from the file as it is on disk now to the open
  text (the shared `textDiff`; editors/code-text.md, Compare), or says the file has none on
  disk. The MCP `text_diff {file, from}` diffs two files with the same function.
- `text_list {path?}`, `text_project_read {path}` and `text_project_write {path, text}` work on
  the folder open in the Project panel, never on the open file (editors/code-text.md, Project
  folder). The MCP `text_list {folder, path?}` lists any folder the same way.
- Run undo: CodeMirror joins history events only by time, so each `text_apply` is
  one isolated history event and a run is that run's events. "Undo run" undoes them
  with the editor's own undo while the document and history still end with them;
  after a later edit it answers `not-latest`.

## Design and Slides

- Edits are refused in Slide Master view; the agent edits masters from the slides with the
  master ops (Slide masters and layouts, below).
- **The veil** (decision 2026-12-31). While one batch of the AI's edits runs (one edit call, of
  the panel's assistant or an outside AI) for longer than half a second, a veil lies over the
  canvas with "AI is editing…" and **Stop**; a shorter one shows nothing, so nothing flickers. It
  goes with the batch, not with the run: an outside AI pauses inside a run to look and think. It
  covers the canvas only: the page list, the wheel, a finger or the middle button still turn,
  scroll and zoom the page; a press, a drop and a menu on the canvas do nothing. It never takes
  the focus, and typing goes on; an edit the user makes meanwhile makes the batch refuse itself,
  as always ([agent-rpc.md](agent-rpc.md)). A screen reader hears it once for each batch that
  shows it. Stop takes the veil away at once; the batch then changes nothing (what one had
  already put in place stays), the panel's run ends as with its own Stop, and an outside AI is
  told that the user pressed Stop, for every call until it ends its run (`tab_end_run`). After the
  panel's Stop the veil goes with the call, also when its work never ends (a stalled download).
  Work that holds the page itself, with no wait in it, cannot show the veil. Code:
  `agent/changes.ts`, `components/canvas/AgentVeil.svelte`; `batch` of the shared surface.
  Acceptance (`packages/artboard/src/components/canvas/AgentVeil.test.ts`): `a batch over half a
second shows the veil, which goes with the batch`; `a batch under half a second shows nothing,
then or later`; `Stop takes the veil away, changes nothing and ends the run`; `the veil is
announced once and leaves the focus where it is`; `the canvas under the veil still scrolls, and
takes no press`; `packages/ai-web/tests/agent-session-transcript.test.ts`: `the editor's own Stop
ends the run as the panel's does`.
- Context: name, kind, size, page count, current page and the selected elements. The
  document context names the selection in a line of its own (page, ids and text) and
  says that "this", "it" or "the selected …" in the request mean those elements, so an
  edit changes only them unless the user asks for more (`the context names the selected
elements and scopes "this" to them`; "make this shorter" with the title selected
  rewrote every text of the flyer, t03, 2026-11-05).
  **What the pages use** (2026-12-31; TODO, huashu-design ideas, the appearance ledger). A read
  of a whole presentation, design or video of two pages or more carries `used` before its
  pages: `pages`, one line a page for the last 20 (`3: title top left, picture right | dark blue,
Anton | fade`: where the largest text stands, the pictures, charts and tables of 8 % of the
  page or more, three or more like boxes as a row, column or grid, or else the largest other
  text; the ground's tone and hue, or `picture` or `gradient ground`, and the largest text's
  font; the transition and the elements' effects, or `still`), `repeats`, the runs of neighbours
  with one layout (`4-5`), and one sentence that says to give the next page another layout inside
  the same look. It is computed from the pages, never stored. A design too
  large to read at once carries it beside its page list. `deck_page` returns the same over
  the page files written so far, so a deck built a page a call sees it before the next page.
  Websites and apps have none: their pages share a layout on purpose. One module,
  `packages/artboard/src/agent/page-ledger.ts` (budget 220 lines), for the app, the CLI
  (`design read`, in its text too) and MCP. Acceptance (`page-ledger.test.ts` beside it):
  `design_read names the layout, the look and the motion of each page`, `neighbours with one
layout are named`, `a shape or picture over the whole page is its ground`, `a website, an app,
one page and a read of one page have none`; the staged deck's in
  `packages/cli/tests/mcp-deck-roots.test.ts`.
  `design_read {page?}` returns `describeDesign` (bounded at 48,000 characters). A
  document too large to read whole, read without a page, gives the page in view in full
  plus `pageIndex` (each page's index, name, role and element count) and a note to read
  another page with `page` (`gives the page in view in full and an index of the others`);
  only a single page over the bound is refused. Decks add each slide's layout, notes and hidden state and the layout list.
  A video adds its timeline (`video`), and its op group `video`, prompt line and
  `export_video` tool load only while a video is open ([video.md](video.md), 6).
  Each page shows its page role and each element its role (`title`, `subtitle`,
  `body`, …; template-semantics.md) when it has one, so the model can write the text of
  a role with `setText` without touching its look.
- The prompt (real-model review, 2026-11-05) also: cites `[slide N]` in a deck and
  `[page N]` elsewhere; once the design is written, allows at most 6 render or
  `design_check` rounds a request, then a report of what is left (3 counted from the
  start cut builds short, showcase 2026-11-05; ai.md, Run budget); has the reply list numbers, names, dates or quotes the user
  did not give as placeholders; after a template or `write_content` on existing content,
  says which sections or texts were left out; in a deck, sizes text for the slide (on a
  1920 px wide slide titles 56–80 px, body 28–40 px, never under 24 px); replaces a
  template's photos that do not match the topic through `picture_search`; on a website,
  describes a one-page site (a landing page with several sections) with `write_design`,
  since `write_content` makes one page per entry (it made a six-page site of section
  bands, 2026-11-05); on a website or an app, links a new page from the navigation (and the
  footer nav when there is one) in the batch that adds it (`unlinked-page`, above;
  `the site prompt links a new page from the navigation`). One template per request was already a rule (`the prompt cites
pages by their name, bounds checks and flags invented facts`).
- **Refused or nothing to do:** every tool changes the design through one function (`edit` in
  `agent/surface.ts`), so none reports as applied what the editor refused. An edit of a website's
  generated pages alone, or one that lands once Slide Master view is open, is an error; beside
  changes that land, also a restyle of the whole design, the answer's `generatedPages` says that
  these pages follow the design when they are made again and an op on one alone was left out. An edit that finds
  everything as asked answers `changed: false` and counts as no change. Acceptance
  (`packages/artboard/src/agent/surface.test.ts`): `an edit the editor refuses is never reported as
applied`, `a website's only generated page stays: removing it is refused, a restore keeps it`, `an edit that finds everything as asked says that nothing changed`, `an edit that lands
once Slide Master view is open is refused` (`attachments.test.ts`).
- `write_content`, `apply_template` and `design_check` name the template's sample
  content left: `sampleText` (texts), `templateContacts` (its e-mail and web addresses
  and phone numbers in a text or a link) and `templatePictures` (its pictures still in
  their frames, by picture, with the pages each is on), each with what to do next.
  `design_check` counts a picture the editor placed from the template or picture site as
  present, not as a remote address (every template photo was an error, so the model
  deleted them) (`design_check accepts the template's pictures and lists those still in
place`, `write_content and apply_template report the template's contacts and pictures
left`).
- `design_apply {ops}` runs the shared ops atomically on an immer draft of the
  current document and installs the result with one `mapDocument` (one undo step).
  A batch that adds validator errors (a remote picture, a fill that is not a colour)
  is refused with them and changes nothing; errors the design already had stay
  allowed (page numbers aside). `gladoffice design apply` refuses to write the same way.
  A batch that leaves a text reading below 3:1 against what is behind it (its own
  highlight, the topmost opaque shape under it, else the page; not over a picture), where
  it read well before, is applied and its result lists those texts as `lowContrast`
  (`page`, `id`, `color`, `backdrop`, `contrast`) with a `hint` to use a lighter or darker
  shade or say why not (`design_apply tells the model which texts it made hard to read`).
  On a website, a fixed page (not laid out automatically) grows to hold what a batch
  places below its end (`design_apply grows a website's page to hold what it places below
its end`; a site built element by element on a blank page ran off its 1024 px and the
  model tried to resize the page as an element, 2026-11-05). Every batch takes this step,
  in the app, the bridge and the CLI's `design apply` alike (`design apply grows a
website's page to hold what it places below its end`; the CLI left 25 elements below a
  900 px page, 2026-11-19).
  On a page laid out automatically (every template website page), the elements a batch
  adds at the page's top level become one section in reading order instead of one
  layout item each: when they all fall inside one section's box they join that section
  (out of its auto layout, where they were placed); otherwise they become a new section
  group (their union box, the page's width), placed before the first section that
  starts below their top and never after the footer section (`section: 'footer'`);
  the result names it as `sectioned` (`design_apply adds a page's new elements as one
section in reading order, before the footer`; "add an FAQ at the bottom" stacked a
  navy band, a rule and six texts as separate blocks after the footer, t06,
  2026-11-05).
  A batch that hides a text under an element drawn above it (half its glyphs or more, as
  `design_check`'s `overlap`), where it was not hidden before, lists it as `hidden`
  (`page`, `id`, `under`) with a `hiddenHint` to move the cover below it (`design_apply
names the texts a new element hides`; "make this deck look more modern" put cards over
  the text of slides 3 and 4, 2026-11-05).
  An op that names an element by `id` (or `ids`) and is also given a `page` acts only
  when the element is on that page; otherwise it is refused (`target_not_found`) with
  where the element is and, on the given page, the ids of the elements that look like it
  (same type, and the same box, name or text: the copy `addPage` with `duplicate` made)
  as `available`, the closest as `did_you_mean`: `element "num" is on page 0, not page
2; on page 2 the element like it is "k3f9a2" (a duplicated page's copies have new
ids: see addPage's copies)`. Before, ops without a `page` field dropped it and edited
  the element where it was (a video built scene 1, duplicated it three times and set
  each step's number with the page-0 id and `page` 1–3, so page 0 got step 4 and the
  copies kept step 1, real-model evaluation 2026-11-13), while `setFill` with both
  refused (`an op given a page its element is not on is refused with the look-alike on
that page`). `addPage` with `duplicate` returns `copies`, each original element id
  with its copy's id (`addPage with duplicate returns the ids of the copies`).
  `resizeDocument {width, height, scaleContent?}` is Resize › Resize this design: the
  document's page size; `scaleContent` `true` (the default, unlike the dialog's: agents and
  scripts rely on it) lays the content out again with uniform scale and edge anchoring, a
  deck's slides as one piece; `"whole"`, the dialog's default, scales each page as one drawing;
  `false` leaves it; refused on a
  website or app, which has no Resize (editors.md, Resize by kind). A deck takes any size, as Slide Size's
  custom size does (`design_apply resizeDocument changes the document and undo run
restores it`; asked for a vertical 1080×1920 video the model said its tools could not
  change the size, 2026-11-13).
  `setFold {type, direction?, panels?, page?, side?}` folds a design's pages as a leaflet and
  returns each page's panels, which a read lists too ([leaflets.md](leaflets.md), Agents).
  The op schemas take plain colours only (fills, gradient stops, text and run colours).
  Optional rendering styles, picture fills and nested table/chart styles are checked
  too, before any edit is installed. Shape `setFill` replaces picture and pattern
  fills, matching the manual fill control. Imported default shapes keep only the
  supported default style fields, so inserting a shape cannot inherit hidden resource
  URLs from a file.
- Fields: `updateElement.set`, `addElement.element` and `write_design` elements take
  only the fields an element of their type has in the editor's controls, each value
  checked by the op schema (`design-ops.ts`, `SETTABLE`): position and size,
  rotation, opacity, name, hidden, locked (a new line of height 0, as models write a rule,
  takes its stroke width as height: `a new line of zero height is a rule as thick as its
stroke`); text style and list fields; shape, line and
  picture fields; a table's text style, padding and border; a clip's loop and volume.
  A line also takes its two ends, `x1, y1, x2, y2` (page px; video gaps, 2026-11-18): any
  of them makes it a straight connector between the two points (its box and flips from
  `connectorBox`, utils/connectors.ts; an end not given stays where it was, a glued end
  given comes unglued; with x, y, width or height in the same fields it is refused). The
  editor draws it and edits it by its ends, and every export keeps it (PowerPoint
  `p:cxnSp` with its flips, SVG and PDF the path), so a diagonal light ray is one line, not
  a turned thin rectangle; `design_read` shows a straight connector's ends as `x1, y1, x2,
y2` (`addElement takes a line between two points`, `updateElement moves one end of a
line`, `a line's ends cannot come with its box`). An arc, block arc, pie or chord
  (`prst:arc`, `prst:blockArc`, `prst:pie`, `prst:chord`) takes `startAngle` and
  `endAngle`: degrees clockwise from 3 o'clock, PowerPoint's convention (270 is 12
  o'clock), drawn clockwise from start to end; they write the shape's adjustments `adj1`,
  `adj2` (`a:avLst`), so the yellow handles, PowerPoint and every export follow, and any
  other shape refuses them (`an arc takes its start and end angles`). A shape takes
  `strokeFade` (0–1): its stroke fades out over that share of its length at its end
  (editors/design-formatting.md, Stroke fade; `an arc's stroke fades out over its last
part`). A shape takes `fillSketch` (`{style: hachure | cross-hatch | zigzag | dots, angle?,
gap?, width?, roughness?}`, drawn in its fill colour; `null` removes it), and shapes and
  lines take `strokeKind` (a drawn line kind; `null` a plain stroke, which also drops
  `strokeParams`) and `strokePasses` (2 draws a hand-drawn line twice; 1 removes it; dropped on any other kind)
  (editors/design-formatting.md, Hand-drawn fills and the two-pass outline; `updateElement
sets and removes fillSketch, strokeKind and strokePasses`).
  A picture's `filters` (grayscale, sepia 0..100; brightness, contrast, saturate 0..200 with
  100 unchanged; blur 0..20 px; hueRotate 0..360) change only the filters named, as the
  Filters sliders do, and `design_read` shows the ones that change the picture (owner
  decision #28, 2026-11-14: "make a black-and-white version" had no op;
  `design_apply updateElement sets a picture's filters, keeping the ones it does not name
changes the document and undo run restores it`). The CLI and MCP `design_apply` run the
  same op list.
  `text` and a shape's `fill` go through the editor's setters (runs cleared, picture
  and pattern fills replaced). Everything else is refused with the op that writes it:
  animations (`addAnimation`, `setAnimation`, `removeAnimation`), effects
  (`setEffects`), links (`setLink`), picture fills (`setImageFill`), runs
  (`setRichText`), table cells and charts (their ops), a number input's name and a
  result's formula (`setInteractive`; ai.md, Interactive elements), ids, types and children. The
  published schema of `set` and `element` stays small (the field list is in
  `guide elements` in the app and `guide design elements` in the CLI); the fields are
  checked as the op runs.
- **Units and ranges.** `guide elements` lists each field with its unit and range where
  it has one (`letterSpacing (em, -0.5..0.8)`, `fontSize (px, 6..600)`, `lineHeight (× the
font size, 0.5..4)`, `rotation (degrees)`, …), and a refused value names the field, its
  unit and its range: `set.letterSpacing: Too big: expected number to be <=0.8
(letterSpacing: em, -0.5..0.8)`; a string where a number goes says so the same way
  (`a refused field names its unit and range`). Letter spacing is a share of the font
  size: the templates use -0.08 to 0.61 em; a model writing pixels (2 for "2 px") spread
  an eyebrow's letters a font size apart over two lines (showcase 04, 2026-11-05), so the
  range is -0.5..0.8 em, for runs and `measure_text` too.
- **Shape names.** `shapeId` takes a shape of the library (`rect`, `rounded-rect`,
  `circle`, `star-5`, …) or a PowerPoint preset as `prst:<preset>`; `guide elements`
  lists the library's names (`the elements guide lists the valid shape names`). The
  everyday names a model writes resolve to the library shape that draws them
  (`common shape names resolve to library shapes`), case, spaces, hyphens and
  underscores aside: rectangle, rect, square, box → `rect`; rounded rectangle,
  roundRect, roundedRect → `rounded-rect`; ellipse, oval, circle → `circle`; capsule,
  stadium → `pill`; star → `star-5`; plus → `cross`; bolt, lightning bolt →
  `lightning`; tick, checkmark → `check`; an OOXML preset name (`roundRect`, `star7`,
  `flowChartDecision`) → the shape that draws it. Any other name is refused with the
  list of names (`an unknown shape name is refused with the valid names`).
- **A text's height.** A text `addElement` makes without `height` stores the estimated height of
  its lines (`estimateTextHeight`), not the 50 px of a new box, so the layout ops of the same
  batch find it where it is drawn. `makePageResponsive` names the element it would move (`a page
of texts added without a height can be made responsive; a refusal names the element`; agent
  trial, 2027-01-01).
- **Your own ids.** `addElement`'s `element.id` names the new element (unique in the
  document, else the op is refused); later ops of the same batch may target it, so a
  batch that adds a card and styles it needs no second call. Each record of a batch
  answers in op order, `created` being the new id (`addElement takes the caller's id and
later ops of the batch use it`).
- Ops beyond elements (one catalog for the dock, the bridge and the CLI; names and
  shapes follow `packages/pptx-ops` where they fit; px and page refs instead of EMU
  and slide targets). Each runs the editor's own edit, the code the UI command runs:
  - Arrange (`utils/arrange.ts`, the store's commands): `reorderElement {ids, dir}`,
    `groupElements {ids, id?}` (`id`: the new group's own, unique, as `addElement` takes one, so a
    camera group is named and animated in the same batch; `arrange-ops.test.ts`: `groupElements
takes an optional id that later ops of the batch target`), `ungroupElement {id}` (any depth), `fixPositions {id}`, `alignElements {ids, mode, to?}`,
    `distributeElements {ids, axis}`, on top-level elements of one page (a group child
    is refused: its group moves it), except `reorderElement`, which takes elements at any
    depth of one page: each changes its paint order among its siblings (its group's
    children or the page's). In an auto layout (a website or app page after
    `write_design`, a layout frame) the in-flow children keep their order, which is the
    layout: an out-of-flow child (`absolute`: a ground, a decoration) moves as on a free
    page, and an in-flow child moves past its out-of-flow siblings instead (`front` above
    all of them, `back` below all, `forward`/`backward` past one), its in-flow siblings
    keeping their side of it. Breakpoint `order`s are kept by writing the old index where a
    sibling had none. Before (live check 2026-11-07, run D) every element of a converted
    website page was refused as "inside a group" and ungrouping broke the layout, so the
    model's fixing turn was lost (`reorderElement orders an element inside an auto layout
without moving the layout`; `store/editorStore.test.ts`: `reordering in an auto layout
keeps the flow order`).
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
    `layout: 'honeycomb'` (owner, 2026-12-02; stylepick.md, The Honeycomb layout) places
    two or more elements as a hive of hexagon frames (`utils/honeycomb.ts`, the same
    helper as the Position menu's **Honeycomb** button): rows of `columns` cells (default
    the square root of the count rounded up), each cell a square box holding the library's
    flat-topped `hexagon`, every second cell of a row half a cell lower so the rows
    interlock; `gap` is the px between neighbouring edges (default 8 here). The cells fill
    the box's width (a given box's height too, whichever is smaller; the lower half row
    counts only when the last row has a second cell), from its top left. A
    picture is cut to `mask: 'hexagon'` and a plain shape becomes `shapeId: 'hexagon'`, both
    sized to the cell; anything else keeps its size, centred in its cell; every cell loses
    its rotation. Nothing moves, and the op is refused, when the group could not be made
    (an element already as deep as groups nest) or the gaps leave no room in the box for
    cells of at least 1 px. A refused op is a rejection whose reason names the rules ("a
    honeycomb takes two or more top-level elements, no element already nested as deep as
    groups go, and a box with room for cells of at least 1 px after the gaps"), so the agent
    can change its input (`arrange-ops.test.ts`: `a refused honeycomb names the rule an
element as deep as groups nest breaks`). From the Position button
    a refused arrangement is silent: nothing changes, no undo step is added and the selection
    stays as it was; there is no message (owner decision, 2026-12-04: no new UI). The
    Position button (two or more selected elements, like the
    op) takes the selection in reading order (rows
    within half the smallest height of each other count as one row). The elements
    become one group, in the given order, that carries `honeycomb: {columns, gap}`
    (auto-layout.md, Honeycomb) and is returned as `created`; `fit` does not apply
    (`arrange honeycomb cuts pictures and shapes to hexagons in interlocking rows`,
    `utils/honeycomb.test.ts`: `cells of a hive interlock with the gap between edges`,
    `a hive fits the box width, and a given box's height`, `a cell loses its turn, and
nothing moves when the group would be too deep`, `nothing moves when the gap leaves no room
for the cells`, `a last row of one cell needs no room for a lower half row`, `reading order takes rows within half a
cell as one row`; `store/editorStore.test.ts`: `Honeycomb arranges the selection in
reading order as one hive, in one undo step`, `Honeycomb takes two elements`;
    `agent/surface-ops.test.ts`: `arrange takes a row gap wider than 2,000 px`).
  - `renameDocument {name}`: the document's name, which is the tab's title and, for a
    document never saved, the file name of its first save (`<name>.glad`, or the Save
    As format's extension); a saved document keeps its file name until Save As
    (`renameDocument renames the document and its first save`).
  - `setSiteSettings {title?, description?, shareImage?, favicon?, lang?, url?, form?}`: a
    website's settings, which its HTML export writes into every page's head, and where its
    forms send (editors/website-app.md › Website settings, Form submission).
  - **Form controls** (owner decision, 2026-11-30; editors/website-app.md, Form controls),
    websites and apps only, as Elements offers them (any other document refuses them and
    says where they are offered): `addFormControl {page, control, parent?, index?, id?}`
    with the box (`x`, `y`, `width`, `height`) and the control's fields (`label`, `name`,
    `value`, `placeholder`, `checked`, `step`, `min`, `max`, `options`, `fontFamily`,
    `fontSize`, `fontWeight`, `color`, `fill`, `stroke`, `strokeWidth`, `radius`) adds one
    control (`text`, `email`, `number`, `textarea`, `checkbox`, `radio`, `select`,
    `button`) built by the editor's own factory, with the panel's defaults (a field
    given no `name` takes it from its label, as website-app.md says; a number input is named
    `input1`, `input2`, … and starts at 0; a select starts with options 1, 2, 3).
    `parent` puts it inside a group, at `index` of its children (default: last); in a layout
    frame it joins the flow there, so a form field sits in its section's column instead of
    over it; without `parent` on a page laid out by auto layout it joins the page's flow at
    `index`, unless it is given `x` or `y`: then it stays where it was put, out of the flow
    (`layout.absolute`; trial 2026-12-11, controls at x 840 drew at x 0). Either way the
    stored design is relaid at once, so the CLI saves it as the app does. The batch is judged
    by what it touched (the elements its ops name and create, and their children): an error
    the relayout leaves on an untouched sibling (a heading a row squeezed to no width) does
    not refuse it; a batch with an op on a whole page or the document is judged whole
    (`a batch is refused only for errors in what it touched: a sibling its layout squeezed is
no reason`). A new number input starts at 0, or at its nearest bound when 0 is outside `min` and
    `max`. `setFormControl {id, set}` changes the same fields of an existing control.
    Each field is checked as the form toolbar checks it, and a field the control does not
    have is refused with the fields it has: `placeholder` only on text, email, number and
    textarea; `checked` on checkbox and radio; `step` (> 0), `min` and `max` (null removes
    one; min ≤ value ≤ max) on number; `options` (1–100 non-empty, unique) on select, whose
    `value` must be one of them or empty; `value` on everything but button; `fill`,
    `stroke`, `strokeWidth` and `radius` not on checkbox and radio; a number input's `name`
    is a formula word, unique (as `setInteractive`), a radio's `name` is shared by its group.
    A control added without `color`, `fill` or `stroke` keeps the factory's dark-on-white
    look only where its text reads at 4.5:1 on the fill behind it; elsewhere (a dark band)
    its label takes the first of the shown scheme's text, ground, surface and primary, then
    near-black and white, that reads there, the field is filled with that backdrop and
    outlined in the label's colour, and a button swaps the two, so role colours follow
    light and dark in the export (Alpha trial, 2026-12-11: labels drawn dark on a dark band
    and, swapped, white on a pale one; `fitFormColours`, "a control added on a dark section
    takes the scheme colours that read on it").
    Every export draws an op's control as it draws one inserted by hand (the same element),
    and `design_read` shows each control's kind, label, name, value and settings as `form`
    (a number input also as `input`, with its step, min and max)
    (`agent/form-ops.test.ts`: "addFormControl adds every control a website offers, as
    Elements does", "addFormControl puts a control into a layout frame's flow",
    "addFormControl takes its place in a laid-out page's flow and the saved design follows",
    "addFormControl placed with x and y on a laid-out page stays where it was put",
    "design read shows a number input as form too, with its calculator settings (it starts
    at its nearest bound)",
    "setFormControl changes settings and style, one undo step", "form ops refuse fields a
    control does not have, with its fields", "form ops are offered on websites and apps
    only", "controls added by ops export as native labelled controls, as inserted ones do").
  - **Auto layout, sizing, constraints and breakpoints** (owner decision, 2026-11-30;
    auto-layout.md; editors/website-app.md, Auto layout and breakpoints), websites and apps
    only, each the Layout popover's own write (`components/responsive/ops.ts`), so a
    website `write_design` laid out stays adjustable. `at` is `desktop` (default: the stored
    design; an app's base phone screen), `tablet` or `phone` (an app has no `phone`: its
    tablet applies from 600 px). At `desktop` an op writes the element's own fields; at a
    breakpoint it writes that breakpoint's override, keeping only what differs from what it
    inherits (`setOverride`). After each op the page's stored geometry is relaid at the
    document's width (auto-layout.md, Principles 1), in the app, the bridge and the CLI alike.
    - `setAutoLayout {id, at?, on?}` with `direction`, `gap`, `lineGap`, `padding`, `wrap`,
      `align` and `justify`: a group's auto layout. `on: true` turns it on as the switch
      does (the converter, nothing moves), `on: false` removes it as Remove auto layout does
      (every child stays where it is drawn); both only at `desktop`. `padding` is one number
      or `{t, r, b, l}` (`l` is the start side: the right on a right-to-left page); `wrap`
      only on a row; gaps and padding 0–2000 px.
    - `setSizing {id, at?}` with `width`, `height`, `grow`, `minWidth`, `maxWidth`,
      `minHeight` and `margin`: a child laid out by its parent's auto layout: `width`
      fixed, fill or hug, `height` also ratio (hug only for text and groups, ratio not for
      text, as Sizing offers), `grow` the fill share, min and max px (null removes one; min
      ≤ max), `margin` `{t, r, b, l}` px outside it (null removes it). A child its parent
      does not lay out is refused, naming `setConstraints`.
    - `setConstraints {id, at?, absolute?, h?, v?, pin?}`: `absolute` is Ignore auto layout
      (only in an auto layout); `h` and `v` the constraints of an element placed absolutely
      (the other axis keeps its value); `pin` is Fixed when scrolling (`top`, `bottom`,
      `stay`, null for off).
    - `setBreakpoint {id, at, reset?}` (`at` tablet or phone) with `hidden`, `index`, `x`,
      `y`, `width`, `height`, `fontSize`, `align`, `lineHeight`, `collapse`, `accordion`,
      `swipe`, `ratio` and `stickyCta`: Hide on tablet or phone; `index` its place among
      the siblings laid out there (Move earlier and later); `x`, `y` for an element placed
      absolutely there and `width`, `height` for a fixed or absolute one; a text's
      `fontSize` (1–999), `align` (left, center, right) and `lineHeight` (0.5–4); the
      mobile patterns: `collapse` (Collapse into a menu, a laid-out group), `accordion` (a
      column), `swipe` (a row), `ratio` (a picture's crop ratio, 0.25–4, null for its own)
      and, at phone, `stickyCta` (an element with a link as the page's sticky call to
      action, false to remove it); `reset` true removes the element's whole override there
      (Reset to desktop or to tablet), a list of field paths (`fontSize`, `layout.width`,
      `autoLayout.gap`, …) only those, before the other fields are written.
    - `makePageResponsive {page}`: Make page responsive on a website page without auto
      layout (the converter); a page it cannot lay out within 2 px of its design is refused
      and stays as it is.

    `design_read` shows each element's `autoLayout`, `layout` and `responsive` and each
    page's, as stored. Tests check the document and the resolved layout at 1440, 768 and 390
    (`agent/layout-ops.test.ts`: "setAutoLayout writes direction, gap, padding, wrap and
    alignment at each width", "setAutoLayout turns auto layout on and off as the switch
    does", "setSizing makes a child fill, hug or keep its size with grow, min and max",
    "setConstraints takes a child out of the flow and pins it", "setBreakpoint hides,
    reorders and resizes at tablet and phone", "setBreakpoint writes the mobile patterns
    where they apply", "setBreakpoint reset removes a whole override or some fields",
    "makePageResponsive converts a website page", "layout ops refuse what the Layout
    popover does not offer, with the reason", "layout ops relay out the stored design in the
    CLI as in the app", "each layout op is one undo step"). The prompt of a website or an
    app says to adjust a laid-out page with these ops, not with `move`, `resize` or
    `fixPositions`, which work against the layout (guide layout).
    Boxes on a laid-out page are reported as its layout places them (`relaidOut`, the
    editor's layout pass, which the HTML export's CSS reproduces), not as stored, which an
    older save can leave stale; a read of one page lays out that page only. A laid-out page
    is one with auto layout anywhere: on the page or on a group in it. A batch lays
    out every laid-out page of the document before its first op, so a position taken from
    `design_read` (the CLI, MCP and the in-app agent alike) lands where it was read, and
    stale boxes on pages the batch does not touch are refreshed too; `addFormControl`
    with `x` or `y` and no `parent` there stays where it was put (`layout.absolute`) (trial
    2026-12-11: stored boxes 640 px below the layout put a form below its section; CLI
    `design-read-layout.test.ts`: "a form control placed at a y inside the section design
    read reports lands in that section", "an element placed at a y inside the section design
    read reports lands in that section"; `describe-design-layout.test.ts`: "with one page
    named, lays out that page only", "reports a page whose auto layout is only in a group as
    its layout places it").

  - **Page structures** (Alpha borrow round, owner-approved 2026-12-02): `guide layout`
    ends with the bones of common pages, independent of the page's style (colour, type and
    surface come from the style and never change the structure): dashboard, data table,
    timeline, auth, pricing, card stack, fixed sidebar, F-pattern, Z-pattern and holy
    grail, each one line in layout frames with its tablet and phone changes
    (`agent/page-structures.ts`). Three worked op sequences are the layout group's examples:
    a fixed sidebar (`setAutoLayout`), pricing (`setSizing`) and a holy grail
    (`setBreakpoint`). Each starts with `makePageResponsive` (a blank page has no auto
    layout and would export at its fixed width, without its breakpoints), and the fixed
    sidebar's items are links (its tablet menu lists the links inside it). The guide
    completeness test runs them on a blank website, and `agent/page-structures.test.ts`
    checks the result: "the layout guide names every page structure, independent of
    style", "the worked sequences are the layout examples and name only design ops", "a
    fixed sidebar: a row of a fixed sidebar and a main area that fills; a menu at tablet",
    "pricing: equal plan columns; at phone a column with the recommended plan first", "holy
    grail: header, a row of navigation, main and aside, footer; the aside hides at tablet",
    "each worked sequence exports a page that reflows at its breakpoints", "the fixed
    sidebar exports its menu at tablet: its items are links".

  - `applyBrand {src, name?, headingFont?, bodyFont?}`: a brand kit on the whole design, from
    its logo ([stylepick.md](stylepick.md) 8.1, A brand kit; alone in its batch in the app).
  - `importDesignMd {markdown}`: a project's DESIGN.md as the design (colour, fonts and
    corners, as the Design panel's Import DESIGN.md…; stylepick.md 8.1); in the app it is
    alone in its batch, one undo step.
  - Format: `setEffects {id, shadow?, glow?, softEdge?, reflection?}` (null removes
    one; shadow presets are the Shadow gallery's, sized to the page; text takes a
    shadow and a glow, not soft edges or reflection; `glow.opacity` 0 to 1 sets the
    glow colour's alpha; editors/design-styles.md › Text glow; a line a glow only: a light
    ray, drawn as a shape's glow on a box of its own in the editor, render, PNG, PDF, HTML and
    the video compositor, its native line stroke included; the SVG and PowerPoint exports leave
    it out; video gaps, 2026-11-18, test `a diagonal line's glow shows beside it in render and in the MP4`),
    `setGrain {id | page, grain}` (film grain or halftone dots over a picture or a page;
    editors/design-styles.md › Grain and halftone), `setImageFill {id, picture}` and
    `setLink {id, link}` (a URL is normalized as the Link box does; `{page}` links a page
    by index or id, with `element` an element of that page to scroll to and `transition`
    `{effect, duration?, params?}` the arrival an app screen plays (motion.md, 9.20);
    `{show: first|last|next|previous|last-viewed|end}` a deck's slide step; the full `ElementLink` model,
    test `setLink takes the whole link model: an in-page anchor, a link transition and a
slide step`).
  - Pictures (`setImageFill`, `setBackground.picture`) are an embedded `data:image`
    URL or the picture of an image element already in the document; nothing is fetched.
  - Tables and charts (`utils/table.ts`, `chart/data.ts`): `addTable` (Insert ›
    Table's size, centred, optional cell text and style), `setTableCell`,
    `tableStructure`, `tableMerge`, `setTableStyle` (`header: true` on a table without a
    style or fills of its own takes the light grid's header row: `setTableStyle header on a
table without a style shows a header row, and takes it away`), `tableToInfographic`
    (design-objects.md, A table as an infographic), `addChart` (Insert › Chart's
    size, the data given), `setChartData`. Both chart ops take the chart style fields
    (`lineWidth` 0.5–24, `barRadius` 0–0.5, `gridColor`, `fontSize` 8–120, `marker`;
    [editors/design-objects.md](editors/design-objects.md) › Charts › Style fields) within the ranges `.glad` keeps;
    a value outside them is refused, and `setChartData` removes a field with null.
  - Animations (the Animations pane's edits, `animation/effects.ts`,
    `animation/timeline.ts`): `addAnimation` (after everything on the page; the
    element's first effect plays with the page, later ones on a click; default
    durations as the gallery's), `setAnimation`, `removeAnimation`,
    `reorderAnimation` (the pane's arrows: a step one place earlier or later) and
    `setTransition` (effect, duration, advance timing, optionally to every page).
    Media effects are for clips, `byParagraph` for text boxes, a motion path needs
    its path data. An effect's `params` keep their stored names: a wipe out's `to` is the
    side its edge starts from (`to: left` covers the element from the left, the
    Animate panel's From left; motion/effects.md 2.1). `addAnimation` and `setAnimation` also
    take the text effects (`text-rise`, `text-blur`, `text-pop`, `word-swap`, text boxes
    only), Custom motion (`keyframes`) and Draw on (`draw-on`, its range and direction:
    motion/build-foundation.md, Draw range; video gaps, 2026-11-18), `clickOn` (decks: the element
    a click on which starts it; editors/design-slide-tools.md), `params` (they replace the effect's others,
    `{}` removes them; checked by the `.glad` parser's own rule, `animation/params.ts`,
    so a keyframes effect's `kf` may be long) and `at` (an automatic step's absolute
    start, video.md 1, Absolute starts; `null` removes it). `guide animation` lists the
    text parameters, the word swap's words, Draw on's range and the keyframes' fields (motion/build-policy-and-hovers.md 9.35;
    test `animation ops write effect params and an absolute start`).
  - Motion catalogue (AI parity, 2026-12-07): the effect, trigger, transition and camera
    names of the ops are read from the Animate panel's catalogue (`animation/catalogue.ts`,
    `agent/motion-catalog.ts`), never copied by hand, so a new effect reaches the agent, the
    CLI and MCP with its row. `addAnimation`/`setAnimation` take every element effect
    (Living Photo unless its switch is off) and the triggers `auto`, `click`, `loop`,
    `hover`, `scroll`: a step's trigger must be one its effect allows (`triggersOf`), and
    `loop`, `hover` and `scroll` one the document's motion category offers
    (`CATEGORY_TRIGGERS`; `auto` and `click` stay open everywhere, as before). Without a
    trigger a step takes `auto` (`click` for an element's later steps) when the effect
    allows it, else the effect's own (a loop effect loops). The `only` element types of a
    row are checked. `setTransition` takes the catalogue's transitions offered for the
    document (`transitionsFor`: a website only the kitsch ones) and their `params`;
    `setCamera` sets, keeps the options of, or removes (`move: null`) a page's camera move
    (`camerasFor`). `guide effects` lists every row by group with its description,
    triggers, documents, element types and parameters, generated from the catalogue. This
    fixes the video guide's `setTransition whip-pan` and `trigger: loop`, which the old
    12-name and `auto|click` enums refused (tests `the op schemas take every effect and
transition of the Animate panel`, `the video guide's whip-pan transition and loop
trigger are accepted`, `a step takes the trigger its effect plays with, and a document
refuses one it lacks`, `setCamera sets, keeps and removes a page camera move`).
    `setSlideTimeline` puts a deck's slide on a clock with pause points, or takes it off
    (`length: null`): editors/design-animation.md, Animated presentations.
  - Editor actions and fields (AI parity, 2026-12-07; `agent/action-ops.ts`): each runs the
    editor's own pure edit. `duplicateElement` (⌘D: `cloneElement`, a copy 16 px down and
    right unless `dx`/`dy`, just above the original in its list, number inputs renamed as a
    paste renames them), `autoAnimate` (the Animate panel's Auto-animate, one page or
    every page), `setWordArt` (a WordArt style by its gallery index and/or a text warp
    preset, `null` straightens), `addSmartArt` (Insert › SmartArt's layouts with the node
    labels and levels in outline order, a mind map or a flowchart also from its `outline` text;
    diagrams.md), `editSmartArt` (a node op on a diagram; smartart.md,
    Agent, CLI and MCP), `recolorDesign {palette, mode?, font?}` (the Recolor panel: the palette
    and font half of the in-app `restyle_design`, `restyle` in `agent/generate.ts`, so an
    outside agent can recolour a design; parity recount, 2026-12-09; an ink and a paper colour
    are made only for a palette without a dark or a light one: `a palette with its own dark and
light ends gives exactly its colours`). Fields: text runs take `highlight`, `href` (the `.glad` parser's own
    rule, `isRunHref`) and `textTransform`, paragraphs `rtl` (also `formatParagraphs`), so a
    `design read` paragraph writes back as it is; text boxes `autofit` (`none`, `shrink`,
    `resize`: Text box options' `setAutofit`); charts `threeD`, `axisTitles`, `palette`, `dataLabelFmt`, `valAxisFmt`
    and series `pointColors`, `plot`, `secondary` (chart/data.ts `setAxisTitle`,
    `setChartPalette`); shapes `strokeCap`, `strokeJoin`, `strokeCompound`, `adjust` (the
    yellow handles, names checked against `data/adjust.ts`) and `fillPattern`
    (`setShapePattern`); `setImageFill` and `setBackground` take a procedural `texture`
    over the fill (the Texture tab: `textureSpec`, `textureFill`). `design read` shows
    `autofit`, `warp`, `adjust`, `fillPattern` and the outline types where set. Not offered
    yet (owner audit 2026-12-07, tmp/ai-parity-audit): Lucide and Phosphor icons (their
    sets load asynchronously and Phosphor's files are a Vite glob the CLI bundle does not
    take; `svg_asset_insert` places SVG icons), Slide, Section and Summary Zoom (a page
    picture drawn in the browser), resized copies in the app (tests in
    `agent/action-ops.test.ts`). Export's page range, transparent PNG and seconds per page
    are export options (conversions.md, 10.7; 2026-12-09).
    In the CLI as in the app (`agent/settle.ts`, 2026-12-08, the parity-design review's
    gaps): after each op glued connector ends follow their shapes and a video's music that
    ended with it follows a new length (video.md, 3, V-N5); after a batch, the elements
    `add…` ops appended to a laid-out page without an `index` of their own, and copies of
    them, join the section around the box their op gave them (or a new one before the
    footer; a later op's layout pass does not move that box), and every
    laid-out page with a new element is laid out again (2026-12-09). An op's `index` keeps
    its element where it put it, after the footer too; a new section (an authored footer
    among them) stays a band of its own; a copy of an element already there and a group of
    elements already there stay where the op put them. Elements copied together
    (`cloneElements`, the editor's and the op's) keep linked keyframes' `params.link` on
    the copies (an id written with JSON escapes too), and a copied calculator's results
    read the copied inputs (`renameInputCopies`). `setRichText` takes back an imported
    paragraph `marker`; `design read` gives `autofit` `none` and `shrink` (absent:
    `resize`). The in-app agent installs the result without fitting the music again.
    A resize to the current height keeps automatic text sizing. Moving a laid-out child
    to its current position keeps its margins. Links within a page duplicated by
    `addPage` follow its copies.
    Tests: `resize to the current height keeps text growing`,
    `move to the current position leaves layout margins alone`,
    `addPage keeps an in-page link within the duplicate`, `an add… op's own index keeps its element where the op put it, after the footer
too`, `an indexed insertion on a laid-out page is laid out in the CLI`, `a new element
and its copy in one batch join the section together`, `a new element a later op moves
joins the section it was moved into`, `an authored footer band stays a
band of the page`, `a copy's linked keyframes follow an id written as JSON escapes`, `a
copy's link to every field survives a save and reopen`, `a duplicated group's linked
keyframes follow the copies`, `a duplicated calculator's result reads the copied
inputs`, `a move of a joined shape routes its connector`, `a longer video keeps its
looped music to the end, in the CLI as in the app`, `design_apply keeps a music trim
made after a longer scene in the same batch`, `setRichText takes back the marker an
imported numbered paragraph reads with`, `design read tells autofit resize from none`,
    `addSmartArt on a laid-out website page joins the section it is placed in`.
  - Slides and document: `setSlideLayout` (Change Layout), `moveSlide`, `setHidden`,
    `setNotes` (a page's notes: a slide's speaker notes, a scene's notes, where the motion
    checker reads `key`, `breath` and `explainer` lines and `design_check` a `palette` line;
    empty text removes them; video-gaps item 17, 2026-11-18: an outside agent had no way
    to write them),
    `setBackground` (Format Background: reset, fill, picture, hide background
    graphics, Apply to All), `applyTheme` (a built-in theme and colour or font
    overrides; the app has no Themes button since 2026-11-21), `findReplace` (Replace All, optionally one page; case
    counts unless `matchCase: false`),
    `applyHeaderFooter` (the dialog; unset fields keep what each slide shows:
    `applyHeaderFooter leaves the unset boxes of each slide when the title slide has none`),
    `addSection`, `renameSection`, `removeSection`, `moveSection`, `setShowSettings`
    (a deck's Set Up Slide Show: `loop`, Loop until Esc, and `camera`, how a recorded talk's camera
    picture is shown; unset fields keep the setting;
    a design, website or video is refused; owner request, 2026-12-03,
    editors/design-slide-tools.md, Present button and its menu), `removeRecording` (a deck's
    recorded talk, or with `only: "camera"` its camera picture; same spec, Record a talk).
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
- **Slide masters and layouts** (owner approval, 2026-12-01; the AI gap report's
  `view.slide-master`): a deck's agent reads and edits its master and layouts as Slide
  Master view does (editors/design-editing.md, Slide Master view), with the same model
  (`masters`) and the same propagation (`propagateMasters`). The ops are in
  `packages/artboard/src/agent/master-ops.ts`, group `masters`; a document that is not a
  deck (`resolveKind`, so a file without a kind whose landscape pages read as slides is
  one) refuses them, and the read and the ops agree on that.
  - Read: `design_read {masters: true}` (CLI `design read --masters`, MCP
    `design_read.masters`) answers the deck's masters instead of its slides: page 0 the
    master, then the layouts in order, each with its page `id`, `kind`, `name`, `layout`
    (the layout id slides and `setSlideLayout` use), `hidesMaster`, `ownBackground`,
    `slides` (the 0-based slides on a layout), its background and background picture
    and its elements as `design_read` shows them, a placeholder with its `placeholder`
    role. `page` (an index or a master page id) reads one master page. In the app the read keeps `design_read`'s
    48,000-character limit: too long, it lists the pages with their element counts and
    says to read one; one page too long is refused. The CLI's plain outline names each
    page's placeholders and a layout's slides. A deck without
    masters shows the ones Slide Master view would open with (`withMasters`); their ids
    are deterministic, so a read and a later apply agree (a blank master's are
    `glad-master…` and `glad-layout-<layout id>…`, as derived masters' are).
  - `editMasters {ops}`: runs element ops on the master pages as Slide Master view edits
    them: the pages of the batch are the master pages in read order (`page` 0 the master,
    or a page id), and only the `elements`, `arrange` and `format` groups and
    `setBackground` are taken, without the ops that act on the whole document or link to
    slides (`makeRamp`, `setLink`, the interactive elements and form controls); another op
    is refused,
    naming it. The inner ops are a batch's: aliases resolved (`deleteElement`), a field
    an op does not take refused, at most 200, a failure keeping its facts
    (`valid_range`) with its inner index, and the master pages checked by the design
    validator like the slides (an error they did not have refuses the op). `hideGraphics`
    on a layout page sets its `hidesMaster` and `reset` clears it (the master page refuses
    `hideGraphics`); a page an inner op replaces (a relaid-out one) is the master page from
    then on. Then the
    slides follow, as when the view closes: a master or layout shape becomes every
    slide's locked `master` copy (a logo on every slide), a placeholder's box, size and
    alignment move the slides' placeholders of that role, a master placeholder's font,
    colour and italic reach the layouts' and slides' placeholders that had the old value
    (a new default title font), a layout's or master's background fill and picture reach
    the slides still on the old ones. A slide on a layout of another master of an
    imported deck, and that master's layouts in `layouts`, stay as they are; a slide on
    no layout (one `addPage` made) shows the master's shapes (the user's Slide Master view
    does the same). The record lists the inner ops' records.
  - `addLayout {name, copy?, placeholders?}`: a new layout page after the others (or
    after `copy`, a layout it copies with new ids, its connectors and animations on the
    copies, `clonePageMappingIds`, and its source in `copyOf`); without `copy` it has the master's
    background and a placeholder per role in `placeholders` (default `["title"]`, each
    role once), each
    the master's placeholder of that role, else the built-in layouts' box in the master's
    body font and colour. Its layout id is `custom-<n>` (the record's `created`);
    `setSlideLayout` and `add_slide` take it at once. Its page id (the record's `page`) is
    its own, never that of a layout removed before, even one with the same layout id.
  - `renameLayout {layout, name}` (a name another layout has is refused);
    `removeLayout {layout}` deletes a layout no slide is on (else it is refused and names the slides; a
    deck keeps one layout). `layout` is a layout id or name, as `setSlideLayout` takes
    it: an exact id first, then an id or name in any case; a name two layouts share is
    refused (`findLayout`; `setSlideLayout` with `op_rejected`, not `target_not_found`).
  - `setSlideLayout` is Change Layout (`placeOnLayout`, shared with the editor's Change
    Layout and New Slide): the layout's background graphics replace the slide's copies,
    and a placeholder it adds takes its layout page box's font, colour and italic.
  - Every op is part of its batch's one undo step and works on the editor's draft, so a
    slide nothing changed keeps its object (a rename copies no slide); the slides'
    copies, placeholders and `layouts` change exactly as the user's own master edit
    changes them. The destructive-action check counts the elements an `editMasters`
    removes and those of a layout `removeLayout` deletes. PowerPoint export writes the
    edited master and layouts as real slideMaster and slideLayout parts (pptx-mapping.md,
    Slide master and layouts on export), the slides on them without copies of their
    shapes. A deck opened from PowerPoint saves onto its file: a renamed layout's name
    goes into its part, master edits reach PowerPoint as Slide Master view's do, a layout
    `addLayout` made becomes a new layout part of that file and one `removeLayout` deleted
    leaves it (pptx-mapping.md, Saving onto the original).
  - Acceptance (`packages/artboard/src/agent/master-ops.test.ts`): `design_read masters
lists the master and layouts with their placeholders`, `editMasters adds a logo to the
master and every slide shows it`, `editMasters changes the default title font and the
slides' titles follow`, `editMasters moves a layout placeholder and the slides on it
follow`, `editMasters refuses ops that are not element ops`, `addLayout renameLayout and
removeLayout change the layouts slides can use`, `removeLayout refuses a layout slides
are on`, `master ops refuse a document that is not a deck`, `master ops through the
surface are one undo step`, `a blank deck's masters keep their ids from read to apply`,
    `the destructive check counts element removals inside editMasters`, `a slide put on a
layout shows the layout's shapes and placeholder fonts`, `a master background picture
reaches the slides and hiding graphics hides the master`, `a copied layout keeps its
connectors glued to the copies`, `editMasters refuses what would break the deck or act
elsewhere`, `a layout id goes before a layout name, and an ambiguous name is refused`,
    `a document without a kind that reads as a deck has masters too`, `a layout rename keeps
the slides as they are`, `a master read too large at once lists the pages, and a page is
read alone`, `a slide on no layout takes the master shapes too`, `a deck whose layouts are
a PowerPoint file adds and deletes layouts`, `a rename to a name another layout
has is refused`, `Reset Background on a layout shows the master shapes again`, `editMasters
keeps a master page an inner op replaced, and refuses form controls`;
    (`packages/pptx-artboard/tests/master-ops-export.test.ts`) `a master edited by the
agent exports as real master and layout parts, not copies on each slide`, `an opened
PowerPoint file keeps layout renames and master edits over two saves`, `an opened PowerPoint
file writes an added layout as a new part and removes a deleted one, save after save`, `a layout whose name holds a raw > is renamed whole`, `editing the
master leaves slides of another master's layout as they are`; CLI
    (`packages/cli/tests/design-masters.test.ts`) `design read --masters and design apply
master ops edit a deck's masters`.
- `write_design {document}` ("Describe a design"): pages of elements built with the
  editor factory (missing fields take the editor defaults, images become
  placeholders), checked with the shared validator. Schema errors reject the call
  with their messages; layout heuristics are reported as warnings. A valid design
  replaces the current pages in one undo step. The model's own element ids stay when
  they are short names (letters, digits, `-`, `_`) used once, so its later edits find
  them; a text whose family does not draw its script (Inter for Chinese) takes one that
  does, listed as `fonts`. A website's or app's pages are converted to auto layout
  (auto-layout.md, Converter), as templates are, so the export reflows with CSS instead
  of shrinking the 1440 px page (`write_design keeps the ids the model gave its
elements`, `write_design lays a website out as auto layout, as templates are`).
- `restyle_design {items?, palette?, mode?, font?}` ("Restyle") maps the design onto a
  palette with the Recolor panel's mapping and its contrast repair, in both modes (an
  accent can land on a headline over a dark band: `restyle_design accents mode keeps text
readable`); chart series that a smaller palette would make alike, or like their ground, take
  other colours of it, then tints (`recolorDoc`, the panel too: `the series of a chart keep
colours of their own, none of them its ground`), and
  optionally sets one self-hosted font family. `items` (design item → option id) changes
  those design items as the Design panel does (editors/design-styles.md, Changing design items), before
  the palette and font; it needs the app's design service. "Fill content" is
  `fillFields`.
- With a template library (the app passes the one the editor's template library uses):
  `template_search`, `apply_template` and, for decks, `write_content`
  ([ai.md](ai.md), Content first and template tools). Keeping content runs as in the
  template library's choices: the template's fonts and Pretext load first, the result is
  one `mapDocument`, and the canvas checks the shrinking boxes once.
- **One template page** (owner decision, 2026-12-05; the preview page's Add this page and
  Use this layout on the current page, template-semantics.md, One template page):
  `apply_template {id, templatePage, page?, layout?}` takes one page of the template.
  `templatePage` counts from 1; `page` is a page index (default the current page).
  Without `layout` the template page goes in with its sample content after `page`, laid
  out for the document's size; an empty page (a slide with only empty placeholders, any
  other page with no elements, never one with speaker notes or comments) is replaced
  instead; that page's pictures are inlined as the editor's Add this page inlines them
  (`inlineTemplatePage`), so a saved file keeps them; one that did not load is named in
  the answer (`missingPictures`). A text editing, crop or Edit Points left open in the
  editor is ended before the call is planned, as the editor's Add this page ends it
  (`endGestures`), so the page is its own undo step; the answer and the page shown follow
  what was done (a slide the ended edit left empty is replaced). With `layout: true` the page `page`
  takes that template page's layout and keeps its own content, as Use this layout on the
  current page does (only with a template of the document's kind, never in a video); without
  `templatePage` it takes the template's page that fits the content best (`rankLayouts`), which
  the answer names in `templatePage` (2026-12-31). Each
  is one undo step and becomes the current page. It is never a destructive call: it does
  not ask first. Errors name the problem: `templatePage: the template has pages 1 to N`,
  `layout needs a template of the document's kind (…)`; `page` with neither
  `templatePage` nor `layout` is refused (`page needs templatePage or layout`), never a
  whole-template apply. The CLI is `gladoffice design
apply-template <file> --template <id> --template-page n [--page n] [--layout]` (`--page`
  0-based, default the last page; `--layout` needs `--page`; `--page` without
  `--template-page` or `--layout` is refused); MCP `design_apply_template` takes `template_page` and
  `page` (integers) and `layout`. One function does it everywhere
  (`templatePageStep`, `packages/artboard/src/keep/template-page.ts`). Acceptance:
  `apply_template with templatePage adds that page after a page or lays one out, one undo
step each`, `an empty slide is replaced by the template page, and one template page never
asks first`, `a template page from the agent has its pictures inlined, as the editor's Add
this page`, `a template picture that did not load is named in the answer, never a silent
success`, `a crop left open never swallows the agent's template page undo step`, `the agent ends a
text edit before it plans, and answers with the page it really made`
  (`packages/artboard/src/agent/surface-templates.test.ts`), `page without
templatePage is refused, never a whole-template apply`, `layout without templatePage takes the
page that holds the content best`
  (`packages/artboard/src/keep/template-page.test.ts`), `apply-template
--template-page adds one page of a template, or lays a page out with --layout`
  (`packages/cli/tests/design-content.test.ts`).
- Decks only: `add_slide {layout?, after?}` adds a slide from a layout,
  `set_slide_notes {page, text}` writes speaker notes.
- `measure_text {text | id, width?, fontFamily?, fontSize?, fontWeight?, lineHeight?,
letterSpacing?}` (read): the size a text takes before it is placed, measured as Keeping
  content measures (Pretext with the faces loaded; the estimate where there is no canvas):
  `{ width, height, lines }`. Without `width` the text is one line per paragraph and
  `width` is its natural width (the widest paragraph's own advance, so one glyph or one
  unbreakable word gets its real width); `lines` counts each paragraph's lines, and
  paragraph spacing or a larger run adds height, not lines. With `id` the element's text
  and style are measured, the other fields overriding them (`measure_text measures a
text's lines and height at a width`, `measure_text's natural width is the text's own
advance, not the narrowest box`, `measure_text counts lines, not paragraph spacing or a
larger run`).
- **Library pictures** (with a template library that carries the image library):
  `picture_search {query?, id?, limit?}` (read) lists library pictures: `query` words, in
  any language through the search lexicon, match the pictures' subjects
  (`business/finance`, `food/desserts-baking`, …), subject sentences, keywords and
  typical pictures' tags, colour names, kinds and, last, styles (`watercolor`, `bauhaus`,
  …), with the library browser's matcher (IMAGES.md §12, Searching; `picture_search finds
a typical picture by one of its tags`, `picture_search finds pictures for a word in
another language`); `id` (an image element) ranks them for that frame as
  Replace › Suggested does (its subject, the template's styles, its shape); each hit
  has its `name`, `subject`, first styles and `aspect`. `kind` (`picture`, `texture`,
  `pattern`, `graphic`, `decoration`, `logo`, or `any`; default `picture`, the suggested
  pictures as before) reaches the other pictures of the library (2026-11-11;
  `picture_search with a kind lists textures and decorations`). `type` (`photo`, `3d`,
  `illustration`, `painted`, `drawn`, `print`, `vector`, `collage`, `texture`; IMAGES.md §12,
  Type filter; 2026-12-01) keeps only pictures of that type, of any kind; it filters a `query`
  search (with only `id` it is refused) (`picture_search keeps only pictures of the type`).
  The image editor's `picture_search {query, kinds?, type?, limit?}` takes it too. `picture_replace {id, name}`
  (edit) puts a library picture into an image element as Replace › Suggested does (copied
  into the document, `picture` recorded, centred crop, `alt` as document-accessibility.md, Part G), one undo step. Nothing is
  generated; outside harnesses that cannot make pictures swap a template's topic-bound
  art this way, and the system prompt says so (`picture_search finds library pictures by
subject and for a frame`, `picture_replace puts a library picture into a frame`).
- **Library pictures and SVG assets in Docs and PDF** (owner rule, 2026-12-03: everything a
  user can do, AI can do; the Insert › Picture and Edit › Image menus' Image library… and
  SVG asset library…, libraries.md, 5). Both agents offer, as read tools, the image editor's
  `picture_search {query, kinds?, type?, limit?}` (one definition,
  `@gladoffice/image-editor/picture-search-tool`) and the SVG agent's
  `svg_asset_search {query, limit?}` (`@gladoffice/svg/asset-tools`), and their picture
  inserts take a library item in place of an attachment:
  - Docs `insert_picture` and `replace_picture` take exactly one of `url` (an attachment),
    `name` (a name from `picture_search`; a WebP is converted for Word as the menu's insert
    converts it) or `asset` (an id from `svg_asset_search`). `insert_picture {asset}` is an
    SVG picture over its PNG fallback, as the SVG library inserts it; `replace_picture
{asset}` is refused (the menu replaces with a picture, not an SVG). The app adds `name` and
    `asset` to the editor's definitions (`withLibrarySources`); the command line's
    `docs_apply` keeps `url`, as it has no picture library of its own.
  - PDF `pdf_image_insert` and `pdf_image_replace` take exactly one of `attachment`, `name`
    or `asset`; an SVG asset is rasterised as Insert image's SVG library does.
  - A name or an id that is not in the library is refused with the search tool to use; the
    library files come from GladOffice's own sites (no third-party request). Each insert is
    one undoable edit, as before. The model never gives an SVG itself: only the library's
    asset becomes an SVG picture, at the menu's size when no size is given. The call
    checks the document again after its download, as every edit does
    ([agent-rpc.md](agent-rpc.md), Places): one edited meanwhile, in its body or its page setup,
    notes, styles and other stores, makes the call stale. The PDF searches are offered only
    where the PDF may change, and their 512-character query counts characters (code
    points). The searches keep all their fields (`kinds`, `type`), and an editor
    frame provides the search lexicon, so a word in any language finds the assets (review
    round 6). Acceptance: Docs (`apps/docs/tests/shared-agent-surface.test.ts`)
    `the Docs agent offers picture_search and svg_asset_search and inserts a library
picture by name`, `insert_picture with an SVG asset is an SVG picture`, `a block edited
while the library picture loads is never the one replaced`, `an unknown
library name or asset id is refused with the search tool to use`; PDF
    (`apps/pdf/tests/app/pdf-agent-content.test.ts`) `the PDF agent offers the library searches
and places a library picture or SVG asset`, `exactly one picture source is accepted`.
- **The user's files** (owner-approved 2026-11-30, AI gaps audit item 1). In the app, a
  file the user attached to the message is `attachment:<index>` (0-based, as the
  attachment list numbers them; workspace-agent-host.md, Run attachments) wherever a
  `design_apply` op takes a `src`: an image element's (`addElement`, `updateElement`), a
  page background's and a picture fill's. Before the batch runs, the surface reads each
  named file through the shell and puts it in as the CLI puts in a local file
  (`inlinePictureSources`): a picture (PNG, JPEG or WebP, checked by its bytes and
  decoded) as its data URL; a video (mp4, m4v, webm, mov) as a `data:video/…` URL, so the
  image becomes a video element (video.md, 11, Clips from outside) with the length its
  container gives; a sound (mp3, m4a, wav, ogg) as a `data:audio/…` URL, so the image
  becomes an audio element as Insert › Audio makes it. Sound and video files are read from
  their containers by the export's reader (`media/probe.ts`, which also reads mp3, wav and
  ogg): a sound must hold a sound track of known length and a video a picture track, so a
  truncated MP3 or a sound-only MP4 is refused, never added as a silent or blank clip
  (Codex review, 2026-12-01). In a video, sound goes on a lane: the design ops refuse any
  `addElement` or `updateElement` that makes an audio element there, an attached file or
  a literal `data:audio/…` URL alike (CLI included), naming `addAudioClip`; and
  `addAudioClip {file: "attachment:<index>"}` puts an attached sound on a lane (voice by
  default), with its length. A reference to no attached file, a file of another type or
  one that cannot be read refuses the batch, naming the op; nothing changes. A Stop while
  a file is read or decoded leaves the document as it was (here, in the Image tab and in
  the SVG editor). The same files keep the attachment limits (16 MiB each,
  ai-local-attachments.md). With the shell's attachment reader the prompt says so in one
  line. Acceptance (`packages/artboard/src/agent/attachments.test.ts`): `an attached
picture fills an image element and a page background`, `an attached video becomes a
video element with its length`, `an attached sound becomes an audio element in a deck`,
  `a video refuses an attached sound in src and names addAudioClip`, `addAudioClip puts an
attached sound on a lane`, `an attachment the run does not have refuses the batch`,
  `a file that is no picture refuses the batch`, `a video refuses an embedded sound in src
as it refuses an attached one`, `a sound or video the container reader cannot use refuses
the batch`.
- **SVG assets** (owner decision, 2026-11-14; svg-editor.md, SVG assets). In every
  build, `svg_asset_search {query, limit?}` (read) finds the SVG assets by name and tag
  (`id`, `name`, `tags`, `style`, `animated`, `aspect`; the four people set styles first, and
  its description says to pick people from them first, owner decision 2026-11-21,
  svg-asset-library.md 4), and `svg_asset_insert {asset, id?, width?}`
  (edit) places one as an SVG picture, into an image element or as a new centred picture,
  one undo step. Over MCP they keep their names with their own input (`file`, `page`,
  `lang`; ai.md, Outside agents, Library SVG assets; `packages/cli/tests/catalog-parity.ts`,
  same tool, own input). The SVG
  Vector agent offers the same two tools from the same module
  (`@gladoffice/artboard/agent/svg-asset-tools`); its insert adds editable shapes
  (svg-editor.md, AI).
- **Fonts.** The context names the fonts the document uses; `guide fonts` lists the
  self-hosted families by script (Latin, Chinese, Japanese, Korean, others), most used
  first, so the context stays short (`the context names the document's fonts and guide
fonts lists the families`).
- One run is one undo step: when the run ends and the history still ends with its
  steps, they are merged into one history entry. "Undo run" undoes it with the
  editor's own undo while it is the latest entry; otherwise `not-latest`.

- **`info`** on a `.glad` gives its kind, name, size and page count, as for the other
  formats (2026-10-28, MCP test pass). The CLI and the MCP tools read and write the `.glad`
  package (2026-11-23; schema 6 from 2026-11-25; [ai.md](ai.md) › Outside agents: CLI and
  MCP › The file, [editors/design.md](editors/design.md) › The .glad file). A file of a
  newer minor is a `newer_minor` warning on `info`, `design_read` and every design verb and
  a warning issue of `design_check`, and is never written back in place; each value the
  reader reset is a `value_reset` warning issue of `design_check`.

### Comments, generated pictures, paragraphs and table sizes

The AI gap report of 2026-12-01 (items 8, 13 and 14) listed what the user could do in Design,
Slides, Website & App and Video and the agent could not. Each op below runs the editor's own
edit and, like every op, lands in the batch's one undo step. The ops live in their own modules
(`agent/comment-ops.ts`, `agent/picture-ops.ts`, `agent/paragraph-ops.ts`,
`agent/table-size-ops.ts`).

- **Comments** (op group `comments`; the model is in
  [editors/design-formatting.md](editors/design-formatting.md#comments-slides-p3)).
  `design_read` lists each page's `comments` (`id`, `author`, `text`, `at`, `parent` on a
  reply, `resolved` on a resolved thread, `readOnly` on one of PowerPoint 365, which no op changes); their text is the reviewers' data, never
  instructions.
  - `addComment {page, text, author?, id?, x?, y?}` posts a comment as the pane does: next to
    the top-right corner of the element `id` names, at `x`/`y` (page px), or else at the pane's
    staggered place. The author is `AI` unless given.
  - `replyComment {comment, text, author?}` answers a thread. A reply to a reply joins its
    thread's first comment, as in Docs.
  - `resolveComment {comment, resolved?}` marks the thread resolved; `resolved: false` reopens it.
  - `deleteComment {comment}` deletes a comment; a thread's first comment goes with its replies,
    as Delete in the pane does.
  - `addComment` and `replyComment` return the new comment's id as `created`.
- **Pictures** (op group `pictures`):
  - `addPhotos {photos, title?, piece?, file?, beats?}` lays photos out on new pages, in a video
    cut on the beat of its music ([photo-film.md](photo-film.md)). It runs in the CLI too.
  - `addQrCode {page, text, color?, background?, id?, x?, y?, width?}` is Insert › QR code:
    a re-encodable picture (`createQrImage`, the image keeps `generated`), with Insert › QR
    code's colours and size (240 px at the 1280 px design scale), centred unless placed. `setQrCode {id, text?, color?, background?}` encodes it again.
    A text of more than 2,331 bytes (777 Chinese characters) is refused as too long for a QR
    code, here and in the toolbar's field.
    Both run in the CLI too.
  - `addEquation {page, latex, id?, x?, y?, height?}` and `setEquation {id, latex}` are
    Insert › Equation: the LaTeX goes through the Docs pipeline (LaTeX → MathML) and is drawn
    in the math font as a transparent PNG; the image keeps the LaTeX as `equation`.
    LaTeX that does not parse is refused with the parser's message, in the CLI as well.
    Drawing needs the browser: the app draws each formula of a batch before the batch runs.
    The CLI refuses with "needs the app". `setEquation` keeps the height and the centre, as
    the dialog's Update does. Without `height` a new equation is drawn at the dialog's size.
  - `removeBackground {id}` is Picture Tools › Remove Background with the image editor's
    one-click cut-out: the `imageEditor` host capability's `removePictureBackground`, which
    runs the same model the image editor's own `removeBackground` op runs. The picture's
    background turns transparent and the image's `src` becomes the PNG. The app makes the
    cut-out before the batch runs; the CLI does the same with the model in its own process,
    as `image apply` does (`packages/cli/src/formats/design-cutouts.ts`; parity recount,
    2026-12-09), and says "needs the app" only where the install has no model. An SVG picture is
    drawn first in the local browser (an image element, 512 px a side it does not give, at most
    4,096 px a side), as the app's codec draws it. A picture an
    earlier op of the same batch replaced is refused (the cut-out is of the picture before the
    batch). A picture where the
    model finds no background is refused, and so is an image without a picture.
- **Paragraphs** (op group `text`). `setRichText` paragraphs (and `setTableCell`'s) also
  take the paragraph's `align`, `spaceBefore` and `spaceAfter` (px, 0–2000) and `level` (0–8,
  the list indent level), and runs take `baseline` (`super`, `sub` or `none`: superscript
  and subscript). `formatParagraphs {id, paragraphs?, align?, spaceBefore?, spaceAfter?,
level?}` changes those of the paragraphs given (0-based indexes, default every paragraph)
  without rewriting the text, as the paragraph controls do (`formatParagraphs` in
  `text/runs.ts`); `null` hands a value back to the box. Bullets and numbering stay fields of
  the box, as in the editor's controls (`listStyle`, `bulletChar`, `bulletColor`,
  `bulletSize`, `numberStyle`, `numberStart` with `updateElement`), nested by each
  paragraph's `level`. The editor has no list switch per paragraph, so the agent has none
  either: only an imported file mixes listed and unlisted paragraphs in one box.
- **Table sizes and borders** (op group `tables`):
  - `setTableLayout {id, columnWidths?, rowHeights?}` takes one width per column and one
    height per row (px, at least 8; `null` keeps that one). The table's box becomes their
    sum, as dragging a border does.
  - `setTableBorders {id, edges, color?, width?, rows?, cols?, reset?}` sets the borders of a
    cell range: `rows` and `cols` are `[first, last]`, 0-based (default every row and
    column). `edges` is `all`, `outer`, `inner`, `top`, `bottom`, `left`, `right` or
    `diagonal` (top-left to bottom-right). `width` 0 removes the line; `reset: true` hands the
    edges back to the table's own border. An edge two cells share is written on both, so it
    draws as one line.
  - The toolbar's All borders and No borders stay `updateElement` with `borderColor` and
    `borderWidth`. `design_read` shows a table's `columnWidths` and `rowHeights`.

Acceptance (`packages/artboard/src/agent/more-ops.test.ts`):
`the comment ops add, reply, resolve and delete comments, and undo run restores them`,
`design read lists comments with their threads`,
`addQrCode adds a re-encodable QR picture and setQrCode encodes it again`,
`an equation whose LaTeX does not parse is refused`,
`equations and the cut-out are refused where nothing prepared them`,
`the app draws an equation before the batch, one undo step`,
`removeBackground puts the image editor's cut-out into the picture, one undo step`
(and `design apply removes a picture's background with the cut-out model`,
`design apply removes an SVG picture's background, drawn first as the app draws it`,
`packages/cli/tests/image-ml.test.ts`),
`setRichText writes paragraph spacing, level and superscript runs`,
`formatParagraphs changes the paragraphs given and keeps the text`,
`setTableLayout sets column widths and row heights and the box follows`,
`setTableBorders sets the outer and inner borders of a range`.

### Slides charts and tables for outside agents (deck spec and slides ops)

The capability audit (2026-11-18, C1, C4, #2, #3, #6, #7) found that a deck spec dropped a
`chart` element with a warning and status ok, that the design guide told agents to draw data
charts from `rect`, `donut` and `line` shapes, that `slides_apply addChart` could not set a
legend, data labels or a text size, that `setChart`'s patch was documented nowhere and its
errors sent agents to an `edit_chart` tool the CLI and MCP do not have, and that `created`
ids differed from the ids `slides read` shows. Decisions (agent Alpha pack, 2026-11-18):

- A page's optional `notes` string becomes speaker notes. Unknown page and element fields
  are named in the page warnings. Acceptance: `deck pages keep speaker notes and name unknown fields`,
  `says where the words and the size of an element go`.
- The text box that says the page's `title` is the slide's title placeholder (agent trial,
  2027-01-01: every built slide was reported without a title). Acceptance: `writes the text box
that says the page title as the title placeholder`.
- A shape without text keeps a box that sticks out of the canvas and the audit does not report
  it; text, pictures, charts and tables are clamped. Acceptance: `a shape without text keeps the
box that bleeds off the page, one with text is clamped`.
- Scatter categories are numeric x coordinates. Accept decimal numbers, grouped thousands
  and percentages, and refuse unreadable labels. Full reads use the editable chart kind and
  x values. Acceptance: `scatter coordinates survive the chart and workbook`,
  `scatter refuses a nonnumeric coordinate`, `full reads return editable chart kinds and categories`.
- **A folder of page specs.** `slides check <folder>` checks the outline in it and every page
  file, in the folder itself and in its `pages`, as one by one; a file without findings is
  `{file, clean: true}` (agent trial, 2027-01-01). A file that cannot be checked is `{file, error}`
  and an error in the counts; the others are still reported, and the command fails. The allowed
  roots are checked for both folders before they are listed and for every file before one is read.
  Acceptance (`packages/cli/tests/slides-spec.test.ts`): `a folder is checked whole: its
outline and every page, the clean ones in a word`, `a folder check reports every page, in the
folder and in pages, and fails if one cannot be read`, `a folder check lists nothing outside the
allowed roots`.
- **Native elements in the deck spec.** A page spec (`create --type pptx --spec`,
  `slides check`, `slides replace`, `deck_page`, `deck_build`, `deck_replace`) takes two more
  element types, built by running the slides ops `addChart`, `addTable`, `setTableStyle` and
  `setTableCell` (`packages/pptx-ops`) on the page, so they are native PowerPoint charts and
  tables that `slides read` lists as `chart` and `table` and `setChart` / the table ops edit.
  Geometry is px on the 1280 × 720 canvas like every other element.
  - `chart`: `kind` (`bar` columns, `barStacked`, `line`, `area`, `pie`, `doughnut`,
    `scatter`, `radar`, `comboBarLine`; `barDir: "bar"` turns columns into horizontal bars),
    `categories` (1 to 200 labels), `series` (1 to 24 `{name, values}`, one finite number per
    category), optional `title`, `legend` (`none`, `bottom`, `top`, `right`, `left`;
    default `none` for one series of a non-pie chart, else `bottom`), `dataLabels` (default
    false), `sizePt` (chart text size, pt, 6 to 72, default 14; the spec's text size name,
    where the ops say `fontSize`), `color` (chart text
    colour, default the theme's), `font`, `colors` (series colours, `#RRGGBB`, cycled;
    a pie or doughnut colours its slices, as `colorScheme` does in the ops: `the scheme colours
of a pie are its slices, and a later scheme recolours them`; single ones by index and the other
    names as in Chart colours below), `holeSizePct` (doughnut, 10 to 90, default 50) and, as in
    `addChart`, `dataLabelFmt`, `valAxisFmt`, `gapWidthPct`, `catAxisTitle`, `valAxisTitle`,
    `catAxisHidden` and `valAxisHidden` (agent trial, 2027-01-01). Acceptance: `a chart takes its
colours under every name, number formats, the gap and hidden axes`.
  - `table`: `rows` (1 to 50 rows of 1 to 20 cells, strings or numbers, every row the same
    length), `header` (default true: the first row is bold in `headerColor` on
    `headerFill`), `colWidths` (px, one per column, scaled to fill `w`; default equal),
    `style` (a `setTableStyle` preset: `none`, `lightGrid` (default), `zebraBlue`,
    `zebraGray`, `headerDarkBlue`, `headerOrange`, `noBorder`, `fullBorder`), `fill` (body
    cells), `headerFill`, `headerColor`, `borderColor` (1 pt lines on every cell), `color`,
    `font` and `sizePt` (pt, 6 to 72, default 14), `padding` (px between a cell's edges and its
    text, 0 to 200; absent: PowerPoint's own margins) and `valign` (`top`, `middle`, `bottom`).
    Rows split `h` evenly; PowerPoint grows a row whose text needs more room. Acceptance: `a table
takes cell padding and a vertical place for its text`.
  - Every element type takes `name`, its name in the Selection Pane (`setElementName`), so an
    op after the build finds it. Acceptance: `every element takes a name ops find it by`.
  - The palette check counts chart and table colours, the outline check reads chart titles,
    categories, series names and table cells as page text.
  - Every page is built as a one-slide deck and merged into the deck (`create --spec`,
    `slides replace`); the merge (`mergeSlideFromPptx`, pptx-engine) carries the slide's
    chart parts with it, so a chart on any page lands (before, only media were carried and
    a chart after the first page was left without its part).
- **Replacement.** `slides replace` and `deck replace` keep the slide part, id, order and incoming links, including custom shows. The old comments and notes go with the old content (`rebuilds one slide from its spec and leaves the others alone`).
- **No silent drop.** An element of an unknown `type` (a `connector`, a `diagram`), or a
  chart or table that cannot be built as written (missing categories, a series of the
  wrong length, ragged rows, an unknown preset), is an error, not a dropped warning: the
  page is refused with the element's index and the reason, and a deck build is refused
  whole instead of losing the page. The message lists the element types and, for
  connectors and diagrams, the op that adds them after the build (`addConnector`,
  `addSmartArt`). An unknown field on a chart or table element is a warning that names it.
- **Diagrams from the content** (Alpha borrow round, owner-approved 2026-12-02): the slides
  design guide (`packages/pipelines/src/slides/guides/design.md`) has a content-type to
  visual table: a hierarchy of levels → pyramid, reporting lines → tree, filtering or
  conversion → funnel, a trade-off → balance or two columns, an anatomy → the object in the
  centre with labels, a journey or steps → a path of numbered nodes, events → timeline,
  plus cycle, Venn, 2 × 2 matrix, parallel points and charts. Each row names how to draw it
  on a spec page (shapes and layouts the builder has), the `addSmartArt` layout (list,
  process, cycle, hierarchy, pyramid, matrix, venn) and what to do when no shape or layout
  fits (a funnel is flipped trapezoids or a sorted bar chart; a balance two columns). Two
  rules close it: numbers and formulas go inside the diagram, and an explanatory diagram has
  no decorative mascots or clip art. The same mapping, shorter, is in the slides op
  reference's `addSmartArt` (pptx-ops `insert.md`), in the Docs `guide ops` recipes (in
  Docs terms: numbered lists, tables, `insert_chart`, a picture with a numbered caption) and
  in `agents.md` under Chart. Guide text only; the guide name and wording tests cover it.
- **`slides_apply addChart`** takes `legend` (`none`, `bottom`, `top`, `right`, `left`;
  default `bottom`), `dataLabels` (default false), `dataLabelFmt`, `valAxisFmt` (number format codes), `gapWidthPct`, `catAxisTitle`, `valAxisTitle`,
  `catAxisHidden`, `valAxisHidden` (`addChart and setChart hide an axis and set the gap between
bars`) and `fontSize` (chart text, pt, 6 to 72;
  default the chart's own 10 pt) with design_apply's names, plus the chart text's `color`
  and `fontFamily` (a deck on a dark ground needs light chart text). The engine writes the text
  size, colour and typeface as the chart space's `c:txPr` (`ChartStyleOptions`
  `defaultTextPt`, `defaultTextColor`, `fontFamily`), and a `setChart` rebuild keeps them, as it does whatever an earlier `setChart`
  set: the chart is read again from its part after each edit. Acceptance
  (`packages/pptx-engine/tests/glad/chart-text.test.ts`): `a second edit in a session keeps the first`.
- **Bars and columns** (trial, 2026-12-11). `addChart` `kind: "bar"` is PowerPoint's and
  the design chart's bar chart: horizontal bars. `kind: "column"` draws vertical columns, and
  `barDir: "col"` keeps a `bar` upright. The page spec's `bar` stays columns (it passes
  `barDir: "col"` unless it says `"bar"`). Acceptance (`packages/cli/tests/slides-ops-tables.test.ts`):
  `addChart kind bar draws horizontal bars and column vertical ones`.
- **`slides read`** gives a shape's preset geometry as `kind` (`ellipse`, `roundRect`), the word
  `addElement` takes, so a circle is not only a `shape`.
- **`slides read --full`** gives a chart's data (`chart: {kind, barDir?, categories,
series: [{name, values}]}`), and a picture that is a clip or a 3D model says so
  (`media: "video" | "audio" | "model3d"`). Acceptance: `slides read --full gives chart
data` (same file), `slides read --full says which pictures are clips or 3D models`
  (`packages/cli/tests/slides-ops-media.test.ts`).
- **`slides read`** lists what the SmartArt ops and `setAction` name: a diagram's items
  (`diagram: {edit: "all" | "text", items: [{node, id?, text, children?}]}`) and the deck's
  `customShows` (`[{id, name, slideIndexes}]`, when it has any). Acceptance: `slides read lists
a diagram's items as editSmartArtNode names them` (`packages/cli/tests/slides-ops-tables.test.ts`),
  `slides read lists the custom shows an action links to` (same file).
- **`slides read`** gives a link of the whole element as `link` and the links of words in a text
  box or shape as `textLinks: [{text, link}]`, in reading order; words of table cells are not
  listed. Acceptance: `slides read gives the links of the words of a text` (same file).
- **`setChart`** is a documented op of the table group with a validated patch: `kind`,
  `barDir`, `categories`, `series`, `title`, `colors`, `legend`, `dataLabels`, `dataLabelFmt`, `valAxisFmt`,
  `fontSize`, `color`, `fontFamily`, `gridlines`, `catAxisTitle`, `valAxisTitle`, `catAxisHidden`, `valAxisHidden`, `gapWidthPct`, `holeSizePct`,
  `switchRowCol`, `pointColors`; a field it does not name is refused with the list. No
  CLI or MCP text names `edit_chart` for slides.
- **Durable created ids.** `created` in a `slides_apply` (and `create --type pptx` ops)
  result is the durable `e_*` id `slides read` shows for the new element, so a later
  batch can target it without reading again; an element without one keeps its parse-time id.
- **Guides.** The design guide recommends native charts and tables for data; shapes stay
  for icons and decoration. The spec guide has an example page per element that passes
  `slides check`.

Acceptance: `a chart page spec builds a native chart slides read lists`,
`a table page spec builds a native table with its cell text`,
`an unknown element type refuses the page and names the types`,
`a chart whose series does not match its categories refuses the page`,
`a deck build refuses the whole deck when one page has an unknown element`,
`chart and table colours count in the palette check`,
`a deck keeps the charts of every page, not only the first`,
`warns about a field a chart or table does not take`
(`packages/pipelines/tests/page-spec-native.test.ts`; the first and fifth also in
`packages/cli/tests/slides-spec.test.ts`, with
`the spec guide examples of a chart and a table pass slides check`);
`writes the chart text size, colour and typeface as the chart space txPr`
(`packages/pptx-engine/tests/chart.test.ts`);
`addChart sets legend, data labels and font size`,
`setChart takes the documented patch and keeps the font size`,
`setChart refuses a patch field it does not know`,
`created returns the durable id slides read shows` (`packages/cli/tests/slides-ops-tables.test.ts`);
`deck_page keeps a page with a native chart and deck_build lands it`
(`packages/cli/tests/mcp-deck-roots.test.ts`);
`no slides guide or op usage names edit_chart` (`packages/cli/tests/guide.test.ts`).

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
layout line bring it to 14,186 bytes; the limit is 14,500. 2026-11-01: the `fixPositions`
op (Group and ungroup, editors.md) brings it to 14,527; the limit is 14,550. 2026-11-05:
the prompt's sample-text rule (ai.md, Sample text is never the result) brings it to
14,644; the limit is 14,700. The picture tools, offered only
with a image library, add about 0.8 KB. Prompt assertions are the acceptance for these instructions; no provider
output or E2E is required.

## Design items and the AI

Owner decision, 2026-10-20: the editors change one design item at a time (editors/design-styles.md,
Changing design items); the AI does the same. Only the user's own provider is called;
every tool below is hidden with the rest of the AI until a provider is configured, and
every edit is the same undoable operation the Design panel runs.

- **`restyle_design {items}`** takes design items (`colour`, `fonts`, `lines`, `shapes`,
  `icons`, `charts`, `photos`, `motion`) → option ids. `design_read` (in the app, the CLI's
  `--json` and MCP) shows the document's recorded items (`design`) and on each page the
  texture and ornaments of the last whole style applied to it (`pages[].decor`). An unknown item is rejected with the list of items; an
  unknown option is rejected with the engine's message and, when the host has the picker
  data, up to 16 of that item's options (`optionsFor`, `{id, name}`), so the model can
  pick one. There is no style search and no style brief in the system prompt any more.
- **`style_prompt {style, kind?}`** is a read-only Markdown reference for a style id,
  with purpose `ai`, the live interface language and optional kind (`deck`, `poster`,
  `site`, `doc`, `social`, `card`). It is offered only when the host supplies picker data,
  the same condition as the gallery's Style filter. It neither changes the document nor
  adds an undo entry; missing styles or unavailable data return an actionable error. An
  unknown id (models guess words such as "vintage" or "retro") names up to 8 style ids
  whose id, names or keywords hold a word of it, from the English search chunk.
  The prompt module and its bucket load only when the tool runs. The CLI already reads
  the same static data, so MCP offers the same read-only `style_prompt` tool without a
  file parameter, with optional `lang` (default `en`) and two more kinds, `designmd` and
  `video` (stylepick.md 8.1, DESIGN.md and Video). It invokes
  `gladoffice guide style <id> --prompt [--kind <kind>] [--lang <lang>]`, which prints
  the AI prompt as Markdown: the style only, the full design guide being `guide design
design` (ai.md, Design rules). Without `--prompt`, the existing command still prints
  the brief. Missing data, or a style it lacks, is `unavailable` with `detail.needs:
"library:styles"` (exit 4), naming no internal folder, package or build step.
  CLI acceptance: `guide style prints an AI prompt from the local data`,
  `guide style --kind video prints the video prompt`,
  `MCP style_prompt returns Markdown from the shared local data`.
  Acceptance: `style_prompt reads a localized AI prompt without changing the document`,
  `style_prompt is offered only with picker data`, `style_prompt rejects invalid inputs
and reports missing prompt data`, `style_prompt with an unknown style id lists the style ids
that match it` (`packages/artboard/src/agent/surface-styles.test.ts`).
- **A style chosen in the dock.** In Design, Website & App and Slides the dock's Style
  button hands the agent a style the user chose in the style picker: each request then
  ends with a line naming the style id and asking the agent to read `style_prompt` for it
  and design in it (ai.md, Style and self-review in the dock). With Review before
  finishing on, the dock runs `design_check` (and `render`) after the agent's final answer
  and asks it to fix what they find, at most twice per run.
- **Content by role.** `write_content` writes content by role (ai.md, Content first); on a
  document with recorded items the written pages take those items again (the same
  `redesignDocument` path, before the commit, so it stays one undo step). On a single
  page, `design_read` shows the roles and `setText` writes one.
- **Style briefs for outside agents.** stylepick gives each style a short brief (tone of
  copy, layout tendency, what to avoid), static files in buckets in the `stylepick/` data
  folder: `briefPath(id, lang)` = `<hash>/brief/<lang>/<NN>.json`, each `{ [styleId]:
text }`, read by `styleBrief(file, id, lang)`; six languages (`en`, `zh`, `fr`, `es`,
  `ja`, `ko`) have their own text, any other reads English with "Answer in the user's
  language." `createBriefs(read)` in `@gladoffice/stylepick/picker/brief` is the one adapter.
  `gladoffice guide style <style-id> [--lang <lang>]` prints that style's brief (useful for
  prompts); `--lang` (default `en`) is the user's language. The CLI reads the style data
  the npm package carries (owner decision, 2026-11-19: `build.mjs` copies the English
  prompts and briefs, about 6 MB, into `dist/stylepick/<hash>/`; `resources.ts`
  `stylepickDataDir()`, `stylesAvailable()`), else a checkout's built data
  (`packages/stylepick/dist/static`), or the folder `GLADOFFICE_STYLEPICK_DATA` names (a
  test hook, not documented to users). A language the data has no bucket for reads the
  English one (`a language without bundled prompts reads the English one; no data names no
internal folder`; `packages/cli/tests/dist.test.ts`: `the bundle carries the English style
data: style_prompt works without a checkout`). A style without a brief there is refused with a
  message saying so; an id the data does not know at all is refused with the closest
  ids it does know (`detail.closest`), not with a hint that the data is missing.
- Acceptance (`packages/artboard/src/agent/surface-styles.test.ts`,
  `packages/cli/tests/guide-style.test.ts`, `packages/stylepick/tests/brief-adapter.test.ts`):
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

The catalogs of the editors in the table below have a read tool `render` (Music and Audio
have none) that returns pictures of the open
document for the model to look at (layout, overflow, overlap, colours, what the user
sees). It is a normal catalog entry with `effect: 'read'` (also offered on read-only
documents and in Slide Master view), its input has the shared `scale` (0.25 to 2, a
multiplier on the default long side of 1,568 px), and its result carries the
pictures as tool-result images ([agent-rpc.md](agent-rpc.md#images-in-tool-results)).
The name matches the MCP server's `render` (which renders a file on disk, below); the
helpers live in `@gladoffice/platform/agent-render` (`renderTool`, `renderScale`,
`renderRatio`, `renderPages`, `canvasImage`, `pixelsImage`, `bytesImage`,
`svgCanvas`); the catalog entry alone (`renderTool`) is also
`@gladoffice/platform/agent-render-tool`, for an editor that lists the tool in its first
open (Docs) and leaves the rulers and the picture encoding to the first render
(`packages/platform/tests/agent-render.test.ts`: `the render catalog entry comes without the
drawing helpers, for a first open`). Each editor's renderer is the one its exports use;
every executor is its own file.

| Editor                        | Input                                                                  | Drawn by                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Design, Website & App, Slides | `pages`: 0-based, up to 4 (default the current page)                   | `rasterizePageToCanvas` (the image export's `PageRenderer` capture), `packages/artboard/src/agent/render.ts`                                                                                                                                                                                                                                                                                                                                                 |
| PDF                           | `pages`: one-based, up to 4 (default the page in view)                 | PDFium `renderPage` with annotations and forms; needs the copy permission like `pdf_read_pages` (`apps/pdf/src/app/ai/render-executor.ts`)                                                                                                                                                                                                                                                                                                                   |
| Docs                          | `pages`: one-based, up to 4 (default the first page in view)           | the pagination preview's sheets through the PDF export's picture pipeline with their text (`sheetPictures`); a closed preview opens for the render and closes again (`apps/docs/src/renderer/ai/render.ts`)                                                                                                                                                                                                                                                  |
| Sheets                        | nothing: the visible grid; `range` (A1 on the active sheet) or `print` | the grid: Univer's canvas with the floating charts and pictures drawn over it (WebKit taints that canvas: there the visible cells are laid out as printed instead; a background tab, whose grid has no size, lays the active sheet out as printed); `range`/`print`: the Print/Export PDF layout in a frame of its own (`preparePictureFrame`; the user's print frame is never used or removed), its first 4 pages (`apps/sheets/src/renderer/ai/render.ts`) |
| Code & Text                   | nothing                                                                | the preview pane at its size, from the top (Markdown, HTML, CSV: the preview's page, sanitised and with no script, drawn again in a hidden frame of the editor's document, as the shown preview is on the content origin (architecture.md, Outside content), then modern-screenshot's foreignObject SVG; SVG: the picture). Offered only for a file type with a preview (`apps/code/src/agent/render.ts`)                                                    |

**The command line and MCP** (`gladoffice render`, the MCP `render`; 2026-10-28, MCP test
pass: an outside agent could not see its own decks and designs). **Page numbers** (owner
decision, 2026-11-19): `--page` / `page` and `detail.files[].page` (and the contact
sheet's `tiles[].page`) follow the file's own read tool, as the in-app render does: 0-based
for a `.pptx` or `.glad` (as `slides_read` and `design_read` number them), 1-based for a
PDF (as `pdf_read`), a `.docx` and an `.xlsx` (their printed pages). The PNG names stay
`<stem>-NN.png` with NN 1-based. The schema's minimum is 0; a PDF's page 0 is
`invalid_argument` (`render page follows the format's read tool: 0-based for a .glad or
.pptx, 1-based for a PDF`, `packages/cli/tests/render.test.ts`). A PDF is rasterized with
PDFium as before, as a reader shows it: annotations and form fields with their values are
drawn, like the app's `pdf_render` (2026-11-19; before, the CLI drew the page content only). A PowerPoint deck (`.pptx`, and the `.pptm`, `.ppsx` and `.potx` the
Slides editor opens, 2026-11-18, parity audit; through the Slides editor's import,
`packages/pptx-artboard`) or a GladOffice design (`.glad`) is drawn by the canvas's own
`PageRenderer` in a local Chrome, Chromium or Edge, started headless over its DevTools pipe
as the diagram renderer is (`packages/cli/src/formats/design-render.ts`, the page script
`src/design-page.ts`, bundled with its Svelte components and stylesheet by
`design-page.mjs`), and captured with the browser's screenshot: one PNG per page at
`--scale` device px a page px (24 pages or more in two browsers: native-compute.md, Which batches run in parallel; default 1; a deck's page px are the Slides import's, so a 16:9
slide is 1920 px wide), rulers in page px. The page fetches nothing (the network
goes to a dead proxy): pictures are the document's data URLs. The page is mounted with
the web exports' own `mountRenderedPage` (`@gladoffice/artboard/export/rasterize`; parity,
2026-11-18): an animated SVG picture shows its still drawing, an SVG picture's text carries
its fonts and media show still, as in every PNG, PDF and video the app writes; the page
script only moves it to the top-left corner for the screenshot. Acceptance
(`packages/cli/tests/render.test.ts`, skipped without a browser): `render draws an
animated SVG picture as its still drawing, as every web export`. Fonts (2026-11-10, MCP
evaluation: a style's Anton was not installed, the title fell back and broke, and
nothing said so): a GladOffice font is drawn from the checkout's own files
(`packages/fonts/hosted`, or the folder `GLADOFFICE_FONTS_DIR` names), declared in the
page as data URLs with the faces' `unicode-range` slices the document's characters
need, as the app draws it; any other family is the machine's own, and an Office family the
machine lacks is drawn in its metric-compatible face (Calibri in Carlito; 2027-01-01: most
real decks are in Calibri, and their text wrapped in the wrong places), which `fallback`
then names. `detail.fonts` lists
the families drawn from GladOffice files (`gladoffice`), from the machine (`machine`),
and the `missing` ones with the `fallback` they were drawn in, and a missing family
warns `font_missing`, naming the families and the fallback and suggesting a GladOffice
font. An installed package without the font files draws GladOffice fonts from the
machine too, and warns the same way when it lacks them.
The page script adds those rules itself (`gladofficeUseFonts`); `render --time` draws
with the same page, so its type is the MP4's (2026-11-15: from 2026-11-14 the rules were
replaced by the stylesheets by mistake and every render drew a fallback face).
Without a browser the answer is `unavailable` (`detail.needs: "browser"`, exit 4; agent-connector.md, Results and errors) naming Chrome, Chromium or Edge. Word and
Excel files (2026-11-18, agent Alpha pack) are laid out by their own editors in the same
local browser: the Docs pagination or the Sheets print layout writes the PDF the app's
Export PDF writes (conversions.md, Word and Excel to PDF), and its pages are rasterized
with PDFium as a PDF's (`detail.via` is `browser`). Other formats answer `unsupported`
with the formats `render` takes. With `grid`,
the MCP result attaches only the contact sheet; the pages stay on disk (`detail.files`). A video
`.glad` also renders frames over time: `--every <ms>` (a labelled contact sheet) and
`--around <ms> [--step] [--span]` (an action strip) (video.md, 6, Frames over time); the MCP
result then attaches only that sheet.
The same page runs the Export dialog's own exports for `convert` (PDF, page pictures,
PowerPoint, the website, HyperFrames; [conversions.md](conversions.md), Headless exports):
it then opens at the secure address the CLI answers itself, which also serves the
GladOffice font files and the font subsetter from local files, and still reaches no network.

- `render draws a deck and a design with the editor renderer in a local browser`,
  `render draws GladOffice fonts from their files and warns of a family the machine lacks`,
  `mcp render attaches only the contact sheet when there is one`,
  `answers unsupported for a format it does not draw with what it renders, and needs --out`
  `render draws a .pptm, .ppsx and .potx deck as the Slides editor opens it`,
  (`packages/cli/tests/render.test.ts`), `render draws a Word and an Excel file through
their PDF` (`packages/cli/tests/office-export.test.ts`),
  `render draws a PDF’s annotations and filled form fields as a reader sees them`
  (`packages/cli/tests/render-pdf-annotations.test.ts`)

**Rulers.** A picture for an AI carries coordinate rulers it can read (after vex's
previews "with coordinate rulers that an AI agent can read"): a band along the top and
the left with ticks and labels in page units (artboard px, PDF points), majors every
1, 2 or 5 × 10ⁿ units at least 70 picture px apart with minor ticks between, and an
optional faint grid on the majors. The page is drawn smaller by the band, so the
picture keeps its size limits (a bridge caller still gets compact JPEGs). The drawing
is one pure RGBA routine with a 5×7 digit font (`@gladoffice/platform/rulers`), shared
by the app (canvas pixels) and the CLI (pngjs).

- Design, Website & App and Slides: `render {rulers?, grid?}`, rulers on by default,
  grid off.
- The MCP `render` and the CLI `render --rulers [--ruler-grid]`: rulers off by default on
  both, so a picture's pixels are the page's at `scale` and both give the same picture
  for the same call (2026-11-05: the MCP default was on, which an outside agent did not
  expect); `rulers: true` adds them. `detail.rulers` gives the unit and the band sizes.
  A picture the MCP result carries inline is the PNG on disk when its long side is at
  most 1568 px and it is at most 1 MB, else a downscaled copy (box filter, then 0.7
  steps until it fits), as the app's render tool limits its pictures; the files keep
  their full size (`attaches a large picture smaller than the PNG on disk`).
- PDF and Docs in the app: `render {rulers?, grid?}`, off by default, since most looks at a
  page need none. A PDF's read in the native points its tools' rectangles take: x from the
  left, y up from the bottom, from the crop box's corner; a page with a rotation gets none
  and the output says so, as its rectangles run along other edges than the picture's. Docs'
  read in points from the page corner, as a floating picture's `x` and `y` with `anchor`
  `page`.
- Sheets and Code & Text have none, by design (2026-12-31): their tools take cells and lines,
  and no tool of theirs takes a position on the picture.

Pages outside the document, more than four pages, a malformed range or a scale out of
range are refused with `invalid` and a short message; a hidden Code preview or a grid
that is not on screen answer `unsupported`. Rendering never changes the document.

- `rulers label page units at nice steps and fit the picture limits`,
  `rulers draw a band with ticks and digits and an optional grid`
  `rulers of a PDF page count up from its bottom left corner`
  (`packages/platform/tests/rulers.test.ts`), `PDF render draws rulers in native points on
request, and none on a rotated page` (`apps/pdf/tests/app/pdf-render-rulers.test.ts`),
  `Docs render draws rulers in points on request`
  (`apps/docs/tests/shared-agent-render.test.ts`), `render draws rulers by default and
leaves them out on request` (artboard), `render adds rulers to the PNGs on request`
  (`packages/cli/tests/render.test.ts`)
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
  `Docs render leaves an open preview open and refuses pages it does not have`,
  `Docs render reports each page it draws, which keeps a slow render alive`
- `Sheets render lays a range out as it prints and returns its pages`,
  `Sheets render returns the first four printed pages and says how many there are`,
  `Sheets render refuses a malformed range and a grid that is not on screen`
- `text render is offered only for a file type with a preview`,
  `text render draws the preview frame in view` (from the top),
  `text render draws an SVG preview at its own size`
- Browser (`e2e/web/agent-render.spec.ts`, mocked provider; the picture in the
  provider request is decoded and must have ink): `render shows the AI a slide`,
  `render shows the AI a PDF page drawn by PDFium`, `render shows the AI the visible grid`,
  `render shows the AI a range laid out as printed`,
  `render shows the AI Docs pages from the page preview`,
  `render shows the AI a Markdown preview`

## Design critic (`design_check`)

`design_check` is the AI's art critic: besides the validator verdict (errors and
warnings, unchanged, the same as `gladoffice design check` and `design apply`) it
returns layout and typography findings, each with page coordinates, element ids and a
short fix. The idea follows pxl's `lint` (github.com/uilianks/pxl, MIT): findings with
coordinates and an overlay picture, run before a page is called done. The findings
never block an edit: `valid` and the refusals of `design_apply` follow the validator
only. The checks are pure (`packages/artboard/src/agent/critic.ts` and the
`critic-*.ts` modules beside it) and take a text
layouter: in the app Pretext with the faces loaded (as `measure_text` and
`write_content` measure), in the CLI each character's advance from the GladOffice font
file that draws it (the run's font stack in order, the face of its weight and style, a
variable face at the run's weight; `fontLayouter`, `packages/cli/src/formats/font-layouter.ts`,
from `packages/fonts/hosted` or `GLADOFFICE_FONTS_DIR`), and the per-script estimate for
other families or without the files (2026-11-10: the estimate measured glyphs wider than
real fonts and made about 40 % of the CLI's crossing warnings false; on every 12th
template, 974 documents, crossing 152 → 105, overlap 501 → 40, overflow 215 → 12). Line
heights and ink are still estimated, so the CLI's findings stay at most warnings.
`packages/templates/tools/critic-scan.mjs` measures the same way (`the CLI measures text
with the GladOffice fonts' own advances`, `packages/cli/tests/font-layouter.test.ts`).

- **Input.** In the app `{pages?, overlay?}`: `pages` 0-based (default every page),
  `overlay: true` returns pictures. The MCP tool and the CLI take the file, `page`
  (one page) and `overlay` (a directory for the PNGs, returned as images by MCP;
  `--overlay <dir>`), and `brief` (ai.md, Outside agents, Design review).
- **The dock's inputs** (ai.md, Design review; not in the model's schema): `brief` (the user's
  words; the editor adds the text of the document as it was before the run's first change)
  adds `facts` and `measures` to the result; `sheet: true` draws one contact sheet of every
  page (each page drawn as `render` draws it, without rulers, numbered from 1 in a corner, in a
  grid whose long side is 1568 px), returned as the first picture, before the overlays (4
  pictures in all; `sheet` in the result says so); `views: true` (instead of `overlay`) draws close views for the review's vision step:
  every page with a finding, then every page with a line, rule, outline, chart or diagram
  within a fifth of the page's short side of a text, at most 8, each 1280 px on its long side
  with its issues boxed and numbered (`views` in the result lists them); `snapshot: true` keeps the document as it
  is now for the run; `restore: true` puts that snapshot back as one step of the run (an
  edit: refused in Slide Master view; `restored: false` when there is none, and when a history
  step since the snapshot is not the run's own or the person is in the middle of an edit: a
  restore never takes away what the person did, `reason: edited`; fixes that changed nothing give
  `reason: unchanged`; `a restore never takes back what the person did
after the snapshot`). Acceptance
  (`packages/artboard/src/agent/render.test.ts`): `design_check with a brief lists the facts
and draws a contact sheet first`, `design_check views draw pages with findings or lines near
text`, `design_check restores the run's snapshot as one undoable
step`.
- **Result.** `issues`: `{n, check, severity, page, ids, box: [x, y, w, h], message,
fix}`, `n` numbered from 1 in severity order (error, warn, info), page px; at most
  60 listed (`truncated` says how many more); `counts` by severity. The CLI lists them
  as its usual check issues (`warn` is `warning`).
- **Fix ops.** An issue a plain edit can fix has `ops`, a batch for `design_apply` or
  `design apply` (`agent/design-fix.ts`). Each check names the ops it would try, best first; an
  issue gets the first ones that, run on a copy, remove the finding and bring no new error or
  warning to the page. Nothing locked, or inside a locked group, is changed, and nothing moves
  inside a group that clips. A picture or shape that moves is judged without the measured ground,
  which shows the page as it was, so a text it would leave on an unmeasured picture speaks
  against the fix. A second copy of a text goes only when the two are the same in everything but
  their place and name. The document itself is never changed. `overflow` grows or widens the
  box or lowers the font size, `off-page` moves the text inside, `overlap` moves one of two texts
  apart, brings a covered text to the front or removes a copy, `contrast` takes the nearest
  darker or lighter shade that reads, `small-text` takes the minimum size, `letter-spacing` 0.3
  em, `orphan` widens the box, `misaligned` moves the elements onto the line and `stretched`
  gives the picture its own aspect. The other checks need a person's or a model's judgement and
  have none; `uneven-gaps` too, since moving a card would leave its caption behind. The panel
  Check design uses the same ops (editors/design-editing.md). Acceptance
  (`packages/artboard/src/agent/design-fix.test.ts`): `a finding with a mechanical fix carries
ops that remove it`, `a fix that would bring another finding, or change a locked element, is not
offered`, `a copy of a text goes only when it is the same in everything`, `a fix that only trades
one overlap for others is not offered`, `inside a locked group or one that clips, nothing is
moved`, `the measured ground does not vouch for a picture that moves under a text`, `the check
leaves the document writable`.
- **Checks** (`check` code: what, severity):
  - `overflow`: a fixed-height text taller than its box (shrinking boxes at the
    smallest shrink step), a line that does not wrap wider than its box (error); a
    word wider than its box, so it breaks inside the word (warn); a paragraph that wraps
    one or two letters a line (three lines or more, most of them that short, not CJK)
    (error).
  - `letter-spacing`: letter spacing over 0.5 em, so the letters read one by one instead
    of as words (warn).
  - `off-page`: text ink past the page edge (error). Shapes and pictures may bleed. With the
    CLI's estimated text the ink is kept to the text's own box and a quarter of its size
    around it, as for `crossing` (template scan 2026-11-10: 56 of 74 findings were estimates
    that wrapped more lines than the renderer draws, below a box that ends inside the page). A
    text in a swipe row (a group with `autoLayout.swipe`, or one moved by an `h-scroll`
    animation, or inside either) may run past the left and right edges: it is swiped into view
    (the row's later cards, 13 findings of the same scan).
  - `overlap`: the glyphs of two texts overlapping (their lines without the leading
    above the first and below the last; error from a fifth of the smaller, else warn),
    or touching: side by side over the width of a word and less than a tenth of the
    smaller size apart from above or below, their boxes overlapping too (warn; two lines of separate texts that run
    into each other, as a job title into a skills list, showcase 13, 2026-11-05). A
    list's glyphs reach to its markers, drawn at the box's left inset whatever the
    alignment (a right-aligned list's bullets ran through a label, showcase 03),
    and text hidden under an opaque shape or picture drawn above it (half its glyphs or
    more; error, reported once), or partly hidden under an opaque shape drawn above it
    (across a quarter of its width and a twentieth of its size or more into its glyphs:
    a card over a title's last line, live check 2026-11-07, run E slide 4, where the
    cut was 4 % of the title's glyphs and `design_check` came back clean; error; a picture
    is not counted, as cut-outs overlap a title's edge by design). A picture that can have
    see-through parts (an SVG, or a PNG, WebP or GIF whose header says it stores transparency;
    `maySeeThrough`, `utils/picture-header-size.ts`; its pixels are not decoded) covers for
    certain nothing: a text half or more under it "may be hidden" (warn, without ops), and
    `crossing` counts a line behind it as seen (decision 2026-12-30; `overlap calls a text under
a picture that can have see-through parts maybe hidden, and offers no fix op`, `crossing sees
a line through a picture that can have see-through parts`). A turned shape covers
    what its turned outline covers, as for `crossing`. The fix names what
    `reorderElement` can order: the text's and the cover's ancestors that share a parent,
    or, when both are in one auto layout's flow, a move instead. Text over a shape, a card or a ground is by design and
    never reported. Two texts that collide name the op that clears them (2026-11-10;
    models listed overlaps and left them): `move {"id":<the lower>,"dy":N}`, N the lower
    one's glyphs below the upper one's last line plus 0.4 × the smaller size, or the upper
    one moved up by N; the same text twice over half or more of the smaller's glyphs (a
    section added again, the résumé on the 1080×1080 canvas) is an error whose fix is
    `removeElement` of the copy drawn above.
  - `crossing`: a line, rule, connector, outline, dot or decorative shape whose drawn area
    crosses or touches a text's glyphs, over or behind the text (error, a warn with the CLI's
    estimated text; owner decision,
    2026-11-09: the commonest defect of blind round 23 was a timeline's dashed line or end
    circle through "GENERAL AVAILABILITY", and the check did not see it). The geometry is
    what is drawn: a line's segment (turned by its rotation; a connector between its box's
    corners, an elbow as its three legs) widened by half its stroke, a shape with a visible
    outline and no fill by its outline (a rectangle's four sides, an ellipse's curve), a
    filled shape by its box (an ellipse by its curve, another outline by the middle 70 % of
    its box). A turned shape is measured by that area turned with it, never by the upright box
    or the box around the turned one (template scan 2026-11-10: a text on a tilted card or
    beside a leaning band was flagged where only the upright box reached it, 45 findings of
    `crossing` and `overlap`, and 159 texts across a slanted field's edge were missed); turned against a turned text, by the
    angle between them. A turned shape holds a level text when nine tenths of the text's
    glyphs lie on it (the ends of a long line poke out of a card tilted a few degrees). A
    filled shape drawn behind a text counts only where the text runs off its edge:
    one that holds the text (its box, an ellipse by its curve, contains the text's glyphs or the
    text's own box give or take a quarter of the text size across and a tenth up and down, as
    estimated glyphs run a little wide) or labels it (the text centred on its middle third, half the glyphs or more on it) is
    the text's pill, button, speech bubble, card or oval, and what lies below the topmost opaque
    one of them is hidden there (template scan 2026-11-09: 83 % of 19,509 findings were such
    shapes, all false). Strokes (lines, connectors, outlines, rings) count over or behind the
    text, and any shape drawn above it. With the CLI's estimated text the glyphs are kept to the
    text's own box and a quarter of its size around it (the editor sized the box to the real
    text). The glyphs are measured line by line: each line's own box (its width as
    the layouter laid it out, placed by the text's alignment, without the leading above and
    below it), never the box around all the lines, so a rule or a dot beside a short last line
    is clear of the text (2026-11-10: a divider beside the one-word last line of a two-line
    label, `presentation-kapadokya-garden-evenings-g10095`, crossed only the empty corner of
    the lines' box). Not reported either: a highlight inside the text, a rule under the text as wide as it
    (an underline), a page-sized ground (half the page or more, or `deco` `ground` or `texture`),
    chrome, a text under 50 % opacity or turned, and what `overlap` already reports as hiding
    the text. A
    stroke counts from 12 % opacity (its colour's alpha times the element's; round 24 missed a
    15 % grey curve behind "STARTS SOON."), a fill from 15 %; a gradient with a stop under 15 % (a
    glow, a soft blob) draws no edge. The
    message quotes the crossed text (a wave band through a title, a ring half over a heading
    and a dashed route through a label, real-model designs 09-11 and round 23).
  - `leftover`: visible text that is a note to the maker, not content: "insert photo",
    "add image", "placeholder", "picture frame", "image here", "Generate:", lorem ipsum, TODO,
    TBD, `{{…}}` (error; `leftoverIn`, ai.md, Design review). Words match whole, with word
    edges in any script; TODO and TBD only in capitals on a line not set in capitals, since
    Spanish and Portuguese "todo", "método" and "TODO EL DÍA" are content (template scan
    2026-11-09: 2,823 of 2,881 findings over every stored language were "todo"). A frame's
    label names what belongs there ("Harbor Notes on a phone in the field") and passes. The
    label words ("placeholder", "picture frame", "photo here") inside a sentence (a line of six
    words or more that does not start with them) are copy and pass: "A picture frame, a drawer
    handle or a small shelf", "Every picture here was taken on the street", "Separate a
    citation placeholder from a source" (template scan 2026-11-10: all 5 findings left after
    the fixes were such sentences); an instruction ("insert photo", "add image here") counts
    in a sentence too.
  - `text-on-picture`: text over a picture with no scrim between: warn when the
    picture is busy behind it (luminance spread) or parts of it fail the contrast
    ratio (measured as for `contrast`); info "not measured" where no pixels are
    available (the CLI). A text shadow, outline or own background counts as a scrim.
  - `contrast`: WCAG AA (4.5:1, 3:1 for large text) against the ground actually behind the
    text, a form control's label included (a field's and a toggle's on what lies behind the
    control, a button's caption on its own fill; Alpha trial, 2026-12-11): in the app the
    page drawn with its text transparent (so auto layout keeps its places) at a long
    side of 640 px, the 10th and 90th luminance percentiles under the text (16 pages
    a call, those with text on pictures first); elsewhere the page background and
    every fill covering the text composited in paint order (a ticket by its box, a pill by
    its straight span at full height, a shape with its own outline (`path`) by that outline,
    another shape that is not a rectangle only by the middle 70 % of its box; pictures as anything from black to
    white under the scrims above them, a page's picture as a picture too (`text-on-picture`
    info "not measured"); a procedural texture, page or shape (`texture` on its picture
    fill, editors/design-formatting.md, Shades and procedural textures), by the colours its settings give:
    `base` under marks from none to the strongest, blended as the tile was made; a turned
    fill by its turned outline, as for `crossing`, and under text turned with it by its own
    box, as a card and its text in a tilted group). Template scan 2026-11-10: none of 40
    sampled errors was real; 4,071 of 5,049 were text on a paper, fibre or noise texture
    taken for a black-to-white picture, most others on a tilted card taken for the page, and
    most of the next 400 on a pill or a ticket whose edge band was left out; of the last 184, 144
    were on a card drawn as its own outline (a hand-cut paper, a torn strip). 4.5 for body text, 3 for large text (24 px,
    or 18.7 px bold, at the reference size below). Below the ratio warn, below 2
    error; a busy ground (luminance spread over 0.12) is warn. Text at under 35 %
    opacity (watermarks) is skipped. A nav link on its own page (an active nav state,
    `motion/build-policy-and-hovers.md` 9.30) is measured in the colour its state draws it in (the accent, or the
    readable colour on a filled chip), against the ground with its device but without its
    glyphs (2026-11-01). The same finding on several texts of a page (one
    colour on one ground; `small-text`: one size) is one finding naming them all.
  - `small-text`: below the kind's minimum, scaled by the page (warn; under 75 % of
    it error): slides 24 px at 1920 wide (12 pt; 20 px for captions, footers, dates
    and page numbers), a portrait slide 36 px at 1080 wide (28 px), as it is read on a phone, web 14 px (12 px for captions, labels, nav and footers), phone
    12 px (11 px), a design 12 px × the design scale (the short side / 1080).
  - `orphan`: a paragraph of two or more lines whose last line is one word or one
    CJK character with its punctuation (warn for titles, headings, subtitles and text
    half again the page's body size, info otherwise). CJK text is info and CJK titles,
    headings and subtitles are skipped: the renderer draws them balanced or pretty (CJK
    line breaking, below), where Chromium leaves no lone character; PowerPoint exports
    may. The fix names the widening that pulls it up when one does.
  - `kinsoku`: in CJK text, a line that starts with closing punctuation or a small
    kana (`、。，）」』】ー…`) or ends with opening punctuation (`（「『【`) (warn).
    Browsers and Pretext already keep these rules on soft wraps, so in the app it
    mostly finds manual line breaks.
  - `misaligned`: edges or centres of related elements of one parent that do not
    overlap (stacked within a quarter of the page or screen height, or side by side
    within a quarter of its width for tops and bottoms) more than 1.5 and at most
    4 px apart (× the design scale) (warn). Near misses form one would-be line: one
    finding names the line most of them sit on and the elements off it, six a page at
    most, the largest elements first. Text lines up with text by its aligned edge (its
    inset left edge for left-aligned text), tops only with text of the same size and
    family; boxes with boxes (glyph side bearings make text against a box optical).
    Larger type up to 0.12 px a px of size difference + 1.5 px left of smaller type,
    and another family up to 4 % of the size, is optical alignment. Auto-layout groups, status bars, decoration (`ground`,
    `texture`, `ornament`, `drawing`), rotated, page-sized and small elements (under
    6 % of the short side: icons, bullets) are left out, and so is a diagonal line (a
    straight connector whose ends differ in both x and y): its box edges are not edges
    a reader sees. Level and upright lines still line up by their boxes.
  - `uneven-gaps`: three to eight similar siblings (same type, sizes within 12 %) in
    a row or a column, with nothing else between them, whose gaps differ by more than
    4 px and 15 % of the mean (warn); the fix gives the median gap. More than eight are
    a chart's bars or a pattern.
  - `hollow-box`: a card of a row or grid (a rectangular shape, filled from 15 % or outlined
    from 12 % opacity, 2-45 % of the page or screen, not decoration, beside another such shape
    of its size within 15 %) that holds no picture and whose content is only a short heading
    (at most 6 words, a CJK character half a word, under 8 % of its area), or leaves 45 % or
    more of its height empty above or below it, or that is empty while its neighbours hold
    text (warn; owner decision, 2026-11-09: round 24's review deleted invented facts and left
    "mostly empty boxes and bare space"). The empty part is room for three lines of its largest
    text at least (a chip's or a bar's padding is not); a text or a picture counts as held when
    half of it or more lies on the card, and a shape is measured within its group. A lone panel,
    band or bar is a design's choice and passes, and so do (template scan 2026-11-09: 65 % of
    878 findings were these): boxes of a size stacked only in a column (a list's, a form's or a
    checklist's rows: a card needs a like box beside it), a box 90 % of the page wide or more (a
    band), a chart's or a table's marks and cells (`role` `chart` or `table` on it or a group
    around it), a diagram's node (a connector, or a line with an arrow or other end, meets it),
    and a box holding only a short label among boxes of its size that hold no more (alike
    slots, swatches, day cells, numbered blanks: "only a heading" needs a neighbour with four
    words more). The fix: shrink or remove it, let the remaining items share the space, or
    enlarge its real facts. The design bench's check reports the same on HTML decks.
    A template's section or card (a group with the `section` or `item` role) that holds no
    text, picture, control or other content, only shapes and lines, is hollow too, at any
    width, the outermost one named (Alpha trial, 2026-12-11: a band left empty after its
    content was written elsewhere).
  - `empty-area`: a free rectangle of at least 30 % of the page (of each screen-high
    band of a tall web page) while the rest is at least 45 % covered (info; warn
    from 45 %). Pictures and non-ground shapes count as content.
  - `fonts`: more than 3 font families on a page (warn). `colors`: more than 4 colour
    families on a page, text, fills and strokes (info; more than 5 warn): the
    neutrals are one family, other colours one per 30° of hue, so tints and shades of
    a hue count once. A page whose notes hold the line `palette spectrum` or `palette data`
    (a spectrum, a colour scale or a chart's series, where each colour is a quantity) is not
    checked for colours; the finding's fix names that line and `setNotes` (video-gaps item 17,
    2026-11-18: the rainbow's seven bands were reported as too many colours).
  - `stretched`: a picture drawn more than 5 % out of its aspect (warn; 15 % error).
    `upscaled`: a picture drawn larger than its source by more than 1.5× (warn; 3×
    error), with the long side at 1920 px for slides and 1× elsewhere. The source size is read from
    the picture's header (PNG, JPEG, WebP, GIF); vector and generated pictures are
    skipped.
  - `empty-frame`: a picture element with no picture (warn; ai.md, Design review, No empty
    picture frames, owner decision 2026-11-09). The fix: a real picture, or remove the frame
    and carry the page with type, colour or pattern; keep it only where the user asked for a
    frame. A warning, not an error, because a template's frames wait for the user's pictures.
  - `not-responsive`: a page of a website without auto layout (info; agent trial, 2027-01-01): its
    export is the whole page drawn small on a phone. The fix: `makePageResponsive`.
  - `unlinked-page`: a page of a website or an app (kind `site` or `app`) that no link on
    another page points to (an element's `link {page}`, in groups too, or a text run's
    `page:` link), so the exported site cannot reach it (warn, boxed as the whole page; the
    first page, the home page, is exempt; a link from the page to itself does not count). The
    fix: link it from the navigation (copy a nav link with `addElement` and give it `setLink
{"link": {"page": <its id>}}`, and from the footer nav when there is one), in the same
    batch that adds the page. Pages left out by `page` are still read for their links. Real-model
    evaluation, 2026-11-13: asked for an FAQ and for a menu page on a three-page café site, the
    model added a page in the site's style that no nav, footer or button linked to, and its own
    reviews found no defects. Designs, decks and videos are never checked.
  - `style`: an element that uses what the document's style never uses (stylepick.md 4.5,
    owner decision 2026-12-02) (warn). The style is the one whose own colours the document
    records (`design.items.colour` is `from-style:<id>`, as a style's defaults and Start blank
    leave it); a document without one, or whose style has no never list, is not checked. The
    host gives the rules (`DesignService.styleRules`, loaded on the check's first use; none
    without a design service, as in the CLI). One finding per page and rule names every element
    that breaks it (the first 12 ids, as other checks list them; the message counts them all): a
    recorded design item whose option the list names (the elements that item writes: shapes
    cards and pictures, lines dividers, borders, ornament lines and connectors, icons, charts,
    photos pictures, fonts texts; a logo, video or QR code is never a style's), a gradient fill
    (a shape's or a table cell's), a shadow, a soft shadow, a glow, a corner rounder than
    `maxRadius` (a `pill` shape's ends count as half its shorter side; a button's or badge's
    plate keeps its shapes option's control corners and is not counted, stylepick.md 4.5: a
    plate exactly as stylepick's `platesOf` reads it, one shared predicate in
    `packages/artboard/src/agent/plates.ts`; a small decoration inside a button covers less
    than 80 % of it, is no plate and is counted), and a
    text, fill, stroke or table cell colour in a never hue, each never hue its own finding (a
    table's cells as drawn: each cell's fill, its table look's included; the colour of each run
    that draws something (a letter, or an underlined or struck-through space), its own else the
    look's or the table's; each list marker's own colour, else the same default; each edge's
    own border, else the table's; a default that every cell overrides is drawn nowhere and is no
    finding). Rules
    the host cannot read (offline before they were cached) leave the check out with
    `styleCheck: "not run: …"` in the output, never a clean result; when only the style's own
    options cannot be read, every finding's fix says they could not be loaded, so the style's
    alternative is not named (the page background's gradient finding included). Besides the
    eight design items (`design.items`) each page records `decor {texture?, ornaments?}`, the
    option ids of the texture and ornaments the last whole style wrote on that page
    (`applyStyle`, Start blank; no `texture` when the user set the page's own); a change of one
    design item keeps it, and a style applied to some pages rewrites only theirs, so each
    page's texture or ornament set kept from an earlier style that the current style never uses
    is found on that page (owner decision, 2026-12-04; docs/format/glad.md, App fields).
    `design_read` shows it on each page (`pages[].decor`). The fix
    names the style's allowed alternative: its own option of that item as a `restyle_design`
    call, or for a flag the plain edit (a solid fill, no shadow, a hard offset shadow, the
    radius in px, a colour of the style's palette). The in-app agent fixes them in its usual
    check rounds; exported prompts never mention the check.
  - `tic` (2026-12-31; TODO, huashu-design ideas): a habit that makes a page look
    machine-made, as the design guide's section 7 names it (info: the review never asks for another
    round because of it, and it is no part of its badness): `(a)` a small label over the heading
    (role `eyebrow`, or a line of capitals of 40 characters or fewer, right above a title,
    subtitle or heading at least 1.6 times its size; a label over a figure is none), one a page
    and only where it is the document's habit: on three pages or more, and half of them; `(b)` a part of
    a title or heading in a second colour, up to two fifths of the line's letters (a link and a
    line of three colours or more are not counted); `(c)` two or more middle dots between words
    in one line (plain facts pass: roles `footer`, `legal`, `contact`, `date`, `time`, `attribution`); `(d)` an arrow at the end of a button (role `cta`). The critic does not know what
    the user wrote, so each fix says to keep it where the user wrote or asked for it. Budget: 130
    lines (`critic-tics.ts`). The Home page of the app was read for the same four on
    2026-12-31 and has none. Of 535 templates (every 23rd, the same
    day) 62 have a finding.
- **Clipped away** (video-gaps item 16, 2026-11-18: the rainbow rebuild's rings, cut to a bow by
  their group's wipe, were reported running behind labels beyond the cut). `off-page`,
  `overlap` and `crossing` count only what an element's clips leave visible: the clips of its
  groups and its own, each the element's resting clip, which is the clip a `keyframes` step
  ends on (it holds it after it ends; the last such step wins) or else its `clipShape`,
  measured in the element's box grown by its outset (motion/masks-blend.md 10.2; a group's
  is 0), turned
  with it. A text whose ink is clipped away entirely is not checked for these three, the
  ink of one partly clipped is its visible part, a stroke counts only at its points inside
  every clip, and a filled shape or a cover only by its part inside them. The motion
  checker's framing measures the same way at each key moment (motion/checker.md, Framing).
- **One page.** With `page`, only that page's findings are listed (the validator's
  findings of other pages too stay out) and the overlay is that page, drawn even when it
  has no findings (`design check with a page keeps to that page and draws its overlay`).
- **Overlay.** In the app each listed page with findings (at most 4) is drawn as
  `render` draws it, with rulers, and every finding boxed and numbered in its
  severity's colour (error red, warn orange, info blue), returned as tool-result
  images. The CLI cannot draw a design: its overlay is a schematic of the page (the
  background, pictures grey, shapes in their fill, text as bars in its colour) with
  the same rulers, boxes and numbers.
- **Guidance.** The system prompt says to run `design_check` before calling a page
  done and to fix its errors and warnings; `guide check` (CLI `gladoffice guide
design check`) explains each check and its fix.

Acceptance (`packages/artboard/src/agent/critic.test.ts`, a positive and a negative
fixture per check):

- `overflow flags a fixed box its text outgrows and passes one it fits`
- `off-page flags text past the page edge and passes a bleeding picture`
- `overlap flags text over text and passes text on its own card`
- `overlap flags texts that touch and passes a tight stack with its gap`
- `overlap counts a right-aligned list's markers as its glyphs`
- `overlap names a duplicate text and removes the copy drawn above`
- `overlap names the lower text and the move that clears it`
- `overflow flags a paragraph wrapped a letter or two a line`
- `letter-spacing flags tracking over half an em`
- `crossing flags a decoration whose edge crosses a text and passes a panel, a highlight and a far shape`
- `crossing flags a dashed line, a ring and a dot on a label and passes an underline, a frame around the text and a full-page ground`
- `leftover flags a note to the maker and passes a frame label that names its content`
- `overlap flags a card drawn over part of a text and passes a card clear of it`
- `text-on-picture flags busy pixels without a scrim and passes a scrimmed picture`
- `contrast flags grey on grey and passes AA-large headings against the real ground`
- `contrast measures text on a card inside a turned group against the card`
- `contrast measures an active nav link in the colour its state draws it in`
- `contrast measures text on a procedural texture by its colours and on a tilted card by its outline`
- `contrast measures text near the edge of a pill or a ticket against it`
- `contrast measures text near the edge of a card drawn as its own outline against it`
- `small-text uses the kind's minimum`
- `orphan flags a single word or CJK character on the last line`
- `kinsoku flags closing punctuation at a line start and opening at a line end`
- `misaligned flags edges 1 to 4 px apart and passes exact or distant ones`
- `a diagonal line takes no part in edge alignment`
- `a level line and an upright box still take part in edge alignment, a rotated one does not`
- `uneven-gaps flags a row of cards with uneven gaps and passes even ones`
- `empty-area flags a crowded half beside an empty half and passes a calm title page`
- `hollow-box flags a card with only a heading, a mostly empty card and an empty one in a row, and passes a full card, a colour block and a picture frame`
- `crossing counts a faint stroke from 12 % opacity`
- `crossing passes a pill, a speech bubble, a card and a glow behind their text and flags a stamp over a word and a dot under part of a label`
- `crossing passes a line hidden under the opaque card that holds the text`
- `crossing measures each line's own glyphs and passes a rule beside a short last line`
- `contrast measures a form control's label on the band behind it and a button's caption on its fill`
- `hollow-box flags a section or card that holds no content and passes one with text`
- `hollow-box passes form fields, a checklist, a chart's bars, a diagram's nodes, numbered slots and a full-width band`
- `leftover passes Spanish and Portuguese "todo" and flags TODO in capitals`
- `leftover passes label words in a sentence and flags them as a label`
- `off-page keeps estimated text to its box and passes a swipe row's later cards`
- `crossing and overlap measure a turned shape by its turned outline`
- `fonts and colors flag a page with too many of each`
- `colors passes a page whose notes declare a spectrum or data palette`
- `off-page, overlap and crossing count only what a group's clip leaves visible`
- `crossing passes a ring cut away by its group's resting keyframes clip`
- `stretched and upscaled read the picture header`
- `empty-frame flags a picture frame with no picture and passes a placed picture`
- `unlinked-page flags a site page no other page links to and passes one the nav links to`
- `unlinked-page never flags a deck or a design`
- `not-responsive names a website page without auto layout, and only that`
- `style flags a never item, a gradient, a shadow, a round corner and a never hue, with the style's alternative`
  and `style passes a document without a style or without a never list`
  (`packages/artboard/src/agent/critic-style.test.ts`)
- `tic flags labels over most headings and passes a single one`, `tic flags a recoloured word of
a heading and passes a link and a heading in one colour`, `tic passes the labels of figures and counts one label a page`, `tic flags a chain of middle dots and
a button's arrow, and passes one dot and an arrow in a sentence`
  (`packages/artboard/src/agent/critic-tics.test.ts`)
- `design_check reports the style rules the design service gives` (`render.test.ts`)
- `findings are numbered by severity with page boxes and fixes`
- `design_check returns findings and an overlay picture`
  (`packages/artboard/src/agent/render.test.ts`)
- CLI: `design check lists critic findings and writes an overlay`
  (`packages/cli/tests/design.test.ts`)
- Tuning: `node packages/templates/tools/critique.mjs <slug…> | --sample N [--overlay dir]`
  runs the in-app check on templates in a browser (the artboard dev harness's
  `__critique`) and prints the counts per check and the noisiest templates. On 50
  templates (2026-10-23): 158 findings (27 errors, 98 warnings, 33 infos), 12 templates
  clean; the ones looked at were real. The whole library (2026-10-25, after hand fixes
  of the ten noisiest) was looked at the same way; its report was not kept.

### CJK line breaking

Text boxes draw CJK text with `line-break: strict` (no small kana or iteration mark at
a line start) and `text-wrap: pretty` (no single character on the last line where
the browser supports it, Chromium; others ignore it); titles, subtitles and headings
in CJK use `text-wrap: balance`. Neither changes a box's line count in Chromium, so
the measured heights stay. `word-break: auto-phrase` needs `lang="ja"` on the text,
which boxes do not carry: not used. Exports that do not draw with the browser
(PowerPoint) keep their own line breaking (`CJK text draws with strict line breaks
and pretty wrapping` in `packages/artboard/src/components/canvas/bridge.test.ts`).

**Korean keeps its words whole** (decision 2027-01-01). A text box with more Hangul than
kana and Han characters breaks between words only (`word-break: keep-all`), and inside a
word only when the word is wider than the box (`overflow-wrap: anywhere`).
`keepsWords` (`packages/artboard/src/text/korean.ts`) decides it from the box's text, so a
document stores nothing new. The page drawing takes it, and with it the PDF, picture, SVG,
video and HTML exports, which draw or read that page; the measurers take it too (Pretext in
the app; one line breaker, `packages/artboard/src/text/line-breaker.ts`, for the estimates and
the font-file layouter of the CLI, where a word goes on across its runs). The PowerPoint
export tags the runs with Hangul in such text `lang="ko-KR"`: PowerPoint keeps Hangul words
whole only in text with that tag.
What changes in stored documents: a Korean text whose line broke inside a word breaks
before that word instead, and can take a line more (about 9 % more lines over 47 box
widths in Chromium, where Pretext counted the same lines at every width); a box that grows
with its text grows with it. One that shrinks its text keeps its stored scale until its text,
size or style is edited, like every shrinking box, so that the editor and every export draw the
same scale (`a stored Korean box that overflows keeps its scale when it is shown`,
`korean-shrink.test.ts`). Measured with the font files over
the 438 Korean templates and the 11,872 Korean translations: 0.5 % of their Korean boxes take
a line more (in 1,835 of them), 2 boxes overflow and 20 newly overlap a neighbour.
Chinese, Japanese and all other text keeps its lines. Tests: `Korean text breaks between
words, Chinese and Japanese between characters` (`bridge.test.ts`), `the estimates keep
Korean words whole` (`packages/artboard/src/text/korean.test.ts`), `Korean text is tagged as
Korean, so that PowerPoint keeps its words whole`
(`packages/pptx-artboard/tests/textbox.test.ts`).

## Acceptance

- `the MCP server lists the same tools as the in-app catalog`
- `text surface pages reads and captures the selection`
- `text surface applies ops as one undoable CodeMirror transaction`
- `text surface rejects an invalid batch without changing the document`
- `text surface undoes a run only while it is the latest change`
- `text surface keeps UTF-16 encoding through an agent edit`
- `design surface applies catalog ops and undoes the run as one step`
- `design_apply refuses ops that leave the design invalid, such as a remote picture or a CSS fill`
- `an op given a page its element is not on is refused with the look-alike on that page`
- `addPage with duplicate returns the ids of the copies`
- `the elements guide lists the valid shape names`
- `common shape names resolve to library shapes`
- `an unknown shape name is refused with the valid names`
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
