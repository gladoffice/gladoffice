<!-- SPDX-License-Identifier: Apache-2.0 -->

# Native atomic document saves

The desktop save command writes complete bytes into an exclusively created sibling
file, closes that file, and renames it over the destination. The rename is the only
step that modifies the destination. A failed creation, write or replacement must
leave the previous destination unchanged and remove only the temporary file owned
by that invocation. The old deterministic `<destination>.gladoffice-tmp` name belongs
to the user if it already exists and must never be written, followed or removed.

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

The replacement keeps the destination's permissions: before the rename, the
temporary file takes the permissions of the existing destination file, so a private
`0600` file stays private and an executable script stays executable. This is best
effort (a file system without permission bits keeps its defaults); ownership is not
copied. On Windows, where the only permission is the read-only attribute, a
read-only destination already refuses the replacement, so the temporary file stays
writable and can be removed. A new destination gets the default permissions.

The production helper has no Tauri dependencies and runs under `rustc --test`.
Full Cargo tests, installed GUI save flows and macOS/Windows execution remain
separate acceptance gates.

Acceptance criteria:

- `creates and replaces complete documents`
- `preserves an unrelated legacy temporary sibling`
- `does not follow or remove a legacy temporary symlink`
- `failed replacement preserves the destination and unrelated siblings`
- `replacement keeps the destination permissions`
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
