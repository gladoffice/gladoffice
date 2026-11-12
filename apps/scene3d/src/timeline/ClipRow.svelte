<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Play, Repeat } from '../vendor/lucide/icons'
  import { ANIM_LIMITS, type ClipInfo } from '@gladoffice/scene3d-core/anim'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import type { TimelineState } from './model.svelte'

  /**
   * A model clip's row: its play toggle, loop and speed, and its bar in the clip's own
   * time (at its speed) with the trim handles. A handle drag is one undo step.
   */
  let { timeline, clip, part }: { timeline: TimelineState; clip: ClipInfo; part: 'head' | 'lane' } =
    $props()
  const s = $derived(timeline)
  const t = $derived(s.strings)

  /** the trim while a handle is dragged */
  let preview = $state<{ start: number; end: number } | null>(null)
  const start = $derived(preview?.start ?? clip.start)
  const end = $derived(preview?.end ?? clip.end)
  /** clip seconds to lane pixels */
  const px = (seconds: number) => (seconds / clip.speed) * s.zoom
  const round = (v: number) => Math.round(v * 1e4) / 1e4

  function trimmed(which: 'start' | 'end', value: number) {
    const min = which === 'start' ? 0 : start + 1e-3
    const max = which === 'start' ? end - 1e-3 : clip.duration
    return round(Math.min(Math.max(value, min), max))
  }

  function drag(event: PointerEvent, which: 'start' | 'end') {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const x0 = event.clientX
    const from = which === 'start' ? clip.start : clip.end
    preview = { start: clip.start, end: clip.end }
    const move = (e: PointerEvent) => {
      const value = trimmed(which, from + ((e.clientX - x0) * clip.speed) / s.zoom)
      preview = { start: clip.start, end: clip.end, [which]: value }
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      const value = preview?.[which]
      preview = null
      if (value !== undefined && Math.abs(value - from) > 1e-4)
        void s.setClip(clip.id, { [which]: value })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  /** arrows move a handle by one frame of the timeline */
  function key(event: KeyboardEvent, which: 'start' | 'end') {
    const step = clip.speed / s.fps
    const by = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
    if (!by) return
    event.preventDefault()
    event.stopPropagation()
    const value = trimmed(which, (which === 'start' ? clip.start : clip.end) + by)
    void s.setClip(clip.id, { [which]: value })
  }
</script>

{#if part === 'head'}
  <span class="tl-clip-name" title={clip.name}>{clip.name}</span>
  <button
    type="button"
    class="tl-mini"
    aria-label={t.tlClipPlay}
    title={t.tlClipPlay}
    aria-pressed={clip.playing}
    data-testid="tl-clip-play"
    onclick={() => void s.setClip(clip.id, { playing: !clip.playing })}
    ><Icon icon={Play} size={12} /></button
  >
  <button
    type="button"
    class="tl-mini"
    aria-label={t.tlClipLoop}
    title={t.tlClipLoop}
    aria-pressed={clip.loop}
    data-testid="tl-clip-loop"
    onclick={() => void s.setClip(clip.id, { loop: !clip.loop })}
    ><Icon icon={Repeat} size={12} /></button
  >
  <input
    class="tl-speed"
    type="number"
    min={ANIM_LIMITS.minSpeed}
    max={ANIM_LIMITS.maxSpeed}
    step="0.05"
    value={clip.speed}
    aria-label={t.tlClipSpeed}
    title={t.tlClipSpeed}
    data-testid="tl-clip-speed"
    onchange={(e) => {
      const speed = Number(e.currentTarget.value)
      if (speed >= ANIM_LIMITS.minSpeed && speed <= ANIM_LIMITS.maxSpeed)
        void s.setClip(clip.id, { speed })
      else e.currentTarget.value = String(clip.speed)
    }}
  />
{:else}
  <div class="tl-clip" class:tl-off={!clip.playing} style:width="{px(clip.duration)}px">
    <div class="tl-trim" style:left="{px(start)}px" style:width="{px(end - start)}px"></div>
    <div
      class="tl-handle"
      role="slider"
      tabindex="0"
      aria-label={t.tlClipStart}
      title={t.tlClipStart}
      aria-valuemin={0}
      aria-valuemax={clip.duration}
      aria-valuenow={start}
      data-testid="tl-trim-start"
      style:left="{px(start)}px"
      onpointerdown={(e) => drag(e, 'start')}
      onkeydown={(e) => key(e, 'start')}
    ></div>
    <div
      class="tl-handle tl-end"
      role="slider"
      tabindex="0"
      aria-label={t.tlClipEnd}
      title={t.tlClipEnd}
      aria-valuemin={0}
      aria-valuemax={clip.duration}
      aria-valuenow={end}
      data-testid="tl-trim-end"
      style:left="{px(end)}px"
      onpointerdown={(e) => drag(e, 'end')}
      onkeydown={(e) => key(e, 'end')}
    ></div>
  </div>
{/if}

<style>
  .tl-clip-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-secondary);
  }
  .tl-mini {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
    cursor: pointer;
  }
  .tl-mini:hover {
    background: var(--bg-hover);
  }
  .tl-mini[aria-pressed='true'] {
    border-color: var(--tl-accent);
    color: var(--tl-accent);
  }
  .tl-speed {
    width: 48px;
    padding: 0 2px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: var(--text-xs);
  }
  .tl-clip {
    position: absolute;
    top: 6px;
    bottom: 6px;
    left: 0;
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
    border: 1px dashed var(--border);
  }
  .tl-trim {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: var(--radius-sm);
    background: var(--bg-hover-strong);
  }
  .tl-off .tl-trim {
    opacity: 0.4;
  }
  .tl-handle {
    position: absolute;
    top: -4px;
    bottom: -4px;
    width: 8px;
    margin-left: -4px;
    border-radius: var(--radius-sm);
    background: var(--tl-accent);
    cursor: ew-resize;
    touch-action: none;
  }
  .tl-handle:focus-visible {
    outline: 2px solid var(--text);
    outline-offset: 1px;
  }
</style>
