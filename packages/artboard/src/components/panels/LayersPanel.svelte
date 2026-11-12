<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { tick, untrack } from 'svelte'
  import {
    ChevronRight,
    Columns3,
    Eye,
    EyeOff,
    Group,
    Image as ImageIcon,
    Lock,
    LockOpen,
    Minus,
    Rows3,
    Shapes,
    Table,
    ChartColumnBig,
    Film,
    AppWindow,
    Box,
    Type,
  } from 'lucide'
  import type { CanvasElement, GroupElement } from '../../types'
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { shownName, t } from '../../i18n'
  import { shapeById } from '../../data/shapes'
  import { pagePlacement } from '../../utils/transform'
  import { preview } from '../responsive/preview.svelte'
  import Icon from '../ui/Icon.svelte'
  import {
    flattenLayers,
    moveAmongSiblings,
    panToShow,
    rangeIds,
    reveal,
    scrollToShow,
    visibleWindow,
    type LayerRow,
  } from './layersTree'

  /**
   * The page's elements as a tree, topmost first (docs/spec/editors.md, Layers panel).
   * Only the rows in view are drawn; the model is in ./layersTree.ts.
   */
  const LAYER_ICONS = {
    text: Type,
    image: ImageIcon,
    shape: Shapes,
    line: Minus,
    group: Group,
    table: Table,
    chart: ChartColumnBig,
    media: Film,
    embed: AppWindow,
    model3d: Box,
    form: Type,
  }
  const INDENT = 12

  function layerLabel(el: CanvasElement): string {
    if (el.name) return shownName(el.name)
    if (el.type === 'text') {
      const text = el.text.trim().replace(/\s+/g, ' ')
      if (!text) return t('Text')
      return text.length > 24 ? `${text.slice(0, 24)}…` : text
    }
    if (el.type === 'shape') return t(shapeById(el.shapeId).name)
    if (el.type === 'image') return t('Image')
    if (el.type === 'line') return t('Line')
    if (el.type === 'table') return t('Table')
    if (el.type === 'chart') return t('Chart')
    if (el.type === 'media') return el.kind === 'video' ? t('Video') : t('Audio')
    if (el.type === 'embed') return el.host || t('Embed')
    if (el.type === 'model3d') return t('3D model')
    if (el.type === 'form') return el.label || t('Form control')
    return t('Group')
  }

  const iconOf = (el: CanvasElement) =>
    el.type === 'group' && el.autoLayout
      ? el.autoLayout.direction === 'row'
        ? Columns3
        : Rows3
      : LAYER_ICONS[el.type]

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
    else if (e.key === 'ArrowRight') {
      if (row.branch && !row.expanded) setExpanded(row.el.id, true)
      else if (row.expanded && rows[i + 1]) void focusRow(rows[i + 1]!.el.id)
    } else if (e.key === 'ArrowLeft') {
      if (row.expanded) setExpanded(row.el.id, false)
      else if (row.parentId) void focusRow(row.parentId)
    } else if (e.key === 'Enter') pick(row.el.id, { range: e.shiftKey, toggle: mod })
    else handled = ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)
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

  const ROW_BTN =
    'flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-400 transition-all hover:bg-ink-100 hover:text-ink-700 pointer-coarse:h-9 pointer-coarse:w-9'
</script>

{#if !rows.length}
  <div class="px-6 py-10 text-center text-xs text-ink-400">{t('No elements yet')}</div>
{:else}
  <div
    bind:this={list}
    role="tree"
    aria-label={t('Layers')}
    aria-multiselectable="true"
    tabindex="-1"
    class="relative my-2"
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
        aria-label={layerLabel(el)}
        data-layer-id={el.id}
        tabindex={tabbable === el.id ? 0 : -1}
        draggable={renamingId !== el.id}
        ondragstart={(e) => startDrag(e, row)}
        ondragend={endDrag}
        ondragover={(e) => overRow(e, row)}
        onfocus={() => (focusId = el.id)}
        onkeydown={(e) => onKeyDown(e, i)}
        onclick={(e) => pick(el.id, { range: e.shiftKey, toggle: e.ctrlKey || e.metaKey })}
        class="group absolute inset-x-2 flex cursor-pointer items-center gap-1.5 rounded-lg pr-1 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-500 {isSelected
          ? 'bg-brand-50 ring-1 ring-brand-200'
          : 'hover:bg-ink-50'} {el.hidden ? 'opacity-50' : ''}"
        style="top:{i * rowHeight}px;height:{rowHeight}px;padding-left:{4 + row.depth * INDENT}px"
      >
        <span
          role="presentation"
          class="flex h-5 w-4 shrink-0 items-center justify-center text-ink-400 pointer-coarse:h-9 pointer-coarse:w-7 {row.branch
            ? 'hover:text-ink-700'
            : 'invisible'}"
          onclick={(e) => {
            e.stopPropagation()
            if (row.branch) setExpanded(el.id, !row.expanded)
          }}
        >
          <Icon
            icon={ChevronRight}
            size={12}
            class="transition-transform {row.expanded ? 'rotate-90' : ''}"
          />
        </span>
        <span
          class={isSelected ? 'text-brand-600' : frame ? 'text-ink-600' : 'text-ink-400'}
          title={frame ? t('Layout frame') : undefined}
          data-layout-frame={frame || undefined}
        >
          <Icon icon={iconOf(el)} size={14} />
        </span>
        {#if renamingId === el.id}
          <input
            type="text"
            bind:value={draft}
            {@attach (node) => node.focus()}
            onfocus={(e) => e.currentTarget.select()}
            onblur={() => commitRename(el.id)}
            onkeydown={(e) => {
              if (e.key === 'Enter') commitRename(el.id)
              if (e.key === 'Escape') renamingId = null
              e.stopPropagation()
            }}
            onclick={(e) => e.stopPropagation()}
            class="min-w-0 flex-1 rounded border border-brand-300 bg-surface px-1 py-0.5 text-xs text-ink-900 outline-none"
          />
        {:else}
          <span
            role="presentation"
            class="min-w-0 flex-1 truncate text-xs text-ink-700"
            ondblclick={(e) => {
              e.stopPropagation()
              renamingId = el.id
              draft = el.name ?? layerLabel(el)
            }}
          >
            {layerLabel(el)}
          </span>
        {/if}
        <button
          type="button"
          tabindex="-1"
          title={el.hidden ? t('Show') : t('Hide')}
          aria-label={el.hidden ? t('Show') : t('Hide')}
          onclick={(e) => {
            e.stopPropagation()
            toggle(el.id, 'hidden')
          }}
          class="{ROW_BTN} {el.hidden
            ? ''
            : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100'}"
        >
          <Icon icon={el.hidden ? EyeOff : Eye} size={13} />
        </button>
        <button
          type="button"
          tabindex="-1"
          title={el.locked ? t('Unlock') : t('Lock')}
          aria-label={el.locked ? t('Unlock') : t('Lock')}
          onclick={(e) => {
            e.stopPropagation()
            toggle(el.id, 'locked')
          }}
          class="{ROW_BTN} {el.locked
            ? ''
            : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100'}"
        >
          <Icon icon={el.locked ? Lock : LockOpen} size={13} />
        </button>
      </div>
    {/each}
    {#if indicator}
      <div
        class="pointer-events-none absolute right-2 h-0.5 -translate-y-px rounded-full bg-brand-500"
        style="top:{indicator.top}px;left:{8 + 4 + indicator.depth * INDENT}px"
      ></div>
    {/if}
  </div>
{/if}
