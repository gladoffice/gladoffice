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

## Dock parity contract (2026-10-10)

The shell dock replaces the old panels through the same launch path PDF uses.

**Launch requests** (`AgentLaunchRequest`) carry an optional `instruction`: text
the user typed in an editor's Ask AI popover, trimmed, 1 to 4,096 characters.
Intents:

- `compose` opens the dock, captures the selection into the composer and fills
  the draft with either a trusted preset's prompt (`presetId`) or the typed
  `instruction`, never both. It never sends.
- `send-preset` sends a trusted preset's prompt (`presetId` required).
- `send` sends the typed `instruction` with the captured selection (Ask AI →
  Send now, Sheets selection Ask). It takes no preset.

Each send goes through the tab's agent session, the same run, tool and receipt
path as a typed prompt, so every edit is undoable from the dock. An editor only
attaches `selectionId` when the user actually has a range selected; whole-document
actions carry none.

**Trusted presets.** Preset identities, scope and parameters come from code;
labels and prompts come only from bundled dictionaries in the live UI language.
The prompts are the ones the old panels sent:

- Docs (`@gladoffice/docs-core/ai/agent-presets`, prompts from the Docs
  dictionaries): `docs.summarize`, `docs.polish`, `docs.polish-selection`,
  `docs.tidy`, `docs.proofread`, `docs.proofread-selection`, `docs.comments`,
  `docs.revisions`, `docs.translate:<code>`, `docs.translate-selection:<code>`,
  `docs.translate-replace:<code>` and `docs.synonyms`, where `<code>` is one of the
  Docs translate languages.
- Sheets (`@gladoffice/ai-web/agent-panel-sheets-presets`, the Sheets prompts copied
  verbatim with their existing translations): `sheets.check`, `sheets.analyze`
  and `sheets.translate:<language>`, where `<language>` is one of the Review →
  Translate targets.

A `-selection`, `-replace` or `synonyms` preset requires a captured selection.
`docs.translate-replace` and `docs.synonyms` embed the selected text, as before:
the launcher substitutes `{text}` with the captured selection summary returned by
the editor's own inspection, after the trusted prompt is resolved. Unknown IDs and
languages are refused. The dock lists the parameter-free whole-document presets as
composer chips for Docs and Sheets.

**Reply tools.** The dock offers Copy on each answer, and Continue after the last
run stopped at its turn limit or at the provider's output limit (the generic
continue instruction, shown as "Continue"). Citation links in answers,
`[label](docnav://block/N)` for Docs and `[label](sheetnav://Sheet!A1)` for Sheets,
render as buttons; every other part of an answer stays plain text. Clicking one
sends a fire-and-forget `agent-navigate` (`sessionId`, `href`) to the tab's editor,
which validates its own scheme and selects the block or range.

**Track AI edits as revisions.** Docs reports `agent-track` state (`track`,
`forced`) on its tab channel; the dock shows the toggle for an editor that reports
it. Its default follows the document's Track Changes mode. A user choice is an
override for that tab (`agent-track-set`, `track: boolean | null`), and a document
that forces tracking cannot be switched off.

**Editor entry points.** Docs Home Summarize/Polish/Tidy, Review Editor, AI
comment review, AI revision review and Translate, the context menu Translate and
Synonyms, the AI sidebar buttons (Home, View, `toggle-ai`) and the native Svelte
Ask AI popover all launch into the dock. Sheets ribbon AI assistant, Check,
Analyze, Review Translate and the selection Ask popover do too. The Ask AI popovers
render only while a provider is configured.

Acceptance:

- `compose carries a typed instruction into the draft without a provider request`
- `send launches the typed instruction once with the captured selection`
- `instruction and preset cannot be combined and oversize instructions are refused`
- `selection-text presets substitute the captured selection after inspection`
- `Docs presets load the old prompts in every language and refuse unknown languages`
- `Sheets presets keep the old prompts in every language`
- `host RPC accepts instruction launches and rejects unknown fields`
- `Docs launches omit the selection when nothing is selected`
- `Docs ribbon, review and context menu AI actions launch trusted presets`
- `Docs Ask AI popover sends now or queues and stays hidden without a provider`
- `Sheets AI ribbon actions and the selection Ask launch into the dock`
- `the dock copies a reply and continues a truncated run`
- `citation links navigate the editor and never render other markup`
- `the dock track toggle follows the document and overrides it per tab`

