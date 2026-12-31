<!-- SPDX-License-Identifier: Apache-2.0 -->

# Git folders

Owner decision, 2026-12-01: **Alpha, the desktop app only** (`apps/desktop`). The user turns on
history for a folder they choose; the folder becomes one git repository (a project, or a single
document). Every save there is a commit and version history reads the commits. Remote sync
(push, pull, sign-in) is **Beta**; there are no branches or merges in this version.

**Alpha scope** (owner decision, 2026-12-01, after four reviews): history is only **added to
and read**. The app never replaces, moves, rolls back or removes a file of the user's for
history's sake: each save commits a version (with Save with note…), Version history lists
them, and any version opens read-only (Preview) or as unsaved changes (Restore). **Beta** adds
the conversion of a package's ZIP file to its folder form (built 2026-12-31: From a file to its
folder), the one step that replaces a file of the user's; Restore in place on disk is still open.

Related specs: [version-history.md](version-history.md) (the dialog this feature backs),
[desktop.md](desktop.md), [gladdoc.md](gladdoc.md) (Folder form, Package folders),
[gladsheet.md](gladsheet.md), the format pages [glad](../format/glad.md),
[gladdoc](../format/gladdoc.md), [gladsheet](../format/gladsheet.md),
[gladaudio](../format/gladaudio.md) and [gladmusic](../format/gladmusic.md).

## Words

The interface never says git, repository, commit, branch or HEAD. It says **history**,
**version**, **note** and **folder**. "Git folder" is the name in this spec and in the code
(`git-folder`), not in the UI.

## Turning it on

- **Where.** The Version history dialog, in the desktop app, for a document that is a file or
  a package folder on disk and is not in a git folder yet: one button, **Keep history in a
  folder…** (`data-command="dialog.version-history.git-folder"`). It is the opt-in control and
  the only new place where the feature starts.
- **What it asks.** The app's folder dialog (`pick_folder`, which grants the folder), starting
  in the folder that holds the document ([desktop.md](desktop.md), Dialog start folder). The
  folder must hold the document (itself or below it); any other folder, and the document
  folder itself or a folder in it (a package is never its own history), is refused before
  anything is made, with "Pick the folder that holds {name}, or a folder above it." The
  repository is always found from the document's folder, never from inside a package. Any
  other refusal (filters, a document git ignores: below) shows the native reason.
