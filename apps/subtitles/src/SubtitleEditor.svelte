<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'

  // loaded on first use, once for every Subtitle tab of the page (docs/spec/subtitles.md, 9)
  const mediaPane = lazyPart(() => import('./MediaPane.svelte'))
  const timingDialog = lazyPart(() => import('./TimingDialog.svelte'))
  const findBar = lazyPart(() => import('./FindBar.svelte'))
</script>

<script lang="ts">
  import { tick } from 'svelte'
  import { Clapperboard, Combine, Plus, Search, Split, Trash2 } from 'lucide'
  import type { IconNode } from 'lucide'
  import { IS_MAC, platformShortcuts } from '@gladoffice/i18n'
  import {
    TEXT_ENCODING_LABELS,
    TEXT_ENCODINGS,
    type TextEncodingName,
  } from '@gladoffice/platform/text'
  import { isEditableTarget } from '@gladoffice/ui/editable-target'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { focusFirstRow } from '@gladoffice/ui/svelte/menu'
  import MenuBar, { type MenuBarMenu, type MenuBarRow } from '@gladoffice/ui/svelte/MenuBar.svelte'
  import ShortcutsButton from '@gladoffice/ui/svelte/ShortcutsButton.svelte'
  import ToolbarOverflow, { type ToolbarGroup } from '@gladoffice/ui/svelte/ToolbarOverflow.svelte'
  import type { SubtitleController, TimingTool } from './controller.svelte'
  import CueFields from './CueFields.svelte'
  import CueTable from './CueTable.svelte'
  import { uiLang, type Key } from './i18n'

  /** The Subtitle editor (docs/spec/subtitles.md, 9): File row, media, cues, the cue's fields. */
  let {
    controller: c,
    title,
    unsaved,
    front,
    encoding,
    canReread,
    onEncoding,
    onOpen,
    onSave,
    onSaveAs,
  }: {
    controller: SubtitleController
    /** the file's name: the editor's accessible name */
    title: string
    unsaved: boolean
    /** the tab is in front */
    front: boolean
    /** the encoding a file was read in that is not plainly Unicode: another one can be chosen */
    encoding: TextEncodingName | undefined
    /** the file can be read again: nothing was edited */
    canReread: boolean
    onEncoding: (encoding: TextEncodingName) => void
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
  } = $props()

  let root: HTMLDivElement
  let fields = $state<{ edit(): void }>()
  let menuOpen = $state<string | null>(null)
  let finding = $state(false)
  let timing = $state<TimingTool>()
  let shortcutsOpen = $state(false)

  const table = () => root.querySelector<HTMLElement>('[data-su-table]')
  const keys = (shortcut: string) => platformShortcuts(shortcut, uiLang(c.lang))
  const some = $derived(c.selected.size > 0)
  const none = $derived(!c.doc.cues.length)
  const encodings = TEXT_ENCODINGS.map((value) => ({ value, label: TEXT_ENCODING_LABELS[value] }))

  /** a part that did not load says why; the command can be run again */
  async function withPart(part: { load(): Promise<unknown> }, open: () => void) {
    try {
      await part.load()
      open()
    } catch (error) {
      c.say(error instanceof Error ? error.message : String(error), true)
    }
  }

  function link() {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'video/*,audio/*'
    input.onchange = () => {
      const file = input.files?.[0]
      if (file) void withPart(mediaPane, () => c.link(file))
    }
    input.click()
  }

  async function addCue() {
    c.add()
    await tick()
    fields?.edit()
  }

  const find = () => void withPart(findBar, () => (finding = true))

  interface Command {
    key: Key
    run: () => void
    off?: boolean
    shortcut?: string
    icon?: IconNode
  }
  const edits = $derived<Command[]>([
    { key: 'addCue', run: () => void addCue(), shortcut: 'Insert', icon: Plus },
    { key: 'splitCue', run: () => c.split(), off: !c.cue, icon: Split },
    { key: 'mergeCues', run: () => c.merge(), off: c.selected.size < 2, icon: Combine },
    { key: 'deleteCues', run: () => c.remove(), off: !some, shortcut: '⌦', icon: Trash2 },
  ])
  const others = $derived<Command[]>([
    { key: 'selectAll', run: () => c.selectAll(), off: none, shortcut: '⌘A' },
    { key: 'sortCues', run: () => c.sort(), off: none },
    { key: 'findReplace', run: find, off: none, shortcut: '⌘F' },
  ])
  const timings = $derived<Command[]>([
    ...(['shift', 'changeSpeed', 'sync'] as const).map((tool) => ({
      key: tool,
      run: () => void withPart(timingDialog, () => (timing = tool)),
      off: tool === 'sync' ? c.doc.cues.length < 2 : none,
    })),
    { key: 'linkMedia', run: link },
  ])

  const row = ({ key, run, off = false, shortcut }: Command): MenuBarRow => ({
    label: c.t(key),
    ...(shortcut ? { shortcut: keys(shortcut) } : {}),
    disabled: off,
    command: `toolbar.${key}`,
    run,
  })
  const editEntries = (): MenuBarRow[] => [...edits.map(row), 'separator', ...others.map(row)]
  const timingEntries = (): MenuBarRow[] => [
    ...timings.slice(0, 3).map(row),
    'separator',
    ...timings.slice(3).map(row),
  ]
  const rowMenus = (): MenuBarMenu[] => [
    { id: 'edit', label: c.t('edit'), entries: editEntries, command: 'menu.edit' },
    { id: 'timing', label: c.t('timing'), entries: timingEntries, command: 'menu.timing' },
  ]
  const tools: Command[] = $derived([
    ...edits,
    { ...others[2]!, icon: Search },
    { ...timings[3]!, icon: Clapperboard },
  ])
  const groups: ToolbarGroup[] = [
    {
      id: 'menus',
      content: menus,
      items: () => [...editEntries(), 'separator', ...timingEntries()],
    },
    { id: 'tools', content: toolButtons, items: () => tools.map(row) },
    {
      id: 'help',
      content: help,
      items: () => [
        { label: c.t('shortcuts'), command: 'shortcuts.list', run: () => (shortcutsOpen = true) },
      ],
    },
  ]

  function keydown(event: KeyboardEvent) {
    const target = event.target as HTMLElement
    // a dialog and an open menu have their own keys
    if (target.closest('dialog, [role="menu"]')) return
    const mod = IS_MAC ? event.metaKey : event.ctrlKey
    const key = event.key.toLowerCase()
    const run = (command: () => void) => {
      event.preventDefault()
      command()
    }
    // in a field too: its own undo knows nothing of the document
    if (mod && !event.altKey) {
      if (key === 'z' && event.shiftKey) return run(() => c.redo())
      if (key === 'z') return run(() => c.undo())
      if (key === 'y') return run(() => c.redo())
      if (key === 'f') return run(find)
    }
    if (isEditableTarget(target)) return
    if (mod && key === 'a') return run(() => c.selectAll())
    if (mod || event.altKey) return
    if (key === 'insert') run(() => void addCue())
    else if (key === 'delete' || key === 'backspace') run(() => c.remove())
    else if (key === '?') run(() => (shortcutsOpen = true))
    else if (key === '[') run(() => c.timeHere('start'))
    else if (key === ']') run(() => c.timeHere('end'))
    // Space on a focused button presses it
    else if (key === ' ' && !target.closest('button')) run(() => c.togglePlay())
  }

  /** a command that disables or removes its own button gives the keys back to the table */
  async function keepFocus(event: MouseEvent) {
    const button = (event.target as HTMLElement).closest('button')
    if (!button) return
    await tick()
    const active = document.activeElement
    const lost = active === button || active === document.body || !active
    if ((button.disabled || !button.isConnected) && lost) table()?.focus()
  }

  $effect(() => {
    if (menuOpen) focusFirstRow(root.querySelector<HTMLElement>('.su-menus'))
  })
