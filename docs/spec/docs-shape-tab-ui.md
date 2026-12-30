<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Shape Format tab

The contextual Shape Format body is mounted by the native Svelte ribbon. Existing
editor commands, textbox models, shape geometry, DOCX serialization and undo
history remain authoritative.
The host supplies the main editor, current format state, live edit permission and
an optional document identity. The host continues to select the contextual tab.

The tab preserves Shape Fill (except line presets), Shape Outline, the existing
textbox text group, six wrapping modes and four stacking commands. Text controls
are bold, italic, underline, font color and four paragraph alignments. There are
no size fields in the existing Shape Format body; all geometry remains untouched.
Shared Svelte dropdown and color palette components provide their existing keys,
theme token styling and live language behavior. No new translations are needed.

Object text commands update every run or paragraph of the first textbox in the
selected shape node. Sibling textboxes and unrelated nodes remain untouched. In
textbox editing mode, text commands apply to the active subeditor selection.
Unsupported readonly textbox content does not expose text commands, while shape
fill, outline and arrangement remain available when the document permits edits.

Palettes and wrapping menus capture the opening owner, document identity, main
document and selection, and active textbox editor state. A choice is rejected
after selection, document, subeditor, permission or host changes. Native color
input callbacks, focus continuations and detached controls cannot bypass those
guards. Escape dismisses a palette and returns focus to its trigger. Successful
commands focus their owning editor and remain individually undoable.

## Acceptance criteria

- Svelte Shape Format renders without React and updates all 21 languages live.
- Shape fill and outline preserve geometry, text, sibling boxes and other nodes.
- Shape text marks, color and alignment update all object text and isolate undo.
- Active textbox commands affect only the selected text and preserve main shapes.
- Shape wrapping preserves all six modes and stacking preserves all four commands.
- Line shapes hide fill and readonly textbox models hide text controls.
- Readonly documents and destroyed editors reject every shape command.
- Captured choices reject changed documents, selections, owners and subeditors.
- Detached native color inputs and disposed actions cannot apply stale choices.
- Palette keyboard navigation, Escape and outside dismissal preserve focus.
- Shape formatting and arrangement survive DOCX save and reopen.

## Native selection integration

Pressing an imported shape in the document uses its real node-view selection and
immediately exposes and activates Shape Format. The native controller publishes
that selection even when selecting the object does not change document content.
For a first press in object mode, the controller prevents native caret placement
from replacing the node-view selection and focuses the main editor. A second
press for double-click and presses inside an active textbox editing session keep
their native text-selection behavior. This applies to imported textbox shapes
whose display metadata has no preset name as well as preset shapes.
Moving back to body text hides the contextual tab and returns to the last regular
tab. Entering the shape's text editor retains its contextual tab and routes text
formatting to the active subeditor. A double-click on the box's text puts the caret
there. Mounted-root tests use imported DOCX and DOM mouse events; they do not
substitute a format-state snapshot.

- `Docs shape node-view selection activates Shape Format and body selection restores Home`
- `Docs shape selection formats and saves the selected object with undo`
- `Docs shape text editing retains Shape Format and formats the active subeditor`
- `a double-click on the text of a text box puts the focus into the box`
- `Docs shape wrapping menu preserves its selected side through undo save and reopen`

The wrapping menu's explicit left or right side must survive serialization of an
imported centered shape. The saved anchor represents the chosen horizontal side;
vertical positioning, dimensions, fill, outline and text formatting remain intact.
Undo restores the previous wrap, and redo restores the side before saving. The
same saved bytes reopen with that side selected in the native Shape Format menu.
This preserves the legacy `float:left/right` display and the existing menu labels
“Square · picture left/right”. As in the picture save path, a side choice updates
an alignment-based horizontal anchor; explicit horizontal offsets retain their
free position. Other wrapping modes preserve both position elements. The wrapper
changes only the selected drawing and leaves sibling drawings byte-identical.

- `shape save aligns the selected centered anchor left and retains its other XML`
- `shape save aligns the selected centered anchor right and retains its other XML`
- `shape save preserves explicit horizontal offsets when changing wrapping`
- `shape save changes only the selected anchor beside another drawing`
- `shape save preserves anchor positions for non-side wrapping changes`
- `inserted shape side wrapping survives save without an original block`
- `shape side wrapping refuses an unknown drawing identity`

## Side-wrapped shape hit targets

After saving and reopening either left or right square wrapping, the visible
shape border must receive a normal pointer press and activate Shape Format. The
following paragraph's full-width transparent box must not cover the shape's hit
target. Only the side-wrap carrier receives the additional stacking level; float
exclusion, shape and body-text geometry, and front/behind-text modes are unchanged.
The adjacent body text remains selectable and returns the ribbon to Home.

- `side-wrapped shapes retain float geometry above positioned paragraphs`
- `side-wrap stacking leaves ordinary body and front/behind wrappers unchanged`
- `Docs Shape Format saves fill outline text styles and wrap with undo and reopen`
  runs for both sides, checks real hit targets, clicks the original border
  coordinate without forcing, verifies saved bold formatting, and selects body text.

The extracted glyph paths come from the existing Apache-2.0 Docs icons module;
alignment glyphs already migrated for Image Format are reused. New tests and the
adapter are GladOffice's own (Apache-2.0); extracted actions retain Apache-2.0. The integration owner records the global
progress and asset provenance entries after merging this independent block.

## Rounded callout pointer

`wedgeRoundRectCallout` follows ECMA-376 presetShapeDefinitions: `adj1` and
`adj2` place the tip relative to the centre in fractions of width and height;
`adj3` sets the radius as a fraction of the shorter side. Empty `avLst` uses
-20833, 62500 and 16667. The pointer joins the facing edge as one closed outline
with no stroke across its base and remains visible outside the clipped text box.
Word's `08-textboxes-shapes.pdf` has a 158.4 × 64.8 pt body, a tip 46.2 pt
from the left and 8.1 pt below the body, and a bottom-edge base from 26.4 to
66 pt. The VML text box height and following paragraph overlap are out of scope.

- `opening the textboxes fixture renders Word's rounded callout pointer outside the text box`
- `rounded callout adjustments place the pointer on every facing edge`
