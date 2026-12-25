<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../../i18n'
  import { editor } from '../../../store/editorStore.svelte'
  import {
    setFlyThrough,
    setFlyThroughStop,
    flyThroughOf,
    flyThroughStops,
    type FlyThroughTarget,
  } from '../../../fly-through/edit'
  import { flyThroughTrack } from '../../../fly-through/track'
  import { halfWidth } from '../../../fly-through/road/camera'
  import { cameraAt } from '../../../fly-through/road/space'
  import { ROAD_THEMES } from '../../../fly-through/road/themes'
  import type { RoadFlyThrough } from '../../../types-fly-through'
  import Select from '@gladoffice/ui/svelte/Select.svelte'

  /**
   * The depth road's side panel in Fly-through mode (docs/spec/fly-through.md, 4.6): the route map,
   * a top-down view of the road with a dot a stop (drag sideways for its bend, along the road
   * for its gap; one undo step a drag, or a key press), and the scenery theme.
   */
  let { target, stop }: { target: FlyThroughTarget; stop: string | undefined } = $props()
  const uid = $props.id()

  const W = 200
  const H = 260
  const PAD = 18
  /** the shortest gap a drag leaves, units */
  const MIN_GAP = 500
  const MAX_GAP = 20000
  /** a theme's name, read at render so a language switch shows at once */
  const themeLabels: Record<string, string> = {
    neon: 'Neon|road scenery',
    sunset: 'Sunset|road scenery',
    night: 'Night|road scenery',
    snow: 'Snow|road scenery',
    circuit: 'Circuit|road scenery',
    'ice-forest': 'Forest ice track|road scenery',
    'ice-alpine': 'Alpine ice track|road scenery',
    'ice-night': 'Floodlit ice track|road scenery',
    'ice-oval': 'Ice oval|road scenery',
  }

  const road = $derived.by((): RoadFlyThrough | undefined => {
    const s = flyThroughOf(editor.doc, target)
    return s?.kind === 'road' ? s : undefined
  })
  const refs = $derived(flyThroughStops(editor.doc, target))
  const track = $derived(
    road
      ? flyThroughTrack(road, refs, { width: editor.doc.width, height: editor.doc.height })
      : null,
  )

  /** the drag under way: the stop, its bend and its distance from the first stop, as dragged */
  let drag = $state<{
    index: number
    bend: number
    at: number
    perPx: number
    from: { x: number; y: number; bend: number; at: number }
  } | null>(null)

  /** units of road a map px: the whole road fills the map's height (held during a drag) */
  const perPx = $derived(drag?.perPx ?? Math.max(3000, track?.length ?? 0) / (H - 2 * PAD))
  const bendX = (bend: number) => W / 2 + bend * (W / 2 - PAD)
  const atY = (at: number) => H - PAD - at / perPx

  /** each stop on the map, the dragged one where it is dragged to (and the ones after it) */
  const dots = $derived.by(() => {
    if (!track) return []
    const shift = drag ? drag.at - track.stops[drag.index]!.at : 0
    return track.stops.map((s, i) => {
      const bend = drag?.index === i ? drag.bend : (s.stop.bend ?? 0)
      const at = s.at + (drag && i >= drag.index ? shift : 0)
      return { id: s.id, i, x: bendX(bend), y: atY(at) }
    })
  })

  /** the camera's path, sampled (as the road was before the drag) */
  const path = $derived.by(() => {
    if (!track || !road || track.stops.length < 2 || drag) return ''
    const hw = halfWidth(track, road)
    const pts: string[] = []
    const n = track.stops.length - 1
    for (let k = 0; k <= n * 12; k++) {
      const cam = cameraAt(track, k / 12, road)
      pts.push(`${bendX(cam.x / hw).toFixed(1)},${atY(cam.travel).toFixed(1)}`)
    }
    return `M${pts.join('L')}`
  })

  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

  /** write a stop's bend and gap: one undo step */
  function commit(index: number, bend: number, at: number) {
    if (!track) return
    const s = track.stops[index]!
    const patch: { bend: number | null; gap?: number } = {
      bend: Math.abs(bend) < 0.005 ? null : Math.round(bend * 100) / 100,
    }
    if (index > 0) {
      const prev = track.stops[index - 1]!.at
      patch.gap = Math.round(clamp(at - prev, MIN_GAP, MAX_GAP) / 10) * 10
      if (patch.gap === s.gap && s.stop.gap === undefined) delete patch.gap
    }
    const sameBend = (patch.bend ?? 0) === (s.stop.bend ?? 0)
    if (sameBend && patch.gap === undefined) return
    editor.mapDocument((d) => setFlyThroughStop(d, s.id, patch, target))
  }

  function local(e: PointerEvent, svg: SVGSVGElement) {
    const r = svg.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }
  }

  function down(e: PointerEvent, index: number) {
    if (!track || e.button !== 0) return
    const svg = (e.currentTarget as SVGElement).ownerSVGElement!
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    const s = track.stops[index]!
    const bend = s.stop.bend ?? 0
    drag = { index, bend, at: s.at, perPx, from: { ...local(e, svg), bend, at: s.at } }
  }

  function move(e: PointerEvent) {
    if (!drag || !track) return
    const svg = (e.currentTarget as SVGElement).ownerSVGElement!
    const p = local(e, svg)
    const bend = clamp(drag.from.bend + (p.x - drag.from.x) / (W / 2 - PAD), -1, 1)
    const prev = drag.index > 0 ? track.stops[drag.index - 1]!.at : 0
    const at =
      drag.index === 0
        ? 0
        : clamp(drag.from.at - (p.y - drag.from.y) * drag.perPx, prev + MIN_GAP, prev + MAX_GAP)
    drag = { ...drag, bend, at }
  }

  function up() {
    if (!drag) return
    const { index, bend, at } = drag
    drag = null
    commit(index, bend, at)
  }

  /** arrows: left and right bend the road, up and down move the stop along it */
  function key(e: KeyboardEvent, index: number) {
    if (!track) return
    const s = track.stops[index]!
    const bend = s.stop.bend ?? 0
    const step = e.shiftKey ? 5 : 1
    if (e.key === 'ArrowLeft') commit(index, clamp(bend - 0.05 * step, -1, 1), s.at)
    else if (e.key === 'ArrowRight') commit(index, clamp(bend + 0.05 * step, -1, 1), s.at)
    else if (e.key === 'ArrowUp' && index > 0) commit(index, bend, s.at + 100 * step)
    else if (e.key === 'ArrowDown' && index > 0) commit(index, bend, s.at - 100 * step)
    else return
    e.preventDefault()
  }

  function setTheme(theme: string) {
    if (!road || theme === road.theme) return
    editor.mapDocument((d) => {
      const s = flyThroughOf(d, target)
      if (s?.kind === 'road') setFlyThrough(d, { ...s, theme }, target)
    })
  }
