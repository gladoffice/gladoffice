<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // Version history (docs/spec/version-history.md, The dialog): the open document's versions,
  // newest first, with Preview, Compare with current where the editor compares, and Restore.
  // In a git folder the versions are the folder's history, with their messages, notes and
  // what each changed (docs/spec/git-folder.md, Version history in a git folder).
  // Loaded the first time it opens, with the store (one chunk, `version-history`).
  import { untrack } from 'svelte'
  import { htmlLang } from '@gladoffice/i18n'
  import { type GitVersion, type OfficeFile, platform } from '@gladoffice/platform'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'
  import { formatBytes } from '../file-kind'
  import { messageForError } from '../lib/error-message'
  import { notify } from '../lib/notices.svelte'
  import { ui } from '../lib/ui.svelte'
  import { type Tab, findTab } from '../lib/workspace/state.svelte'
  import { localVersionsSettled, returnFocus } from '../lib/workspace/save'
  import { type VersionEntry, versionStore } from '../versions/store'
  import {
    canCompare,
    canRestore,
    compareFile,
    compareVersion,
    previewFile,
    previewVersion,
    restoreVersion,
  } from '../versions/actions'

  /** a row: a version kept on this device, or a version of a git folder */
  type Row =
    | { id: string; time: number; local: VersionEntry }
    | { id: string; time: number; git: GitVersion }

  let dialog = $state<HTMLDialogElement>()
  /** the tab the dialog opened for: its editor gets the focus back */
  let shown: Tab | undefined
  /** the file whose versions were asked for last */
  let listed: OfficeFile | undefined
  let rows = $state.raw<Row[]>()
  let selected = $state<string>()
  /** the document's path in its git folder, when it is in one */
  let gitPath = $state<string>()
  /** what the selected git version changed, once read */
  let summary = $state<{ id: string; text: string }>()
  const tab = $derived(ui.versionHistory ? findTab(ui.versionHistory) : undefined)
  const chosen = $derived(rows?.find((row) => row.id === selected))
  const lang = $derived(htmlLang(currentLang()))
  const when = $derived(new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }))
  /** the desktop app offers to keep a file's history in a folder (git-folder.md, Turning it on) */
  const canTurnOn = $derived(
    !!platform.gitFolder && !gitPath && !!tab?.file && !!platform.files.path?.(tab.file.id),
  )
  const gitShell = () => import('../git-folder/shell')

  const localRows = (entries: VersionEntry[]): Row[] =>
    entries.map((entry) => ({ id: entry.id, time: entry.savedAt, local: entry }))
  const localVersions = (open: Tab) =>
    open.file?.id ? versionStore().list(open.file.id) : Promise.resolve([])

  /** a git folder's versions; the local ones when the document is in none */
  async function gitRows(open: Tab): Promise<Row[]> {
    const git = await gitShell()
    const path = await git.gitHistoryPath(open)
    if (ui.versionHistory !== open.id) return []
    gitPath = path
    if (!path) return localRows(await localVersions(open))
    // a history that cannot be read (moved, damaged) leaves the dialog open: Stop keeping
    // history is only here; the second read (load) keeps what the first one listed or said
    const versions = await git.gitVersions(path).catch((error: unknown) => {
      if (!rows) notifyFailed(error)
    })
    if (!versions) return rows ?? localRows(await localVersions(open))
    // since the folder's history began, a local version is one git did not take (a merge, an
    // ignore rule…); older ones gave way to the folder's
    const first = versions.at(-1)?.time ?? -Infinity
    const local = (await localVersions(open)).filter((entry) => entry.savedAt > first)
    return [
      ...localRows(local),
      ...versions.map((version) => ({ id: version.id, time: version.time, git: version })),
    ].sort((a, b) => b.time - a.time)
  }

  function show(open: Tab, list: Row[]): void {
    if (ui.versionHistory !== open.id) return
    rows = list
    if (!list.some((row) => row.id === selected)) selected = list[0]?.id
  }

  async function read(open: Tab): Promise<void> {
    show(open, platform.gitFolder ? await gitRows(open) : localRows(await localVersions(open)))
  }

  /** Listed at once, then again with the versions saves were still keeping. */
  async function load(open: Tab): Promise<void> {
    const git = platform.gitFolder && (await gitShell())
    await read(open)
    await Promise.all([localVersionsSettled(), git?.versionsSettled()])
    if (ui.versionHistory === open.id) await read(open)
  }

  function reload(open: Tab): void {
    rows = undefined
    selected = undefined
    load(open).catch((error: unknown) => failed(open, error))
  }

  $effect(() => {
    const open = tab
    if (!open || !dialog) return
    if (!dialog.open) dialog.showModal()
    shown = open
    gitPath = undefined
    // a save replaces the tab's file: the effect below lists its version, with no reset
    untrack(() => {
      listed = open.file
      reload(open)
    })
  })
  $effect(() => {
    const open = tab
    const file = open?.file
    if (!open || file === listed) return
    listed = file
    untrack(() => load(open)).catch((error: unknown) => failed(open, error))
  })
  $effect(() => {
    if (!tab && dialog?.open) dialog.close()
  })
  // what the selected git version changed (git-folder.md, Version history)
  $effect(() => {
    const row = chosen
    const path = gitPath
    const name = tab?.file?.name
    if (!row || !('git' in row) || !path || !name) return
    // one commit can change several documents: the summary is the document's and the commit's
    const id = `${path}\n${row.id}`
    if (summary?.id === id) return
    const settle = (text: string) => {
      // a result for an earlier selection or document is dropped
      if (chosen === row && gitPath === path) summary = { id, text }
    }
    void gitShell()
      .then((git) => git.gitVersionSummary(path, name, row.git))
      .then(settle, () => settle(''))
  })

  function close(): void {
    ui.versionHistory = undefined
  }
  /** closes only the document's own history, never one opened since for another */
  function failed(open: Tab, error: unknown): void {
    if (ui.versionHistory === open.id) close()
    notifyFailed(error)
  }
  function notifyFailed(error: unknown): void {
    notify(() => t('versionsLoadFailed', { error: messageForError(error) }), true)
  }
  /** each action closes the dialog first */
  function act(run: (tab: Tab, row: Row) => Promise<unknown>): void {
    const open = tab
    const row = chosen
    if (!open || !row) return
    close()
    run(open, row).catch(notifyFailed)
  }

  /** a git version as a file of the tab's name */
  async function gitFile(open: Tab, git: GitVersion): Promise<OfficeFile> {
    const bytes = await (await gitShell()).readGitVersion(gitPath!, git)
    return { ...open.file!, bytes, lastModified: git.time }
  }

  const preview = (open: Tab, row: Row) =>
    'git' in row
      ? gitFile(open, row.git).then((file) => previewFile(open, file, when.format(row.time), true))
      : previewVersion(open, row.local, when.format(row.time))
  const compare = (open: Tab, row: Row) =>
    'git' in row
      ? gitFile(open, row.git).then((file) => compareFile(open, file))
      : compareVersion(open, row.local)
  const restore = async (open: Tab, row: Row) =>
    'git' in row
      ? (await gitShell()).restoreGitVersion(open, gitPath!, row.git, when.format(row.time))
      : restoreVersion(open, row.local)
  const nameOf = (row: Row) => ('git' in row ? (tab?.file?.name ?? '') : row.local.name)

  async function editNote(): Promise<void> {
    const open = tab
    const row = chosen
    if (!open || !row || !('git' in row) || !gitPath) return
    try {
      const changed = await (await gitShell()).editGitNote(gitPath, row.git)
      if (changed && ui.versionHistory === open.id) reload(open)
    } catch (error) {
      failed(open, error)
    }
  }

  /** Stop keeping history: saves keep local versions again; the folder's history stays */
  function stop(): void {
    const open = tab
    if (!open) return
    close()
    void gitShell()
      .then((git) => git.disableGitFolder(open))
      .catch(notifyFailed)
  }

  function turnOn(): void {
    const open = tab
    if (!open) return
    close()
    void gitShell()
      .then((git) => git.enableGitFolder(open))
      .catch(notifyFailed)
  }
