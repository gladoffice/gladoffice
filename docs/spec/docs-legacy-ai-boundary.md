<!-- SPDX-License-Identifier: Apache-2.0 -->

# Temporary Docs AI boundary

Phase 6b uses native Svelte editor chrome and a host-injected document controller.
The existing React AI panel and selection popover remain behind a small Svelte
boundary until their phase 9b replacement, following the phased Sheets approach.
This boundary introduces no AI prompts, tools, transport or provider behavior.

`LegacyAiSurfaces` receives a structural subset of the document controller, the
live language, an explicit `aiAvailable` gate and a `panel` or `ask` mode. Each
surface receives the same props and callbacks as the existing App composition.
Blank documents keep their numbering fallback, queue capacity uses the existing
limit, and comments, notes, page setup, header/footer and document extras retain
their existing access objects. Settings, presets, queue entries and file paths
update without rebuilding the panel.

The AI panel remains mounted while collapsed so its draft, transcript and active
run survive. A changed `aiPanelKey` or editor owner remounts the surface; changing
language or save path does not. A controlled provider uses the existing React
locale context; the boundary sets the module translator before rendering. It does
not add language listeners or replace the host API.

No AI surface is mounted without a configured provider and an open document.
Revoking availability, destroying the editor, or disposing the Svelte owner
unmounts the React surface and releases its existing effects and listeners.
Late updates to a disposed boundary are ignored.

The temporary React AI code still uses its existing iframe-local `window.desktop`
and project API. The editor entrypoint binds these APIs in that iframe before
mounting; this boundary never installs globals, and refuses a target from another
document. The native controller and editor chrome continue to receive their host
explicitly. Delete the boundary and controlled compatibility provider when phase
9b replaces the AI surfaces; do not grow new editor chrome inside it.

## Acceptance criteria

- `AI surfaces stay absent until availability and an open document are present`
- `all 21 live languages preserve the real AI composer draft and focused element`
- `collapsing and expanding preserves the real AI composer state`
- `save paths and provider settings refresh without remounting the conversation`
- `a stable reactive controller updates AI props without replacing its identity`
- `a changed key remounts the real AI surface`
- `a changed editor remounts the real AI surface`
- `panel props preserve every existing action access object and blank numbering fallback`
- `ask props preserve queue capacity and all selection actions`
- `disposing panel releases its React effects and editor listeners`
- `disposing ask releases its React effects and editor listeners`
- `editor destruction unmounts the AI surface and disposed boundaries ignore late updates`
- `the legacy boundary refuses another document and never overwrites its host API`

Tests use local mocked host/provider services only. Existing AI user-behavior
tests remain authoritative for prompts, queued edits, rollback and tool execution.

## Replacement status against the shell agent dock (2026-10-10)

The shell dock (`apps/web/src/components/AgentDock.svelte`) is connected for Docs
and Sheets, but it does not yet replace every entry point of the old per-editor
React panels. A compose launch carries only a captured selection; presets are
resolved by the dock for PDF only, so a Docs or Sheets prompt cannot reach it. The
old surfaces therefore stay until each gap below has a dock path. Old feature →
dock path, or **gap**:

| Old entry point (Docs)                                                                   | Dock path                                                               |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| AI sidebar toggle (Home ribbon AI button, View tab, View menu `toggle-ai`)               | Header toggle and palette entry open the dock; the Docs buttons do not. |
| Chat, Stop, New chat                                                                     | Composer, Stop, New chat                                                |
| Attachments (images, files)                                                              | Attach and paste (Office, PDF, OCR)                                     |
| Document writer progress, partial Keep/Discard                                           | Writer status with Keep/Discard (`AiWriterStatus.svelte`)               |
| Batch edit queue card                                                                    | Dock queue (edit, send, clear)                                          |
| Ask AI popover: Add to queue                                                             | Still the producer of the dock queue; no native Svelte popover yet      |
| Undo of AI edits                                                                         | Per-change and whole-run receipt Undo                                   |
| Regenerate last answer                                                                   | Use last prompt (resend is manual)                                      |
| Home ribbon Summarize, Polish, Tidy                                                      | **gap**: one-click preset prompt                                        |
| Review: Editor rewrite (F7 proofread), AI comment review, AI revision review             | **gap**: one-click preset prompt                                        |
| Review and context menu Translate; context menu Synonyms                                 | **gap**: preset prompt built from the selection and language            |
| Ask AI popover: Send now                                                                 | **gap**: the instruction is not carried by a compose launch             |
| Track AI edits as revisions toggle in the panel                                          | Partial: the dock follows the document's Track Changes mode             |
| Continue after a truncated answer; copy reply; links in replies that jump to a paragraph | **gap**                                                                 |

| Old entry point (Sheets)                                         | Dock path                                                    |
| ---------------------------------------------------------------- | ------------------------------------------------------------ |
| AI assistant ribbon toggle                                       | Header toggle and palette entry; the ribbon button does not. |
| Chat, Stop, New chat, attachments, undo                          | Dock composer, Stop, New chat, Attach, receipt Undo          |
| Ribbon Check and Analyze; Review Translate (`ai-run:<language>`) | **gap**: one-click preset prompt                             |
| Selection Ask popover (`AiSelectionAsk`)                         | **gap**: the instruction is not carried by a compose launch  |
| Citation links that select the cited range                       | **gap**                                                      |

Retiring the React panels needs, at minimum: trusted Docs and Sheets preset
registries resolved by the dock (including selection-derived Translate and
Synonyms prompts), each editor button routed through its mount's `launch`, a
native Svelte Ask AI popover that queues edits, and a decision on reply links and
Continue. Until then `AiPanel.tsx`, `EditQueueCard.tsx`, `AiAskPopover.tsx`,
`legacy-ai-surfaces.tsx`, `LegacyAiSurfaces.svelte`, the React locale provider and
Sheets `AiChatPanel.tsx`/`AiSelectionAsk.tsx` stay. Sheets now draws its own copy
of the mark glyph instead of importing `apps/docs/src/web/GladOfficeMark.tsx`, which
the Docs panel and compatibility Slides still use.