## Replacement status against the shell agent dock (2026-10-10)

The shell dock (`apps/web/src/components/AgentDock.svelte`) is connected for Docs
and Sheets, but it does not yet replace every entry point of the old per-editor
React panels. A compose launch carries only a captured selection; presets are
resolved by the dock for PDF only, so a Docs or Sheets prompt cannot reach it. The
old surfaces therefore stay until each gap below has a dock path. Old feature →
dock path, or **gap**:

| Old entry point (Docs)                                                                   | Dock path                                                                     |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| AI sidebar toggle (Home ribbon AI button, View tab, View menu `toggle-ai`)               | Header toggle and palette entry open the dock; the Docs buttons do not.       |
| Chat, Stop, New chat                                                                     | Composer, Stop, New chat                                                      |
| Attachments (images, files)                                                              | Attach and paste (Office, PDF, OCR)                                           |
| Document writer progress, partial Keep/Discard                                           | Writer status with Keep/Discard (`AiWriterStatus.svelte`)                     |
| Batch edit queue card                                                                    | Dock queue (edit, send, clear)                                                |
| Ask AI popover: Add to queue                                                             | Native Svelte popover (`AiAskPopover.svelte`) feeds the dock queue            |
| Undo of AI edits                                                                         | Per-change and whole-run receipt Undo                                         |
| Regenerate last answer                                                                   | Use last prompt (resend is manual)                                            |
| Home ribbon Summarize, Polish, Tidy                                                      | Trusted Docs presets `docs.summarize`, `docs.polish(-selection)`, `docs.tidy` |
| Review: Editor rewrite (F7 proofread), AI comment review, AI revision review             | `docs.proofread(-selection)`, `docs.comments`, `docs.revisions`               |
| Review and context menu Translate; context menu Synonyms                                 | `docs.translate*:<code>`, `docs.synonyms` (selection filled by launcher)      |
| Ask AI popover: Send now                                                                 | `send` launch carries the typed instruction and the selection                 |
| Track AI edits as revisions toggle in the panel                                          | Partial: the dock follows the document's Track Changes mode                   |
| Continue after a truncated answer; copy reply; links in replies that jump to a paragraph | **gap**                                                                       |

| Old entry point (Sheets)                                         | Dock path                                                       |
| ---------------------------------------------------------------- | --------------------------------------------------------------- |
| AI assistant ribbon toggle                                       | Header toggle and palette entry; the ribbon button does not.    |
| Chat, Stop, New chat, attachments, undo                          | Dock composer, Stop, New chat, Attach, receipt Undo             |
| Ribbon Check and Analyze; Review Translate (`ai-run:<language>`) | `sheets.check`, `sheets.analyze`, `sheets.translate:<language>` |
| Selection Ask popover (`AiSelectionAsk`)                         | `send` launch with the typed instruction and selected range     |
| Citation links that select the cited range                       | **gap**                                                         |

Retiring the React panels needs, at minimum: trusted Docs and Sheets preset
registries resolved by the dock (including selection-derived Translate and
Synonyms prompts), each editor button routed through its mount's `launch`, a
native Svelte Ask AI popover that queues edits, and a decision on reply links and
Continue. Until then `AiPanel.tsx`, `EditQueueCard.tsx`, `AiAskPopover.tsx`,
`legacy-ai-surfaces.tsx`, `LegacyAiSurfaces.svelte`, the React locale provider and
Sheets `AiChatPanel.tsx`/`AiSelectionAsk.tsx` stay. Sheets now draws its own copy
of the mark glyph instead of importing `apps/docs/src/web/GladOfficeMark.tsx`, which
the Docs panel and compatibility Slides still use.
