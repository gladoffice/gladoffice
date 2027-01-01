<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The timeline's curve editor (docs/spec/svg-editor.md, Curve editor). -->
<script module lang="ts">
  import { letterKey } from '@gladoffice/ui/letter-key'
  import type { AnimTrack, Keyframe, Project } from '../../model/types'
  import {
    MoveKeyframesCommand,
    SetKeyframeCommand,
    SetKeyframeEasingCommand,
    type TrackTarget,
  } from '../../store/track-commands'
  import {
    curvePath,
    curveScale,
    easingWithHandle,
    framedWindow,
    fromX,
    fromY,
    handlePoints,
    isCurveTrack,
    keyTime,
    niceTicks,
    nudgedEasing,
    PAD,
    toX,
    toY,
    type CurveScale,
    type CurveWindow,
  } from './curve-graph'

  type Grip = { keyId: string; handle: 'p1' | 'p2' | null }

  // the ranges a value keeps (the Properties panel's)
  const LIMITS: Partial<Record<AnimTrack['property'], [number, number]>> = {
    opacity: [0, 1],
    ikMix: [0, 1],
    strokeWidth: [0, Infinity],
  }
  let dragSequence = 0

  const targetOf = (track: AnimTrack): TrackTarget =>
    track.boneId !== undefined ? { boneId: track.boneId } : track.nodeId

  function limited(track: AnimTrack, value: number): number {
    const [min, max] = LIMITS[track.property] ?? [-Infinity, Infinity]
    return Math.min(max, Math.max(min, Math.round(value * 1000) / 1000))
  }

  /** The selected layers' and bone's curves, else those of the selected keyframes. */
  function shownTracks(
    project: Project,
    nodeIds: string[],
    boneId: string | null,
    keyIds: string[],
  ): AnimTrack[] {
    const curves = project.tracks.filter(isCurveTrack)
    const owned = curves.filter((track) =>
      track.boneId !== undefined ? track.boneId === boneId : nodeIds.includes(track.nodeId),
    )
    if (owned.length) return owned
    const keys = new Set(keyIds)
    return curves.filter((track) => track.keyframes.some((key) => keys.has(key.id)))
  }
</script>

