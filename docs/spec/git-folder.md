<!-- SPDX-License-Identifier: Apache-2.0 -->

# Git folders

Owner decision, 2026-12-01: **Alpha, the desktop app only** (`apps/desktop`). The user turns on
history for a folder they choose; the folder becomes one git repository (a project, or a single
document). Every save there is a commit, version history reads the commits, and the documents
are kept unpacked so that git shows and merges their lines. Remote sync (push, pull, sign-in)
is **Beta**; there are no branches or merges in this version.

Related specs: [version-history.md](version-history.md) (the dialog this feature backs),
[desktop.md](desktop.md), [gladdoc.md](gladdoc.md) (Folder form, Package folders),
[gladsheet.md](gladsheet.md), the format pages [glad](../format/glad.md),
[gladdoc](../format/gladdoc.md), [gladsheet](../format/gladsheet.md) and
[gladmusic](../format/gladmusic.md).

## Words

The interface never says git, repository, commit, branch or HEAD. It says **history**,
**version**, **note** and **folder**. "Git folder" is the name in this spec and in the code
(`git-folder`), not in the UI.

## Turning it on

- **Where.** The Version history dialog, in the desktop app, for a document that is a file or
  a package folder on disk and is not in a git folder yet: one button, **Keep history in a
  folder…** (`data-command="dialog.version-history.git-folder"`). It is the opt-in control and
  the only new place where the feature starts.
- **What it asks.** The app's folder dialog (`pick_folder`, which grants the folder). The
  folder must hold the document (itself or below it); any other folder, and the document
  folder itself or a folder in it (a package is never its own history), is refused before
  anything is made, with "Pick the folder that holds {name}, or a folder above it." The
  repository is always found from the document's folder, never from inside a package.
- **One repository.** When the folder is inside a git repository already (`.git` in it or
  in a folder above it, as git finds it), that repository is used and nothing in it is
  changed by turning on. Otherwise the folder becomes a new repository: `.git` in it, and a
  `.gitattributes` with the lines the format pages give for `.glad`, `.gladdoc` and
  `.gladsheet` folders, committed alone as the first version ("Start history").
- **Remembered.** The app keeps the folders turned on in `git-folders.json` in its config
  folder. A document is in a git folder when its path is in one of them; its repository is
  the one git finds from the document.
- **Then** the document is saved at once (the first save below), so the dialog lists its
  first version.

- **Stop keeping history** (owner decision, 2026-12-01): in the same dialog, for a document
  in a git folder, also when it has no version yet (its first one failed)
  (`data-command="dialog.version-history.git-folder-stop"`). The app forgets
  the folder that holds the document (`git_folder_disable`): saves there no longer commit and
  keep local versions again, as anywhere else. The repository and its history stay as they
  are; turning on again picks them up. Clear all data (desktop.md, Updates and storage)
  forgets every folder the same way and never touches a repository.

## Saving in a git folder

- **Unpacked.** In a git folder `.glad`, `.gladdoc` and `.gladsheet` are saved in their folder
  form, a folder that keeps the extension (`report.gladdoc/`), whose files are exactly the
  ZIP form's entries, byte for byte (gladdoc.md, Folder form; the shared
  `writePackageFolder`). `.svg`, `.gladmusic` and every other format stay single files.
