<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs native retirement reconciliation

This supplements the historical `13971581` evidence map without changing the
immutable parity audit. Static inspection covers parent commit `d057bc39` and pending E2E locator
changes. The new focused tests run on `4067f2c1`. It concerns the 74 originally
`present` rows marked `none`, not a new completion percentage. The retained AI
boundary belongs to phase 9b; this gate concerns the old non-AI React root and
adapters.

## Remaining actionable findings

**DOCS-050 has a confirmed native-root regression.** `Docs native Mac formatting chords preserve text and undo` in `svelte-docs-retirement-mac.test.ts` fails:
Meta+Shift+C captures bold formatting, but changing the selection clears it, so
Meta+Shift+V is claimed without applying bold. The root's `editor` getter reads
`editorEpoch`; passing it directly to the Ribbon invalidates the painter setup
effect on transactions. Disposing that controller clears its format clipboard.
The Picture/Ribbon owner is fixing the identity boundary together with the
picture-dialog lifetime regression. The test retains its formatting, text and
undo assertions; no source fix is included in this report commit.

The focused run is **9 passed, 1 failed across two new files**, using one worker:

- `svelte-docs-retirement-dispatch.test.ts`: five passes. DOCS-285 now has actual
  save-action coverage in `Docs native Save reports successful persistence in the visible status` and `Docs native Save reports host failures without losing dirty content or undo: %s` (returned and thrown host errors). These assert serialized
  content, visible status, dirty state and undo; they do not feed strings directly
  to the StatusBar. DOCS-292 adds `Docs native Ctrl+Y redoes the undone edit without changing its content` and `Docs native Ctrl+Y respects read mode and form-field ownership`.
- `svelte-docs-retirement-mac.test.ts`: four passes and the red painter case above.
  `Docs native Mac endnote uses Meta+Alt+E and leaves the Dock chord unclaimed`
  closes the distinct DOCS-301 branch. `Docs native Mac paste formatting respects ownership and permission: %s` covers form inputs, composition and read mode.
  Disabled editor commands intentionally claim their key without editing; form
  inputs and composition remain unclaimed.

**DOCS-293 is an OS/browser boundary, not a missing JavaScript handler.** Its
original accelerator was Electron's `pasteAndMatchStyle` role
(`legacy-web-v0` main/docs-main.ts), not an App key handler. The current registry
retains Alt+Shift+Meta+V. A synthetic key cannot trigger an OS paste, and a fake
clipboard capability would not prove otherwise. The trusted browser test now
passes on Chromium/Linux; native macOS behavior remains the platform CI gate.

## Gaps closed since the original map

- DOCS-027/034/078/289/303: the complete `Ribbon.svelte` and native `Docs.svelte`
  have mounted tests. Representative exact cases are `preserves regular and contextual tab transitions and explicit tab requests`, `routes Home editing commands to the active editor`, `Docs Svelte root quick access undo and redo reflect the live history`, `Docs Svelte root dispatches Save Save As and Open shortcuts to its own host`, and `Docs Svelte root dispatches note comment date time and formatting mark shortcuts`.
- DOCS-041–043/233/235/241: actual AI panel/popover tests now assert preset scope,
  send requests, model switching, rollback/undo, chips, drafts and queue actions.
  Examples: `Docs AI Polish freezes the selected passage for the requested edit`,
  `Docs AI Format applies formatting without rewriting text and preserves undo`,
  `Docs AI model settings affect the next send without losing the draft or transcript`, `Docs AI Roll Back restores the first snapshot and is undoable`,
  and `Ask AI queues through its button and Enter but ignores blank and composing submissions`. These use mocked providers and retain the explicit React AI island.
- DOCS-145: `Docs native F7 requires provider and permission and honors rewrite confirmation` mounts the native root and checks confirmation, cancellation,
  input/composition and permission changes without provider requests.
- DOCS-245: `loaded images fit without enlargement and resize only while fitting`
  and `left dragging pans until mouse release and actual size resets the offset`
  exercise the local Svelte viewer; focus, save callbacks and disposal have
  additional direct tests in `svelte-image-viewer.test.ts`.
- DOCS-258: the format component tests cover every format and invalid drafts;
  `Docs Insert page-number format saves only the selected section numbering`,
  `Docs Header Footer page-number format targets the edited header section instead of the body caret`, and the captured-callback owner/permission tests
  verify the real root and saved sections in `svelte-docs-parity.test.ts`.
- DOCS-274/275: `Svelte context menu preserves image clipboard bytes and metadata before cut: %s` verifies the host payload and write-before-delete behavior.
  Table structural commands, selection, alignment, direction, AutoFit, split,
  distribution and dialog routes have real menu interactions; `Docs root context Table Properties dialog updates the selected table and undoes` adds root wiring.
  Mock clipboard writes are not native OS clipboard evidence.
- DOCS-031/336: Screen Tip interaction, live-label and cleanup assertions and nine
  real selection-controller assertions exist. Production `web/mount.ts` installs
  Screen Tips and `document-controller.svelte.ts` installs the selection bar.
  Browser geometry and exhaustive tooltip annotation inventory remain limits,
  not evidence of a missing feature or a reason to invent one.

## Browser gate and explicit limits

At inspection, `/tmp/gladoffice-native-first-browser2.log` records six Chromium
passes: both Design/Layout cases, `Docs native root preserves quick access history and saved document content`, both Field/Prompt cases, and `Docs Picture Format saves rotation flip alignment wrap and exact sizes`. Its seventh case,
`Docs Picture Format resets intrinsic size and preserves picture dialog launchers`, fails waiting for Remove Background after a prior dialog. This is
an unresolved browser failure until diagnosed and rerun; it is not a unit-pass
substitute for DOCS-199.

`/tmp/gladoffice-native-third-browser.log` records Chromium passes for `Docs native clipboard shortcuts paste formatted and plain text with undo`, `Docs Svelte ribbon keeps font shortcuts active while Home is unmounted`, `Docs Svelte ribbon persists density and restores the File trigger after Escape`, and the clean-source
roundtrip case. The kitchen-sink case first failed on an empty trailing-paragraph
fixture assertion. `/tmp/gladoffice-native-source-rerun.log` then records both
`DOCX clean bytes are exact and edited output reopens in the actual word processor`
and `upstream kitchen-sink DOCX fixture retains untouched ZIP parts after a browser edit` passing (2/2). These are observed log passes, not E2Es run by this audit.

The all-language desktop/phone cases in `docs-layout.spec.ts`, Firefox/WebKit and
the full current-entry aggregate remain browser gates. Old passes belong to their
old entry/build. No unit assertion substitutes for browser tooltip placement,
selection-bar hit testing or native clipboard permission behavior.

DOCS-346 remains a baseline discrepancy: the old vertical-text notice key had no
caller in the original runtime. Adding a new notice is not retirement acceptance.
Beyond the confirmed painter regression and the picture-dialog browser failure,
this reconciliation found no additional missing non-AI UI implementation or
unassigned historical-N behavior gap requiring a source change. Both failures
and the remaining browser gates must be resolved before retirement. After deletion, run the import/entry/dependency checks
in `docs-react-retirement-plan.md`; retained AI dependencies do not make the old
non-AI root necessary.
