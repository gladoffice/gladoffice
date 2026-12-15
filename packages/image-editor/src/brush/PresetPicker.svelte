<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The preset picker (docs/spec/image-editor.md, Brush options UI › The preset picker): the
     presets in their groups, each row a stroke the engine draws when it scrolls into view; a
     popover under the Preset button, a bottom sheet on a phone. -->
<script lang="ts">
  import type { Attachment } from 'svelte/attachments'
  import { inView } from '@gladoffice/ui/in-view'
  import { closeOnEscape, onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { ListboxGrid } from '@gladoffice/ui/svelte/listbox-grid'
  import type { EditorState } from '../editor/state.svelte'
  import { lateText, type LateKey } from '../late/strings.svelte'
  import {
    choosePreset,
    deleteMyBrush,
    myBrushes,
    presetValues,
    restoreMyBrush,
    type MyBrush,
  } from './choice'
  import type { BrushTool } from './fields'
  import { BRUSH_PRESETS, GROUP_LABELS, PRESET_GROUPS } from './presets'
  import { drawPreview, mapsFor } from './preview'

  let {
    ed,
    id,
    anchor,
    at = null,
    onclose,
  }: {
    ed: EditorState
    id: string
    anchor: HTMLElement
    /** a right-click's place on the window: the picker opens there instead of under the button */
    at?: [number, number] | null
    onclose: (focusBack: boolean) => void
  } = $props()
  const uid = $props.id()
  const t = (key: LateKey) => lateText(ed.code, key)
  const tool = $derived(ed.tool as BrushTool)

  let mine = $state<MyBrush[]>(myBrushes())
  let deleted = $state<{ brush: MyBrush; at: number } | null>(null)

  interface Row {
    id: string
    name: string
    mine: boolean
  }
  const groups = $derived([
    ...(mine.length || deleted
      ? [
          {
            id: 'mine',
            label: t(GROUP_LABELS.mine),
            rows: mine.map((b) => ({ id: b.id, name: b.name, mine: true })),
          },
        ]
      : []),
    ...PRESET_GROUPS.map((g) => ({
      id: g,
      label: t(GROUP_LABELS[g]),
      rows: BRUSH_PRESETS.filter((p) => p.group === g).map((p) => ({
        id: p.id,
        name: t(p.name),
        mine: false,
      })),
    })),
  ])
  const rows: Row[] = $derived(groups.flatMap((g) => g.rows))

  const grid = new ListboxGrid()
  const panel = $derived(grid.element)

  // under the button or at the right-click, kept inside the window
  const box = $derived(anchor.getBoundingClientRect())
  const left = $derived(Math.max(8, Math.min(at ? at[0] : box.left, window.innerWidth - 528)))
  const top = $derived(at ? Math.max(8, Math.min(at[1], window.innerHeight - 320)) : box.bottom + 4)
  // a fixed box is placed in its containing block, which is the editor's pane (the shell's
  // `contain: strict`), not the window: the pane's corner, measured once the picker is in it
  let origin = $state([0, 0])
  const inPane: Attachment<HTMLElement> = (node) => {
    const r = node.getBoundingClientRect()
    // not laid out (a phone's bottom sheet ignores the place anyway)
    if (!r.width) return
    origin = [r.left - parseFloat(node.style.left), r.top - parseFloat(node.style.top)]
  }

  $effect(() => {
    const at = Math.max(
      0,
      rows.findIndex((r) => r.id === ed.brushPresets[tool]),
    )
    grid.focusTile(at, rows.length)
  })
  $effect(() =>
    onPressOutside(
      () => [panel, anchor],
      () => onclose(false),
      { defer: true },
    ),
  )
  $effect(() => (panel ? closeOnEscape(panel, () => onclose(true)) : undefined))

  function choose(row: Row) {
    choosePreset(ed, row.id)
    onclose(true)
  }

  // typing a name's first letters moves to it
  let typed = ''
  let typedAt = 0
  function onkeydown(e: KeyboardEvent) {
    // Delete and Undo are buttons of their own: Enter and Space press them
    if (e.target instanceof HTMLButtonElement) return
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ') {
      typed = (e.timeStamp - typedAt < 700 ? typed : '') + e.key.toLowerCase()
      typedAt = e.timeStamp
      const at = rows.findIndex((r) => r.name.toLowerCase().startsWith(typed))
      if (at >= 0) grid.focusTile(at, rows.length)
      e.preventDefault()
      return
    }
    grid.onKey(e, rows, choose)
  }

  /** a row's stroke, drawn once it scrolls near view, so opening never waits for every preview */
  const drawWhenSeen =
    (presetId: string): Attachment<HTMLCanvasElement> =>
    (canvas) =>
      inView(
        () => {
          const values = presetValues(presetId)
          if (values)
            void mapsFor(values, ed.paper).then((maps) =>
              drawPreview(canvas, values, [0, 0, 0], false, maps),
            )
        },
        { rootMargin: '120px' },
      )(canvas)

  function remove(row: Row) {
    const brush = mine.find((b) => b.id === row.id)
    if (!brush) return
    deleted = { brush, at: deleteMyBrush(ed, row.id) }
    mine = myBrushes()
  }
  function undoDelete() {
    if (!deleted) return
    restoreMyBrush(deleted.brush, deleted.at)
    deleted = null
    mine = myBrushes()
  }