<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  import '../../i18n/en-late'
  const editor = getEditor()
  const { t } = editor

  let measuredWidth = $state(0)
  let measuredHeight = $state(0)
  // a size to draw at before the first measure
  const width = $derived(measuredWidth || 640)
  const height = $derived(measuredHeight || 160)
  let graph = $state<SVGSVGElement>()
  let grip = $state<Grip | null>(null)
  /** The track whose values the axis shows (its id); else the dragged or first one. */
  let axisTrackId = $state<string | null>(null)
  /** A framed time window (F); null shows the whole animation. */
  let framed = $state<CurveWindow | null>(null)
  let drag: { track: AnimTrack; scale: CurveScale; mergeKey: string; pointerId: number } | null =
    null

  const project = $derived(editor.document.project)
  const tracks = $derived(
    shownTracks(
      project,
      editor.selection.selectedIds,
      editor.selection.selectedBoneId,
      editor.timeline.selectedKeyframeIds,
    ),
  )
  const frame = $derived(1000 / project.fps)
  const view = $derived(framed ?? { start: 0, end: project.duration })
  const axisTrack = $derived(
    tracks.find((track) => track.id === axisTrackId) ??
      tracks.find((track) => track.keyframes.some((key) => key.id === grip?.keyId)) ??
      tracks[0],
  )

  function trackName(track: AnimTrack): string {
    const owner =
      track.boneId !== undefined
        ? project.bones?.[track.boneId]?.name
        : project.nodes[track.nodeId]?.name
    return `${owner ?? ''} ${t(`timeline.property.${track.property}`)}`.trim()
  }

  const scaleOf = (track: AnimTrack) => curveScale(track, view, width, height)

  /** The track and its keys as they are now (the project changes under a drag). */
  function current(trackId: string, keyId: string) {
    const track = editor.document.project.tracks.find((candidate) => candidate.id === trackId)
    const index = track?.keyframes.findIndex((key) => key.id === keyId) ?? -1
    if (!track || index < 0) return null
    return { track, key: track.keyframes[index]!, next: track.keyframes[index + 1] }
  }

  function setValue(track: AnimTrack, key: Keyframe, value: number, mergeKey?: string) {
    const command = SetKeyframeCommand(
      targetOf(track),
      track.property,
      key.time,
      limited(track, value),
    )
    command.mergeKey = mergeKey
    editor.document.execute(command)
  }

  function setEasing(key: Keyframe, easing: Keyframe['easing'], mergeKey?: string) {
    const command = SetKeyframeEasingCommand([key.id], easing)
    command.mergeKey = mergeKey
    editor.document.execute(command)
  }

  /**
   * Selects the key in the timeline too. Where the shown curves come from the key selection, it
   * is added, so the other curves stay.
   */
  function selectKey(id: string) {
    if (editor.timeline.selectedKeyframeIds.includes(id)) return
    const fromKeys = !tracks.some((track) =>
      track.boneId !== undefined
        ? track.boneId === editor.selection.selectedBoneId
        : editor.selection.selectedIds.includes(track.nodeId),
    )
    editor.timeline.selectKeyframes([id], fromKeys)
  }

  function startDrag(event: PointerEvent, track: AnimTrack, next: Grip) {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    grip = next
    selectKey(next.keyId)
    dragSequence += 1
    // the scale holds still under the drag, so the point stays under the pointer
    drag = {
      track,
      scale: scaleOf(track),
      mergeKey: `curve-${dragSequence}`,
      pointerId: event.pointerId,
    }
    graph?.setPointerCapture(event.pointerId)
  }

  function moveDrag(event: PointerEvent) {
    if (!drag || !grip || drag.pointerId !== event.pointerId || !graph) return
    const bounds = graph.getBoundingClientRect()
    const x = event.clientX - bounds.left
    const y = event.clientY - bounds.top
    const found = current(drag.track.id, grip.keyId)
    if (!found) return
    if (grip.handle === null) {
      const time = keyTime(found.track, found.key, fromX(drag.scale, x), frame, project.duration)
      if (time !== null && time !== found.key.time) {
        const command = MoveKeyframesCommand([found.key.id], time - found.key.time)
        command.mergeKey = drag.mergeKey
        editor.document.execute(command)
      }
      const moved = current(drag.track.id, grip.keyId)
      if (moved) setValue(moved.track, moved.key, fromY(drag.scale, y), drag.mergeKey)
    } else if (found.next)
      setEasing(
        found.key,
        easingWithHandle(found.key, found.next, grip.handle, {
          time: fromX(drag.scale, x),
          value: fromY(drag.scale, y),
        }),
        drag.mergeKey,
      )
  }

  function endDrag(event: PointerEvent) {
    if (!drag || drag.pointerId !== event.pointerId) return
    drag = null
    if (graph?.hasPointerCapture(event.pointerId)) graph.releasePointerCapture(event.pointerId)
  }

  /**
   * Arrows nudge the focused point: a key's value by a hundredth of its range (Shift: a tenth)
   * and its time by a frame; a handle by 0.01 of the segment (Shift: 0.1).
   */
  function nudge(event: KeyboardEvent, track: AnimTrack, target: Grip) {
    const dx = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    const dy = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0
    if (!dx && !dy) return
    event.preventDefault()
    event.stopPropagation()
    const found = current(track.id, target.keyId)
    if (!found) return
    const { key, next } = found
    const big = event.shiftKey ? 10 : 1
    if (target.handle !== null) {
      if (next)
        setEasing(key, nudgedEasing(key.easing, target.handle, dx * 0.01 * big, dy * 0.01 * big))
      return
    }
    if (dy) {
      const scale = scaleOf(found.track)
      setValue(found.track, key, (key.value as number) + (dy * big * (scale.max - scale.min)) / 100)
      return
    }
    const time = keyTime(found.track, key, key.time + dx * frame, frame, project.duration)
    if (time !== null && time !== key.time)
      editor.document.execute(MoveKeyframesCommand([key.id], time - key.time))
  }

  /** F frames the selected keys (all keys when none is selected); F again shows it all. */
  function graphKey(event: KeyboardEvent) {
    if (letterKey(event) !== 'f' || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    event.stopPropagation()
    const selected = new Set(editor.timeline.selectedKeyframeIds)
    const keys = tracks.flatMap((track) => track.keyframes)
    const chosen = keys.some((key) => selected.has(key.id))
      ? keys.filter((key) => selected.has(key.id))
      : keys
    const next = framedWindow(
      chosen.map((key) => key.time),
      frame,
      project.duration,
    )
    framed = framed && framed.start === next.start && framed.end === next.end ? null : next
  }

  const ms = (time: number) => `${Math.round(time)} ms`
</script>

<div class="curve-editor" bind:clientWidth={measuredWidth} bind:clientHeight={measuredHeight}>
  {#if tracks.length === 0}
    <p class="curve-editor-empty">{t('curves.empty')}</p>
  {:else}
    <ul class="curve-editor-legend" aria-label={t('curves.legend')}>
      {#each tracks as track, index (track.id)}
        <li style:--curve-color="var(--curve-{index % 4})">
          <button
            type="button"
            aria-pressed={track === axisTrack}
            title={t('curves.axisHint')}
            onclick={() => (axisTrackId = track.id)}>{trackName(track)}</button
          >
        </li>
      {/each}
    </ul>
    <!-- the graph takes focus for F (frame), as a canvas does -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <svg
      class="curve-editor-graph"
      bind:this={graph}
      role="application"
      aria-label={t('curves.graph')}
      {width}
      {height}
      viewBox="0 0 {width} {height}"
      tabindex="0"
      onkeydown={graphKey}
      onpointerdown={() => graph?.focus({ preventScroll: true })}
      onpointermove={moveDrag}
      onpointerup={endDrag}
      onpointercancel={endDrag}
    >
      {#if axisTrack}
        {@const scale = scaleOf(axisTrack)}
        <g
          class="curve-editor-axis"
          style:--curve-color="var(--curve-{tracks.indexOf(axisTrack) % 4})"
          aria-label={t('curves.axis', { track: trackName(axisTrack) })}
        >
          {#each niceTicks(scale.min, scale.max) as value (value)}
            <line
              class="curve-editor-grid"
              x1={PAD}
              x2={width - PAD}
              y1={toY(scale, value)}
              y2={toY(scale, value)}
            />
            <text class="curve-editor-tick" x="2" y={toY(scale, value) - 2}>{value}</text>
          {/each}
        </g>
      {/if}
      <line
        class="curve-editor-playhead"
        x1={toX(scaleOf(tracks[0]!), editor.playback.currentTime)}
        x2={toX(scaleOf(tracks[0]!), editor.playback.currentTime)}
        y1="0"
        y2={height}
      />
      {#each tracks as track, index (track.id)}
        {@const scale = scaleOf(track)}
        {@const name = trackName(track)}
        <g class="curve-editor-track" style:--curve-color="var(--curve-{index % 4})">
          <path class="curve-editor-path" d={curvePath(track, scale)} />
          {#each track.keyframes as key, keyIndex (key.id)}
            {@const next = track.keyframes[keyIndex + 1]}
            {@const handles = next ? handlePoints(key, next, scale) : null}
            {#if next && handles}
              {#each ['p1', 'p2'] as const as handle (handle)}
                {@const anchor =
                  handle === 'p1'
                    ? { x: toX(scale, key.time), y: toY(scale, key.value as number) }
                    : { x: toX(scale, next.time), y: toY(scale, next.value as number) }}
                <line
                  class="curve-editor-handle-line"
                  x1={anchor.x}
                  y1={anchor.y}
                  x2={handles[handle].x}
                  y2={handles[handle].y}
                />
                <circle
                  class={[
                    'curve-editor-handle',
                    grip?.keyId === key.id && grip.handle === handle && 'is-selected',
                  ]}
                  data-key={key.id}
                  data-handle={handle}
                  cx={handles[handle].x}
                  cy={handles[handle].y}
                  r="5"
                  tabindex="0"
                  role="button"
                  aria-current={grip?.keyId === key.id && grip.handle === handle}
                  aria-label={t('curves.handle', {
                    track: name,
                    handle: handle.toUpperCase(),
                    time: ms(key.time),
                  })}
                  onpointerdown={(event) => startDrag(event, track, { keyId: key.id, handle })}
                  onfocus={() => (grip = { keyId: key.id, handle })}
                  onkeydown={(event) => nudge(event, track, { keyId: key.id, handle })}
                />
              {/each}
            {/if}
            <rect
              class={[
                'curve-editor-key',
                editor.timeline.selectedKeyframeIds.includes(key.id) && 'is-selected',
              ]}
              data-key={key.id}
              x={toX(scale, key.time) - 5}
              y={toY(scale, key.value as number) - 5}
              width="10"
              height="10"
              transform="rotate(45 {toX(scale, key.time)} {toY(scale, key.value as number)})"
              tabindex="0"
              role="slider"
              aria-label={t('curves.key', { track: name, time: ms(key.time) })}
              aria-valuenow={key.value as number}
              aria-valuetext={String(key.value)}
              onpointerdown={(event) => startDrag(event, track, { keyId: key.id, handle: null })}
              onfocus={() => {
                grip = { keyId: key.id, handle: null }
                selectKey(key.id)
              }}
              onkeydown={(event) => nudge(event, track, { keyId: key.id, handle: null })}
            />
          {/each}
        </g>
      {/each}
    </svg>
  {/if}
</div>

<style>
  .curve-editor {
    --curve-0: var(--svg-accent);
    --curve-1: var(--kind-audio-accent);
    --curve-2: var(--kind-design-accent);
    --curve-3: var(--kind-code-accent);
    position: relative;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background: var(--surface-subtle);
  }

  .curve-editor-empty {
    margin: var(--space-3);
    color: var(--text-secondary);
  }

  .curve-editor-legend {
    position: absolute;
    top: 4px;
    left: 8px;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 11px;
    color: var(--text-secondary);
  }

  .curve-editor-legend button {
    padding: 0 2px;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .curve-editor-legend button[aria-pressed='true'] {
    color: var(--text-primary);
    font-weight: 600;
  }

  .curve-editor-grid {
    stroke: var(--border);
    stroke-width: 1;
  }

  .curve-editor-tick {
    fill: var(--curve-color);
    font-size: 10px;
  }

  .curve-editor-legend li::before {
    content: '';
    display: inline-block;
    width: 10px;
    height: 2px;
    margin-right: 4px;
    vertical-align: middle;
    background: var(--curve-color);
  }

  .curve-editor-graph {
    display: block;
    touch-action: none;
    outline: none;
  }

  .curve-editor-graph:focus-visible {
    outline: 2px solid var(--svg-accent);
    outline-offset: -2px;
  }

  .curve-editor-playhead {
    stroke: var(--danger);
    stroke-width: 1;
  }

  .curve-editor-path {
    fill: none;
    stroke: var(--curve-color);
    stroke-width: 2;
  }

  .curve-editor-handle-line {
    stroke: var(--text-tertiary);
    stroke-width: 1;
  }

  .curve-editor-handle {
    fill: var(--surface);
    stroke: var(--curve-color);
    stroke-width: 2;
    cursor: move;
  }

  .curve-editor-key {
    fill: var(--curve-color);
    stroke: var(--surface);
    stroke-width: 1.5;
    cursor: move;
  }

  .curve-editor-key.is-selected,
  .curve-editor-handle.is-selected {
    stroke: var(--text-primary);
    stroke-width: 2.5;
  }

  .curve-editor-key:focus-visible,
  .curve-editor-handle:focus-visible {
    outline: 2px solid var(--svg-accent);
  }
</style>
