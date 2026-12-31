<!-- SPDX-License-Identifier: Apache-2.0 -->

# Desktop file access

The desktop app's page reads and writes files only through the app's own Rust
commands (`apps/desktop/native/core`, called through the addon behind the main process's IPC
gate, `apps/desktop/electron/gate.ts`). The Rust side decides which paths those commands
may touch; a path supplied by the page is never authority on its own.

## Granted paths

A path is granted when the user hands it to the app:

- the open and save dialogs, which run through the app's commands
  `pick_open_files` and `pick_save_file` (the page has no dialog of its own, so it
  cannot learn a path that Rust did not record);
- launch arguments of the first instance and of every later instance;
- files the operating system opens in the running app (the macOS open event);
- a file or document folder dropped on the window: the preload reads its path
  (`webUtils.getPathForFile`) and tells the main process on a channel the page cannot reach,
  so a `File` the page builds itself is never granted ([desktop-electron.md](desktop-electron.md),
  IPC calls).

Launch arguments and opened files are filtered the same way before they are granted:
only existing files count; directories and missing paths are dropped. The shell
chooses the editor from each file's name and bytes, including source code and
extensionless text. Unsupported files reach the shell's ordinary error message
instead of being silently discarded by a separate association whitelist.

`read_file` and `write_file` refuse every other path. A path matches when it
resolves now to a granted file (`..`, symbolic links), or names a granted file's own
name in the folder it resolves to while that name is not a link (a link a save replaced
with a file). A granted file that has since become a link matches only by what it leads to
now, and a link that leads nowhere matches nothing, so a save never replaces it without a
new grant, by a file grant or a folder grant alike
(`a folder grant does not match a link inside it that leads nowhere`); a symbolic link to
another file does not match, and neither does a path whose folder link has since been
pointed at another folder: the same path string then names another document (retro
review, 2026-12-02). Writing a granted path keeps it granted, so in-place save works after
the first save. Inside a granted document folder, letter case is folded only on Windows
and macOS and only when the differently cased folder is the granted one on disk: a
case-sensitive volume may hold `report.gladdoc` beside a granted `Report.gladdoc`.

The files and folders of one launch, one dialog or one open event are granted together
and the list is saved once for them.

Grants are kept in `granted-paths.json` in the app data directory and loaded on
start, so a file opened earlier can still be saved in place after a restart
(the platform restores its handle from IndexedDB, which only holds the path).
The list is bounded: it keeps at least the 1000 most recent grants. Paths restored by the
page are not granted again: only the Rust record counts. A folder is kept as it resolves, which
is what grants, and beside it as it was given (a link, a mapped drive), which only names it: a
folder dialog starts there and a drive that is gone is said so.

