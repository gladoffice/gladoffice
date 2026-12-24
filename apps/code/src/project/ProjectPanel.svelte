<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- docs/spec/editors/code-text.md, Project folder -->
<script lang="ts">
  import type { Platform } from '@gladoffice/platform'
  import type { DirectoryHandleLike, PackageDirectory } from '@gladoffice/platform/package-folder'
  import {
    changedOnDisk,
    createProjectFile,
    deleteProjectFile,
    nameOf,
    parentOf,
    ProjectError,
    readProjectFile,
    renameProjectFile,
    writeProjectFile,
  } from './project'
  import {
    closeTab,
    collapse,
    emptyTree,
    expand,
    isEdited,
    openTab,
    stageTab,
    refresh,
    renameTab,
    rows,
    treeKey,
    type ProjectTab,
    type TreeRow,
  } from './tree'
  import { translate, type CodeKey, type CodeStrings } from '../strings'
  import type { Params } from '@gladoffice/i18n'
  import ProjectText from './ProjectText.svelte'
  import type { ProjectHost } from './agent'
  import { onMount, tick } from 'svelte'
  import type { EditorView } from '@codemirror/view'

  let {
    platform,
    strings,
    onHost,
    onUnsaved,
  }: {
    platform: Platform
    strings: CodeStrings
    onHost?: (host: ProjectHost) => void
    /** how many tabs hold edits not yet written, on every change */
    onUnsaved?: (count: number) => void
  } = $props()

  const t = (key: CodeKey, params?: Params) => translate(strings, key, params)

  $effect(() => onUnsaved?.(tabs.filter(isEdited).length))

  // each open tab's CodeMirror view, for the assistant's staged writes
  const views = new Map<string, EditorView>()

  /** The assistant's write: the file's tab gets the text as one undoable, unsaved edit. */
  async function stage(path: string, text: string) {
    tabs = await stageTab(root!, tabs, path)
    active = path
    await tick()
    const view = views.get(path)!
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
  }

  onMount(() =>
    onHost?.({
      root: () => root,
      text: (path) => tabs.find((tab) => tab.path === path)?.text,
      stage,
    }),
  )

  const canPick = $derived(
    platform.files.canSaveFolders?.() === true && !!platform.files.pickProjectFolder,
  )
  let root = $state.raw<PackageDirectory | null>(null)
  let tree = $state.raw(emptyTree())
  // a new array on every change: the rows follow the tree's listings
  let visible = $state.raw<TreeRow[]>([])
  let tabs = $state.raw<ProjectTab[]>([])
  let active = $state<string | null>(null)
  let selected = $state<string | null>(null)
  let notice = $state<string | null>(null)
  // the inline name field: a new file in `folder`, or a new name for `path`
  let naming = $state<{ mode: 'new'; folder: string } | { mode: 'rename'; path: string } | null>(
    null,
  )
  let nameValue = $state('')
  const activeTab = $derived(tabs.find((tab) => tab.path === active))

  function report(error: unknown, path = '') {
    const name = nameOf(path)
    if (error instanceof ProjectError) {
      const key = {
        'bad-path': 'projectErrorBadName',
        exists: 'projectErrorExists',
        missing: 'projectErrorMissing',
        'too-large': 'projectErrorTooLarge',
        'not-text': 'projectErrorNotText',
      } as const
      notice = t(key[error.code], { name: nameOf(error.path) || name })
    } else notice = t('projectErrorOther', { error: (error as Error)?.message ?? String(error) })
  }

  async function run(task: () => Promise<void>, path = '') {
    notice = null
    try {
      await task()
    } catch (error) {
      report(error, path)
    }
    visible = rows(tree)
  }

  async function openFolder() {
    const handle = await platform.files.pickProjectFolder!()
    if (!handle) return
    const count = tabs.filter(isEdited).length
    if (count && !(await platform.dialogs.confirm(t('projectUnsavedFiles', { count })))) return
    await show(handle)
    await platform.files.rememberProjectFolder?.(handle)
  }

  async function show(handle: DirectoryHandleLike) {
    const { fsaDirectory } = await import('@gladoffice/platform/package-folder')
    reopen = null
    root = fsaDirectory(handle)
    tree = emptyTree()
    tabs = []
    active = null
    await run(() => expand(root!, tree, ''))
  }

  // the folder kept from the last visit, waiting for the click the browser's permission needs
  let reopen = $state.raw<DirectoryHandleLike | null>(null)

  async function reopenFolder() {
    const handle = reopen!
    const state = await handle.requestPermission?.({ mode: 'readwrite' })
    if (state === undefined || state === 'granted') await show(handle)
  }

  onMount(() => {
    void platform.files.recallProjectFolder?.().then((kept) => {
      if (!kept || root) return
      if (kept.granted) void show(kept.handle)
      else reopen = kept.handle
    })
  })

  let treeElement = $state<HTMLUListElement>()
  // whether the selected row is still shown, so it holds the tab stop
  const focusable = $derived(visible.some((row) => row.entry.path === selected))

  async function focusRow(path: string) {
    selected = path
    await tick()
    treeElement?.querySelector<HTMLElement>(`[data-project-path="${CSS.escape(path)}"]`)?.focus()
  }

  function treeKeydown(event: KeyboardEvent) {
    if (naming) return
    const command = treeKey(visible, selected, event.key)
    if (!command) return
    event.preventDefault()
    const row = visible.find((r) => r.entry.path === command.path)
    if (command.do === 'select') void focusRow(command.path)
    else if (command.do === 'expand' || command.do === 'collapse' || command.do === 'activate') {
      if (row) toggle(row)
    } else if (command.do === 'rename') startRename()
    else void remove()
  }

  function toggle(row: TreeRow) {
    selected = row.entry.path
    if (row.entry.kind === 'file') return void openFile(row.entry.path)
    if (row.expanded) {
      collapse(tree, row.entry.path)
      visible = rows(tree)
    } else void run(() => expand(root!, tree, row.entry.path), row.entry.path)
  }

  async function openFile(path: string) {
    try {
      const text = await readProjectFile(root!, path)
      const open = tabs.find((tab) => tab.path === path)
      // changed on disk since: the tab opens again, unless it holds edits
      if (open && !isEdited(open) && open.text !== text) {
        tabs = closeTab(tabs, path)
        await tick()
      }
      tabs = openTab(tabs, path, text)
    } catch (error) {
      report(error, path)
      if (!tabs.some((tab) => tab.path === path)) return
    }
    active = path
  }

  function edit(path: string, text: string) {
    tabs = tabs.map((tab) => (tab.path === path ? { ...tab, text } : tab))
  }

  // one save at a time, so a second one never reads a file the first is still writing
  let saving = Promise.resolve()
  const save = (path: string) => (saving = saving.then(() => run(() => saveTab(path), path)))

  async function saveTab(path: string) {
    const tab = tabs.find((t) => t.path === path)
    if (!tab || !isEdited(tab)) return
    const { saved, text } = tab
    if (saved === null)
      // a staged new file: made now, unless one of that name appeared meanwhile
      await createProjectFile(root!, parentOf(path), nameOf(path))
    else if (
      (await changedOnDisk(root!, path, [saved, text])) &&
      !(await platform.dialogs.confirm(t('projectChangedOnDisk', { name: nameOf(path) }), {
        confirm: t('searchReplaceOne'),
      }))
    )
      return
    await writeProjectFile(root!, path, text)
    tabs = tabs.map((t) => (t.path === path ? { ...t, saved: text } : t))
    if (saved === null) await refresh(root!, tree)
  }

  async function close(tab: ProjectTab) {
    if (
      isEdited(tab) &&
      !(await platform.dialogs.confirm(t('projectConfirmClose', { name: nameOf(tab.path) })))
    )
      return
    tabs = closeTab(tabs, tab.path)
    if (active === tab.path) active = tabs.at(-1)?.path ?? null
  }

  function startNew() {
    const row = visible.find((r) => r.entry.path === selected)
    const folder = !row
      ? ''
      : row.entry.kind === 'directory'
        ? row.entry.path
        : parentOf(row.entry.path)
    naming = { mode: 'new', folder }
    nameValue = ''
  }

  function startRename() {
    if (!selected || visible.find((r) => r.entry.path === selected)?.entry.kind !== 'file') return
    naming = { mode: 'rename', path: selected }
    nameValue = nameOf(selected)
  }

  async function commitName(event: SubmitEvent) {
    event.preventDefault()
    const job = naming
    naming = null
    if (!job || !root) return
    await run(async () => {
      if (job.mode === 'new') {
        const path = await createProjectFile(root!, job.folder, nameValue)
        await expand(root!, tree, job.folder)
        selected = path
        await openFile(path)
      } else {
        const path = await renameProjectFile(root!, job.path, nameValue)
        tabs = renameTab(tabs, job.path, path)
        if (active === job.path) active = path
        selected = path
        await refresh(root!, tree)
      }
    })
  }

  async function remove() {
    const path = selected
    const row = visible.find((r) => r.entry.path === path)
    if (!path || row?.entry.kind !== 'file') return
    if (!(await platform.dialogs.confirm(t('projectConfirmDelete', { name: nameOf(path) })))) return
    await run(async () => {
      await deleteProjectFile(root!, path)
      tabs = closeTab(tabs, path)
      if (active === path) active = tabs.at(-1)?.path ?? null
      selected = null
      await refresh(root!, tree)
    }, path)
  }

  const hiddenCount = (folder: string) => tree.listings.get(folder)?.hidden ?? 0
