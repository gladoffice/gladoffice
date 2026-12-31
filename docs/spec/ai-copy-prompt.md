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

1. **A provider.** Settings › AI offers "Copy the prompt to my AI tool (via MCP)"
   (`provider: 'prompt'`; the shorter label is an owner decision, 2026-12-09). Use these settings configures it like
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
   - in the shell conversation (Home, a tab without an agent surface; shell.md, Agent dock),
     no document: where the user is, and the live workspace tools (`live_find_control`,
     `live_show_control`, `live_tabs_list`…) in place of the target and the how below;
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
4. **Hidden.** What cannot work by a pasted prompt hides. The shell's `ai` message
   carries `direct: false` for `acp` and `prompt` (`noEndpoint`,
   `packages/ai-web/src/settings.ts`); with `acp` the editor frame then hides
   `.gladoffice-ai-direct`, with `prompt` those controls copy a prompt instead (5).
   Generating pictures with a provider model hides too ([generated-pictures.md](generated-pictures.md));
   generated sound or video and real-time features (completion as you type, live
   suggestions) would hide the same way; GladOffice has none of those today. Only Test connection and composer attachments hide
   with this provider (owner, 2026-11-23): there is nothing to test, and a web page never
   learns where a picked file is on disk (a `File` has a name and bytes, no path, in the
   browser and in the desktop app's web view alike), so the prompt could only name a file
   the AI tool cannot find; the prompt holds no file content either (3). The user types
   the file's path in the message instead.
5. **Direct controls copy a prompt too** (owner, 2026-11-23). The artboard's controls
   that call a provider themselves (Slides Check spelling and Translate slide, Website &
   App Generate semantic code) stay shown with this provider and send an action-specific
   request through the dock instead, so the same session builds, copies and shows the
   prompt. The flag: the shell's `ai` message and the mount carry `prompt: true`
   (`aiPrompt`) when the provider is `prompt`, and the editor frame sets
   `data-gladoffice-ai-direct="prompt"` on its root (`setAiDirect`,
   `apps/web/src/protocol.ts`) instead of `off`, so `.gladoffice-ai-direct` stays shown;
   the artboard reads it at the click (`copiesPrompt`, `packages/platform/src/ai-mode.ts`)
   and hands its request to `EditorConfig.askAgent` (`AgentHostPort.requestAgent`,
   `intent: 'send'`, as Annotate for AI). Such a send carries no captured selection, and the
   dock leaves the editor's live selection out of it (`agent-panel-launch.ts`), as for an
   annotated page. The requests, in English, each under the
   4,096-character limit of an editor instruction:
   - **Check spelling** (the current slide, as without this provider): fix spelling
     mistakes, typos and clear grammar mistakes in the text boxes and table cells of slide
     _n_ (its page id), with the same rule sentence the in-app request uses, as undoable
     edits through `live_tab_execute`, keeping styling and layout; then list each change
     (before → after) or say nothing needed fixing (`reviewPrompt`,
     `packages/artboard/src/slides/review.ts`).
   - **Translate slide** (the chosen language): translate the text of slide _n_ in place
     into that language (its English name and code), with the in-app request's rule
     sentence, keeping each run's styling and the layout; then list the paragraphs changed
     (`reviewPrompt`).
   - **Translate document…** (Docs, Sheets, Slides, Design; the language and terms of its dialog): read
     every text of the open document and write the translations back in place with `writeTexts`,
     under the in-app request's rule sentence; then list what stayed and what no longer fits
     (`translatePrompt`, `packages/ai-web/src/translate-document.ts`; translate-document.md).
   - **Generate semantic code** (Website or App, as chosen in the Export dialog): read the
     design through `live_tab_inspect` (and a picture of its first page when the tab's
     tools offer one), rebuild it as one self-contained, responsive HTML file under the
     same rules the in-app request gives (`SEMANTIC_RULES`,
     `packages/artboard/src/export/semantic.ts`), write it as a new file named after the
     design (never the design's own file) and open it in GladOffice with `live_file_open`,
     where the in-app action opens its reply as code (`semanticCodePrompt`). The Export
     dialog closes, as after the in-app action.
6. **One module.** The prompt builder, the countdown and the session are
   `packages/ai-web/src/copy-prompt.ts`; the dialog is
   `packages/ai-web/src/CopyPromptDialog.svelte`, shown by `AgentPanel.svelte`. Every
   other editor control reaches the provider through the dock's session
   (`AgentHostPort.requestAgent` → the dock → `session.send`) and changes nothing.

## AI entry points (2026-11-23)

Every control that asks a provider, and what it does with this provider.

| Entry point                                                                                     | Where                                                                                                                                                                                              | With `prompt`                                         |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Dock: Send (button, Enter), Retry, Continue                                                     | `packages/ai-web/src/agent-panel.ts:572` (`send`), `:731`, `:753`                                                                                                                                  | copy prompt                                           |
| Dock: suggested prompts and editor launches that send (`send-preset`, `send`)                   | `packages/ai-web/src/agent-panel.ts:549` (`sendPreset`), `agent-panel-launch.ts:206`                                                                                                               | copy prompt                                           |
| Dock: Docs selection queue, send all                                                            | `packages/ai-web/src/agent-panel.ts:649` (`sendEditQueue`)                                                                                                                                         | copy prompt (the batch's `selectionId`)               |
| Docs: AI button (compose), Editor and Translate (ribbon presets), Proofread, Ask popover        | `apps/docs/src/renderer/document-ribbon-actions.svelte.ts:141`, `:265`; `document-lifecycle.svelte.ts:154`; `document-styles-agent.svelte.ts:185`; all through `ai/mount-controller.svelte.ts:227` | copy prompt (compose fills the composer; Send copies) |
| Docs: context menu Synonyms and Translate                                                       | `apps/docs/src/renderer/context-menu-model.ts:323`                                                                                                                                                 | copy prompt, `[the selected text]` for the quote      |
| Sheets: AI ribbon actions and presets                                                           | `apps/sheets/src/renderer/ai/shared-agent-binding.ts:135`                                                                                                                                          | copy prompt                                           |
| PDF: Ask AI on a selection and its presets                                                      | `apps/pdf/src/app/ai/presets.ts:142`                                                                                                                                                               | copy prompt                                           |
| Design, Slides, Website & App, Video: the annotate bar's Send (Annotate in the dock's composer) | `packages/artboard/src/mount.ts:601`                                                                                                                                                               | copy prompt (comment and marks; pictures left out)    |
| Every other editor with an agent surface (Image, SVG Vector, Audio, Code & Text, viewers)       | the dock button in the shell (`apps/web/src/components/AgentDock.svelte`)                                                                                                                          | copy prompt                                           |
| Slides: Check spelling, Translate slide                                                         | `packages/artboard/src/components/toolbar/SlideReview.svelte:48` → `island.ts:144` (`askAi`)                                                                                                       | copy prompt (`reviewPrompt`; 5)                       |
| Docs, Slides, Design: Translate document…                                                       | `packages/ai-web/src/TranslateDocumentDialog.svelte` (`handOver`)                                                                                                                                  | copies a prompt for the whole document                |
| Website & App export: Generate semantic code                                                    | `packages/artboard/src/components/dialogs/ExportHtmlOptions.svelte:53` → `island.ts:144`                                                                                                           | copy prompt (`semanticCodePrompt`; 5)                 |
| Editor tools' decisions inside a run (`decide`)                                                 | `packages/artboard/src/agent/surface.ts:117`                                                                                                                                                       | answer nothing, as without a provider (no control)    |
| Docs AI writer (streamed writing inside a provider run)                                         | `apps/web/src/agent-writer-host.ts:71`                                                                                                                                                             | not created (no control)                              |
| Composer attachments                                                                            | `packages/ai-web/src/AgentComposer.svelte`                                                                                                                                                         | hidden (no path to name; 4)                           |
| Settings: Test connection                                                                       | `packages/ai-web/src/panel.ts` (`test`)                                                                                                                                                            | hidden                                                |
| Generate a picture, Generative fill                                                             | `packages/ai-web/src/pictures.ts`                                                                                                                                                                  | hidden                                                |
| Sound or video generation by a provider model; completion as you type, live suggestions         | none                                                                                                                                                                                               | would hide                                            |

Check spelling, Translate slide and Generate semantic code take the provider's reply
inside the app with an API provider; with this provider the AI tool makes the same change
through the live tools (5). A local agent (ACP) still hides them.

## Acceptance (test names)

Unit (`packages/ai-web/tests/copy-prompt.test.ts`):

- `the prompt names the tab id, kind and title and how to use the live tools`
- `the prompt carries the selection id and never the document or the selection text`
- `the prompt ends with the user's text, after standing instructions and the style`
- `the prompt says how to connect when the live connection is missing`
- `the Home conversation prompt says where the user is and names no document`
- `the countdown ticks from five, closes at zero and stops for good`
- `prompt session copies on send, publishes the prompt and finishes without a run`
- `prompt session reports a failed copy`
- `a quoted selection becomes a placeholder with the prompt provider`
  (`packages/ai-web/tests/agent-panel-launch.test.ts`)
- `a typed send without a captured selection does not depend on the live one`
  (`packages/ai-web/tests/agent-panel-launch.test.ts`)

Artboard (`packages/artboard/src/ai-prompts.test.ts`, jsdom):

- `check spelling asks for fixes on the current slide and a list of changes`
- `translate slide asks for the chosen language in place`
- `generate semantic code asks for one HTML file opened with live_file_open`
- `each request fits an editor instruction`
- `with copy prompt, check spelling hands its request to the dock and asks no provider`
- `with copy prompt, generate semantic code hands its request to the dock and closes the dialog`

Settings (`packages/ai-web/tests/copy-prompt-settings.test.ts`):

- `the copy prompt provider hides model, key and Test and saves without a key`
- `the copy prompt provider counts as configured and has no endpoint`

Dialog (`packages/ai-web/tests/copy-prompt-dialog.test.ts`, jsdom):

- `the dialog shows the prompt and counts down, and pointer or key stop it`
- `a failed copy says so and never counts down`
- `copy again copies the edited prompt`

Shell (`apps/web/tests/ai-gate.test.ts`):

- `a local agent hides the controls that call a provider directly`
- `copy prompt keeps them and flags the frame`
- `the dock copies prompts when copy prompt is the provider` (`workspace-agent-acp.test.ts`)

E2E (`e2e/web/ai-copy-prompt.spec.ts`, Chromium):

- `copy prompt: an AI action copies the prompt and the dialog closes itself`
- `copy prompt: touching the dialog stops its countdown`
- `copy prompt: translate slide copies a prompt for the chosen language`

By hand, with a real AI tool (`e2e/web/ai-copy-prompt-harness.spec.ts`, Chromium, Linux or
macOS; it calls a paid model, so CI skips it: [e2e.md](../testing/e2e.md), Copy prompt with a
real AI tool):

- `copy prompt: Claude Code runs the copied Check spelling prompt on the open deck`
