<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs AI preset, model and rollback acceptance

This covers the inherited behavior behind DOCS-041–043, DOCS-233 and DOCS-235.
The document AI panel and preset launchers still use their existing UI. These
component assertions are acceptance contracts for phase 9b; they do not establish
Svelte migration, production root wiring, browser layout, or provider quality.

Tests mount the Svelte Ribbon directly beside the retained React AI panel with
real editor state, agent loop,
Docs tools and browser AI bridge. A harness connects the preset callback to the
panel's existing `preset` prop as App does. Provider completion and host settings
storage are mocked, and any fetch fails. The provider's scripted tool calls test
local command handling, not whether a remote model chooses the appropriate tool.
A local browser resize-observer shim supplies the API missing from jsdom; layout remains outside this component contract.

Summarize and whole-document Polish send their original localized instructions
with document context. Polish with a range sends the selection instruction and
exact selected passage; a later caret move does not retarget its pending tool.
Format sends the tidy instruction, applies scripted formatting through normal
undoable Docs operations, and keeps document text. Empty documents disable all
three preset controls. A preset without `autoRun` fills the composer and waits
for Send.

There is no model selector inside the current Docs panel. The actual control is
Model ID in the shell BYOK settings panel (`@gladoffice/ai-web`). Saving it makes no
provider request, preserves the existing Docs draft and transcript, and causes
the next Docs send to use the saved model. Invalid model input leaves the prior
configuration in force. This tests the settings UI/bridge contract, not shell
modal opening or cross-frame notification installation.

Roll Back restores the state before a run's first mutating tool, including text
and formatting. It is disabled during another run, removes its own and later
obsolete rollback points, and keeps the transcript. A rollback is undoable back
to the state immediately before it; later typing remains a separate undo step.
A reply that did not edit offers no rollback. The first component run exposed a
legacy defect: Roll Back joined the preceding AI edit history group, so immediate
Undo did not restore the edited state. The rollback command now closes history
before and after its existing content replacement. No provider or tool behavior
changes.

Acceptance criteria:

- `Docs AI preset buttons send the original instruction and document context`
- `Docs AI Polish freezes the selected passage for the requested edit`
- `Docs AI Format applies formatting without rewriting text and preserves undo`
- `Docs AI preset buttons are disabled for an empty document`
- `Docs AI staged presets wait for Send`
- `Docs AI model settings affect the next send without losing the draft or transcript`
- `Docs AI invalid model settings retain the previous model`
- `Docs AI Roll Back restores the first snapshot and is undoable`
- `Docs AI Roll Back removes discarded future snapshots while preserving chat`
- `Docs AI Roll Back is disabled while a later run is active`
- `Docs AI replies without edits offer no Roll Back action`
