<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Design and Layout ribbon tabs

Design and Layout render in Svelte through temporary React adapters. Existing
public props, margin/paper exports, theme data, icon geometry and token styles
remain compatible. Their Svelte dependency graph contains no React.

Design retains four complete themes, six font pairs and six color palettes with
accent previews, active theme fonts, page color (automatic, theme shades, standard
colors and native custom colors), localized and English watermark presets,
custom watermark text, removal and page border Box/None. Custom watermark drafts
survive language changes, submit trimmed text, allow empty text to remove the
watermark, and restore focus to the stable Watermark launcher. The shared color
palette retains localized swatch/shade labels, selected state and roving keyboard
focus. Palette data is reused across the temporary React and Svelte controls.

Layout retains six margin presets, valid last custom margins, mirror settings,
orientation, all thirteen paper sizes, custom paper dimensions and section versus
whole-document scope, one/two/three columns, page/column/text-wrapping breaks and
all four section-break types. Custom margin/paper dialogs restore focus to their
stable launchers. Invalid presets stay disabled and custom-margin persistence
failure does not prevent applying the edit.

Paragraph fields retain captured editor/selection targeting, negative indents,
exact twips and all measurement units; before/after spacing stays in points and
commits on blur/Enter. Active textbox formatting targets its own schema and Undo
history. Changing the live selection before blur does not retarget a pending
field edit; changing its document or editing permission rejects the stale draft.
Mixed table selections affect only their selected cells. A Layout indent or spacing
field set to zero writes an explicit zero, which overrides the paragraph style.

Every Docs length, size, spacing, percentage and factor field shows its unit inside
the field (docs/spec/shell.md, UI consistency › Units inside number fields): lengths
(indents, margins, page, picture and table sizes) as a bare number with the
measurement-unit preference's symbol (in, cm, mm, pt, pi, the same in every language);
font sizes, paragraph and character spacing and kerning in pt; line spacing "Multiple"
in ×; character scale and the Zoom dialog in %. Typed units convert (`1 in`, `16px`,
the localized unit words of `@gladoffice/ui/units`). The font size boxes show the number;
the Chinese named sizes stay in the size list and can still be typed. Captions and tooltips (paper sizes,
margin presets, ruler tab stops) write `2.54 cm`, `1 in` with the same symbols.
Acceptance: `docs: the font size field shows its unit`,
`docs: a length field shows its unit inside and takes typed units`,
`docs: space before/after shows pt and the indents their length unit, inside the fields`,
`docs: the Paragraph dialog shows pt in space before/after and × or pt in line spacing`.

Arrange retains inline
position, all nine floating image positions and all six wrap modes for supported
images/textboxes, including original-document position restrictions.

Every command checks current editing permission and captured menu/dialog targets
at submission, including an already-open menu after read-only, section or object
selection changes. Destroyed editors are never written. All 21 languages switch
live while focused controls, drafts, menu state and document values remain stable.
Menus keep the existing parent-owned dropdown contract and dismissal markers,
with accessible state, Escape handling and launcher focus restoration.

Acceptance criteria (test names):

- `Design rejects an open theme menu after editing is disabled`
- `Layout rejects an open columns menu after editing is disabled`
- `Layout paragraph fields target the active textbox on blur`
- `Svelte Design retains every theme, font, palette and page-background option`
- `Svelte Design custom watermark preserves drafts and restores launcher focus`
- `Svelte page palette preserves selected swatches, arrow focus and live labels`
- `Svelte Layout retains all page setup presets, captions and section scopes`
- `Svelte Layout validates and persists custom margins and restores both launchers`
- `Svelte Layout preserves all break commands and image arrangement options`
- `Svelte Layout fields preserve captured selections, units and isolated Undo`
- `Svelte Layout writes an explicit zero indent and spacing instead of inheriting`
- `Svelte Layout keeps the captured value when the live caret has the typed indent`
- `Svelte Layout formats active textbox and selected table cells without retargeting`
- `Svelte page setup dialogs reject a draft after editing becomes read-only`
- `Svelte Layout protects object selection and retains textbox wrap options`
- `Svelte Design and Layout reject stale menus, dialogs and field commits`
- `Svelte Design and Layout preserve drafts and focus in all 21 languages`
- `Svelte page menus preserve keyboard movement and local Escape focus`
- `Docs Design saves themes and page backgrounds`
- `Docs Layout saves scoped setup and undoable paragraph formatting`
- `a page orientation change is undone and redone in order with typing`
- `theme, watermark and page border changes are each one undo step`

Page layout and design (each section's size, orientation, margins, columns and page
borders; mirror margins; page color; watermark; theme fonts and colors) is one undo step
per change, in order with typing. The change is recorded in the editor's history as a
store step, the same step AI edits use (`DocsStoreStep`,
`apps/docs/src/renderer/ai/document-stores.ts`), so Undo or Redo puts those values back.
Choosing a theme sets its fonts and colors in one step. A change that also edits the body
is one step with it: Undo of a section break takes the break away and gives the section
after it its own start back
(`Undo of a section break gives the section after it its own start back, in one step`).

The same holds for the other changes outside the body text: a header or footer (its text,
page numbers, Remove, Link to Previous, distance, Different First Page, Different Odd & Even
Pages), the page number format, ink (a stroke, an erasure, Clear All), a comment edited,
resolved or reopened, a note's new text, a modified style, Adjust List Indents, a defined or
restarted list and a numbering value. A new list's definition (the toolbar, the galleries, a list
typed) and the bodies of pasted notes and comments join the step of the edit they are for
(`withNextEdit`). A style's definition added
because the style is used for the first time is part of applying it
(`Undo of … takes back only that, one step after what was typed`, ten actions;
`store-undo.test.ts`). A step keeps only the values it changed, and of the ink only the
strokes it changed (`an ink step keeps the stroke it changed, not the document around it`).
An eraser drag is one change, made when it ends.
