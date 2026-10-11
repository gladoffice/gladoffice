<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF source lifetime

`DocumentState.sourceGeneration` increments synchronously at each `openBytes`
intent and on close. It remains stable across `replaceBytes`, undo and `setFile`,
including Save As. Callers capture it before asynchronous work to distinguish a
newly opened source from ordinary edits that replace the PDFium document wrapper.

Late open results are disposed and cannot replace a newer open or closed source.
Late open failures cannot clear a newer request's loading state. Closing clears
loading. Replacement captures both generation and live wrapper before reopening
bytes, and rejects a different generation, document wrapper or active open intent.

`replaceBytes(bytes, password?, assertCurrent?)` checks the optional operation
assertion after reopening, immediately before installing the candidate. Failed
assertions dispose the candidate and rethrow without touching the live source.
It returns the exact installed `PdfDocument`, or null when the captured source is
unavailable/stale. The operation pipeline must confirm this receipt before history
or dirty changes. The assertion is synchronous and must not mutate the store.

Acceptance criteria:

- `source generation starts at open intent and survives replacement and Save As`
- `late opens dispose their candidate without replacing a newer source`
- `late open failures do not clear a newer request loading state`
- `closing prevents late open and replacement results from resurrecting a source`
- `a newer open intent invalidates a replacement even while the old document is displayed`
- `replacement checks the operation assertion after reopening and returns the exact installed document`
- `failed replacement assertions dispose candidates and preserve the live source`

Candidate page inspection must succeed before disposing the previous document or
clearing history. A malformed replacement/open disposes only its failed candidate
and leaves the previous displayed source usable.

A `setFile`/Save As update during a same-session replacement keeps its new identity:
installation takes the latest file metadata and only replaces the PDF bytes.

## Undo and redo

Undo and redo are ignored while a document operation runs or the busy overlay is
shown (OCR, compression, page tools); they also hold the operation lock while
restoring, so no operation starts halfway through. The history step moves and the
document becomes dirty only after `replaceBytes` installs the snapshot. A refused
or failed replacement leaves history, redo and dirty state unchanged.

- `undo whose replacement is refused keeps the history step and the clean state`
- `redo whose replacement is refused keeps the redo step and the clean state`
- `undo during a running document operation is ignored and the operation commits`
- `undo while the busy overlay is shown is ignored`
