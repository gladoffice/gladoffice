<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs responsive ribbon acceptance

Docs follows the Sheets ribbon fitting model: groups first become compact, then
fold from the right into labelled group buttons. The body does not horizontally
scroll controls out of reach. At phone widths the folded strip may wrap. Enlarging
the window restores the original groups and controls without replacing their DOM
nodes, resetting drafts, changing document content or moving the editor selection.
Manual compact and collapsed modes remain separate from automatic fitting.

Browser acceptance covers all 21 `@gladoffice/i18n` languages at a 1280 × 800 desktop
viewport and a 390 × 844 phone viewport. The shell and editor document must not
scroll horizontally; the ribbon and its body must fit their own viewport. Every
regular tab (Home, Insert, Draw, Design, Layout, References, Review and View) is
reachable without forcing clicks or programmatically revealing hidden controls.
Visible controls must have usable bounds, not merely exist in the DOM.

The final Svelte ribbon exposes these stable semantic contracts:

- `.docs-ribbon` carries `data-density="full|compact|collapsed"` and
  `data-auto-compact="true|false"`.
- Tab buttons have `data-ribbon-tab` with their stable tab id and `aria-selected`.
- `.docs-ribbon-fold-button[data-ribbon-fold]` names its group using the existing
  translated label, exposes `aria-expanded` and identifies the preserved group
  through `aria-controls`. The group has a matching `data-ribbon-group` value.
- Folded groups carry `.docs-ribbon-group-folded`; an open group also carries
  `.docs-ribbon-group-open`. Opening a fold reveals the original commands in a
  viewport-bounded panel. Keyboard activation focuses its first enabled command; Tab reaches the remaining
  enabled controls. Escape
  closes the fold and returns focus to its launcher.
  The group remains available while its in-group pane controls, including Styles,
  Navigation and Show Comments, are used. A test moving from that group to an overlapping pane must
  first use the real Escape/outside-press dismissal route, rather than treating
  the still-open group as permanent clipping or bypassing it with a forced click.
- Existing command menus retain `data-rb-panel` and dialogs retain their dialog
  role and accessible name. Their visible panels fit inside the editor viewport;
  scrolling a long panel internally is permitted.

A language is selected through the existing shell language menu. Its broadcast
updates both shell and editor `lang`/`dir` without navigation. Adjacent tabs on the same row follow the language's visual
LTR/RTL order. Browser tests retain
handles to editor and ribbon controls, keep unsaved edits and compare document JSON and ProseMirror
selection through the existing `__gladofficeDocs.editor` automation hook, and verify that
opening and cancelling controls leaves the document unchanged. The hook is used
only to observe state; normal UI actions open documents, select text, change
languages, resize the viewport and navigate the ribbon.

Each language/viewport pair has separate layout/reachability and live-language
cases with a 55-second limit. Assertions wait for observable language, layout and
focus state; tests contain no arbitrary sleeps or screenshot-only verdicts.
Additional English, German and Arabic cases resize through desktop, intermediate
and phone widths to verify automatic compaction, folding and restoration. The
core checks use geometry and accessibility in Chromium, Firefox and WebKit; no
platform-specific shortcut or font metrics are assumed.

Acceptance criteria (parameterized by language and viewport):

- `Docs ribbon fits every tab and reaches folded groups`
- `Docs live language preserves content selection and bounded popup controls`
- `Docs ribbon compacts folds and restores the original controls as width changes`
- `keeps the folded Styles toggle usable until Escape returns focus to its launcher`

`e2e/web/docs-layout.spec.ts` owns this coverage. It does not change the shared
shell layout tests, which remain independently owned. Browser execution happens
centrally after the final ribbon root has been built; source validation alone
must never be reported as a browser pass.
