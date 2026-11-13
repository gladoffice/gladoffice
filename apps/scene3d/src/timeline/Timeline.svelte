<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, ChevronRight } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import ClipRow from './ClipRow.svelte'
  import KeyMenu from './KeyMenu.svelte'
  import { ZOOM, type KeyRef, type Row, type TimelineState } from './model.svelte'
  import Transport from './Transport.svelte'

  /**
   * The timeline panel under the viewport (docs/spec/scene3d.md, Phase 2: animation ›
   * Timeline): the transport, the ruler with the playhead, a row per animated node with
   * its tracks and its model's clips, keys as diamonds. Over 200 rows only the rows in
   * view are drawn.
   */
  let { timeline }: { timeline: TimelineState } = $props()
  const s = $derived(timeline)
  const t = $derived(s.strings)

  const NAME_W = 200
  const ROW_H = 24
  const RULER_H = 24
  const VIRTUAL_AT = 200
  /** spacing of the ruler's labelled ticks, seconds */
  const STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120]

  let scroller = $state<HTMLDivElement>()
  let scrollTop = $state(0)
  let viewH = $state(400)
  let viewW = $state(800)
  /** a key drag under way: how far, seconds */
  let dragDt = $state<number | null>(null)
  let menu = $state<{ x: number; y: number } | null>(null)

  const rows = $derived(s.rows)
  const end = $derived(
    Math.max(s.duration, ...s.info.tracks.flatMap((tr) => tr.keys.map((k) => k.time))),
  )
  const laneW = $derived(end * s.zoom + 16)
  const shown = $derived.by(() => {
    if (rows.length <= VIRTUAL_AT) return rows.map((row, i) => ({ row, i }))
    const first = Math.max(0, Math.floor((scrollTop - RULER_H) / ROW_H) - 5)
    const last = Math.min(rows.length, first + Math.ceil(viewH / ROW_H) + 10)
    return rows.slice(first, last).map((row, k) => ({ row, i: first + k }))
  })
  const ticks = $derived.by(() => {
    const step = STEPS.find((v) => v * s.zoom >= 64) ?? STEPS[STEPS.length - 1]!
    const list: number[] = []
    for (let i = 0; i * step <= s.duration + 1e-9; i++) list.push(Math.round(i * step * 1e4) / 1e4)
    return list
  })
  const frameW = $derived(s.zoom / s.fps)
  const fmt = $derived(new Intl.NumberFormat(s.lang, { maximumFractionDigits: 2 }))

  /* ---------- keys ---------- */

  const shownTime = (ref: KeyRef) =>
    dragDt !== null && s.isSelected(ref) ? s.movedTime(ref.time, dragDt) : ref.time

  function keyLabel(row: Row, time: number): string {
    const what =
      row.type === 'track'
        ? s.propertyName(row.track.property)
        : row.type === 'node'
          ? row.tracks
              .filter((tr) => tr.keys.some((k) => Math.abs(k.time - time) < 1e-4))
              .map((tr) => s.propertyName(tr.property))
              .join(', ')
          : ''
    const name = row.type === 'node' || row.type === 'track' ? row.name : ''
    return t.tlKey
      .replace('{name}', name)
      .replace('{property}', what)
      .replace('{seconds}', fmt.format(time))
  }

  function refsOf(row: Row, time: number): KeyRef[] {
    if (row.type === 'track') return [{ id: row.id, property: row.track.property, time }]
    if (row.type === 'node') return s.keysAt(row.id, time)
    return []
  }

  function keyDown(event: PointerEvent, refs: KeyRef[]) {
    if (event.button !== 0 || !refs.length) return
    event.preventDefault()
    event.stopPropagation()
    ;(event.currentTarget as HTMLElement).focus()
    const was = refs.every((r) => s.isSelected(r))
    if (event.shiftKey) s.selectKeys(refs, true)
    else if (!was) s.selectKeys(refs)
    if (!refs.every((r) => s.isSelected(r))) return
    const x0 = event.clientX
    const shift = event.shiftKey
    let moved = false
    const move = (e: PointerEvent) => {
      const dx = e.clientX - x0
      if (Math.abs(dx) > 3) moved = true
      if (moved) dragDt = dx / s.zoom
    }
    const up = (e: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      const dt = dragDt
      dragDt = null
      if (moved && dt !== null && e.type === 'pointerup') void s.moveKeys(dt)
      else if (!moved && !shift && was) s.selectKeys(refs)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  function openMenu(event: MouseEvent, refs: KeyRef[]) {
    event.preventDefault()
    event.stopPropagation()
    if (!refs.every((r) => s.isSelected(r))) s.selectKeys(refs)
    menu = { x: event.clientX, y: event.clientY }
  }

  /* ---------- the playhead ---------- */

  function timeAt(clientX: number): number {
    const rect = scroller!.getBoundingClientRect()
    return (clientX - rect.left + scroller!.scrollLeft - NAME_W) / s.zoom
  }

  function scrub(event: PointerEvent) {
    if (event.button !== 0) return
    event.preventDefault()
    if (s.playing) s.pause()
    s.seek(s.snap(timeAt(event.clientX)))
    const move = (e: PointerEvent) => s.seek(s.snap(timeAt(e.clientX)))
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  /** the ruler by keyboard: arrows a frame, Home and End the ends */
  function rulerKey(event: KeyboardEvent) {
    const by: Record<string, () => void> = {
      ArrowLeft: () => s.step(-1),
      ArrowRight: () => s.step(1),
      Home: () => s.seek(0),
      End: () => s.seek(s.duration),
    }
    const run = by[event.key]
    if (!run) return
    event.preventDefault()
    event.stopPropagation()
    run()
  }

  // keep the playhead in view while playing
  $effect(() => {
    const x = s.time * s.zoom
    if (!s.playing || !scroller) return
    const left = scroller.scrollLeft
    if (x < left || x > left + viewW - NAME_W - 16) scroller.scrollLeft = x
  })

  // Ctrl+wheel zooms about the pointer (a listener that may cancel the page's zoom)
  $effect(() => {
    const el = scroller
    if (!el) return
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const at = timeAt(event.clientX)
      const offset = event.clientX - el.getBoundingClientRect().left
      s.zoomBy(event.deltaY < 0 ? ZOOM.step : 1 / ZOOM.step)
      el.scrollLeft = Math.max(0, at * s.zoom + NAME_W - offset)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  })

  /* ---------- keyboard ---------- */

  const heads = () => [...(scroller?.querySelectorAll<HTMLElement>('[data-head]') ?? [])]
  const rowOf = (el: HTMLElement) => el.closest<HTMLElement>('[data-row-index]')
  const keysIn = (row: HTMLElement | null) =>
    [...(row?.querySelectorAll<HTMLElement>('[data-key]') ?? [])].sort(
      (a, b) => Number(a.dataset.time) - Number(b.dataset.time),
    )

  /** Up and Down: the same place in the row above or below */
  function verticalTarget(from: HTMLElement, by: number): HTMLElement | undefined {
    const row = rowOf(from)
    if (!row) return
    const index = Number(row.dataset.rowIndex) + by
    const next = scroller?.querySelector<HTMLElement>(`[data-row-index="${index}"]`)
    if (!next) return
    if (from.dataset.key === undefined)
      return next.querySelector<HTMLElement>('[data-head]') ?? undefined
    const time = Number(from.dataset.time)
    const keys = keysIn(next)
    if (!keys.length) return next.querySelector<HTMLElement>('[data-head]') ?? undefined
    return keys.reduce((a, b) =>
      Math.abs(Number(b.dataset.time) - time) < Math.abs(Number(a.dataset.time) - time) ? b : a,
    )
  }

  function keydown(event: KeyboardEvent) {
    const el = event.target as HTMLElement
    const onKey = el.dataset?.key !== undefined
    const onHead = el.dataset?.head !== undefined
    let target: HTMLElement | undefined
    if (onKey || onHead) {
      if (event.key === 'ArrowUp') target = verticalTarget(el, -1)
      else if (event.key === 'ArrowDown') target = verticalTarget(el, 1)
      else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        const keys = keysIn(rowOf(el))
        const i = keys.indexOf(el)
        target = onHead
          ? event.key === 'ArrowRight'
            ? keys[0]
            : undefined
          : event.key === 'ArrowRight'
            ? keys[i + 1]
            : (keys[i - 1] ?? (rowOf(el)?.querySelector<HTMLElement>('[data-head]') || undefined))
      }
    }
    if (target) {
      event.preventDefault()
      event.stopPropagation()
      target.focus()
      return
    }
    if (
      onKey &&
      (event.key === 'Enter' ||
        event.key === 'ContextMenu' ||
        (event.key === 'F10' && event.shiftKey))
    ) {
      event.preventDefault()
      event.stopPropagation()
      el.dispatchEvent(
        new MouseEvent(event.key === 'Enter' ? 'select-key' : 'contextmenu', {
          bubbles: false,
          shiftKey: event.shiftKey,
          clientX: el.getBoundingClientRect().left,
          clientY: el.getBoundingClientRect().bottom,
        }),
      )
      return
    }
    if (event.key === 'Escape' && s.selected.length) {
      event.stopPropagation()
      s.selectKeys([])
      return
    }
    if (s.keydown(event)) event.stopPropagation()
  }

  /** what a key diamond does with Enter (a custom event, so the pointer path stays one) */
  function keyAction(node: HTMLElement, refs: () => KeyRef[]) {
    const select = (e: Event) => s.selectKeys(refs(), (e as MouseEvent).shiftKey)
    node.addEventListener('select-key', select)
    return { destroy: () => node.removeEventListener('select-key', select) }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section class="tl" aria-label={t.tlTimeline} data-testid="timeline" onkeydown={keydown}>
  <Transport {timeline} />
  {#if s.message}
    <div class="tl-message" role="alert">{s.message}</div>
  {/if}
  <div
    class="tl-scroll"
    bind:this={scroller}
    bind:clientHeight={viewH}
    bind:clientWidth={viewW}
    onscroll={(e) => (scrollTop = e.currentTarget.scrollTop)}
  >
    <div
      class="tl-canvas"
      style:width="{NAME_W + laneW}px"
      style:height="{RULER_H + rows.length * ROW_H}px"
      role="group"
      aria-label={t.tlTracks}
    >
      <div class="tl-ruler-row" style:width="{NAME_W + laneW}px">
        <div class="tl-corner"></div>
        <div
          class="tl-ruler"
          role="slider"
          tabindex="0"
          aria-label={t.tlRuler}
          title={t.tlRuler}
          aria-valuemin={0}
          aria-valuemax={s.duration}
          aria-valuenow={s.time}
          data-testid="tl-ruler"
          style:width="{s.duration * s.zoom}px"
          style:--tl-frame="{frameW}px"
          class:tl-frames={frameW >= 6}
          onpointerdown={scrub}
          onkeydown={rulerKey}
        >
          {#each ticks as tick (tick)}
            <span class="tl-tick" style:left="{tick * s.zoom}px">{fmt.format(tick)}</span>
          {/each}
          <span class="tl-head-mark" style:left="{s.time * s.zoom}px"></span>
        </div>
      </div>

      {#each shown as { row, i } (row.type + (row.id ?? '') + (row.type === 'track' ? row.track.property : row.type === 'clip' ? row.clip.id : row.type === 'heading' ? 'h' : ''))}
        <div
          class="tl-row"
          class:tl-node={row.type === 'node'}
          data-row-index={i}
          data-row={row.type}
          data-id={row.id}
          style:top="{RULER_H + i * ROW_H}px"
          style:width="{NAME_W + laneW}px"
        >
          <div class="tl-name">
            {#if row.type === 'node'}
              {@const open = s.expanded.has(row.id)}
              <button
                type="button"
                class="tl-expand"
                data-head
                aria-expanded={open}
                title={open ? t.tlCollapse : t.tlExpand}
                disabled={!row.tracks.length}
                onclick={() => s.toggleExpanded(row.id)}
                ><Icon icon={open ? ChevronDown : ChevronRight} size={12} /><span>{row.name}</span
                ></button
              >
            {:else if row.type === 'track'}
              <span class="tl-label tl-indent" data-head tabindex="0" role="rowheader"
                >{s.propertyName(row.track.property)}</span
              >
            {:else if row.type === 'clip'}
              <span class="tl-indent tl-clip-head" data-head tabindex="-1" role="rowheader"
                ><ClipRow {timeline} clip={row.clip} part="head" /></span
              >
            {:else}
              <span class="tl-label tl-heading" role="rowheader">{row.name}</span>
            {/if}
          </div>
          <div class="tl-lane" style:width="{laneW}px">
            {#if row.type === 'clip'}
              <ClipRow {timeline} clip={row.clip} part="lane" />
            {:else if row.type === 'node' || row.type === 'track'}
              {@const times = row.type === 'node' ? row.times : row.track.keys.map((k) => k.time)}
              {#each times as time (time)}
                {@const refs = refsOf(row, time)}
                {@const selected = refs.length > 0 && refs.every((r) => s.isSelected(r))}
                {@const at = refs.length ? shownTime(refs[0]!) : time}
                <button
                  type="button"
                  class="tl-key"
                  class:tl-selected={selected}
                  class:tl-summary={row.type === 'node'}
                  class:tl-past={time > s.duration + 1e-4}
                  data-key
                  data-id={row.id}
                  data-property={row.type === 'track' ? row.track.property : ''}
                  data-time={time}
                  aria-pressed={selected}
                  aria-label={keyLabel(row, time)}
                  title={keyLabel(row, time)}
                  style:left="{at * s.zoom}px"
                  use:keyAction={() => refsOf(row, time)}
                  onpointerdown={(e) => keyDown(e, refsOf(row, time))}
                  oncontextmenu={(e) => openMenu(e, refsOf(row, time))}
                ></button>
              {/each}
            {/if}
          </div>
        </div>
      {/each}

      <div
        class="tl-playhead"
        style:left="{NAME_W + s.time * s.zoom}px"
        style:height="{RULER_H + rows.length * ROW_H}px"
      ></div>
    </div>
    {#if !rows.length}
      <p class="tl-empty">{t.tlEmpty}</p>
    {/if}
  </div>
  {#if menu}
    <KeyMenu {timeline} at={menu} onClose={() => (menu = null)} />
  {/if}
</section>

<style>
  .tl {
    --tl-accent: var(--kind-scene3d-accent);
    --tl-on-accent: var(--kind-scene3d-on-accent);
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--bg-content);
    color: var(--text);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
  .tl-message {
    padding: 2px 8px;
    color: var(--danger);
    border-bottom: 1px solid var(--border);
  }
  .tl-scroll {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: auto;
    touch-action: pan-x pan-y;
  }
  .tl-canvas {
    position: relative;
    min-width: 100%;
  }
  .tl-ruler-row {
    position: sticky;
    top: 0;
    z-index: 3;
    display: flex;
    height: 24px;
    border-bottom: 1px solid var(--border);
    background: var(--chrome-bg);
  }
  .tl-corner {
    position: sticky;
    left: 0;
    z-index: 1;
    flex: none;
    width: 200px;
    background: var(--chrome-bg);
    border-inline-end: 1px solid var(--border);
  }
  .tl-ruler {
    position: relative;
    flex: none;
    height: 100%;
    cursor: pointer;
    touch-action: none;
  }
  .tl-ruler.tl-frames {
    background-image: repeating-linear-gradient(
      to right,
      var(--border-subtle) 0 1px,
      transparent 1px var(--tl-frame)
    );
    background-size: 100% 6px;
    background-repeat: no-repeat;
    background-position: bottom;
  }
  .tl-ruler:focus-visible {
    outline: 2px solid var(--tl-accent);
    outline-offset: -2px;
  }
  .tl-tick {
    position: absolute;
    top: 0;
    bottom: 0;
    padding: 2px 0 0 3px;
    border-inline-start: 1px solid var(--border-strong);
    font-size: var(--text-xs);
    color: var(--text-muted);
    pointer-events: none;
    white-space: nowrap;
  }
  .tl-head-mark {
    position: absolute;
    bottom: 0;
    width: 10px;
    height: 10px;
    margin-left: -5px;
    background: var(--tl-accent);
    clip-path: polygon(0 0, 100% 0, 50% 100%);
    pointer-events: none;
  }
  .tl-row {
    position: absolute;
    left: 0;
    height: 24px;
    display: flex;
    border-bottom: 1px solid var(--border-subtle);
  }
  .tl-node {
    background: var(--surface-subtle);
  }
  .tl-name {
    position: sticky;
    left: 0;
    z-index: 2;
    flex: none;
    width: 200px;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 0 4px;
    box-sizing: border-box;
    background: var(--chrome-bg);
    border-inline-end: 1px solid var(--border);
    overflow: hidden;
  }
  .tl-expand {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    min-width: 0;
    height: 22px;
    padding: 0 4px;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
    font: inherit;
    font-weight: 600;
    text-align: start;
    cursor: pointer;
  }
  .tl-expand span,
  .tl-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tl-expand:hover:not(:disabled) {
    background: var(--bg-hover);
  }
  .tl-indent {
    padding-inline-start: 20px;
  }
  .tl-label {
    color: var(--text-secondary);
  }
  .tl-heading {
    font-weight: 600;
  }
  .tl-clip-head {
    display: flex;
    align-items: center;
    gap: 2px;
    width: 100%;
    min-width: 0;
  }
  .tl-name :focus-visible,
  .tl-key:focus-visible {
    outline: 2px solid var(--tl-accent);
    outline-offset: 1px;
  }
  .tl-key:focus-visible {
    outline-offset: -4px;
  }
  .tl-lane {
    position: relative;
    flex: none;
    height: 100%;
  }
  /* a 24 px target around the 10 px diamond it draws */
  .tl-key {
    position: absolute;
    top: 50%;
    width: 24px;
    height: 24px;
    margin: -12px 0 0 -12px;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
    touch-action: none;
  }
  .tl-key::before {
    content: '';
    position: absolute;
    top: 7px;
    left: 7px;
    width: 10px;
    height: 10px;
    box-sizing: border-box;
    border: 1px solid var(--text-secondary);
    border-radius: 1px;
    background: var(--surface);
    transform: rotate(45deg);
  }
  .tl-summary::before {
    background: var(--text-muted);
  }
  .tl-key:hover::before {
    border-color: var(--tl-accent);
  }
  .tl-key.tl-selected::before {
    border-color: var(--tl-accent);
    background: var(--tl-accent);
  }
  .tl-past {
    opacity: 0.4;
  }
  .tl-playhead {
    position: absolute;
    top: 0;
    z-index: 1;
    width: 2px;
    margin-left: -1px;
    background: var(--tl-accent);
    pointer-events: none;
  }
  .tl-empty {
    position: absolute;
    top: 40px;
    left: 216px;
    margin: 0;
    color: var(--text-muted);
  }
</style>