</script>

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div
  {id}
  class="pe-preset-picker"
  style:left="{left - origin[0]}px"
  style:top="{top - origin[1]}px"
  style:max-height="calc(100vh - {top + 8}px)"
  {@attach inPane}
  role="listbox"
  aria-label={ed.t('brushPreset')}
  bind:this={grid.element}
  {onkeydown}
  data-pe-preset-picker
>
  {#each groups as group (group.id)}
    <div class="pe-preset-group" role="group" aria-labelledby="{uid}-{group.id}">
      <div class="pe-preset-heading" id="{uid}-{group.id}" role="presentation">{group.label}</div>
      {#if group.id === 'mine' && deleted}
        <div class="pe-preset-deleted" role="presentation">
          {t('myBrushDeleted')}
          <button
            type="button"
            class="pe-text-button"
            onclick={undoDelete}
            data-pe-brush-undo-delete>{ed.t('undo')}</button
          >
        </div>
      {/if}
      {#each group.rows as row (row.id)}
        {@const index = rows.indexOf(row)}
        <div class="pe-preset-cell" role="presentation">
          <div
            role="option"
            class="pe-preset-row"
            tabindex={index === grid.active ? 0 : -1}
            aria-selected={row.id === ed.brushPresets[tool]}
            onclick={() => choose(row)}
            onkeydown={() => {}}
            data-pe-preset={row.id}
          >
            <canvas width="240" height="48" {@attach drawWhenSeen(row.id)}></canvas>
            <span>{row.name}</span>
          </div>
          {#if row.mine}
            <button
              type="button"
              class="pe-preset-delete"
              aria-label="{t('deleteMyBrush')} {row.name}"
              title={t('deleteMyBrush')}
              onclick={() => remove(row)}
              data-pe-brush-delete>×</button
            >
          {/if}
        </div>
      {/each}
    </div>
  {/each}
</div>

<style>
  .pe-preset-picker {
    position: fixed;
    z-index: 30;
    box-sizing: border-box;
    width: 520px;
    overflow-y: auto;
    padding: 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-menu);
  }
  .pe-preset-group {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px 8px;
    margin-bottom: 8px;
  }
  .pe-preset-heading,
  .pe-preset-deleted {
    grid-column: 1 / -1;
    font-weight: 600;
    padding: 4px 2px 0;
  }
  .pe-preset-deleted {
    font-weight: 400;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .pe-preset-cell {
    position: relative;
  }
  .pe-preset-row {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 4px;
    cursor: pointer;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
  }
  .pe-preset-row:hover {
    background: var(--bg-hover);
  }
  .pe-preset-row[aria-selected='true'] {
    border-color: var(--accent);
  }
  /* document content: the engine draws the stroke on its own white paper in both themes */
  .pe-preset-row canvas {
    display: block;
    width: 100%;
    height: 48px;
  }
  .pe-preset-delete {
    position: absolute;
    top: 6px;
    inset-inline-end: 6px;
    width: 28px;
    height: 28px;
    cursor: pointer;
    opacity: 0;
    color: inherit;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .pe-preset-cell:hover .pe-preset-delete,
  .pe-preset-cell:focus-within .pe-preset-delete {
    opacity: 1;
  }
  /* a phone: a bottom sheet, one column, the headings sticky */
  @media (max-width: 639px) {
    .pe-preset-picker {
      top: auto !important;
      bottom: 0;
      left: 0 !important;
      width: 100%;
      max-height: 70vh !important;
    }
    .pe-preset-group {
      grid-template-columns: 1fr;
    }
    .pe-preset-heading {
      position: sticky;
      top: -8px;
      z-index: 1;
      background: var(--surface);
    }
    .pe-preset-row {
      min-height: 64px;
    }
  }
  @media (pointer: coarse) {
    .pe-preset-delete {
      opacity: 1;
      width: 44px;
      height: 44px;
    }
  }
</style>