A folder picked in the folder dialog (`pick_folder`: a document folder's Save As, a git
folder) is granted with everything below it and kept across restarts, as git folders
need. So the main process refuses, before the grant, the file system's root, the home
folder and every folder above it, and a hidden folder (a name starting with `.`, or
`AppData` and `Library` in the home folder) or any folder inside one, compared after links
are resolved (security review, 2026-12-11). Cloud folders are the one exception in
`Library` (owner decision, 2026-12-17): a folder below `Library/CloudStorage` (Dropbox,
OneDrive, Google Drive; `~/Dropbox` links there) or below `Library/Mobile Documents` (iCloud
Drive, `com~apple~CloudDocs`) is allowed, never those two folders themselves, and the rest of
`Library` stays refused. The check runs on the resolved folder, so a link inside a cloud folder
that leads elsewhere in `Library` is refused. It says so in a native message, "Pick a
project folder instead" (the dialog words' `projectFolder`), and answers as a cancelled
pick. The folder granted, and answered to the page, is the resolved one that was checked,
so a link pointed at home later moves nothing. The comparison is the system's
(`apps/desktop/electron/paths.ts`): on Windows either slash, a drive's or a share's root
(`C:\`, `\\server\share`) as the root, and letter case folded on Windows and macOS.

Inside a granted folder, a path with a hidden name below the folder (`.git`, `.envrc`,
`.vscode/…`) is not granted: no folder command and no file command reads, writes, lists or
removes it (security review P2-3, 2026-12-11). A project folder's `.git/hooks` or shell
files would otherwise let a page script run code the next time the user works there. The
app needs none of them: a package folder's reader and writer skip dot-files
([gladdoc.md](../format/gladdoc.md), The folder form), and git folders reach `.git` in the
addon, not through the grants. `list_dir` names no hidden entry either: each one is listed
as `{ name: ".", kind: "other" }`, with no size, so the package code still counts it for its
listing limit and never takes the folder for empty. A file the user picked directly in a
dialog stays granted wherever it is. The rule is about names: a file Windows marks hidden by
its attribute, with no dot, is not covered.

### Checked, then used

A command resolves the path once when it is called, judges that resolved path against the
grants, then works on it, never on the path as the page wrote it: a link by what it leads to
now, anything else by its own name in its resolved folder (`Grants::check` and `check_folder`
return it). A save through a granted link therefore writes the file it leads to. The app's own
folders are judged on the same resolved path, not resolved again
(`the app's own folders are refused on the resolved path`).

The resolved path holds no link, so every command opens the resolved folder it works in
refusing a symbolic link anywhere in its path: `openat2`
with `RESOLVE_NO_SYMLINKS` on Linux, and where the kernel lacks it (before 5.6) or a sandbox
blocks it, a walk from the root that opens each folder relative to the one above with
`O_NOFOLLOW`; `O_NOFOLLOW_ANY` on macOS. On Linux the folder handle's real path
(`/proc/self/fd`) must then still be the resolved path. Every step after that works relative
to the handle (`folder.rs`), so a folder above it renamed or swapped for a link later moves
nothing:

- `read_file` and `read_file_range`: `openat` with `O_NOFOLLOW | O_NONBLOCK`, read only when
  the opened file is a regular one;
- a save: its temporary file is made with `openat` (`O_CREAT | O_EXCL | O_NOFOLLOW`), the
  replaced file's permissions are read with `fstatat`, the file is renamed into place with
  `renameat`, and a failed save's temporary file is removed with `unlinkat`, all in the folder
  it opened (`a checked save stays in the folder it opened`);
- `rename_file`: a granted file, no link, under another name in its own folder: a plain name with
  the same extension and no leading dot, so a page cannot turn a document into a script. The
  rename itself refuses a name that is taken (`renameat2` with `RENAME_NOREPLACE`,
  `renameatx_np` with `RENAME_EXCL` on macOS, `MoveFileExW` without its replace flag), and the
  new path is granted (`a file is renamed in its folder and never over another`);
- `file_size`: `fstatat` without following a link, so an entry that became a link is no file;
- `make_dir`: `mkdirat` in the opened parent (one folder at a time, as the package code asks);
- `list_dir`: `fdopendir` on the opened folder and `fstatat` for each entry;
- `remove_path`: the entry is taken by its own name in its resolved folder, never as
  resolved, so an entry that became a link is left (with `kind`) or removed as the link
  itself, never its target (`remove path leaves an entry that became a link and its target`).
  With the package root, the resolved root and the names between it and the entry must give
  the entry that was checked, or the entry is left (`a rooted removal only removes the entry
that was checked`); those folders are then opened from the root one at a time with
  `O_NOFOLLOW`, and one that is gone, no folder or a link leaves the entry
  (`a removal below a folder that became a link is skipped`), while any other failure fails
  the removal. It looks at the entry with `fstatat` and removes it with `unlinkat`. A granted
  folder itself is never removed, its name compared in letter case as the grants compare it.

A folder swapped for a link between the check and the use then fails the command, or leaves
the entry, instead of reaching another place (`a folder swapped for a link after the check is
not followed`, which swaps one for every command).

Win32 has no `openat`, so there the command holds the resolved folder instead: the check
resolves an existing path whole (an 8.3 short name is judged by its long one), and the command
opens that folder once to list it (share modes count only for a handle with data access)
without `FILE_SHARE_DELETE`, then checks that the handle is a folder whose real path
(`GetFinalPathNameByHandleW`) is the resolved path, compared as verbatim (`\\?\`) paths with
letter case folded. A junction or link anywhere in the path, or a folder moved while it was
opened, makes the real path differ and fails the command. While the handle is open, on NTFS
neither the folder nor a folder above it can be renamed or removed (FAT, exFAT and network
shares are not shown to keep the folders above in place), so the steps after it go by path
inside it: a read's file must have the real path it was asked for (a link or junction in its
place fails the read; the open itself follows, so a cloud file's placeholder, a reparse point
that is no link, still reads), a folder below that is a folder when looked at is held the same
way (a link or junction there is "not a folder", as on Unix), a save's
temporary file is made new (`CREATE_NEW` follows nothing), and `ReplaceFileW`, the rename,
`make_dir`, `list_dir` and `remove_path` work on names in the held folder. The tests run on
Windows CI only (desktop-ci.md; `folder.rs`): `a folder above a held one cannot be renamed`,
`a junction above a checked folder is refused` and `a read does not follow a junction or link
in the held folder` (all three passed there, 2026-12-22); the real-path comparison runs
everywhere (`a handle's real path must be
the checked one`). The Desktop suite runs the first one again on a FAT32 and an exFAT volume
and on a network share, which it makes for that (`a folder above a held one cannot be renamed
on other volumes`, `GLADOFFICE_TEST_VOLUMES`). After `\\?\` a `/` is a letter of the name to
Windows but a separator once the name is joined to its resolved folder, so such a name, never
resolved by the system, is not granted (`a verbatim path with a slash is not granted`: it could
be the 8.3 short name of a hidden file). The cost of holding: while one
command holds a folder, another program (or another command) cannot remove or rename that
folder, which only fails that other step for the moment. If Windows CI shows that holding does
not keep the folders above in place, the steps move to `NtCreateFile` relative to the held
handle instead.
Only a process that can already write in the granted folder can race it (the page cannot make
a link through the app), and the desktop app ships after Alpha web.

The folder a dialog starts in is not a grant: the page's hint for a Save As and the last
folder kept in `last-folder.json` only place the dialog
([desktop.md](desktop.md#dialog-start-folder)).

Nothing else grants a path. In particular the bridge endpoint never does: an outside
AI's saves are written by the CLI and its opens arrive as bytes
([browser bridge](browser-bridge.md#desktop-endpoint), Saving).

## Launch files

Launch arguments are resolved against the working directory of the instance that
received them, so `gladoffice report.docx` typed in another directory opens that
directory's file. An argument with `..` in it names the file in its resolved folder, so
`drafts/../Report.gladdoc` and `Report.gladdoc` are one document, never two tabs. The
arguments are read as the system gives them: a name that is not UTF-8 is skipped, never a
crash. The single-instance plugin hands a second launch's arguments to the running app with
`std::env::args`, which panics on such a name, so a launch with one starts itself again
without it before the plugin runs, and the other documents still arrive. The program's own
name (`argv[0]`) is never parsed or passed on: the relaunch runs `current_exe()` and names
itself `gladoffice` (`arg0`), so an executable reached through a link with an odd name, or
installed under a folder whose name is not UTF-8, relaunches too
(`a launch through a program name that is not utf8 relaunches without parsing it`). Where
that cannot be done (Windows, or a failed start), the app exits with a message naming the
cause, never reaching the plugin's panic. Files arriving before the page has asked for them wait in a
queue; the page drains it once after registering its listener. After that, each
delivery is an `open-files` event only. A page load starts queueing again, so a
reload never reopens earlier files and the queue never grows without bound.

`--connector <args…>` and `--mcp` are not launch files: the app forwards them to its
connector sidecar before launch-file handling and opens no window
([agent-connector.md](agent-connector.md#desktop-app)).

## Acceptance (test names)

- `grants admit only the granted file`
- `grants match the same file through dot segments and symbolic links`
- `grants refuse relative paths and unrelated siblings`
- `grants survive a restart through their saved list`
- `grants keep only the most recent paths`
- `a file grant does not follow a folder link that now leads elsewhere`
- `a folder grant folds letter case only for the same folder on disk`
- `files opened together save the granted list once`
- `a launch argument with parent segments names the folder as it is`
- `a launch argument that is not utf8 is skipped without a panic`
- `a second launch with a name that is not utf8 starts again without it`
- `a file grant does not follow the file once it became a link elsewhere`
- `a file grant does not match once the file became a link that leads nowhere`
- `a folder grant does not match a link inside it that leads nowhere`
- `a launch through a program name that is not utf8 relaunches without parsing it`
- `relative launch arguments resolve against the sending instance's directory`
- `files_the_system_opens_keep_only_existing_files`
- `system_and_launch_files_deliver_code_and_extensionless_text`
- `launch files queue only until the page drains them`
- `a page load queues again without replaying earlier files`
- `a picked folder is refused when it is the root, home or above it, or hidden` (`apps/desktop/electron/dialogs.test.ts`)
- `a picked folder is granted as the folder it leads to, as checked` (`apps/desktop/electron/dialogs.test.ts`)
- `a picked folder is refused on Windows and macOS in any letter case, a drive or share root included` (`apps/desktop/electron/dialogs.test.ts`)
- `Windows paths compare without letter case, by drive or share, with either slash` (`apps/desktop/electron/paths.test.ts`)
- `macOS paths compare without letter case, Linux paths with it` (`apps/desktop/electron/paths.test.ts`)
- `a granted folder does not admit hidden names below it`
- `a listing names no hidden entry but counts each`
- `a folder swapped for a link after the check is not followed`
- `remove path leaves an entry that became a link and its target`
- `a save through a granted link writes the file it leads to`
- `a hidden entry under a granted folder is refused, a picked dotfile and a package save are not` (`e2e/desktop/files.spec.ts`)
- `desktop pickers ask the native commands, not the dialog plugin`
