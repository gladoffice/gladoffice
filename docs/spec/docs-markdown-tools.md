<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Markdown editing tools

`web-svelte/MarkdownTools.svelte` adds the visual Markdown controls assigned to
Docs in MARKDOWN-HTML-058–063. It receives the existing editor, language, document
key and editing permission. The parent mounts it only for Markdown documents;
the component also requires the Markdown root identity and metadata extension.
It never creates another editor or parses another copy of the document.

The block selector exposes Text, Heading 1–6, Quote and Code block. Inline code,
bullet, ordered and task lists, task checked state and a divider have explicit
controls. Existing Docs ribbon controls continue to supply bold, italic, strike
and links. The framework-free `markdown-commands.ts` owns document semantics,
metadata, history and capability checks. Unsupported commands are disabled;
an active textbox, header or footer never redirects a Markdown action to the main
document. Read-only mode, destroyed editors and missing Markdown metadata disable
editing. Permission and lifetime are checked again when a command executes.

Typing `/` at a word boundary in an editable Markdown textblock opens a filtered
command list. Matching uses the command id, English search aliases and the live
translated label. Arrow keys wrap through enabled results, Enter executes the
highlighted command, and Escape dismisses without deleting text. Composition and
modified keys are left to the editor. The editor keeps focus while the menu is
open. Selection changes and document changes recapture the typed range; a stale
result cannot delete text in another selection, document or subeditor. Semantic
commands remove the query in the same undo step as the selected operation.

Slash commands include text, all headings, quote, code, lists, divider and the
existing Docs table, image and equation insertion paths. The parent supplies those
three insertion callbacks; their entries remain disabled when unavailable. A
callback receives the exact captured editor, document key, selection and live
`isCurrent` / `restoreSelection` guards. The query is removed before opening an
insertion dialog, matching the legacy menu. Async insertion and cancellation use
the existing dialog's history and lifecycle contract. Diagram and timing diagram
commands belong to Code & Text and are absent from this Docs menu.

A small gutter follows the hovered or selected top-level block. Add below creates
an empty paragraph containing `/` and opens the slash menu. The grip opens block
actions: add below, duplicate, move up, move down and delete. Keyboard users can
reach the same actions from the persistent toolbar grip. Escape restores focus to
the launcher, and outside press closes the menu. Dragging the grip reorders the
captured logical block before or after the block under the pointer; a drop at the
end moves it to the end. Only a drag started by this component can reorder its
editor. A content edit, permission change, document switch, active subeditor or
disposal invalidates a pending drag or menu. Keyboard movement remains available
as the equivalent operation. Compound Markdown blocks retain their core-defined
logical extent and do not split accidentally during reordering.

Menus and gutters use fixed viewport coordinates, clamp to the viewport and
reposition or close on scroll/resize; scrolling inside a menu (a long slash list)
keeps it open. Toolbar controls wrap on narrow screens and
use shared theme tokens. Language changes update labels in place across all 21
languages without replacing controls, editing content, selection or focus. RTL
languages use RTL control layout. Disposing the component removes its editor and
document listeners and restores editor accessibility attributes.

Acceptance criteria (test names):

- `Markdown block tools apply every block style and preserve single-step undo`
- `Markdown tools expose inline code lists task state and divider commands`
- `a window resized over the Markdown tools raises no error`
- `Markdown tools disable unsupported documents and active subeditors`
- `Markdown tools reject permission document and editor changes before activation`
- `Markdown slash commands filter and apply without leaving query text`
- `Markdown slash menu stays open while its own list scrolls`
- `Markdown slash keyboard navigation wraps and Escape preserves authored text`
- `Markdown slash commands ignore composition and modified keys`
- `Markdown slash commands refuse stale selection switches`
- `Markdown slash commands refuse stale document switches`
- `Markdown slash menu stays open while a save under another name ends`
- `Markdown stale controls cannot mutate a replacement editor`
- `Markdown equation insertion delegates to the current host without creating a second editor`
- `Markdown insertion callbacks receive captured guards and preserve cancellation semantics`
- `Markdown insertion entries are disabled without host capabilities`
- `Markdown block actions duplicate move delete and add below with undo`
- `Markdown block menus restore keyboard focus and dismiss outside`
- `Markdown block grips follow the hovered block rather than the selection`
- `Markdown block drags reorder only their captured current document`
- `Markdown pending block moves reject content edits and permission loss`
- `Markdown menus clamp to narrow viewports`
- `Markdown slash menus require a word boundary and show an empty result state`
- `Markdown host guards reject content selection permission and disposal changes`
- `Markdown tools switch all 21 languages without replacing controls or editor state`
- `Markdown tools remove listeners and accessibility state on disposal`
- `Markdown tools immediately disable commands when their editor is destroyed`

Component tests use the real Docs editor and Markdown metadata, including saved
Markdown semantics; they do not substitute command mocks for document behavior.

## Native root integration

`Docs.svelte` accepts an optional `markdown` boolean, defaulting to false. It mounts
the tools for a loaded Markdown document and keeps the existing editor instance.
The root supplies `vm.doc.parsed` as document ownership and requires an active,
editable main document outside read mode or protection. Existing metadata checks
still prevent a Markdown flag from enabling commands on a DOCX-only document.
BrowserDocs owns determining and passing the file-format flag.

The native main editor registers the Markdown typing keymap alongside its
metadata extension. Task Enter and code Enter preserve Markdown semantics and
undo boundaries. The keymap requires the current editable editor and an active
document outside loading, read mode and protection; metadata gates leave DOCX
typing unchanged.

Table and equation requests restore their captured selection, recheck ownership,
and open the controller's existing insertion dialogs. Their request guard remains
part of the dialog's permission until closing, so a document switch, Markdown
mode change, inactive root, stale selection or revoked permission cannot retarget
a modal that has not mounted yet. Closing clears only that dialog's captured
request; ordinary non-Markdown dialog entry points retain their existing behavior.

Image requests use the controller's existing image picker. Its optional caller
guard is checked before opening the picker, after picking and before and after
decoding through the shared image insertion helper. Existing no-argument callers
retain their behavior. Cancelled or obsolete results do not insert or refocus
another selection or document. Current picker errors use the existing status
surface; obsolete errors do not overwrite a newer document's status.

Mounted-root acceptance criteria:

- `Docs native root shows Markdown tools only for an explicitly marked document`
- `Docs native Markdown styles tasks and slash commands change serialized Markdown`
- `Docs native Markdown keyboard registration continues tasks and code with undo`
- `Docs native Markdown table insertion uses the existing dialog and saves a table`
- `Docs native Markdown equation insertion uses the existing dialog and saves math`
- `Docs native Markdown image insertion uses its own picker and saves embedded bytes`
- `Docs native Markdown image picker cancellation preserves the captured document`
- `Docs native Markdown image requests reject caret drift`
- `Docs native Markdown image requests reject permission loss`
- `Docs native Markdown image requests reject document replacement`
- `Docs native Markdown image requests reject inactive roots`
- `Docs native Markdown image requests reject Markdown mode changes`
- `Docs native Markdown image requests reject root disposal`
- `Docs native Markdown image decoding rejects later permission loss`
- `Docs native Markdown dialogs reject permission and Markdown mode changes`
- `Docs native Markdown refuses active subeditors and read mode`

Production mounting, browser props and browser acceptance remain parent work.
