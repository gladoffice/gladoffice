import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  PageThumbnail,
  pageHeight,
  languageName,
  localized,
  useLocale,
  useT,
  type Template,
  type TemplateMeta,
} from '@artboard/editor'
import { categoryLabel } from '@artboard/templates'

/**
 * Look before you leap: a large preview of every page with the facts that
 * matter (size, pages, language, how many photos you'll need to add).
 */
export function TemplatePreview({
  meta,
  template,
  busy,
  onUse,
  onClose,
}: {
  meta: TemplateMeta
  template: Template | null
  busy: boolean
  onUse: () => void
  onClose: () => void
}) {
  const t = useT()
  const [locale] = useLocale()
  const loc = localized(template ?? meta, locale)
  const [page, setPage] = useState(0)
  const stageRef = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState({ w: 0, h: 0 })
  const pages = template?.pages ?? []

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight') setPage((p) => Math.min(pages.length - 1, p + 1))
      else if (e.key === 'ArrowLeft') setPage((p) => Math.max(0, p - 1))
      else if (e.key === 'Enter' && !busy) onUse()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pages.length, busy])

  useEffect(() => {
    const node = stageRef.current
    if (!node) return
    const ro = new ResizeObserver(() => setStage({ w: node.clientWidth, h: node.clientHeight }))
    ro.observe(node)
    return () => ro.disconnect()
  }, [])

  const currentPage = template ? pages[Math.min(page, pages.length - 1)] : undefined
  const longPage = !!template && pageHeight(template, currentPage) > template.height * 1.3
  // fit the page inside the stage
  const fitW = stage.w && stage.h ? Math.min(stage.w, (stage.h * meta.width) / meta.height) : 0

  const facts: [string, string][] = [
    [t('Size'), `${meta.width} × ${meta.height} px`],
    [t('Pages'), String(meta.pageCount ?? pages.length ?? 1)],
  ]
  if (meta.lang && meta.lang !== 'und') facts.push([t('Language'), languageName(meta.lang, locale)])
  facts.push([t('Photos to add'), meta.photos ? String(meta.photos) : t('None — ready to edit')])
  if (meta.author) facts.push([t('Made with'), meta.author])

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-ink-950/50 p-3 sm:p-6"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={loc.name}
        className="flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl md:flex-row"
      >
        {/* stage */}
        <div className="flex min-h-0 flex-1 flex-col bg-ink-100/60 p-4">
          <div
            ref={stageRef}
            className="flex min-h-[260px] flex-1 items-center justify-center md:min-h-[520px]"
          >
            {template && fitW > 0 && longPage ? (
              // a long web page: full width of the stage, scroll to read it all
              <div
                className="oab-scroll overflow-y-auto overflow-x-hidden rounded-md shadow-lg"
                style={{ maxHeight: stage.h, width: stage.w }}
              >
                <PageThumbnail
                  page={currentPage!}
                  width={template.width}
                  height={pageHeight(template, currentPage)}
                  targetWidth={stage.w}
                />
              </div>
            ) : template && fitW > 0 ? (
              <div className="overflow-hidden rounded-md shadow-lg">
                <PageThumbnail
                  page={pages[Math.min(page, pages.length - 1)]}
                  width={template.width}
                  height={template.height}
                  targetWidth={fitW}
                />
              </div>
            ) : (
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-ink-200 border-t-brand-600" />
            )}
          </div>
          {template && pages.length > 1 && (
            <div className="mt-3 flex justify-center gap-2 overflow-x-auto pb-1">
              {pages.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPage(i)}
                  aria-label={`${t('Page')} ${i + 1}`}
                  className={`shrink-0 overflow-hidden rounded ${
                    i === page
                      ? 'ring-2 ring-brand-500'
                      : 'opacity-70 ring-1 ring-ink-200 hover:opacity-100'
                  }`}
                >
                  <PageThumbnail
                    page={p}
                    width={template.width}
                    height={template.height}
                    targetWidth={template.width >= template.height ? 72 : 44}
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* facts */}
        <div className="flex w-full shrink-0 flex-col gap-4 p-5 md:w-80">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
                {categoryLabel(meta.category, locale)}
              </p>
              <h2 className="mt-1 text-lg font-bold leading-snug text-ink-950">{loc.name}</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('Close')}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-400 hover:bg-ink-100 hover:text-ink-700"
            >
              ✕
            </button>
          </div>
          {loc.description && (
            <p className="text-sm leading-relaxed text-ink-500">{loc.description}</p>
          )}
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt className="text-ink-400">{k}</dt>
                <dd className="font-medium text-ink-800">{v}</dd>
              </div>
            ))}
          </dl>
          {loc.tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {loc.tags.slice(0, 8).map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-ink-100 px-2 py-0.5 text-[11px] text-ink-600"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
          <div className="mt-auto">
            <button
              type="button"
              disabled={busy || !template}
              onClick={onUse}
              className="w-full rounded-xl bg-brand-600 py-3 text-sm font-semibold text-white transition-colors hover:bg-brand-700 disabled:opacity-60"
            >
              {busy ? t('Opening…') : t('Use this template')}
            </button>
            <p className="mt-2 text-center text-[11px] text-ink-400">
              {t('Opens as your own copy — the template stays untouched.')}
            </p>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
