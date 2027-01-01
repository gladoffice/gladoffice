<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- docs/spec/editors/code-text.md, Project folder -->
<script lang="ts">
  import type { Platform } from '@gladoffice/platform'
  import type { DirectoryHandleLike } from '@gladoffice/platform/package-folder'
  import { nameOf, parentOf, ProjectError } from './project'
  import { collapse, emptyTree, expand, refresh, rows, treeKey, type TreeRow } from './tree'
  import { ProjectFiles, type OpenFile } from './files.svelte'
  import { translate, type CodeKey, type CodeStrings } from '../strings'
  import type { Params } from '@gladoffice/i18n'
  import { tabList } from '@gladoffice/ui/tab-keys'
  import ProjectText from './ProjectText.svelte'
  import type { ProjectHost } from './agent'
  import { onMount, tick } from 'svelte'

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

  const uid = $props.id()
  const t = (key: CodeKey, params?: Params) => translate(strings, key, params)

  let project = $state.raw<ProjectFiles | null>(null)
  const unsaved = $derived(project?.open.filter((file) => file.edited).length ?? 0)

  $effect(() => onUnsaved?.(unsaved))
  onMount(() => onHost?.({ project: () => project }))

  const ask = (about: 'replace' | 'close', path: string) =>
    about === 'close'
      ? platform.dialogs.confirm(t('projectConfirmClose', { name: nameOf(path) }))
      : platform.dialogs.confirm(t('projectChangedOnDisk', { name: nameOf(path) }), {
          confirm: t('searchReplaceOne'),
        })

  const canPick = $derived(
    platform.files.canSaveFolders?.() === true && !!platform.files.pickProjectFolder,
  )
  let tree = $state.raw(emptyTree())
  // a new array on every change: the rows follow the tree's listings
  let visible = $state.raw<TreeRow[]>([])
  let selected = $state<string | null>(null)
  let notice = $state<string | null>(null)
  // the inline name field: a new file in `folder`, or a new name for `path`
  let naming = $state<{ mode: 'new'; folder: string } | { mode: 'rename'; path: string } | null>(
    null,
  )
  let nameValue = $state('')

  function report(error: unknown, path = '') {
    const name = nameOf(path)
    if (error instanceof ProjectError) {
      const key = {
        'bad-path': 'projectErrorBadName',
        exists: 'projectErrorExists',
        missing: 'projectErrorMissing',
        'too-large': 'projectErrorTooLarge',
        'not-text': 'projectErrorNotText',
        changed: 'projectChangedOnDisk',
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
    const count = unsaved
    if (count && !(await platform.dialogs.confirm(t('projectUnsavedFiles', { count })))) return
    await show(handle)
    await platform.files.rememberProjectFolder?.(handle)
  }

  async function show(handle: DirectoryHandleLike) {
    const { fsaDirectory } = await import('@gladoffice/platform/package-folder')
    reopen = null
    project = new ProjectFiles(fsaDirectory(handle), ask)
    tree = emptyTree()
    await run(() => list(''))
  }

  const list = (folder: string) => project!.run(() => expand(project!.root, tree, folder))
  const relist = () => project!.run(() => refresh(project!.root, tree))

  // the folder kept from the last visit, waiting for the click the browser's permission needs
  let reopen = $state.raw<DirectoryHandleLike | null>(null)

  async function reopenFolder() {
    const handle = reopen!
    const state = await handle.requestPermission?.({ mode: 'readwrite' })
    if (state === undefined || state === 'granted') await show(handle)
  }

  onMount(() => {
    void platform.files.recallProjectFolder?.().then((kept) => {
      if (!kept || project) return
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

  /** whether what had the focus is gone; a slow folder leaves time to go on elsewhere */
  const focusLost = () => document.activeElement === document.body

  /** the name field, a row or a tab is gone: the focus goes to the tree's tab stop */
  async function focusTree() {
    await tick()
    if (focusLost()) treeElement?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
  }

  async function tabKeydown(event: KeyboardEvent, file: OpenFile) {
    if (event.key !== 'Delete' || !project) return
    event.preventDefault()
    // a held key would close every tab, then reach the files
    if (event.repeat) return
    const tabs = (event.currentTarget as HTMLElement).closest('[role="tablist"]')
    await project.close(file)
    await tick()
    if (focusLost()) tabs?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
    await focusTree()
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
    else if (!event.repeat) void remove()
  }

  function toggle(row: TreeRow) {
    selected = row.entry.path
    if (row.entry.kind === 'file')
      return void run(() => project!.show(row.entry.path), row.entry.path)
    if (row.expanded) {
      collapse(tree, row.entry.path)
      visible = rows(tree)
    } else void run(() => list(row.entry.path), row.entry.path)
  }

  const save = (file: OpenFile) =>
    run(async () => {
      if (await project!.save(file)) await relist()
    }, file.path)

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
    if (!job || !project) return
    await run(async () => {
      if (job.mode === 'new') {
        const path = await project!.create(job.folder, nameValue)
        await list(job.folder)
        selected = path
        await project!.show(path)
      } else {
        selected = await project!.rename(job.path, nameValue)
        await relist()
      }
    })
    await focusTree()
  }

  async function remove() {
    const path = selected
    const row = visible.find((r) => r.entry.path === path)
    if (!path || row?.entry.kind !== 'file') return
    const index = visible.indexOf(row)
    if (!(await platform.dialogs.confirm(t('projectConfirmDelete', { name: nameOf(path) })))) return
    await run(async () => {
      await project!.remove(path)
      selected = null
      await relist()
    }, path)
    if (selected) return
    // the row that took its place
    selected = (visible[index] ?? visible.at(-1))?.entry.path ?? null
    await focusTree()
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
      {#if reopen && !project}
        <button type="button" class="code-project-reopen" onclick={reopenFolder}>
          {t('projectReopen', { name: reopen.name })}
        </button>
      {/if}
      {#if project}
        <button type="button" data-project-action="refresh" onclick={() => run(relist)}>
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
    {:else if !project}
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
          onkeydown={(e) => {
            if (e.key !== 'Escape') return
            naming = null
            void focusTree()
          }}
        />
      </form>
    {/if}
    {#if project}
      <ul
        class="code-project-tree"
        role="tree"
        aria-label={project.root.name}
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
            onfocus={() => (selected = row.entry.path)}
            onclick={() => toggle(row)}
          >
            {#if row.entry.kind === 'directory'}<span aria-hidden="true"
                >{row.expanded ? '▾ ' : '▸ '}</span
              >{/if}{row.entry.name}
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
  {#if project?.open.length}
    {@const files = project}
    <div class="code-project-editor">
      <div
        class="code-project-tabs"
        role="tablist"
        aria-label={t('projectPanel')}
        {@attach tabList}
      >
        {#each files.open as tab, i (tab)}
          <div class="code-project-tab" class:active={tab === files.active}>
            <button
              type="button"
              role="tab"
              id="{uid}-tab-{i}"
              aria-controls="{uid}-pane-{i}"
              aria-selected={tab === files.active}
              aria-keyshortcuts="Delete"
              title={tab.path}
              data-project-tab={tab.path}
              onkeydown={(event) => void tabKeydown(event, tab)}
              onclick={() => (files.active = tab)}
            >
              {nameOf(tab.path)}{#if tab.edited}<span
                  class="code-project-dot"
                  role="img"
                  aria-label={t('projectUnsaved')}
                  title={t('projectUnsaved')}>●</span
                >{/if}
            </button>
            <!-- a tab list holds tabs only: this is for the pointer, Delete for the keys -->
            <button
              type="button"
              class="code-project-close"
              tabindex="-1"
              aria-hidden="true"
              title={t('projectCloseTab', { name: nameOf(tab.path) })}
              onclick={() => files.close(tab)}>×</button
            >
          </div>
        {/each}
      </div>
      {#each files.open as tab, i (tab)}
        <div
          class="code-project-pane"
          role="tabpanel"
          id="{uid}-pane-{i}"
          aria-labelledby="{uid}-tab-{i}"
          hidden={tab !== files.active}
        >
          <ProjectText file={tab} onSave={() => void save(tab)} />
        </div>
      {/each}
      {#if files.active}
        {@const tab = files.active}
        <div class="code-project-save">
          <button
            type="button"
            data-project-action="save"
            disabled={!tab.edited}
            onclick={() => save(tab)}
          >
            {t('projectSave')}
          </button>
        </div>
      {/if}
    </div>
  {/if}
</section>
