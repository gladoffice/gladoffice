<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { MIN_SIZE, type FramePlayer, type RenderSource } from '@gladoffice/scene3d-core/render'
  import type { Video, VideoRequest } from './encode'
  import {
    GIF_MAX_SECONDS,
    VIDEO_FRAME_RATES,
    VIDEO_PRESETS,
    evenSize,
    type ExportFormat,
    type VideoFormatId,
  } from './plan'
  import type { VideoStrings } from './strings.en'

  /** Size, frame rate, part and format of an exported video (docs/spec/scene3d.md). */
  let {
    strings,
    source,
    player,
    fps: documentFps,
    onVideo,
    onClose,
    formats,
    exportVideo,
    onBusy,
  }: {
    strings: VideoStrings
    source: RenderSource | (() => RenderSource)
    player: FramePlayer
    fps: number
    onVideo: (bytes: Uint8Array, mimeType: string, extension: string) => void | Promise<void>
    onClose: () => void
    formats: (width: number, height: number, seconds: number) => Promise<ExportFormat[]>
    exportVideo: (
      source: RenderSource,
      player: FramePlayer,
      request: VideoRequest,
    ) => Promise<Video>
    onBusy?: ((running: boolean) => void) | undefined
  } = $props()

  const LABELS: Record<VideoFormatId, string> = { webm: 'WebM', mp4: 'MP4', gif: 'GIF' }
  // the dialog opens on one document: its length and rate are read once
  const duration = untrack(() => player.duration)
  const startFps = untrack(() => documentFps)
  const round = (n: number) => Math.round(n * 100) / 100

  let preset = $state<string>('hd')
  let width = $state(1920)
  let height = $state(1080)
  // the document's rate when it is one the timeline takes
  let fps = $state<number>(
    (VIDEO_FRAME_RATES as readonly number[]).includes(startFps) ? startFps : 30,
  )
  let part = $state(false)
  let from = $state(0)
  let to = $state(round(duration))
  let ground = $state(false)
  let offered = $state.raw<ExportFormat[] | null>(null)
  let format = $state<VideoFormatId | ''>('')
  let busy = $state(false)
  let progress = $state(0)
  let failure = $state('')
  let controller: AbortController | null = null
  let dialog: HTMLDivElement | undefined = $state()

  const rangeOk = $derived(
    !part ||
      (Number.isFinite(from) && Number.isFinite(to) && from >= 0 && to <= duration && to > from),
  )
  const seconds = $derived(part && rangeOk ? to - from : duration)
  const sizeOk = $derived(
    [width, height].every((n) => Number.isInteger(n) && n >= MIN_SIZE && n <= 8192),
  )
  const chosen = $derived(offered?.find((f) => f.id === format))
  const canExport = $derived(!busy && rangeOk && sizeOk && !!chosen && duration > 0)
  const percent = $derived(Math.round(progress * 100))

  $effect(() => {
    dialog?.querySelector<HTMLElement>('[role="combobox"], input, button')?.focus()
  })

  // the formats this browser writes at this size and length, probed again when they change
  $effect(() => {
    const w = width
    const h = height
    const s = seconds
    if (!sizeOk) return
    let current = true
    const size = evenSize(w, h)
    formats(size.width, size.height, s)
      .then((list) => {
        if (!current) return
        offered = list
        if (!list.some((f) => f.id === format)) format = list[0]?.id ?? ''
      })
      .catch(() => {
        if (current) offered = []
      })
    return () => {
      current = false
    }
  })

  function pickPreset(id: string) {
    preset = id
    const p = VIDEO_PRESETS.find((x) => x.id === id)
    if (p) {
      width = p.width
      height = p.height
    }
  }

  /** a typed size switches the preset to Custom */
  function sizeTyped() {
    const match = VIDEO_PRESETS.find((p) => p.width === width && p.height === height)
    preset = match ? match.id : 'custom'
  }

  function reason(error: unknown): string {
    const { code, limit } = (error ?? {}) as { code?: string; limit?: number }
    if (code === 'size')
      return strings.renderErrorSize
        .replace('{min}', String(MIN_SIZE))
        .replace('{max}', String(limit ?? ''))
    if (code === 'webgl') return strings.renderErrorWebgl
    if (code === 'range') return strings.videoErrorRange
    if (code === 'encode') return strings.videoErrorEncode
    return strings.videoFailed
  }

  $effect(() => {
    if (!busy) return
    onBusy?.(true)
    return () => onBusy?.(false)
  })

  async function start() {
    if (!canExport || !chosen) return
    busy = true
    failure = ''
    progress = 0
    const abort = new AbortController()
    controller = abort
    try {
      const size = evenSize(width, height)
      const video = await exportVideo(typeof source === 'function' ? source() : source, player, {
        format: chosen,
        width: size.width,
        height: size.height,
        fps,
        ...(part ? { range: { start: from, end: to } } : {}),
        ...(ground ? { ground: true } : {}),
        signal: abort.signal,
        onProgress: (fraction) => (progress = fraction),
      })
      if (abort.signal.aborted) return
      await onVideo(video.bytes, video.mimeType, video.extension)
      onClose()
    } catch (error) {
      if (!abort.signal.aborted) failure = reason(error)
    } finally {
      controller = null
      busy = false
    }
  }

  /** Cancel stops an export that runs, else closes */
  function cancel() {
    if (controller) controller.abort()
    else onClose()
  }
