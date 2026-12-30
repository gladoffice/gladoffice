<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs list dialogs in Svelte

Define New Bullet, Define New Number Format, Define New Multilevel List, Set
Numbering Value and Adjust List Indents use Svelte 5 with temporary React mount
adapters preserving their public exports and callback signatures. The dialogs
reuse existing list presets, number formatting, document/recent preset helpers,
dropdown, modal and exact-twip length controls; the marker font field opens the
shared font picker (docs/spec/fonts.md), with an Automatic button beside it that
clears the font. Like the Font dialog's fields, it lists the document's own fonts
under "In this document" and no Office family the device does not have. The host continues
to own numbering definitions, picture registration, recent-list storage and undoable
editor operations. Cancel creates no numbering definitions or picture assets.
Untouched Set Numbering Value and Adjust List Indents leave the list intact.
Explicitly choosing Start new list restarts it even at the displayed value.

All original choices remain: the complete Unicode symbol palette and custom glyph;
PNG/JPEG/GIF picture bullets; marker font, half-point size, color/automatic,
bold/italic and alignment; all number formats (including imported unknown formats),
start value and format text; all nine multilevel settings, padding short definitions,
style links, restart rules, legal numbering, marker/text positions and suffix;
restart/continue/advance; and custom tab stops. Previews reflect the current drafts.
Marker formatting belongs to the caret's level for single-level definitions. Imported
marker sizes outside the spinner range remain usable without reformatting them.

Each host supplies the editor associated with its numbering callbacks plus its
current edit permission. Pending confirmation cannot target a changed document,
selection, editor or active textbox, nor a read-only/destroyed editor. Legacy
standalone callers can omit the editor and still receive their original callbacks.
A successful confirmation runs once; cancel, Escape, backdrop dismissal and unmount
block retained callbacks and late file/font work. Picture reads are local, accept
only the original three MIME types, and use the latest selected file. A failed read
leaves the existing draft intact. Changing away from Picture cancels the pending
read. All 21 languages update live while preserving focus, selection and drafts.

On narrow viewports the multilevel dialog stacks its level picker and fields,
including the nested position and marker-font grids. Labels may wrap and controls
stay within the dialog's content width. All nine levels, fields and actions remain
reachable with vertical dialog scrolling and keyboard focus; horizontal overflow
must not hide fields. Desktop layout, drafts, apply/cancel and numbering semantics
remain unchanged.

Below 640px, the shared marker-font fields used by Bullet, Number Format and
Multilevel use a single column. Field labels and checkbox text wrap; nested font
and color controls remain inside the content width. Bullet's symbol palette keeps
every symbol in a wrapping grid, and its own fields and picture row may wrap.
Number Format stacks its own field labels above their controls, including the
alignment dropdown, so Arabic and other translated labels do not force fields
past either edge of a 320px viewport. Number style, start, format text, marker
formatting, alignment, preview and confirmation remain reachable by scrolling
and keyboard focus.
Adjust List Indents likewise stacks each label above its exact-twip input or
suffix dropdown below 640px. Its custom-tab checkbox text wraps, and enabling it
reveals a contained, focusable tab-position input. The phone dialog flow enables
that option and checks the newly visible field before canceling without saving.
Desktop grids, automatic font/color defaults and all draft/apply semantics remain
unchanged. The phone dialog browser flow checks every field, action and tab for
inner overflow, viewport bounds and center-point reachability.

The host captures the target editor when opening and uses that same editor in its
numbering context and dialog props. The current application supports lists in the
main document only: textbox and header/footer subeditor schemas do not contain
list nodes or numbering storage, and their serializers do not preserve numbering.
The existing Ribbon disables list controls in those subeditors. The host preserves
that boundary with `canEdit` false while a subeditor is active; the dialog also
rejects a changed active target. A future list-capable subeditor can be supplied
directly, but enabling current subeditors requires schema, serialization, numbering
definition synchronization and save/prune support first.

The preview draws the marker in its font as a quoted CSS family, so names such as
`Wingdings 2` apply. Cancel and Escape still close a dialog whose OK the host did
not close.

Imported list geometry follows Word's numbering removal and default tab behavior.
A direct `w:numId w:val="0"` cancels inherited left and first-line list indents;
direct `w:ind` values still win, and paragraphs without that cancellation keep
their style indents. Corpus `16-numbered-list.docx` has no numbering part and
only a style left indent of 720 twips: Word places its text at the 90 pt margin.
When a numbering level has no `w:ind`, absent paragraph/style indents mean zero
left and first-line indent, not the renderer's guessed list geometry. Its tab
suffix advances to the next document default tab stop (720 twips when absent).
In `kitchen-sink.docx`, Word places the marker at 72 pt and text at 108 pt.
The existing per-property paragraph, level and style indent precedence remains.

Acceptance criteria:

- `numId zero cancels the corpus list style indent at Word's margin`
- `numId zero preserves direct indents and leaves uncancelled style indents alone`
- `kitchen-sink levels without indents place markers at the margin and text at Word's default tab`
- `levels without indents use the document tab grid and preserve paragraph and style indents`

- `Svelte bullet dialog preserves symbols and marker formatting at the caret level`
- `Svelte bullet dialog keeps picture bytes private until confirmation`
- `Svelte bullet dialog discards superseded, cancelled and failed picture reads`
- `Svelte number dialog preserves every number format, pattern and marker option`
- `Svelte multilevel dialog preserves independent settings for all nine levels`
- `Svelte multilevel dialog retains style links, restart rules and legal previews`
- `Svelte numbering value preserves restart, continue and advance behavior`
- `Svelte list indents preserves positions, suffix and optional tab stops`
- `Svelte list dialogs still close after an OK the host did not close`
- `the list preview quotes a bullet font whose name needs quoting`
- `the marker font field picks through the shared picker and Automatic clears it`
- `the marker font field lists the document's fonts and the Office families with their faces`
- `Svelte list dialogs reject stale editors, selections and late permission changes`
- `Svelte list dialogs apply only to their captured list-capable target`
- `Svelte list dialogs preserve drafts and focus in all 21 languages`
- `Svelte list dialogs dismiss without applying and release pending work`
- `Svelte list dialog callbacks preserve document presets, recents and undo`
- `Docs list definition dialogs preserve saved numbering and undo`
- `Docs picture bullets persist and cancelled pictures create no assets`
- `Docs phone list and formatting dialogs keep every field and action reachable`
