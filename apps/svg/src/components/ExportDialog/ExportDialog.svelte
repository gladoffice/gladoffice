<script module lang="ts">
  import { untrack } from 'svelte'
  import { on } from 'svelte/events'
  import { t, translateMessage } from '../../i18n'
  import { exportAnimatedSvg } from '../../io/animated-svg-export'
  import { captureFrames, FrameCaptureAbortError, frameSize, frameTimes } from '../../io/frame-capture'
  import { exportLottie } from '../../io/lottie-export'
  import { serializeProject } from '../../io/project-file'
  import { exportStaticSvg } from '../../io/svg-export'
  import type { Project } from '../../model/types'
  import { browserRasterizer, platform } from '../../platform'
  import type { FfmpegInfo, VideoFormat, VideoStage } from '../../platform/video'
  import { useModeStore } from '../../store/mode'

  type ExportFormat = 'animated-svg' | 'static-svg' | 'project-json' | 'lottie' | 'video'
  type TextExportFormat = Exclude<ExportFormat, 'video'>
  type VideoBackgroundMode = 'project' | 'transparent' | 'custom'

  /** Frame capture is one more stage in front of the encoder's own stages. */
  type VideoJob = { stage: VideoStage | 'rendering'; done: number; total: number }

  const FORMAT_DETAILS: Record<TextExportFormat, { extension: string; mimeType: string; labelKey: string }> = {
    'animated-svg': { extension: '.svg', mimeType: 'image/svg+xml', labelKey: 'export.animatedSvg' },
    'static-svg': { extension: '.svg', mimeType: 'image/svg+xml', labelKey: 'export.staticSvg' },
    'project-json': { extension: '.svg-editor.json', mimeType: 'application/json', labelKey: 'export.projectJson' },
    lottie: { extension: '.json', mimeType: 'application/json', labelKey: 'export.lottie' },
  }

  const VIDEO_DETAILS: Record<VideoFormat, { extension: string; mimeType: string; labelKey: string }> = {
    mp4: { extension: '.mp4', mimeType: 'video/mp4', labelKey: 'export.video.mp4' },
    gif: { extension: '.gif', mimeType: 'image/gif', labelKey: 'export.video.gif' },
  }

  const TEXT_FORMATS = Object.keys(FORMAT_DETAILS) as TextExportFormat[]

  const VIDEO_SCALES = [1, 2, 3]

  const STAGE_KEYS: Record<VideoJob['stage'], string> = {
    rendering: 'export.video.stage.rendering',
    writing: 'export.video.stage.writing',
    palette: 'export.video.stage.palette',
    encoding: 'export.video.stage.encoding',
  }

  function filenameStem(name: string): string {
    const cleaned = name.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ')
    return cleaned || t('export.untitled')
  }

  function filenameWithExtension(filename: string, extension: string): string {
    const stem = filename
      .trim()
      .replace(/\.svg-editor\.json$/i, '')
      .replace(/\.json$/i, '')
      .replace(/\.svg$/i, '')
      .replace(/\.mp4$/i, '')
      .replace(/\.gif$/i, '')
    return `${filenameStem(stem)}${extension}`
  }

  function baseName(path: string): string {
    const separator = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
    return separator === -1 ? path : path.slice(separator + 1)
  }

  function byteSize(bytes: number): string {
    if (bytes < 1024) return t('export.size.bytes', { size: bytes })
    if (bytes < 1024 * 1024) return t('export.size.kilobytes', { size: (bytes / 1024).toFixed(1) })
    return t('export.size.megabytes', { size: (bytes / (1024 * 1024)).toFixed(1) })
  }

  function escapeHtml(value: string): string {
    return value
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
  }

  function jsonPreview(contents: string): string {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html{color-scheme:dark}body{margin:0;padding:20px;color:#e6e9ef;background:#14171d;font:12px/1.55 ui-monospace,monospace;white-space:pre-wrap}pre{margin:0}</style></head><body><pre>${escapeHtml(contents)}</pre></body></html>`
  }

  function svgPreview(contents: string): string {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{width:100%;height:100%;margin:0;overflow:hidden;background:#fff}body{display:grid;place-items:center}svg{display:block;width:100%;height:100%}</style></head><body>${contents}</body></html>`
  }

  /** The Rust command rejects with `{ kind, message }`; a cancel is not a failure. */
  function videoErrorStatus(error: unknown): string {
    if (error instanceof FrameCaptureAbortError) return t('export.video.cancelled')
    const kind = typeof error === 'object' && error !== null && 'kind' in error
      ? String((error as { kind: unknown }).kind)
      : ''
    if (kind === 'cancelled') return t('export.video.cancelled')
    if (kind === 'ffmpeg-missing') return t('export.video.ffmpegMissing')
    return t('export.video.failed', { message: error instanceof Error ? error.message : String(error) })
  }

  async function copyText(contents: string): Promise<void> {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(contents)
      return
    }
    const textarea = document.createElement('textarea')
    textarea.value = contents
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const copied = document.execCommand('copy')
    textarea.remove()
    if (!copied) throw new Error('Clipboard access is unavailable.')
  }

  function downloadText(contents: string, filename: string, mimeType: string): void {
    const url = URL.createObjectURL(new Blob([contents], { type: mimeType }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }
</script>

<script lang="ts">
  let { project, currentTime, onClose }: { project: Project; currentTime: number; onClose(): void } = $props()

  // Design mode has no animation on screen, so it opens on the static export.
  let format = $state<ExportFormat>(useModeStore.getState().mode === 'design' ? 'static-svg' : 'animated-svg')
  let loop = $state(true)
  let filename = $state(untrack(() => `${filenameStem(project.name)}.svg`))
  let videoFormat = $state<VideoFormat>('mp4')
  let videoScale = $state(1)
  let backgroundMode = $state<VideoBackgroundMode>('project')
  let customBackground = $state(untrack(() => project.background))
  let ffmpeg = $state<FfmpegInfo | null>(null)
  let job = $state<VideoJob | null>(null)
  let videoAbort: AbortController | null = null

  // Video export shells out to ffmpeg, which only the desktop build can reach.
  const videoSupported = platform.isDesktop
  const busy = $derived(job !== null)
  const lottieExport = $derived(exportLottie(project))
  const contents = $derived.by(() => {
    if (format === 'animated-svg') return exportAnimatedSvg(project, { loop })
    if (format === 'static-svg' || format === 'video') return exportStaticSvg(project, currentTime)
    if (format === 'lottie') return JSON.stringify(lottieExport.lottie, null, 2)
    return serializeProject(project)
  })
  // A status message stays until the exported contents change.
  let status = $derived.by(() => {
    void contents
    return ''
  })
  const details = $derived(format === 'video' ? VIDEO_DETAILS[videoFormat] : FORMAT_DETAILS[format])
  const preview = $derived(format === 'project-json' || format === 'lottie' ? jsonPreview(contents) : svgPreview(contents))
  const size = $derived(new Blob([contents]).size)
  const videoSize = $derived(frameSize(project, videoScale))
  const videoFrames = $derived(frameTimes(project).length)
  const videoBackground = $derived.by(() => {
    if (backgroundMode === 'transparent') return videoFormat === 'gif' ? null : project.background
    return backgroundMode === 'custom' ? customBackground : project.background
  })
  const percent = $derived(job && job.total > 0 ? Math.round((job.done / job.total) * 100) : 0)

  $effect(() => on(window, 'keydown', (event) => {
    if (event.key !== 'Escape') return
    // While an export runs, Escape stops it instead of throwing it away.
    if (videoAbort) videoAbort.abort()
    else onClose()
  }))

  // Closing the dialog mid-export stops the capture and kills ffmpeg.
  $effect(() => () => videoAbort?.abort())

  $effect(() => {
    if (!videoSupported || format !== 'video' || ffmpeg) return
    let active = true
    void import('../../platform/video')
      .then((module) => module.checkFfmpeg())
      .then((info) => { if (active) ffmpeg = info })
      .catch(() => { if (active) ffmpeg = { available: false, path: null, version: null } })
    return () => { active = false }
  })

  function chooseFormat(nextFormat: ExportFormat) {
    format = nextFormat
    const extension = nextFormat === 'video'
      ? VIDEO_DETAILS[videoFormat].extension
      : FORMAT_DETAILS[nextFormat].extension
    filename = filenameWithExtension(filename, extension)
  }

  function chooseVideoFormat(nextFormat: VideoFormat) {
    videoFormat = nextFormat
    // MP4 has no alpha channel, so a transparent choice cannot survive it.
    if (nextFormat === 'mp4' && backgroundMode === 'transparent') backgroundMode = 'project'
    filename = filenameWithExtension(filename, VIDEO_DETAILS[nextFormat].extension)
  }

  async function exportVideo() {
    // The controller is also the re-entry guard: the save dialog is open before
    // the progress bar appears, and a second click must not start a second run.
    if (videoAbort) return
    const target = filenameWithExtension(filename, VIDEO_DETAILS[videoFormat].extension)
    const controller = new AbortController()
    videoAbort = controller
    status = ''
    try {
      const video = await import('../../platform/video')
      const outPath = await platform.chooseSavePath({
        suggestedName: target,
        filters: [{ name: t(VIDEO_DETAILS[videoFormat].labelKey), extensions: [videoFormat] }],
      })
      if (!outPath) return
      job = { stage: 'rendering', done: 0, total: videoFrames }
      const frames = await captureFrames(
        project,
        { scale: videoScale, background: videoBackground, rasterize: browserRasterizer, signal: controller.signal },
        (done, total) => { job = { stage: 'rendering', done, total } },
      )
      const outcome = await video.encodeVideo({
        frames,
        fps: project.fps,
        format: videoFormat,
        outPath,
        width: videoSize.width,
        height: videoSize.height,
        signal: controller.signal,
        onProgress: (progress) => { job = progress },
      })
      status = t('export.video.saved', { name: baseName(outcome.outPath) })
    } catch (error) {
      status = videoErrorStatus(error)
    } finally {
      videoAbort = null
      job = null
    }
  }

  function download() {
    const target = filenameWithExtension(filename, details.extension)
    if (!platform.isDesktop) {
      downloadText(contents, target, details.mimeType)
      status = t('export.downloadStarted')
      return
    }
    // The desktop shell writes through a native save dialog instead.
    void platform
      .saveFileAs({
        suggestedName: target,
        filters: [{ name: t(details.labelKey), extensions: [details.extension.replace(/^\./, '')] }],
        text: contents,
      })
      .then((handle) => { status = handle ? t('export.saved', { name: handle.name }) : '' })
      .catch(() => { status = t('export.saveFailed') })
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="export-dialog-backdrop"
  onmousedown={(event) => {
    if (event.target === event.currentTarget && !busy) onClose()
  }}
>
  <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
  <section class="export-dialog" role="dialog" aria-modal="true" aria-labelledby="export-dialog-title">
    <header class="export-dialog-header">
      <div>
        <h1 id="export-dialog-title">{t('export.title')}</h1>
        <p>{t('export.description')}</p>
      </div>
      <button
        class="export-dialog-close"
        type="button"
        aria-label={t('export.close')}
        onclick={onClose}
        {@attach (button) => button.focus()}
      >{t('export.closeButton')}</button>
    </header>

    <div class="export-dialog-tabs" role="tablist" aria-label={t('export.format')}>
      {#each TEXT_FORMATS as option (option)}
        <button
          type="button"
          role="tab"
          aria-selected={format === option}
          class={format === option ? 'is-active' : undefined}
          disabled={busy}
          onclick={() => chooseFormat(option)}
        >{t(FORMAT_DETAILS[option].labelKey)}</button>
      {/each}
      {#if videoSupported}
        <button
          type="button"
          role="tab"
          aria-selected={format === 'video'}
          class={format === 'video' ? 'is-active' : undefined}
          onclick={() => chooseFormat('video')}
        >{t('export.video')}</button>
      {/if}
    </div>

    <div class="export-dialog-body">
      <div class="export-dialog-options">
        <label class="export-filename-field">
          <span>{t('export.filename')}</span>
          <input type="text" bind:value={filename} spellcheck="false" disabled={busy} />
        </label>

        {#if format === 'video'}
          <div class="export-video-field">
            <span>{t('export.format')}</span>
            <div class="export-segmented" role="radiogroup" aria-label={t('export.format')}>
              {#each ['mp4', 'gif'] as const as option (option)}
                <button
                  type="button"
                  role="radio"
                  aria-checked={videoFormat === option}
                  class={videoFormat === option ? 'is-active' : undefined}
                  disabled={busy}
                  onclick={() => chooseVideoFormat(option)}
                >{t(VIDEO_DETAILS[option].labelKey)}</button>
              {/each}
            </div>
          </div>

          <div class="export-video-field">
            <span>{t('export.video.scale')}</span>
            <div class="export-segmented" role="radiogroup" aria-label={t('export.video.scale')}>
              {#each VIDEO_SCALES as option (option)}
                <button
                  type="button"
                  role="radio"
                  aria-checked={videoScale === option}
                  class={videoScale === option ? 'is-active' : undefined}
                  disabled={busy}
                  onclick={() => { videoScale = option }}
                >{t('export.video.scaleOption', { scale: option })}</button>
              {/each}
            </div>
          </div>

          <div class="export-video-field">
            <span>{t('export.video.background')}</span>
            <div class="export-video-background">
              <select bind:value={backgroundMode} disabled={busy}>
                <option value="project">{t('export.video.backgroundProject')}</option>
                <option value="transparent" disabled={videoFormat === 'mp4'}>{t('export.video.backgroundTransparent')}</option>
                <option value="custom">{t('export.video.backgroundCustom')}</option>
              </select>
              {#if backgroundMode === 'custom'}
                <input type="color" aria-label={t('export.video.backgroundColorAria')} bind:value={customBackground} disabled={busy} />
              {/if}
            </div>
            {#if videoFormat === 'mp4'}<small>{t('export.video.transparentGifOnly')}</small>{/if}
          </div>

          <div class="export-file-meta">
            <span>{t('export.video.output')}</span>
            <output>{t('export.video.outputSummary', { width: videoSize.width, height: videoSize.height, frames: videoFrames, fps: project.fps })}</output>
          </div>

          <p class={['export-video-note', ffmpeg && !ffmpeg.available && 'is-error']}>
            {ffmpeg === null
              ? t('export.video.checking')
              : ffmpeg.available
                ? t('export.video.ffmpegReady', { version: ffmpeg.version ?? 'ffmpeg' })
                : t('export.video.ffmpegMissing')}
          </p>
        {:else}
          <label class={['export-loop-option', format !== 'animated-svg' && 'is-disabled']}>
            <input type="checkbox" bind:checked={loop} disabled={format !== 'animated-svg'} />
            <span><strong>{t('export.loop')}</strong><small>{t('export.loopHint')}</small></span>
          </label>

          <div class="export-file-meta">
            <span>{t('export.fileSize')}</span>
            <output>{byteSize(size)}</output>
          </div>
          {#if format === 'lottie' && lottieExport.warnings.length > 0}
            <div class="export-warning-list" role="status">
              <strong>{t('export.warnings')}</strong>
              <ul>
                {#each lottieExport.warningMessages as warning, index (`${warning.key}-${index}`)}
                  <li>{translateMessage(warning)}</li>
                {/each}
              </ul>
            </div>
          {/if}
          {#if !videoSupported}<p class="export-video-note">{t('export.video.webHint')}</p>{/if}
        {/if}
      </div>

      <div class="export-preview">
        <div class="export-preview-heading">
          <strong>{t('export.preview')}</strong>
          <span>{t(format === 'project-json' || format === 'lottie' ? 'export.source' : 'export.live')}</span>
        </div>
        <iframe title={t('export.previewAria')} sandbox="" srcdoc={preview}></iframe>
      </div>
    </div>

    <footer class="export-dialog-footer">
      {#if job}
        <div class="export-video-progress">
          <span>{t(STAGE_KEYS[job.stage], { done: job.done, total: job.total })}</span>
          <div
            class="export-progress-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label={t('export.video.export')}
          >
            <div class="export-progress-bar" style:width="{percent}%"></div>
          </div>
        </div>
      {:else}
        <span class="export-dialog-status" role="status">{status}</span>
      {/if}
      <div>
        {#if format === 'video'}
          {#if job}
            <button class="export-action-secondary" type="button" onclick={() => videoAbort?.abort()}>{t('export.video.cancel')}</button>
          {:else}
            <button
              class="export-action-primary"
              type="button"
              disabled={ffmpeg !== null && !ffmpeg.available}
              onclick={() => void exportVideo()}
            >{t('export.video.export')}</button>
          {/if}
        {:else}
          <button
            class="export-action-secondary"
            type="button"
            onclick={() => {
              void copyText(contents)
                .then(() => { status = t('export.copied') })
                .catch(() => { status = t('export.copyFailed') })
            }}
          >{t('export.copy')}</button>
          <button class="export-action-primary" type="button" onclick={download}>{t('export.download')}</button>
        {/if}
      </div>
    </footer>
  </section>
</div>
