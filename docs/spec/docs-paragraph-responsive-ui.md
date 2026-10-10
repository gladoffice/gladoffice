<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Paragraph dialog on narrow screens

The Paragraph dialog fits the editor viewport in every supported language. Long
labels and checkbox text wrap; form rows reflow instead of imposing a minimum
dialog width. Both tab names remain readable. Every field and action remains
reachable, with vertical scrolling inside the dialog when its content exceeds
the available height. Horizontal clipping does not count as fitting.

The shared Docs dialog bounds its box to the viewport with an outer inset and
appears above folded ribbon groups. Paragraph-specific layout changes retain all
existing controls and options. Dropdown labels remain readable, RTL follows the
document's UI direction, and native Tab scrolling keeps focused controls visible.
Opening a dropdown, moving between tabs, live language switching, Escape and
Cancel preserve the captured selection, unsaved document and input drafts until
the user applies changes. The existing focus trap and return-focus behavior remain.

Existing failing browser acceptance, kept unchanged:

- `Docs live language preserves content selection and bounded popup controls in fr`
- `Docs live language preserves content selection and bounded popup controls in de`
- `Docs live language preserves content selection and bounded popup controls in ru`

These are the phone cases in `e2e/web/docs-layout.spec.ts`; the same parameterized
suite covers all 21 languages, including Arabic RTL, at phone and desktop widths.
The direct component regressions in `svelte-format-dialogs.test.ts` continue to
verify every Paragraph field, atomic undo, drafts and focus across all languages,
dropdown keyboard navigation, focus trapping, Escape and return focus.

`svelte-paragraph-dialog-focus.test.ts` adds the native composition regression
`Docs Paragraph dialog owns Tab while its ribbon group remains folded open`.
Ordinary Tab stays inside the dialog's interaction scope instead of reaching an
underlying ribbon focus trap. Boundary Tab and Shift+Tab continue to cycle within
the dialog, and Escape closes the dialog without editing the document.

Additional browser inspection for the layout change must check every enabled
field and action in both tabs at 390px and 320px widths, including center-point
hit testing after keyboard scrolling. A page-local CSS prototype is supporting
evidence only; the parent reruns the unchanged E2Es against the rebuilt app.
