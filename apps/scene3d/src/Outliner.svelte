<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    Box,
    Camera,
    ChevronDown,
    ChevronRight,
    Eye,
    EyeOff,
    Folder,
    Lightbulb,
    Package,
    Shapes,
  } from 'lucide'
  import { IS_MAC } from '@gladoffice/i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { scrollIntoViewGently } from '@gladoffice/ui/scroll-into-view'
  import type { DropPlace, SceneController } from './controller.svelte'
  import type { NodeKind, SceneNode } from './core'
  import Menu, { type MenuEntry } from './Menu.svelte'

  /**
   * The outliner (docs/spec/scene3d.md, The editor › Outliner): the scene's tree with an icon
   * per kind; a click selects (Shift+click a range of rows, Ctrl/⌘+click one more or one
   * less), a double click or F2 renames, the eye shows and hides, a drag
   * changes order and parent, and a context menu (right click, or a long press by touch) has
   * Duplicate, Delete, Group and Rename.
   */
  let { controller }: { controller: SceneController } = $props()
  const c = $derived(controller)

  const icons: Record<NodeKind, typeof Box> = {
    group: Folder,
    model: Package,
    primitive: Box,
    recipe: Shapes,
    light: Lightbulb,
    camera: Camera,
  }

  let collapsed = $state(new Set<string>())
  let tree = $state<HTMLDivElement>()
  let dragging: string | null = null
  let over = $state<{ id: string; place: DropPlace } | null>(null)
  let menuAt = $state<{ x: number; y: number } | null>(null)

  // the last selected row is shown, also a new duplicate at the end of a long list
  $effect(() => {
    const id = c.selection.at(-1)
    const rows = tree?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? []
    if (id)
      scrollIntoViewGently(
        [...rows].find((r) => r.dataset.id === id),
        { block: 'nearest' },
      )
  })

  function toggle(id: string) {
    const next = new Set(collapsed)
    if (!next.delete(id)) next.add(id)
    collapsed = next
  }

  /** the rows shown from `from` to `to`, `from` first (the first selected node keeps a Boolean) */
  function range(ids: string[], from: string, to: string): string[] {
    const a = ids.indexOf(from)
    const b = ids.indexOf(to)
    return a <= b ? ids.slice(a, b + 1) : ids.slice(b, a + 1).reverse()
  }

  /** where a Shift+click range starts: the row last clicked without Shift */
  let anchor: string | null = null
  function rowClick(event: MouseEvent, id: string) {
    // the click that ends a long press is not a click
    if (longPressed) return void (longPressed = false)
    const ids = [...(tree?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])].map(
      (row) => row.dataset.id!,
    )
    const from = anchor && ids.includes(anchor) ? anchor : c.selection.at(-1)
    if (event.shiftKey && from && ids.includes(from)) return c.select(range(ids, from, id))
    anchor = id
    c.click(id, (IS_MAC ? event.metaKey : event.ctrlKey) || event.shiftKey)
  }

  /* a touch held still for 500 ms opens the row menu, as a right click does: a phone has no
     right click, and iOS sends no contextmenu for a long press */
  const LONG_PRESS = 500
  let press: { timer: ReturnType<typeof setTimeout>; x: number; y: number } | null = null
  let longPressed = false
  function pressStart(event: PointerEvent, id: string) {
    pressEnd()
    longPressed = false
    if (event.pointerType !== 'touch') return
    const at = { x: event.clientX, y: event.clientY }
    press = {
      ...at,
      timer: setTimeout(() => {
        press = null
        longPressed = true
        openMenu(id, at)
      }, LONG_PRESS),
    }
  }
  function pressMove(event: PointerEvent) {
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) pressEnd()
  }
  function pressEnd() {
    if (press) clearTimeout(press.timer)
    press = null
  }
  $effect(() => pressEnd)

  function rowKey(event: KeyboardEvent, node: SceneNode) {
    // keys typed in the row's rename field are the field's (Space, arrows)
    if (event.target !== event.currentTarget) return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const rtl = getComputedStyle(event.currentTarget as HTMLElement).direction === 'rtl'
    const [inward, outward] = rtl ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft']
    const rows = [...(tree?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])]
    const at = rows.indexOf(event.currentTarget as HTMLElement)
    const go = (index: number) => {
      event.preventDefault()
      rows[Math.max(0, Math.min(rows.length - 1, index))]?.focus()
    }
    if (event.key === 'ArrowDown') go(at + 1)
    else if (event.key === 'ArrowUp') go(at - 1)
    else if (event.key === inward && node.children.length && collapsed.has(node.id)) {
      event.preventDefault()
      toggle(node.id)
    } else if (event.key === outward && node.children.length && !collapsed.has(node.id)) {
      event.preventDefault()
      toggle(node.id)
    } else if (event.key === inward && node.children.length) go(at + 1)
    else if (event.key === outward) {
      const level = (row: HTMLElement) => Number(row.getAttribute('aria-level'))
      event.preventDefault()
      rows
        .slice(0, at)
        .reverse()
        .find((row) => level(row) < level(rows[at]!))
        ?.focus()
    } else if (event.key === 'Home') go(0)
    else if (event.key === 'End') go(rows.length - 1)
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      c.click(node.id, event.shiftKey)
    } else if (event.key === 'F2') {
      event.preventDefault()
      c.renaming = node.id
    } else if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault()
      const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
      openMenu(node.id, { x: box.left + 24, y: box.bottom })
    }
  }

  function openMenu(id: string, at: { x: number; y: number }) {
    if (!c.selection.includes(id)) c.select([id])
    menuAt = at
  }

  const menuEntries = (): MenuEntry[] => [
    { label: c.t('duplicate'), run: () => void c.duplicate() },
    { label: c.t('delete'), run: () => void c.remove() },
    { label: c.t('groupSelection'), run: () => void c.group() },
    {
      label: c.t('rename'),
      disabled: c.selection.length !== 1,
      run: () => (c.renaming = c.selection[0] ?? null),
    },
    // Boolean of two selected mesh nodes (scene3d.md, Phase 2: modelling)
    ...(c.canBoolean && !c.editMode
      ? (['union', 'subtract', 'intersect'] as const).map((mode, i) => ({
          heading: i === 0 ? c.t('boolean') : undefined,
          label: c.t(`boolean_${mode}`),
          run: () => void c.boolean(mode),
        }))
      : []),
  ]

  /** where a drop lands: the top or bottom quarter of a row, or inside a group */
  function placeAt(event: DragEvent, node: SceneNode): DropPlace {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const y = (event.clientY - box.top) / Math.max(1, box.height)
    // only the scene and groups hold other nodes (scene3d.md, The document)
    if (node.kind === 'group') return y < 0.25 ? 'before' : y > 0.75 ? 'after' : 'inside'
    return y < 0.5 ? 'before' : 'after'
  }

  function dragstart(event: DragEvent, id: string) {
    dragging = id
    event.dataTransfer?.setData('text/plain', id)
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
  }
  function dragover(event: DragEvent, node: SceneNode) {
    if (!dragging || dragging === node.id) return
    event.preventDefault()
    over = { id: node.id, place: placeAt(event, node) }
  }
  function drop(event: DragEvent, node: SceneNode) {
    if (!dragging) return
    event.preventDefault()
    const id = dragging
    dragging = null
    over = null
    void c.moveNode(id, node.id, placeAt(event, node))
  }

  function renameKey(event: KeyboardEvent, id: string) {
    if (isComposing(event)) return
    const input = event.currentTarget as HTMLInputElement
    const row = input.closest<HTMLElement>('[role="treeitem"]')
    if (event.key === 'Enter') {
      event.preventDefault()
      c.renaming = null
      row?.focus()
      void c.rename(id, input.value)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      c.renaming = null
      row?.focus()
    }
  }

  function focusInput(input: HTMLInputElement) {
    input.focus()
    input.select()
  }