</script>

{#snippet menus()}
  <div
    class="su-menus"
    onfocusout={(event) => {
      const to = event.relatedTarget as Node | null
      const bar = event.currentTarget
      if (to && !bar.contains(to) && !to.contains(bar)) menuOpen = null
    }}
  >
    <MenuBar label={c.t('toolbar')} bind:open={menuOpen} menus={rowMenus()} />
  </div>
{/snippet}

{#snippet toolButtons()}
  {#each tools as { key, run, off, shortcut, icon } (key)}
    <button
      type="button"
      class="gladoffice-tool-button"
      data-command="toolbar.{key}"
      aria-label={c.t(key)}
      title={shortcut ? `${c.t(key)} (${keys(shortcut)})` : c.t(key)}
      disabled={off}
      onpointerdown={(event) => {
        // the caret stays in the text, where Split cuts
        if (key === 'splitCue') event.preventDefault()
      }}
      onclick={run}><Icon icon={icon!} size={16} /></button
    >
  {/each}
{/snippet}

{#snippet help()}
  <ShortcutsButton
    label={c.t('shortcuts')}
    class="gladoffice-tool-button"
    onclick={() => (shortcutsOpen = true)}
  />
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
<div
  class="su-editor gladoffice-form"
  role="application"
  aria-label={title}
  bind:this={root}
  onkeydown={keydown}
  onclickcapture={(event) => {
    // a message is about the last command: the next one clears it
    if ((event.target as HTMLElement).closest('button')) c.say('')
  }}
  onclick={keepFocus}
>
  <div class="gladoffice-file-row su-file-row">
    <FileMenu lang={c.lang} {onOpen} {onSave} {onSaveAs} />
    <QuickAccess
      lang={c.lang}
      canSave={unsaved}
      canUndo={c.canUndo}
      canRedo={c.canRedo}
      {onSave}
      onUndo={() => c.undo()}
      onRedo={() => c.redo()}
      search={() =>
        import('./command-search').then((m) =>
          m.source({ root: () => root, controller: () => c, menus: rowMenus }),
        )}
    />
    <ToolbarOverflow {groups} label={c.t('toolbar')} moreLabel={c.t('more')} />
  </div>
  {#if finding && findBar.component}
    <findBar.component
      controller={c}
      onClose={() => {
        finding = false
        table()?.focus()
      }}
    />
  {/if}
  {#if c.media && mediaPane.component}
    <mediaPane.component controller={c} {front} />
  {/if}
  <CueTable controller={c} onEditText={() => fields?.edit()} />
  {#if c.cue}
    <CueFields bind:this={fields} controller={c} cue={c.cue} onLeave={() => table()?.focus()} />
  {/if}
  <div class="su-status">
    <span>{c.t('cueCount', { count: c.doc.cues.length })}</span>
    {#if c.issues.length}
      <span data-su-problems>{c.t('problemCount', { count: c.issues.length })}</span>
      <button
        type="button"
        class="su-button"
        data-command="status.nextProblem"
        onclick={() => c.nextProblem()}>{c.t('nextProblem')}</button
      >
    {/if}
    {#if encoding}
      <Select
        action
        label={c.t('encoding')}
        title={c.t('encoding')}
        value={encoding}
        options={encodings}
        disabled={!canReread}
        data-command="status.encoding"
        onchange={(event) => onEncoding(event.currentTarget.value as TextEncodingName)}
      />
    {/if}
    <!-- in the page before its first message, so a screen reader hears that one too -->
    <span class="su-message" class:su-failed={c.failed} role="status">{c.message}</span>
  </div>
  {#if timing && timingDialog.component}
    <timingDialog.component controller={c} tool={timing} onClose={() => (timing = undefined)} />
  {/if}
</div>
{#if shortcutsOpen}
  {#await import('./ShortcutsList.svelte') then { default: ShortcutsList }}
    <ShortcutsList controller={c} onClose={() => (shortcutsOpen = false)} />
  {/await}
{/if}

<style>
  .su-editor {
    --accent: var(--kind-subtitles-accent, var(--color-btn-primary));
    --accent-dark: var(--kind-subtitles-accent-hover, var(--color-btn-primary-hover));
    --on-accent: var(--kind-subtitles-on-accent, var(--color-btn-primary-text));
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg-content);
    color: var(--text);
    font-family: var(--font-ui);
  }
  .su-file-row {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  /* the shared button in the toolbar's own button size and colour, whichever stylesheet loads last */
  .su-file-row :global(.gladoffice-shortcuts-button.gladoffice-tool-button) {
    width: var(--control-height);
    height: var(--control-height);
    border-radius: var(--radius-md);
    color: var(--text-secondary);
  }
  .su-status {
    flex: none;
    display: flex;
    gap: 12px;
    align-items: center;
    min-height: 32px;
    padding: 0 12px;
    border-top: 1px solid var(--border);
    background: var(--chrome-bg);
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
  .su-message {
    margin-inline-start: auto;
    color: var(--text);
  }
  .su-failed {
    color: var(--danger);
  }
  .su-editor :global(.su-button) {
    min-height: 24px;
    padding: 2px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font-size: var(--text-sm);
    white-space: nowrap;
    cursor: pointer;
  }
  .su-editor :global(.su-button:hover:not(:disabled)) {
    background: var(--bg-hover);
  }
  .su-editor :global(button:disabled) {
    opacity: var(--disabled-opacity);
  }
  @media (pointer: coarse) {
    .su-editor :global(.su-button),
    .su-editor :global(input[type='text']) {
      min-height: 44px;
    }
  }
</style>
