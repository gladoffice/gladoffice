<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs preferences dialogs in Svelte

Preferences and AutoCorrect Options use the shared Svelte Dialog; Keyboard
Shortcuts is the editors' shared list with its filter field
(`@gladoffice/ui/svelte/ShortcutsDialog.svelte`, editors.md, Keyboard shortcuts button),
opened by Ctrl/⌘+/ and by the status bar's Keyboard shortcuts button, the last control
before Zoom out (owner request, 2026-11-20; it left the File menu). Their original React exports remain temporary mounting adapters; the
Svelte components and their runtime dependencies do not import React.

Preferences preserves all five measurement units: inches, centimeters,
millimeters, points and picas. Selecting a unit immediately updates the existing
measurement preference and its subscribers. The dialog follows external preference
changes, restores the stored value on reopening, and removes its subscription on
unmount. Document storage remains in twips.

Keyboard Shortcuts renders every entry in the existing shortcut registry under its
existing group and order, except that an AI command (Proofread, F7, in the Review
group between Word count and Update field) is listed only while an AI provider is
configured, like every other AI control (editors.md). Its search matches translated
command names, suffixes and the platform-specific displayed chord, ignores surrounding whitespace and letter case,
and shows the existing empty-state message. Search text and focus survive a live
language change.

AutoCorrect preserves its seven switches (smart quotes, dashes, automatic lists,
symbols, ordinals, sentence capitalization and LaTeX equations, equations.md 5), the three foreign-paste modes
(source formatting, merged formatting and text only), and Restore Defaults. Every
selection applies immediately through the existing persisted preferences; closing
with Escape does not roll it back. Restore Defaults restores the seven factory
values and source-format paste mode.

All three dialogs retain the existing translated strings for all 21 languages.
They focus their first control, trap Tab and Shift+Tab, close with Escape, the Close
button or an outside backdrop press, and restore the opener's focus on disposal.
Composing text does not trigger Escape dismissal. A translated render preserves
selected options, query text and focused controls. These dialogs have no deferred
settings draft: preferences apply immediately, and only the shortcut search is
session-local.

Docs keeps every browser preference (measurement unit, AutoCorrect, paste mode,
ribbon density, navigation pane, auto-save and the rest) under keys that start with
`gladoffice-docs.`; the unit-change event is `gladoffice-docs:measurement-unit` and the
automation hook is `window.__gladofficeDocs`. The GenOffice-era `aidocs.*` names are not
read or migrated: GladOffice was never released, so no stored value needs them. The
`aidocs` ink names inside saved `.docx` files belong to the docx engine's file format
and are unchanged; new pictures are named by their bytes (docs-source-roundtrip.md,
Writer hygiene), and `aidocs<N>` pictures already in a file keep their names. Blocked or missing storage (a private window, a
sandboxed frame) never stops Docs from opening: preferences then read as unset and
last for the session.

Acceptance criteria (test names):

- `Docs browser preferences use only gladoffice-docs keys`
- `Docs opens and keeps its view preferences when storage is blocked`

- `Docs Svelte Preferences persists all measurement units and follows external changes`
- `Docs Svelte AutoCorrect persists every rule and paste mode and restores defaults`
- `Docs Svelte Shortcuts lists the complete registry and filters names and platform chords`
- `Docs Shortcuts hides the AI shortcuts until AI is configured`
- `Docs Svelte preference dialogs preserve focus and state across all 21 languages`
- `Docs Svelte preference dialogs trap focus, respect composition and release listeners`
- `Docs preferences browser changes units without dirtying document content`
- `Docs shortcuts browser filters and restores editor focus`
- `Docs AutoCorrect browser saves rules and paste defaults across reopening`
