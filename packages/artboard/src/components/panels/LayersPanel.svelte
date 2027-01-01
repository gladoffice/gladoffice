<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { ChevronRight, Columns3, Eye, EyeOff, Lock, LockOpen, Rows3 } from 'lucide'
  import type { CanvasElement, GroupElement } from '../../types'
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { iconOf as typeIcon, labelOf } from './elementLabel'
  import { pagePlacement } from '../../utils/transform'
  import { preview } from '../responsive/preview.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { visibleWindow } from '@gladoffice/ui/in-view'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import {
    flattenLayers,
    moveAmongSiblings,
    panToShow,
    rangeIds,
    reveal,
    scrollToShow,
    type LayerRow,
  } from './layersTree'

  /**
   * The page's elements as a tree, topmost first (docs/spec/editors.md, Layers panel).
   * Only the rows in view are drawn; the model is in ./layersTree.ts.
   */
  const INDENT = 12

  const iconOf = (el: CanvasElement) =>
    el.type === 'group' && el.autoLayout
      ? el.autoLayout.direction === 'row'
        ? Columns3
        : Rows3
      : typeIcon(el)

  // ── rows: touch gets 44 px rows
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  const rowHeight = coarse ? 44 : 28

  let expanded = $state.raw<ReadonlySet<string>>(new Set())
  const rows = $derived(flattenLayers(editor.page.elements, expanded))
  const indexOf = $derived(new Map(rows.map((r, i) => [r.el.id, i])))
  const selected = $derived(new Set(editor.selection))

  // ── the window of rows in view, in the panel's scroller
  let list = $state<HTMLElement | null>(null)
  let scroller: HTMLElement | null = null
  let scrollTop = $state(0)
  let viewHeight = $state(600)
  /** the list's top inside the scroller's content */
  let listTop = 0
  const win = $derived(visibleWindow(scrollTop - listTop, viewHeight, rowHeight, rows.length))

  function measure() {
    if (!list || !scroller) return
    listTop =
      list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
    viewHeight = scroller.clientHeight
    scrollTop = scroller.scrollTop
  }

  $effect(() => {
    if (!list) return
    scroller = list.closest<HTMLElement>('.artboard-scroll') ?? list.parentElement
    const s = scroller
    if (!s) return
    measure()
    const onScroll = () => (scrollTop = s.scrollTop)
    s.addEventListener('scroll', onScroll, { passive: true })
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    resize?.observe(s)
    return () => {
      s.removeEventListener('scroll', onScroll)
      resize?.disconnect()
    }
  })

  /** scrolls the panel to row `id` when it is out of view */
  function showRow(id: string) {
    const i = indexOf.get(id)
    if (i === undefined || !scroller) return
    measure()
    const to = scrollToShow(i, rowHeight, scrollTop - listTop, viewHeight)
    if (to !== null) {
      scroller.scrollTop = to + listTop
      scrollTop = scroller.scrollTop
    }
  }

  // ── selecting on the canvas reveals the rows
  $effect(() => {
    const ids = editor.selection
    untrack(() => {
      if (!ids.length) return
      const next = reveal(editor.page.elements, expanded, ids)
      if (next !== expanded) expanded = next
      void tick().then(() => showRow(ids[0]!))
    })
  })

  /** pans the canvas to `id` when it is out of view */
  function showOnCanvas(id: string) {
    const place = pagePlacement(preview.layout?.page ?? editor.page, id)
    if (!place) return
    const pan = panToShow(place, editor.zoom, editor.pan, editor.viewportSize)
    if (pan) editor.setViewport(editor.zoom, pan)
  }

  // ── expanding
  function setExpanded(id: string, open: boolean) {
    if (expanded.has(id) === open) return
    const next = new Set(expanded)
    if (open) next.add(id)
    else next.delete(id)
    expanded = next
  }

  // ── selecting
  let anchor: string | null = null
  let focusId = $state<string | null>(null)
  const tabbable = $derived(
    focusId && indexOf.has(focusId)
      ? focusId
      : (editor.selection.find((id) => indexOf.has(id)) ?? rows[0]?.el.id),
  )

  function pick(id: string, how: { range?: boolean; toggle?: boolean } = {}) {
    focusId = id
    if (how.range && anchor) {
      editor.select(rangeIds(rows, anchor, id))
      return
    }
    anchor = id
    editor.select([id], { additive: how.toggle })
    if (!how.toggle || editor.selection.includes(id)) showOnCanvas(id)
  }

  async function focusRow(id: string) {
    focusId = id
    showRow(id)
    await tick()
    list?.querySelector<HTMLElement>(`[data-layer-id="${CSS.escape(id)}"]`)?.focus()
  }

  // ── reordering
  /** the ids of `parentId`'s children, stored bottom first */
  function siblingsOf(parentId: string | null): string[] {
    const parent = parentId ? findElement(editor.page, parentId) : null
    const els = parent?.type === 'group' ? (parent as GroupElement).children : editor.page.elements
    return els.map((e) => e.id)
  }

  function move(
    parentId: string | null,
    moving: string[],
    target: string,
    place: 'above' | 'below',
  ) {
    const before = siblingsOf(parentId)
    const after = moveAmongSiblings(before, moving, target, place)
    if (after.some((id, i) => id !== before[i]))
      editor.setElementOrder(after, parentId ?? undefined)
  }

  function onKeyDown(e: KeyboardEvent, i: number) {
    const row = rows[i]
    if (!row || e.target !== e.currentTarget) return
    const mod = e.ctrlKey || e.metaKey
    // into a group is where its chevron points
    const rtl = getComputedStyle(e.currentTarget as HTMLElement).direction === 'rtl'
    const [inward, outward] = rtl ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft']
    let handled = true
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      // one place up or down among its siblings
      const sibs = siblingsOf(row.parentId)
      const at = sibs.indexOf(row.el.id)
      const target = sibs[at + (e.key === 'ArrowUp' ? 1 : -1)]
      if (target) move(row.parentId, [row.el.id], target, e.key === 'ArrowUp' ? 'above' : 'below')
      void tick().then(() => focusRow(row.el.id))
    } else if (e.key === 'ArrowDown' && rows[i + 1]) void focusRow(rows[i + 1]!.el.id)
    else if (e.key === 'ArrowUp' && rows[i - 1]) void focusRow(rows[i - 1]!.el.id)
    else if (e.key === 'Home' && rows.length) void focusRow(rows[0]!.el.id)
    else if (e.key === 'End' && rows.length) void focusRow(rows[rows.length - 1]!.el.id)
    else if (e.key === inward) {
      if (row.branch && !row.expanded) setExpanded(row.el.id, true)
      else if (row.expanded && rows[i + 1]) void focusRow(rows[i + 1]!.el.id)
    } else if (e.key === outward) {
      if (row.expanded) setExpanded(row.el.id, false)
      else if (row.parentId) void focusRow(row.parentId)
    } else if (e.key === 'Enter') pick(row.el.id, { range: e.shiftKey, toggle: mod })
    else {
      handled = ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)
      // the shortcuts, on the window, delete the row after this
      if (e.key === 'Delete' || e.key === 'Backspace')
        setTimeout(() => {
          if (rows.length && !indexOf.has(row.el.id))
            void focusRow(rows[Math.min(i, rows.length - 1)]!.el.id)
        })
    }
    if (handled) {
      // the canvas never sees them (the arrows would nudge the selection)
      e.preventDefault()
      e.stopPropagation()
    }
  }

  // ── renaming
  let renamingId = $state<string | null>(null)
  let draft = $state('')

  const commitRename = (id: string) => {
    if (renamingId !== id) return
    const name = draft.trim()
    editor.updateElements([id], (el) => {
      el.name = name || undefined
    })
    renamingId = null
  }

  const toggle = (id: string, key: 'hidden' | 'locked') =>
    editor.updateElements([id], (el) => {
      el[key] = !el[key] || undefined
    })

  // ── dragging rows among their siblings
  let drag = $state.raw<{ parentId: string | null; ids: string[] } | null>(null)
  let drop = $state.raw<{ target: string; place: 'above' | 'below' } | null>(null)

  function startDrag(e: DragEvent, row: LayerRow) {
    const id = row.el.id
    const sel = editor.selection
    const together =
      selected.has(id) &&
      sel.every((s) => {
        const r = indexOf.get(s)
        return r !== undefined && rows[r]!.parentId === row.parentId
      })
    drag = { parentId: row.parentId, ids: together ? [...sel] : [id] }
    e.dataTransfer?.setData('text/plain', id)
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
  }

  function overRow(e: DragEvent, row: LayerRow) {
    if (!drag || row.parentId !== drag.parentId || drag.ids.includes(row.el.id)) {
      drop = null
      return
    }
    e.preventDefault()
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    // below an open group would read as inside it
    const lower = e.clientY > rect.top + rect.height / 2 && !row.expanded
    drop = { target: row.el.id, place: lower ? 'below' : 'above' }
  }

  function endDrag() {
    drag = null
    drop = null
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    if (drag && drop) move(drag.parentId, drag.ids, drop.target, drop.place)
    endDrag()
  }

  const indicator = $derived.by(() => {
    if (!drop) return null
    const i = indexOf.get(drop.target)
    if (i === undefined) return null
    return { top: (drop.place === 'below' ? i + 1 : i) * rowHeight, depth: rows[i]!.depth }
  })
