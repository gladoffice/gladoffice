<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Markdown semantic commands

`renderer/markdown-commands.ts` exposes framework-free, guarded commands for a
Docs editor carrying `MarkdownMetadata`. It operates on the existing Docs schema
and uses native ProseMirror transactions and history. It introduces no parser,
renderer, network loader or file lifecycle. The existing Markdown adapter remains
the serialization authority.

Stable IDs are `text`, `heading-1` through `heading-6`, `quote`, `code-block`,
`inline-code`, `bullet-list`, `ordered-list`, `task-list`, `task-toggle`, `divider`,
`add-below`, `duplicate`, `move-up`, `move-down` and `delete`.

`createMarkdownCommands(editor, canEdit, documentKey)` receives live getters and
returns `capture(position?)`, `state(target?)`, `canExecute(id, target?)`,
`execute(id, target?, options?)`, `move(source, beforeTargetOrNull)`,
`clearSlash(target, range)` and `dispose()`. Targets retain the exact document,
source identity, selection and logical block range. An explicit position captures
a block without changing selection. Active sub-editors, non-Markdown documents,
read-only changes, stale documents, invalid positions and disposed owners are
refused. No action falls back to a different editor.

The selected text blocks can become text, headings, quotes, fenced code or list
items. Existing surrounding Markdown containers remain associated with their
content; changing a list kind updates its item metadata and checkbox glyphs.
Code language is optional and remains attached to the code block. Inline code
supports a selected text range or the caret's stored mark; it replaces only the
text font, so a link (or emphasis) around the code stays. A divider is inserted
beside the current logical block, with an editable paragraph afterward.

Block add, duplicate, move and delete operate on logical top-level Markdown
blocks. A flattened quote or list moves with its contents; inline image fragments
remain one paragraph. Copies receive fresh container/group identities and no
reused DOCX patch anchors. Moving preserves the original identities and the
selection inside the moved content. Deleting the last block leaves an editable
empty paragraph carrying the same Markdown source identity.

Each successful semantic edit is one isolated undo step. `execute` accepts
`{ language?, range?, slash? }`: a validated slash query range is removed in the
same transaction as the command; `add-below` with `slash: true` inserts the slash
into its new paragraph in that transaction. `clearSlash` returns a fresh target
for host-owned insert dialogs. The host remains responsible for the external
insertion's asynchronous guard and undo grouping.

Acceptance criteria (test names):

- `Markdown commands convert text and all heading levels with one-step undo`
- `Markdown commands wrap quotes and retain nested list content`
- `Markdown commands convert fenced code with its language and preserve inline code`
- `Markdown inline code keeps the link it is applied to`
- `Markdown commands create and toggle tasks without orphaning list metadata`
- `Markdown commands switch bullet and ordered lists and preserve surrounding quotes`
- `Markdown commands insert dividers and editable blocks with atomic slash queries`
- `Markdown commands duplicate logical containers with fresh identities`
- `Markdown commands move logical blocks and keep the selected content`
- `Markdown commands delete whole logical blocks and retain an editable document`
- `Markdown commands guard captured documents, permissions and active sub-editors`
- `Markdown commands expose current state without changing the selection`
- `Markdown commands clear only the captured slash query for external insertions`
- `Markdown commands refuse lossy code conversions and invalid drag targets`
- `Markdown commands change grouped image paragraphs without losing references`
- `Markdown commands retain list continuations and nested items during kind changes`
- `Markdown commands retain ordered starts and remove obsolete code presentation`
- `Markdown commands use converter-compatible quote, task and code presentation`

## Integration and boundaries

`MarkdownCommandTarget` exposes `editor`, `state`, `documentKey`, logical
`from`/`to`/`index`, selected physical `leafFrom`/`leafTo`, and `explicit`.
Targets are opaque owner-bound objects; do not copy them. Ordinary selection
captures also require that selection to remain current. Explicit grip captures
can preserve a different editor selection while targeting their captured block;
the UI may additionally dismiss them on any selection change.

`MarkdownBlockState` exposes `kind`, `checked`, `language`, `inlineCode` and the
logical block range. Inspection remains available in read-only mode. Gate writes
and external insert launchers with `canExecute('add-below', target)`, not merely
`state(target)`. The live editor must still carry the same Markdown source ID.
`MARKDOWN_COMMAND_IDS` is the exported stable ID list.

