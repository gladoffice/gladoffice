<!-- SPDX-License-Identifier: Apache-2.0 -->

# Version history

Owner decision, 2026-11-22: Alpha. Every save of a document keeps a local copy of what was
saved, and the user can list the versions of the open document, preview one, restore one and,
where an editor already compares documents, compare one with the current document. The shell keeps version bytes on this device.

In the desktop app a document in a **git folder** keeps its versions in the folder's git
history instead, and this dialog lists those, with their messages, notes and what each
changed ([git-folder.md](git-folder.md), Version history in a git folder). A document git
ignores there keeps the local versions below.

## Where it lives

One place, the shell: `apps/web/src/versions/` (the store and the actions) and
`apps/web/src/components/VersionHistoryDialog.svelte`. The editors only give the File menu row
(the shared `packages/ui/src/FileMenu.svelte`) and, where they have one, their compare. So every
kind the shell saves gets it at once: Docs, Sheets, Slides, Design, Website & App, Video, PDF,
Code & Text, Image, SVG Vector, Audio, Music and 3D.

## What is kept

- **A version per save.** After a save writes the tab's own file (Save, Save As, a Save As
  in another format that reopens the tab; shell.md, Files › Saving), the shell keeps the
  saved bytes as a version of that file: the time of the save, the name, the type, the size
  and a SHA-256 digest of the bytes.
- **Not kept:** a copy (an export format, Image, Audio and Music writing another format, a
  viewer's conversion), an export, a linked tab's save into its host, an outside tool's save
  (`markTabSaved`, which stores the file under a new id each time). None of these changes the
  tab's own file.
- **The file is the recent file.** Versions belong to the platform file id the shell uses for
  Recent files (`OfficeFile.id`), which a file keeps across saves and Save As.
- **No duplicate.** A save whose bytes equal the newest version of the file (same digest)
  keeps nothing new, unless it keeps what it replaced (below); then the saved bytes are the
  newest version again.
- **What a save replaced.** A tab's first save of a file also keeps the copy that save
  replaces (the stored copy of the opened file, read before the save writes it) when its
  bytes differ both from the saved ones and from the file's newest version: the file's first
  save, or a file another program changed since its last save here (saved here, edited in
  Word, reopened, restored and saved: the Word edits stay a version; 2026-12-16 review). It is
  dated by that file's own last-modified time, kept after the newest version and before this
  save when that clock is off. So the document as it was opened can be restored after the
  save. The tab holds that copy
  for its file id until a record of that file has succeeded: a first record that fails (an
  IndexedDB error) is retried with the same copy by the tab's next save, which would otherwise
  read the already overwritten file. A later save that replaces a file another program
  changed, by the person's choice (shell.md, A file changed on disk), keeps what it replaced
  too, read from the disk before the write. In a git folder it is not kept: versions there
  are commits of what GladOffice saves.
- **A save never waits for a version.** The version is written after the save has finished;
  a failure says so in a notice ("Could not keep a version of {name}: {error}") and the
  save itself has still succeeded. A browser with no local storage at all is not told again:
  recovery says so already. Closing the desktop window waits for the versions saves are
  still keeping (`localVersionsSettled`), as it waits for a git folder's (within the close
  guard's limit; desktop-electron.md, Unsaved changes on close). A save holds that wait from
  its write until its version is queued, since the tab is clean before the version starts.

## Storage and retention

- IndexedDB database `gladoffice-versions-v1`, on its own so that no change to the shell's
  database (`gladoffice-browser-v1`) is needed (the PDF font cache does the same). Through
  `IndexedDbStorage` of `@gladoffice/platform`: the `settings` store holds the index (key
  `index`, `{v: 1, entries}`, the entries without bytes), the `files` store holds each
  version's bytes under its id. The index is versioned (format freeze before Alpha,
  2026-11-27): an index of a bare list of entries (written before the freeze) reads as
  version 1 and is written back wrapped; an index of a higher `v` (a newer GladOffice in the
  same browser) lists nothing and is never written over, so this version neither shows nor
  loses what it cannot read. A record computes its digests first (and reads the copy its save replaced), then reads
  the index, prunes and writes the index, the bytes and the pruned bytes' deletions in one
  read-write transaction (`IndexedDbStorage.update`), so two records or a record and a forget
  of one window never work from the same old index. Forget does the same. Each such
  transaction also deletes bytes no index entry names (left by an interrupted or older write).
- The desktop and mobile apps use the same web storage (their webviews keep IndexedDB); the
  desktop app has no data-folder store for documents (desktop.md).
- **Retention:** at most **20 versions per file** and **200 MiB** for the versions of all
  files together. The index keeps save order, including across a change of file id. Within a window,
  records enter it in save order even when their digests finish out of order. Listing, duplicate
  detection and retention use that order, independent of the displayed clock times.
  After each record the file's oldest versions beyond 20 go first, then the
  oldest versions of any file until the total is under 200 MiB. A single version over 200 MiB
  is not kept, and nothing else is pruned for it.