- **The first save of a ZIP-form package** in a git folder replaces the file with the folder
  of the same name, **only when the user agrees** (review fix, 2026-12-01): a plain Save asks
  first (title and button **Save as folder**, "In this folder with history, {name} is kept as
  a folder of the same name, so each change shows. Saving replaces the file {name} with that
  folder."). Declined, the save writes the file as it is (a single-file version) and the tab
  is not asked again this session; an AI's save never converts. Each document converts on its
  own save, never a whole folder at once (owner answer 5). The replacement never loses the
  file: the platform writes the folder into a new staging folder beside it
  (`stage_folder`: `.report.gladdoc.gladoffice-unpack-<unique>`, made new, never read as a
  document); then `replace_with_folder` renames the file aside
  (`.report.gladdoc.gladoffice-original-<unique>`), renames the folder into its place, puts
  the file back if that fails, and removes it only once the folder is in place; a failed
  write removes the staging folder and leaves the file. The tab's file is then the folder
  (`form: 'folder'`), as after a folder Save As.
- **Each save is a commit**, made after the save has written the files, as a version is kept
  today (version-history.md, What is kept), and a failure says so in a notice ("Could not
  keep a version of {name}: {error}"). **In order:** a save's write waits until the version
  of the save before it on the same document is made (`planGitSave` settles after it), so a
  commit always reads what its own save wrote. The commit holds **only the document's own
  path** (its file, or its folder's files), never other changes in the repository. Its
  entries change one by one: dot-files and dot-folders in a package (which the package code
  never writes) stay as committed. Each file goes in **git's form**, its clean conversion
  (`core.autocrlf`, the `.gitattributes` text, eol and filter settings), with its mode (an
  executable stays executable), so `git status` shows it clean. Git's index takes the same
  entries under git's index lock, read, changed and written in one go; its cached trees are
  dropped; an index that cannot be read is an error, never replaced, and nothing is
  committed. A save that changes no byte of the document makes no commit.
- **Limits.** A document over the package limits (20,000 entries, 2 GiB) is refused for
  history; one file's bytes are in memory at a time when it is committed.
- **The author** is git's `user.name` and `user.email` when the repository's or the user's
  git configuration has them; otherwise `GladOffice` with an empty e-mail address.
- **Not in the local store.** A document in a git folder keeps no IndexedDB version: its
  history is the repository's.
- **Save As** commits where the save went: into a folder with history it is a version there
  (the destination decides, checked after the write), out of one it keeps a local version.
  Export and copies make no commit, as they keep no version.

### Messages

Generated, never asked for (owner decision, 2026-12-01), one line:

| What                        | Message                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| A save of one document      | `Save: report.gladdoc` and, when the format says what changed, ` (pages 2, 5)`              |
| One commit of several files | `Save: 3 files`                                                                             |
| An AI edit                  | `AI: <the user's instruction>`, the instruction on one line, at most 72 characters with `…` |
| A restore                   | `Restore to <date time> version` (the version's time as Version history shows it)           |
| Turning on a new repository | `Start history`                                                                             |

What changed, from the entries the save changed (`commitSummary`):

- `.glad`: the pages by number in the document's order, `page 3` or `pages 2, 5`, from
  `pages/<name>.json` and the order in `document.json`; a page removed counts as
  `pages removed`; only `document.json` changed is `document`.
- `.gladsheet`: the sheets by name, `sheet Budget` or `sheets Budget, Q2`, each from the
  `#sheet` line of its `sheets/<sid>.gst` (`gstSheetName`, `@gladoffice/gladsheet/sniff`, the
  codec's own `key=value` reader); a removed sheet by its name in the version before.
- `.gladdoc`: the areas, in this order: `text` (`text/document.gdt`), `headers and footers`
  (another `text/` part), `comments`, `notes`, `styles`, `lists`, `pictures` (`media/`),
  `settings` (anything else).
- At most three names, then `and N more`. A single-file format has no detail.

### Save with note

Owner decision, 2026-12-01 (approved as extra UI):

- **Save with note…** in the File menu after Save As…, only for a document in a git folder
  (`data-command="file-menu.save-with-note"`; the shell offers the row and its label, as it
  offers Version history…). It asks for a short note in the shell's one dialog frame (title
  **Save with note**, one text field **Note**, **Save** and **Cancel**), then saves. The
  note becomes the commit's first line and the generated message its second paragraph
  (git's body, after the blank line), so the history shows the note and still says what
  changed. An empty note saves with the generated message alone.
- **Settings › Ask for a note when saving** (`gladoffice.gitFolder.askNote`), off by default,
  shown in the desktop app once a folder has been turned on. On, every Save of a document
  in a git folder (not autosave, not an AI edit) asks as Save with note… does; Cancel there
  cancels the save. In the note's field Enter saves; the × and Cancel cancel.

## AI edits

Each AI edit is its own commit. An AI edit is one run of the AI panel that changed the
document (`AgentSessionSnapshot.runs` gains a record or a record's parts grow when the run
ends). When it ends, the shell saves the tab if it is in a git folder and has changes, with
the message `AI: <the run's user message>`. A run that changed nothing makes no commit; an
Undo run of the panel is an edit like any other and is committed at the next save.

**An outside agent's edit** (the bridge, MCP; owner decision, 2026-12-01) is committed at
once as its own version, never folded into the next save: each `tab_execute` of a bridge
caller that changed the document (`ToolExecution.mutated`; a read changes nothing and saves
nothing) tells the shell (`WorkspaceControlHost.outsideEdit`). Once that agent's calls on
the document have rested for 1.5 s (`OUTSIDE_EDIT_REST_MS`, so one burst of calls is one
version), or at the latest 10 s after the first (`OUTSIDE_EDIT_MAX_MS`), or at once when its
run on the tab ends (`outsideEditEnd`), a tab still in a git folder with changes saves with
`AI: <agent> (<tools>)`, the agent being the connected clients' names (`outside agent` when
unknown) and at most eight distinct tools it called (`outsideAiMessage`). An agent that
saves the document itself in that time makes that save the version; an agent that writes
the file itself and marks the tab saved (the CLI's `live save`, `document_mark_saved` with a
path) has that file committed as its `AI: <agent> (save)` version when the path is in a
folder with history (the native side keeps its grant rules). Edits the user made in the tab
between an agent's calls are saved with that version.

## Version history in a git folder

The dialog of version-history.md, with its versions read from git:

- **The list**: the commits that changed the document's path, newest first (at most 200),
  each with its date and time and its message's first line (the note of Save with note, or
  the generated message) in place of the size. A version's **note** (below) shows under it.
- **What changed** (the "summary of what changed" of the owner's decision): the selected
  version's row shows one more line, the summary of what that version changed against the
  version before it, worded as the messages are (`commitSummary`), reading only the entries
  those words need (`summaryEntries`: a `.glad`'s `document.json`, a `.gladsheet`'s changed
  sheet files, of the version and, for what it removed, of the one before, `<id>^`), never
  the whole document. The list reads the notes of the versions it shows only.
- **Preview** opens the version's bytes in a new tab, as today; a package version is the
  folder's entries at that commit packed into the ZIP form (`packPackage`). A version over
  the package limits is refused before anything of it is loaded (sizes from the object
  headers).
- **Compare with current**, where the editor compares (Docs, PDF), hands it those bytes.
- **Restore** (review fix, 2026-12-01: the user's only copy is never overwritten unasked): a
  tab with unsaved changes first asks Save, Discard or Cancel, as closing does; then the user
  confirms ("Replace {name} on disk with the version of {time}? What is on disk now is kept
  as a version first.", button **Restore**). What is on disk now becomes a version first
  (`Save: <name>`) unless a version holds it already (another app may have changed it); if
  that fails nothing is written. Then the version is written and committed with
  `Restore to <date time> version`, and only once that write succeeded does the tab reopen on
  it, saved; a failed write leaves the tab as it was. The versions after it stay in the
  list, so a restore is undone by restoring the version before it.
- **Edit note…** (owner decision, 2026-12-01; approved extra UI): adds, changes or removes a
  short note on the selected version, in the same dialog frame as Save with note. Notes are
  **git notes** (`refs/notes/commits`): they survive, travel with the repository and change
  no commit, which a trailer could not without rewriting history. An empty note removes it.
- Nothing else: no branches, merges, authors or ids are shown.

## Opening

- A document folder opens from the desktop app's File › Open folder…, a dropped folder and
  Recent files, as today (gladdoc.md, Folder form), on every system.
- **macOS** registers `.glad`, `.gladdoc` and `.gladsheet` as document bundles: each type's
  exported declaration conforms to `com.apple.package` (`bundle.fileAssociations[].exportedType`
  in `tauri.conf.json`), so Finder shows such a folder as one document and opens it with the
  app. Windows and Linux have no bundles: the folder opens from the app.
- **Export as single file**: Save As › the ZIP type of the format ("GladOffice document
  (.gladdoc)", not the folder type) writes the packed file (`packPackage`); it is a copy and
  makes no commit.

## Large media

There is no LFS in this version. When a save in a git folder changes a file of the document
over **50 MiB** (a package entry, or a single-file document), a notice says: "{name} has a
large file ({size}). Its history keeps a full copy of each change, so the folder grows by
that much each time." once per file and session. The save and the commit go ahead.

## Code

- **Native, behind one interface.** `apps/desktop/src-tauri/src/git_folder.rs`: the trait
  `GitStore` (find or create the repository, the changes of a path, commit a path, the log of
  a path, read a path at a version, compare a version with its parent, set a note), the list
  of folders turned on, and the commands. `git_gix.rs` implements the trait with
  gitoxide (`gix`, MIT or Apache-2.0, pure Rust: nothing for the user to install;
  owner decision, 2026-12-01). The pinned version and its features are in `Cargo.toml`:
  no network or transport feature.
- **Commands** (every one confined to a folder turned on, inside a granted folder):
  `git_folder_enable(folder, document)`, `git_folder_disable(path)`, `git_folder_of(path)`,
  `git_changes(path)`, `git_commit(path, message)`, `git_log(path)`,
  `git_read(path, version, entries?)` (a version is an id, `HEAD` or `<id>^`; the files,
  framed as `u32` name length, name, `u32` size, bytes, little-endian),
  `git_compare(path, version)`, `git_set_note(path, version, note)`, `git_folders()`; and
  `stage_folder(path)` and `replace_with_folder(from, to)` in `package_folders.rs`. `gix`
  has the `attributes` feature for git's clean conversion (about 1.6 MB with the rest;
  desktop.md, Sizes, measured before it).
- **Platform**: `Platform.gitFolder` (`GitFolderHost`, `packages/platform/src/types.ts`), the
  desktop app's only, in `tauri-git.ts`; `SaveOptions.unpack` asks a save of a ZIP-form
  package to replace its file with the folder (`unpackInPlace`).
- **Shell**: `apps/web/src/git-folder/`: `messages.ts` (the messages and `commitSummary`, no
  platform), `commit.ts` (what a save commits, the large-file notice), `ai-commits.ts` (the AI
  hook), `shell.ts` (the glue: the save plan and its commit, the AI watch, the dialog's
  versions, notes, restore and turning on), one lazy chunk `git-folder`
  (`apps/web/config/shared-helpers.ts`) that only the desktop app loads, apart from
  `version-history`, so a browser's first save loads neither it nor the package-folder code;
  `prefs.ts` (the Settings key) stays with Settings. `saveTab` (`lib/workspace/save.ts`) takes
  `askNote` and `message`; the note field is `askText` in the shell's confirm dialog
  (`lib/dialogs.svelte.ts`).

## Strings

English in every dictionary for now (owner decision, 2026-12-01; the translations follow
through the usual process, `tools/i18n-untranslated.mjs` lists them): `gitFolderEnable`,
`gitFolderPickHolder`, `gitFolderLarge`, `saveWithNoteMenu`, `saveWithNote`, `saveNote`,
`versionEditNote`, `versionNote`, `settingsAskNote`, `gitFolderDisable`, `gitFolderUnpack`,
`gitFolderUnpackConfirm`, `gitRestoreConfirm`. The messages themselves are always English,
as git's own are.

## Review (Codex, 2026-12-01, on 6ddd133346)

All sixteen findings were checked; fixed as above unless noted:

- P1 1 (conversion could delete the only copy) and P1 2 (Restore overwrote the disk file
  unasked): fixed, Saving in a git folder and Version history in a git folder.
- P2 3 (save and commit race), 6 (Save As), 7 (index read error), 8 (dot-files), 9 (clean
  conversion and modes), 11 (unbounded agent bursts), 12 (a package as its own history
  folder): fixed.
- P2 4 (read-only agent calls saved the user's edits): fixed with `ToolExecution.mutated` and a
  recheck of folder and changes when the save fires. **Not taken:** tying the save to the
  mutation's revision. The editor reports its change counter after the tool's reply, so a
  revision taken at the reply is not the mutation's, and the check would drop real AI edits;
  the user's own edits between an agent's calls are saved with that version (AI edits).
- P2 5 (CLI save skipped history): fixed in `markSaved`: a path in a folder with history is
  committed; the native grant rules stay as they are, so no new destination is allowed.
- P2 10 (large loads): fixed natively (entries read on demand, limits from object headers,
  notes per listed version, one file at a time when committing). **Not taken:** streaming
  the shell's side of a save. The saved bytes are the editor's capture, already in memory;
  unpacking them once more for entry sizes and the summary stays within the package limits.
- P3 13–16: fixed (Stop in the empty state, Enter in the note field, removed sheet names and
  the shared `#sheet` reader, and tests that run the real save, restore and stop flows).

## Owner answers (2026-12-01)

1. Turning off: **Stop keeping history** in the Version history dialog (above).
2. The first commit of a new repository stays `Start history` with only `.gitattributes`.
3. Save with note keeps the note, a blank line, then the generated message.
4. The large-file warning stays at 50 MiB.
5. Each document converts to its folder on its own save; a folder is never converted at once.
6. File associations for `.glad`, `.gladdoc` and `.gladsheet` (double-click opening on every
   system) come with the desktop build of Alpha (A7, TODO.md), not in this change.
7. An outside agent's edit is its own `AI:` version at once (AI edits, above).

## Acceptance (test names)

Native (`cargo test`, `git_folder.rs`, `git_gix.rs`):

- `turning_on_makes_a_repository_with_gitattributes_or_uses_the_one_around_it`
- `a_commit_holds_only_the_documents_path_and_updates_the_index`
- `an_unchanged_document_makes_no_commit`
- `the_log_lists_the_versions_that_changed_the_document_newest_first`
- `reading_a_version_gives_the_folders_files_at_that_version`
- `compare_lists_the_entries_a_version_added_changed_and_removed`
- `notes_are_git_notes_set_changed_and_removed`
- `paths_outside_a_folder_turned_on_are_refused`
- `stopping_forgets_the_folder_and_keeps_its_history`
- `replace_with_folder_swaps_the_file_for_the_folder`
- `a_failed_replace_leaves_the_file_where_it_was`
- `tracked_dot_files_in_a_package_are_kept_by_its_saves`
- `files_are_committed_in_gits_form_and_mode`
- `an_index_that_cannot_be_read_is_never_replaced`
- `the_document_is_never_its_own_history_folder`

Shell, through the real save (`apps/web/tests/workspace-git-folder.test.ts`):

- `a save in a git folder commits with the generated message and keeps no local version`
- `a save outside a git folder keeps a local version as before`
- `Save As commits in the destination's history folder`
- `a save's write waits for the version of the save before it`
- `a ZIP package becomes its folder only when the user agrees; an AI save never converts it`
- `Restore asks first, keeps what is on disk as a version, and reopens only after the write`
- `Stop keeping history: later saves keep local versions and the history stays`

Shell (`apps/web/tests/git-folder-messages.test.ts`):

- `a save names the document and the pages, sheets or areas it changed`
- `several files are counted and an AI edit carries the instruction on one short line`
- `a note leads and the generated message follows`

Shell (`apps/web/tests/git-folder-commit.test.ts`):

- `a save in a git folder commits with the generated message and keeps no local version`
- `a save outside a git folder keeps a local version as before`
- `a large changed file is reported once`
- `an AI run that changed the document is committed with its instruction`
- `an outside agent's calls on a document become one version once they rest`
- `a busy outside agent still gets a version within the longest wait, naming a few tools`

Dialogs (`apps/web/tests/components/dialog-frame.test.ts`):

- `Enter in a note's field saves the note; the header's close and Cancel cancel it`

Gladsheet (`packages/gladsheet/tests/sniff.test.ts`):

- `a sheet name is read from the #sheet line as the codec writes it`

Control (`apps/web/tests/control.test.ts`):

- `a bridge caller's tab_execute tells the shell of an outside edit; the dock's does not`

Dialog (`apps/web/tests/components/version-history-git.test.ts`):

- `in a git folder the dialog lists the versions with their messages, notes and what changed`
- `Stop keeping history turns the folder off and keeps its versions`
- `a history folder with no version yet still offers Stop keeping history`
- `a file on disk outside a git folder offers Keep history in a folder`

File menu (`packages/ui/tests/file-menu.test.ts`):

- `File lists Save with note after Save As only for a document in a git folder`

Platform (`packages/platform/tests/platform-folders.test.ts`, `tauri-git.test.ts`):

- `a ZIP package unpacked in place becomes a folder with the same entries`
- `a version comes back as its files, a single file under the empty name`

Native (`package_folders.rs`): `replace_with_folder_swaps_the_file_for_the_folder`;
(`git_gix.rs`) also `a_document_that_turns_from_file_to_folder_is_committed_as_a_folder`;
(`git_folder.rs`) `files_are_framed_with_their_names_and_sizes`.

Desktop config (`node --test apps/desktop/scripts/document-folders.test.mjs`):

- `macOS declares the three document folders as packages`
