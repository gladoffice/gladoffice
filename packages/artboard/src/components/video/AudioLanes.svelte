<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { AudioLines, Mic, Music, Plus, Repeat, Trash2 } from 'lucide'
  import { t } from '../../i18n'
  import type { AudioClip } from '../../types'
  import { removeAudioClip, setAudioClip } from '../../video/ops'
  import { snapBar, snapTime } from '../../video/retime'
  import { clipStack, type AudioLane } from '../../video/rows'
  import Icon from '../ui/Icon.svelte'
  import ClipWave from './ClipWave.svelte'
  import { drag } from './drag'
  import { timeline } from './state.svelte'

  /**
   * The audio rows (docs/spec/video.md, 3, Audio rows): Music, Sound effects and Voice,
   * each clip a block with its name and waveform; drag to move, an edge to trim (a looped
   * clip to lengthen), Delete removes; the selected clip's volume, fades and loop are in a
   * small popover. `+` on a lane calls `onAddClip`.
   */
  let {
    lanes,
    px,
    label,
    ends,
    onAddClip,
  }: {
    lanes: AudioLane[]
    px: (ms: number) => number
    label: number
    /** times on the video's clock a clip snaps to (scene ends) */
    ends: number[]
    onAddClip: (track: AudioClip['track'], anchor?: HTMLElement) => void
  } = $props()

  const LANES = {
    music: { name: 'Music', icon: Music },
    sfx: { name: 'Sound effects', icon: AudioLines },
    voice: { name: 'Voice', icon: Mic },
  } as const
  const HEIGHT = 40

  const msOf = (dx: number) => (dx * 1000) / timeline.zoom
  /** every clip edge but those of `except`, the scene ends and the playhead */
  const snapping = (except: string) => ({
    on: timeline.snap,
    targets: [
      ...ends,
      timeline.playhead,
      ...lanes.flatMap((l) =>
        l.clips.filter((c) => c.id !== except).flatMap((c) => [c.start, c.start + c.duration]),
      ),
    ],
    tolerance: msOf(6),
  })

  function onClipDown(e: PointerEvent, clip: AudioClip) {
    if (e.button !== 0) return
    const { start, duration } = clip
    drag(e, {
      move: (dx) => {
        timeline.clip = clip.id
        const at = Math.max(0, snapBar(start + msOf(dx), duration, snapping(clip.id)))
        setAudioClip(clip.id, { start: at })
        return at
      },
      end: (moved) => {
        if (!moved) timeline.clip = timeline.clip === clip.id ? null : clip.id
      },
    })
  }

  /** trim: the start edge moves the clip's start and offset together; the end edge its duration */
  function onTrimDown(e: PointerEvent, clip: AudioClip, side: 'start' | 'end') {
    e.stopPropagation()
    if (e.button !== 0) return
    const { start, duration } = clip
    const offset = clip.offset ?? 0
    drag(e, {
      move: (dx) => {
        timeline.clip = clip.id
        if (side === 'end') {
          const end = snapTime(start + duration + msOf(dx), snapping(clip.id))
          setAudioClip(clip.id, { duration: Math.max(100, end - start) })
          return start + Math.max(100, end - start)
        }
        const at = snapTime(start + msOf(dx), snapping(clip.id))
        // never before the source's own start, never past the clip's end
        const by = Math.min(duration - 100, Math.max(-offset, Math.max(-start, at - start)))
        setAudioClip(clip.id, { start: start + by, offset: offset + by, duration: duration - by })
        return start + by
      },
    })
  }

  function onClipKey(e: KeyboardEvent, clip: AudioClip) {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      e.stopPropagation()
      timeline.clip = null
      removeAudioClip(clip.id)
      return
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      timeline.clip = timeline.clip === clip.id ? null : clip.id
      return
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    e.stopPropagation()
    const by = (e.shiftKey ? 1000 : 100) * (e.key === 'ArrowLeft' ? -1 : 1)
    if (e.altKey) setAudioClip(clip.id, { duration: Math.max(100, clip.duration + by) })
    else setAudioClip(clip.id, { start: Math.max(0, clip.start + by) })
  }

  const seconds = (ms: number | undefined) => Math.round((ms ?? 0) / 100) / 10
</script>

