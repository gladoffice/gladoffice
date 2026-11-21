<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { AudioLines, Mic, Music, Plus, Repeat, Trash2 } from 'lucide'
  import { t } from '../../i18n'
  import type { AudioClip } from '../../types'
  import { DUCK_AMOUNT, DUCK_ATTACK, DUCK_RELEASE, fitDuck } from '../../video/model'
  import { removeAudioClip, setAudioClip } from '../../video/ops'
  import { snapBar, snapTime } from '../../video/retime'
  import { clipStack, type AudioLane } from '../../video/rows'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import ClipWave from './ClipWave.svelte'
  import LaneLabel from './LaneLabel.svelte'
  import SpeedField from './SpeedField.svelte'
  import { drag } from './drag'
  import { timeline } from './state.svelte'
  import { editor } from '../../store/editorStore.svelte'
  import { templateMusicWait } from '../template-music-wait.svelte'

  /**
   * The audio rows (docs/spec/video.md, 3, Audio rows): Music, Sound effects and Voice,
   * each clip a block with its name and waveform; drag to move, an edge to trim (a looped
   * clip to lengthen), Delete removes; the selected clip's volume, speed, fades and loop (a
   * Music clip's ducking under the voice too) are in a small popover. `+` on a lane calls
   * `onAddClip`.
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

  /**
   * a template's music still on its way, shown loading at its place (video.md, 1, Templates
   * with sound and captions) while the state that applied the template is in the history
   */
  const waiting = $derived.by(() => {
    const wait = templateMusicWait.current
    if (!wait || (editor.doc !== wait.base && !editor.past.includes(wait.base))) return []
    const have = new Set((editor.doc.audio ?? []).map((c) => c.id))
    return wait.clips.filter((c) => !have.has(c.id))
  })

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
      ...timeline.beatSnaps(),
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

  /** a Music clip's duck with one field changed, fitted to its range (video.md, 4, Ducking) */
  function setDuck(clip: AudioClip, key: 'amount' | 'attack' | 'release', value: string) {
    const n = Number(value)
    if (!clip.duck || value.trim() === '' || !Number.isFinite(n)) return
    setAudioClip(clip.id, { duck: fitDuck({ ...clip.duck, [key]: n }) })
  }
  /**
   * the popover opens below its clip when the tracks above it have no room for it (a phone's
   * short sheet): measured whenever its size changes
   */
  let below = $state(false)
  function placePop(node: HTMLElement) {
    const fit = () => {
      const scroller = node.closest('.artboard-scroll')
      const clip = node.previousElementSibling
      if (!scroller || !clip) return
      const room = clip.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      below = node.offsetHeight > room
    }
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null
    watch?.observe(node)
    return { destroy: () => watch?.disconnect() }
  }
  /** the duck's number fields: key, label, range */
  const DUCK_FIELDS = [
    { key: 'amount', label: 'Duck (dB)', range: DUCK_AMOUNT },
    { key: 'attack', label: 'Attack (ms)', range: DUCK_ATTACK },
    { key: 'release', label: 'Release (ms)', range: DUCK_RELEASE },
  ] as const
</script>

