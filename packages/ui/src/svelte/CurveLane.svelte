<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { curveAt, type CurvePoint } from '@gladoffice/gladformat/curve'

  /**
   * A value over time to draw by hand: a track's volume or pan in Music and Audio
   * (docs/spec/audio.md, Curves). A press on the lane adds a point, a drag moves one, a
   * double-click or Delete removes it; each change is one `onchange` with all the points.
   */
  let {
    points,
    min,
    max,
    step,
    rest,
    from,
    scale,
    label,
    text,
    place,
    move,
    cursor,
    last = Infinity,
    snap = Math.round,
    onchange,
  }: {
    points: readonly CurvePoint[]
    min: number
    max: number
    /** what an arrow key changes the value by */
    step: number
    /** where the line lies without points */
    rest: number
    /** the place at the lane's left edge, and its pixels per place */
    from: number
    scale: number
    label: string
    text: (value: number) => string
    /** where a point is, in words: Left and Right change nothing else */
    place: (at: number) => string
    /** what an arrow key moves a point by, in places */
    move: number
    /** where Enter on the lane adds a point */
    cursor: number
    /** the last place a point may have */
    last?: number
    snap?: (at: number) => number
    onchange: (points: CurvePoint[]) => void
  } = $props()

  const EDGE = 6
  let width = $state(0)
  let height = $state(0)
  let svg: SVGSVGElement
  let drag = $state.raw<{ index: number; points: CurvePoint[]; added: boolean } | null>(null)
  let addedAt = -Infinity

  const shown = $derived(drag?.points ?? points)
  const x = (at: number) => (at - from) * scale
  const y = (value: number) => EDGE + ((max - value) / (max - min)) * (height - 2 * EDGE)
  // the points in view and one on each side, for the line that comes in and goes out
  const first = $derived(Math.max(0, shown.findIndex((p) => x(p.at) >= -EDGE) - 1))
  const visible = $derived.by(() => {
    const out: { index: number; point: CurvePoint }[] = []
    if (shown.length && x(shown.at(-1)!.at) < -EDGE)
      return [{ index: shown.length - 1, point: shown.at(-1)! }]
    for (let i = first; i < shown.length; i++) {
      out.push({ index: i, point: shown[i]! })
      if (x(shown[i]!.at) > width + EDGE) break
    }
    return out
  })
  const line = $derived.by(() => {
    const ends = visible.map(({ point }) => `${x(point.at)},${y(point.value)}`)
    const left = y(visible[0]?.point.value ?? rest)
    const right = y(visible.at(-1)?.point.value ?? rest)
    return [
      `${Math.min(0, visible.length ? x(visible[0]!.point.at) : 0)},${left}`,
      ...ends,
      `${Math.max(width, visible.length ? x(visible.at(-1)!.point.at) : 0)},${right}`,
    ].join(' ')
  })

  /** the point at this place: between its neighbours, inside the range, two decimals */
  function put(
    list: readonly CurvePoint[],
    index: number,
    at: number,
    value: number,
  ): CurvePoint[] {
    const low = index ? list[index - 1]!.at + 1 : 0
    const high = index < list.length - 1 ? list[index + 1]!.at - 1 : last
    const point = {
      at: Math.min(high, Math.max(low, at)),
      value: Math.round(Math.min(max, Math.max(min, value)) * 100) / 100,
    }
    return list.map((p, i) => (i === index ? point : p))
  }
  /** with a point more at `at`; its index, or the point that is there already */
  function add(at: number, value: number): { index: number; points: CurvePoint[]; added: boolean } {
    const index = points.findIndex((p) => p.at >= at)
    if (points[index]?.at === at)
      return { index, points: put(points, index, at, value), added: false }
    const place = index < 0 ? points.length : index
    return {
      index: place,
      points: put(
        [...points.slice(0, place), { at, value }, ...points.slice(place)],
        place,
        at,
        value,
      ),
      added: true,
    }
  }
  function commit(next: CurvePoint[]) {
    if (
      next.length !== points.length ||
      next.some((p, i) => p.at !== points[i]!.at || p.value !== points[i]!.value)
    )
      onchange(next)
  }
  const remove = (index: number) => onchange(points.filter((_, i) => i !== index))

  function placeOf(event: PointerEvent) {
    const box = svg.getBoundingClientRect()
    return {
      at: Math.max(0, snap(from + (event.clientX - box.left) / scale)),
      value: max - ((event.clientY - box.top - EDGE) / (height - 2 * EDGE)) * (max - min),
    }
  }
  const indexOf = (event: Event) => {
    const point = (event.target as Element).closest<SVGElement>('[data-point]')
    return point ? Number(point.dataset.point) : undefined
  }
  function down(event: PointerEvent) {
    if (event.button !== 0 || drag) return
    const index = indexOf(event)
    if (index !== undefined) drag = { index, points: [...points], added: false }
    else {
      const { at, value } = placeOf(event)
      drag = add(at, value)
      addedAt = event.timeStamp
    }
    svg.setPointerCapture?.(event.pointerId)
  }
  function dragTo(event: PointerEvent) {
    if (!drag) return
    const { at, value } = placeOf(event)
    drag = { ...drag, points: put(drag.points, drag.index, at, value) }
  }
  function up() {
    if (!drag) return
    const { points: next } = drag
    drag = null
    commit(next)
  }
  function doubleClick(event: MouseEvent) {
    const index = indexOf(event)
    // not the point that the first of the two presses added
    if (index !== undefined && event.timeStamp - addedAt > 600) remove(index)
  }
  function key(event: KeyboardEvent) {
    const index = indexOf(event)
    const point = index === undefined ? undefined : points[index]
    if (event.key === 'Escape' && drag) drag = null
    else if (event.key === 'Enter' && !point)
      commit(add(cursor, points.length ? curveAt(points, cursor) : rest).points)
    else if (!point || index === undefined) return
    else if (event.key === 'Delete' || event.key === 'Backspace') {
      svg.focus()
      remove(index)
    } else {
      const by = {
        ArrowUp: [0, step],
        ArrowDown: [0, -step],
        ArrowLeft: [-move, 0],
        ArrowRight: [move, 0],
      }[event.key]
      if (!by || event.altKey || event.ctrlKey || event.metaKey) return
      commit(put(points, index, point.at + by[0]!, point.value + by[1]!))
    }
    event.preventDefault()
    event.stopPropagation()
  }
