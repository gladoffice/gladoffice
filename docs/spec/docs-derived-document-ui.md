<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs derived document entry

View → New Window opens an unsaved copy of the current document through
`EditorContext.openNew(file)`. The shell already marks a derived document dirty.
The copy has a fresh file ID and keeps the source filename and format. A clean
source keeps its exact bytes; a dirty source includes the current edits. Copying
does not persist or acknowledge the source, rename it, reset its editor, clear its
dirty state, or alter undo history. The new byte array does not alias the source.
Markdown remains Markdown rather than exposing the temporary editing DOCX.

The existing bridge is `desktop.openNewTab(openPath?: string | null): Promise<void>`.
A nonempty argument from View identifies the current document, using its opaque
browser path (`id/name`) or `gladoffice:current-document` when it has no saved path.
This argument does not grant access to an operating-system path. The adapter
serializes its own current document and calls `context.openNew` once. The native
View caller must pass a nonempty sentinel for an open, pathless document.

Null or omitted arguments retain the existing New blank document event. A missing
`context.openNew` capability rejects a requested copy explicitly and never falls
back to a blank document. The API has no picker or cancellation result. Disposing
the source while a copy is being serialized cancels delivery; retained callbacks
from a disposed entry cannot open another document. Either a no-op completion or
a closed-document rejection is acceptable for that disposal cancellation.

## Acceptance criteria

- `Docs New Window derives a saved document without changing the source`
- `Docs New Window includes unsaved edits and preserves source undo and dirty state`
- `Docs New Window copies a pathless edited document through an explicit sentinel`
- `Docs New Window preserves Markdown source format and exact untouched bytes`
- `Docs New Window fails explicitly when the host cannot open derived documents`
- `Docs New Window cancels pending serialization and ignores stale callbacks after disposal`
- `Docs New Window keeps null and omitted arguments as blank-document commands`

The tests mount the real production browser entry, use its actual editor and
serialization, and inspect copied archives. Browser font/layout and local source
URL shims supply missing jsdom APIs. No production root, serializer, engine or AI
module is mocked; no provider request or platform write is performed.
