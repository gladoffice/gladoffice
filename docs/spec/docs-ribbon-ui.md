<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Svelte Ribbon root

The complete ribbon controller and composition render in Svelte. Existing migrated
Clipboard, Font, Paragraph, Styles, Insert, Draw, Design, Layout, References,
Review, View, Picture, Table and Shape components remain responsible for their
commands. Header and footer tools retain their contextual contract. The new graph
contains no React imports. The existing React Ribbon and App are replaced by the
coordinator after this isolated component and its contract are validated.

`renderer/ribbon-props.ts` contains framework-free public types. Existing behavior
props retain their names; `lang` is explicit. `onActionsChange` publishes the
persistent font-size stepping/nudging functions and receives null on teardown.
The Font group can unmount on a tab switch without destroying that controller.
Quick/trailing actions are direct Svelte snippets; the temporary React adapter
receives stable DOM slot hosts through `onSlotHosts` for portals. Host image picking,
window commands and error reporting are injected. The final root never
reads `window.desktop`. An inactive editor does not claim global ribbon shortcuts.

The root owns regular/contextual tab selection, the last regular tab, dropdown
state, pen colors, format painter and picture sessions. Entering a table reveals
tabs without switching; inserting a table requests Table Design. Entering pictures,
shapes or header/footer editing selects the corresponding tab. Leaving restores
the last regular tab only when the contextual tab is still selected. Tab requests
honor their nonce. Leaving Draw resets the ink tool to text selection. Read mode,
protection, live editor state and active subeditor rules remain authoritative.
Pending picture picks/edits are fenced against document, target, permission and
lifetime changes. Failed async operations remain reportable without stale updates.

Dropdown dismissal is scoped to this ribbon's panels and triggers, including
portaled panels explicitly owned by its controls. Outside presses, Escape,
window blur, document switches and tab changes close the appropriate menus.
A menu opened with the mouse leaves focus in the document, and ProseMirror prevents
every Escape it receives; the ribbon still closes its menu on that Escape and puts
focus on the trigger, as it does for an Escape from inside the menu.
A choice that closes its menu gives the focus to the text it acted on, or to the dialog it
opened, never to the menu's button or the page's body: one rule for every menu of the ribbon
(`leaveClosedMenu`, `@gladoffice/ui/popover-dismiss`, which Sheets' ribbon shares;
`a choice from a ribbon menu gives the focus to the text`, `apps/docs/tests/svelte-ribbon.test.ts`).
Clicking the current menu trigger remains an ordinary toggle. Editor selection
survives ribbon button gestures; editable inputs retain their native focus.
A font or size box that applies on Enter, or cancels on Escape, hands focus back
to the document at once, never a frame later: a deferred focus would take it from
whatever control the user moved to next and send their typing into the document.
The same holds for every box that commits on Enter and then returns focus: the
Layout indent and spacing boxes, the Header & Footer distance boxes and the name box
of the New Style dialog (Styles pane). They use `focusDocumentNow`
(`apps/docs/src/renderer/ribbon-focus.ts`), not Tiptap's `focus()` command, which
focuses again inside the next animation frame (50-70 ms in headless WebKit). Ribbon
buttons keep `chain().focus()`: the document never loses focus on their press, so
that command does nothing late. A Header & Footer distance box that commits because
the user left it (Tab, a click elsewhere) does not refocus the strip at all: focus
stays where the user moved it (`distance boxes hand focus on: Tab reaches the next
box and a body click leaves the header`, `e2e/web/docs-header-footer.spec.ts`). Different First
Page and Different Odd & Even Pages give the first page's header and the last page's footer
another text: the open strip shows that one and keeps the caret (`Different First Page and
Different Odd & Even keep the strip of the first page open for typing`,
`apps/docs/tests/coverage-b-header-footer.test.ts`). A strip between two pages does the same, and
stays open when Link to Previous is switched off: its editor opens at once on the text the page has after the switch, and moves
into the strip the page layout draws next, so nothing typed is lost (`a header between pages stays
open for typing when a switch gives it another text`, `editing goes on at the first page when an empty header has no strip on its own page any more`, `e2e/web/docs-header-footer.spec.ts`). An editor only ever moves into a strip of the same section and kind of header.

