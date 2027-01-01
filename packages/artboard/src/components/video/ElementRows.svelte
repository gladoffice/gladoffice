<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import type { ElementTime, MediaElement } from '../../types'
  import { TIME_MIN } from '../../video/model'
  import {
    addKeyframe,
    deleteKeyframe,
    moveKeyframeTo,
    retimeStep,
    setElementTimes,
    splitMedia,
    trimMedia,
  } from '../../video/ops'
  import { laneKeyframes, type KeyframeRef } from '../../video/keyframe-lane'
  import { sceneCutsClip, sourceSpan } from '../../video/media-clip'
  import { snapBar, snapTime } from '../../video/retime'
  import { sceneEdges, segmentSpan, type EffectSegment, type ElementRow } from '../../video/rows'
  import { tick } from 'svelte'
  import { DiamondPlus, Ellipsis } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { drag } from './drag'
  import { errorToast } from '../overlays.svelte'
  import { iconOf, labelOf } from '../panels/elementLabel'
  import { clock, timeline } from './state.svelte'
  import ClipMenu from './ClipMenu.svelte'
  import KeyframePopover from './KeyframePopover.svelte'
  import ClipThumbs from './ClipThumbs.svelte'

  /**
   * The selected scene's element rows (docs/spec/video.md, 3, Element rows): each with its
   * time bar (drag to move, an edge to trim) and a segment per effect (drag to move its
   * start, its right edge to change its duration, a click opens it in the Animate panel).
   * Rows and bars follow the canvas's selection and the reverse; selected bars move together.
   * The keyframes of Custom motion steps are diamonds on the row (Keyframe lane): dragged or
   * moved with the arrow keys to retime, Enter or a click opens their popover.
   */
  let {
    rows,
    offset,
    scene,
    px,
    label,
    closed,
  }: {
    /** aborts when the editor closes */
    closed?: AbortSignal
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

  const zoom = (el: MediaElement) =>
    import('./clip-zooms-job')
      .then((job) => job.zoomClipInBackground(el, closed))
      .catch((error: unknown) => errorToast(t('This browser cannot decode the video.'), error))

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

  /** the keys an effect does not take act on the bar it lies over, as when it lay inside it */
  function onSegmentKey(e: KeyboardEvent, row: ElementRow, s: EffectSegment) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      openEffect(s)
      return
    }
    if (!s.retimable || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return onBarKey(e, row)
    e.preventDefault()
    e.stopPropagation()
    const by = (e.shiftKey ? 1000 : 100) * (e.key === 'ArrowLeft' ? -1 : 1)
    if (e.altKey) retimeStep(s.ref, { duration: Math.max(TIME_MIN / 2, s.end - s.start + by) })
    else retimeStep(s.ref, { start: Math.max(0, s.start + by) })
  }

  // ── the keyframe lane (docs/spec/video.md, 3, Keyframe lane)
  type LaneKeyframe = ReturnType<typeof laneKeyframes>[number]
  /** the selected keyframe (filled with the accent; its row's tab stop) */
  let kfSel = $state<KeyframeRef | null>(null)
  /** the open popover: its keyframe, the row it was opened from, where it opens */
  let kfPop = $state<{ ref: KeyframeRef; row: string; x: number; y: number } | null>(null)

  const kfKey = (k: KeyframeRef) => `${k.id}:${k.index}:${k.key}`
  const refOf = (k: KeyframeRef): KeyframeRef => ({ id: k.id, index: k.index, key: k.key })
  const isSel = (k: KeyframeRef) => !!kfSel && kfKey(k) === kfKey(kfSel)

  // a keyframe stays selected while its element is
  $effect(() => {
    if (kfSel && !selected.has(kfSel.id)) kfSel = null
  })

  /** the element a keyframe animates selected, as a segment's click does */
  function selectOwner(k: KeyframeRef) {
    if (!selected.has(k.id)) editor.select([k.id])
  }

  /** after the DOM follows an edit: focus the diamond of `ref`, else the row's tab stop, else its bar */
  async function focusKf(ref: KeyframeRef | null, row: string) {
    await tick()
    const nodes = [...document.querySelectorAll<HTMLElement>('[data-keyframe]')]
    const node =
      (ref && nodes.find((n) => n.dataset.keyframe === kfKey(ref))) ??
      nodes.find((n) => n.dataset.kfRow === row && n.tabIndex === 0) ??
      [...document.querySelectorAll<HTMLElement>('[data-time-bar]')].find(
        (n) => n.dataset.timeBar === row,
      )
    node?.focus({ preventScroll: true })
  }

  function openKf(ref: KeyframeRef, row: string, node: HTMLElement) {
    kfSel = ref
    const box = node.getBoundingClientRect()
    kfPop = { ref, row, x: box.left, y: box.bottom + 4 }
  }

  /** the popover closed: Esc gives the diamond its focus back, a deletion the row */
  function closeKf(how: 'escape' | 'outside' | 'deleted' | 'gone') {
    const was = kfPop
    kfPop = null
    if (!was) return
    if (how === 'deleted') kfSel = null
    if (how === 'escape' || how === 'deleted') void focusKf(kfSel, was.row)
  }

  /** add a keyframe at the playhead to the row's element; the new one is selected */
  function addAtPlayhead(row: ElementRow) {
    const ref = addKeyframe(row.id, timeline.playhead - offset)
    if (ref) kfSel = ref
  }

  /** drag a diamond to retime its keyframe (one undo step); a press that did not move opens it */
  function onKfDown(e: PointerEvent, row: ElementRow, k: LaneKeyframe) {
    e.stopPropagation()
    if (e.button !== 0) return
    const own = refOf(k)
    kfSel = own
    selectOwner(k)
    // every move starts from the scene as it was, so a step grown and shrunk comes back
    const from = editor.page
    const node = e.currentTarget as HTMLElement
    drag(e, {
      move: (dx) => {
        const at = Math.min(
          scene,
          Math.max(0, snapTime(k.t + msOf(dx), snapping(`${k.id}:${k.index}`))),
        )
        kfSel = moveKeyframeTo(own, at, from)
        return offset + at
      },
      end: (moved) => {
        if (!moved) openKf(own, row.id, node)
        else void focusKf(kfSel, row.id)
      },
    })
  }

  /**
   * a focused diamond: Alt+Left/Right go to the row's previous or next keyframe, Left/Right
   * move it 100 ms (Shift: 1 s), Enter opens it, Delete or Backspace removes it
   */
  function onKfKey(e: KeyboardEvent, row: ElementRow, list: LaneKeyframe[], i: number) {
    const k = list[i]!
    const ref = refOf(k)
    const handled = () => {
      e.preventDefault()
      e.stopPropagation()
    }
    if (e.key === 'Enter' || e.key === ' ') {
      handled()
      selectOwner(k)
      return openKf(ref, row.id, e.currentTarget as HTMLElement)
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      handled()
      deleteKeyframe(ref)
      kfSel = null
      return void focusKf(null, row.id)
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    handled()
    const dir = e.key === 'ArrowLeft' ? -1 : 1
    if (e.altKey) {
      const next = list[i + dir]
      if (!next) return
      kfSel = refOf(next)
      selectOwner(next)
      return void focusKf(kfSel, row.id)
    }
    kfSel = moveKeyframeTo(ref, Math.min(scene, Math.max(0, k.t + dir * (e.shiftKey ? 1000 : 100))))
    void focusKf(kfSel, row.id)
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
  {@const kfs = laneKeyframes(editor.page, row.id)}
  {@const stop = Math.max(0, kfs.findIndex(isSel))}
  <div class="row" data-element-row={row.id}>
    <div class="name-col" class:on style:width="{label}px">
      <button
        type="button"
        class="name"
        aria-pressed={on}
        data-row-name
        onclick={(e) => pick(e, row.id)}
      >
        <Icon icon={iconOf(row.el)} size={13} class="row-icon" />
        <span class="label">{labelOf(row.el)}</span>
      </button>
      {#if on}
        <!-- a keyframe at the playhead (docs/spec/video.md, 3, Keyframe lane) -->
        <button
          type="button"
          class="add-kf"
          title={t('Add keyframe')}
          aria-label={t('Add keyframe')}
          data-add-keyframe={row.id}
          onclick={() => addAtPlayhead(row)}
        >
          <Icon icon={DiamondPlus} size={14} />
        </button>
      {/if}
    </div>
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
      <!-- the effects lie over the bar, not in it: a button holds no other control (WCAG 4.1.2) -->
      <div
        class="segs"
        style:left="{px(offset + row.start)}px"
        style:width="{Math.max(2, px(row.end - row.start))}px"
      >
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
            onkeydown={(e) => onSegmentKey(e, row, s)}
            oncontextmenu={(e) => openMenu(e, row)}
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
      </div>
      {#each kfs as k, j (kfKey(k))}
        {@const pressed = isSel(k)}
        <div
          class="kf"
          class:on={pressed}
          style:left="{px(offset + k.t)}px"
          role="button"
          tabindex={j === stop ? 0 : -1}
          aria-pressed={pressed}
          aria-label={t('Keyframe at {time}', { time: clock(k.t) })}
          data-keyframe={kfKey(k)}
          data-kf-row={row.id}
          onpointerdown={(e) => onKfDown(e, row, k)}
          onkeydown={(e) => onKfKey(e, row, kfs, j)}
        ></div>
      {/each}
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

{#if kfPop}
  <KeyframePopover
    kfRef={kfPop.ref}
    x={kfPop.x}
    y={kfPop.y}
    onMoved={(ref) => {
      kfSel = ref
      if (kfPop) kfPop = { ...kfPop, ref }
    }}
    onClose={closeKf}
  />
{/if}

{#if menu && menuRow?.el.type === 'media'}
  {@const at = splitsAt(menuRow)}
  <ClipMenu
    el={menuRow.el}
    x={menu.x}
    y={menu.y}
    canSplit={at !== null}
    onSplit={() => at !== null && splitMedia(menuRow.id, at)}
    onZoom={menuRow.el.kind === 'video' ? () => void zoom(menuRow.el as MediaElement) : undefined}
    onClose={() => (menu = null)}
  />
{/if}

<style>
  .name-col {
    position: sticky;
    left: 0;
    z-index: 3;
    display: flex;
    flex-shrink: 0;
    align-items: stretch;
    border-right-style: solid;
    border-right-width: 1px;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    color: var(--color-ink-600);
  }

  .name-col.on {
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  .name {
    display: flex;
    flex: 1;
    min-width: 0;
    align-items: center;
    gap: 0.375rem;
    padding-inline: 0.5rem;
    text-align: start;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: inherit;
  }

  @media (hover: hover) {
    .name-col:not(.on) .name:hover {
      background-color: var(--color-ink-50);
    }
  }

  .add-kf {
    display: flex;
    flex-shrink: 0;
    width: 28px;
    align-items: center;
    justify-content: center;
    color: var(--color-ink-600);
    cursor: pointer;
  }

  @media (hover: hover) {
    .add-kf:hover {
      background-color: var(--color-ink-50);
      color: var(--color-brand-700);
    }
  }

  .name:focus-visible,
  .add-kf:focus-visible {
    outline: 2px solid var(--color-brand-500);
    outline-offset: -2px;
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
  .segs,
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
  /* the bar's box, its border included, so the effects sit where they did inside it */
  .segs {
    pointer-events: none;
    border: 1px solid transparent;
  }
  .segs > .seg {
    pointer-events: auto;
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
  /* a keyframe's diamond: 10 px drawn (a 7 px square turned 45°) in a 16 px hit area,
     centred on the bar; on touch 24 px (docs/spec/video.md, 3, Keyframe lane) */
  .kf {
    position: absolute;
    top: 50%;
    z-index: 2;
    width: 16px;
    height: 16px;
    margin-top: -8px;
    margin-left: -8px;
    border-radius: 2px;
    cursor: pointer;
    touch-action: none;
  }
  .kf::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    width: 7px;
    height: 7px;
    border: 1.5px solid var(--color-ink-800);
    background: var(--color-surface);
    transform: translate(-50%, -50%) rotate(45deg);
  }
  .kf.on::before {
    border-color: var(--color-brand-500);
    background: var(--color-brand-500);
    box-shadow: 0 0 0 1px var(--color-surface);
  }
  @media (hover: hover) {
    .kf:not(.on):hover::before {
      border-color: var(--color-brand-500);
    }
  }
  .kf:focus-visible {
    outline: 2px solid var(--color-brand-500);
    outline-offset: 0;
  }
  @media (pointer: coarse) {
    .kf {
      width: 24px;
      height: 24px;
      margin-top: -12px;
      margin-left: -12px;
    }
    .add-kf {
      min-width: 44px;
    }
  }
</style>
