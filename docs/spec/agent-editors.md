<!-- SPDX-License-Identifier: Apache-2.0 -->

# Agent surfaces for Code & Text, Design and the new Slides

Phase 9b item C3. Code & Text (`apps/code`) and the artboard editor (Design, Web &
App and the new Slides, `packages/artboard`) expose the shared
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
  self-hosted font manifest and the shape library; `asset:` images are not
  available in a document and are reported.
- In-app tools that share an MCP name (`text_read`, `text_apply`, `design_read`,
  `design_apply`, `design_check`) expose the same `ops` schema the MCP server
  derives from the same catalog. The MCP tools take a `file` path; the in-app tools
  act on the mounted document and its captured selection instead. MCP-only:
  `design_create` (writes a new file). In-app only, because they need the live
  editor or are generation tools: `write_design`, `restyle_design`, `add_slide`,
  `set_slide_notes`.

## Lifecycle

`packages/platform/src/agent-ledger.ts` implements the per-mount ledger shared by
both editors, following the Sheets surface: session-bound requests, captured
contexts and selections bound to their stamp, one active run, provider access
generations, idempotent operation IDs (a changed retry rejects), serialized
mutations, cancellation that keeps already committed receipts, idempotent undo
requests and disposal. Editors supply only a host: stamp, permissions, selection,
bounded context, tool catalog, tool execution with a commit callback, and undo.

## Code & Text

- Stamp: the mount's session, source generation 1, a revision counter advanced by
  every document change (a listener appended at runtime; the component is unchanged).
- Context: file name, encoding, line ending, line count, the first lines numbered
  (bounded) and the captured selection (line range and bounded text).
- `text_read {from?, count?}` pages numbered lines, at most 400 lines or 24,000
  characters per call, and says where the next page starts.
- `text_apply {ops}` validates the whole batch with the shared `applyTextOps`, then
  installs one CodeMirror transaction (common prefix and suffix trimmed) isolated in
  the editor history, so Ctrl/Cmd+Z undoes it too. Encoding, BOM and line endings
  stay with the mount's save path.
- Undo is selective: each receipt keeps its change set and inverse. Undo maps the
  inverse over every later change; a later change outside the AI's edit survives,
  and one that touches the edited range makes the whole request `conflict` with no
  change.

## Design and the new Slides

- Stamp: revision follows the editor's history (`past` identity) and Slide Master
  view, so derived measurements without history (text auto-height) do not stale a
  run. Edits are refused in Slide Master view.
- Context: name, kind, size, page count, current page and the selected elements.
  `design_read {page?}` returns `describeDesign` (bounded; a large document asks for
  a page); decks add each slide's layout, notes and hidden state and the layout list.
- `design_apply {ops}` runs the shared ops atomically on an immer draft of the
  current document and installs the result with one `mapDocument` (one undo step).
- `write_design {document}` ("Describe a design"): pages of elements built with the
  editor factory (missing fields take the editor defaults, images become
  placeholders), checked with the shared validator. Schema errors reject the call
  with their messages; layout heuristics are reported as warnings. A valid design
  replaces the current pages in one undo step.
- `restyle_design {palette, mode?, font?}` ("Restyle") maps the design onto a
  palette with the Recolor panel's mapping (and contrast repair for whole mode) and
  optionally sets one self-hosted font family. "Fill content" is `fillFields`.
- Decks only: `add_slide {layout?, after?}` adds a slide from a layout,
  `set_slide_notes {page, text}` writes speaker notes.
- Undo is tail-only: a run (or its newest receipt) is undone with the editor's own
  undo while the history still ends with that run's steps; otherwise `conflict`.

## Acceptance

- `the MCP server lists the same tools as the in-app catalog`
- `text surface pages reads and captures the selection`
- `text surface applies ops as one undoable CodeMirror transaction`
- `text surface rejects an invalid batch without changing the document`
- `text surface undo keeps later manual edits and conflicts on overlap`
- `text surface keeps UTF-16 encoding through an agent edit`
- `design surface applies catalog ops as one undo step and undoes the run`
- `AI design generation produces a schema-valid document`
- `generated design is schema-valid or rejected with a message`
- `design surface restyles and fills content`
- `whole-run undo conflicts after a later manual edit`
- `slides surface adds a slide from a layout and writes notes`
- `design surface refuses edits in Slide Master view and stale stamps`
- `agent surfaces keep sessions apart and reject stale generations`
- Browser (`e2e/web/agent-editors.spec.ts`, mocked provider): Code edit and run
  undo; Design describe, restyle and fill with undo; new Slides text edit and undo;
  two tabs keep separate sessions.