Quote conversion wraps the complete logical top-level block. Text removes that
outer quote when present; otherwise text/heading/code conversion lifts a selected
list item while retaining its continuation paragraphs and nested children. List
kind changes keep the item's continuation structure and surrounding quotes.
Heading and text changes include all fragments of an inline-image paragraph.
Quote, task and code presentation uses the same document attributes and values as
the shared converter, including its monospace code font. Chrome theme tokens never
enter document content.

Code conversion refuses image placeholders and non-text inline atoms because
flattening them would lose references. Inline code requires a text selection in
one text block; a caret toggle sets stored marks for subsequent typing. Tables
and images support quote and structural block actions, while unsupported block
style changes return false. New geometry, source routing, diagram rendering and
math preview are outside this module.

## Markdown typing keymap

Register `MarkdownKeymap` from `renderer/markdown-keymap.ts` alongside
`MarkdownMetadata`. The app registers it only for a Markdown, text or HTML file, with whose
session it loads (`web/markdown-session.ts`). The extension runs only for documents with a Markdown source
identity, above the native Word Enter handlers. Live `canEdit()` and
`isCurrent(editor)` options guard ownership and loading; editor editability and
active sub-editor ownership are checked independently. Ordinary DOCX documents
keep their native key behavior.

The legacy WYSIWYG editor used Tiptap TaskItem with `nested: true`, and stock
CodeBlock keyboard options. The new tests run those same task/code extensions as
a behavior reference, alongside the enriched Docs schema:

- Enter splits task text into a fresh unchecked task. The first item's checkbox
  state remains unchanged. Continuation paragraphs and nested children follow
  the new item exactly as the structured list split does.
- Enter on an empty task exits a root list; a nested empty task lifts one level.
  Existing surrounding quote/list content remains associated with its source.
- Shift/Mod-Enter inserts a soft line break in a task, without creating a task.
- Enter inserts a newline inside a code block. Three consecutive Enter presses
  at the end remove the final two newlines and move into a body paragraph.
  Shift/Mod-Enter exits code without deleting its selected text. Arrow exit and
  Backspace behavior follows the legacy default code-block keymap.

Each edit preserves source identity and is one isolated undo step. IME candidate
confirmation and key code 229 bypass the keymap without preventing the browser's
composition default. Invalid or protected Markdown targets cannot fall through
into a native Word key that would corrupt their metadata.

Typing acceptance criteria (test names):

- `Markdown task Enter matches legacy checked-state splitting and undo`
- `Markdown task Enter replaces selected text and retains inline marks`
- `Markdown task splits keep continuation paragraphs and nested children`
- `Markdown empty task Enter matches legacy exit and nested lifting`
- `Markdown task modified Enter matches legacy soft breaks`
- `Markdown code Enter matches legacy newlines and selection replacement`
- `Markdown code triple Enter matches legacy exit and undo`
- `Markdown code modified Enter matches legacy exit without deleting content`
- `Markdown code arrow exits match the legacy boundary behavior`
- `Markdown code Backspace matches legacy clear-code behavior`
- `Markdown empty task exits preserve following and enclosing items`
- `Markdown empty code Backspace retains neighboring container content`
- `Markdown code ArrowDown selects existing content without adding history`
- `Markdown code newline retains the code font for continued typing`
- `Markdown task soft breaks preserve a selected checkbox marker`
- `Markdown typing refuses cross-block selections without deleting content`
- `Markdown typing leaves arrows and Backspace to cross-block selections and read-only views`
- `Markdown typing honors live permissions and main-editor ownership`
- `Markdown typing preserves IME confirmation without preventing its default`
- `Markdown typing leaves ordinary DOCX Enter behavior unchanged`

Enter on a cross-block selection in a task/code paragraph is consumed without
mutation; the keymap does not flatten unrelated containers. Arrows and Backspace
keep their native behaviour there, as Delete does, and arrows navigate even when
the document cannot be edited. Standard typing, native list
indentation and typing-based Markdown syntax recognition are outside this keymap.