</script>

{#if !rows.length}
  <div class="artboard-panel-empty">{t('No elements yet')}</div>
{:else}
  <div
    bind:this={list}
    role="tree"
    aria-label={t('Layers')}
    aria-multiselectable="true"
    tabindex="-1"
    class="tree"
    style="height:{rows.length * rowHeight}px"
    ondragover={(e) => {
      if (drag) e.preventDefault()
    }}
    ondrop={onDrop}
  >
    {#each rows.slice(win.start, win.end) as row, k (row.el.id)}
      {@const i = win.start + k}
      {@const el = row.el}
      {@const isSelected = selected.has(el.id)}
      {@const frame = el.type === 'group' && !!el.autoLayout}
      <div
        role="treeitem"
        aria-level={row.depth + 1}
        aria-setsize={rows.length}
        aria-posinset={i + 1}
        aria-selected={isSelected}
        aria-expanded={row.branch ? row.expanded : undefined}
        aria-label={labelOf(el)}
        data-layer-id={el.id}
        tabindex={tabbable === el.id ? 0 : -1}
        draggable={renamingId !== el.id}
        ondragstart={(e) => startDrag(e, row)}
        ondragend={endDrag}
        ondragover={(e) => overRow(e, row)}
        onfocus={() => (focusId = el.id)}
        onkeydown={(e) => onKeyDown(e, i)}
        onclick={(e) => pick(el.id, { range: e.shiftKey, toggle: e.ctrlKey || e.metaKey })}
        class="treeitem"
        class:selected={isSelected}
        class:is-hidden={el.hidden}
        style="top:{i * rowHeight}px;height:{rowHeight}px;padding-inline-start:{4 +
          row.depth * INDENT}px"
      >
        <span
          role="presentation"
          class="expander"
          class:branch={row.branch}
          onclick={(e) => {
            e.stopPropagation()
            if (row.branch) setExpanded(el.id, !row.expanded)
          }}
        >
          <Icon
            icon={ChevronRight}
            size={12}
            class="caret {row.expanded ? 'open' : ''}"
            mirrors={!row.expanded}
          />
        </span>
        <span
          class="kind"
          class:frame
          class:selected={isSelected}
          title={frame ? t('Layout frame') : undefined}
          data-layout-frame={frame || undefined}
        >
          <Icon icon={iconOf(el)} size={14} />
        </span>
        {#if renamingId === el.id}
          <input
            type="text"
            aria-label={labelOf(el)}
            bind:value={draft}
            {@attach (node) => node.focus()}
            onfocus={(e) => e.currentTarget.select()}
            onblur={() => commitRename(el.id)}
            onkeydown={(e) => {
              e.stopPropagation()
              if (isComposing(e)) return
              if (e.key === 'Enter') commitRename(el.id)
              if (e.key === 'Escape') renamingId = null
            }}
            onclick={(e) => e.stopPropagation()}
            class="rename"
          />
        {:else}
          <span
            role="presentation"
            class="name"
            ondblclick={(e) => {
              e.stopPropagation()
              renamingId = el.id
              draft = el.name ?? labelOf(el)
            }}
          >
            {labelOf(el)}
          </span>
        {/if}
        <button
          type="button"
          tabindex="-1"
          title={el.hidden ? t('Show') : t('Hide')}
          aria-label={el.hidden ? t('Show') : t('Hide')}
          data-command={el.hidden ? 'panel.layers.Show' : 'panel.layers.Hide'}
          onclick={(e) => {
            e.stopPropagation()
            toggle(el.id, 'hidden')
          }}
          class="row-btn"
          class:reveal={!el.hidden}
        >
          <Icon icon={el.hidden ? EyeOff : Eye} size={13} />
        </button>
        <button
          type="button"
          tabindex="-1"
          title={el.locked ? t('Unlock') : t('Lock')}
          aria-label={el.locked ? t('Unlock') : t('Lock')}
          data-command={el.locked ? 'panel.layers.Unlock' : 'panel.layers.Lock'}
          onclick={(e) => {
            e.stopPropagation()
            toggle(el.id, 'locked')
          }}
          class="row-btn"
          class:reveal={!el.locked}
        >
          <Icon icon={el.locked ? Lock : LockOpen} size={13} />
        </button>
      </div>
    {/each}
    {#if indicator}
      <div
        class="drop-line"
        style="top:{indicator.top}px;left:{8 + 4 + indicator.depth * INDENT}px"
      ></div>
    {/if}
  </div>
{/if}

<style>
  .tree {
    position: relative;
    margin-block: 0.5rem;
  }

  .treeitem {
    position: absolute;
    inset-inline: 0.5rem;
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    padding-right: 0.25rem;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
    outline-style: none;
  }

  .treeitem.selected {
    background-color: var(--color-brand-50);
    box-shadow: 0 0 0 1px var(--color-brand-200);
  }

  .treeitem:focus-visible {
    box-shadow: 0 0 0 2px var(--color-brand-500);
  }

  @media (hover: hover) {
    .treeitem:not(.selected):hover {
      background-color: var(--color-ink-50);
    }
  }

  .treeitem.is-hidden {
    opacity: 50%;
  }

  .expander {
    display: flex;
    height: 1.25rem;
    width: 1rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    color: var(--color-ink-400);
  }

  @media (pointer: coarse) {
    .expander {
      height: 2.25rem;
      width: 1.75rem;
    }
  }

  .expander:not(.branch) {
    visibility: hidden;
  }

  @media (hover: hover) {
    .expander.branch:hover {
      color: var(--color-ink-700);
    }
  }

  .expander :global(.caret) {
    transition-property: transform, translate, scale, rotate;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .expander :global(.caret.open) {
    rotate: 90deg;
  }

  .kind {
    color: var(--color-ink-400);
  }

  .kind.frame {
    color: var(--color-ink-600);
  }

  .kind.selected {
    color: var(--color-brand-600);
  }

  .rename {
    min-width: 0;
    flex: 1;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-brand-300);
    background-color: var(--color-surface);
    padding-inline: 0.25rem;
    padding-block: 0.125rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-900);
    outline-style: none;
  }

  .name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }

  .row-btn {
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    color: var(--color-ink-400);
    transition-property: all;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (pointer: coarse) {
    .row-btn {
      height: 2.25rem;
      width: 2.25rem;
    }
  }

  @media (hover: hover) {
    .row-btn:hover {
      color: var(--color-ink-700);
      background-color: var(--color-ink-100);
    }
  }

  /* Show/Hide and Lock show on the row's hover or focus while they are off; always on
     touch screens */
  .row-btn.reveal {
    opacity: 0%;
  }

  .treeitem:focus-visible .row-btn.reveal {
    opacity: 100%;
  }

  @media (pointer: coarse) {
    .row-btn.reveal {
      opacity: 100%;
    }
  }

  @media (hover: hover) {
    .treeitem:hover .row-btn.reveal {
      opacity: 100%;
    }
  }

  .drop-line {
    pointer-events: none;
    position: absolute;
    right: 0.5rem;
    height: 0.125rem;
    translate: 0 -1px;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-brand-500);
  }
</style>