</script>

<div
  class="fly-through-panel road-panel"
  data-fly-through-panel="road"
  data-stop={stop}
  data-page={target.page}
>
  {#if road && track}
    <div class="section-title">{t('Route map|depth road')}</div>
    <svg
      class="route-map"
      viewBox="0 0 {W} {H}"
      role="group"
      aria-label={t('Route map|depth road')}
      data-route-map
    >
      <line class="road-edge" x1={PAD} y1={PAD / 2} x2={PAD} y2={H - PAD / 2} />
      <line class="road-edge" x1={W - PAD} y1={PAD / 2} x2={W - PAD} y2={H - PAD / 2} />
      <line class="road-middle" x1={W / 2} y1={PAD / 2} x2={W / 2} y2={H - PAD / 2} />
      {#if path}<path class="route" d={path} />{/if}
      {#each dots as d (d.id)}
        <g
          class="stop-dot"
          class:current={d.id === stop}
          aria-current={d.id === stop}
          class:dragging={drag?.index === d.i}
          role="button"
          tabindex="0"
          aria-label={t('Stop {n}|depth road', { n: d.i + 1 })}
          data-road-stop={d.id}
          onpointerdown={(e) => down(e, d.i)}
          onpointermove={move}
          onpointerup={up}
          onpointercancel={up}
          onkeydown={(e) => key(e, d.i)}
        >
          <circle cx={d.x} cy={d.y} r="9" />
          <text x={d.x} y={d.y} dy="0.35em">{d.i + 1}</text>
        </g>
      {/each}
    </svg>
    <p class="hint">
      {t('Drag a stop sideways to bend the road, or along it to change the distance|depth road')}
    </p>
    <div class="field-row">
      <span id="{uid}-scenery">{t('Scenery|depth road')}</span>
      <Select
        class="field-select"
        labelledby="{uid}-scenery"
        data-command="fly-through.road.Scenery"
        value={road.theme}
        options={ROAD_THEMES.map((th) => ({
          value: th.id as string,
          label: t(themeLabels[th.id] ?? th.id),
        }))}
        onchange={(e) => setTheme(e.currentTarget.value)}
      />
    </div>
  {/if}
</div>

<style>
  .road-panel {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.75rem;
    font-size: 0.75rem;
    color: var(--color-ink-700);
  }

  .section-title {
    font-weight: 600;
    color: var(--color-ink-600);
  }

  .route-map {
    width: 100%;
    max-width: 16rem;
    align-self: center;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    background: var(--color-ink-50);
    touch-action: none;
    user-select: none;
  }

  .road-edge {
    stroke: var(--color-ink-400);
    stroke-width: 1;
  }

  .road-middle {
    stroke: var(--color-ink-200);
    stroke-dasharray: 4 4;
  }

  .route {
    fill: none;
    stroke: var(--color-brand-400);
    stroke-width: 1.5;
  }

  .stop-dot {
    cursor: grab;
    outline: none;
  }

  .stop-dot.dragging {
    cursor: grabbing;
  }

  .stop-dot circle {
    fill: var(--color-ink-50);
    stroke: var(--color-ink-600);
    stroke-width: 1.5;
  }

  .stop-dot.current circle,
  .stop-dot:focus-visible circle {
    fill: var(--color-brand-50);
    stroke: var(--color-brand-600);
    stroke-width: 2;
  }

  .stop-dot text {
    fill: var(--color-ink-700);
    font-size: 9px;
    text-anchor: middle;
    pointer-events: none;
  }

  .hint {
    margin: 0;
    color: var(--color-ink-400);
  }

  .field-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .field-row :global(.field-select) {
    font-size: 0.75rem;
    color: var(--color-ink-700);
  }
</style>
