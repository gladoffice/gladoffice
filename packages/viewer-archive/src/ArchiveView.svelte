<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import type { Archive, Entry } from './archive'
  import { text, type Key, type Strings } from './i18n'
  import { buildTree, filesOf, rows as rowsOf, type Node, type SortKey } from './tree'

  /**
   * The Archive viewer's content (docs/spec/viewers.md, Archive): Extract and Extract all,
   * a filter, and the entries as a tree with sortable columns. Only the rows in sight are
   * drawn, so an archive of many thousand entries stays quick.
   */
  let {
    archive,
    lang,
    strings,
    status,
    onOpen,
    canOpen = () => true,
    onExtract,
  }: {
    archive: Archive
    lang: Lang
    strings: Strings
    /** what the last action said (extracting, an error) */
    status: string
    onOpen: (entry: Entry) => void
    /** whether the shell opens this entry in one of its editors or viewers */
    canOpen?: (entry: Entry) => boolean
    onExtract: (entries: Entry[]) => void
  } = $props()

  const ROW = 28
  const OVERSCAN = 10
  const t = (key: Key, params?: Record<string, string | number>) => text(strings, lang, key, params)

  const root = $derived(buildTree(archive.entries))
  let folded = $state.raw(new Set<string>())
  let key = $state<SortKey>('name')
  let descending = $state(false)
  let filter = $state('')
  let selected = $state.raw(new Set<string>())
  let active = $state(0)
  let scrollTop = $state(0)
  let height = $state(0)
  let list: HTMLDivElement | undefined = $state()

  const shown = $derived(rowsOf(root, { folded, key, descending, filter }))
  const first = $derived(Math.max(0, Math.floor(scrollTop / ROW) - OVERSCAN))
  const last = $derived(Math.min(shown.length, Math.ceil((scrollTop + height) / ROW) + OVERSCAN))
  const id = `va-${Math.random().toString(36).slice(2)}`

  const sizeFormat = $derived(
    (['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const).map(
      (unit) =>
        new Intl.NumberFormat(lang, {
          style: 'unit',
          unit,
          unitDisplay: 'short',
          maximumFractionDigits: unit === 'byte' ? 0 : 1,
        }),
    ),
  )
  const dateFormat = $derived(
    new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }),
  )

  function size(bytes: number | undefined): string {
    if (bytes === undefined) return ''
    let unit = 0
    let value = bytes
    while (value >= 1024 && unit < 3) {
      value /= 1024
      unit++
    }
    return sizeFormat[unit]!.format(value)
  }

  function sortBy(next: SortKey) {
    if (key === next) descending = !descending
    else {
      key = next
      descending = false
    }
  }

  function toggleFold(node: Node) {
    const next = new Set(folded)
    if (next.has(node.path)) next.delete(node.path)
    else next.add(node.path)
    folded = next
  }

  function choose(index: number, add: boolean) {
    const node = shown[index]?.node
    if (!node) return
    active = index
    const next = new Set(add ? selected : [])
    if (add && next.has(node.path)) next.delete(node.path)
    else next.add(node.path)
    selected = next
  }

  function activate(node: Node) {
    if (node.dir) toggleFold(node)
    else if (node.entry && !node.entry.blocked && canOpen(node.entry)) onOpen(node.entry)
  }

  function reveal(index: number) {
    if (!list) return
    const top = index * ROW
    if (top < list.scrollTop) list.scrollTop = top
    else if (top + ROW > list.scrollTop + list.clientHeight)
      list.scrollTop = top + ROW - list.clientHeight
  }

  function move(index: number) {
    if (!shown.length) return
    const next = Math.max(0, Math.min(shown.length - 1, index))
    choose(next, false)
    reveal(next)
  }

  function onkeydown(event: KeyboardEvent) {
    const row = shown[active]
    const page = Math.max(1, Math.floor(height / ROW) - 1)
    switch (event.key) {
      case 'ArrowDown':
        move(active + 1)
        break
      case 'ArrowUp':
        move(active - 1)
        break
      case 'PageDown':
        move(active + page)
        break
      case 'PageUp':
        move(active - page)
        break
      case 'Home':
        move(0)
        break
      case 'End':
        move(shown.length - 1)
        break
      case 'ArrowRight':
        if (row?.node.dir && folded.has(row.node.path)) toggleFold(row.node)
        else return
        break
      case 'ArrowLeft':
        if (row?.node.dir && !folded.has(row.node.path)) toggleFold(row.node)
        else if (row && row.depth > 0) {
          const parent = row.node.path.slice(0, row.node.path.lastIndexOf('/'))
          move(shown.findIndex((r) => r.node.path === parent))
        } else return
        break
      case 'Enter':
        if (row) activate(row.node)
        break
      case ' ':
        if (row) choose(active, true)
        break
      default:
        return
    }
    event.preventDefault()
  }

  function extractChosen() {
    onExtract(filesOf(shown.filter((r) => selected.has(r.node.path)).map((r) => r.node)))
  }

  const columns: Array<{ key: SortKey; label: Key }> = [
    { key: 'name', label: 'name' },
    { key: 'size', label: 'size' },
    { key: 'packed', label: 'packed' },
    { key: 'modified', label: 'modified' },
  ]
</script>

