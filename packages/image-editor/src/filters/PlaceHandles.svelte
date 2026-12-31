<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The handles of a filter that lies at a place (docs/spec/image-editor.md, Flare and rainbow):
     drawn over the canvas beside the dialog. Only for a pointer: every value they set is a
     field of the dialog, which is what the keyboard and a screen reader use. -->
<script lang="ts">
  import type { Attachment } from 'svelte/attachments'
  import { within } from './blur'
  import type { ToolContext } from '../tools/context'
  import type { FilterDef } from './def'

  let {
    ctx,
    def,
    values = $bindable(),
  }: { ctx: ToolContext; def: FilterDef; values: Record<string, number> } = $props()

  const place = $derived(def.place!)
  const scale = $derived(ctx.view.zoom)
  const long = $derived(Math.max(ctx.doc.width, ctx.doc.height) * place.reach * scale)
  const x = $derived(ctx.view.x + (values.placeX! / 100) * ctx.doc.width * scale)
  const y = $derived(ctx.view.y + (values.placeY! / 100) * ctx.doc.height * scale)
  const turn = $derived(((values.angle! + place.turn) * Math.PI) / 180)
  const reach = $derived((long * values.size!) / 100)
  const ends = $derived([
    { id: 'place', x, y },
    { id: 'reach', x: x + Math.cos(turn) * reach, y: y - Math.sin(turn) * reach },
  ])

  /** `value` as field `key` holds it: on its step, within its range */
  function set(key: string, value: number) {
    const f = def.fields.find((f) => f.key === key)
    if (f?.kind !== 'range') return
    const steps = 1 / (f.step ?? 1)
    values[key] = within(Math.round(value * steps) / steps, f.min, f.max)
  }

  // where on the handle it was pressed, so it does not jump to the pointer
  let grab: { id: string; dx: number; dy: number } | null = null
  function down(
    e: PointerEvent & { currentTarget: HTMLElement },
    end: { id: string; x: number; y: number },
  ) {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    grab = { id: end.id, dx: end.x - e.clientX, dy: end.y - e.clientY }
  }
  function move(e: PointerEvent) {
    if (!grab) return
    const px = e.clientX + grab.dx
    const py = e.clientY + grab.dy
    if (grab.id === 'place') {
      set('placeX', ((px - ctx.view.x) / (ctx.doc.width * scale)) * 100)
      set('placeY', ((py - ctx.view.y) / (ctx.doc.height * scale)) * 100)
      return
    }
    set('size', (Math.hypot(px - x, py - y) / long) * 100)
    const degrees = (Math.atan2(y - py, px - x) * 180) / Math.PI - place.turn
    set('angle', ((((degrees + 180) % 360) + 360) % 360) - 180)
  }

  /** out of the dialog's box, over the canvas it stands beside */
  const overCanvas: Attachment<HTMLElement> = (node) => {
    node.closest('.pe-viewport')?.append(node)
    // the dialog's own removal does not reach it there
    return () => node.remove()
  }
</script>

<div class="pe-place" aria-hidden="true" {@attach overCanvas} data-pe-place>
  <svg>
    <line x1={ends[0]!.x} y1={ends[0]!.y} x2={ends[1]!.x} y2={ends[1]!.y} />
  </svg>
  {#each ends as end (end.id)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="pe-place-handle"
      style:left="{end.x}px"
      style:top="{end.y}px"
      onpointerdown={(e) => down(e, end)}
      onpointermove={move}
      onpointerup={() => (grab = null)}
      onpointercancel={() => (grab = null)}
      data-pe-place-handle={end.id}
    ></div>
  {/each}
</div>

<style>
  /* over the canvas and its scrollbars, under the dialog (5) */
  .pe-place {
    position: absolute;
    inset: 0;
    z-index: 4;
    overflow: hidden;
    pointer-events: none;
  }
  svg {
    position: absolute;
    width: 100%;
    height: 100%;
  }
  line {
    stroke: var(--accent);
    stroke-width: 2;
  }
  .pe-place-handle {
    position: absolute;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    transform: translate(-50%, -50%);
    cursor: move;
    pointer-events: auto;
    touch-action: none;
  }
  .pe-place-handle::before {
    content: '';
    box-sizing: border-box;
    width: 14px;
    height: 14px;
    border: 3px solid var(--accent);
    border-radius: 50%;
    background: var(--surface);
  }
  @media (pointer: coarse) {
    .pe-place-handle {
      width: 44px;
      height: 44px;
    }
  }
</style>
