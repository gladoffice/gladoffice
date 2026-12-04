<!-- SPDX-License-Identifier: Apache-2.0 -->

# Native atomic document saves

The desktop save command writes complete bytes into an exclusively created sibling
file, closes that file, and renames it over the destination. The rename is the only
step that modifies the destination. A failed creation, write or replacement must
leave the previous destination unchanged and remove only the temporary file owned
by that invocation.

Each invocation uses a distinct sibling name reserved with `create_new`; a stale
file, directory or symbolic link at a candidate name is a collision, not authority
to reuse it. Concurrent saves may finish in either order, but each published file
must contain one complete save. Never delete the destination before renaming, or
fall back to copying/truncating it when replacement fails. Native path values remain
OS strings, including non-UTF-8 names. The implementation uses the platform's
replacement rename semantics and closes temporary handles before renaming so it
also supports Windows. This promises atomic visibility on supported local file
systems, not ordering of simultaneous saves or crash durability on every filesystem.
Directory permission changes and malicious replacement of paths in a shared writable
directory are not a new security boundary supplied by this helper.

The replacement keeps the destination's permissions: before any byte is written, the
temporary file takes the permissions of the existing destination file (on Unix it is
created owner-only, `0600`, when it replaces a file, so a private file's bytes are never
readable by others even for a moment), so a private
`0600` file stays private and an executable script stays executable. This is best
effort (a file system without permission bits keeps its defaults); ownership is not
copied. On Windows a file's permissions are its ACL, which a rename would replace with
the folder's inherited entries: an existing destination is replaced with `ReplaceFileW`,
which keeps its ACL, attributes and streams (owner decision, 2026-12-04). A new
destination is renamed into place and gets the folder's defaults. A failed `ReplaceFileW`
falls back to the rename only where nothing can be lost: the destination is already gone
(`ERROR_FILE_NOT_FOUND`, `ERROR_PATH_NOT_FOUND`). Where it is still there (access denied,
`ERROR_UNABLE_TO_REMOVE_REPLACED`, a sharing violation, any other error) a rename would
drop its ACL and streams, so the save is refused, the temporary file removed and the
destination unchanged: "This file's permissions can't be kept — save under another name"
(owner decision, 2026-12-04; the native error starts `permissions-not-kept:`, which the
desktop adapter turns into the `permissions-not-kept` platform error and the shell into
`errorPermissionsNotKept`: `a replace failure falls back only where nothing can be lost`;
`a save whose file permissions cannot be kept is refused with its own code, the file
unchanged`). When it fails after removing the destination (`ERROR_UNABLE_TO_MOVE_REPLACEMENT`) or moving it to
another name (`ERROR_UNABLE_TO_MOVE_REPLACEMENT_2`), the complete temporary file is renamed
into place, and if that fails too it is kept and named in the error, never removed (review
r17). The destination is never truncated or rewritten in place. A
read-only destination refuses the replacement, so the temporary file stays writable and
can be removed. The Windows code needs the `windows` crate; the helper otherwise has no
Tauri dependencies.

The production helper has no Tauri dependencies and runs under `rustc --test` on Unix
(on Windows it needs the `windows` crate: `cargo test`).
Full Cargo tests, installed GUI save flows and macOS/Windows execution remain
separate acceptance gates.

Acceptance criteria:

- `creates and replaces complete documents`
- `failed replacement preserves the destination`
- `replacement keeps the destination permissions`
- `replacement keeps the destination's ACL` (Windows, in Windows CI)
- `a temporary file that cannot be renamed in after the destination went is kept`
- `a replace failure falls back only where nothing can be lost`
- `a private file's bytes are written only into a private temporary file`
- `missing destination parent reports a write failure`
- `concurrent saves publish complete documents without shared temporary files`
- `non UTF8 destination names are preserved`
- `temporary name collisions are skipped without touching their contents`
- `failed partial writes clean up only their owned temporary file`
- `relative destination names remain supported`
- `long destination names remain supported`
- `temporary name collision does not follow a symlink`
- `destination is never used as its own temporary file`
- `exhausted collisions leave every unowned file unchanged`

Focused command:

```sh
rustc --edition=2021 --test apps/desktop/src-tauri/src/atomic_save.rs -o /tmp/gladoffice-atomic-save-tests
/tmp/gladoffice-atomic-save-tests
```
