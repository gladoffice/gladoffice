<!-- SPDX-License-Identifier: Apache-2.0 -->

# Copy prompt: the AI panel hands a prompt to the user's own AI tool

Some AI subscriptions forbid third-party products from driving them (Claude Code's and
Google Antigravity's personal sign-in, [ai-acp.md](ai-acp.md), Agents). The user may
still paste a prompt by hand into their own AI tool (the _harness_) that already has the
GladOffice MCP server connected ([agent-connector.md](agent-connector.md)); the harness
then reads and edits the open document through the live tools
([browser-bridge.md](browser-bridge.md)). This provider builds that prompt (owner
decisions, 2026-11-23, Alpha).

Related: [ai.md](ai.md) (the in-app agent and its settings),
[ai-session-runtime.md](ai-session-runtime.md) (the session contract the panel reads),
[ai-acp.md](ai-acp.md) (the other provider without an endpoint, whose rules this reuses).

## Decisions

1. **A provider.** Settings › AI offers "Copy the prompt to my own AI tool (connected to
   GladOffice through MCP)" (`provider: 'prompt'`). Use these settings configures it like
   any provider, so the AI controls appear; the rule that every AI control hides until a
   provider is configured stays. No other switch. The configuration is
   `{ provider: 'prompt', apiKey: '', model: '', remember }`; model, key, Thinking,
   pictures and Test connection hide. The mobile app does not offer it (nothing on a
   phone connects to its live tools).
