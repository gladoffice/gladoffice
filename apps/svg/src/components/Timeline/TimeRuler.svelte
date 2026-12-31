<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { formatRulerTime, getTimelineTickSpacing, nearestFrame } from './helpers'
  import { getEditor } from '../../store/editor.svelte'
  import '../../i18n/en-late'
  const editor = getEditor()
  const { t } = editor
  let {
    duration,
    pixelsPerSecond,
    scrollLeft,
    viewportWidth,
    originOffset,
  }: {
    duration: number
    pixelsPerSecond: number
    scrollLeft: number
    viewportWidth: number
    originOffset: number
  } = $props()

  let pointerId: number | null = null

  const ticks = $derived.by(() => {
    const { minorMs, majorMs } = getTimelineTickSpacing(pixelsPerSecond)
    const visibleStart = Math.max(
      0,
      ((scrollLeft - originOffset) / pixelsPerSecond) * 1000 - minorMs * 2,
    )
    const visibleEnd = Math.min(
      duration,
      ((scrollLeft + viewportWidth - originOffset) / pixelsPerSecond) * 1000 + minorMs * 2,
    )
    const firstTick = Math.max(0, Math.floor(visibleStart / minorMs) * minorMs)
    const result: Array<{ time: number; major: boolean }> = []
    for (let time = firstTick; time <= visibleEnd + 0.001; time += minorMs) {
      const major = Math.abs(time / majorMs - Math.round(time / majorMs)) < 1e-6
      result.push({ time, major })
    }
    return result
  })

  function scrub(event: PointerEvent & { currentTarget: HTMLElement }) {
    const bounds = event.currentTarget.getBoundingClientRect()
    const time = ((event.clientX - bounds.left - originOffset) / pixelsPerSecond) * 1000
    // keys and exports sit on frames, so the playhead does too
    editor.playback.seek(nearestFrame(time, editor.document.project.fps, duration))
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="timeline-ruler"
  aria-label={t('timeline.timeRuler')}
  onpointerdown={(event) => {
    if (event.button !== 0) return
    pointerId = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
    scrub(event)
  }}
  onpointermove={(event) => {
    if (pointerId === event.pointerId) scrub(event)
  }}
  onpointerup={(event) => {
    if (pointerId !== event.pointerId) return
    scrub(event)
    pointerId = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }}
  onpointercancel={() => {
    pointerId = null
  }}
>
  {#each ticks as tick (tick.time)}
    <span
      class={['timeline-ruler-tick', tick.major && 'is-major']}
      style:left="{originOffset + (tick.time * pixelsPerSecond) / 1000}px"
      >{#if tick.major}<span>{formatRulerTime(tick.time)}</span>{/if}</span
    >
  {/each}
  <span
    class="timeline-duration-mark"
    style:left="{originOffset + (duration * pixelsPerSecond) / 1000}px"
    aria-hidden="true"
  ></span>
</div>
