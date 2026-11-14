<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import type { ElementTime } from '../../types'
  import { TIME_MIN } from '../../video/model'
  import { retimeStep, setElementTimes, splitMedia, trimMedia } from '../../video/ops'
  import { sceneCutsClip, sourceSpan } from '../../video/media-clip'
  import { snapBar, snapTime } from '../../video/retime'
  import { sceneEdges, segmentSpan, type EffectSegment, type ElementRow } from '../../video/rows'
  import { Ellipsis } from 'lucide'
  import Icon from '../ui/Icon.svelte'
  import { drag } from './drag'
  import { iconOf, labelOf } from '../panels/elementLabel'
  import { timeline } from './state.svelte'
  import ClipMenu from './ClipMenu.svelte'
  import ClipThumbs from './ClipThumbs.svelte'

  /**
   * The selected scene's element rows (docs/spec/video.md, 3, Element rows): each with its
   * time bar (drag to move, an edge to trim) and a segment per effect (drag to move its
   * start, its right edge to change its duration, a click opens it in the Animate panel).
   * Rows and bars follow the canvas's selection and the reverse; selected bars move together.
   */
  let {
    rows,
    offset,
    scene,
    px,
    label,
  }: {
    rows: ElementRow[]
    /** where the scene starts on the video's clock, ms */
    offset: number
    /** the scene's length, ms */
    scene: number
    px: (ms: number) => number
    /** the width of the sticky name column, px */
    label: number
  } = $props()

  const selected = $derived(new Set(editor.selection))
  const msOf = (dx: number) => (dx * 1000) / timeline.zoom
  /** what a dragged time snaps to: other edges, the playhead, the scene's ends */
  const snapping = (except: string) => ({
    on: timeline.snap,
    targets: [
      ...sceneEdges(rows, scene, except),
      timeline.playhead - offset,
      ...timeline.beatSnaps(offset),
    ],
    tolerance: msOf(6),
  })

  function pick(e: MouseEvent | KeyboardEvent, id: string) {
    const additive = e.shiftKey || e.metaKey || e.ctrlKey
    if (additive) editor.select([id], { additive: true })
    else if (!selected.has(id)) editor.select([id])
  }

  /** the rows a drag on `row` moves: the selection when it holds the row */
  const movedRows = (row: ElementRow) =>
    selected.has(row.id) ? rows.filter((r) => selected.has(r.id)) : [row]

  const timeOf = (start: number, end: number): ElementTime => ({ start, end })

  /** move bars by `d` ms, kept in the scene */
  function shift(moved: { id: string; start: number; end: number }[], d: number) {
    const lo = Math.max(...moved.map((r) => -r.start))
    const hi = Math.min(...moved.map((r) => scene - r.end))
    const by = Math.min(hi, Math.max(lo, d))
    setElementTimes(moved.map((r) => ({ id: r.id, time: timeOf(r.start + by, r.end + by) })))
    return by
  }

  /** drag the bar (or the selected bars); `onClick`: a press that did not move */
  function onBarDown(e: PointerEvent, row: ElementRow, onClick?: () => void) {
    if (e.button !== 0) return
    pick(e, row.id)
    const moved = movedRows(row).map((r) => ({ id: r.id, start: r.start, end: r.end }))
    const ids = new Set(moved.map((r) => r.id))
    const own = moved.find((r) => r.id === row.id)!
    drag(e, {
      move: (dx) => {
        const at = snapBar(own.start + msOf(dx), own.end - own.start, {
          on: timeline.snap,
          targets: [
            ...sceneEdges(
              rows.filter((r) => !ids.has(r.id)),
              scene,
            ),
            timeline.playhead - offset,
            ...timeline.beatSnaps(offset),
          ],
          tolerance: msOf(6),
        })
        return offset + own.start + shift(moved, at - own.start)
      },
      end: (dragged) => {
        if (!dragged) onClick?.()
      },
    })
  }

  function onTrimDown(e: PointerEvent, row: ElementRow, side: 'start' | 'end') {
    e.stopPropagation()
    if (e.button !== 0) return
    pick(e, row.id)
    const { start, end } = row
    drag(e, {
      move: (dx, ev) => {
        const at = snapTime((side === 'start' ? start : end) + msOf(dx), snapping(row.id))
        // a clip's left edge trims its source too; Alt slips (docs/spec/video.md, 11)
        if (side === 'start' && row.el.type === 'media') {
          trimMedia(row.id, at, ev.altKey)
          return offset + Math.min(Math.max(0, at), end - TIME_MIN)
        }
        const time =
          side === 'start'
            ? timeOf(Math.min(Math.max(0, at), end - TIME_MIN), end)
            : timeOf(start, Math.max(start + TIME_MIN, Math.min(scene, at)))
        setElementTimes([{ id: row.id, time }])
        return offset + (side === 'start' ? time.start! : time.end!)
      },
    })
  }

  // ── a media clip's menu (docs/spec/video.md, 11): right-click or the menu key on its bar
  let menu = $state<{ id: string; x: number; y: number } | null>(null)
  const menuRow = $derived(menu ? rows.find((r) => r.id === menu!.id) : undefined)
  /** the playhead on the scene's clock, when it leaves both parts of a split 100 ms */
  const splitsAt = (row: ElementRow) => {
    const at = timeline.playhead - offset
    return at - row.start >= TIME_MIN && row.end - at >= TIME_MIN ? at : null
  }
  function openMenu(e: MouseEvent | KeyboardEvent, row: ElementRow) {
    if (row.el.type !== 'media') return
    e.preventDefault()
    e.stopPropagation()
    pick(e, row.id)
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    menu =
      e instanceof MouseEvent && e.clientX
        ? { id: row.id, x: e.clientX, y: e.clientY }
        : { id: row.id, x: box.left, y: box.bottom + 4 }
  }

  const segKey = (s: EffectSegment) => `${s.ref.id}:${s.ref.index}`

  /** select the effect's element and show it in the Animate panel */
  function openEffect(s: EffectSegment) {
    editor.select([s.ref.id])
    editor.activePanel = 'animate'
  }

  function onSegmentDown(e: PointerEvent, row: ElementRow, s: EffectSegment, edge: boolean) {
    e.stopPropagation()
    if (e.button !== 0) return
    // a loop is not retimed: a drag on it moves the bar it covers, a click opens it
    if (!s.retimable) return onBarDown(e, row, () => openEffect(s))
    const length = s.end - s.start
    drag(e, {
      move: (dx) => {
        if (edge) {
          const end = snapTime(s.end + msOf(dx), snapping(segKey(s)))
          const duration = Math.max(TIME_MIN / 2, end - s.start)
          retimeStep(s.ref, { duration })
          return offset + s.start + duration
        }
        const at = Math.max(0, snapBar(s.start + msOf(dx), length, snapping(segKey(s))))
        retimeStep(s.ref, { start: at })
        return offset + at
      },
      end: (moved) => {
        if (!moved) openEffect(s)
      },
    })
  }

  /** arrows move the selected bars by 100 ms (Shift: 1 s); Alt+arrows trim their end */
  function onBarKey(e: KeyboardEvent, row: ElementRow) {
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) return openMenu(e, row)
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      pick(e, row.id)
      return
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    e.stopPropagation()
    const by = (e.shiftKey ? 1000 : 100) * (e.key === 'ArrowLeft' ? -1 : 1)
    if (e.altKey)
      setElementTimes([
        {
          id: row.id,
          time: timeOf(row.start, Math.max(row.start + TIME_MIN, Math.min(scene, row.end + by))),
        },
      ])
    else shift(movedRows(row), by)
  }

  function onSegmentKey(e: KeyboardEvent, s: EffectSegment) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      openEffect(s)
      return
    }
    if (!s.retimable || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    e.preventDefault()
    e.stopPropagation()
    const by = (e.shiftKey ? 1000 : 100) * (e.key === 'ArrowLeft' ? -1 : 1)
    if (e.altKey) retimeStep(s.ref, { duration: Math.max(TIME_MIN / 2, s.end - s.start + by) })
    else retimeStep(s.ref, { start: Math.max(0, s.start + by) })
  }

  const KIND_LABEL = {
    entrance: 'Entrance',
    emphasis: 'Emphasis',
    exit: 'Exit',
    loop: 'Loop',
    media: 'Media',
  } as const
