<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick, untrack } from 'svelte'
  import {
    ChevronDown,
    ChevronUp,
    Magnet,
    Pause,
    Play,
    Scissors,
    SkipBack,
    ZoomIn,
    ZoomOut,
    type IconNode,
  } from 'lucide'
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import type { AudioClip } from '../../types'
  import { SCENE_MAX, SCENE_MIN, TIME_MIN, sceneLength, videoLength } from '../../video/model'
  import { addAudioClip, setSceneLength, splitMedia } from '../../video/ops'
  import { CLIP_REFUSALS, clipFromAudio } from '../../video/clips'
  import { toast } from '../overlays.svelte'
  import { placeMedia } from '../../video/media-clip'
  import { audioLanes, sceneBlocks, sceneRows } from '../../video/rows'
  import NumberField from '../ui/NumberField.svelte'
  import Icon from '../ui/Icon.svelte'
  import Splitter from '../panels/Splitter.svelte'
  import { shownSize } from '../panels/paneSize'
  import AudioLanes from './AudioLanes.svelte'
  import CaptionRow from './CaptionRow.svelte'
  import ElementRows from './ElementRows.svelte'
  import SceneStrip from './SceneStrip.svelte'
  import { addClipMenu } from './addClip'
  import { drag } from './drag'
  import { clock, rulerLabel, timeline, TIMELINE, timelineRoom } from './state.svelte'

  /**
   * The timeline under the canvas of a video document (docs/spec/video.md, 3): the
   * transport bar, the ruler and its playhead, the scene strip, the selected scene's element
   * rows and the audio rows. It folds to its transport bar; its height is dragged on its
   * top edge and kept (Splitter, per document kind).
   */
  let {
    canvasHeight = 0,
    phone = false,
    onAddClip = addClipMenu,
  }: {
    /** the canvas's height, px: the panel takes no more than leaves it VIDEO_CANVAS_MIN */
    canvasHeight?: number
    /** the editor's phone layout: the tracks open as a sheet over the canvas (video.md, 3) */
    phone?: boolean
    /** `+` on an audio lane (the lanes' pickers come later; for now an upload) */
    onAddClip?: (track: AudioClip['track'], anchor?: HTMLElement) => void
  } = $props()

  /** the sticky column of names, px */
  const LABEL = 168
  const RULER = 22
  const STRIP = 48

  const blocks = $derived(sceneBlocks(editor.doc))
  const length = $derived(blocks.reduce((n, b) => Math.max(n, b.start + b.length), 0))
  const current = $derived(blocks.find((b) => b.index === editor.pageIndex))
  const offset = $derived(current?.start ?? 0)
  const scene = $derived(sceneLength(editor.page))
  const rows = $derived(sceneRows(editor.page, scene))
  const lanes = $derived(audioLanes(editor.doc))
  const ends = $derived(blocks.map((b) => b.start + b.length))

  $effect(() => {
    timeline.length = length
  })

  const px = (ms: number) => (ms * timeline.zoom) / 1000
  const clipEnd = $derived(
    lanes.reduce((n, l) => l.clips.reduce((m, c) => Math.max(m, c.start + c.duration), n), 0),
  )
  const cueEnd = $derived(editor.doc.captions?.cues.at(-1)?.end ?? 0)
  const width = $derived(px(Math.max(length, clipEnd, cueEnd)) + 240)

  // ── the ruler: a labelled tick every `major` ms (at least 64 px apart), minor ones between
  const STEPS = [100, 200, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000]
  const major = $derived(STEPS.find((s) => px(s) >= 64) ?? 600_000)
  const minor = $derived(major / (major >= 1000 && major % 5000 === 0 ? 5 : 2))
  const ticks = $derived.by(() => {
    const out: { at: number; major: boolean }[] = []
    const total = Math.max(length, clipEnd) + (240 * 1000) / timeline.zoom
    for (let at = 0; at <= total && out.length < 4000; at += minor)
      out.push({ at, major: Math.abs(at / major - Math.round(at / major)) < 1e-6 })
    return out
  })
  const tickLabel = (ms: number) => rulerLabel(ms, major)

  let scroller = $state<HTMLElement>()

  /** ms on the video's clock under the pointer */
  const timeAt = (clientX: number) => {
    const box = scroller!.getBoundingClientRect()
    return ((clientX - box.left + scroller!.scrollLeft - LABEL) * 1000) / timeline.zoom
  }

  /** a press moves the playhead and focuses the ruler (drag.ts), which then takes the keys */
  function onRulerDown(e: PointerEvent) {
    if (e.button !== 0) return
    timeline.seek(timeAt(e.clientX))
    drag(e, {
      edits: false,
      threshold: 0,
      move: (_, ev) => {
        timeline.seek(timeAt(ev.clientX))
        return timeline.playhead
      },
    })
  }
  /** arrows move the playhead 100 ms (Shift: 1 s); Home and End are the panel's */
  function onRulerKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    e.stopPropagation()
    const by = (e.shiftKey ? 1000 : 100) * (e.key === 'ArrowLeft' ? -1 : 1)
    timeline.seek(timeline.playhead + by)
  }

  // ── zoom: Ctrl/⌘+wheel about the pointer, or the buttons about the playhead
  async function zoomTo(z: number, clientX?: number) {
    if (!scroller) return timeline.setZoom(z)
    const box = scroller.getBoundingClientRect()
    const x = clientX ?? box.left + LABEL + px(timeline.playhead) - scroller.scrollLeft
    const at = timeAt(x)
    timeline.setZoom(z)
    await tick()
    scroller.scrollLeft = Math.max(0, px(at) + LABEL - (x - box.left))
  }
  /** the Add scene button's room after the last scene, px */
  const ADD_ROOM = 48
  /** Fit timeline (docs/spec/video.md, 3): the whole video and Add scene in the tracks' width */
  async function fitTimeline() {
    if (!scroller) return
    const room = scroller.clientWidth - LABEL - ADD_ROOM
    if (room > 0 && length > 0) timeline.setZoom((room * 1000) / length)
    await tick()
    if (scroller) scroller.scrollLeft = 0
  }
  /** a scene added past the window fits the timeline once */
  let scenes = editor.doc.pages.length
  $effect(() => {
    const count = editor.doc.pages.length
    const end = length
    untrack(() => {
      const added = count > scenes
      scenes = count
      if (added && scroller && LABEL + px(end) + ADD_ROOM > scroller.clientWidth) void fitTimeline()
    })
  })
  function onWheel(e: WheelEvent) {
    if (!(e.ctrlKey || e.metaKey)) return
    e.preventDefault()
    void zoomTo(timeline.zoom * Math.exp(-e.deltaY * 0.002), e.clientX)
  }

  // ── the playhead follows the scenes: the canvas shows the scene under it
  $effect(() => {
    if (!timeline.previewing) return
    const at = timeline.playhead
    untrack(() => {
      const block = [...blocks].reverse().find((b) => b.start <= at) ?? blocks[0]
      if (block && block.index !== editor.pageIndex) editor.setPageIndex(block.index)
    })
  })
  // ...and stays in view while it plays
  $effect(() => {
    const x = px(timeline.playhead)
    if (!timeline.playing || !scroller) return
    untrack(() => {
      const view = scroller!.clientWidth - LABEL
      const left = scroller!.scrollLeft
      if (x < left || x > left + view - 24) scroller!.scrollLeft = Math.max(0, x - 24)
    })
  })
  // any edit returns to the editing canvas
  $effect(() => {
    void editor.doc
    untrack(() => timeline.stopPreview())
  })
  // a clip deleted or undone away is not selected
  $effect(() => {
    if (timeline.clip && !editor.doc.audio?.some((c) => c.id === timeline.clip))
      timeline.clip = null
  })

  const typing = (target: EventTarget | null) => {
    const el = target as HTMLElement | null
    return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
  }
  const toggle = () => (timeline.playing ? timeline.pause() : timeline.play())
  /** Space on a button, or on a block or edge reached with the keyboard, is its own; a block
   *  focused by a press (drag.ts) leaves Space to Play */
  const activates = (target: EventTarget | null) => {
    const el = target as Element | null
    if (el?.closest?.('button')) return true
    if (!el?.closest?.('[role="button"],[role="slider"]')) return false
    try {
      return el.matches(':focus-visible')
    } catch {
      return true
    }
  }

  // a video or audio element added to the scene takes its time from the playhead (video.md, 11)
  $effect(() => {
    editor.placeAdded = (page, added, d) => {
      const block = sceneBlocks(d).find((b) => b.page.id === page.id)
      const local = block ? timeline.playhead - block.start : 0
      placeMedia(page, added, {
        playhead: local >= 0 && block && local < block.length ? local : 0,
        total: videoLength(d),
      })
    }
    return () => {
      editor.placeAdded = null
    }
  })

  // an audio file added another way becomes a Music clip at the playhead (video.md, 3)
  $effect(() => {
    editor.soundToLane = (media) => {
      if (media.kind !== 'audio') return false
      const made = clipFromAudio(editor.doc, {
        lane: 'music',
        name: media.name || t('Audio'),
        src: media.src,
        seconds: (media.duration ?? 0) / 1000,
        at: Math.round(timeline.playhead),
        end: length,
      })
      const reason = !made.ok ? made.reason : addAudioClip(made.clip) ? null : 'too-many'
      if (reason) toast(t(CLIP_REFUSALS[reason]))
      return true
    }
    return () => {
      editor.soundToLane = null
    }
  })

  /** the one selected video or audio element's row, which Split cuts */
  const clipRow = $derived.by(() => {
    const [id, more] = editor.selection
    return id && !more ? rows.find((r) => r.id === id && r.el.type === 'media') : undefined
  })
  const canSplit = $derived.by(() => {
    const at = timeline.playhead - offset
    return !!clipRow && at - clipRow.start >= TIME_MIN && clipRow.end - at >= TIME_MIN
  })

  /** S: split the selected video or audio element at the playhead (video.md, 11) */
  function splitSelected(): boolean {
    const [id, more] = editor.selection
    if (!id || more || findElement(editor.page, id)?.type !== 'media') return false
    return splitMedia(id, timeline.playhead - offset) !== null
  }

  // Space plays and pauses (never while a text caret is in the canvas); Esc leaves the preview
  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || typing(e.target) || editor.editingTextId) return
      if (e.code === 'Space' && !e.repeat && !activates(e.target)) {
        e.preventDefault()
        e.stopPropagation()
        toggle()
      } else if (
        (e.key === 's' || e.key === 'S') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        splitSelected()
      ) {
        e.preventDefault()
        e.stopPropagation()
      } else if (e.key === 'Escape' && timeline.previewing) {
        e.preventDefault()
        e.stopPropagation()
        timeline.stopPreview()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  /** Home/End in the timeline move the playhead to the video's start and end */
  function onPanelKey(e: KeyboardEvent) {
    if (typing(e.target)) return
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      e.stopPropagation()
      timeline.seek(e.key === 'Home' ? 0 : length)
    } else if (e.key === 'Escape' && timeline.clip) {
      e.stopPropagation()
      timeline.clip = null
    }
  }

  // stop playing when the panel goes (another document, the kind changed)
  $effect(() => () => timeline.stopPreview())

  /** a phone's width: the scene length field shows its unit, not its name */
  let windowWidth = $state(typeof window === 'undefined' ? 1024 : window.innerWidth)
  $effect(() => {
    const read = () => (windowWidth = window.innerWidth)
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  })
  const narrow = $derived(windowWidth < 480)
  /** a phone's sheet of tracks, closed at each visit (docs/spec/video.md, 3, Phone layout) */
  let sheet = $state(false)
  const folded = $derived(phone ? !sheet : timeline.collapsed)
  const toggleFold = () => (phone ? (sheet = !sheet) : timeline.toggleCollapsed())
  /** the panel's measured height, and the most the window leaves it */
  let measured = $state(0)
  const room = $derived(timelineRoom(canvasHeight, measured))
  const shownHeight = $derived(shownSize(TIMELINE, timeline.height, room))
  /** Fit width's icon, as the status bar's zoom group draws it (lucide, 24 × 24) */
  const FIT_WIDTH: IconNode = [
    ['path', { d: 'M3 5v14' }],
    ['path', { d: 'M21 5v14' }],
    ['path', { d: 'M7 12h10' }],
    ['path', { d: 'm10 9-3 3 3 3' }],
    ['path', { d: 'm14 9 3 3-3 3' }],
  ]
  const buttonClass =
    'flex h-7 w-7 items-center justify-center rounded-md text-ink-500 hover:bg-ink-50 hover:text-ink-800'
