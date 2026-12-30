<!-- SPDX-License-Identifier: Apache-2.0 -->

# Native atomic document saves

The desktop save command writes complete bytes into an exclusively created sibling
file, syncs and closes that file, and renames it over the destination. The rename is the only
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

The app killed in the middle leaves the earlier document, and the cut temporary file beside it.
On Unix the first save a run makes of a document removes such files of that document
(`atomic_save_unix.rs`): plain files of exactly the name such a save gives
(`.gladoffice-save-u<process>-<n>-<tag>.tmp`, the tag a hash of the document's
name), of the same user, more than a day older than the document just saved (both times are the volume's, and the day covers another computer's save on a shared folder),
whose process no longer runs on this computer. Another document's stays, as it may be the newest
whole copy, and so do those of a document saved empty. On Windows they stay, and their name has no `u`: there
such a file can be the only copy of the document (below), and a shared or synced folder can show it
to another system.
A computer switched off is different: a file system may write the new name before the bytes, and
the document is then empty or cut, so the temporary file is synced (`sync_all`) before it is
renamed. A sync that fails refuses the save as a failed write does, the document unchanged; a
volume that knows no such request (some network shares) takes the save without it. On Unix the
folder is synced after the rename, before the save answers, so the new name is on the disk too; a
refusal does not fail the save, whose document is in place. On Windows it is not: switched off right
after a save, the computer may come back with the earlier document, whole, or without a file that was
new. The CLI's writer syncs the file as well (`packages/cli/src/fs.ts`; `an output is on the disk before it takes the name; a sync
that fails leaves the old file`), not the folder. Not synced: a folder save's staged copies, which only hold room and
are removed before their files are replaced, and the list of granted files, which may be lost.

Directory permission changes and malicious replacement of paths in a shared writable
directory are not a new security boundary supplied by this helper.

The replacement keeps the destination's permissions: before any byte is written, the
temporary file takes the permissions of the existing destination file (on Unix it is
created owner-only, `0600`, when it replaces a file, so a private file's bytes are never
readable by others even for a moment), so a private
`0600` file stays private and an executable script stays executable. This is best
effort (a file system without permission bits keeps its defaults). On Unix it first takes the
owner and group, as far as the system lets this user: only root keeps another user's ownership,
and a member of the file's group keeps the group. On Linux it also takes the file's ACL, its
`user.` extended attributes and its SELinux label, and none of the entries the folder's default
ACL gives new files; file capabilities and integrity hashes end with the old content. When the group
is refused, the new one gets no more than others have, and the ACL goes; the mode is
as narrow where an ACL cannot be read or copied, as its group bits are then the ACL's mask. When the owner is
refused, the user, who is the new owner, may always read and write. An NFSv4 ACL is
treated as a local one (by reading, not tried on a server): the mode a Linux server sends has the
mask too. An SMB ACL is not copied. Known limit: a user or a group that a lost ACL shut out by name
has the rights of others afterwards; taking those away too would shut out more people. The mode is set last, so nobody has more in between. A refusal
of any of these never fails the save. macOS ACLs and extended attributes (Finder tags) are not
kept yet. On Windows a file's permissions are its ACL, which a rename would replace with
the folder's inherited entries: an existing destination is replaced with `ReplaceFileW`,
which keeps its ACL, attributes and streams (owner decision, 2026-12-04). A new
destination is renamed into place and gets the folder's defaults. `ReplaceFileW` is given
verbatim (`\\?\`, `\\?\UNC\…`) paths, so a temporary file's path past 260 characters is
never misread as a missing one (review r18). It is not one step: the old file moves aside,
then the new one moves in, so the app's own replacements take turns (two at once would
refuse or lose sight of the file), and another reader may find the file held or missing for
a moment, never partial. After a failure the destination is looked at
again (`symlink_metadata`, not followed), never judged from the error code:

- still there after access denied, a sharing or lock violation or
  `ERROR_UNABLE_TO_MOVE_REPLACEMENT` (5, 32, 33, 1176: what a scanner, indexer or sync
  client holding one of the files for a moment gives): `ReplaceFileW` is tried once more
  after 100 ms, and the result of that try is judged below;
- gone (moved aside by `ReplaceFileW`, error 1177, or removed by someone else):
  the complete temporary file is renamed into place, and if that fails too it is kept and
  named in the error, never removed (review r17);
- still there, on a volume without persistent ACLs (`GetVolumeInformationByHandleW` lacks
  `FILE_PERSISTENT_ACLS`) that cannot replace (`ERROR_INVALID_FUNCTION`,
  `ERROR_NOT_SUPPORTED`, `ERROR_INVALID_PARAMETER`: some network shares, WebDAV, virtual
  drives): a plain rename loses nothing, so the save renames (owner decision, 2026-12-04);
- still there and held by another program (`ERROR_SHARING_VIOLATION`,
  `ERROR_LOCK_VIOLATION`, or `ERROR_UNABLE_TO_MOVE_REPLACEMENT`, which with a backup name
  given leaves both files as they were): refused, "The file is in use by another program —
  try again" (native `file-in-use:`, platform `file-in-use`, shell `errorFileInUse`);
- still there otherwise (access denied, `ERROR_UNABLE_TO_REMOVE_REPLACED`, a volume with
  ACLs, any other error or a failure that is not a Win32 one): a rename would drop its ACL
  and streams, so the save is refused, the temporary file removed and the destination
  unchanged: "This file's permissions can't be kept — save under another name" (owner
  decision, 2026-12-04; native `permissions-not-kept:`, platform `permissions-not-kept`,
  shell `errorPermissionsNotKept`).

Only a Win32 HRESULT (`0x8007xxxx`) gives an error code (`a win32 code is read only from a
win32 hresult`; `a replace failure falls back only where nothing can be lost`; `replace
paths are verbatim`; `a save whose file permissions cannot be kept is refused with its own
code, the file unchanged`; `a save refused because another program holds the file has its
own code`).

`ReplaceFileW` is given a backup name, an unused sibling (`.gladoffice-save-<pid>-<n>.old`)
that is not created beforehand (an antivirus scan of a fresh empty file could make the
replace itself fail), so the old file is never left under a name Windows chose (error 1177
moves it aside and fails). Once the save is in place the backup is removed; a removal
stopped by a program holding the old file is tried once more after 100 ms, then the file is
left and logged. A refused save never removes a backup: if the replace moved the previous
version there (a sync client may have put a file back at the destination meanwhile) it is
kept and the error names it, without the refusal's code, as the app shows a coded refusal in its
own words, which name no file. When the temporary file cannot be renamed in after the
destination went, the error names the saved document and, if it exists, the previous
version, and both are kept.

The destination is never truncated or rewritten in place. A
read-only destination refuses the replacement, so the temporary file stays writable and
can be removed. The Windows code needs the `windows` crate.

On Unix a rename asks only for the folder's leave, so a save of a granted file first asks
whether the user may write the file it replaces (`faccessat`): a read-only file is refused, not
replaced. That refusal, and a read-only folder's or drive's on every system, starts with
`permission-denied:` (platform `permission-denied`, shell `errorPermissionDenied`), one for want of
room with `disk-full:` (platform `disk-full`, shell `errorDiskFull`; `a full disk refuses the save
with its own code`), and a failed write names the document, never its temporary file.

On Unix every step after the destination's folder is opened works relative to that folder's
handle (`folder.rs`): the destination is looked at once with `fstatat` (for the temporary
file's mode and the permissions it takes), the temporary file is made with `openat`, the
rename is `renameat` and the cleanup `unlinkat`. A save of a granted file opens that folder
refusing links and never follows a link in the destination's place (desktop-file-access.md,
Checked, then used); the app's own files open it as it is, and a destination that is a link
takes the permissions of the file it leads to (`an app file that is a link to a private file
stays private`). Windows works by path.

The production helper (`apps/desktop/native/core/src/atomic_save.rs`, called through the
addon) runs with the crate's tests (`cargo test -p gladoffice-desktop-core atomic_save`).
Full Cargo tests, installed GUI save flows and macOS/Windows execution remain
separate acceptance gates.

Acceptance criteria:

- `creates and replaces complete documents`
- `failed replacement preserves the destination`
- `a save killed in the middle leaves the earlier document` (Unix)
- `a save is on the disk before it takes the document's place` (Linux)
- `replacement keeps the destination permissions`
- `replacement keeps the destination's ACL` (Windows, in Windows CI)
- `a temporary file that cannot be renamed in after the destination went is kept`
- `a moved aside old file is removed once the save is in place`
- `a backup name is unused and never created`
- `a refusal keeps and names a previous version the replace moved aside`
- `a replace failure falls back only where nothing can be lost`
- `a replace that met a held file is tried once more`
- `a win32 code is read only from a win32 hresult`
- `replace paths are verbatim`
- `a long temporary path never drops the destination's ACL` (Windows, in Windows CI)
- `a save removes only the abandoned temporary files of killed saves` (Unix)
- `a temporary file that may be the only copy stays` (Unix)
- `a group that is not the file's gets no more than others and a new owner may write` (Unix)
- `an ACL goes and leaves no wider rights where the group is refused` (Linux)
- `a save keeps the file's group` (Unix)
- `a save keeps the file's ACL and extended attributes` (Linux)
- `a file without an ACL gets none from its folder` (Linux)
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
- `a checked save stays in the folder it opened` (Unix)
- `a read-only file or folder refuses the save and names the target` (Unix)
- `a save to a read-only file has its own code` (`packages/platform/tests/desktop.test.ts`)
- `an app file that is a link to a private file stays private` (Unix)

Focused command:

```sh
cargo test --manifest-path apps/desktop/native/Cargo.toml -p gladoffice-desktop-core atomic_save
```