</script>

{#each rows as row (row.id)}
  {@const on = selected.has(row.id)}
  <div class="row" data-element-row={row.id}>
    <button
      type="button"
      class="name"
      class:on
      style:width="{label}px"
      aria-pressed={on}
      onclick={(e) => pick(e, row.id)}
    >
      <Icon icon={iconOf(row.el)} size={13} class="row-icon" />
      <span class="label">{labelOf(row.el)}</span>
    </button>
    <div class="track">
      {#if row.el.type === 'media'}
        {@const span = sourceSpan(row.el, row.start)}
        {#if span}
          <div
            class="extent"
            style:left="{px(offset + span.from)}px"
            style:width="{Math.max(2, px(span.to - span.from))}px"
            aria-hidden="true"
            data-source-extent={row.id}
          ></div>
        {/if}
      {/if}
      <div
        class="bar"
        class:on
        class:timed={row.timed}
        style:left="{px(offset + row.start)}px"
        style:width="{Math.max(2, px(row.end - row.start))}px"
        role="button"
        tabindex="0"
        aria-pressed={on}
        aria-label={t('{name}: shown from {start} s to {end} s', {
          name: labelOf(row.el),
          start: (row.start / 1000).toFixed(1),
          end: (row.end / 1000).toFixed(1),
        })}
        data-time-bar={row.id}
        onpointerdown={(e) => onBarDown(e, row)}
        onkeydown={(e) => onBarKey(e, row)}
        oncontextmenu={(e) => openMenu(e, row)}
      >
        {#if row.el.type === 'media' && row.el.kind === 'video'}
          <ClipThumbs el={row.el} width={px(row.end - row.start)} length={row.end - row.start} />
        {/if}
        {#each row.segments as s (segKey(s))}
          <!-- within the bar: a loop or a long effect does not stick out of it -->
          {@const span = segmentSpan(s, row)}
          {@const width = Math.max(12, px(span.to - span.from))}
          <div
            class="seg {s.kind}"
            style:left="{Math.max(
              0,
              Math.min(px(span.from - row.start), px(row.end - row.start) - width),
            )}px"
            style:width="{width}px"
            role="button"
            tabindex="0"
            title="{t(KIND_LABEL[s.kind])}: {s.effect}"
            aria-label={t('{kind} {effect} at {start} s', {
              kind: t(KIND_LABEL[s.kind]),
              effect: s.effect,
              start: (s.start / 1000).toFixed(1),
            })}
            data-segment={segKey(s)}
            onpointerdown={(e) => onSegmentDown(e, row, s, false)}
            onkeydown={(e) => onSegmentKey(e, s)}
          >
            {#if s.retimable}
              <div
                class="edge seg-end"
                data-segment-edge
                aria-hidden="true"
                onpointerdown={(e) => onSegmentDown(e, row, s, true)}
              ></div>
            {/if}
          </div>
        {/each}
        <div
          class="edge"
          data-trim="start"
          aria-hidden="true"
          onpointerdown={(e) => onTrimDown(e, row, 'start')}
        ></div>
        <div
          class="edge"
          data-trim="end"
          aria-hidden="true"
          title={row.el.type === 'media' && sceneCutsClip(row.el, row, scene)
            ? t('The scene ends here: make the scene longer to show more of this clip')
            : undefined}
          onpointerdown={(e) => onTrimDown(e, row, 'end')}
        ></div>
      </div>
      {#if on && row.el.type === 'media'}
        <!-- the selected clip's menu, also on a right-click (docs/spec/video.md, 11) -->
        <button
          type="button"
          class="menu-btn"
          style:left="{px(offset + row.end) + 2}px"
          title={t('Clip menu')}
          aria-label={t('Clip menu')}
          aria-haspopup="dialog"
          data-clip-more={row.id}
          onclick={(e) => openMenu(e, row)}
        >
          <Icon icon={Ellipsis} size={13} />
        </button>
      {/if}
    </div>
  </div>
{/each}

{#if menu && menuRow?.el.type === 'media'}
  {@const at = splitsAt(menuRow)}
  <ClipMenu
    el={menuRow.el}
    x={menu.x}
    y={menu.y}
    canSplit={at !== null}
    onSplit={() => at !== null && splitMedia(menuRow.id, at)}
    onClose={() => (menu = null)}
  />
{/if}

<style>
  .name {
    position: sticky;
    left: 0;
    z-index: 3;
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
    border-right-style: solid;
    border-right-width: 1px;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    text-align: left;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-600);
  }

  .name.on {
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .name:not(.on):hover {
      background-color: var(--color-ink-50);
    }
  }

  .name :global(.row-icon) {
    flex-shrink: 0;
    opacity: 70%;
  }

  .label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .track {
    position: relative;
    flex: 1;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
  }

  .bar,
  .extent {
    position: absolute;
    top: 0.25rem;
    bottom: 0.25rem;
    border-radius: 0.25rem;
  }

  .seg-end {
    right: 0;
  }

  .menu-btn {
    position: absolute;
    top: 0.25rem;
    bottom: 0.25rem;
    z-index: 2;
    display: flex;
    width: 1.25rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.25rem;
    background-color: var(--color-surface);
    color: var(--color-ink-600);
  }

  @media (hover: hover) {
    .menu-btn:hover {
      background-color: var(--color-ink-50);
      color: var(--color-ink-800);
    }
  }

  /* a 24 px bar in a 32 px row (docs/spec/video.md, 3, hit areas) */
  .row {
    display: flex;
    height: 32px;
  }
  .name {
    cursor: pointer;
  }
  .bar {
    cursor: pointer;
    touch-action: none;
    background: var(--color-ink-100);
    border: 1px solid var(--color-ink-200);
  }
  .extent {
    pointer-events: none;
    background: color-mix(in srgb, var(--color-ink-100) 55%, transparent);
    border: 1px dashed var(--color-ink-200);
  }
  .bar.timed {
    background: color-mix(in srgb, var(--color-brand-500) 12%, var(--color-ink-100));
  }
  .bar.on {
    border-color: var(--color-brand-500);
    box-shadow: 0 0 0 1px var(--color-brand-500);
  }
  .bar:focus-visible,
  .seg:focus-visible {
    outline: 2px solid var(--color-brand-500);
    outline-offset: 1px;
  }
  .seg {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 0.25rem;
    cursor: pointer;
    touch-action: none;
    opacity: 0.9;
  }
  .seg.entrance {
    background: var(--color-success);
  }
  .seg.emphasis {
    background: var(--color-warning);
  }
  .seg.exit {
    background: var(--color-danger);
  }
  .seg.media {
    background: var(--color-ink-400);
  }
  .seg.loop {
    background: repeating-linear-gradient(
      135deg,
      color-mix(in srgb, var(--color-brand-500) 55%, transparent) 0 4px,
      transparent 4px 8px
    );
    border: 1px solid color-mix(in srgb, var(--color-brand-500) 60%, transparent);
  }
  .edge {
    position: absolute;
    top: 0;
    bottom: 0;
    cursor: ew-resize;
    touch-action: none;
  }
  /* trim edges 10 px, reaching 4 px past the bar; an effect's duration edge 8 px */
  [data-trim] {
    z-index: 1;
    width: 10px;
  }
  [data-trim='start'] {
    left: -4px;
  }
  [data-trim='end'] {
    right: -4px;
  }
  [data-segment-edge] {
    width: 8px;
  }
  .edge:hover {
    background: color-mix(in srgb, var(--color-brand-500) 45%, transparent);
  }
</style>
