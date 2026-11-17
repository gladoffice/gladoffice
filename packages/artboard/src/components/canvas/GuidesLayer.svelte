<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { pxPerInch } from '../../utils/pages'
  import { guideInches } from './ruler'
  import { startDrag } from '../../utils/drag'
  import { t } from '../../i18n'
  import { ui } from '../uiState.svelte'

  /**
   * View › Guides (docs/spec/editors.md, Slides rail and views): the document's guides
   * over the page, in page px. Drag one to move it, off the page to remove it.
   */
  let { height }: { height: number } = $props()

  const z = $derived(editor.zoom)
  const W = $derived(editor.doc.width)
  /** the guide being dragged and where it is */
  let dragging = $state<{ i: number; pos: number } | null>(null)

  function begin(e: PointerEvent, i: number) {
    const g = editor.doc.guides?.[i]
    if (!g || e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    const start = g.pos
    let pos = start
    editor.beginGesture()
    dragging = { i, pos }
    startDrag(e, {
      threshold: 1,
      onMove: (dx, dy) => {
        pos = start + (g.orient === 'v' ? dx : dy) / editor.zoom
        dragging = { i, pos }
        editor.moveGuide(i, pos)
      },
      onEnd: () => {
        editor.dropGuide(i, pos)
        editor.endGesture()
        dragging = null
      },
    })
  }

  /** a guide's distance from the page centre, in inches (PowerPoint's readout) */
  const inches = (orient: 'v' | 'h', pos: number) =>
    guideInches(pos, orient === 'v' ? W : height, pxPerInch(editor.doc))
</script>

{#if ui.guides}
  {#each editor.doc.guides ?? [] as g, i (i)}
    {@const v = g.orient === 'v'}
    <div
      role="separator"
      aria-orientation={v ? 'vertical' : 'horizontal'}
      aria-label={v ? t('Vertical guide') : t('Horizontal guide')}
      data-guide={g.orient}
      data-command={v ? 'canvas.guides.Vertical guide' : 'canvas.guides.Horizontal guide'}
      class="artboard-guide"
      style:left="{v ? g.pos - 4 / z : 0}px"
      style:top="{v ? 0 : g.pos - 4 / z}px"
      style:width="{v ? 8 / z : W}px"
      style:height="{v ? height : 8 / z}px"
      style:cursor={v ? 'ew-resize' : 'ns-resize'}
      onpointerdown={(e) => begin(e, i)}
    >
      <div
        class="artboard-guide-line"
        style:left="{v ? 4 / z : 0}px"
        style:top="{v ? 0 : 4 / z}px"
        style:width="{v ? 0 : W}px"
        style:height="{v ? height : 0}px"
        style:border-left-width="{v ? 1 / z : 0}px"
        style:border-top-width="{v ? 0 : 1 / z}px"
      ></div>
      {#if dragging?.i === i}
        <span
          class="artboard-guide-label"
          style:left="{v ? 8 / z : 4 / z}px"
          style:top="{v ? 4 / z : 8 / z}px"
          style:transform="scale({1 / z})">{inches(g.orient, dragging.pos)}</span
        >
      {/if}
    </div>
  {/each}
{/if}