- Removing a file from Recent files, or Clear history, removes its versions too, as it removes
  the copy kept of it. The versions go first: when they cannot (the database or the lazy chunk
  unavailable), the recent file stays, so Remove can be retried and no version is left
  without a way to it. A forget waits for this window's records still under way (hashing,
  reading what they replaced), so none writes a forgotten file's versions back after it
  (2026-12-16 review). Delete all local data (Download & storage) deletes the database with
  every other one.
- Two windows saving at once share the database, so the transaction above orders their
  records too.

## The File menu row

- **Version history…** in every editor's File menu, after Rename… (the shared File menu; a
  viewer's menu has none: a viewer never saves its file). `data-command="file-menu.versions"`,
  so command search lists and reveals it like every File menu row (command-search.md).
- It sends `gladoffice-version-history-request`; an editor frame forwards it to the shell as the
  command `version-history`, an editor in the page reaches the shell's listener, as Rename… does
  (shell.md, New and Open with).
- The shell names the row: its File menu offer (`file-menu`, `gladofficeFileMenu.versionHistory`,
  the shell key `versionHistoryMenu` in the interface language) carries the label for every tab
  but a viewer's, and a File menu shows the row only when offered. So the `FileMenu` chunk that
  every editor's first open loads holds no string of it (the image editor's first open is at
  its cap; quality.md, Budgets), and its translations live with the shell's.

## The dialog

The shell's one dialog frame (shell.md, UI consistency › One dialog frame), title **Version
history**, the × in the header.

- A list of the open document's versions, newest first, one native radio button per version
  showing its date and time and its size in the interface language (`formatBytes`). The newest is
  selected. A document without a version (never saved, or saved only as copies) shows
  **No versions yet. Each save of this document keeps one here, on this device.** and no
  actions. The list shows at once, and is read again when the versions saves are still
  keeping (a large file's, a git folder's commit) are kept: such a version joins it, and the
  selection stays where it was. A save that ends while the dialog is open empties neither:
  `a save that ends while the dialog is open keeps the list and the chosen version`. Its version
  joins the list, and after a Save As the list is the new file's: `a save made while the dialog
is open joins the list, and a Save As lists the new file`.
- The actions (secondary first, the primary last):
  - **Preview**: opens the version in a new tab beside the current one, named
    "_name_ (_date time_)" (`versionCopyName`), as Duplicate opens a copy (shell.md, Tab menu):
    it has no file behind it, is not a recent file, closes without a question while untouched,
    and its first save asks where. Two tabs side by side in the strip are the comparison for the
    kinds without a compare.
  - **Compare with current**, only where the tab's editor compares that format: Docs (Review ›
    Compare, a `.docx`, `.docm`, `.dotx` or `.dotm` version), PDF (Compare, a `.pdf` version) and
    Code & Text (its diff view, a version of any name: it lists `*`; editors/code-text.md, Compare).
    The shell hands the version to the editor (`EditorHandle.compareWith`), which opens its own
    compare with it in place of a picked file: Docs' Compare pane, PDF's Compare dialog with the
    version chosen. Editors list the extensions their compare takes in
    `EditorHandle.compareExtensions()`, sent to the shell once mounted (`compare-formats`), as Save
    As formats are.
  - **Restore** (the primary): the tab reopens in its place on the version (`reopenTab`), so a
    tab with unsaved changes first asks Save, Discard or Cancel, as closing it does. The reopened
    tab keeps its file, name (the user's too) and place, and a pending Save As: after a Rename…
    the browser could not make on disk (shell.md, Tabs › Names) its next save still asks where,
    never overwriting the file under its old name. It is **unsaved**: nothing is written until the user
    saves, and that save is the newest version. The version the file had before stays in the
    list, so a restore is undone by restoring that one, or by closing the tab without saving.
    Restore is disabled for a version in another format than the tab's file now (after a Save As
    in another format), whose bytes the tab's file could not take; Preview opens it. It is
    disabled too in a window where the file is read-only because another window edits it
    (shell.md, Same file in several windows): the reopened tab would write its recovery copy
    over that window's (2026-12-16 review); Edit here first, or Preview.
- The dialog closes on each action. Escape and the × close it. A list or an action that fails
  late says so and leaves the history opened since for another document open.

The workspace agent tool `document_version_history` lists the open file's versions with
their id, name, save time, size and whether Restore is available. Given a listed version
id, it runs the dialog's Restore action. The dock asks before replacing the document.
Restoring a background tab keeps the requesting conversation active. Restoring the dock's
own tab ends its conversation when the tab reopens. Stop cancels a pending restore. The
shell restores only while the target tab is still open on the same file and format.

## Code and budgets

- The store, the actions and the dialog are one lazy chunk, `version-history` (`versionHistory`
  in `apps/web/config/shared-helpers.ts`), loaded by the first save of the session (to record)
  or the first Version history… (to show). It is in neither the initial shell nor any editor's
  first open: `node tools/check-web-build.mjs` checks it (`versionHistoryErrors`). The shell
  precaches it, so a first save offline keeps its version too (`lazyShellPrecacheErrors`; E2E
  `a first offline DOCX save finds the save worker's own lazy chunks in the offline copy`,
  `e2e/web/offline.spec.ts`).