</script>

<section
  data-video-timeline
  class="relative flex shrink-0 flex-col border-t border-ink-100 bg-surface"
  style:height={folded || phone ? undefined : `${shownHeight}px`}
  bind:clientHeight={measured}
  aria-label={t('Timeline')}
>
  {#if !folded && !phone}
    <Splitter
      pane={TIMELINE}
      kind="video"
      axis="y"
      label={t('Resize timeline')}
      bind:value={timeline.height}
      max={room}
      data-timeline-resize
    />
  {/if}
  <!-- the transport bar -->
  <!-- wraps onto a second line on a phone rather than run past the screen -->
  <div
    class="flex min-h-9 shrink-0 flex-wrap items-center gap-1 border-b border-ink-100 px-2"
    data-transport
  >
    <button
      type="button"
      class={buttonClass}
      title={t('Back to start')}
      aria-label={t('Back to start')}
      onclick={() => timeline.seek(0)}
    >
      <Icon icon={SkipBack} size={15} />
    </button>
    <button
      type="button"
      class="flex h-7 w-7 items-center justify-center rounded-md bg-brand-500 text-on-brand hover:bg-brand-600"
      title={timeline.playing ? t('Pause (Space)') : t('Play (Space)')}
      aria-label={timeline.playing ? t('Pause') : t('Play')}
      aria-pressed={timeline.playing}
      data-play
      onclick={toggle}
    >
      <Icon icon={timeline.playing ? Pause : Play} size={15} />
    </button>
    <span class="ml-1 text-xs whitespace-nowrap tabular-nums text-ink-600" data-clock
      >{clock(timeline.playhead)} / {clock(length)}</span
    >
    <div class="mx-2 h-5 w-px bg-ink-100"></div>
    <button
      type="button"
      class={buttonClass}
      title={t('Zoom timeline out')}
      aria-label={t('Zoom timeline out')}
      onclick={() => zoomTo(timeline.zoom / 1.5)}
    >
      <Icon icon={ZoomOut} size={15} />
    </button>
    <button
      type="button"
      class={buttonClass}
      title={t('Zoom timeline in')}
      aria-label={t('Zoom timeline in')}
      onclick={() => zoomTo(timeline.zoom * 1.5)}
    >
      <Icon icon={ZoomIn} size={15} />
    </button>
    <button
      type="button"
      class={buttonClass}
      title={t('Fit timeline')}
      aria-label={t('Fit timeline')}
      data-timeline-fit
      onclick={fitTimeline}
    >
      <!-- the status bar's Fit width (ZoomGroup): an arrow between two bars -->
      <Icon icon={FIT_WIDTH} size={15} />
    </button>
    {#if clipRow}
      <!-- the selected clip's Split, as S (docs/spec/video.md, 11) -->
      <button
        type="button"
        class={buttonClass}
        title={t('Split at the playhead (S)')}
        aria-label={t('Split at the playhead')}
        disabled={!canSplit}
        data-split
        onclick={splitSelected}
      >
        <Icon icon={Scissors} size={15} />
      </button>
    {/if}
    <button
      type="button"
      class="{buttonClass} {timeline.snap ? 'bg-brand-50 text-brand-700' : ''}"
      title={t('Snapping')}
      aria-label={t('Snapping')}
      aria-pressed={timeline.snap}
      data-snap
      onclick={() => (timeline.snap = !timeline.snap)}
    >
      <Icon icon={Magnet} size={15} />
    </button>
    <div class="ml-auto flex items-center gap-1">
      <NumberField
        label={narrow ? undefined : t('Scene length (s)')}
        suffix={narrow ? t('{n} s', { n: '' }).trim() : undefined}
        ariaLabel={t('Scene length (s)')}
        value={scene / 1000}
        min={SCENE_MIN / 1000}
        max={SCENE_MAX / 1000}
        step={0.1}
        width={48}
        blurOnEnter
        onCommit={(s) => setSceneLength(editor.pageIndex, s * 1000)}
      />
      <button
        type="button"
        class={buttonClass}
        aria-expanded={!folded}
        title={folded ? t('Show timeline') : t('Hide timeline')}
        aria-label={folded ? t('Show timeline') : t('Hide timeline')}
        data-timeline-fold
        onclick={toggleFold}
      >
        <Icon icon={folded ? ChevronUp : ChevronDown} size={15} />
      </button>
    </div>
  </div>

  {#if !folded}
    <!-- on a phone a sheet over the canvas, which keeps its height (video.md, 3, Phone layout) -->
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      bind:this={scroller}
      class="artboard-scroll min-h-0 flex-1 overflow-auto {phone
        ? 'sheet absolute inset-x-0 bottom-full z-30 border-t border-ink-100 bg-surface shadow-lg'
        : 'relative'}"
      data-timeline-sheet={phone ? '' : undefined}
      role="group"
      aria-label={t('Tracks')}
      onwheel={onWheel}
      onkeydown={onPanelKey}
    >
      <div class="relative min-w-full" style:width="{LABEL + width}px">
        <!-- the ruler: click or drag to move the playhead -->
        <div class="sticky top-0 z-[4] flex bg-surface" style:height="{RULER}px">
          <div
            class="sticky left-0 z-[3] shrink-0 border-r border-b border-ink-100 bg-surface"
            style:width="{LABEL}px"
          ></div>
          <div
            class="ruler relative flex-1 border-b border-ink-100"
            role="slider"
            tabindex="0"
            aria-label={t('Playhead')}
            aria-valuemin={0}
            aria-valuemax={length / 1000}
            aria-valuenow={Math.round(timeline.playhead / 100) / 10}
            data-ruler
            onpointerdown={onRulerDown}
            onkeydown={onRulerKey}
          >
            {#each ticks as tk (tk.at)}
              <div
                class="absolute bottom-0 w-px bg-ink-200"
                style:left="{px(tk.at)}px"
                style:height={tk.major ? '9px' : '4px'}
              ></div>
              {#if tk.major}
                <!-- 8 px in: clear of the playhead's head (11 px wide) at the tick -->
                <span
                  class="pointer-events-none absolute top-0.5 pl-2 text-[10px] tabular-nums text-ink-400"
                  style:left="{px(tk.at)}px">{tickLabel(tk.at)}</span
                >
              {/if}
            {/each}
          </div>
        </div>
        <!-- the scene strip -->
        <div class="flex" style:height="{STRIP}px">
          <div
            class="sticky left-0 z-[3] flex shrink-0 items-center border-r border-b border-ink-100 bg-surface px-2 text-xs font-semibold text-ink-500"
            style:width="{LABEL}px"
          >
            {t('Scenes')}
          </div>
          <div class="relative flex-1 border-b border-ink-100">
            <SceneStrip {blocks} {px} />
          </div>
        </div>
        <ElementRows {rows} {offset} {scene} {px} label={LABEL} />
        {#if !rows.length}
          <div class="flex h-[30px]">
            <div
              class="sticky left-0 shrink-0 border-r border-b border-ink-100 bg-surface"
              style:width="{LABEL}px"
            ></div>
            <div class="flex flex-1 items-center border-b border-ink-100 px-3 text-xs text-ink-400">
              {t('This scene has no elements yet.')}
            </div>
          </div>
        {/if}
        <CaptionRow {px} label={LABEL} {ends} />
        <AudioLanes {lanes} {px} label={LABEL} {ends} {onAddClip} />
        <!-- the selected scene's span, and the playhead over every row -->
        {#if current}
          <div
            class="scene-span pointer-events-none absolute bottom-0 z-[1]"
            style:top="{RULER + STRIP}px"
            style:left="{LABEL + px(offset)}px"
            style:width="{px(current.length)}px"
          ></div>
        {/if}
        <!-- after the last scene nothing is exported: dimmed (docs/spec/video.md, 3) -->
        <div
          class="past-end pointer-events-none absolute right-0 bottom-0 z-[2]"
          style:top="{RULER + STRIP}px"
          style:left="{LABEL + px(length)}px"
          aria-hidden="true"
          data-past-end
        ></div>
        <div
          class="playhead pointer-events-none absolute top-0 bottom-0 z-[4] w-px"
          style:left="{LABEL + px(timeline.playhead)}px"
          data-playhead
        ></div>
      </div>
    </div>
  {/if}
  {#if timeline.dragTime}
    <!-- the time a drag sets, beside the pointer (docs/spec/video.md, 3) -->
    <div
      class="drag-time pointer-events-none fixed z-50 rounded bg-brand-600 px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap tabular-nums text-on-brand shadow"
      style:left="{timeline.dragTime.x + 12}px"
      style:top="{timeline.dragTime.y - 28}px"
      aria-hidden="true"
      data-drag-time
    >
      {clock(timeline.dragTime.ms)}
    </div>
  {/if}
</section>

<style>
  .ruler {
    cursor: pointer;
    touch-action: none;
  }
  .ruler:focus-visible {
    outline: 2px solid var(--color-brand-500);
    outline-offset: -2px;
  }
  .playhead {
    background: var(--color-brand-500);
  }
  .playhead::before {
    content: '';
    position: absolute;
    top: 0;
    left: -5px;
    width: 11px;
    height: 9px;
    background: var(--color-brand-500);
    clip-path: polygon(0 0, 100% 0, 50% 100%);
  }
  /* touch (docs/spec/video.md, 3, hit areas): 44 px buttons and rows, 16 px edges */
  @media (pointer: coarse) {
    [data-transport] {
      height: auto !important;
      min-height: 48px;
    }
    [data-video-timeline]
      :global(:is([data-transport], [data-caption-row], [data-audio-lane]) button),
    [data-video-timeline] :global([data-element-row] > button) {
      min-width: 44px;
      min-height: 44px;
    }
    [data-video-timeline] :global(:is([data-element-row], [data-caption-row], [data-audio-lane])) {
      height: 44px !important;
    }
    /* scene blocks at least 44 px high in their 48 px strip (its border takes one) */
    [data-video-timeline] :global(.scene) {
      top: 1px;
      bottom: 1px;
    }
    [data-video-timeline]
      :global(
        :is([data-trim], [data-clip-trim], [data-cue-trim], [data-scene-edge], [data-segment-edge])
      ) {
      width: 16px !important;
    }
  }
  /* a phone's sheet of tracks (docs/spec/video.md, 3, Phone layout) */
  .sheet {
    max-height: 60vh;
  }
  .past-end {
    background: color-mix(in srgb, var(--color-surface) 60%, transparent);
    border-left: 1px solid var(--color-ink-200);
  }
  .scene-span {
    background: color-mix(in srgb, var(--color-brand-500) 5%, transparent);
    border-left: 1px dashed color-mix(in srgb, var(--color-brand-500) 40%, transparent);
    border-right: 1px dashed color-mix(in srgb, var(--color-brand-500) 40%, transparent);
  }
</style>
