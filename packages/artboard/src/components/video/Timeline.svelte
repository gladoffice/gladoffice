<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { isEditableTarget as typing } from '@gladoffice/ui/editable-target'
  import { letterKey } from '@gladoffice/ui/letter-key'
  import { inModal } from '@gladoffice/ui/modal'
  import {
    ChevronDown,
    ChevronUp,
    Drum,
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
  import { SCENE_MAX, SCENE_MIN, TIME_MIN, isVideo, sceneLength } from '../../video/model'
  import { addAudioClip, setSceneLength, splitMedia } from '../../video/ops'
  import { CLIP_REFUSALS, clipFromAudio } from '../../video/clips'
  import { toast } from '../overlays.svelte'
  import { placeMedia } from '../../video/media-clip'
  import { audioLanes, sceneRows, timelineBlocks } from '../../video/rows'
  import { beatGrid, rulerMarks, type Tempo } from '../../video/beats'
  import { loadPieceTempos, piecesWithoutTempo } from '../../video/piece-tempo'
  import NumberField from '../ui/NumberField.svelte'
  import { ui } from '../uiState.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Splitter from '../panels/Splitter.svelte'
  import { roomNextFrame, shownSize } from '../panels/paneSize'
  import AudioLanes from './AudioLanes.svelte'
  import CaptionRow from './CaptionRow.svelte'
  import ElementRows from './ElementRows.svelte'
  import PauseButton from './PauseButton.svelte'
  import PausePoints from './PausePoints.svelte'
  import SceneStrip from './SceneStrip.svelte'
  import { addClipMenu } from './addClip'
  import { documentHasSound } from '../../sound/sounds'
  import { waitingClips } from '../template-music-wait.svelte'
  import { editStamp } from '../../store/edit-stamp'
  import { getEditorConfig } from '../config'
  import { activates, drag } from './drag'
  import { clock, rulerLabel, timeline, TIMELINE, timelineRoom } from './state.svelte'
  import { forgetThumbs } from './thumbs'

  /**
   * The timeline under the canvas of a video document (docs/spec/video.md, 3): the
   * transport bar, the ruler and its playhead, the scene strip, the selected scene's element
   * rows and the audio rows. It folds to its transport bar; its height is dragged on its
   * top edge and kept (Splitter, per document kind).
   */
  const config = getEditorConfig()
  let {
    canvasHeight = 0,
    phone = false,
    onAddClip = (track, anchor) => addClipMenu(track, anchor, config),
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
  /** a deck's slide with a timeline (docs/spec/editors/design-animation.md): its one scene */
  const slide = $derived(!isVideo(editor.doc))
  const STRIP = $derived(slide ? 0 : 48)

  const blocks = $derived(timelineBlocks(editor.doc, editor.pageIndex))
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
  // a text-only video plays without a speaker on the shell's tab (shell.md, Playback control)
  // a template's music still on its way plays too, before it joins the document
  const audible = $derived(
    documentHasSound(editor.doc) || waitingClips(editor.doc, editor.past).length > 0,
  )
  $effect(() => {
    timeline.audible = audible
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

  // ── the beat grid (docs/spec/video.md, 3, Beat grid): a library piece's tempo, looked up
  // in the catalogue for a clip made before clips kept it; kept here, never in the document
  let tempos = $state.raw(new Map<string, Tempo>())
  const asked = new Set<string>()
  $effect(() => {
    const ids = piecesWithoutTempo(editor.doc).filter((id) => !asked.has(id))
    if (!ids.length) return
    for (const id of ids) asked.add(id)
    void loadPieceTempos(ids).then((found) => {
      if (found.size) tempos = new Map([...tempos, ...found])
    })
  })
  const grid = $derived(beatGrid(editor.doc, (id) => tempos.get(id)))
  /** ms on the video's clock the tracks reach */
  const reach = $derived((width * 1000) / timeline.zoom)
  $effect(() => {
    timeline.grid = grid
    timeline.reach = reach
  })
  $effect(() => () => {
    timeline.grid = null
    forgetThumbs()
  })
  /** the ruler's beat and bar marks, those closer than 6 px left out */
  const marks = $derived(grid && timeline.beats ? rulerMarks(grid, 0, reach, timeline.zoom) : [])
  const barMarks = $derived(marks.filter((m) => m.bar))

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
  // any edit returns to the editing canvas: a change the user makes stamps updatedAt (an
  // undo or redo puts another stamp back); what the canvas measures for the scene it shows
  // under the stage (text heights, picture aspects) is no edit, so playing runs on through
  // the scenes (docs/spec/video.md, 3, Playhead and preview); a template's music that joins
  // once it is rendered is none either
  const stamp = $derived(editStamp(editor.doc))
  $effect(() => {
    void stamp
    untrack(() => timeline.stopPreview())
  })
  // a clip deleted or undone away is not selected
  $effect(() => {
    const have = new Set(editor.doc.audio?.map((c) => c.id))
    untrack(() => timeline.keep(have))
  })

  const toggle = () => (timeline.playing ? timeline.pause() : timeline.play())

  // a video or audio element added to the scene takes its time from the playhead (video.md, 11)
  $effect(() => {
    editor.placeAdded = (page, added, d) => {
      const block = timelineBlocks(d, editor.pageIndex).find((b) => b.page.id === page.id)
      const local = block ? timeline.playhead - block.start : 0
      placeMedia(page, added, {
        playhead: local >= 0 && block && local < block.length ? local : 0,
        total: length,
      })
    }
    return () => {
      editor.placeAdded = null
    }
  })

  // an audio file added another way becomes a Music clip at the playhead (video.md, 3)
  $effect(() => {
    if (slide) return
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
      const reason = !made.ok ? made.reason : addAudioClip(made.clip) ? null : 'past-end'
      if (reason) toast(t(CLIP_REFUSALS[reason]))
      return true
    }
    return () => {
      editor.soundToLane = null
    }
  })

  // each slide has its own clock, from its start (an edit replaces the page, not its id)
  const pageId = $derived(editor.page.id)
  $effect(() => {
    void pageId
    if (slide) untrack(() => timeline.rewind())
  })

  /** the one selected video or audio element's row, which Split cuts (not on a slide, whose
   *  exports play a clip from its start) */
  const clipRow = $derived.by(() => {
    if (slide) return undefined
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
    if (!clipRow || !id || more || findElement(editor.page, id)?.type !== 'media') return false
    return splitMedia(id, timeline.playhead - offset) !== null
  }

  // Space plays and pauses (never while a text caret is in the canvas); Esc leaves the preview
  $effect(() => {
    // a show over the editor has the keys and the sound
    if (ui.presenting || ui.presenter) return untrack(() => timeline.stopPreview())
    const onKey = (e: KeyboardEvent) => {
      // a modal dialog, a field, a Select and its open list keep their keys (Space picks)
      if (e.defaultPrevented || inModal(e) || typing(e.target) || editor.editingTextId) return
      if (e.code === 'Space' && !e.repeat && !activates(e.target)) {
        e.preventDefault()
        e.stopPropagation()
        toggle()
      } else if (letterKey(e) === 's' && !e.ctrlKey && !e.metaKey && !e.altKey && splitSelected()) {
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
  const lengthName = $derived(slide ? t('Duration') : t('Scene length'))
  /** a phone's sheet of tracks, closed at each visit (docs/spec/video.md, 3, Phone layout) */
  let sheet = $state(false)
  const folded = $derived(phone ? !sheet : timeline.collapsed)
  const toggleFold = () => (phone ? (sheet = !sheet) : timeline.toggleCollapsed())
  /** the panel's measured height, and the most the window leaves it */
  let measured = $state(0)
  let room = $state(Infinity)
  $effect(() => roomNextFrame(timelineRoom(canvasHeight, measured), (next) => (room = next)))
  const shownHeight = $derived(shownSize(TIMELINE, timeline.height, room))
  /** Fit width's icon, as the status bar's zoom group draws it (lucide, 24 × 24) */
  const FIT_WIDTH: IconNode = [
    ['path', { d: 'M3 5v14' }],
    ['path', { d: 'M21 5v14' }],
    ['path', { d: 'M7 12h10' }],
    ['path', { d: 'm10 9-3 3 3 3' }],
    ['path', { d: 'm14 9 3 3-3 3' }],
  ]
</script>

<section
  data-video-timeline
  class="timeline"
  style:height={folded || phone ? undefined : `${shownHeight}px`}
  bind:clientHeight={measured}
  aria-label={t('Timeline')}
>
  {#if !folded && !phone}
    <Splitter
      pane={TIMELINE}
      kind={editor.doc.kind ?? 'video'}
      axis="y"
      label={t('Resize timeline')}
      bind:value={timeline.height}
      max={room}
      data-timeline-resize
    />
  {/if}
  <!-- the transport bar -->
  <!-- wraps onto a second line on a phone rather than run past the screen -->
  <div class="transport" data-transport>
    <button
      type="button"
      class="tool"
      title={t('Back to start')}
      data-command="timeline.back-to-start"
      aria-label={t('Back to start')}
      onclick={() => timeline.seek(0)}
    >
      <Icon icon={SkipBack} size={15} />
    </button>
    <button
      type="button"
      class="play"
      title={timeline.playing ? t('Pause (Space)') : t('Play (Space)')}
      aria-label={timeline.playing ? t('Pause') : t('Play')}
      aria-pressed={timeline.playing}
      data-play
      data-command="timeline.play"
      onclick={toggle}
    >
      <Icon icon={timeline.playing ? Pause : Play} size={15} />
    </button>
    <span class="clock" data-clock>{clock(timeline.playhead)} / {clock(length)}</span>
    <div class="divider"></div>
    <button
      type="button"
      class="tool"
      title={t('Zoom timeline out')}
      data-command="timeline.zoom-out"
      aria-label={t('Zoom timeline out')}
      onclick={() => zoomTo(timeline.zoom / 1.5)}
    >
      <Icon icon={ZoomOut} size={15} />
    </button>
    <button
      type="button"
      class="tool"
      title={t('Zoom timeline in')}
      data-command="timeline.zoom-in"
      aria-label={t('Zoom timeline in')}
      onclick={() => zoomTo(timeline.zoom * 1.5)}
    >
      <Icon icon={ZoomIn} size={15} />
    </button>
    <button
      type="button"
      class="tool"
      title={t('Fit timeline')}
      aria-label={t('Fit timeline')}
      data-timeline-fit
      data-command="timeline.fit"
      onclick={fitTimeline}
    >
      <!-- the status bar's Fit width (ZoomGroup): an arrow between two bars -->
      <Icon icon={FIT_WIDTH} size={15} />
    </button>
    {#if slide}<PauseButton />{/if}
    {#if clipRow}
      <!-- the selected clip's Split, as S (docs/spec/video.md, 11) -->
      <button
        type="button"
        class="tool"
        title={t('Split at the playhead (S)')}
        aria-label={t('Split at the playhead')}
        disabled={!canSplit}
        data-split
        data-command="timeline.split"
        onclick={splitSelected}
      >
        <Icon icon={Scissors} size={15} />
      </button>
    {/if}
    <button
      type="button"
      class="tool"
      class:snap={timeline.snap}
      title={t('Snapping')}
      aria-label={t('Snapping')}
      aria-pressed={timeline.snap}
      data-snap
      data-command="timeline.snap"
      onclick={() => timeline.toggleSnap()}
    >
      <Icon icon={Magnet} size={15} />
    </button>
    {#if grid}
      <button
        type="button"
        class="tool"
        class:snap={timeline.beats}
        title={t('Beat grid')}
        aria-label={t('Beat grid')}
        aria-pressed={timeline.beats}
        data-beat-grid
        data-command="timeline.beat-grid"
        onclick={() => timeline.toggleBeats()}
      >
        <Icon icon={Drum} size={15} />
      </button>
    {/if}
    <div class="transport-end">
      <NumberField
        label={narrow ? undefined : lengthName}
        unit="s"
        ariaLabel={lengthName}
        command="timeline.scene-length-field"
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
        class="tool"
        aria-expanded={!folded}
        title={folded ? t('Show timeline') : t('Hide timeline')}
        aria-label={folded ? t('Show timeline') : t('Hide timeline')}
        data-timeline-fold
        data-command="timeline.fold"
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
      class="artboard-scroll tracks"
      class:sheet={phone}
      data-timeline-sheet={phone ? '' : undefined}
      role="group"
      aria-label={t('Tracks')}
      onwheel={onWheel}
      onkeydown={onPanelKey}
    >
      <div class="tracks-body" style:width="{LABEL + width}px">
        {#if barMarks.length}
          <!-- a faint line behind the rows at each bar (video.md, 3, Beat grid) -->
          <div
            class="beat-lines"
            style:top="{RULER + STRIP}px"
            style:left="{LABEL}px"
            aria-hidden="true"
          >
            {#each barMarks as m (m.beat)}
              <div class="bar-line" style:left="{px(m.ms)}px" data-bar-line></div>
            {/each}
          </div>
        {/if}
        <!-- the ruler: click or drag to move the playhead -->
        <div class="ruler-row" style:height="{RULER}px">
          <div class="corner" style:width="{LABEL}px"></div>
          <div
            class="ruler lane-track"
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
            {#each marks as m (m.beat)}
              <!-- a bar: the ruler's height; a beat: a short tick from its top -->
              <div
                class="beat-mark"
                class:bar={m.bar}
                style:left="{px(m.ms)}px"
                aria-hidden="true"
                data-beat-mark
                data-bar-mark={m.bar ? '' : undefined}
              ></div>
            {/each}
            {#each ticks as tk (tk.at)}
              <div
                class="tick"
                style:left="{px(tk.at)}px"
                style:height={tk.major ? '9px' : '4px'}
              ></div>
              {#if tk.major}
                <!-- 8 px in: clear of the playhead's head (11 px wide) at the tick -->
                <span class="tick-label" style:left="{px(tk.at)}px">{tickLabel(tk.at)}</span>
              {/if}
            {/each}
          </div>
          {#if slide}<PausePoints {rows} {px} label={LABEL} />{/if}
        </div>
        {#if !slide}
          <!-- the scene strip -->
          <div class="strip-row" style:height="{STRIP}px">
            <div class="strip-label" style:width="{LABEL}px">
              {t('Scenes')}
            </div>
            <div class="lane-track">
              <SceneStrip {blocks} {px} />
            </div>
          </div>
        {/if}
        <ElementRows {rows} {offset} {scene} {px} label={LABEL} closed={config.closed} />
        {#if !rows.length && !slide}
          <div class="empty-row">
            <div class="empty-corner" style:width="{LABEL}px"></div>
            <div class="empty-note">
              {t('This scene has no elements yet.')}
            </div>
          </div>
        {/if}
        {#if !slide}
          <CaptionRow {px} label={LABEL} {ends} />
          <AudioLanes {lanes} {px} label={LABEL} {ends} {onAddClip} />
        {/if}
        <!-- the selected scene's span, and the playhead over every row -->
        {#if current}
          <div
            class="scene-span"
            style:top="{RULER + STRIP}px"
            style:left="{LABEL + px(offset)}px"
            style:width="{px(current.length)}px"
          ></div>
        {/if}
        <!-- after the last scene nothing is exported: dimmed (docs/spec/video.md, 3) -->
        <div
          class="past-end"
          style:top="{RULER + STRIP}px"
          style:left="{LABEL + px(length)}px"
          aria-hidden="true"
          data-past-end
        ></div>
        <div class="playhead" style:left="{LABEL + px(timeline.playhead)}px" data-playhead></div>
      </div>
    </div>
  {/if}
  {#if timeline.dragTime}
    <!-- the time a drag sets, beside the pointer (docs/spec/video.md, 3) -->
    <div
      class="drag-time"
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
  .timeline {
    position: relative;
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
  }

  .transport {
    display: flex;
    min-height: 2.25rem;
    flex-shrink: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    padding-inline: 0.5rem;
  }

  .play {
    display: flex;
    height: 1.75rem;
    width: 1.75rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    background-color: var(--color-brand-500);
    color: var(--color-on-brand);
  }

  @media (hover: hover) {
    .play:hover {
      background-color: var(--color-brand-600);
    }
  }

  .clock {
    margin-left: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    white-space: nowrap;
    color: var(--color-ink-600);
    font-variant-numeric: tabular-nums;
  }

  .divider {
    margin-inline: 0.5rem;
    height: 1.25rem;
    width: 1px;
    background-color: var(--color-ink-100);
  }

  .snap {
    background-color: var(--color-brand-50);
  }

  .transport-end {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  /* time runs left to right in every language, the rows' names at its start: the playhead, the
     drags and the scrolling count from there */
  .tracks {
    position: relative;
    direction: ltr;
    min-height: 0;
    flex: 1;
    overflow: auto;
  }
  :global([dir='rtl'])
    .tracks
    :is(.empty-note, :global([role='dialog']), :global([data-clip-popover])) {
    direction: rtl;
  }

  .tracks-body {
    position: relative;
    min-width: 100%;
  }

  .ruler-row {
    position: sticky;
    top: 0;
    z-index: 4;
    display: flex;
    background-color: var(--color-surface);
  }

  .corner {
    position: sticky;
    left: 0;
    z-index: 3;
    flex-shrink: 0;
    border-right-style: solid;
    border-right-width: 1px;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
  }

  .lane-track {
    position: relative;
    flex: 1;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
  }

  .tick {
    position: absolute;
    bottom: 0;
    width: 1px;
    background-color: var(--color-ink-200);
  }

  .beat-mark {
    pointer-events: none;
    position: absolute;
    top: 0;
    height: 5px;
    width: 1px;
    background: color-mix(in srgb, var(--color-brand-500) 45%, transparent);
  }

  .beat-mark.bar {
    bottom: 0;
    height: auto;
    background: color-mix(in srgb, var(--color-brand-500) 60%, transparent);
  }

  .beat-lines {
    pointer-events: none;
    position: absolute;
    right: 0;
    bottom: 0;
  }

  .bar-line {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: color-mix(in srgb, var(--color-brand-500) 14%, transparent);
  }

  .tick-label {
    pointer-events: none;
    position: absolute;
    top: 0.125rem;
    padding-left: 0.5rem;
    font-size: 10px;
    color: var(--color-ink-400);
    font-variant-numeric: tabular-nums;
  }

  .strip-row {
    display: flex;
  }

  .strip-label {
    position: sticky;
    left: 0;
    z-index: 3;
    display: flex;
    flex-shrink: 0;
    align-items: center;
    border-right-style: solid;
    border-right-width: 1px;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .empty-row {
    display: flex;
    height: 30px;
  }

  .empty-corner {
    position: sticky;
    left: 0;
    flex-shrink: 0;
    border-right-style: solid;
    border-right-width: 1px;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
  }

  .empty-note {
    display: flex;
    flex: 1;
    align-items: center;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    padding-inline: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
  }

  .scene-span {
    pointer-events: none;
    position: absolute;
    bottom: 0;
    z-index: 1;
    background: color-mix(in srgb, var(--color-brand-500) 5%, transparent);
    border-left: 1px dashed color-mix(in srgb, var(--color-brand-500) 40%, transparent);
    border-right: 1px dashed color-mix(in srgb, var(--color-brand-500) 40%, transparent);
  }

  .past-end {
    pointer-events: none;
    position: absolute;
    right: 0;
    bottom: 0;
    z-index: 2;
    background: color-mix(in srgb, var(--color-surface) 60%, transparent);
    border-left: 1px solid var(--color-ink-200);
  }

  .playhead {
    pointer-events: none;
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: 4;
    width: 1px;
    background: var(--color-brand-500);
  }

  .drag-time {
    pointer-events: none;
    position: fixed;
    z-index: 50;
    border-radius: 0.25rem;
    background-color: var(--color-brand-600);
    padding-inline: 0.375rem;
    padding-block: 0.125rem;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
    color: var(--color-on-brand);
    font-variant-numeric: tabular-nums;
    box-shadow:
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
  }

  .tool {
    display: flex;
    height: 1.75rem;
    width: 1.75rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    color: var(--color-ink-500);
  }

  @media (hover: hover) {
    .tool:hover {
      color: var(--color-ink-800);
      background-color: var(--color-ink-50);
    }
  }

  .ruler {
    cursor: pointer;
    touch-action: none;
  }
  .ruler:focus-visible {
    outline: 2px solid var(--color-brand-500);
    outline-offset: -2px;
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
    position: absolute;
    inset-inline: 0;
    bottom: 100%;
    z-index: 30;
    max-height: 60vh;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
  }
</style>
