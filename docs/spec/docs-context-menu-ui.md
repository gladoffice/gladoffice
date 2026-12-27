<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs context menu in Svelte

The document context menu uses Svelte 5 behind the existing `EditorContextMenu`
React export. `ContextMenuState`, `FontDialog`, `ParagraphDialog` and `WRAP_OPTIONS`
remain compatible exports. The view imports framework-free core actions and models,
never React UI barrels. Existing menu classes, labels, shortcuts and AI visibility
gates remain; the original sparkle path is ported with Apache-2.0 attribution.

Hosts pass live `aiAvailable`. When false, the menu omits Synonyms, Translate,
their translation targets and their separator without relying on document-wide
CSS. Retained AI actions recheck this capability at activation, including before
the next render and after a host close callback. Revoking it closes an open
translation submenu and returns its keyboard focus to the first available menu
entry. Restoring it exposes the same
captured selection. The optional prop defaults to true only for compatibility
with legacy callers; the native root supplies the current host capability.

Every baseline entry remains. The spelling entries (suggestions, Add to Dictionary,
Spelling Language) are the desktop app's alone, as they need the Electron spellchecker
(desktop-electron.md, Spelling in the documents editor); on the web the browser's own menu,
on Shift+right-click, offers its suggestions. The rest:
image View/Save; Cut/Copy/Paste/Keep Text Only;
Font and Paragraph; all table insert/delete/select, merge/split, distribute, nine
alignments, three text directions, three AutoFit choices and properties; update,
toggle and edit field; restart/continue/value/indents and nine list levels; synonyms
and all 21 translation targets; six wrap modes and four stacking commands; editable
links, safe Open/Copy, TOC restrictions and Remove; and New Comment. Image Copy/Cut
continues through the editor clipboard pipeline, retaining image metadata and the
existing successful-write-before-delete rule. Parent-owned dialogs and operations
keep their callbacks. A press outside closes the menu, on the ribbon too, whose buttons prevent the
`pointerdown` so that no `mousedown` follows (`Svelte context menu closes once and releases editor
and window listeners: ribbon`).

The menu captures the editor, document, selection and clicked target for one opening.
The selection it captures is the one the right-click left: Safari on macOS selects the word
under the pointer before the menu opens, and the menu takes that word, its items active
(`a right-click on the caret, where Safari selected the word, opens the menu on that word`;
on macOS WebKit `Docs context menu keyboard routes field editing and safe links` and `Docs
phone numbering value applies and undoes a list restart`). Past the end of a line the "word"
is the break to the next paragraph: the menu then takes the paragraph under the pointer, so a
list item keeps its numbering commands (`a right-click past the end of a line, where Safari
selected the paragraph break, opens the menu on that paragraph`).
Windows opens the menu at the button's release, when a press that left a picture has already
changed the ribbon tab and moved the page. The menu uses the text or picture under the press,
even when an inline or protected picture moves under the pointer before release
(`a right-click takes what lay under the press, though the page moved before the menu
(Windows)`).
Each right-click or menu-key press starts a new menu session, even at the same spot. Hosts pass live `canEdit`, `readOnly`
and a stable `documentKey`; mutating entries recheck all guards at activation.
Changing the selection, document, editor or active subeditor invalidates the captured
target. Read-only documents retain Copy, image inspection/export, safe link access,
field-code display and table selection. All document mutations, including list,
wrapping and comments, require permission. A confirmed action closes once before
its synchronous callback. Old menu nodes and disposed callbacks cannot act again.
Pending clipboard reads cannot act on a different target or after cancellation;
rejected clipboard promises do not leak errors. Once the menu closes for a picture paste,
the picture and any newer selection follow edits through decoding.

Mouse hover and touch/click open submenus. Keyboard opening (Shift+F10, the Menu key)
focuses the first enabled visible entry with the focus ring; a menu opened with the mouse
holds the focus itself and shows no ring until Down (the first entry) or Up (the last)
picks an entry. The ring is the shared one drawn inset, so the menu's edges never clip
it. Up/Down, Home/End and locale-aware typeahead navigate the
current menu. Enter/Space activate. Forward/Back arrows open/close submenus with
RTL direction respected. Escape closes the submenu first, then the main menu;
composition keystrokes are ignored. Focus returns to the captured editor after
keyboard dismissal or an action, without stealing focus from an outside click.
Outside pointer presses and window blur close the menu.
Listeners, timers and editor subscriptions are released on disposal.

Root and submenu positions stay within the viewport, including negative coordinates,
bottom/right edges and RTL layouts. Small viewports can scroll menus. All 21 UI
languages update labels and shortcuts without replacing focused
entries, changing the captured selection or closing an open submenu.
Actual root/submenu size changes are observed and reclamped, including growth
after the initial width constraint is relaxed and shrinking after content or
viewport changes. Resizing does not move keyboard focus or mutate the captured
document. Observers are disconnected on submenu replacement and disposal, and
late notifications cannot reposition a disposed menu.

Acceptance criteria:

- `Svelte context menu retains the complete text and AI command catalogue`
- `Svelte context menu hides unavailable AI commands and their separator`
- `Svelte context menu rejects retained AI actions after capability revocation`
- `Svelte context menu rechecks AI capability after the host closes it`
- `Svelte context menu preserves keyboard focus when AI capability is revoked`
- `Svelte context menu preserves image clipboard bytes and metadata before cut`
- `Svelte context menu preserves every table structural command and undo`
- `Svelte context menu preserves every table dialog route`
- `Svelte context menu preserves safe link access while blocking edits and unsafe protocols`
- `Svelte context menu preserves read-only field-code display while guarding update and edit`
- `Svelte context menu preserves list callbacks and all nine levels`
- `Svelte context menu preserves wrapping and undo`
- `Svelte context menu preserves stacking actions`
- `Svelte context menu rejects stale targets and late permission changes`
- `Svelte context menu discards late clipboard work`
- `Svelte context menu starts a new session for each opening, even at the same spot`
- `Svelte context menu supports keyboard, touch and viewport placement`
- `Svelte context menu opened with the mouse focuses no entry until an arrow key`
- `Docs context menu shows the focus ring only when opened from the keyboard, inside the item`
  (Chromium) and `Docs context menu opened with the mouse shows no focus ring until an arrow key`
  (every browser; both `e2e/web/docs-context-menu.spec.ts`)
- `Svelte context menu reclamps measured growth and submenus and releases observers`
- `Svelte context menu preserves focused entries in all 21 languages`
- `Svelte context menu closes once and releases editor and window listeners`
- `Docs context menu table actions preserve selection and undo`
- `Delete Table of the menu of a nested table deletes that table, never the one round it`
  (`apps/docs/tests/nested-table-edit.test.ts`); off in a table inside the nested one. Every other
  table command of the menu but Select is off in a nested table, as those act on the table round it
- `Docs context menu keyboard routes field editing and safe links`