- The File menu row adds only its code to the `FileMenu` chunk the editors open with; its label
  comes with the shell's offer.

## Strings

The shell's dictionaries use the interface language for the menu, dialog and notices
(i18n.md, Translation process). The menu row keeps its trailing ellipsis. The preview copy
name uses the document name and the localized save time with the language's punctuation.
The English source (`apps/web/src/i18n/en.ts`) defines these keys:
`versionHistoryMenu` (the File menu row), `versionHistory`, `versionsNone`, `versionPreview`,
`versionCompare`, `versionRestore`, `versionCopyName`, `versionsLoadFailed`, `versionKeepFailed`,
`versionMissing`.

## Acceptance (test names)

Store (`apps/web/tests/version-store.test.ts`):

- `each save keeps a version, newest first, with its time, name and size`
- `a save identical to the newest version keeps no second copy`
- `the first save also keeps the copy it replaced, dated by that file`
- `a save keeps the copy it replaced when the file changed since its newest version`
- `equal or earlier clock times preserve save order and the latest bytes at the limit`
- `a new file id takes along a save still reading its replaced copy`
- `a file keeps its last 20 versions, the oldest pruned first`
- `all versions stay under 200 MiB, the oldest of any file pruned first` (a version over the
  cap is not kept)
- `forgetting files removes their versions and bytes`
- `overlapping records and forgets work from the current index and leave no stray bytes`
- `bytes no entry names are deleted by the next record or forget`
- `a forget waits for a record of the same file still under way`

Storage (`packages/platform/tests/storage.test.ts`):

- `update reads, plans and writes in one transaction that no other write interleaves with`

Shell (`apps/web/tests/workspace-versions.test.ts`):

- `a save keeps a version of the tab's file; a copy, a viewer's conversion and a failed save keep none`
- `a failed version record is reported and the save still succeeds`
- `after a failed first record the next save still keeps the copy the first save replaced`
- `Version history in an editor in the page opens the dialog for the active tab`
- `removing a recent file removes its versions` (the versions first; a failure keeps the recent file)
- `closing the desktop window waits for the version a save is still keeping`
- `an editor's compare formats reach the tab once mounted, and compare hands it the version`
- `Preview opens the version in a new tab beside, unsaved and with no file behind it`
- `the workspace agent lists this file's versions and restores the chosen version after confirmation`
- `restoring a background tab keeps the requesting conversation active`
- `a pending restore leaves the workspace alone after Stop, close or a file change`
- `Restore reopens the tab on the version, unsaved, in its place`
- `after a rename that saves anew, Restore keeps the name and the next save asks where`
- `Restore is disabled for a version in another format` (also in the dialog's tests)
- `Restore is disabled in a window where the file is read-only`

Dialog (`apps/web/tests/components/version-history-dialog.test.ts`):

- `shell: the version history dialog uses the shared dialog frame and lists versions newest first`
- `a document without versions says so and offers no action`
- `a version a save is still keeping joins the open list once kept, and the selection stays`
- `a version git is still committing joins the open list once made` (`version-history-git.test.ts`)
- `a list or an action that fails late leaves the history opened since for another document open`
- `Restore is disabled for a version in another format`
- `Compare shows only for a format the editor compares and hands it the version`

File menu and editors:

- `File lists Version history after Rename, except in a viewer` (`packages/ui/tests/file-menu.test.ts`)
- `New, New from template and Open with reach the shell from an editor frame` also covers
  Version history (`apps/web/tests/editor-runtime-file-menu.test.ts`)
- `Docs compares a version the shell hands it without a picker` (`apps/docs/tests/compare-version.test.ts`)
- `PDF opens Compare with the version the shell hands it` (`apps/pdf/tests/app/compare-version.test.ts`)
- `Compare shows for any version when the editor lists *` (`apps/web/tests/workspace-versions.test.ts`)

Build (`tools/tests/check-web-build-lazy.test.mjs`):

- `version history loads on use, never in the shell or a first open`

End to end (`e2e/web/version-history.spec.ts`, Chromium, in the batch E2E run):

- `two saves list two versions; Restore brings back the first, unsaved; Preview opens a copy`
- `Docs compares a version with the current document`
- `Version history follows a live language switch and names the preview in Chinese`
- and the File menu row in `e2e/web/file-menu-actions.spec.ts` (every editor's entry opens the
  dialog).

## Help site

The Help hub (`apps/styles-site/src/help/content/en/pages.json`, "Working across the
apps", after Commands) says what Version history… keeps and does, and the Document and PDF app
pages name Compare with current in their compare cards (2026-11-22, English; the translations
follow the Help site's process, help-site.md, Languages).