The alignment buttons show the paragraph's own alignment, else that of its style (`Docs Paragraph
shows the alignment of the style where the paragraph names none`,
`apps/docs/tests/svelte-paragraph-group.test.ts`), else the one its table style gives the cell, by
the part the cell is in before the whole table, which is also how the page draws it (`the controls
show the side the table style gives the cell, as the page does`,
`apps/docs/tests/align-by-style.test.ts`). So do the Paragraph dialog and command search. The start side (left, or right in a right-to-left paragraph) is normally saved as no
alignment. Where the style of the paragraph, the default style or the style of its table names one,
no alignment would mean the style's, so the side is written: in the buttons, cell alignment, the
Paragraph dialog and the agent's op, always in the editors of headers, notes and text boxes, and for
a picture whose paragraph has a style (`apps/docs/tests/align-by-style.test.ts`).

Full, compact and collapsed densities preserve `gladoffice.docs.ribbonCollapsed`, including
legacy 0/1 values. Active-tab presses and tab double-clicks preserve the existing
collapse behavior. Ctrl+F1 / macOS Option+Command+R toggle collapse; Ctrl+Alt+K /
macOS Option+Command+K toggle compact mode. Composition and key repeats do not
change density. Live translation preserves focused controls and input drafts.

Responsive fitting first hides large-button labels through the existing compact
styles, then folds complete groups from the right into labeled buttons. Folded
commands stay in their original component DOM and appear in a bounded popup,
preserving state and event ownership. Re-expansion restores the same group nodes.
The compact band retains enough height for groups with multiple rows. A focused
group opens when fitting folds it, keeping the same field, draft and caret. Find, Replace, Show
Comments and New Comment close the popup of their group, which would cover the panel.
Very narrow bands keep folded group buttons reachable. Resize, font loading, tab
and language changes refit; asynchronous stale measurements are discarded.

At phone sizes (390x844 and 320x640, light and dark, LTR and RTL) the Docs frame
never scrolls sideways. The tab strip scrolls inside its own bounded row, and
keyboard focus (Home, End and the arrow keys) scrolls the focused tab into view.
Every top-level command and folded-group button in the band is either on screen
or inside the band's own horizontal scroller, so focus or `scrollIntoView` brings
it on screen. Nothing is clipped by a hidden overflow and no command is removed to
make the band fit. In the folded Rows and Columns group on a phone, the insert
commands use one column. The desktop layout is unchanged.

AI controls are absent until `aiAvailable` is true. The same capability guards
callbacks and closes AI menus if a provider is removed. Tests use injected
callbacks only; no real provider/network request is made. Existing translation
keys and token colors are reused.

Acceptance criteria:

- mounts the complete ribbon without React and exposes stable slot hosts
- preserves regular and contextual tab transitions and explicit tab requests
- restores the last regular tab without overriding an explicit user choice
- resets drawing tools when leaving Draw
- preserves collapse and compact preferences and keyboard shortcuts
- preserves all live-language labels, focused inputs and drafts
- returns focus to the document at once so a later frame never takes it from the next control
  (`svelte-font-group`; Layout fields in `svelte-design-layout`, header distance in
  `svelte-docs-parity`, New Style in `svelte-styles`)
- dismisses only the owning ribbon's dropdowns and restores trigger focus
- `closes a dropdown on an Escape in the document, which ProseMirror has prevented`
  (`svelte-ribbon`); `Docs ribbon palettes in Page and Table menus open under their trigger
and close on Escape` (`e2e/web/docs-ribbon-menus.spec.ts`)
- keeps persistent font actions alive across tabs and clears them on disposal
- fences font stepping, painter and editing commands after permission loss
- fences picture picking and dialogs after document, target or lifetime changes
- reuses document commands through the File menu
- routes Home editing commands to the active editor
- folds groups after compacting and restores the same nodes when space returns
- closes a folded group when a button in it opens a panel
- preserves folded group focus and bounds nested menus to the owning ribbon
- hides AI without a provider and refuses stale actions after provider removal
- uses injected image and window capabilities without desktop globals

Phone browser acceptance (`e2e/web/narrow.spec.ts`):

- `docs fits a phone and its File menu opens inside the window`
- `Docs phone ribbon keeps every tab and top-level control reachable without page scroll`

Browser acceptance in `e2e/web/docs-ribbon.spec.ts` verifies that font shortcuts
still update and save text while Home is unmounted, and that density preferences
and File-menu Escape focus work in the complete editor. The separate responsive
acceptance suite covers all regular tabs, 21 languages, viewport bounds and folded
keyboard controls. These browser cases are executed by the coordinator against
the integrated production build.

The temporary adapter strips React `quickActions`, `trailingActions` and
`actionsRef` before passing props. It portals those actions into `onSlotHosts`,
maps `onActionsChange` to the existing action ref, and injects live language,
provider availability, image picking and window operations. The native root
passes Svelte snippets directly. All old Ribbon controller and Home composition
code can then be deleted; existing public helper re-exports remain compatible.
