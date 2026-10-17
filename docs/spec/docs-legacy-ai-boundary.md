<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs and Sheets AI: retired React panels and the dock parity contract

The temporary Docs AI boundary (`LegacyAiSurfaces`, the React `AiPanel`,
`EditQueueCard` and `AiAskPopover`) and the Sheets React `AiChatPanel` with its
private agent loop were retired on 2026-10-10. Every entry point now reaches the
shell's shared agent dock (`apps/web/src/components/AgentDock.svelte`) through the
contract below; the table at the end maps each old feature to its dock path. The
boundary's former acceptance names went with the deleted code; the dock suites
named below replace them.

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

Each send goes through the tab's agent session, the same run and tool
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

Acceptance (ai-web, web, docs-core, Docs and Sheets unit suites, and
`e2e/web/agent-dock.spec.ts`):

- `compose carries a typed instruction into the draft without a provider request`
- `send launches the typed instruction once with the captured selection`
- `instruction and preset cannot be combined and oversize instructions are refused`
- `selection-text presets substitute the captured selection after inspection`
- `Docs presets load the old prompts in every language and refuse unknown languages`
- `Sheets presets keep the old prompts in every language`
- `host RPC accepts instruction launches and rejects unknown fields`
- `Docs launches omit the selection when nothing is selected`
- `Docs ribbon, review and context menu AI actions launch trusted presets`
- `Docs Ask AI Send now sends the typed instruction with the selection through the dock`
  (the native popover keeps the React suite's assertions in `ai-ask-popover-ui.test.ts`)
- `Sheets AI ribbon actions and the selection Ask launch into the dock`
- `the dock copies a reply and continues a truncated run`
- `citation links navigate the editor and never render other markup`
- `the dock track toggle follows the document and overrides it per tab`

## Replacement status (complete, 2026-10-10)

Old feature → dock path. No gap remains.

| Old entry point (Docs)                                                                   | Dock path                                                                     |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| AI sidebar toggle (Home ribbon AI button, View tab, View menu `toggle-ai`)               | Opens the dock with the selection (compose launch)                            |
| Chat, Stop, New chat                                                                     | Composer, Stop, New chat                                                      |
| Attachments (images, files)                                                              | Attach and paste (Office, PDF, OCR)                                           |
| Document writer progress, partial Keep/Discard                                           | Writer status with Keep/Discard (`AiWriterStatus.svelte`)                     |
| Batch edit queue card                                                                    | Dock queue (edit, send, clear)                                                |
| Ask AI popover: Add to queue                                                             | Native Svelte popover (`AiAskPopover.svelte`) feeds the dock queue            |
| Undo of AI edits                                                                         | Undo run (one undo group per run)                                             |
| Regenerate last answer                                                                   | Use last prompt (resend is manual)                                            |
| Home ribbon Summarize, Polish, Tidy                                                      | Trusted Docs presets `docs.summarize`, `docs.polish(-selection)`, `docs.tidy` |
| Review: Editor rewrite (F7 proofread), AI comment review, AI revision review             | `docs.proofread(-selection)`, `docs.comments`, `docs.revisions`               |
| Review and context menu Translate; context menu Synonyms                                 | `docs.translate*:<code>`, `docs.synonyms` (selection filled by launcher)      |
| Ask AI popover: Send now                                                                 | `send` launch carries the typed instruction and the selection                 |
| Track AI edits as revisions toggle in the panel                                          | Dock toggle: follows Track Changes by default, per-tab override               |
| Continue after a truncated answer; copy reply; links in replies that jump to a paragraph | Continue, Copy reply and `docnav://` citation buttons in the dock             |

| Old entry point (Sheets)                                         | Dock path                                                       |
| ---------------------------------------------------------------- | --------------------------------------------------------------- |
| AI assistant ribbon toggle                                       | Opens the dock with the selection (compose launch)              |
| Chat, Stop, New chat, attachments, undo                          | Dock composer, Stop, New chat, Attach, Undo run                 |
| Ribbon Check and Analyze; Review Translate (`ai-run:<language>`) | `sheets.check`, `sheets.analyze`, `sheets.translate:<language>` |
| Selection Ask popover (`AiSelectionAsk`)                         | `send` launch with the typed instruction and selected range     |
| Merge attached workbooks (`merge_attached_workbooks`)            | Same tool on the dock path; undone with its run                 |
| Citation links that select the cited range                       | `sheetnav://` citation buttons in the dock select the range     |

Deliberate differences: the dock keeps an unsent draft and attachments on New
chat; "Regenerate" is Use last prompt; model switching lives in AI settings (the
dock footer link); AI runs never save on their own or auto-rename a workbook (the old
Sheets loop's post-run auto-save and rename are gone; a run saves only through the
workspace control's save tools);
the old Sheets offline regex planner is gone (it ran only when no provider was
configured, and the panel was hidden then). Of the old panel's private skills,
reading attachments is the dock's `read_attachment`, and merging attached
workbooks is the Sheets dock tool `merge_attached_workbooks` (`sheets-agent.md`). Web search
and image generation were never available in the web build (the browser services
mark them unsupported) and the hosted service behind them is retired by owner
decision, so they stay out.
The Sheets selection Ask popover stays React (`AiSelectionAsk.tsx`) inside the
React controller, sending through the dock; Sheets i18n keys used only by the old
chat UI remain in the dictionaries until a dictionary cleanup.