2. **Every send copies.** With this provider nothing sends an AI request and nothing
   starts a local agent. The session (`createPromptSession`,
   `packages/ai-web/src/copy-prompt.ts`) is the third kind of `AgentSession` beside the
   provider one and the ACP one; `apps/web/src/workspace-agent.ts` creates it when the
   provider is `prompt`. Its `send()` builds the prompt, starts the clipboard write at
   once, in the click's user activation (the shared `copyText`,
   `@gladoffice/platform/error-report`), and publishes the prompt on its snapshot
   (`prompt: { id, text, copied }`). The panel shows it in a modal dialog
   (`CopyPromptDialog.svelte`, on the shared `modal()` of `@gladoffice/ui/modal`):
   - a text area with the whole prompt (editable and selectable) and **Copy again**, which
     copies what the text area holds;
   - "Prompt copied. Paste it into your AI tool that is connected to the GladOffice MCP
     server and run it." and "This window closes in N s", counting down from 5;
   - the countdown stops for good once the user touches the dialog: moves the pointer
     over it, presses a pointer or a key in it (which is how the user focuses or selects
     in the text area). The browser's own events do not count: a move event without
     movement (Chromium sends one when the dialog opens under a still pointer) and the
     text area's focus and select events (its first focus, its value set). **Close** and
     Esc close it;
   - when the clipboard write fails the dialog says so instead ("The prompt could not be
     copied…"), shows no countdown and stays open.
     The run finishes at once (`outcome: 'finished'`, no changes, no runs to undo): the
     transcript keeps the user's message; the harness's edits are runs of its bridge
     session, undone with the editor's Undo, as for ACP.
3. **The prompt** is short and in English (it is for the model). In order:
   - that the user works in GladOffice and asks this, in the harness, through the
     GladOffice MCP server;
   - the target: the tab (its workspace tab id, the id the live tools take as `tabId`,
     its kind and its title) and, when the request carries one, the captured selection
     as its `selectionId` (`live_tab_inspect` and `live_tab_execute` take it and show
     what it covers: element ids, a text range, cells or a page);
   - how: `live_status`, then `live_connect` with the app (`web`, or `desktop` in the
     desktop app), then `live_tab_inspect` on that tab to read it and `live_tab_execute`
     to change it (each change an undoable edit in the open tab); never the file on disk;
   - the fallback: when `live_status` lists no app or `live_connect` fails, tell the user
     to set up the connector (`npx gladoffice setup`, https://gladoffice.com/connector)
     and to keep the GladOffice tab open, then stop;
   - the user's standing instructions for this editor (`instructionsPrompt`), when any,
     and the chosen style (`agentStyleLine`), when one;
   - last, the request: the user's text, or the editor action's preset text, or an
     annotated page's comment and marks.
     No document content: the prompt never holds the document text or the selection's
     summary (the tool reads them). A preset that quotes the selection (`selectionText`,
     Docs Synonyms and Translate in the context menu) gets `[the selected text]` in place
     of the quote with this provider (`agent-panel-launch.ts`). Pictures (an annotated
     page's) are left out; the harness renders the page itself.
4. **Hidden.** What cannot work by a pasted prompt hides, with the classes ACP already
   uses: the shell's `ai` message carries `direct: false` for `acp` and `prompt`
   (`noEndpoint`, `packages/ai-web/src/settings.ts`), so `.gladoffice-ai-direct` hides.
   Generating pictures, sound or video with a provider model and real-time features
   (completion as you type, live suggestions) would hide the same way; GladOffice has
   none today (searched 2026-11-23).
5. **One module.** The prompt builder, the countdown and the session are
   `packages/ai-web/src/copy-prompt.ts`; the dialog is
   `packages/ai-web/src/CopyPromptDialog.svelte`, shown by `AgentPanel.svelte`. Editors
   change nothing: every editor control reaches the provider through the dock's session
   (`AgentHostPort.requestAgent` → the dock → `session.send`).

## AI entry points (2026-11-23)

Every control that asks a provider, and what it does with this provider.

| Entry point                                                                                      | Where                                                                                                                                                                                              | With `prompt`                                         |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Dock: Send (button, Enter), Retry, Continue                                                      | `packages/ai-web/src/agent-panel.ts:572` (`send`), `:731`, `:753`                                                                                                                                  | copy prompt                                           |
| Dock: suggested prompts and editor launches that send (`send-preset`, `send`)                    | `packages/ai-web/src/agent-panel.ts:549` (`sendPreset`), `agent-panel-launch.ts:206`                                                                                                               | copy prompt                                           |
| Dock: Docs selection queue, send all                                                             | `packages/ai-web/src/agent-panel.ts:649` (`sendEditQueue`)                                                                                                                                         | copy prompt (the batch's `selectionId`)               |
| Docs: AI button (compose), Editor and Translate (ribbon presets), Proofread, Ask popover         | `apps/docs/src/renderer/document-ribbon-actions.svelte.ts:141`, `:265`; `document-lifecycle.svelte.ts:154`; `document-styles-agent.svelte.ts:185`; all through `ai/mount-controller.svelte.ts:227` | copy prompt (compose fills the composer; Send copies) |
| Docs: context menu Synonyms and Translate                                                        | `apps/docs/src/renderer/context-menu-model.ts:323`                                                                                                                                                 | copy prompt, `[the selected text]` for the quote      |
| Sheets: AI ribbon actions and presets                                                            | `apps/sheets/src/renderer/ai/shared-agent-binding.ts:135`                                                                                                                                          | copy prompt                                           |
| PDF: AI actions and presets                                                                      | `apps/pdf/src/app/ai/presets.ts:142`                                                                                                                                                               | copy prompt                                           |
| Music: AI button                                                                                 | `apps/music/src/mount.svelte.ts:284`                                                                                                                                                               | copy prompt (compose)                                 |
| Design, Slides, Website & App, Video: Annotate for AI                                            | `packages/artboard/src/mount.ts:505`                                                                                                                                                               | copy prompt (comment and marks; pictures left out)    |
| Every other editor with an agent surface (Picture, SVG Vector, Audio, Code & Text, viewers)      | the dock button in the shell (`apps/web/src/components/AgentDock.svelte`)                                                                                                                          | copy prompt                                           |
| Slides: Check spelling, Translate slide                                                          | `packages/artboard/src/components/toolbar/SlideReview.svelte:48` → `island.ts:144` (`askAi`)                                                                                                       | hidden (`.gladoffice-ai-direct`)                      |
| Website & App export: Generate semantic code                                                     | `packages/artboard/src/components/dialogs/ExportHtmlOptions.svelte:53` → `island.ts:144`                                                                                                           | hidden (`.gladoffice-ai-direct`)                      |
| Editor tools' decisions inside a run (`decide`)                                                  | `packages/artboard/src/agent/surface.ts:117`                                                                                                                                                       | answer nothing, as without a provider (no control)    |
| Docs AI writer (streamed writing inside a provider run)                                          | `apps/web/src/agent-writer-host.ts:71`                                                                                                                                                             | not created (no control)                              |
| Composer attachments                                                                             | `packages/ai-web/src/AgentComposer.svelte`                                                                                                                                                         | hidden (no attachment registry, as for ACP)           |
| Settings: Test connection                                                                        | `packages/ai-web/src/panel.ts` (`test`)                                                                                                                                                            | hidden                                                |
| Picture, sound or video generation by a provider model; completion as you type, live suggestions | none                                                                                                                                                                                               | would hide                                            |

Check spelling, Translate slide and Generate semantic code take the provider's reply
inside the app (a slide's paragraphs, a code file), so they hide as for a local agent; the
same requests typed in the dock copy a prompt.

## Acceptance (test names)

Unit (`packages/ai-web/tests/copy-prompt.test.ts`):

- `the prompt names the tab id, kind and title and how to use the live tools`
- `the prompt carries the selection id and never the document or the selection text`
- `the prompt ends with the user's text, after standing instructions and the style`
- `the prompt says how to connect when the live connection is missing`
- `the countdown ticks from five, closes at zero and stops for good`
- `prompt session copies on send, publishes the prompt and finishes without a run`
- `prompt session reports a failed copy`
- `a quoted selection becomes a placeholder with the prompt provider`
  (`packages/ai-web/tests/agent-panel-launch.test.ts`)

Settings (`packages/ai-web/tests/copy-prompt-settings.test.ts`):

- `the copy prompt provider hides model, key and Test and saves without a key`
- `the copy prompt provider counts as configured and has no endpoint`

Dialog (`packages/ai-web/tests/copy-prompt-dialog.test.ts`, jsdom):

- `the dialog shows the prompt and counts down, and pointer or key stop it`
- `a failed copy says so and never counts down`
- `copy again copies the edited prompt`

Shell (`apps/web/tests/ai-gate.test.ts`):

- `a local agent hides the controls that call a provider directly` (now also `prompt`)
- `the dock copies prompts when copy prompt is the provider` (`workspace-agent-acp.test.ts`)

E2E (`e2e/web/ai-copy-prompt.spec.ts`, Chromium):

- `copy prompt: an AI action copies the prompt and the dialog closes itself`
- `copy prompt: touching the dialog stops its countdown`