</script>

<div class="curve-lane" dir="ltr" bind:clientWidth={width} bind:clientHeight={height}>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <svg
    bind:this={svg}
    role="group"
    aria-label={label}
    tabindex="0"
    onpointerdown={down}
    onpointermove={dragTo}
    onpointerup={up}
    onpointercancel={() => (drag = null)}
    ondblclick={doubleClick}
    onkeydown={key}
  >
    <line class="curve-rest" x1="0" x2={width} y1={y(rest)} y2={y(rest)} />
    <polyline points={line} />
    {#each visible as { index, point } (index)}
      <circle
        data-point={index}
        role="slider"
        tabindex="0"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={point.value}
        aria-valuetext="{place(point.at)}, {text(point.value)}"
        cx={x(point.at)}
        cy={y(point.value)}
        r="5"
      />
    {/each}
  </svg>
  {#if drag}
    {@const point = drag.points[drag.index]!}
    <output style:left="{Math.min(width - 48, Math.max(0, x(point.at) + 8))}px"
      >{text(point.value)}</output
    >
  {/if}
</div>

<style>
  .curve-lane {
    position: relative;
    height: 100%;
    min-height: 48px;
    overflow: hidden;
    background: var(--surface-subtle);
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    cursor: crosshair;
    touch-action: none;
  }
  svg:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .curve-rest {
    stroke: var(--border);
  }
  polyline {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
    pointer-events: none;
  }
  circle {
    fill: var(--surface);
    stroke: var(--accent);
    stroke-width: 2;
    cursor: grab;
  }
  circle:focus-visible {
    fill: var(--accent);
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  output {
    position: absolute;
    top: 0;
    padding: 0 4px;
    background: var(--surface);
    color: var(--text);
    font-size: var(--text-xs);
    pointer-events: none;
  }
</style>