{#each lanes as lane (lane.track)}
  {@const meta = LANES[lane.track]}
  <div class="flex" style:height="{HEIGHT}px" data-audio-lane={lane.track}>
    <div
      class="sticky left-0 z-[3] flex shrink-0 items-center gap-1.5 border-r border-b border-ink-100 bg-surface px-2 text-xs text-ink-600"
      style:width="{label}px"
    >
      <Icon icon={meta.icon} size={13} class="shrink-0 opacity-70" />
      <span class="flex-1 truncate">{t(meta.name)}</span>
      <button
        type="button"
        class="flex h-6 w-6 items-center justify-center rounded text-ink-500 hover:bg-ink-50 hover:text-ink-800"
        title={t('Add to {lane}', { lane: t(meta.name) })}
        aria-label={t('Add to {lane}', { lane: t(meta.name) })}
        data-add-clip={lane.track}
        onclick={(e) => onAddClip(lane.track, e.currentTarget)}
      >
        <Icon icon={Plus} size={13} />
      </button>
    </div>
    <div class="relative flex-1 border-b border-ink-100">
      <!-- the longer clips first: a short clip that starts with a long one stays on top -->
      {#each clipStack(lane.clips) as { clip, overlaps } (clip.id)}
        {@const on = timeline.clip === clip.id}
        {@const w = Math.max(6, px(clip.duration))}
        <div
          class="clip absolute top-1 bottom-1 overflow-hidden rounded {on ? 'on' : ''}"
          class:overlaps
          data-clip-overlaps={overlaps || undefined}
          style:left="{px(clip.start)}px"
          style:width="{w}px"
          role="button"
          tabindex="0"
          aria-pressed={on}
          aria-label={t('{name} from {start} s for {length} s', {
            name: clip.name,
            start: seconds(clip.start),
            length: seconds(clip.duration),
          })}
          data-clip={clip.id}
          data-clip-start={clip.start}
          onpointerdown={(e) => onClipDown(e, clip)}
          onkeydown={(e) => onClipKey(e, clip)}
        >
          <div class="absolute inset-0 flex items-center">
            <ClipWave {clip} width={w} height={HEIGHT - 10} />
          </div>
          <span
            class="pointer-events-none absolute top-0.5 left-1.5 flex max-w-[calc(100%-12px)] items-center gap-1 truncate rounded-sm bg-surface/90 px-1 text-[10px] font-medium text-ink-700"
          >
            {#if clip.loop}<Icon icon={Repeat} size={10} />{/if}{clip.name}
          </span>
          <div
            class="edge absolute top-0 bottom-0 left-0"
            aria-hidden="true"
            data-clip-trim="start"
            onpointerdown={(e) => onTrimDown(e, clip, 'start')}
          ></div>
          <div
            class="edge absolute top-0 right-0 bottom-0"
            aria-hidden="true"
            data-clip-trim="end"
            onpointerdown={(e) => onTrimDown(e, clip, 'end')}
          ></div>
        </div>
        {#if on}
          <div
            class="pop absolute z-[5] flex items-center gap-2 rounded-lg border border-ink-200 bg-surface px-2 py-1.5 text-xs text-ink-700 shadow-lg"
            style:left="{px(clip.start)}px"
            style:bottom="{HEIGHT - 2}px"
            role="group"
            aria-label={t('Clip settings')}
            data-clip-popover
          >
            <label class="flex items-center gap-1">
              <span class="text-ink-500">{t('Volume')}</span>
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round((clip.volume ?? 1) * 100)}
                class="w-20"
                aria-label={t('Volume')}
                onchange={(e) =>
                  setAudioClip(clip.id, { volume: Number(e.currentTarget.value) / 100 })}
              />
            </label>
            <label class="flex items-center gap-1">
              <span class="text-ink-500">{t('Fade in (s)')}</span>
              <input
                type="number"
                min="0"
                step="0.1"
                value={seconds(clip.fadeIn)}
                class="w-12 rounded border border-ink-200 bg-surface px-1"
                onchange={(e) =>
                  setAudioClip(clip.id, {
                    fadeIn: Math.max(0, Number(e.currentTarget.value) * 1000),
                  })}
              />
            </label>
            <label class="flex items-center gap-1">
              <span class="text-ink-500">{t('Fade out (s)')}</span>
              <input
                type="number"
                min="0"
                step="0.1"
                value={seconds(clip.fadeOut)}
                class="w-12 rounded border border-ink-200 bg-surface px-1"
                onchange={(e) =>
                  setAudioClip(clip.id, {
                    fadeOut: Math.max(0, Number(e.currentTarget.value) * 1000),
                  })}
              />
            </label>
            <label class="check flex items-center gap-1">
              <input
                type="checkbox"
                checked={!!clip.loop}
                onchange={(e) => setAudioClip(clip.id, { loop: e.currentTarget.checked })}
              />
              <span>{t('Loop')}</span>
            </label>
            <button
              type="button"
              class="flex h-6 w-6 items-center justify-center rounded text-ink-500 hover:bg-ink-50 hover:text-danger"
              title={t('Delete')}
              aria-label={t('Delete')}
              data-clip-delete
              onclick={() => {
                timeline.clip = null
                removeAudioClip(clip.id)
              }}
            >
              <Icon icon={Trash2} size={13} />
            </button>
          </div>
        {/if}
      {/each}
    </div>
  </div>
{/each}

<style>
  .clip {
    cursor: pointer;
    touch-action: none;
    background: color-mix(in srgb, var(--color-brand-500) 14%, var(--color-surface));
    border: 1px solid color-mix(in srgb, var(--color-brand-500) 40%, transparent);
  }
  /* a clip over or under another: a solid edge in the surface colour keeps them apart */
  .clip.overlaps {
    border-color: var(--color-brand-500);
    box-shadow: 0 0 0 1px var(--color-surface);
  }
  .clip.on {
    border-color: var(--color-brand-500);
    box-shadow: 0 0 0 1px var(--color-brand-500);
  }
  .clip:focus-visible {
    outline: 2px solid var(--color-brand-500);
    outline-offset: 1px;
  }
  .edge {
    cursor: ew-resize;
    touch-action: none;
    width: 10px;
  }
  .edge:hover {
    background: color-mix(in srgb, var(--color-brand-500) 45%, transparent);
  }
  /* the popover's controls: fields 28 px, the slider 24 px, a checkbox's row 28 px */
  .pop input[type='number'] {
    height: 28px;
  }
  .pop input[type='range'] {
    height: 24px;
  }
  .pop .check {
    min-height: 28px;
  }
  .pop button,
  .pop input[type='checkbox'],
  .pop input[type='range'] {
    cursor: pointer;
  }
</style>