<div class="va">
  <div class="va-bar">
    <input
      class="va-filter"
      type="search"
      placeholder={t('filter')}
      aria-label={t('filter')}
      bind:value={filter}
    />
    <button type="button" disabled={selected.size === 0} onclick={extractChosen}
      >{t('extract')}</button
    >
    <button
      type="button"
      disabled={archive.entries.length === 0}
      onclick={() => onExtract(archive.entries)}>{t('extractAll')}</button
    >
    <span class="va-status" role="status">{status}</span>
  </div>
  <div class="va-row va-head">
    {#each columns as column (column.key)}
      <button type="button" class="va-sort" onclick={() => sortBy(column.key)}>
        {t(column.label)}{#if key === column.key}<span aria-hidden="true"
            >{descending ? ' ↓' : ' ↑'}</span
          >{/if}
      </button>
    {/each}
  </div>
  <div
    class="va-list"
    role="tree"
    tabindex="0"
    aria-label={t('entries')}
    aria-multiselectable="true"
    aria-activedescendant={shown[active] ? `${id}-${active}` : undefined}
    bind:this={list}
    bind:clientHeight={height}
    onscroll={(event) => (scrollTop = event.currentTarget.scrollTop)}
    {onkeydown}
  >
    <div class="va-rows" style:height="{shown.length * ROW}px">
      {#each shown.slice(first, last) as row, i (row.node.path)}
        {@const index = first + i}
        {@const node = row.node}
        <!-- svelte-ignore a11y_click_events_have_key_events (the tree takes the keys, aria-activedescendant names the row) -->
        <div
          id="{id}-{index}"
          class="va-row va-entry"
          class:active={index === active}
          class:blocked={node.entry?.blocked}
          role="treeitem"
          tabindex="-1"
          aria-level={row.depth + 1}
          aria-expanded={node.dir ? !folded.has(node.path) : undefined}
          aria-selected={selected.has(node.path)}
          style:top="{index * ROW}px"
          onclick={(event) => choose(index, event.ctrlKey || event.metaKey)}
          ondblclick={() => activate(node)}
          data-path={node.path}
        >
          <span class="va-name" style:padding-inline-start="{row.depth * 16}px">
            {#if node.dir}
              <button
                type="button"
                class="va-fold"
                tabindex="-1"
                aria-hidden="true"
                onclick={(event) => {
                  event.stopPropagation()
                  toggleFold(node)
                }}
              >
                <svg viewBox="0 0 16 16" class:open={!folded.has(node.path)}
                  ><path d="M6 4l4 4-4 4" /></svg
                >
              </button>
            {:else}
              <span class="va-fold-space"></span>
            {/if}
            <span class="va-label" title={row.label}>{row.label}</span>
            {#if node.entry?.blocked}<span class="va-note">{t('tooLarge')}</span>{/if}
          </span>
          <span class="va-num">{size(node.size)}</span>
          <span class="va-num">{node.dir ? '' : size(node.packed)}</span>
          <span class="va-date">{node.modified ? dateFormat.format(node.modified) : ''}</span>
        </div>
      {/each}
    </div>
    {#if shown.length === 0}
      <p class="va-empty">{t(filter.trim() ? 'noMatch' : 'empty')}</p>
    {/if}
  </div>
</div>

<style>
  .va {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    container-type: inline-size;
    font: var(--text-md) / 1.4 var(--font-ui);
    color: var(--text);
    background: var(--surface);
  }
  .va-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border-bottom: 1px solid var(--border);
  }
  .va-filter {
    flex: 0 1 240px;
    min-width: 120px;
    height: var(--control-height);
    padding: 0 var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .va-bar button {
    height: var(--control-height);
    padding: 0 var(--space-4);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .va-bar button:hover:not(:disabled) {
    background: var(--hover);
  }
  .va-bar button:disabled {
    opacity: var(--disabled-opacity);
    cursor: default;
  }
  .va-status {
    flex: 1;
    min-width: 0;
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .va-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 7em 7em 11em;
    align-items: center;
    gap: var(--space-3);
    padding: 0 var(--space-4);
  }
  .va-head {
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .va-sort {
    height: var(--control-height);
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-secondary);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .va-sort:hover {
    color: var(--text);
  }
  .va-head .va-sort:not(:first-child) {
    text-align: end;
  }
  .va-list {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: auto;
    outline: none;
  }
  .va-list:focus-visible .va-entry.active {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .va-rows {
    position: relative;
  }
  .va-entry {
    position: absolute;
    inset-inline: 0;
    height: 28px;
    cursor: default;
    user-select: none;
  }
  .va-entry:hover {
    background: var(--hover);
  }
  .va-entry[aria-selected='true'] {
    background: var(--active-bg);
  }
  .va-entry.blocked .va-label {
    color: var(--text-tertiary);
  }
  .va-name {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
  }
  .va-fold,
  .va-fold-space {
    flex: none;
    width: 18px;
    height: 18px;
  }
  .va-fold {
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .va-fold svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    transition: transform var(--transition-fast);
  }
  .va-fold svg.open {
    transform: rotate(90deg);
  }
  .va-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .va-note {
    flex: none;
    color: var(--warning);
    font-size: var(--text-sm);
  }
  .va-num,
  .va-date {
    text-align: end;
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    font-variant-numeric: tabular-nums;
  }
  .va-empty {
    margin: var(--space-6);
    color: var(--text-secondary);
    text-align: center;
  }
  @container (max-width: 560px) {
    .va-row {
      grid-template-columns: minmax(0, 1fr) 6em;
    }
    .va-row > :nth-child(n + 3) {
      display: none;
    }
  }
</style>
