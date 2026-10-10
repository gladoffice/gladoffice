<!-- SPDX-License-Identifier: Apache-2.0 -->

# Phase 9b AI panel preparation

Read-only source audit of commit `21627906`, following
[HANDOVER 4.9b](../HANDOVER.md#49b-in-app-ai-agent-panels-not-started) and
[the AI specification](ai.md). This plan does not authorize implementation before
the phase 6b browser gates. No implementation, tests, browser runs, server runs, or
builds were performed for this audit. Parent integration owns the TODO update when
phase 9b begins.

## Current facts

| Area                 | Existing source and useful API                                                                                                                                                                                                                                                                                               | Missing connection or constraint                                                                                                                                                                                                                                                                                      |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Editor contract      | [`EditorContext` / `EditorHandle`](../../packages/platform/src/types.ts): file, dirty/title callbacks, save/adoption/disposal, optional live language/theme/AI availability                                                                                                                                                  | No `agent` surface or request to open the agent with a selection/preset.                                                                                                                                                                                                                                              |
| Shell transport      | [`protocol.ts`](../../apps/web/src/protocol.ts), [`editor-runtime.ts`](../../apps/web/src/editor-runtime.ts), [`workspace.svelte.ts`](../../apps/web/src/lib/workspace.svelte.ts) already own per-tab message channels and direct editor handles                                                                             | Only AI availability crosses the channel; no tool discovery/execution/cancellation RPC.                                                                                                                                                                                                                               |
| Provider runtime     | [`ai-web/settings.ts`](../../packages/ai-web/src/settings.ts): `getConfiguration`, `setConfiguration`, `forgetConfiguration`, `onConfigurationChange`; [`client.ts`](../../packages/ai-web/src/client.ts): `complete(config, request, { signal, fetch })`                                                                    | Reuse the vault and direct-provider transport. Completion is currently non-streaming. Keys stay in the vault, never in editor RPC.                                                                                                                                                                                    |
| Agent loop           | [`AgentLoop`](../../packages/agent-core/src/loop.ts), [`AgentSkill`](../../packages/agent-core/src/skill.ts), [`ToolExecution` / `AgentTransport`](../../packages/agent-core/src/types.ts)                                                                                                                                   | Reuse turn limits, cancellation, tool validation, compaction and response verification. `buildContext` is synchronous; a remote surface must prepare context before `run`. Transport cancellation must finish with `onDone`.                                                                                          |
| Settings UI          | [`AiDialog.svelte`](../../apps/web/src/components/AiDialog.svelte) mounts [`ai-web/panel.ts`](../../packages/ai-web/src/panel.ts)                                                                                                                                                                                            | The current panel combines provider settings with plain chat; it does not execute editor tools. Preserve Remember/Forget behavior and storage warnings when separating these roles.                                                                                                                                   |
| Docs                 | [`createDocsSkill`](../../packages/docs-core/src/ai/docs-skill.ts), [`executeTool` / `AGENT_TOOLS`](../../packages/docs-core/src/ai/tools.ts); [`document-controller.svelte.ts`](../../apps/docs/src/renderer/document-controller.svelte.ts) exposes comments, notes, headers/footers, page setup and style/watermark access | Reuse injected editor/host operations. Extract remaining writer and run lifecycle from the React panel. Main ProseMirror JSON alone does not represent all external stores.                                                                                                                                           |
| Sheets               | [`createWorkbookSkill`](../../apps/sheets/src/renderer/ai/workbook-skill.ts), [`SheetsSkillDeps` / `WORKBOOK_TOOLS`](../../apps/sheets/src/renderer/ai/tools.ts), workbook DSL in `packages/xlsx-gateway`                                                                                                                    | Live dependencies and `proposeOperations` still reside in [`renderer/App.tsx`](../../apps/sheets/src/renderer/App.tsx). Preserve lazy reads, formula recalculation, permission gates, journal and undo behavior. Its `autoSaveCompletedAiRun` must not become panel behavior: the AI spec keeps saving a user action. |
| Compatibility Slides | [`createSlidesSkill` / `DeckAccess`](../../apps/slides/src/renderer/ai/slides-skill.ts), `packages/pptx-ops`, `packages/pipelines`; [`session-state.ts`](../../apps/slides/src/web/session-state.ts) has nestable history batches                                                                                            | The skill still calls `window.slidesApi`; inject the existing bridge operations. New Slides uses artboard, so it needs the design adapter rather than this compatibility skill.                                                                                                                                       |
| Design / new Slides  | [`artboard/mount.ts`](../../packages/artboard/src/mount.ts), [`editorStore.svelte.ts`](../../packages/artboard/src/store/editorStore.svelte.ts), [`CLI design.ts`](../../packages/cli/src/formats/design.ts): `describeDesign`, `designOpCatalog`, atomic `applyDesignOps`                                                   | Extract shared browser-safe ops instead of importing the CLI module, which imports Node APIs. The editor store is a singleton; retain current island ownership.                                                                                                                                                       |
| Code & Text          | [`mount.svelte.ts`](../../apps/code/src/mount.svelte.ts) has the CodeMirror view; [`CLI text.ts`](../../packages/cli/src/formats/text.ts) has atomic `applyTextOps` and `textOpCatalog`                                                                                                                                      | Share ops/catalog, retain browser encoding. The CLI decoder accepts UTF-8 only; the browser also supports UTF-16. Apply edits through CodeMirror history.                                                                                                                                                             |
| PDF                  | [`web/index.ts`](../../apps/pdf/src/web/index.ts), [`runDocumentOp.ts`](../../apps/pdf/src/app/document/runDocumentOp.ts), [`editorSession.ts`](../../apps/pdf/src/app/editor/editorSession.ts), document/history stores                                                                                                     | There is no current PDF AI skill or panel. Reuse document read/operation/history paths, not a second PDF engine. PDF-152–155 are new implementation tasks; `pdf` is absent from the AI spec's domain union.                                                                                                           |

Catalog reuse also means retaining CLI/MCP parity. The current reference builders
are [`commands/guide.ts`](../../packages/cli/src/commands/guide.ts) and
[`mcp/op-schemas.ts`](../../packages/cli/src/mcp/op-schemas.ts). Compare operation
names, schemas and fingerprints; account explicitly for MCP file arguments and
in-app selection arguments rather than pretending the wrapper APIs are identical.

Generation has one further extraction dependency:
[`templates/scripts/validate-core.mjs`](../../packages/templates/scripts/validate-core.mjs)
imports Node filesystem/path APIs. Share its pure validation rules and inject the
catalog before using it in a browser. Keep the existing
[`semantic.ts`](../../packages/artboard/src/export/semantic.ts) flow for structured
design plus PNG to HTML; Claude owns its editor integration.

## Proposed contract decisions

These are proposals, not existing interfaces or settled behavior.

1. Add an optional `EditorHandle.agent` and a cloneable capability manifest. Wrap
   it in one RPC client/server implementation used by islands and direct mounts.
   Every request carries a request ID and document/session generation. Serialize
   mutations; reject stale, disposed, foreign-document and newly forbidden calls.
   Abort must reach the executor, and a late result must never apply after disposal.
2. Preserve the useful `AgentSkill` contract: trusted domain prompt, dynamic tools,
   context, response verification, and `ToolExecution` fields including `mutated`,
   `summary` and display data. The spec's minimal `run` result drops those fields.
   Prepare asynchronous context before starting the synchronous loop. Freeze the
   send-time selection with a document revision; do not silently retarget it.
3. Define explicit begin/end/cancel run semantics and an asynchronous undo result.
   The current `undoGroup(id): void` cannot acknowledge iframe failures or explain
   how several calls form a run. Test both per-tool grouping and whole-run undo,
   including edits made by the user during or after a run. Avoid restoring a stale
   snapshot over later manual edits.
4. Include external stores in undo. Docs needs headers/footers, notes, sections,
   styles, watermarks and comments in addition to body content. Sheets needs its
   journal and both lazy/full-load history paths. Slides can reuse its history
   batches; artboard has `mapDocument`, gestures and immutable history. A generic
   body-only snapshot is insufficient.
5. Add a narrow editor-to-shell agent request for presets and captured selection
   queues. It must preserve Docs F7/Ask AI, Sheets selection actions and Slides
   queue behavior when their local React panels disappear. Keep user action,
   provider, document and edit-permission checks live at execution time.
6. Add PDF to the contract and specify its tools explicitly: PDF-152 panel,
   PDF-153 selection popover, PDF-154 presets, PDF-155 read/search, annotations and
   replies, text edits, page operations, forms, images, watermark and metadata.
   Do not mark this complete with a read-only summary tool.
7. Use only the configured provider after a user sends or invokes an explicit AI
   action. Abort on provider revocation; do not include unavailable hosted search,
   media generation or arbitrary URL-fetch tools merely because legacy catalogs
   advertise them. User-supplied images and local attachments remain supported.
   The agent must never trigger file saving.

## Proposed disjoint implementation tasks

Each coding owner gets an isolated worktree and its own tests. Agree the contract
before starting the editor adapters; source deletion follows working replacement
and parity tests.

| Owner/task                   | File boundary                                                                                                                                                                                                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Contract and RPC             | `packages/platform` agent types; `apps/web/src/protocol.ts`, `editor-runtime.ts`; new RPC helper/tests. Coordinate the small workspace hook with the shell owner.                                                                                |
| Shared agent runtime/panel   | New modules and Svelte panel under `packages/ai-web`; adapt `complete` to `AgentTransport`, preserve settings, add per-document sessions, attachments, stop/retry, tool results and run undo. Do not reimplement `AgentLoop`.                    |
| Docs adapter                 | New Docs agent adapter plus narrow controller/mount wiring; extract writer/queue/revision lifecycle from its React AI components; reuse `docs-core/ai`.                                                                                          |
| Sheets adapter               | Sheets skill/dependency extraction, controller registration and browser mount wiring; own its React AI removal and lazy/full-load tests. Do not change protected engine code.                                                                    |
| Compatibility Slides adapter | Inject skill host methods, connect existing history batches and mount handle; preserve generation/queue/QC capabilities that have local implementations.                                                                                         |
| Shared design/text catalogs  | Extract browser-safe ops, schemas and validation from CLI modules; update CLI imports and parity tests. Coordinate artboard/Code mounting hooks with Claude.                                                                                     |
| PDF adapter                  | New PDF catalog/skill and handle registration using existing PDF editor pipelines; cover PDF-152–155 with actual mutations and history.                                                                                                          |
| Provider cleanup             | Remove unused hosted catalogs/protocol exports after caller inventory. `search-settings.ts` still feeds `providers.ts`; `media-protocols.ts` is exported and tested. Delete exports/callers/tests coherently, not individual files in isolation. |

Claude retains `apps/web/src/components`, `App.svelte`, shell styles, and their
artboard/Code/new-Slides work. The minimal requested integration is a lazy docked
panel host beside the active editor, active-tab surface/session handoff, forwarding
editor preset requests, and cleanup on tab close. Keep the existing settings entry
and live language/theme/provider state. Request narrow artboard/Code ports for
describe/selection/apply/history; Codex supplies shared catalogs and runtime. New
translations require the mandated translation agent, not the coordinator.

## React deletion boundaries

- **Docs:** after replacement, delete `renderer/ai/AiPanel.tsx`,
  `renderer/ai/EditQueueCard.tsx`, `renderer/components/AiAskPopover.tsx`,
  `renderer/components/legacy-ai-surfaces.tsx` and
  `web-svelte/LegacyAiSurfaces.svelte`; remove the corresponding snippets from
  `BrowserDocs.svelte`. Delete React locale/icon/brand helpers only after their
  final imports vanish. Retain `docs-core/ai` operations and native queue state.
- **Sheets:** remove `renderer/ai/AiChatPanel.tsx`, `AiSelectionAsk.tsx` and their
  AI-only state/effects in `renderer/App.tsx` after the shared session takes over.
  Its React controller/Univer integration and unrelated floating panels remain.
- **Compatibility Slides:** remove `renderer/ai/AiPanel.tsx`, `EditQueueCard.tsx`
  and `renderer/components/AiAskPopover.tsx` after extracting their non-UI writer,
  queue, generation and QC responsibilities. Keep the compatibility React editor
  and pure skill/layout/QC modules.
- **PDF:** no legacy AI React deletion exists. Its React editor is outside this
  phase's AI replacement boundary.
- Shared React AI UI and `ai-web/legacy.ts` can disappear only after all legacy
  callers have migrated. Do not delete unrelated `@gladoffice/ui` consumers.

## Mock-provider acceptance to add

Use fake provider responses with the real agent loop and real editor operations;
keep existing provider/vault unit tests and `e2e/web/ai-visibility.spec.ts`. Runtime
browser acceptance belongs to the central 4174 preview, not the standalone vault
harness on 4197.

- `opening, configuring, switching and reading context make no provider request`
- `Send calls only the configured provider and applies advertised catalog tools`
- `Stop, Forget key, document replacement and disposal reject late mutations`
- `two tabs keep selections, conversations, tool requests and undo receipts isolated`
- `a stale or newly read-only selection cannot be edited by a queued tool`
- `each tool is undoable and whole-run undo preserves later manual edits`
- `Docs run undo restores body and external stores together`
- `Sheets run undo works in lazy and fully loaded workbooks without saving`
- `PDF tools reuse editor history and respect document permissions`
- `invalid tool arguments and invalid generated designs leave the document unchanged`
- `CLI, MCP and browser catalogs retain the same operation schemas`
- `AI runs never call save, Save As, download or auto-rename persistence`
- `provider keys never enter RPC, transcripts, errors or document exports`
- `unsupported hosted tools make no network request`

Also preserve selection queues, track changes, attachments, prompt presets,
language/theme switching and accessible focus when replacing each existing panel.

## External checks to keep in TODO

Owner-supplied paid keys are needed only for manual real-provider CORS checks:
Anthropic, OpenAI and Gemini, covering an explicit send, tool-call response and
cancellation. Test a user-controlled custom endpoint separately. Record browser,
model and outcome without keys or private document content. Mock acceptance and
catalog/interface work do not depend on paid keys. No external check was run by
this audit.

## Trusted PDF preset dictionaries

The shared package exposes a local-only PDF preset loader. It normalizes the
language through the supported language registry before loading a bundled
translation. Stable IDs and selection requirements come from code, never from a
translation or document. Loading a preset makes no provider request and changes
no composer state. Acceptance: all 21 languages retain the same nine IDs and
four selection-only actions; unknown language/path input falls back to English.