{#each lanes as lane (lane.track)}
  {@const meta = LANES[lane.track]}
  <div class="lane" style:height="{HEIGHT}px" data-audio-lane={lane.track}>
    <LaneLabel icon={meta.icon} name={t(meta.name)} width={label}>
      <button
        type="button"
        class="lane-add"
        title={t('Add to {lane}', { lane: t(meta.name) })}
        aria-label={t('Add to {lane}', { lane: t(meta.name) })}
        data-add-clip={lane.track}
        aria-haspopup="menu"
        data-command="timeline.add-clip.{lane.track}"
        onclick={(e) => onAddClip(lane.track, e.currentTarget)}
      >
        <Icon icon={Plus} size={13} />
      </button>
    </LaneLabel>
    <div class="lane-track">
      <!-- the longer clips first: a short clip that starts with a long one stays on top -->
      {#each clipStack(lane.clips) as { clip, overlaps } (clip.id)}
        {@const on = timeline.clip === clip.id}
        {@const w = Math.max(6, px(clip.duration))}
        <div
          class="clip"
          class:on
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
          <div class="wave">
            <ClipWave {clip} width={w} height={HEIGHT - 10} />
          </div>
          <span class="clip-name">
            {#if clip.loop}<Icon icon={Repeat} size={10} />{/if}{clip.name}
          </span>
          <div
            class="edge start"
            aria-hidden="true"
            data-clip-trim="start"
            onpointerdown={(e) => onTrimDown(e, clip, 'start')}
          ></div>
          <div
            class="edge end"
            aria-hidden="true"
            data-clip-trim="end"
            onpointerdown={(e) => onTrimDown(e, clip, 'end')}
          ></div>
        </div>
        {#if on}
          <div
            class="pop"
            style:left="max(0px, min({px(clip.start)}px, 100% - min(34rem, 100%, 100vw - 12rem)))"
            style:bottom={below ? undefined : `${HEIGHT - 2}px`}
            style:top={below ? `${HEIGHT - 2}px` : undefined}
            use:placePop
            role="group"
            aria-label={t('Clip settings')}
            data-clip-popover
          >
            <label class="pop-field">
              <span class="pop-label">{t('Volume')}</span>
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round((clip.volume ?? 1) * 100)}
                class="volume artboard-range"
                aria-label={t('Volume')}
                onchange={(e) =>
                  setAudioClip(clip.id, { volume: Number(e.currentTarget.value) / 100 })}
              />
            </label>
            <SpeedField
              rate={clip.rate ?? 1}
              onChange={(rate) => setAudioClip(clip.id, { rate: rate === 1 ? undefined : rate })}
            />
            <label class="pop-field">
              <span class="pop-label">{t('Fade in (s)')}</span>
              <input
                type="number"
                min="0"
                step="0.1"
                value={seconds(clip.fadeIn)}
                class="fade artboard-number"
                onchange={(e) =>
                  setAudioClip(clip.id, {
                    fadeIn: Math.max(0, Number(e.currentTarget.value) * 1000),
                  })}
              />
            </label>
            <label class="pop-field">
              <span class="pop-label">{t('Fade out (s)')}</span>
              <input
                type="number"
                min="0"
                step="0.1"
                value={seconds(clip.fadeOut)}
                class="fade artboard-number"
                onchange={(e) =>
                  setAudioClip(clip.id, {
                    fadeOut: Math.max(0, Number(e.currentTarget.value) * 1000),
                  })}
              />
            </label>
            <label class="check pop-field">
              <input
                type="checkbox"
                checked={!!clip.loop}
                onchange={(e) => setAudioClip(clip.id, { loop: e.currentTarget.checked })}
              />
              <span>{t('Loop')}</span>
            </label>
            <button
              type="button"
              class="clip-delete"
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
            {#if clip.track === 'music'}
              <!-- ducking under the voice: a row of its own (video.md, 4, Ducking) -->
              <div class="pop-duck">
                <label class="check pop-field">
                  <input
                    type="checkbox"
                    checked={!!clip.duck}
                    data-clip-duck
                    onchange={(e) =>
                      setAudioClip(clip.id, {
                        duck: e.currentTarget.checked ? fitDuck({}) : undefined,
                      })}
                  />
                  <span>{t('Duck under voice')}</span>
                </label>
                {#if clip.duck}
                  {#each DUCK_FIELDS as f (f.key)}
                    <label class="pop-field">
                      <span class="pop-label">{t(f.label)}</span>
                      <input
                        type="number"
                        min={f.range[0]}
                        max={f.range[1]}
                        step={f.key === 'amount' ? 1 : 10}
                        value={clip.duck[f.key]}
                        class="duck artboard-number"
                        {...{ [`data-clip-duck-${f.key}`]: '' }}
                        onchange={(e) => setDuck(clip, f.key, e.currentTarget.value)}
                      />
                    </label>
                  {/each}
                {/if}
              </div>
            {/if}
          </div>
        {/if}
      {/each}
      {#each waiting.filter((c) => c.track === lane.track) as clip (clip.id)}
        <div
          class="clip loading"
          style:left="{px(clip.start)}px"
          style:width="{Math.max(6, px(clip.duration))}px"
          role="status"
          aria-busy="true"
          aria-label={t('{name} from {start} s for {length} s', {
            name: clip.name,
            start: seconds(clip.start),
            length: seconds(clip.duration),
          })}
          data-clip-loading={clip.id}
        >
          <span class="clip-name">{clip.name}</span>
          <span class="spin" aria-hidden="true"></span>
        </div>
      {/each}
    </div>
  </div>
{/each}

<style>
  .lane {
    display: flex;
  }

  .lane-add {
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.25rem;
    color: var(--color-ink-500);
  }

  @media (hover: hover) {
    .lane-add:hover {
      color: var(--color-ink-800);
      background-color: var(--color-ink-50);
    }
  }

  .lane-track {
    position: relative;
    flex: 1;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
  }

  .clip {
    position: absolute;
    top: 0.25rem;
    bottom: 0.25rem;
    overflow: hidden;
    border-radius: 0.25rem;
    cursor: pointer;
    touch-action: none;
    background: color-mix(in srgb, var(--color-brand-500) 14%, var(--color-surface));
    border: 1px solid color-mix(in srgb, var(--color-brand-500) 40%, transparent);
  }

  .wave {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
  }

  .clip-name {
    pointer-events: none;
    position: absolute;
    top: 0.125rem;
    left: 0.375rem;
    display: flex;
    max-width: calc(100% - 12px);
    align-items: center;
    gap: 0.25rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    border-radius: 0.25rem;
    background-color: color-mix(in oklab, var(--color-surface) 90%, transparent);
    padding-inline: 0.25rem;
    font-size: 10px;
    font-weight: 500;
    color: var(--color-ink-700);
  }

  .start {
    left: 0;
  }

  .end {
    right: 0;
  }

  /* up to 34rem, within the lane and the window beside the lane labels; the fields wrap */
  .pop {
    position: absolute;
    z-index: 5;
    display: flex;
    width: min(34rem, 100%, 100vw - 12rem);
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
  }

  .pop-field {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .pop-label {
    color: var(--color-ink-500);
    white-space: nowrap;
  }

  .pop-duck {
    display: flex;
    flex-basis: 100%;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .volume {
    width: 5rem;
  }

  .fade {
    width: 3rem;
  }

  .duck {
    width: 3.5rem;
  }

  .clip-delete {
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.25rem;
    color: var(--color-ink-500);
  }

  @media (hover: hover) {
    .clip-delete:hover {
      color: var(--color-danger);
      background-color: var(--color-ink-50);
    }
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
  /* a template's music on its way: the same block, dimmed and pulsing, with a spinner */
  .clip.loading {
    cursor: progress;
    opacity: 0.6;
    animation: ab-pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
  }
  .spin {
    position: absolute;
    top: 50%;
    right: 0.375rem;
    width: 12px;
    height: 12px;
    margin-top: -6px;
    border-radius: calc(infinity * 1px);
    border: 2px solid color-mix(in srgb, var(--color-brand-500) 30%, transparent);
    border-top-color: var(--color-brand-500);
    animation: ab-spin 1s linear infinite;
  }
  .edge {
    position: absolute;
    top: 0;
    bottom: 0;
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