- **One repository.** When the folder is inside a git repository already (`.git` in it or
  in a folder above it, as git finds it), that repository is used and nothing in it is
  changed by turning on. Otherwise the folder becomes a new repository: `.git` in it, and a
  `.gitattributes` with the lines the format pages give for `.glad`, `.gladdoc`,
  `.gladsheet` and `.gladaudio` folders (`GITATTRIBUTES`, `apps/desktop/native/core/src/git_gix.rs`; for
  `.gladaudio` its sounds `binary`, `project.json` `text eol=lf`, `mimetype` `-text`:
  gladaudio.md, Keeping a project in git), committed alone as the first version ("Start
  history"). The file is made only when nothing is there (`create_new`): never written
  through a link, even one that leads nowhere. A `.gitattributes` GladOffice wrote (it holds
  the first of those lines) that lacks lines a later format added gets them at the next save,
  committed alone ("Update file settings") before the save's commit, and only while the file
  is as the last version and the index have it: an edit of the user's, on disk or staged,
  waits for the user's own commit. Its other lines stay, and a `.gitattributes` of the user's
  own, or one that is a link (to a shared file outside the repository, say, or a dangling one
  when history is turned on), is never changed, and its target never made.
- **What a save commits of an audio project folder.** GladOffice owns only `mimetype`,
  `project.json` and `media/<16 hex>.<ext>` of a `.gladaudio` folder (gladaudio.md, The
  package): a commit stages additions, changes and deletions of those paths only, and every
  other path in the folder (a note the user tracked) keeps its tree and index entry. The
  ownership test comes first, on capture and on restore: a file GladOffice does not own is
  never opened, hashed or written into the object store, never counts toward a limit, and a
  compared version gives back only owned paths. A restored version packs only what the folder
  reader reads: `mimetype`, `project.json` and the sounds it names (a tracked note, or a
  `media/<hash>.cue` it does not name, is never packed into the project, so the snapshot opens as
  the folder does). The document's path is resolved one component at a time, each entry's mode
  checked before it is descended into, and the document's own entry is told a file or a folder
  by its mode; only a folder's `mimetype` is read, so neither a single-file version nor a file
  standing where a folder of the path went is loaded to compare it or to pick a Restore's
  entries. Other packages commit their serialized entries as the folder's whole
  subtree.
- **Remembered.** The app keeps the folders turned on in `git-folders.json` in its config
  folder. A document is in a git folder when its path, resolved (symbolic links, `..`), is in
  one of them, resolved too: a document reached through a folder link belongs to the folder it
  is really in. Its repository is the one git finds from the document. A tab restored from
  the last session, or opened again from Recent files, takes its file's stored handle back
  (`files.recall`) before every git lookup, so it finds its history before any save.
- **What is a document.** The native commands take a document file or a document folder (a
  `.glad`, `.gladdoc` or `.gladsheet` folder with its `mimetype` file) that the user granted;
  never another folder, and never a folder that holds one of the app's own folders, which a
  commit would copy into git.
- **A copied worktree.** A linked worktree counts only when its administrative folder
  (`.git/worktrees/<name>/gitdir`) names this folder's own `.git` file: a copy of a worktree's
  folder carries the same pointer, and its commits would move the original worktree's branch
  and index. Such a folder is refused ("This folder is a copy of another git worktree"). A
  backlink written relative to the administrative folder (`worktree.useRelativePaths`) is
  read from there. A `.git` file that names a repository kept elsewhere and is no worktree
  (`git init --separate-git-dir`) names no folder back, so a copy of the folder cannot be
  told from it: such a folder is refused too ("This folder's git data is kept elsewhere"),
  unless the repository names its folder (`core.worktree`, as a submodule's does). A `.git`
  that is a symbolic link (to a folder or a file) is git data kept elsewhere as well, and
  refused the same way: a copy that links the original's `.git` would move its branch. It
  is the `.git` of the worktree git discovery opened that is checked, never only the first
  one found walking up (an empty `drafts/.git` below a linked one is skipped by git).
- **Names git cannot hold as they are.** The walk of the document on disk skips a name that
  is not UTF-8, as the folder save keeps it as `other` and never reads it: it is never
  committed under a lossy name, nor merged with a file of that spelling; its index entry is
  left as it is, staged contents included (`a_staged_name_that_is_not_utf8_keeps_its_index_entry`).
- **Then** the document on disk is committed **as it is**: turning on writes nothing to the
  document, so the first version is exactly what the disk holds and unsaved changes stay in
  the tab for the user's own next save.
- **Stop keeping history** (owner decision, 2026-12-01): in the same dialog, for a document
  in a git folder, also when it has no version yet (its first one failed)
  (`data-command="dialog.version-history.git-folder-stop"`). The app forgets
  every folder turned on that holds the document (`git_folder_disable`; one can be inside
  another), and the dialog offers it also when the history cannot be read (moved, damaged),
  with the reason in a notice: saves there no longer commit and keep local versions again, as
  anywhere else. The repository and its history stay as they are; turning on again picks them
  up. Clear all data (desktop.md, Updates and storage) forgets every folder the same way and never touches a repository.

## Saving in a git folder

- **Forms.** A package in its folder form (`report.gladdoc/`, gladdoc.md, Folder form) is kept
  as its files, so git shows and merges their lines; a package in its ZIP form, `.svg`,
  `.gladmusic` and every other format are kept as one file each. A save writes the form the
  document has; the first one of a ZIP form then turns it into its folder (From a file to its
  folder). **Save As to the
  other form** of the same package (the type with the same extension, one with the folder
  flag and one without: the ZIP type of a folder document, or the folder type of a ZIP one),
  for a document in a git folder (looked up when it saves, never a cached mark), is a copy:
  it makes no version and the tab stays on its document, as an export does. Another type is
  a copy too, as everywhere ([shell.md](shell.md), Save as type).
- **A document reached through a link** (a symbolic link to a file elsewhere) is refused for
  history, at turning on and at every commit: git would name the link's target while the
  disk scan reads the link. A disk read that fails is an error, never an empty document.
- **Each save is a commit**, made after the save has written the files, as a version is kept
  today (version-history.md, What is kept), and a failure says so in a notice ("Could not
  keep a version of {name}: {error}"). A document's versions are made one after another.
- **The bytes the save produced.** The commit holds exactly what the save wrote, sent with it
  (`git_commit`'s body: a single file as the entry `''`, a folder's entries by name): for a
  folder, the entries as the folder writer left them (handed to the save's caller by
  `SaveOptions.onEntries` and dropped after the commit, never kept by the platform; with the
  CRLF line ends `writePackageFolder` keeps for a checked-out text file). What changed, and
  whether anything did, is that snapshot against the last version (`git_changes` takes the
  same files); the disk is never read again for it. Turning on, which has no save in hand,
  commits the disk.
- **Another program writing meanwhile** (owner decision, 2026-12-01): a program that writes
  the document while GladOffice saves it can have its bytes overwritten, as with any save in
  any editor. The app adds no check of its own for that (Alpha); the version always holds
  the bytes GladOffice wrote.
- **Only the document's path.** The commit holds the document's own path (its file, or its
  folder's files), never other changes in the repository. Its entries change one by one:
  dot-files and dot-folders in a package (which the package code never writes) stay as
  committed.
- **Raw bytes, no programs.** Each file is committed as its raw bytes: no clean conversion,
  no `core.autocrlf`, and no filter, so no program a repository configures ever runs (gix is
  built without its `attributes` feature). A repository whose attribute files
  (`info/attributes` in the repository's common folder, which linked worktrees share, and
  every `.gitattributes` from the root down to the document
  and inside it) mention `filter` or `working-tree-encoding` on any line that is not a
  comment cannot be kept that way, whatever paths the line names: no pattern matching of our
  own, and gix's matcher needs the feature that runs filters. The files are scanned as bytes
  (at most 1 MiB each), so a line after one that is not UTF-8 counts, and an attribute file
  that exists but cannot be read, or is not a file (a named pipe would keep the read
  waiting), is an error. Turning on is refused, and so is a commit, with
  "This folder's git settings convert these files with a filter or an encoding, so
  GladOffice does not keep their history." **Modes:** a tracked file keeps its mode (the
  index's, else the last version's), whatever the disk says (Windows, `core.fileMode=false`);
  a new file committed from disk takes the executable bit from disk on Unix.
- **The index and HEAD.** Git's index is locked and read; the document's visible entries in it
  are made the committed ones, and its cached trees dropped. An entry the save does not own
  is never changed (retro review round 5, 2026-12-03): the save owns the paths it wrote (the
  files it hands over) and the ones the last version held that the disk no longer has; every
  other path the disk still has, of any kind (a user's `notes.txt`, staged or not, a link put
  in its place, a folder), is kept: its index entry stays, staged contents included, and its
  last version stays in the tree (`a_file_the_save_keeps_keeps_its_staged_version`,
  `a_link_the_save_keeps_keeps_its_staged_version`); only an entry the commit now holds, one in
  the way of it, or one the last version held and the disk no longer has is changed. Whether a
  save changed anything compares only the paths it owns, so a kept path is no change (and is
  not listed as one): an unchanged save makes no commit and leaves the index alone, a staged
  edit of the document's own files included
  (`an_unchanged_save_beside_a_kept_file_keeps_the_staged_edits`). The new index is written into the lock file, and the lock is **held
  until HEAD has moved**: only then is it published. If HEAD cannot move (another git process
  holds the branch), the lock is dropped and the index is as it was, with nothing to put
  back; if publishing the index fails after HEAD moved, the error says so (the version is
  made; `git status` may show the document as changed until its next save). An index that
  cannot be read is an error, never replaced, and nothing is committed. Only the regular
  files' entries are replaced: a tracked link (or a submodule) in a package, which the package
  code never writes, stays in the index as it stays in the tree, unless a committed file now
  has its name, its name is now a folder of them, or a folder above it is now a committed
  file: one path never has two entries, and never a file and an entry below it, a tracked
  dot-entry included (a folder above it now a file goes before the dot-entry rule keeps it).
  Only the index entries under the document's path are looked at (a range found by prefix),
  for the conflict check as for the update, each checked against the saved names by its own
  name and its folders, never against every saved name.
- **Git's own work under way.** While the repository is in the middle of a merge, rebase,
  cherry-pick, revert or bisect, or the index holds the document's conflict entries, a save
  makes no version in git, keeps a local one and says so: a single-parent commit would mark the conflict resolved.
  The save itself has written; the user finishes git's work in git. Both are checked with
  the index lock held, so a merge that began while the save waited for it is seen.
- **Repositories a save leaves alone** (`git_repo.rs`; 2026-12-23). In each of these the save
  has written the document, no version is made in git, a local one is kept, HEAD, the branches and the index stay as they
  were, and the notice says why:
  - **No branch** (a detached HEAD): no branch would hold the version, so the next checkout, or
    `git submodule update`, would drop it. A submodule is in this state after a clone. Its
    history is still listed and read. On a branch, a document in a submodule keeps its history
    in the submodule's repository, and nothing around it is staged.
  - **A document folder that is a repository of its own** (it has a `.git`, as a submodule
    does), or one in a submodule that is not checked out: the repository around it would
    replace the submodule with the document's files.
  - **A folder a sparse checkout leaves out**, folded in a sparse index: the folded entry and
    the document's files would be in the index side by side, which git takes for damage.
  - **A branch that cannot be read** (a power cut can leave its file empty): an error, in the
    version list too, never taken for a repository with no version, whose next version would
    start a new history over the old one.
  - **Git data GladOffice cannot read** (damaged, SHA-256 objects, branches kept as a
    reftable): refused at turning on too, and never taken for no repository, so no second one
    is made inside it.
- **Files git ignores** (decision 2026-12-23) are never committed, nor written into git's data.
  Git's own rules hold (gitoxide's `excludes`): `.gitignore` in every folder up to the root,
  `.git/info/exclude`, and `core.excludesFile` or git's default global file. A file git
  tracks (it is in the index) stays tracked, whatever the rules say. A relative
  `core.excludesFile` is read from the repository's working folder, as git does. When git
  ignores a file of the document, the save has written the document, no commit is made (one
  without that file would restore a broken document), a local version is kept as for any file
  outside a history folder, and the notice ("Git ignores {path}, so versions of {name} are
  kept on this device, not in the folder's history.") comes once per tab until a version is
  committed again, not at every save. Turning history on for such a document is refused with
  the same reason, and so is its first version. One known difference, on the safe side: rules
  that ignore everything at the root but take a folder back (`/*`, then `!/build/`) in the
  user's global file make gitoxide ignore that folder's files too, which git would take. The
  files of a package folder are those its format lists ([gladdoc.md](gladdoc.md), Ownership),
  which are what a save hands over; any other ignored file in it (`Thumbs.db`, `.DS_Store`, a
  note) stops nothing and is left out of the version. A folder whose format lists nothing (a
  package it cannot read) has every file counted.
- **A refusal to turn on makes nothing.** Every check (the ignore rules, filters, the
  repository itself) comes before `.git` and `.gitattributes` are made. In a folder without a
  repository, git's rules are asked through an empty repository in the system's temporary
  folder with this folder as its working folder, removed at once. Git settings for
  repositories in one place (`includeIf "gitdir:…"`) hold only for the real one, so the rules
  are asked again once it is made, before the folder is remembered: a refusal then leaves the
  new `.git` there, the one exception. When the document is in a repository already (one
  inside the picked folder), that one is used and the picked folder gets none.
- **Versions are not signed**, also with `commit.gpgsign` on: signing runs an outside program
  (gpg or ssh), and GladOffice runs none (decision 2026-12-23).
- **Errors** give git's reason with its causes (the lock file that is in the way, a permission).
- **Limits.** A document over the package limits (20,000 entries, folders included, 2 GiB, 64
  folder levels) is refused for history, counted while the folder is walked, not after; a
  file is read from disk no further than the limit; a version's tree objects are checked by
  size before they are decoded, and its entries and levels counted as they are read. A save's
  framed files are counted as they are read too (20,000 at most), and a version is named by
  its id, `HEAD`, or one of them with a single `^`, nothing deeper.
- **Off the main thread.** The commands that read or write history run as async commands, one
  at a time in the order they came (a FIFO lock they wait on without holding a thread), and
  their git work runs on the blocking pool: a long walk never freezes the window or holds up
  the app's other requests. A command takes its place in the queue before it decodes its
  request (a save's framed files), so a history request sent after a large save is answered
  after it; the decoded files are moved to the blocking pool, never copied again.
- **The version a save is making** is made before the window closes, however the close is
  asked for (the shell's Close button, Alt+F4, the macOS window button, the taskbar): the
  tab is clean once the save has written, before its version is committed. The page arms
  the main process's close guard (`apps/desktop/electron/close-guard.ts`, through the
  `close_guard_arm` command, after it listens for `close-requested`); the main process holds
  every close request (Alt+F4 twice too) and tells the page once, which waits for its
  versions (`versionsSettled`, 10 s at most) and closes the window (`close_window_now`).
  The wait covers a save from its write until its version is queued (`holdVersions`), so a
  close right after Saved, while the destination's folder is still looked up, waits too; so
  does a close right after an outside agent's `live save`, which holds the close the same way
  until its version is queued (from before the tab is marked saved, in the control host's
  own path: `an outside agent's save marks the tab saved only inside the close hold`), and
  cancels only the pending version of the edits its bytes cover, never a later edit's: each
  pending version keeps the number of its last outside edit, the agent's bytes carry the
  number read before they were captured (kept with the delivered revision), and the save
  cancels the pending version only when that number covers it; without one it cancels
  nothing (`an outside save leaves a later edit's pending
version`; `an edit between the capture and the mark keeps its own version`). A
  page that never answers is closed by the main process after 12 s (a page that answers,
  `close_guard_answered`, asks about unsaved changes for as long as the user takes:
  desktop-electron.md, Unsaved changes on close); a reloaded page arms the guard again.
- **The author** is git's `user.name` and `user.email` when the repository's or the user's
  git configuration has them; otherwise `GladOffice` with an empty e-mail address, for the
  commit and for its reflog alike (a machine with no git identity at all can turn history on).
- **Not in the local store.** A document in a git folder keeps no IndexedDB version: its
  history is the repository's. The exception is a save git makes no version of (git's own work
  under way, a repository a save leaves alone, a file git ignores, an error), an outside agent's
  save too: unless it is over the local store's size limit (the notice says so), it keeps a local
  version, and closing the window waits for it too.
- **Save As** commits where the save went: into a folder with history it is a version there
  (the destination decides), out of one it keeps a local version. Export and copies make no
  commit, as they keep no version.

### From a file to its folder

A package saved in its ZIP form in a git folder becomes its folder under the same name, on its
own save (owner answer 5; decision 2026-12-31): git then shows and merges what changed inside it.

- **After the save, not in it.** The save writes the ZIP and its version is committed, as ever.
  Only when git took that version does the folder replace the file, and is committed as the
  next version, `Keep {name} as a folder`; a notice says so. So nothing is ever only in one
  place: the ZIP that goes is in the history, byte for byte, and no backup is kept beside it.
- **One step.** The folder is written whole beside the file (`.gladoffice-folder-<pid>-<n>`),
  every file, folder and name flushed to the disk; then the two change places in one step of the
  file system (Linux `renameat2` with `RENAME_EXCHANGE`, macOS `renameatx_np` with
  `RENAME_SWAP`). At every moment the name leads to the old file or the new folder, whole. The
  old file goes once that is on the disk; a computer switched off before may leave one hidden
  `.gladoffice-folder-…` entry, never the only copy.
- **Another writer.** The file must still hold the bytes the save wrote, looked at before and
  again once it is out of the way; if it does not, the two change back and the other program's
  file stays the document. A program that holds the file open and writes into it later writes to
  the removed file, as after any save.
- **Where there is no such step** the document stays a ZIP and every save works as before: on
  Windows, whose moves would leave a moment with neither under the name, and on file systems
  that refuse it (some network drives). The same when anything fails (a full disk): the next save
  that changes something tries again.
- **Left as files**: an audio project (its sounds are too large to copy at a save, and git keeps
  them whole in either form), a package over 256 MiB, a document reached through a link, and an
  outside agent's own save.
- **Permissions**: who may read or write the file may do so in the folder; its group only when the
  folder has the same group and the file no ACL. ACLs and extended attributes are not carried over, and on Linux the folder takes none from
  the one around it.

### Messages

Generated, never asked for (owner decision, 2026-12-01), one line:

| What                        | Message                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| A save of one document      | `Save: report.gladdoc` and, when the format says what changed, ` (pages 2, 5)`              |
| One commit of several files | `Save: 3 files`                                                                             |
| An AI edit                  | `AI: <the user's instruction>`, the instruction on one line, at most 72 characters with `…` |
| The save after a Restore    | `Restore to <date time> version` (the version's time as Version history shows it)           |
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
- `.gladaudio`: no detail in Alpha (`Save: interview.gladaudio`). Naming the tracks a save
  changed (`tracks Voice, Music`) needs the version before's `project.json`, which the
  commit does not read today; it comes with that read.
- At most three names, then `and N more`. A single-file format has no detail.

### Save with note

Owner decision, 2026-12-01 (approved as extra UI):

- **Save with note…** in the File menu after Save As…, only for a document in a git folder
  (`data-command="file-menu.save-with-note"`; the shell offers the row and its label, as it
  offers Version history…), from the moment history is turned on, in an editor of the page
  (Code & Text, say) as in an editor's frame: the tab's `inGitFolder` is state, so the page's
  File menu offer follows it. It asks for a short note in the shell's one dialog frame (title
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
run on the tab ends (`outsideEditEnd`), a tab with changes that is in a git folder **then**
(looked up afresh, never a cached mark) saves with `AI: <agent> (<tools>)`, the agent being
the connected clients' names (`outside agent` when unknown) and at most eight distinct tools
it called (`outsideAiMessage`). A save of the tab that completes in that time, the user's or
the agent's own, covers the pending edits: they make no version of their own afterwards
(`savedOutsideEdits`), so an edit the user makes after that save is the user's. While a save
of the tab is under way (its note or type being asked), the edits stay pending and fire
again once it is over; only a save that completes covers them, and only the edits noted
before it captured the document's bytes (`outsideEditsSeen`): one that arrives while it
writes stays pending and is its own version. An AI save
(`saveTab` with an AI message) outside a git folder writes nothing. An agent that writes the
file itself and marks the tab saved (the CLI's `live save`, `document_mark_saved` with a
path) has the bytes it handed over committed as its `AI: <agent> (save)` version when the
path is in a folder with history; the disk is not read for it, so no digest is needed. The
tab finds its history through that path afterwards (`Tab.outside`). Edits the user made in the
tab between an agent's calls, before any save, are saved with that version.

## Version history in a git folder

The dialog of version-history.md, with its versions read from git:

- **The list**: the commits that changed the document's path, newest first by commit time,
  also across a merged branch (at most 200; in a shallow clone the walk ends at its boundary,
  git's `shallow` list, whose commit counts as the one that made the document even when
  another ref brought its parent along, in the list, its summary and its notes alike; a
  commit outside that list whose parent is missing is a broken repository, reported as an
  error, never shown as the start of history),
  each with its date and time and its message's first line (the note of Save with note, or
  the generated message) in place of the size. A version's **note** (below) shows under it:
  its first 500 characters (then `…`); a note over 64 KiB, which only another program can
  write, is not loaded and shows as `…`. Such a note is marked cut (`noteCut`) and **Edit
  note…** is off for it, so the shortened text never replaces the whole note.
- **Local versions** newer than the document's first listed commit, or all of them when it has
  none, stand among the commits by their time, as rows of version-history.md: they are the saves
  git made no version of, and stay listed after git takes versions again. Older ones stay out, as
  the folder's history took their place.
- **What changed** (the "summary of what changed" of the owner's decision): the selected
  version's row shows one more line, the summary of what that version changed against the
  version before it, worded as the messages are (`commitSummary`), reading only the entries
  those words need (`summaryEntries`: a `.glad`'s `document.json`, a `.gladsheet`'s changed
  sheet files, of the version and, for what it removed, of the one before, `<id>^`), never
  the whole document. The list reads the notes of the versions it shows only. One commit can
  change several documents: a summary belongs to the document's path and the commit, and a
  result for an earlier selection is dropped.
- **Preview** opens the version's bytes in a new tab, **read-only** (`Tab.readOnly`, the
  editor's own read-only state the shell already sets for a file open in another window; an
  editor without one, such as SVG, is made `inert`, so it takes no input at all, the same
  for a file open in another window); a local version's Preview stays an editable copy, as
  today. A package version is
  the folder's entries at that commit packed into the ZIP form (`packPackage`, which drops a
  final newline a checkout gave `mimetype`, as a folder's open does). A version over
  the package limits is refused before anything of it is loaded (sizes from the object
  headers); the native side frames one blob at a time into its answer.
- **Compare with current**, where the editor compares (Docs, PDF), hands it those bytes.
- **Restore** (Alpha scope, owner decision, 2026-12-01) changes nothing on disk. As a local
  Restore does (version-history.md), the tab reopens on the version with its own file and
  name, unsaved (asking about unsaved changes first, as closing does), marked
  (`Tab.asks`, shell.md, Save state). Each plain Save first asks "Replace {name} on disk with the version
  of {time}? It becomes the next version." (**Save**, **Cancel**); declined, or cancelled
  later (its note, its write), nothing is written and the mark stays, so the next Save asks
  again. The mark goes only once a save of the tab has written. That save is an ordinary
  save of the document's own form (a folder document writes its folder, a ZIP one its file,
  whatever form the version was kept in), and its version's message is
  `Restore to <date time> version`. The question is asked also when the folder stopped
  keeping history since the Restore. Later saves are ordinary saves. So a restore is undone by
  restoring the version before it, and no file is replaced, moved or rolled back for it. The
  mark is kept with the session's tabs, the recovery copy and a tab reopened by Inspect document,
  so a tab recovered after a restart still asks.
- **Edit note…** (owner decision, 2026-12-01; approved extra UI): adds, changes or removes a
  short note on the selected version, in the same dialog frame as Save with note. Notes are
  **git notes** (`refs/notes/commits`): they survive, travel with the repository and change
  no commit, which a trailer could not without rewriting history. An empty note removes it.
  A note is set only on a version the list shows for the document: never another document's
  commit, nor one on a branch the current history does not hold.
- Nothing else: no branches, merges, authors or ids are shown.

## Opening

- A document folder opens from the desktop app's File › Open folder…, a dropped folder and
  Recent files, as today (gladdoc.md, Folder form), on every system.
- **macOS** registers `.glad`, `.gladdoc`, `.gladsheet` and `.gladaudio` as document bundles: each type's
  exported declaration conforms to `com.apple.package` (`mac.extendInfo` in `apps/desktop/electron-builder.json`,
  merged into the app's `Info.plist`), so Finder shows such a folder as one document. A double-click opens
  one through the file associations (owner answer 6; desktop.md, File associations): the
  open event hands it over as a document folder. Windows and Linux have no bundles: the
  folder opens from the app, or from its path on the command line.
- **Export as single file**: Save As › the ZIP type of the format ("GladOffice document
  (.gladdoc)", not the folder type) writes the packed file (`packPackage`); it is a copy and
  makes no commit, and the tab stays on its folder.

## Large media

There is no LFS in this version. When a save in a git folder changes a file of the document
over **50 MiB** (a package entry, or a single-file document), a notice says: "{name} has a
large file ({size}). Its history keeps a full copy of each change, so the folder grows by
that much each time." once per file and session. The save and the commit go ahead.

## Code

- **Native, behind one interface.** `apps/desktop/native/core/src/git_folder.rs` (called
  through the addon as async tasks, [desktop-electron.md](desktop-electron.md)): the trait
  `GitStore` (find or create the repository, whether it can keep a document as raw bytes,
  what a save's files change, commit a path, the log of a path, read a path at a version,
  compare a version with its parent, set a note), the list of folders turned on, and the
  commands. `git_gix.rs` implements the trait with gitoxide (`gix`, MIT or Apache-2.0, pure
  Rust: nothing for the user to install; owner decision, 2026-12-01). It writes nothing in
  the working folder but a repository's `.gitattributes`. `git_repo.rs` finds the repository
  and says whether a version may be added to it now. The pinned version and its
  features are in `Cargo.toml`: `sha1`, `index` and `excludes` (the ignore rules: 24 KB, the
  crates `gix-ignore` and `gix-worktree`) only, no network, transport or
  `attributes` feature (desktop.md, Sizes). Its integration tests (`git_gix_tests.rs`) run on
  real repositories in temporary folders with real files; `git_gix_states_tests.rs` has the
  git program make them and leave them in the states a user's can be in, and read them back.
- **Commands** (every one confined to a folder turned on, inside a granted folder):
  `git_folder_enable(folder, document, entries?)` (the files a package folder's format lists,
  read by `packageFolderNames`), `git_folder_disable(path)`, `git_folder_of(path)`,
  `git_changes` and `git_commit` (the path, and the commit's message, as arguments; the
  save's files as the raw body, framed as `git_read` frames them; an empty
  commit body for the disk, with `entries` as `git_folder_enable` takes them), `git_log(path)`, `git_read(path, version, entries?)` (a version
  is an id, `HEAD` or `<id>^`; the files, framed as `u32` name length, name, `u32` size,
  bytes, little-endian), `git_compare(path, version)`, `git_set_note(path, version, note)`,
  `git_folders()`.
- **Platform**: `Platform.gitFolder` (`GitFolderHost`, `packages/platform/src/types.ts`), the
  desktop app's only, in `desktop-git.ts`, which `desktop.ts` imports on the first call (a
  small chunk with no imports, out of every first open); `SaveOptions.onEntries`, a package folder's entries
  as its save left them, handed to the caller; `files.recall(id)`, a stored handle taken back for a restored tab.
- **Shell**: `apps/web/src/git-folder/`: `messages.ts` (the messages and `commitSummary`, no
  platform), `commit.ts` (what a save commits, the large-file notice), `ai-commits.ts` (the AI
  hook), `shell.ts` (the glue: the save plan and its commit, the AI watch, the dialog's
  versions, notes, Restore and turning on), one lazy chunk `git-folder`
  (`apps/web/config/shared-helpers.ts`) that only the desktop app loads, apart from
  `version-history`, so a browser's first save loads neither it nor the package-folder code;
  `prefs.ts` (the Settings key) stays with Settings. `saveTab` (`lib/workspace/save.ts`) takes
  `askNote` and `message`; the note field is `askText` in the shell's confirm dialog
  (`lib/dialogs.svelte.ts`).

## Strings

In every dictionary, translated ([i18n.md](i18n.md), Translation process): `gitFolderEnable`,
`gitFolderPickHolder`, `gitFolderLarge`, `gitIgnoresDocument`, `saveWithNoteMenu`,
`saveWithNote`, `saveNote`, `versionEditNote`, `versionNote`, `settingsAskNote`,
`gitFolderDisable`, `gitRestoreConfirm`.
The messages themselves are always English, as git's own are; so are the native errors.

## Reviews (Codex, 2026-12-01)

Four reviews, on 6ddd133346, 84533a6e46, 52723d2d8b and 5bd1749453. The first three were
fixed in place (read-only agent calls, the CLI's save, Save As, dot-files, modes, raw bytes
and no filter program, the note field, real-repository tests); their fixes for replacing
files on disk (compare-and-swap conversion and Restore, backups, a disk digest for
automatic writes) kept finding new races. **The fourth review narrowed Alpha** (owner
decision, 2026-12-01): Restore in place, the ZIP-to-folder conversion and their staging,
rollback, backups, digests and name checks are gone, so their findings went with them; what
remains was fixed simply: the index lock held until HEAD moves, the commit's bytes the
save's own (a folder's as written), the fallback identity in the reflog, a restored tab's
handle recalled, limits counted while walking, attribute files scanned as bytes, a CLI save
committed from the bytes it handed over, Save As to the other form a copy, and test names
that say what they assert. Two parts of the first review were not taken, with reasons:
tying an outside agent's save to the mutation's revision (the editor reports its change
counter after the tool's reply), and streaming the shell's side of a save (the capture is
already in memory). **The fifth review** (on ca9e6401aa, 8 P2 and 2 P3) accepted the Alpha
Restore and was fixed in place: the Restore mark kept until a save has written, a document
reached through a link refused, Save As's copy decided by the same package's other form and
fresh membership, `info/attributes` from the common folder, an outside agent's edits kept
pending during a save, the folder entries handed to the caller and not kept, notes capped,
a git Preview read-only, the change summary keyed by path and commit, and two tests made to
reach their named outcomes. Its re-check (on 34586208a0, 4 P2): the Restore mark kept across
a restart, an outside agent's edits requeued when a save starts during the folder lookup, an
editor without its own read-only state made inert, and a cut note not editable.

## Owner answers (2026-12-01)

1. Turning off: **Stop keeping history** in the Version history dialog (above).
2. The first commit of a new repository stays `Start history` with only `.gitattributes`.
3. Save with note keeps the note, a blank line, then the generated message.
4. The large-file warning stays at 50 MiB.
5. Each document converts to its folder on its own save; a folder is never converted at once
   (built 2026-12-31: From a file to its folder).
6. File associations for `.glad`, `.gladdoc`, `.gladsheet` and `.gladaudio` (double-click opening on every
   system) come with the desktop build of Alpha (A7, TODO.md), not in this change.
7. An outside agent's edit is its own `AI:` version at once (AI edits, above).
8. Alpha only adds to and reads history; Restore in place and the conversion are Beta
   (above), and another program's write during a save is the limitation every save has.

## Acceptance (test names)

From a file to its folder (`to_folder_tests.rs`, Linux and macOS; `platform-folders.test.ts`;
`workspace-git-folder.test.ts`):

- `a_file_becomes_its_folder_and_nothing_else_is_left`
- `a_full_disk_at_any_step_leaves_the_file_or_the_folder_whole_and_nothing_half_made`
- `a_computer_switched_off_at_any_step_has_the_file_or_the_folder_whole`
- `what_another_program_writes_meanwhile_stays_the_document`
- `a_file_that_is_not_what_was_saved_is_left`
- `a_name_that_leads_out_of_the_folder_or_is_hidden_is_refused`
- `a_private_file_becomes_a_private_folder`
- `a_granted_file_is_a_granted_folder_afterwards`
- `a file that becomes its folder is saved into the folder from then on, after a restart too`
- `is kept as that file first, then becomes its folder, the next version`
- `stays that file when it cannot be replaced, which is tried again, or the disk has no way, which is not`
- `stays that file when git kept no version of it`

Native, on real repositories in temporary folders (`cargo test`; `git_folder.rs`,
`git_gix_tests.rs`):

- `turning_on_makes_a_repository_with_gitattributes_or_uses_the_one_around_it`
- `a_history_folder_made_before_a_format_gets_its_gitattributes_lines_at_the_next_save`
- `a_gitattributes_that_links_to_a_file_outside_is_never_updated`
- `with_no_git_identity_a_first_commit_is_made_as_gladoffice`
- `a_commit_holds_only_the_documents_path_and_updates_the_index`
- `an_unchanged_save_makes_no_commit`
- `the_log_lists_the_versions_that_changed_the_document_newest_first`
- `reading_a_version_gives_the_folders_files_at_that_version`
- `compare_lists_the_entries_a_version_added_changed_and_removed`
- `notes_are_git_notes_set_changed_and_removed`
- `paths_outside_a_folder_turned_on_are_refused`
- `stopping_forgets_the_folder_and_keeps_its_history`
- `a_document_that_turns_from_file_to_folder_is_committed_as_a_folder`
- `a_staged_file_that_becomes_a_folder_leaves_a_valid_index`
- `tracked_dot_files_in_a_package_are_kept_by_its_saves`
- `files_are_committed_as_their_raw_bytes_and_tracked_modes_stay`
- `a_mode_only_change_is_a_version_in_the_log`
- `an_index_that_cannot_be_read_is_never_replaced`
- `the_document_is_never_its_own_history_folder`
- `a_repository_that_filters_the_documents_files_is_refused_and_runs_nothing`
- `a_linked_worktree_reads_the_shared_info_attributes`
- `a_document_reached_through_a_link_is_refused_and_its_target_kept`
- `a_long_note_is_listed_short_and_a_huge_one_is_not_loaded`
- `a_commit_holds_the_bytes_the_save_produced`
- `a_saves_framed_files_are_read_back_or_refused_when_cut_short`
- `a_failed_head_update_leaves_the_index_untouched_and_unlocked`
- `a_document_past_the_folder_limits_is_refused_while_it_is_walked`
- `saves_one_after_another_each_commit_their_own_bytes`
- `a_copied_worktree_is_never_taken_for_the_one_it_was_copied_from`
- `a_save_during_a_merge_or_with_conflicts_makes_no_version`
- `turning_on_never_follows_a_dangling_gitattributes_link`
- `an_attributes_file_that_is_not_a_file_is_refused_without_waiting`
- `a_version_names_at_most_its_parent_and_never_recurses`
- `a_tracked_link_in_a_package_stays_in_the_index_after_a_save`
- `the_log_of_a_shallow_clone_ends_at_its_boundary`
- `a_note_is_set_only_on_a_version_of_the_document`
- `the_log_lists_a_merged_branchs_newer_version_before_an_older_one`
- `a_save_of_more_files_than_a_package_holds_is_refused_while_it_is_read`
- `only_a_document_file_or_folder_keeps_history_and_never_one_holding_the_apps_own`
- `a_document_reached_through_a_folder_link_belongs_to_the_folder_it_is_in`
- `a_worktree_with_a_relative_backlink_is_its_own`
- `a_copied_folder_whose_git_data_is_kept_elsewhere_makes_no_version`
- `a_shallow_boundary_is_where_history_starts_even_when_its_parent_was_fetched`
- `history_commands_run_in_arrival_order_without_holding_up_other_requests`
- `a_commit_takes_its_place_in_the_queue_before_it_decodes_its_files` (`git_folder.rs`)
- `a_folder_whose_git_is_a_link_makes_no_version`
- `a_file_where_a_tracked_folder_was_leaves_no_entry_below_it`
- `a_missing_parent_is_an_error_not_the_start_of_history`
- `a_merge_that_begins_while_the_save_waits_for_the_index_lock_is_seen`
- `a_note_is_never_set_on_a_branch_the_history_does_not_hold`
- `a_copy_whose_git_is_a_link_above_an_empty_git_folder_makes_no_version`
- `a_tracked_dot_entry_below_a_new_file_leaves_the_index`
- `a_name_that_is_not_utf8_is_never_committed`
- `a_staged_name_that_is_not_utf8_keeps_its_index_entry`
- `a_file_the_save_keeps_keeps_its_staged_version`
- `a_link_the_save_keeps_keeps_its_staged_version`
- `an_unchanged_save_beside_a_kept_file_keeps_the_staged_edits`
- `stopping_reaches_every_folder_turned_on_around_the_document` (`git_folder.rs`)
- `a_list_that_cannot_be_written_turns_nothing_on_or_off` (`git_folder.rs`)

Native, on repositories the git program made (`git_gix_states_tests.rs`):

- `a_version_git_reads_back_leaves_the_users_own_changes_alone`
- `a_save_on_no_branch_makes_no_version_and_its_history_is_still_read`
- `a_save_makes_no_version_while_git_is_in_the_middle_of_its_work`
- `a_document_in_a_submodule_keeps_its_history_there_once_on_a_branch`
- `a_folder_that_is_a_repository_of_its_own_never_joins_the_one_around_it`
- `a_document_left_out_of_a_sparse_checkout_makes_no_version`
- `a_tracked_file_that_became_a_folder_above_the_document_leaves_the_index`
- `a_repository_that_cannot_be_read_never_gets_another_inside_it`
- `a_branch_that_cannot_be_read_never_starts_a_new_history`
- `a_refused_version_says_why`
- `a_packed_repository_and_a_real_worktree_take_versions`
- `a_large_file_is_kept_whole`
- `a_file_git_ignores_is_never_committed_by_gits_own_rules`
- `the_default_global_ignore_file_is_read`
- `a_tracked_file_stays_tracked_when_git_would_ignore_it`
- `a_document_folder_with_an_ignored_file_makes_no_version`
- `an_ignored_file_that_is_not_the_documents_is_left_out_of_the_version`
- `a_refusal_to_turn_on_makes_nothing`
- `settings_for_the_folders_place_count_when_history_is_turned_on`
- `a_relative_ignore_file_is_read_from_the_working_folder`
- `turning_on_around_a_repository_that_holds_the_document_makes_no_other`
- `turning on names the files a package folder's format lists` (`packages/platform/tests/desktop-git.test.ts`)
- `the_format_lines_never_take_an_edit_of_the_users_along`

Shell, through the real save (`apps/web/tests/workspace-git-folder.test.ts`):

- `a save in a git folder commits the bytes it produced and keeps no local version`
- `a package folder's version holds its entries as the folder writer left them`
- `turning history on commits the document on disk as it is and writes nothing`
- `a save outside a git folder keeps a local version as before`
- `Save As commits in the destination's history folder`
- `in a git folder Save As to a package's other form is a copy that makes no version`
- `a git folder's Preview is read-only: its editor takes no edit`
- `a note shown cut short is never edited from that text`
- `Restore reopens the version unsaved and writes nothing; its Save asks first and is the next version`
- `an outside agent's edits are a version only while the folder keeps history and no save covered them`
- `an outside agent's own save is committed as the bytes it wrote`
- `closing right after an outside agent's save waits for its version`
- `an outside save leaves a later edit's pending version`
- `an edit between the capture and the mark keeps its own version`
- `an outside agent's save marks the tab saved only inside the close hold`
  (`apps/web/tests/control-host-outside-save.test.ts`)
- `an AI save outside a git folder writes nothing`
- `Stop keeping history: later saves keep local versions and the history stays`
- `a version Restore reopened still asks before its Save after history stopped`
- `a tab Restore reopened and recovered after a restart still asks before its Save`
- `a tab opened from Recent files after a restart recalls its path before the git lookup`
- `closing the window waits for the version a save is still making`
- `closing right after Saved waits for the git lookup and the version it starts`
- `a document git ignores keeps local versions and says why once per tab`
- `closing the window waits for the local version of a document git ignores`
- `a save git can make no version of keeps a local one and says why once`
- `the list keeps the local versions of the saves git did not take, by time`
  (`apps/web/tests/components/version-history-git.test.ts`)

Shell (`apps/web/tests/git-folder-messages.test.ts`):

- `a save names the document and the pages, sheets or areas it changed`
- `several files are counted and an AI edit carries the instruction on one short line`
- `a note leads and the generated message follows`

Shell helpers (`apps/web/tests/git-folder-commit.test.ts`):

- `commitSaved sends the save's files with the generated, noted or given message`
- `gitSavePlan finds a path only inside a folder turned on`
- `a large changed file is reported once`
- `a finished AI run that changed the document hands over its instruction`
- `an outside agent's calls on a document fire once when they rest`
- `a busy outside agent still fires within the longest wait, naming a few tools`
- `a save covers only the outside edits noted before it captured the document's bytes`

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
- `a history that cannot be read says so and still offers Stop keeping history`
- `a note kept late leaves the list of the history opened since for another document`
- `a file on disk outside a git folder offers Keep history in a folder`

File menu (`packages/ui/tests/file-menu.test.ts`):

- `File lists Save with note after Save As only for a document in a git folder`

Platform (`packages/platform/tests/platform-folders.test.ts`, `desktop-git.test.ts`):

- `a folder save gives back the folder's entries as written, kept CRLF line ends included`
- `a version comes back as its files, a single file under the empty name`
- `a close from the system waits for the pending version, then closes the window`,
  `closes after 10 s at most when the version is still not made`, `closes when the wait
fails` (`desktop-close.test.ts`; the close guard is the main process's,
  `apps/desktop/electron/close-guard.ts`)

Desktop main process (`apps/desktop/electron/window.test.ts`):

- `every close request waits for the page's pending version`

Desktop app, end to end on a real repository (`e2e/desktop/git-folder.spec.ts`,
`close.spec.ts`; desktop-electron.md, Tests):

- `Version history turns on a git folder, Save with note makes a version, and its Preview shows the saved text`
- `a pending git version is made before the window closes`

Desktop config (`node --test apps/desktop/scripts/document-folders.test.mjs`):

- `macOS declares the four document folders as packages`