</script>

<section class="code-project" aria-label={t('projectPanel')} data-code-project>
  <div class="code-project-files">
    <div
      class="code-project-actions gladoffice-toolbar"
      role="group"
      aria-label={t('projectPanel')}
    >
      {#if canPick}
        <button type="button" class="code-project-open" onclick={openFolder}>
          {t('projectOpenFolder')}
        </button>
      {/if}
      {#if reopen && !root}
        <button type="button" class="code-project-reopen" onclick={reopenFolder}>
          {t('projectReopen', { name: reopen.name })}
        </button>
      {/if}
      {#if root}
        <button
          type="button"
          data-project-action="refresh"
          onclick={() => run(() => refresh(root!, tree))}
        >
          {t('projectRefresh')}
        </button>
        <button type="button" data-project-action="new" onclick={startNew}
          >{t('projectNewFile')}</button
        >
        <button type="button" data-project-action="rename" onclick={startRename}
          >{t('projectRename')}</button
        >
        <button type="button" data-project-action="delete" onclick={remove}
          >{t('projectDelete')}</button
        >
      {/if}
    </div>
    {#if !canPick}
      <p class="code-project-notice" role="status">{t('projectNoPicker')}</p>
    {:else if !root}
      <p class="code-project-notice">{t('projectEmpty')}</p>
    {/if}
    {#if notice}
      <p class="code-project-notice" role="alert">{notice}</p>
    {/if}
    {#if naming}
      <form class="code-project-name" onsubmit={commitName}>
        <!-- svelte-ignore a11y_autofocus -->
        <input
          aria-label={t('projectNamePrompt')}
          bind:value={nameValue}
          autofocus
          onkeydown={(e) => e.key === 'Escape' && (naming = null)}
        />
      </form>
    {/if}
    {#if root}
      <ul
        class="code-project-tree"
        role="tree"
        aria-label={root.name}
        bind:this={treeElement}
        onkeydown={treeKeydown}
      >
        {#each visible as row, index (row.entry.path)}
          <!-- one row in the tab order (roving tabindex, the ARIA tree pattern); the tree's
               own keydown handles the keys -->
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <li
            role="treeitem"
            class="code-project-row"
            class:folder={row.entry.kind === 'directory'}
            data-project-path={row.entry.path}
            tabindex={selected === row.entry.path || (!focusable && index === 0) ? 0 : -1}
            aria-level={row.depth + 1}
            aria-selected={selected === row.entry.path}
            aria-expanded={row.entry.kind === 'directory' ? row.expanded : undefined}
            style:padding-inline-start="{row.depth * 12 + 4}px"
            onclick={() => toggle(row)}
          >
            {row.entry.kind === 'directory' ? (row.expanded ? '▾ ' : '▸ ') : ''}{row.entry.name}
          </li>
          {#if row.expanded && hiddenCount(row.entry.path)}
            <li role="none" class="code-project-more">
              {t('projectMoreHidden', { count: hiddenCount(row.entry.path) })}
            </li>
          {/if}
        {/each}
        {#if hiddenCount('')}
          <li role="none" class="code-project-more">
            {t('projectMoreHidden', { count: hiddenCount('') })}
          </li>
        {/if}
      </ul>
    {/if}
  </div>
  {#if tabs.length}
    <div class="code-project-editor">
      <div class="code-project-tabs" role="tablist">
        {#each tabs as tab (tab.path)}
          <div class="code-project-tab" class:active={tab.path === active}>
            <button
              type="button"
              role="tab"
              aria-selected={tab.path === active}
              title={tab.path}
              data-project-tab={tab.path}
              onclick={() => (active = tab.path)}
            >
              {nameOf(tab.path)}{#if isEdited(tab)}<span
                  class="code-project-dot"
                  aria-label={t('projectUnsaved')}
                  title={t('projectUnsaved')}>●</span
                >{/if}
            </button>
            <button
              type="button"
              class="code-project-close"
              aria-label={t('projectCloseTab', { name: nameOf(tab.path) })}
              onclick={() => close(tab)}>×</button
            >
          </div>
        {/each}
      </div>
      {#each tabs as tab (tab.path)}
        <div class="code-project-pane" hidden={tab.path !== active}>
          <ProjectText
            path={tab.path}
            text={tab.text}
            onEdit={(text) => edit(tab.path, text)}
            onSave={() => void save(tab.path)}
            onView={(view) => (view ? views.set(tab.path, view) : views.delete(tab.path))}
          />
        </div>
      {/each}
      {#if activeTab}
        {@const tab = activeTab}
        <div class="code-project-save">
          <button
            type="button"
            data-project-action="save"
            disabled={!isEdited(tab)}
            onclick={() => save(tab.path)}
          >
            {t('projectSave')}
          </button>
        </div>
      {/if}
    </div>
  {/if}
</section>
