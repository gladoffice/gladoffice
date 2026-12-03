<!-- SPDX-License-Identifier: Apache-2.0 -->

# Desktop file access

The desktop webview reads and writes files only through the app's own Rust
commands (`apps/desktop/src-tauri/src/lib.rs`). The Rust side decides which paths
those commands may touch; a path supplied by the webview is never authority on its
own.

## Granted paths

A path is granted when the user hands it to the app:

- the open and save dialogs, which run through the app's commands
  `pick_open_files` and `pick_save_file` (the webview has no direct dialog
  permission, so it cannot learn a path that Rust did not record);
- launch arguments of the first instance and of every later instance;
- files the operating system opens in the running app (the macOS open event).

Launch arguments and opened files are filtered the same way before they are granted:
only existing files count; directories and missing paths are dropped. The shell
chooses the editor from each file's name and bytes, including source code and
extensionless text. Unsupported files reach the shell's ordinary error message
instead of being silently discarded by a separate association whitelist.

`read_file` and `write_file` refuse every other path. A path matches when it
equals a granted path or resolves to the same file (`..`, symbolic links); a
symbolic link to another file does not match. Writing a granted path keeps it
granted, so in-place save works after the first save.

Grants are kept in `granted-paths.json` in the app data directory and loaded on
start, so a file opened earlier can still be saved in place after a restart
(the platform restores its handle from IndexedDB, which only holds the path).
The list is bounded: it keeps at least the 1000 most recent grants. Paths restored by the
webview are not granted again: only the Rust record counts.

The folder a dialog starts in is not a grant: the page's hint for a Save As and the last
folder kept in `last-folder.json` only place the dialog
([desktop.md](desktop.md#dialog-start-folder)).

Nothing else grants a path. In particular the bridge endpoint never does: an outside
AI's saves are written by the CLI and its opens arrive as bytes
([browser bridge](browser-bridge.md#desktop-endpoint), Saving).

## Launch files

Launch arguments are resolved against the working directory of the instance that
received them, so `gladoffice report.docx` typed in another directory opens that
directory's file. Files arriving before the page has asked for them wait in a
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
- `relative launch arguments resolve against the sending instance's directory`
- `files_the_system_opens_keep_only_existing_files`
- `system_and_launch_files_deliver_code_and_extensionless_text`
- `launch files queue only until the page drains them`
- `a page load queues again without replaying earlier files`
- `desktop pickers ask the native commands, not the dialog plugin`
