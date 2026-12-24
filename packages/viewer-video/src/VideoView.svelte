<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The video viewer's content (docs/spec/viewers.md, Video): the browser's own <video>,
   * and below it play and pause, frame steps, the timeline with the part's markers, speed,
   * volume, full screen and the frame grab.
   */
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import {
    Camera,
    ImagePlus,
    Maximize,
    Minimize,
    Pause,
    Play,
    StepBack,
    StepForward,
    Volume2,
    VolumeOff,
  } from 'lucide'
  import { markEnd, markStart } from './cut'
  import { text, type Key } from './i18n'
  import type { VideoUi } from './viewer.svelte'

  let {
    video,
    ui,
    canEdit,
    onFrame,
  }: {
    video: HTMLVideoElement
    ui: VideoUi
    /** the shell opens a new Image tab (`openNew`) */
    canEdit: boolean
    onFrame: (to: 'save' | 'edit') => void
  } = $props()

  const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]
  const t = (key: Key, params?: Record<string, string>) => text(ui.strings, ui.lang, key, params)

  let current = $state(0)
  let duration = $state(0)
  let paused = $state(true)
  let rate = $state(1)
  let volume = $state(1)
  let muted = $state(false)
  let fullScreen = $state(false)
  let stage: HTMLDivElement | undefined = $state()
  let fullButton: HTMLButtonElement | undefined = $state()
  /** one frame's length: the shortest step seen between painted frames, else 1/30 s */
  let frame = 1 / 30

  $effect(() => {
    const sync = () => {
      current = video.currentTime
      duration = Number.isFinite(video.duration) ? video.duration : 0
      paused = video.paused || video.ended
      rate = video.playbackRate
      volume = video.volume
      muted = video.muted
    }
    const events = [
      'timeupdate',
      'durationchange',
      'play',
      'pause',
      'ended',
      'ratechange',
      'volumechange',
      'seeked',
    ]
    for (const e of events) video.addEventListener(e, sync)
    sync()
    // the painted frames' media times, to learn the frame length and follow playback closely
    let last = -1
    let handle = 0
    const watch = 'requestVideoFrameCallback' in video
    const onFrame = (_: number, meta: VideoFrameCallbackMetadata) => {
      const step = meta.mediaTime - last
      if (last >= 0 && step > 0.001 && step < frame) frame = step
      last = meta.mediaTime
      current = meta.mediaTime
      handle = video.requestVideoFrameCallback(onFrame)
    }
    if (watch) handle = video.requestVideoFrameCallback(onFrame)
    // the bar is not part of the full screen, which drops the focus of its button
    const onFull = () => {
      fullScreen = document.fullscreenElement === stage
      if (!fullScreen && document.activeElement === document.body) fullButton?.focus()
    }
    document.addEventListener('fullscreenchange', onFull)
    return () => {
      for (const e of events) video.removeEventListener(e, sync)
      if (watch) video.cancelVideoFrameCallback(handle)
      document.removeEventListener('fullscreenchange', onFull)
    }
  })

  const toggle = () => (video.paused || video.ended ? void video.play() : video.pause())
  const step = (n: number) => {
    video.pause()
    video.currentTime = Math.min(duration, Math.max(0, video.currentTime + n * frame))
  }
  const toggleFullScreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void stage?.requestFullscreen()
  }

  /** m:ss.cc (h:mm:ss.cc from an hour) */
  function clock(s: number): string {
    const cs = Math.floor((s % 1) * 100)
    const whole = Math.floor(s)
    const h = Math.floor(whole / 3600)
    const m = Math.floor((whole % 3600) / 60)
    const sec = whole % 60
    const two = (n: number) => String(n).padStart(2, '0')
    return `${h ? `${h}:${two(m)}` : m}:${two(sec)}.${two(cs)}`
  }
</script>