</script>

{#snippet rows(list: SceneNode[], level: number)}
  {#each list as node (node.id)}
    {@const open = !collapsed.has(node.id)}
    <div
      class="s3-row"
      class:s3-selected={c.selection.includes(node.id)}
      class:s3-hidden-node={!node.visible}
      class:s3-before={over?.id === node.id && over.place === 'before'}
      class:s3-after={over?.id === node.id && over.place === 'after'}
      class:s3-inside={over?.id === node.id && over.place === 'inside'}
      style:padding-inline-start="{4 + level * 14}px"
      role="treeitem"
      aria-level={level + 1}
      aria-selected={c.selection.includes(node.id)}
      aria-expanded={node.children.length ? open : undefined}
      tabindex={c.selection[0] === node.id || (!c.selection.length && node === c.tree[0]) ? 0 : -1}
      draggable={c.renaming !== node.id}
      data-id={node.id}
      onclick={(event) => rowClick(event, node.id)}
      onpointerdown={(event) => pressStart(event, node.id)}
      onpointermove={pressMove}
      onpointerup={pressEnd}
      onpointercancel={pressEnd}
      ondblclick={() => (c.renaming = node.id)}
      onkeydown={(event) => rowKey(event, node)}
      oncontextmenu={(event) => {
        event.preventDefault()
        openMenu(node.id, { x: event.clientX, y: event.clientY })
      }}
      ondragstart={(event) => dragstart(event, node.id)}
      ondragover={(event) => dragover(event, node)}
      ondragleave={() => (over = null)}
      ondrop={(event) => drop(event, node)}
      ondragend={() => ((dragging = null), (over = null))}
    >
      {#if node.children.length}
        <button
          type="button"
          class="s3-icon-btn"
          tabindex="-1"
          aria-label={open ? c.t('collapse') : c.t('expand')}
          title={open ? c.t('collapse') : c.t('expand')}
          onclick={(event) => {
            event.stopPropagation()
            toggle(node.id)
          }}><Icon icon={open ? ChevronDown : ChevronRight} size={12} /></button
        >
      {:else}
        <span class="s3-spacer"></span>
      {/if}
      <span class="s3-kind" title={c.t(`kind_${node.kind}`)}
        ><Icon icon={icons[node.kind]} size={14} /></span
      >
      {#if c.renaming === node.id}
        <input
          class="s3-rename"
          value={node.name}
          aria-label={c.t('name')}
          use:focusInput
          onclick={(event) => event.stopPropagation()}
          onkeydown={(event) => renameKey(event, node.id)}
          onblur={(event) => {
            if (c.renaming !== node.id) return
            c.renaming = null
            void c.rename(node.id, event.currentTarget.value)
          }}
        />
      {:else}
        <span class="s3-name">{node.name || c.t(`kind_${node.kind}`)}</span>
      {/if}
      <button
        type="button"
        class="s3-icon-btn s3-eye"
        aria-label={node.visible ? c.t('hide') : c.t('show')}
        title={node.visible ? c.t('hide') : c.t('show')}
        aria-pressed={!node.visible}
        onclick={(event) => {
          event.stopPropagation()
          void c.setVisible(node.id, !node.visible)
        }}><Icon icon={node.visible ? Eye : EyeOff} size={14} /></button
      >
    </div>
    {#if node.children.length && open}
      {@render rows(node.children, level + 1)}
    {/if}
  {/each}
{/snippet}

<div class="s3-outliner">
  <h2 class="s3-heading">{c.t('outliner')}</h2>
  {#if c.tree.length}
    <div
      class="s3-tree"
      role="tree"
      aria-label={c.t('outliner')}
      aria-multiselectable="true"
      bind:this={tree}
    >
      {@render rows(c.tree, 0)}
    </div>
  {:else}
    <p class="s3-empty">{c.t('emptyScene')}</p>
  {/if}
  <Menu label={c.t('nodeMenu')} entries={menuEntries} at={menuAt} onClose={() => (menuAt = null)} />
</div>

<style>
  .s3-outliner {
    padding: 4px 0;
  }
  .s3-heading {
    margin: 4px 8px 6px;
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .s3-empty {
    margin: 8px;
    color: var(--text-secondary);
  }
  .s3-row {
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 26px;
    padding-inline-end: 4px;
    border-block: 2px solid transparent;
    cursor: pointer;
    user-select: none;
  }
  .s3-row:hover {
    background: var(--bg-hover);
  }
  .s3-row:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .s3-row.s3-selected {
    background: var(--active-bg);
    color: var(--text);
    box-shadow: inset 3px 0 0 var(--accent);
  }
  .s3-row.s3-before {
    border-top-color: var(--accent);
  }
  .s3-row.s3-after {
    border-bottom-color: var(--accent);
  }
  .s3-row.s3-inside {
    outline: 2px dashed var(--accent);
    outline-offset: -2px;
  }
  .s3-hidden-node .s3-name,
  .s3-hidden-node .s3-kind {
    opacity: 0.5;
  }
  .s3-spacer {
    width: 24px;
    flex: none;
  }
  .s3-kind {
    display: inline-grid;
    color: var(--text-secondary);
  }
  .s3-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .s3-rename {
    flex: 1;
    min-width: 0;
    font: inherit;
    padding: 1px 4px;
    border: 1px solid var(--accent);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
  }
  .s3-icon-btn {
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .s3-icon-btn:hover {
    background: var(--bg-hover);
    color: var(--text);
  }
  .s3-eye {
    margin-inline-start: auto;
  }
</style>
