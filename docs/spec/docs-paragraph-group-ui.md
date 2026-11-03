<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Home Paragraph group

The Home Paragraph group is rendered by `ParagraphGroup.svelte`. Its temporary
React adapter mounts it once and updates props without replacing controls.
Existing paragraph operations, Home commands, list presets, numbering callbacks,
translated labels and ribbon CSS remain authoritative.

The first row retains split Bullets and Numbering controls, Multilevel List,
Decrease/Increase Indent and Show/Hide formatting marks. The galleries retain
recent and document presets, all built-in previews, None for bullets/numbering,
nine list levels and Define New Bullet/Number Format/Multilevel List callbacks.
Set Numbering Value is available only in an ordered list. New presets preserve
the selected list level and record recent choices only after a definition exists.
The host continues to own list and paragraph dialogs.

The second row retains four alignment buttons, contextual LTR/RTL buttons, six
line-spacing multiples, before/after spacing toggles, Line Spacing Options,
shading and six border choices. Spacing multiples clear exact/at-least rules;
spacing toggles use 240 twips and clear the matching automatic-spacing flag.
Shading reuses the shared Svelte palette, including No Color and More Colors.
Paragraph operations preserve unrelated attributes and participate in undo/redo.

Alignment, spacing, shading and borders target the active body, table-cell,
text-box or header/footer editor. Lists, list levels, indentation and direction
retain their existing body-only enablement. The main editor and target must both
be editable and alive. Formatting marks remain available in read-only documents.
An open menu captures the document key, editor, active target, document content
and selection. A change to any of these, permission loss or disposal invalidates
its actions; stale menu events cannot alter another document or selection.
Host callbacks must apply the same document and permission guards in their dialogs.

Pointer presses preserve the editor selection. Arrow keys, Home and End navigate
menus; Escape closes a menu and returns focus to its launcher. Palette grid keys
remain owned by the palette. Outside presses close the open menu. Listeners are
released on target changes and unmount. Language changes update labels and open
menus in all 21 languages while preserving focused controls. Existing theme tokens
and document-content colors remain unchanged.

Acceptance criteria:

- `Docs Paragraph toggles lists with reused and allocated numbering and undo`
- `Docs Paragraph galleries retain libraries recent document presets and levels`
- `Docs Paragraph delegates every list and paragraph dialog`
- `Docs Paragraph applies all spacing multiples and before after toggles`
- `Docs Paragraph shading and every border choice preserve unrelated attributes`
- `Docs Paragraph shares alignment direction indentation and marks commands`
- `Docs Paragraph routes supported formatting into the active sub-editor`
- `Docs Paragraph fences read-only missing and destroyed editors`
- `Docs Paragraph rejects stale menu actions after context changes`
- `Docs Paragraph preserves selection keyboard focus and releases listeners`
- `Docs Paragraph rejects document replacement inside a numbering allocation callback`
- `Docs Paragraph palette retains grid navigation and restores its launcher on Escape`
- `Docs Paragraph keeps open controls mounted across all languages`
- `Docs Paragraph saves list spacing shading and borders through the ribbon`
- `Docs Paragraph list galleries and spacing options open the existing dialogs`

Unit tests use real Tiptap editors and reject React imports from the Svelte group.
Browser tests exercise the integrated ribbon and saved DOCX output; the parent
integration runs them centrally after wiring the adapter into `Ribbon.tsx`.

Bar tabs draw thin vertical lines at their column-relative positions for the full
paragraph line height, including wrapped lines, in the editor and PDF; they never
advance tab characters. Acceptance: `Docs bar tabs draw full-height rules without advancing text`.
