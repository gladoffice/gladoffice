<!-- SPDX-License-Identifier: Apache-2.0 -->

# Initial document focus

Opening a document may focus its beginning only while that editor still owns the
initial focus request. A pointer press, key press, selection change, document
replacement or disposal cancels the request and its pending animation frame.

The request focuses synchronously through the shell focus guard. It changes the
selection only after focus was actually granted. A rejected request cannot reset
the caret or leave a delayed library focus callback behind.

- `Docs initial focus preserves selection when the shell rejects focus`
- `Docs initial focus yields permanently to a user pointer selection`
- `Docs initial focus cancels its animation frame when the editor is destroyed`
- `Docs initial focus moves to the beginning only after acquiring focus`
- `Docs initial focus does not adopt a retained caret in an inactive frame`
