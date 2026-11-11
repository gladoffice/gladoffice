<!-- SPDX-License-Identifier: Apache-2.0 -->

# Initial document focus

Opening a document may focus its beginning only while that editor still owns the
initial focus request. A pointer press, key press, selection change, document
replacement or disposal cancels the request and its pending animation frame.

The shell hands focus to a new or opened document as soon as its editor frame has
mounted, which can be before the editor exists. Docs then gives its frame the focus first
(an element's focus alone leaves an unfocused frame without it) and focuses the editor if
it exists, so the request reaches the editor once it is ready: right after opening, before any click,
typing and every editor shortcut (Ctrl+F, Ctrl+B, Ctrl+Z, Ctrl+/, Ctrl+=) work, as in the
other editors.

The request focuses synchronously through the shell focus guard. It changes the
selection only after focus was actually granted. A rejected request cannot reset
the caret or leave a delayed library focus callback behind.

- `Docs initial focus preserves selection when the shell rejects focus`
- `Docs initial focus yields permanently to a user pointer selection`
- `Docs initial focus cancels its animation frame when the editor is destroyed`
- `Docs initial focus moves to the beginning only after acquiring focus`
- `Docs initial focus does not adopt a retained caret in an inactive frame`
- `Docs editor keys work right after a document opens, before any click`
  (`e2e/web/docs-commands.spec.ts`)