<div class="vv">
  <div class="vv-stage" bind:this={stage}>
    <div
      class="vv-video"
      role="presentation"
      onclick={toggle}
      {@attach (node) => {
        node.append(video)
      }}
    ></div>
    {#if ui.note}
      <p class="vv-note" role="status" data-vv-note>{t(ui.note)}</p>
    {/if}
  </div>
  <!-- the seek and volume ranges and the speed select take the shared form look -->
  <div class="vv-bar gladoffice-form">
    <div class="vv-timeline">
      {#if ui.cut && duration}
        <div
          class="vv-part"
          data-vv-part
          style:left="{(ui.cut.start / duration) * 100}%"
          style:width="{((ui.cut.end - ui.cut.start) / duration) * 100}%"
        ></div>
      {/if}
      <input
        type="range"
        min="0"
        max={duration || 0}
        step="any"
        value={current}
        aria-label={t('position')}
        oninput={(e) => (video.currentTime = Number(e.currentTarget.value))}
      />
    </div>
    <div class="vv-row">
      <button
        type="button"
        class="vv-btn"
        data-vv-play
        aria-label={paused ? t('play') : t('pause')}
        title={paused ? t('play') : t('pause')}
        onclick={toggle}
      >
        <Icon icon={paused ? Play : Pause} size={16} />
      </button>
      <button
        type="button"
        class="vv-btn"
        aria-label={t('frameBack')}
        title={t('frameBack')}
        onclick={() => step(-1)}
      >
        <Icon icon={StepBack} size={16} />
      </button>
      <button
        type="button"
        class="vv-btn"
        aria-label={t('frameForward')}
        title={t('frameForward')}
        onclick={() => step(1)}
      >
        <Icon icon={StepForward} size={16} />
      </button>
      <span class="vv-time" data-vv-time>{clock(current)} / {clock(duration)}</span>
      <span class="vv-gap"></span>
      <button
        type="button"
        class="vv-btn vv-text"
        data-vv-mark="start"
        onclick={() => (ui.cut = markStart(ui.cut, video.currentTime, duration))}
      >
        {t('markStart')}
      </button>
      <button
        type="button"
        class="vv-btn vv-text"
        data-vv-mark="end"
        onclick={() => (ui.cut = markEnd(ui.cut, video.currentTime, duration))}
      >
        {t('markEnd')}
      </button>
      {#if ui.cut}
        <span class="vv-time" data-vv-part-label
          >{t('part', { start: clock(ui.cut.start), end: clock(ui.cut.end) })}</span
        >
        <button type="button" class="vv-btn vv-text" onclick={() => (ui.cut = null)}
          >{t('clearPart')}</button
        >
      {/if}
      <span class="vv-gap"></span>
      <button
        type="button"
        class="vv-btn"
        aria-label={t('saveFrame')}
        title={t('saveFrame')}
        disabled={!video.videoWidth}
        onclick={() => onFrame('save')}
      >
        <Icon icon={Camera} size={16} />
      </button>
      {#if canEdit}
        <button
          type="button"
          class="vv-btn"
          aria-label={t('editFrame')}
          title={t('editFrame')}
          disabled={!video.videoWidth}
          onclick={() => onFrame('edit')}
        >
          <Icon icon={ImagePlus} size={16} />
        </button>
      {/if}
      <Select
        class="vv-speed"
        aria-label={t('speed')}
        title={t('speed')}
        value={rate}
        options={SPEEDS.map((s) => ({ value: s, label: `${s}×` }))}
        onchange={(e) => (video.playbackRate = Number(e.currentTarget.value))}
      />
      <button
        type="button"
        class="vv-btn"
        aria-label={muted ? t('unmute') : t('mute')}
        title={muted ? t('unmute') : t('mute')}
        onclick={() => (video.muted = !video.muted)}
      >
        <Icon icon={muted || volume === 0 ? VolumeOff : Volume2} size={16} />
      </button>
      <input
        class="vv-volume"
        type="range"
        min="0"
        max="1"
        step="0.05"
        value={muted ? 0 : volume}
        aria-label={t('volume')}
        oninput={(e) => {
          video.volume = Number(e.currentTarget.value)
          video.muted = video.volume === 0
        }}
      />
      <button
        type="button"
        class="vv-btn"
        bind:this={fullButton}
        aria-label={fullScreen ? t('exitFullScreen') : t('fullScreen')}
        title={fullScreen ? t('exitFullScreen') : t('fullScreen')}
        onclick={toggleFullScreen}
      >
        <Icon icon={fullScreen ? Minimize : Maximize} size={16} />
      </button>
    </div>
    {#if ui.failure}<p class="vv-failure" role="alert">{ui.failure}</p>{/if}
  </div>
</div>

<style>
  .vv {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
  }
  .vv-stage {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    background: var(--canvas);
  }
  .vv-note {
    position: absolute;
    inset: 50% var(--space-3) auto;
    transform: translateY(-50%);
    margin: 0 auto;
    max-width: 32rem;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text);
    text-align: center;
    pointer-events: none;
  }
  .vv-failure {
    margin: 0;
    color: var(--danger);
    font-size: var(--text-sm);
  }
  .vv-video {
    flex: 1;
    min-width: 0;
    display: flex;
  }
  .vv-video :global(video) {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .vv-bar {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-3);
    border-top: 1px solid var(--border);
    background: var(--surface);
  }
  .vv-timeline {
    position: relative;
    display: flex;
  }
  .vv-timeline input {
    flex: 1;
    margin: 0;
    cursor: pointer;
  }
  .vv-part {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: var(--radius-sm);
    background: var(--active-bg);
    border: 1px solid var(--border-strong);
    pointer-events: none;
  }
  .vv-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
  }
  .vv-gap {
    flex: 1;
  }
  .vv-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: var(--control-height);
    height: var(--control-height);
    padding: 0 var(--space-2);
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .vv-btn:hover:not(:disabled) {
    background: var(--bg-hover);
  }
  .vv-btn:disabled {
    opacity: var(--disabled-opacity);
  }
  .vv-text {
    border-color: var(--border);
  }
  .vv-time {
    color: var(--text-muted);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  /* the shared Select brings its height, border and chevron */
  .vv-row :global(.vv-speed) {
    font-size: var(--text-sm);
  }
  .vv-volume {
    width: 80px;
    cursor: pointer;
  }
</style>
