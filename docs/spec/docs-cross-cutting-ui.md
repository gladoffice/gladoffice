<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs cross-cutting UI acceptance

This block extends the retirement evidence map without changing the immutable
parity audit. Its identifiers are the original audit's source lines:
DOCS-031 is Screen Tips, DOCS-349 is live chrome theme, and DOCS-350 is live
language including Arabic and Hebrew direction. DOCS-245 is ImageViewer and
DOCS-274/275 are image clipboard and table context commands, respectively.

## Screen Tips

The [Screen Tip contract](docs-screen-tips-ui.md) records direct Svelte interaction
coverage and the shared click-suppression regression. Annotation gaps and native
root installation remain distinct from the delegated interaction behavior.

## Theme and language

Changing the suite chrome theme or UI language must preserve the same editor,
document content, authored run colors and paragraph direction, undo history, and
serialized document parts. A focused dialog must retain its draft and selection
through live language changes. Arabic and Hebrew chrome direction must not
rewrite document direction. Theme changes are view state, not document edits.

The native root owns its control tree and receives live language props; the web
mount adapter owns shell theme forwarding and the document root's `lang`/`dir`.
Tests distinguish these boundaries from browser layout. The existing responsive
browser matrix remains responsible for visual RTL order and usable geometry.
Letters drawn in the ribbon's icons (π, Ω, #) keep their left-to-right place in RTL.
Page widgets that carry UI text (the footnote area's tooltip) are rebuilt on a
language change. The status bar's message follows a language change too: a message
set from a string key is translated again in the new language. A selected state is never shown by colour only: ribbon and menu
choices expose it as `aria-pressed` (or `aria-checked`/`aria-selected` under a
menu, grid or listbox role).

Acceptance criteria:

- `Docs native theme switching preserves authored content and serialized document parts`
- `page widgets with UI text are rebuilt when the UI language changes`
- `the status line set from a string key is translated again on a language change`
- `Svelte ribbon menus expose the current choice with aria-pressed, not only colour`
- `Docs native live languages preserve the focused link draft and document direction`

## Root keyboard routes

The migrated root must intercept the existing Font, Paragraph and Link chords,
preserve their captured selection, and apply alignment and line-spacing chords
through the normal undoable editor operations. Editing chords must not rewrite a
dialog draft, act during composition, or mutate a read-only document. This adds
root dispatch evidence for parts of DOCS-296–298 and DOCS-301; the other root tests
own Save/Open, quick access, comments, notes, date/time and formatting marks.

F7 proofread (DOCS-145/302) requires a configured provider and an editable document.
The existing rewrite confirmation can cancel the request; accepting it launches
the existing localized proofread preset. Revoking the provider or edit permission
prevents another launch. Tests observe the native root's preset boundary with
explicit fake capabilities and forbid network requests. Provider execution is
covered separately by the AI panel acceptance suite.

Acceptance criteria:

- `Docs native alignment and spacing shortcuts edit selected paragraphs with undo: %s`
- `Docs native dialog shortcuts preserve their target and cancel without editing: %s`
- `Docs native editing shortcuts ignore composition form fields and read mode`
- `Docs native F7 requires provider and permission and honors rewrite confirmation`

## Retirement evidence update

This follow-up inspects integrated `f557f41b`, native runtime `dc13f3cd` with
keyboard guards `b0abb680`, context capability guards `273b5f39`, and AI panel
acceptance `3adab002`. The original 328-row map remains a historical snapshot
of `13971581`; its open items must not be treated as a current implementation
inventory. Existing suites below were read for their actual assertions, not rerun
by this follow-up unless the final validation record explicitly says so.

| Original rows            | New direct evidence since the map                                                                                                                                                                                                                                                                                                                                             | Remaining limit                                                                                                                                                                |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DOCS-027–030             | `svelte-ribbon.test.ts`: `preserves regular and contextual tab transitions and explicit tab requests`, `preserves collapse and compact preferences and keyboard shortcuts`, `restores header-footer context without overriding a manually selected regular tab`                                                                                                               | All eight tabs and real responsive bounds are authored in `docs-layout.spec.ts`; browser execution must be recorded against the final native root.                             |
| DOCS-061/063/066/068–074 | `svelte-paragraph-group.test.ts`: `Docs Paragraph galleries retain libraries recent document presets and levels`, `Docs Paragraph applies all spacing multiples and before after toggles`, `Docs Paragraph shading and every border choice preserve unrelated attributes`, `Docs Paragraph shares alignment direction indentation and marks commands`                         | Dialog launch callbacks do not alone prove root dialog wiring. Keyboard dispatch is a separate route.                                                                          |
| DOCS-041–043/233/235     | `ai-panel-actions.test.ts`: `Docs AI preset buttons send the original instruction and document context`, `Docs AI Format applies formatting without rewriting text and preserves undo`, `Docs AI model settings affect the next send without losing the draft or transcript`, `Docs AI Roll Back restores the first snapshot and is undoable`                                 | These deliberately mocked provider tests preserve the legacy AI surface; they do not retire its React dependency or verify model output quality.                               |
| DOCS-081                 | `blank-page.test.ts` and actual Svelte Insert textbox/main-routing cases in `svelte-insert.test.ts` assert both page boundaries, exact caret placement, table spacer, EOF exception, permission and one-step undo/redo.                                                                                                                                                       | Saved-file/browser verification remains an independent integration check.                                                                                                      |
| DOCS-241/242             | `ai-ask-popover-ui.test.ts`: `Ask AI sends a trimmed immediate instruction without queueing or editing the document`, `Ask AI reopens a mapped queued target and updates the existing instruction`, `Ask AI deletes a queued instruction without sending or updating it`                                                                                                      | Popover actions do not cover the queue card's Locate/Clear/Discard/batch Send controls; that follow-up is assigned separately.                                                 |
| DOCS-245                 | `svelte-image-viewer.test.ts`: `loaded images fit without enlargement and resize only while fitting`, `zoom keys buttons and wheel compound immediately and clamp to five through sixteen hundred percent`, `left dragging pans until mouse release and actual size resets the offset`, `optional Save uses the current callback and image and toolbar clicks do not dismiss` | Save here verifies the injected callback, not a browser download or final-root image context routing. Other cases cover live language, focus, source replacement and disposal. |
| DOCS-274                 | `svelte-context-menu.test.ts`: `Svelte context menu preserves image clipboard bytes and metadata before cut: %s` exercises actual Copy/Cut, source and metadata forwarding, and successful-write-before-delete.                                                                                                                                                               | Clipboard OS/browser permission and image MIME conversion remain host/browser concerns; the fake clipboard proves UI routing and mutation order only.                          |
| DOCS-275                 | `svelte-context-menu.test.ts`: structural/select/vertical alignment/direction/AutoFit parameterized cases, `Svelte context menu merges cells through the existing table command`, `Svelte context menu splits tables and distributes row and column sizes`. `svelte-table-dialogs.test.ts` exercises actual dialog edits, margins, properties and undo.                       | Context tests which only observe dialog callbacks still need the final root's open/commit path; their adjacent dialog tests do not establish that wiring automatically.        |

The remaining material acceptance gaps are explicit:

- **DOCS-031:** the new tests prove delegated tips on real Svelte controls and fix
  click suppression, stationary visible-tip language changes and anchor cleanup.
  They do not enumerate annotations on every command or establish final native
  mount installation and browser geometry.
- **DOCS-145/302:** F7 launch capability, permission and confirmation are covered
  here. Provider completion and proofreading output remain separate from root
  dispatch. Field-code/field-update and Word Count chords have inherited core or
  dialog tests; complete native-root event coverage is not inferred from them.
- **DOCS-242:** queue-card Locate/Edit/Discard/Clear/batch Send is assigned to the
  AI panel test owner. Do not close it from the Ask AI popover or queue model tests.
- **DOCS-292/293:** native clipboard Paste, plain-text-paste and platform-specific
  Undo/Redo/select-all keyboard variants still require browser-owned verification.
  Synthetic clipboard or command calls do not prove the browser supplies the
  intended native clipboard format.
  Ctrl+Shift+Z (⇧⌘Z) is always Redo, in the body and in every sub-editor (header
  and footer strips, text boxes), and does nothing when there is nothing to redo: a key
  that stays lowercase with Shift held (Caps Lock, some layouts) must not fall back to
  Undo (2026-12-09). Tests: `Docs Ctrl+Shift+Z redoes and does nothing with nothing to
redo`, `Ctrl+Shift+Z in the body redoes, and does nothing with nothing to redo`,
  `Ctrl+Shift+Z in the header strip redoes, and does nothing with nothing to redo`.
- **DOCS-034/104/258/289/301/303:** the native runtime owner supplies quick-access,
  page-number modal and save/open/review shortcut assertions. Their production
  mount wiring and the post-retirement browser aggregate remain integration gates.
- **DOCS-349/350:** these new tests compare actual document state and serialized
  parts through live changes. Visual token colors, Arabic/Hebrew control order,
  narrow-layout reachability, HTML/print output and final adapter broadcasts
  require browser verification against the integrated native entry point. The
  authored responsive suite covers layout and language, not every export format.
- **DOCS-346:** the historical vertical-text notice has no caller in either
  `legacy-web-v0` or the audited source. It remains an audit discrepancy, not an
  evidenced UI regression or a reason to add the stale dictionary message.

No browser pass is claimed by this document. The remaining React AI boundary is
an explicit phase 9b responsibility; local behavior tests do not make it Svelte.

## Focused validation

`apps/docs/tests/svelte-docs-cross-cutting.test.ts` passes all 14 cases with one
worker. The initial native-root run reproduced two controller defects: composing
Ctrl+E changed alignment, and read-mode F7 reached rewrite confirmation. The
runtime owner's `b0abb680` fixes both, also guarding form focus and live permission
revocation. The test fixture explicitly mocks AI settings and fails on network
requests. Focused TypeScript, ESLint, Prettier and whitespace checks pass.

Theme assertions compare all uncompressed DOCX members, and first verify that the
saved document actually contains the authored text, run color and RTL paragraph.
Live-language assertions retain the same dialog/input, draft, caret and document
through all 21 languages. The fixture supplies the shell language/HTML-direction
boundary; it does not claim to test the final web mount adapter's subscription.
Screen Tip validation is recorded separately in the linked contract.
