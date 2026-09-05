import { useEffect, useMemo, useRef, useState } from 'react'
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

interface ExportDialogProps {
  project: Project
  currentTime: number
  onClose(): void
}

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
    .replace(/\.svgmotion\.json$/i, '')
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

export function ExportDialog({ project, currentTime, onClose }: ExportDialogProps) {
  // Design mode has no animation on screen, so it opens on the static export.
  const [format, setFormat] = useState<ExportFormat>(
    () => useModeStore.getState().mode === 'design' ? 'static-svg' : 'animated-svg',
  )
  const [loop, setLoop] = useState(true)
  const [filename, setFilename] = useState(`${filenameStem(project.name)}.svg`)
  const [status, setStatus] = useState('')
  const [videoFormat, setVideoFormat] = useState<VideoFormat>('mp4')
  const [videoScale, setVideoScale] = useState(1)
  const [backgroundMode, setBackgroundMode] = useState<VideoBackgroundMode>('project')
  const [customBackground, setCustomBackground] = useState(project.background)
  const [ffmpeg, setFfmpeg] = useState<FfmpegInfo | null>(null)
  const [job, setJob] = useState<VideoJob | null>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const videoAbort = useRef<AbortController | null>(null)
  const lottieExport = useMemo(() => exportLottie(project), [project])

  // Video export shells out to ffmpeg, which only the desktop build can reach.
  const videoSupported = platform.isDesktop
  const busy = job !== null

  const contents = useMemo(() => {
    if (format === 'animated-svg') return exportAnimatedSvg(project, { loop })
    if (format === 'static-svg' || format === 'video') return exportStaticSvg(project, currentTime)
    if (format === 'lottie') return JSON.stringify(lottieExport.lottie, null, 2)
    return serializeProject(project)
  }, [currentTime, format, loop, lottieExport, project])
  const details = format === 'video' ? VIDEO_DETAILS[videoFormat] : FORMAT_DETAILS[format]
  const preview = format === 'project-json' || format === 'lottie'
    ? jsonPreview(contents)
    : svgPreview(contents)
  const size = useMemo(() => new Blob([contents]).size, [contents])

  const videoSize = useMemo(() => frameSize(project, videoScale), [project, videoScale])
  const videoFrames = useMemo(() => frameTimes(project).length, [project])
  const videoBackground = useMemo(() => {
    if (backgroundMode === 'transparent') return videoFormat === 'gif' ? null : project.background
    return backgroundMode === 'custom' ? customBackground : project.background
  }, [backgroundMode, customBackground, project.background, videoFormat])

  useEffect(() => {
    closeButton.current?.focus()
  }, [])

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // While an export runs, Escape stops it instead of throwing it away.
      if (videoAbort.current) videoAbort.current.abort()
      else onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  // Closing the dialog mid-export stops the capture and kills ffmpeg.
  useEffect(() => () => videoAbort.current?.abort(), [])

  useEffect(() => setStatus(''), [contents])

  useEffect(() => {
    if (!videoSupported || format !== 'video' || ffmpeg) return undefined
    let active = true
    void import('../../platform/video')
      .then((module) => module.checkFfmpeg())
      .then((info) => { if (active) setFfmpeg(info) })
      .catch(() => { if (active) setFfmpeg({ available: false, path: null, version: null }) })
    return () => { active = false }
  }, [ffmpeg, format, videoSupported])

  const chooseFormat = (nextFormat: ExportFormat) => {
    setFormat(nextFormat)
    const extension = nextFormat === 'video'
      ? VIDEO_DETAILS[videoFormat].extension
      : FORMAT_DETAILS[nextFormat].extension
    setFilename((value) => filenameWithExtension(value, extension))
  }

  const chooseVideoFormat = (nextFormat: VideoFormat) => {
    setVideoFormat(nextFormat)
    // MP4 has no alpha channel, so a transparent choice cannot survive it.
    if (nextFormat === 'mp4' && backgroundMode === 'transparent') setBackgroundMode('project')
    setFilename((value) => filenameWithExtension(value, VIDEO_DETAILS[nextFormat].extension))
  }

  const exportVideo = async () => {
    // The ref is also the re-entry guard: the save dialog is open before the
    // progress bar appears, and a second click must not start a second run.
    if (videoAbort.current) return
    const target = filenameWithExtension(filename, VIDEO_DETAILS[videoFormat].extension)
    const controller = new AbortController()
    videoAbort.current = controller
    setStatus('')
    try {
      const video = await import('../../platform/video')
      const outPath = await platform.chooseSavePath({
        suggestedName: target,
        filters: [{ name: t(VIDEO_DETAILS[videoFormat].labelKey), extensions: [videoFormat] }],
      })
      if (!outPath) return
      setJob({ stage: 'rendering', done: 0, total: videoFrames })
      const frames = await captureFrames(
        project,
        { scale: videoScale, background: videoBackground, rasterize: browserRasterizer, signal: controller.signal },
        (done, total) => setJob({ stage: 'rendering', done, total }),
      )
      const outcome = await video.encodeVideo({
        frames,
        fps: project.fps,
        format: videoFormat,
        outPath,
        width: videoSize.width,
        height: videoSize.height,
        signal: controller.signal,
        onProgress: setJob,
      })
      setStatus(t('export.video.saved', { name: baseName(outcome.outPath) }))
    } catch (error) {
      setStatus(videoErrorStatus(error))
    } finally {
      videoAbort.current = null
      setJob(null)
    }
  }

  const percent = job && job.total > 0 ? Math.round((job.done / job.total) * 100) : 0

  return (
    <div
      className="export-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <section
        className="export-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-dialog-title"
      >
        <header className="export-dialog-header">
          <div>
            <h1 id="export-dialog-title">{t('export.title')}</h1>
            <p>{t('export.description')}</p>
          </div>
          <button
            ref={closeButton}
            className="export-dialog-close"
            type="button"
            aria-label={t('export.close')}
            onClick={onClose}
          >
            {t('export.closeButton')}
          </button>
        </header>

        <div className="export-dialog-tabs" role="tablist" aria-label={t('export.format')}>
          <button
            type="button"
            role="tab"
            aria-selected={format === 'animated-svg'}
            className={format === 'animated-svg' ? 'is-active' : undefined}
            disabled={busy}
            onClick={() => chooseFormat('animated-svg')}
          >
            {t('export.animatedSvg')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={format === 'static-svg'}
            className={format === 'static-svg' ? 'is-active' : undefined}
            disabled={busy}
            onClick={() => chooseFormat('static-svg')}
          >
            {t('export.staticSvg')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={format === 'project-json'}
            className={format === 'project-json' ? 'is-active' : undefined}
            disabled={busy}
            onClick={() => chooseFormat('project-json')}
          >
            {t('export.projectJson')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={format === 'lottie'}
            className={format === 'lottie' ? 'is-active' : undefined}
            disabled={busy}
            onClick={() => chooseFormat('lottie')}
          >
            {t('export.lottie')}
          </button>
          {videoSupported && (
            <button
              type="button"
              role="tab"
              aria-selected={format === 'video'}
              className={format === 'video' ? 'is-active' : undefined}
              onClick={() => chooseFormat('video')}
            >
              {t('export.video')}
            </button>
          )}
        </div>

        <div className="export-dialog-body">
          <div className="export-dialog-options">
            <label className="export-filename-field">
              <span>{t('export.filename')}</span>
              <input
                type="text"
                value={filename}
                spellCheck="false"
                disabled={busy}
                onChange={(event) => setFilename(event.target.value)}
              />
            </label>

            {format === 'video' ? (
              <>
                <div className="export-video-field">
                  <span>{t('export.format')}</span>
                  <div className="export-segmented" role="radiogroup" aria-label={t('export.format')}>
                    {(['mp4', 'gif'] as const).map((option) => (
                      <button
                        key={option}
                        type="button"
                        role="radio"
                        aria-checked={videoFormat === option}
                        className={videoFormat === option ? 'is-active' : undefined}
                        disabled={busy}
                        onClick={() => chooseVideoFormat(option)}
                      >
                        {t(VIDEO_DETAILS[option].labelKey)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="export-video-field">
                  <span>{t('export.video.scale')}</span>
                  <div className="export-segmented" role="radiogroup" aria-label={t('export.video.scale')}>
                    {VIDEO_SCALES.map((option) => (
                      <button
                        key={option}
                        type="button"
                        role="radio"
                        aria-checked={videoScale === option}
                        className={videoScale === option ? 'is-active' : undefined}
                        disabled={busy}
                        onClick={() => setVideoScale(option)}
                      >
                        {t('export.video.scaleOption', { scale: option })}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="export-video-field">
                  <span>{t('export.video.background')}</span>
                  <div className="export-video-background">
                    <select
                      value={backgroundMode}
                      disabled={busy}
                      onChange={(event) => setBackgroundMode(event.target.value as VideoBackgroundMode)}
                    >
                      <option value="project">{t('export.video.backgroundProject')}</option>
                      <option value="transparent" disabled={videoFormat === 'mp4'}>
                        {t('export.video.backgroundTransparent')}
                      </option>
                      <option value="custom">{t('export.video.backgroundCustom')}</option>
                    </select>
                    {backgroundMode === 'custom' && (
                      <input
                        type="color"
                        aria-label={t('export.video.backgroundColorAria')}
                        value={customBackground}
                        disabled={busy}
                        onChange={(event) => setCustomBackground(event.target.value)}
                      />
                    )}
                  </div>
                  {videoFormat === 'mp4' && <small>{t('export.video.transparentGifOnly')}</small>}
                </div>

                <div className="export-file-meta">
                  <span>{t('export.video.output')}</span>
                  <output>
                    {t('export.video.outputSummary', {
                      width: videoSize.width,
                      height: videoSize.height,
                      frames: videoFrames,
                      fps: project.fps,
                    })}
                  </output>
                </div>

                <p className={`export-video-note${ffmpeg && !ffmpeg.available ? ' is-error' : ''}`}>
                  {ffmpeg === null
                    ? t('export.video.checking')
                    : ffmpeg.available
                      ? t('export.video.ffmpegReady', { version: ffmpeg.version ?? 'ffmpeg' })
                      : t('export.video.ffmpegMissing')}
                </p>
              </>
            ) : (
              <>
                <label className={`export-loop-option${format !== 'animated-svg' ? ' is-disabled' : ''}`}>
                  <input
                    type="checkbox"
                    checked={loop}
                    disabled={format !== 'animated-svg'}
                    onChange={(event) => setLoop(event.target.checked)}
                  />
                  <span>
                    <strong>{t('export.loop')}</strong>
                    <small>{t('export.loopHint')}</small>
                  </span>
                </label>

                <div className="export-file-meta">
                  <span>{t('export.fileSize')}</span>
                  <output>{byteSize(size)}</output>
                </div>
                {format === 'lottie' && lottieExport.warnings.length > 0 && (
                  <div className="export-warning-list" role="status">
                    <strong>{t('export.warnings')}</strong>
                    <ul>
                      {lottieExport.warningMessages.map((warning, index) => <li key={`${warning.key}-${index}`}>{translateMessage(warning)}</li>)}
                    </ul>
                  </div>
                )}
                {!videoSupported && <p className="export-video-note">{t('export.video.webHint')}</p>}
              </>
            )}
          </div>

          <div className="export-preview">
            <div className="export-preview-heading">
              <strong>{t('export.preview')}</strong>
              <span>{t(format === 'project-json' || format === 'lottie' ? 'export.source' : 'export.live')}</span>
            </div>
            <iframe title={t('export.previewAria')} sandbox="" srcDoc={preview} />
          </div>
        </div>

        <footer className="export-dialog-footer">
          {job ? (
            <div className="export-video-progress">
              <span>{t(STAGE_KEYS[job.stage], { done: job.done, total: job.total })}</span>
              <div
                className="export-progress-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                aria-label={t('export.video.export')}
              >
                <div className="export-progress-bar" style={{ width: `${percent}%` }} />
              </div>
            </div>
          ) : (
            <span className="export-dialog-status" role="status">{status}</span>
          )}
          <div>
            {format === 'video' ? (
              job ? (
                <button
                  className="export-action-secondary"
                  type="button"
                  onClick={() => videoAbort.current?.abort()}
                >
                  {t('export.video.cancel')}
                </button>
              ) : (
                <button
                  className="export-action-primary"
                  type="button"
                  disabled={ffmpeg !== null && !ffmpeg.available}
                  onClick={() => void exportVideo()}
                >
                  {t('export.video.export')}
                </button>
              )
            ) : (
              <>
                <button
                  className="export-action-secondary"
                  type="button"
                  onClick={() => {
                    void copyText(contents)
                      .then(() => setStatus(t('export.copied')))
                      .catch(() => setStatus(t('export.copyFailed')))
                  }}
                >
                  {t('export.copy')}
                </button>
                <button
                  className="export-action-primary"
                  type="button"
                  onClick={() => {
                    const target = filenameWithExtension(filename, details.extension)
                    if (!platform.isDesktop) {
                      downloadText(contents, target, details.mimeType)
                      setStatus(t('export.downloadStarted'))
                      return
                    }
                    // The desktop shell writes through a native save dialog instead.
                    void platform
                      .saveFileAs({
                        suggestedName: target,
                        filters: [{ name: t(details.labelKey), extensions: [details.extension.replace(/^\./, '')] }],
                        text: contents,
                      })
                      .then((handle) => setStatus(handle ? t('export.saved', { name: handle.name }) : ''))
                      .catch(() => setStatus(t('export.saveFailed')))
                  }}
                >
                  {t('export.download')}
                </button>
              </>
            )}
          </div>
        </footer>
      </section>
    </div>
  )
}
