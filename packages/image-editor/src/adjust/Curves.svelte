<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Curves: a 256 × 256 graph over the layer's histogram, a curve for RGB and one for each
     channel; a click adds a point (up to 14), a drag moves it, a drag off the graph removes it
     (docs/spec/image-editor.md, Adjustments). -->
<script lang="ts">
  import '../late/words'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import type { Key } from '../i18n'
  import Buttons from './Buttons.svelte'
  import { curveTable, histogram, type Point } from './maths'
  import type { AdjustDialogProps } from './registry'

  let { ctx, close, def, values: start, session }: AdjustDialogProps = $props()
  const uid = $props.id()

  const SIZE = 256
  const MAX_POINTS = 14
  /** how far outside the graph a dragged point goes away */
  const OFF = 24
  const CHANNELS: Key[] = ['channelRgb', 'red', 'green', 'blue']
  const initial = (values: Record<string, unknown>) => structuredClone(values.curves as Point[][])

  // the histogram of what the curve changes: the layer, or what is under an adjustment layer
  // svelte-ignore state_referenced_locally
  const counts = histogram(ctx.doc.layer.pixels.width ? ctx.doc.layer.pixels : ctx.snapshot())
  let channel = $state(0)
  // svelte-ignore state_referenced_locally
  let curves = $state(initial(start))
  $effect(() => {
    void ctx.version
    void session.preview
    session.show({ curves: $state.snapshot(curves) })
  })

  export function ok() {
    session.ok({ curves: $state.snapshot(curves) })
  }
  export function cancel() {
    session.cancel()
  }

  // ---- the graph ----
  let canvas = $state<HTMLCanvasElement>()
  /** the point being dragged (its index, -1 while off the graph) */
  let drag: { index: number } | null = null

  function toGraph(e: PointerEvent): [number, number, boolean] {
    const rect = canvas!.getBoundingClientRect()
    const x = ((e.clientX - rect.left) / (rect.width || SIZE)) * 255
    const y = 255 - ((e.clientY - rect.top) / (rect.height || SIZE)) * 255
    const off = x < -OFF || x > 255 + OFF || y < -OFF || y > 255 + OFF
    return [
      Math.round(Math.max(0, Math.min(255, x))),
      Math.round(Math.max(0, Math.min(255, y))),
      off,
    ]
  }
  function down(e: PointerEvent) {
    const [x, y] = toGraph(e)
    const points = curves[channel]!
    let index = points.findIndex(([px, py]) => Math.abs(px - x) <= 8 && Math.abs(py - y) <= 8)
    if (index < 0) {
      if (points.length >= MAX_POINTS || points.some(([px]) => px === x)) return
      points.push([x, y])
      points.sort((a, b) => a[0] - b[0])
      index = points.findIndex(([px]) => px === x)
    }
    drag = { index }
    try {
      canvas!.setPointerCapture(e.pointerId)
    } catch {
      // not an active pointer (a synthetic event)
    }
  }
  function move(e: PointerEvent) {
    if (!drag) return
    const points = curves[channel]!
    const [x, y, off] = toGraph(e)
    const end = drag.index === 0 || drag.index === points.length - 1
    if (off && !end && drag.index >= 0) {
      // dragged off the graph: gone, unless it comes back before the release
      points.splice(drag.index, 1)
      drag.index = -1
      return
    }
    if (off) return
    if (drag.index < 0) {
      if (points.some(([px]) => px === x)) return
      points.push([x, y])
      points.sort((a, b) => a[0] - b[0])
      drag.index = points.findIndex(([px]) => px === x)
      return
    }
    const i = drag.index
    const lo = i > 0 ? points[i - 1]![0] + 1 : 0
    const hi = i < points.length - 1 ? points[i + 1]![0] - 1 : 255
    points[i] = [Math.max(lo, Math.min(hi, x)), y]
  }
  function up() {
    drag = null
  }

  /** a theme token's colour, for the canvas */
  const token = (name: string, fallback: string) =>
    getComputedStyle(canvas!).getPropertyValue(name).trim() || fallback

  $effect(() => {
    if (!canvas) return
    const points = curves[channel]!.map((p) => [...p])
    const table = curveTable(points as Point[])
    const c = canvas.getContext('2d')
    if (!c) return
    const scale = window.devicePixelRatio || 1
    canvas.width = SIZE * scale
    canvas.height = SIZE * scale
    c.setTransform(scale, 0, 0, scale, 0, 0)
    c.clearRect(0, 0, SIZE, SIZE)
    // the histogram of the channel (all three for RGB)
    const bins = channel
      ? counts[channel - 1]!
      : counts[0].map((n, v) => n + counts[1][v]! + counts[2][v]!)
    const top = Math.max(1, ...bins)
    c.fillStyle = token('--border-strong', 'gray')
    for (let v = 0; v < 256; v++) {
      const h = (bins[v]! / top) * SIZE
      c.fillRect(v, SIZE - h, 1, h)
    }
    // the quarter grid and the straight line
    c.strokeStyle = token('--border', 'gray')
    c.lineWidth = 1
    c.beginPath()
    for (let q = 1; q < 4; q++) {
      c.moveTo(q * 64 + 0.5, 0)
      c.lineTo(q * 64 + 0.5, SIZE)
      c.moveTo(0, q * 64 + 0.5)
      c.lineTo(SIZE, q * 64 + 0.5)
    }
    c.moveTo(0, SIZE)
    c.lineTo(SIZE, 0)
    c.stroke()
    // the curve and its points
    const ink = token('--color-text-primary', 'black')
    c.strokeStyle = ink
    c.lineWidth = 1.5
    c.beginPath()
    for (let v = 0; v < 256; v++) c.lineTo(v + 0.5, 255.5 - table[v]!)
    c.stroke()
    c.fillStyle = ink
    for (const [x, y] of points) c.fillRect(x! - 3, 252 - y!, 7, 7)
  })
</script>

<Buttons
  {ctx}
  {session}
  title={def.name}
  reset={() => (curves = initial(def.defaults(ctx)))}
  ok={() => (ok(), close())}
  cancel={() => (cancel(), close())}
>
  <div class="pe-field">
    <span id="{uid}-channel">{ctx.t('channel')}</span>
    <Select
      bind:value={channel}
      labelledby="{uid}-channel"
      options={CHANNELS.map((key, i) => ({ value: i, label: ctx.t(key) }))}
      data-pe-curves-channel=""
    />
  </div>
  <canvas
    class="pe-curves"
    bind:this={canvas}
    width={SIZE}
    height={SIZE}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    data-pe-curves
  ></canvas>
</Buttons>

<style>
  .pe-curves {
    /* the 256 px graph and its border, narrower where the card is (a phone) */
    width: 258px;
    max-width: 100%;
    height: auto;
    aspect-ratio: 1;
    border: 1px solid var(--border);
    background: var(--surface);
    box-sizing: border-box;
    cursor: crosshair;
    touch-action: none;
  }
</style>