</script>

<dialog
  id="version-history-dialog"
  class="shell-dialog gladoffice-dialog kind-dialog {tab?.kind ?? ''}"
  aria-labelledby="version-history-title"
  bind:this={dialog}
  onclose={() => {
    close()
    if (shown) returnFocus(shown)
  }}
>
  <div class="gladoffice-dialog-header">
    <h2 id="version-history-title" class="gladoffice-dialog-title">{t('versionHistory')}</h2>
    <button
      data-close
      type="button"
      class="gladoffice-dialog-close"
      aria-label={t('close')}
      onclick={() => dialog?.close()}
    ></button>
  </div>
  {#if tab && rows?.length}
    <div class="version-list" role="radiogroup" aria-label={tab.title}>
      {#each rows as row (row.id)}
        <label class="version-row">
          <input type="radio" name="version" value={row.id} bind:group={selected} />
          <span class="version-text">
            <span>{when.format(row.time)}</span>
            {#if 'git' in row}
              <span class="version-message">{row.git.message}</span>
              {#if row.git.note}<span class="version-note">{row.git.note}</span>{/if}
              {#if selected === row.id && summary?.id === `${gitPath}\n${row.id}` && summary.text}
                <span class="version-note">{summary.text}</span>
              {/if}
            {/if}
          </span>
          {#if 'local' in row}
            <span class="version-size">{formatBytes(row.local.size, lang)}</span>
          {/if}
        </label>
      {/each}
    </div>
    <div class="gladoffice-dialog-actions">
      {#if canTurnOn}
        <button type="button" data-command="dialog.version-history.git-folder" onclick={turnOn}
          >{t('gitFolderEnable')}</button
        >
      {/if}
      {#if gitPath}
        <button type="button" data-command="dialog.version-history.git-folder-stop" onclick={stop}
          >{t('gitFolderDisable')}</button
        >
      {/if}
      {#if chosen && 'git' in chosen}
        <!-- a note shown cut short is never edited from that text (git-folder.md) -->
        <button
          type="button"
          data-command="dialog.version-history.note"
          disabled={!!chosen.git.noteCut}
          onclick={editNote}>{t('versionEditNote')}</button
        >
      {/if}
      <button
        type="button"
        data-command="dialog.version-history.preview"
        onclick={() => act(preview)}>{t('versionPreview')}</button
      >
      {#if chosen && canCompare(tab, { name: nameOf(chosen) })}
        <button
          type="button"
          data-command="dialog.version-history.compare"
          onclick={() => act(compare)}>{t('versionCompare')}</button
        >
      {/if}
      <button
        type="button"
        class="gladoffice-dialog-primary"
        data-command="dialog.version-history.restore"
        disabled={!chosen || !canRestore(tab, { name: nameOf(chosen) })}
        onclick={() => act(restore)}>{t('versionRestore')}</button
      >
    </div>
  {:else if rows}
    <p class="version-none">{t('versionsNone')}</p>
    {#if canTurnOn || gitPath}
      <div class="gladoffice-dialog-actions">
        {#if canTurnOn}
          <button type="button" data-command="dialog.version-history.git-folder" onclick={turnOn}
            >{t('gitFolderEnable')}</button
          >
        {:else}
          <!-- a folder with history but no version yet (its first one failed) can stop too -->
          <button type="button" data-command="dialog.version-history.git-folder-stop" onclick={stop}
            >{t('gitFolderDisable')}</button
          >
        {/if}
      </div>
    {/if}
  {/if}
</dialog>

<style>
  .version-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: min(360px, 50dvh);
    overflow-y: auto;
  }
  .version-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: var(--radius-md);
    font-size: 13px;
    cursor: pointer;
  }
  .version-row:hover {
    background: var(--hover);
  }
  .version-row:has(input:checked) {
    background: var(--bg-selected);
  }
  .version-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .version-message,
  .version-note {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .version-note,
  .version-size {
    color: var(--text-secondary);
  }
  .version-size {
    margin-inline-start: auto;
  }
</style>