</script>

<div class="v3-backdrop">
  <div
    bind:this={dialog}
    class="v3-dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="v3-title"
    tabindex="-1"
    onkeydown={(e) => {
      wrapTab(e.currentTarget, e)
      if (e.key === 'Escape') {
        e.stopPropagation()
        cancel()
      }
    }}
  >
    <h2 id="v3-title">{strings.videoTitle}</h2>
    <div class="v3-field">
      <span id="v3-preset">{strings.renderSize}</span>
      <Select
        class="v3-select"
        labelledby="v3-preset"
        value={preset}
        disabled={busy}
        options={[
          ...VIDEO_PRESETS.map((p) => ({ value: p.id as string, label: strings[p.key] })),
          { value: 'custom', label: strings.renderPresetCustom },
        ]}
        onchange={(e) => pickPreset(e.currentTarget.value)}
        data-testid="video-preset"
      />
    </div>
    <div class="v3-pair">
      <label class="v3-field"
        >{strings.renderWidth}
        <input
          type="number"
          min={MIN_SIZE}
          max="8192"
          step="2"
          disabled={busy}
          bind:value={width}
          oninput={sizeTyped}
          data-testid="video-width"
        /></label
      >
      <label class="v3-field"
        >{strings.renderHeight}
        <input
          type="number"
          min={MIN_SIZE}
          max="8192"
          step="2"
          disabled={busy}
          bind:value={height}
          oninput={sizeTyped}
          data-testid="video-height"
        /></label
      >
    </div>
    <div class="v3-field">
      <span id="v3-fps">{strings.videoFrameRate}</span>
      <Select
        class="v3-select"
        labelledby="v3-fps"
        value={String(fps)}
        disabled={busy}
        options={VIDEO_FRAME_RATES.map((rate) => ({
          value: String(rate),
          label: strings.videoFps.replace('{fps}', String(rate)),
        }))}
        onchange={(e) => (fps = Number(e.currentTarget.value))}
        data-testid="video-fps"
      />
    </div>
    <div class="v3-field">
      <span id="v3-range">{strings.videoRange}</span>
      <Select
        class="v3-select"
        labelledby="v3-range"
        value={part ? 'part' : 'whole'}
        disabled={busy}
        options={[
          {
            value: 'whole',
            label: strings.videoRangeWhole.replace('{seconds}', String(round(duration))),
          },
          { value: 'part', label: strings.videoRangePart },
        ]}
        onchange={(e) => (part = e.currentTarget.value === 'part')}
        data-testid="video-range"
      />
    </div>
    {#if part}
      <div class="v3-pair">
        <label class="v3-field"
          >{strings.videoFrom}
          <input
            type="number"
            min="0"
            max={duration}
            step="0.1"
            disabled={busy}
            bind:value={from}
            data-testid="video-from"
          /></label
        >
        <label class="v3-field"
          >{strings.videoTo}
          <input
            type="number"
            min="0"
            max={duration}
            step="0.1"
            disabled={busy}
            bind:value={to}
            data-testid="video-to"
          /></label
        >
      </div>
      {#if !rangeOk}
        <p class="v3-failure" role="alert">{strings.videoErrorRange}</p>
      {/if}
    {/if}
    {#if offered && offered.length === 0}
      <p class="v3-notice" role="status" data-testid="video-none">{strings.videoNoFormat}</p>
    {:else}
      <div class="v3-field">
        <span id="v3-format">{strings.renderFormat}</span>
        <Select
          class="v3-select"
          labelledby="v3-format"
          value={format}
          disabled={busy || !offered}
          options={(offered ?? []).map((f) => ({
            value: f.id as VideoFormatId | '',
            label: LABELS[f.id],
          }))}
          onchange={(e) => (format = e.currentTarget.value as VideoFormatId)}
          data-testid="video-format"
        />
      </div>
      {#if seconds > GIF_MAX_SECONDS}
        <p class="v3-hint">{strings.videoGifShort.replace('{seconds}', String(GIF_MAX_SECONDS))}</p>
      {/if}
    {/if}
    <label class="v3-check"
      ><input
        type="checkbox"
        disabled={busy}
        bind:checked={ground}
        data-testid="video-ground"
      />{strings.renderGround}</label
    >
    {#if busy}
      <div
        class="v3-progress"
        role="progressbar"
        aria-label={strings.videoProgress}
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={percent}
        data-testid="video-progress"
      >
        <div class="v3-bar" style:width="{percent}%"></div>
      </div>
    {/if}
    {#if failure}
      <p class="v3-failure" role="alert">{failure}</p>
    {/if}
    <div class="v3-actions" aria-live="polite">
      <button
        type="button"
        class="v3-button v3-primary"
        disabled={!canExport}
        onclick={start}
        data-testid="video-start"
        >{busy
          ? strings.videoWorking.replace('{percent}', String(percent))
          : strings.videoStart}</button
      >
      <button type="button" class="v3-button" onclick={cancel} data-testid="video-cancel"
        >{strings.renderCancel}</button
      >
    </div>
  </div>
</div>

<style>
  .v3-backdrop {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: var(--color-bg-overlay);
    z-index: 20;
  }
  .v3-dialog {
    width: min(380px, calc(100% - 32px));
    padding: 16px;
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-modal-strong);
    display: grid;
    gap: 8px;
  }
  h2 {
    margin: 0 0 4px;
    font-size: var(--text-md);
  }
  .v3-field {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    font-size: var(--text-sm);
  }
  .v3-pair {
    display: grid;
    gap: 8px;
  }
  .v3-field :global(.v3-select) {
    width: 190px;
  }
  .v3-field input {
    width: 96px;
    padding: 4px 6px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .v3-check,
  .v3-check input {
    cursor: pointer;
  }
  .v3-check {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--text-sm);
  }
  .v3-notice,
  .v3-hint {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }
  .v3-failure {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--danger);
  }
  .v3-progress {
    height: 6px;
    border-radius: var(--radius-sm);
    background: var(--bg-hover);
    overflow: hidden;
  }
  .v3-bar {
    height: 100%;
    background: var(--accent);
  }
  .v3-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 8px;
  }
  .v3-button {
    padding: 4px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .v3-button:hover:not(:disabled) {
    background: var(--bg-hover);
  }
  .v3-primary,
  .v3-primary:hover:not(:disabled) {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--color-btn-primary-text);
  }
</style>
