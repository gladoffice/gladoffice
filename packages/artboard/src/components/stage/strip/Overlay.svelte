<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../../i18n'
  import { editor } from '../../../store/editorStore.svelte'
  import { stageStops, type StageTarget } from '../../../stage/edit'
  import { stageTrack } from '../../../stage/track'
  import { PARALLAX, stripScene } from '../../../stage/strip/world'
  import type { MessageKey } from '../../../i18n/en'
  import type { StripRole } from '../../../types-stage'
  import { deleteItem, moveItem, PIECE_MIME, placePiece, stripOf, type PalettePiece } from './actions'

  /**
   * The platformer's placed pieces over the canvas in Stage mode (docs/spec/slides-stage.md,
   * 4.3): a box per item in the current stop's frame, dragged to move it, Delete to remove
   * it; the canvas takes the palette's drops. Fixed over the page, the canvas untouched.
   */
  let { target, stop }: { target: StageTarget; stop: string | undefined } = $props()

  const ROLE_NAMES: Record<StripRole, MessageKey> = {
    block: 'Block|platformer piece',
    hazard: 'Hazard|platformer piece',
    coin: 'Coin|platformer piece',
    prop: 'Prop|platformer piece',
    step: 'Step|platformer piece',
    gap: 'Gap|platformer piece',
  }

  /** the canvas's page box, followed as the canvas pans, zooms and resizes */
  let frame = $state<DOMRect | null>(null)
  /** the canvas's own box: the overlay is clipped to it */
  let view = $state<DOMRect | null>(null)
  const shell = () => document.querySelector<HTMLElement>('.artboard-viewport .artboard-page-shell')
  const measure = () => {
    frame = shell()?.getBoundingClientRect() ?? null
    view = document.querySelector('.artboard-viewport')?.getBoundingClientRect() ?? null
  }
  $effect(() => {
    void editor.zoom
    void editor.pan.x
    void editor.pan.y
    void editor.pageIndex
    measure()
  })
  $effect(() => {
    const viewport = document.querySelector<HTMLElement>('.artboard-viewport')
    const observer = new ResizeObserver(measure)
    if (viewport) observer.observe(viewport)
    window.addEventListener('resize', measure)
    // the palette's drops: ours only, before the canvas's own drop handling
    const over = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes(PIECE_MIME)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
    }
    const drop = (e: DragEvent) => {
      const data = e.dataTransfer?.getData(PIECE_MIME)
      if (!data || !stop) return
      e.preventDefault()
      e.stopPropagation()
      const box = shell()?.getBoundingClientRect()
      if (!box) return
      const s = box.width / editor.doc.width
      const piece = JSON.parse(data) as PalettePiece
      void placePiece(target, stop, piece, { x: (e.clientX - box.left) / s, y: (e.clientY - box.top) / s }, editor.doc.height)
    }
    viewport?.addEventListener('dragover', over, true)
    viewport?.addEventListener('drop', drop, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
      viewport?.removeEventListener('dragover', over, true)
      viewport?.removeEventListener('drop', drop, true)
    }
  })

  const stage = $derived(stripOf(editor.doc, target))
  /** the current stop's items' boxes on the page, page px */
  const boxes = $derived.by(() => {
    if (!stage || !stop) return []
    const size = { width: editor.doc.width, height: editor.doc.height }
    const track = stageTrack(stage, stageStops(editor.doc, target), size)
    const at = track.stops.find((s) => s.id === stop)?.at
    if (at === undefined) return []
    const scene = stripScene(stage, track)
    return (stage.items ?? []).flatMap((item) => {
      const b = scene.boxes[item.id]
      if (!b) return []
      const x = b.x - at * PARALLAX[b.layer]
      if (x + b.w < 0 || x > size.width) return []
      return [{ item, x, y: b.y, w: b.w, h: b.h }]
    })
  })

  let drag = $state<{ id: string; x0: number; y0: number; dx: number; dy: number } | null>(null)
  const scale = $derived(frame ? frame.width / editor.doc.width : 1)

  const down = (e: PointerEvent, id: string) => {
    if (e.button !== 0) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag = { id, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 }
  }
  const move = (e: PointerEvent) => {
    if (drag) drag = { ...drag, dx: e.clientX - drag.x0, dy: e.clientY - drag.y0 }
  }
  const up = () => {
    if (!drag) return
    moveItem(target, drag.id, drag.dx / scale, drag.dy / scale)
    drag = null
  }
  const key = (e: KeyboardEvent, id: string) => {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return
    e.preventDefault()
    e.stopPropagation()
    deleteItem(target, id)
  }

  /** the overlay sits on the document's body, over the canvas */
  const toBody = (node: HTMLElement) => {
    document.body.append(node)
    return () => node.remove()
  }
</script>

{#if frame && view}
  <div
    class="strip-overlay"
    {@attach toBody}
    data-strip-overlay
    style:left="{view.left}px"
    style:top="{view.top}px"
    style:width="{view.width}px"
    style:height="{view.height}px"
  >
    {#each boxes as box (box.item.id)}
      {@const moved = drag?.id === box.item.id ? drag : null}
      <button
        type="button"
        class="strip-item"
        data-strip-item={box.item.id}
        aria-label={t(ROLE_NAMES[box.item.role])}
        title={t('Drag to move it; Delete removes it.|platformer item')}
        style:left="{frame.left - view.left + box.x * scale + (moved?.dx ?? 0)}px"
        style:top="{frame.top - view.top + box.y * scale + (moved?.dy ?? 0)}px"
        style:width="{Math.max(8, box.w * scale)}px"
        style:height="{Math.max(8, box.h * scale)}px"
        onpointerdown={(e) => down(e, box.item.id)}
        onpointermove={move}
        onpointerup={up}
        onpointercancel={() => (drag = null)}
        onkeydown={(e) => key(e, box.item.id)}
      ></button>
    {/each}
  </div>
{/if}

<style>
  .strip-overlay {
    position: fixed;
    overflow: hidden;
    pointer-events: none;
    z-index: 5;
  }

  .strip-item {
    position: absolute;
    pointer-events: auto;
    cursor: move;
    border: 1px dashed var(--color-brand-600);
    border-radius: 2px;
    background: transparent;
    padding: 0;
    touch-action: none;
  }

  .strip-item:hover,
  .strip-item:focus-visible {
    border-style: solid;
    outline: 2px solid var(--color-brand-600);
    outline-offset: 1px;
  }
</style>
