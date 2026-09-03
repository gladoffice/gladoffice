import { useEffect, useMemo, useRef, useState } from 'react'
import { t, translateMessage } from '../../i18n'
import { exportAnimatedSvg } from '../../io/animated-svg-export'
import { exportLottie } from '../../io/lottie-export'
import { serializeProject } from '../../io/project-file'
import { exportStaticSvg } from '../../io/svg-export'
import type { Project } from '../../model/types'
import { platform } from '../../platform'

type ExportFormat = 'animated-svg' | 'static-svg' | 'project-json' | 'lottie'

interface ExportDialogProps {
  project: Project
  currentTime: number
  onClose(): void
}

const FORMAT_DETAILS: Record<ExportFormat, { extension: string; mimeType: string; labelKey: string }> = {
  'animated-svg': { extension: '.svg', mimeType: 'image/svg+xml', labelKey: 'export.animatedSvg' },
  'static-svg': { extension: '.svg', mimeType: 'image/svg+xml', labelKey: 'export.staticSvg' },
  'project-json': { extension: '.svgmotion.json', mimeType: 'application/json', labelKey: 'export.projectJson' },
  lottie: { extension: '.json', mimeType: 'application/json', labelKey: 'export.lottie' },
}

function filenameStem(name: string): string {
  const cleaned = name.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ')
  return cleaned || t('export.untitled')
}

function filenameWithExtension(filename: string, extension: string): string {
  const stem = filename
    .trim()
    .replace(/\.svgmotion\.json$/i, '')
    .replace(/\.json$/i, '')
    .replace(/\.svg$/i, '')
  return `${filenameStem(stem)}${extension}`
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
  const [format, setFormat] = useState<ExportFormat>('animated-svg')
  const [loop, setLoop] = useState(true)
  const [filename, setFilename] = useState(`${filenameStem(project.name)}.svg`)
  const [status, setStatus] = useState('')
  const closeButton = useRef<HTMLButtonElement>(null)
  const lottieExport = useMemo(() => exportLottie(project), [project])

  const contents = useMemo(() => {
    if (format === 'animated-svg') return exportAnimatedSvg(project, { loop })
    if (format === 'static-svg') return exportStaticSvg(project, currentTime)
    if (format === 'lottie') return JSON.stringify(lottieExport.lottie, null, 2)
    return serializeProject(project)
  }, [currentTime, format, loop, lottieExport, project])
  const details = FORMAT_DETAILS[format]
  const preview = format === 'project-json' || format === 'lottie'
    ? jsonPreview(contents)
    : svgPreview(contents)
  const size = useMemo(() => new Blob([contents]).size, [contents])

  useEffect(() => {
    closeButton.current?.focus()
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  useEffect(() => setStatus(''), [contents])

  const chooseFormat = (nextFormat: ExportFormat) => {
    setFormat(nextFormat)
    setFilename((value) => filenameWithExtension(value, FORMAT_DETAILS[nextFormat].extension))
  }

  return (
    <div
      className="export-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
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
            onClick={() => chooseFormat('animated-svg')}
          >
            {t('export.animatedSvg')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={format === 'static-svg'}
            className={format === 'static-svg' ? 'is-active' : undefined}
            onClick={() => chooseFormat('static-svg')}
          >
            {t('export.staticSvg')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={format === 'project-json'}
            className={format === 'project-json' ? 'is-active' : undefined}
            onClick={() => chooseFormat('project-json')}
          >
            {t('export.projectJson')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={format === 'lottie'}
            className={format === 'lottie' ? 'is-active' : undefined}
            onClick={() => chooseFormat('lottie')}
          >
            {t('export.lottie')}
          </button>
        </div>

        <div className="export-dialog-body">
          <div className="export-dialog-options">
            <label className="export-filename-field">
              <span>{t('export.filename')}</span>
              <input
                type="text"
                value={filename}
                spellCheck="false"
                onChange={(event) => setFilename(event.target.value)}
              />
            </label>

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
          <span className="export-dialog-status" role="status">{status}</span>
          <div>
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
          </div>
        </footer>
      </section>
    </div>
  )
}
