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

Every baseline entry remains: spelling suggestions (up to five), Ignore All, Add to
Dictionary and language dictionaries; image View/Save; Cut/Copy/Paste/Keep Text Only;
Font and Paragraph; all table insert/delete/select, merge/split, distribute, nine
alignments, three text directions, three AutoFit choices and properties; update,
toggle and edit field; restart/continue/value/indents and nine list levels; synonyms
and all 21 translation targets; six wrap modes and four stacking commands; editable
links, safe Open/Copy, TOC restrictions and Remove; and New Comment. Image Copy/Cut
continues through the editor clipboard pipeline, retaining image metadata and the
existing successful-write-before-delete rule. Parent-owned dialogs and operations
keep their callbacks.

The menu captures the editor, document, selection and clicked target for one opening.
Late spelling data for that same claim may update without resetting focus. A new
right-click claim starts a new menu session. Hosts pass live `canEdit`, `readOnly`
and a stable `documentKey`; mutating entries recheck all guards at activation.
Changing the selection, document, editor or active subeditor invalidates the captured
target. Read-only documents retain Copy, image inspection/export, safe link access,
field-code display and table selection. All document mutations, including list,
wrapping and comments, require permission. A confirmed action closes once before
its synchronous callback. Old menu nodes and disposed callbacks cannot act again.
Pending clipboard reads or spelling lookups cannot act on a different target or
after cancellation; rejected clipboard/dictionary promises do not leak errors.

Mouse hover and touch/click open submenus. Keyboard opening focuses the first
enabled visible entry; Up/Down, Home/End and locale-aware typeahead navigate the
current menu. Enter/Space activate. Forward/Back arrows open/close submenus with
RTL direction respected. Escape closes the submenu first, then the main menu;
composition keystrokes are ignored. Focus returns to the captured editor after
keyboard dismissal or an action, without stealing focus from an outside click.
Outside pointer presses, window blur and shell chrome notifications close the menu.
Listeners, timers, pending lookups and editor subscriptions are released on disposal.

Root and submenu positions stay within the viewport, including negative coordinates,
bottom/right edges and RTL layouts. Small viewports can scroll menus. All 21 UI
languages update labels, dictionary names and shortcuts without replacing focused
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
- `Svelte context menu preserves spelling suggestions and dictionary order`
- `Svelte context menu rejects stale targets and late permission changes`
- `Svelte context menu discards late clipboard work`
- `Svelte context menu discards late spelling lookups and replaces claim sessions`
- `Svelte context menu discards a late spelling fallback after the selection changes`
- `Svelte context menu supports keyboard, touch and viewport placement`
- `Svelte context menu reclamps measured growth and submenus and releases observers`
- `Svelte context menu preserves focused entries in all 21 languages`
- `Svelte context menu closes once and releases editor and window listeners`
- `Docs context menu table actions preserve selection and undo`
- `Docs context menu keyboard routes field editing and safe links`
