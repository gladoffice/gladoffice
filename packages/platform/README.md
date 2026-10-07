<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice browser platform

`@gladoffice/platform` is the browser-only operating-system boundary. Importing it opens no database, makes no network request, requests no permission, and loads no editor or WASM engine. Production code uses native browser APIs; no runtime dependencies, Electron, filesystem paths, `Buffer`, Node built-ins or remote services are required.

## Editor integration

Import `platform`, `EditorContext`, `EditorHandle`, `OfficeFile` and `EditorKind` from the package root. Editors export `mountEditor(container, context)`. Keep editor IDs stable across serialization, notify `context.onDirty`, and return serialized bytes from `EditorHandle.save()`; the shell decides when to persist or download them. Do not pretend that an unsupported desktop capability succeeded. Use `UnsupportedCapabilityError` or `unsupportedCapability(name)` for explicit errors and remove or disable irrelevant UI.

Use opaque `OfficeFile.id` values everywhere that desktop code used a path. `files.get(id)` reads the browser's imported/saved snapshot, not whatever a physical file has become in another application. Reopening through the picker reads fresh disk content. The platform never decodes or repacks document bytes. This preserves unchanged ZIP containers, unknown OOXML parts, compression choices, and binary contents exactly; edited engine serialization is the editor's responsibility.

`files.open({ accept: ['.docx', '.xlsx'], multiple: true })` uses native handles when available, otherwise a file input. Cancellation returns `[]`. `files.fromFile(file)` supports drag/drop. The same native handle reuses its browser ID; different files with identical names remain separate. `files.remove(id)` deletes only that browser copy, saved handle and recovery copy; it never deletes an original disk file.

`files.save(file, { saveAs: true })` prompts for a new destination when supported. Ordinary Save reuses a handle, including handles restored from IndexedDB. Save errors and denied permissions reject. Save-picker cancellation rejects `PlatformCancelledError`; use `isPlatformCancellation` to avoid an alarming error banner for a user cancellation. Neither cancellation nor failed native writes trigger a surprise fallback download.

A browser without File System Access starts a download. The returned `OfficeFile` alone does not prove persistence on disk. Inspect `files.lastSaveResult(id)`, or subscribe to `{ type: 'saved', result }`:

- `method: 'file-system'`: the writable stream was closed successfully.
- `method: 'download'`: the browser was asked to download the bytes. Show “Download started,” never “Saved in place.”
- `persistedLocally: true`: the IndexedDB transaction committed.

If the external write/download completes but updating IndexedDB fails, Save rejects `SavePersistenceError`, which carries `result` with `persistedLocally: false`. Report both outcomes accurately. Recovery remains intact if the failed transaction rolled back. Do not mark the document as fully saved solely because an external write was attempted.

`platform.subscribe` also reports storage/clipboard/permission errors and settings changes in the current platform instance. Subscriptions are scoped to the instance, not cross-tab broadcasts. Unsubscribe on disposal. Callers should show a single error rather than displaying both a rejected operation and its matching error event twice.

## Persistence and recovery

IndexedDB is the baseline for files, handles, settings and independent autosaves. It is supported by the target browser families and avoids requiring OPFS. There is no in-memory fallback that would falsely promise recovery. All successful writes wait for transaction completion. Quota, unavailable storage, cloning errors, aborted transactions and blocked schema upgrades remain visible.

Autosave never writes to the user's physical document and never overwrites the last saved/imported snapshot. Use `autosave.put`, `get`, `list` and `remove`. New unsaved documents are included in `autosave.list()` so recovery is not limited to recent files. A completed save removes a matching recovery copy atomically, while newer recovery bytes written during that save are retained. Save calls for a single ID are serialized; a failed save does not block later retries. Returned and incoming byte arrays are copied at boundaries to prevent engine buffer mutations from changing stored data.

Browser storage is origin-local, quota-limited and can be evicted or cleared. Private browsing may prevent persistence. GladOffice does not request persistent storage permission silently. A user-visible storage error means the app must keep the editor open and offer Save As/download. These local copies are convenience recovery, not a backup guarantee. No API keys are stored by this package automatically; AI code must apply the user's explicit key-storage choice.

## Clipboard and dialogs

`clipboard.readText()` and `writeText()` use the browser Clipboard API, so secure-context, focus and permission restrictions apply. Permission denial rejects rather than returning an empty string or reporting fake success. Dialog methods return the browser's actual confirm decision and complete only after alert dismissal.

## Testing

From this package run `npm test` and `npm run typecheck`. Unit tests cover exact binary bytes, sliced buffers, repeated opens, cancellation, native permission denial, interrupted writes, Save As retargeting, handles after reload, explicit download outcomes, quota failures, serialization ordering, autosave races, transaction rollback, structured-clone isolation and unavailable IndexedDB. Real-browser tests are under `tests/browser` and run with `npm run test:browser`; the test fixture is local-only and never imported by production.

See `ELECTRON-CAPABILITIES.md` for the desktop audit and honest browser capability disposition. Regenerate the static call inventory with `node packages/platform/tools/inventory-electron.mjs --write` from the repository root.
