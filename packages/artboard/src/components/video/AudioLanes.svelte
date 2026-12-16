<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick } from 'svelte'
  import { AudioLines, Mic, Music, Plus, Repeat, Trash2 } from 'lucide'
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { t } from '../../i18n'
  import type { AudioClip, AudioDuck } from '../../types'
  import { DUCK_AMOUNT, DUCK_ATTACK, DUCK_RELEASE, duckOf, fitDuck } from '../../video/model'
  import { removeAudioClips, setAudioClip, setAudioClips } from '../../video/ops'
  import { snapBar, snapTime } from '../../video/retime'
  import { clipStack, type AudioLane } from '../../video/rows'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import ClipWave from './ClipWave.svelte'
  import LaneLabel from './LaneLabel.svelte'
  import SpeedField from './SpeedField.svelte'
  import { typedUnit } from '../ui/typed-unit'
  import { drag } from './drag'
  import { boxPick, clipWidth, EDGES_MIN, nearView, type View } from './lane-pick'
  import { timeline } from './state.svelte'
  import { editor } from '../../store/editorStore.svelte'
  import { waitingClips } from '../template-music-wait.svelte'

  /**
   * The audio rows (docs/spec/video.md, 3, Audio rows): Music, Sound effects and Voice,
   * each clip a block with its name and waveform; drag to move, an edge to trim (a looped
   * clip to lengthen), Delete removes; the selected clip's volume, speed, fades and loop (a
   * Music clip's ducking under the voice too) are in a small popover. `+` on a lane calls
   * `onAddClip`. With many clips (video.md, 3, Many clips) only those near the view are
   * drawn; Shift, Ctrl or ⌘+click and a box over empty lane space pick several, which move,
   * delete and take a volume together.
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
   * with sound and captions) while it has a state to join
   */
  const waiting = $derived(waitingClips(editor.doc, editor.past))

  const msOf = (dx: number) => (dx * 1000) / timeline.zoom
  /** every clip edge but those of `except`, the scene ends and the playhead */
  const snapping = (...except: string[]) => {
    const skip = new Set(except)
    return {
      on: timeline.snap,
      targets: [
        ...ends,
        timeline.playhead,
        ...lanes.flatMap((l) =>
          l.clips.filter((c) => !skip.has(c.id)).flatMap((c) => [c.start, c.start + c.duration]),
        ),
        ...timeline.beatSnaps(),
      ],
      tolerance: msOf(6),
    }
  }

  const adds = (e: PointerEvent) => e.shiftKey || e.ctrlKey || e.metaKey
  const allClips = () => lanes.flatMap((l) => l.clips)
  /** the earliest of the picked clips: the popover's after a box */
  const earliest = (ids: ReadonlySet<string>) =>
    allClips()
      .filter((c) => ids.has(c.id))
      .reduce<AudioClip | null>((a, c) => (a && a.start <= c.start ? a : c), null)?.id ?? null

  /**
   * a press on a clip: drag to move it, with the other picked clips when it is one of them
   * (the pressed one snaps, none goes before 0); a click picks it alone, or with Shift,
   * Ctrl or ⌘ adds it to the picked clips or takes it out
   */
  function onClipDown(e: PointerEvent, clip: AudioClip) {
    if (e.button !== 0) return
    const add = adds(e)
    const had = timeline.picked.has(clip.id)
    if (add && !had) timeline.pick([...timeline.picked, clip.id], clip.id)
    const several = timeline.picked.has(clip.id) && timeline.picked.size > 1
    const group = several ? allClips().filter((c) => timeline.picked.has(c.id)) : [clip]
    const ids = group.map((c) => c.id)
    const first = Math.min(...group.map((c) => c.start))
    const { start, duration } = clip
    drag(e, {
      move: (dx) => {
        if (several) timeline.pick(timeline.picked, clip.id)
        else timeline.clip = clip.id
        const at = Math.max(0, snapBar(start + msOf(dx), duration, snapping(...ids)))
        const by = Math.max(at - start, -first)
        setAudioClips(group.map((c) => [c.id, { start: c.start + by }]))
        return start + by
      },
      end: (moved) => {
        if (moved) return
        if (!add)
          timeline.clip = timeline.clip === clip.id && timeline.picked.size === 1 ? null : clip.id
        else if (had) {
          const rest = [...timeline.picked].filter((id) => id !== clip.id)
          timeline.pick(rest, timeline.clip === clip.id ? (rest.at(-1) ?? null) : timeline.clip)
        }
      },
    })
  }

  let wrap = $state<HTMLElement>()
  /** the box a drag over empty lane space draws, px in the lanes' box */
  let box = $state<{ left: number; top: number; width: number; height: number } | null>(null)
  /**
   * a press on empty lane space: a drag draws a box that picks the clips it touches on
   * the lanes it crosses (with Shift, Ctrl or ⌘, added to those picked); a click clears
   */
  function onTrackDown(e: PointerEvent) {
    if (e.button !== 0 || e.target !== e.currentTarget || !wrap) return
    const add = adds(e)
    const before = add ? [...timeline.picked] : []
    const { clientX: x0, clientY: y0 } = e
    const origin = wrap.getBoundingClientRect()
    const boxes = [...wrap.querySelectorAll<HTMLElement>('[data-audio-lane]')].map((node) => {
      const r = node.querySelector('.lane-track')!.getBoundingClientRect()
      const clips = lanes.find((l) => l.track === node.dataset.audioLane)?.clips ?? []
      return { clips, left: r.left, top: r.top, bottom: r.bottom }
    })
    drag(e, {
      edits: false,
      both: true,
      move: (_, ev) => {
        const { clientX: x1, clientY: y1 } = ev
        box = {
          left: Math.min(x0, x1) - origin.left,
          top: Math.min(y0, y1) - origin.top,
          width: Math.abs(x1 - x0),
          height: Math.abs(y1 - y0),
        }
        timeline.pick([...before, ...boxPick(boxes, { x0, x1, y0, y1 }, px)], null)
      },
      end: (moved) => {
        box = null
        if (!moved) {
          if (!add) timeline.clip = null
          return
        }
        const first = earliest(timeline.picked)
        timeline.pick(timeline.picked, first)
        // the popover's clip takes the keys, so Delete removes the picked clips
        void tick().then(() =>
          [...(wrap?.querySelectorAll<HTMLElement>('[data-clip]') ?? [])]
            .find((n) => n.dataset.clip === first)
            ?.focus({ preventScroll: true }),
        )
      },
    })
  }

  /** the tracks' visible range, kept as they scroll and resize (one read a frame) */
  let view = $state.raw<View | null | undefined>(undefined)
  function watchView(node: HTMLElement) {
    const scroller = node.closest<HTMLElement>('.artboard-scroll')
    if (!scroller) return void (view = null)
    let queued = false
    let alive = true
    const read = () => {
      queued = false
      if (alive) view = { left: scroller.scrollLeft, width: scroller.clientWidth }
    }
    const later = () => {
      if (queued) return
      queued = true
      requestAnimationFrame(read)
    }
    read()
    scroller.addEventListener('scroll', later, { passive: true })
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(later) : null
    watch?.observe(scroller)
    return () => {
      alive = false
      scroller.removeEventListener('scroll', later)
      watch?.disconnect()
    }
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
        // never before the source's own start, never past the clip's end; the offset is in
        // source time, which a changed speed plays `rate` times as fast
        const rate = clip.rate ?? 1
        const by = Math.min(duration - 100, Math.max(-offset / rate, Math.max(-start, at - start)))
        setAudioClip(clip.id, {
          start: start + by,
          offset: offset + by * rate,
          duration: duration - by,
        })
        return start + by
      },
    })
  }

  function onClipKey(e: KeyboardEvent, clip: AudioClip) {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      e.stopPropagation()
      removeAudioClips(timeline.picked.has(clip.id) ? timeline.picked : [clip.id])
      timeline.clip = null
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
  function setDuck(id: string, current: AudioDuck, key: keyof AudioDuck, value: string) {
    const n = Number(value)
    if (value.trim() === '' || !Number.isFinite(n)) return
    setAudioClip(id, { duck: fitDuck({ ...current, [key]: n }) })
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
  /** the duck's number fields: key, label, range, the unit inside (dB is no field unit: its
   *  label says it) */
  const DUCK_FIELDS = [
    { key: 'amount', label: 'Duck (dB)', range: DUCK_AMOUNT, unit: '' },
    { key: 'attack', label: 'Attack', range: DUCK_ATTACK, unit: 'ms' },
    { key: 'release', label: 'Release', range: DUCK_RELEASE, unit: 'ms' },
  ] as const
</script>

<div class="audio-lanes" bind:this={wrap} {@attach watchView}>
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
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="lane-track" onpointerdown={onTrackDown}>
        <!-- the longer clips first: a short clip that starts with a long one stays on top -->
        {#each clipStack(nearView(lane.clips, px, view, timeline.clip)) as { clip, overlaps } (clip.id)}
          {@const on = timeline.picked.has(clip.id)}
          {@const w = clipWidth(px, clip)}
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
            {#if w >= EDGES_MIN}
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
            {/if}
          </div>
          {#if timeline.clip === clip.id}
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
              {#if timeline.picked.size > 1}
                <span class="pop-label" data-clip-count>
                  {t('{count} clips selected', { count: timeline.picked.size })}
                </span>
              {/if}
              <label class="pop-field">
                <span class="pop-label">{t('Volume')}</span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={Math.round((clip.volume ?? 1) * 100)}
                  class="volume artboard-range"
                  aria-label={t('Volume')}
                  onchange={(e) => {
                    const volume = Number(e.currentTarget.value) / 100
                    setAudioClips([...timeline.picked].map((id) => [id, { volume }]))
                  }}
                />
              </label>
              <SpeedField
                rate={clip.rate ?? 1}
                onChange={(rate) => setAudioClip(clip.id, { rate: rate === 1 ? undefined : rate })}
              />
              <label class="pop-field">
                <span class="pop-label">{t('Fade in')}</span>
                <UnitBox unit="s">
                  {#snippet children(unitId)}
                    <input
                      type="text"
                      inputmode="decimal"
                      min="0"
                      step="0.1"
                      {@attach typedUnit('s')}
                      value={seconds(clip.fadeIn)}
                      class="fade artboard-number"
                      aria-describedby={unitId}
                      onchange={(e) =>
                        setAudioClip(clip.id, {
                          fadeIn: Math.max(0, Number(e.currentTarget.value) * 1000),
                        })}
                    />
                  {/snippet}
                </UnitBox>
              </label>
              <label class="pop-field">
                <span class="pop-label">{t('Fade out')}</span>
                <UnitBox unit="s">
                  {#snippet children(unitId)}
                    <input
                      type="text"
                      inputmode="decimal"
                      min="0"
                      step="0.1"
                      {@attach typedUnit('s')}
                      value={seconds(clip.fadeOut)}
                      class="fade artboard-number"
                      aria-describedby={unitId}
                      onchange={(e) =>
                        setAudioClip(clip.id, {
                          fadeOut: Math.max(0, Number(e.currentTarget.value) * 1000),
                        })}
                    />
                  {/snippet}
                </UnitBox>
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
                  removeAudioClips(timeline.picked)
                  timeline.clip = null
                }}
              >
                <Icon icon={Trash2} size={13} />
              </button>
              {#if clip.track === 'music'}
                {@const duck = duckOf(clip.duck)}
                <!-- ducking under the voice: a row of its own (video.md, 4, Ducking) -->
                <div class="pop-duck">
                  <label class="check pop-field">
                    <input
                      type="checkbox"
                      checked={clip.duck !== false}
                      data-clip-duck
                      onchange={(e) =>
                        setAudioClip(clip.id, {
                          duck: e.currentTarget.checked ? undefined : false,
                        })}
                    />
                    <span>{t('Duck under voice')}</span>
                  </label>
                  {#if duck}
                    {#each DUCK_FIELDS as f (f.key)}
                      <label class="pop-field">
                        <span class="pop-label">{t(f.label)}</span>
                        <UnitBox unit={f.unit}>
                          {#snippet children(unitId)}
                            <input
                              type="text"
                              inputmode="decimal"
                              {@attach typedUnit(f.unit)}
                              min={f.range[0]}
                              max={f.range[1]}
                              step={f.key === 'amount' ? 1 : 10}
                              value={duck[f.key]}
                              class="duck artboard-number"
                              aria-describedby={unitId}
                              {...{ [`data-clip-duck-${f.key}`]: '' }}
                              onchange={(e) => setDuck(clip.id, duck, f.key, e.currentTarget.value)}
                            />
                          {/snippet}
                        </UnitBox>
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
            style:width="{clipWidth(px, clip)}px"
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
  {#if box}
    <div
      class="lane-box"
      style:left="{box.left}px"
      style:top="{box.top}px"
      style:width="{box.width}px"
      style:height="{box.height}px"
      aria-hidden="true"
      data-lane-box
    ></div>
  {/if}
</div>

<style>
  .audio-lanes {
    position: relative;
  }

  /* the box a drag over empty lane space draws */
  .lane-box {
    pointer-events: none;
    position: absolute;
    z-index: 6;
    border: 1px solid var(--color-brand-500);
    background: color-mix(in srgb, var(--color-brand-500) 12%, transparent);
  }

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

  /* the number and its unit inside */
  .fade {
    width: 3.75rem;
  }

  .duck {
    width: 4.5rem;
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
  .pop .artboard-number {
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
