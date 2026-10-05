import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  PageThumbnail,
  ensureDocumentFonts,
  fontAvailability,
  inlineTemplateImages,
  localized,
  useLocale,
  useT,
  type Template,
  type TemplateMeta,
} from 'artboard'
import { categoryLabel, loadTemplate } from '@artboard/templates'
import { docFromTemplate, saveDoc } from '../lib/docs'
import { TemplatePreview } from './TemplatePreview'

const cache = new Map<string, Template>()

/** Lazy template preview card: palette placeholder until scrolled into view */
export function TemplateCard({ meta, width = 220 }: { meta: TemplateMeta; width?: number }) {
  const navigate = useNavigate()
  const t = useT()
  const [locale] = useLocale()
  const loc = localized(meta, locale)
  const ref = useRef<HTMLDivElement>(null)
  const [template, setTemplate] = useState<Template | null>(cache.get(meta.id) ?? null)
  const [busy, setBusy] = useState(false)
  const [previewing, setPreviewing] = useState(false)

  useEffect(() => {
    if (template) return
    const node = ref.current
    if (!node) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect()
          loadTemplate(meta.id).then((t) => {
            cache.set(meta.id, t)
            // make sure the fonts used by the preview are requested
            ensureDocumentFonts(
              { pages: t.pages } as Parameters<typeof ensureDocumentFonts>[0],
              fontAvailability,
            )
            setTemplate(t)
          })
        }
      },
      { rootMargin: '300px' },
    )
    io.observe(node)
    return () => io.disconnect()
  }, [meta.id, template])

  const ensureLoaded = async () => {
    const loaded = cache.get(meta.id) ?? (await loadTemplate(meta.id))
    cache.set(meta.id, loaded)
    if (!template) setTemplate(loaded)
    return loaded
  }

  const use = async () => {
    if (busy) return
    setBusy(true)
    try {
      const doc = docFromTemplate(await inlineTemplateImages(await ensureLoaded()))
      await saveDoc(doc)
      navigate(`/editor/${doc.id}`)
    } finally {
      setBusy(false)
    }
  }

  const openPreview = () => {
    setPreviewing(true)
    void ensureLoaded()
  }

  const aspect = meta.width / meta.height

  return (
    <>
      <div
        ref={ref}
        role="button"
        tabIndex={0}
        onClick={openPreview}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            openPreview()
          }
        }}
        data-testid="template-card"
        className="group block w-full cursor-pointer text-left"
        title={`${loc.name} — ${categoryLabel(meta.category, locale)}`}
      >
        <div
          className="relative w-full overflow-hidden rounded-xl border border-ink-100 bg-ink-50 shadow-sm transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-lg"
          style={{ aspectRatio: `${meta.width} / ${meta.height}`, maxHeight: 340 }}
        >
          {template ? (
            <ScaledThumb template={template} />
          ) : (
            <div
              className="h-full w-full"
              style={{
                background: `linear-gradient(135deg, ${meta.palette[0] ?? '#eee'}, ${
                  meta.palette[1] ?? meta.palette[0] ?? '#ddd'
                })`,
              }}
            />
          )}
          {meta.author && (
            <span
              className={`pointer-events-none absolute left-1.5 top-1.5 rounded-full px-1.5 py-0.5 text-[9px] font-semibold leading-none backdrop-blur-sm ${
                /opus/i.test(meta.author)
                  ? 'bg-brand-600/90 text-white'
                  : 'bg-ink-900/65 text-white'
              }`}
              title={`${t('Made with')} ${meta.author}`}
            >
              {meta.author}
            </span>
          )}
          {(meta.pageCount ?? 1) > 1 && (
            <span className="pointer-events-none absolute right-1.5 top-1.5 rounded-full bg-ink-900/65 px-1.5 py-0.5 text-[9px] font-semibold leading-none text-white backdrop-blur-sm">
              {meta.pageCount} {t('pages')}
            </span>
          )}
          <div className="absolute inset-0 flex items-end justify-center gap-1.5 bg-gradient-to-t from-ink-950/50 via-transparent to-transparent opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100">
            <span className="mb-3 rounded-full bg-white/90 px-3 py-1.5 text-xs font-semibold text-ink-700 shadow">
              {t('Preview')}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                void use()
              }}
              className="mb-3 rounded-full bg-brand-600 px-3 py-1.5 text-xs font-bold text-white shadow hover:bg-brand-700"
            >
              {busy ? t('Opening…') : t('Use')}
            </button>
          </div>
        </div>
        <div className="mt-1.5 px-0.5">
          <p className="truncate text-[13px] font-medium text-ink-800">{loc.name}</p>
          <p className="text-[11px] text-ink-400">{categoryLabel(meta.category, locale)}</p>
        </div>
      </div>
      {previewing && (
        <TemplatePreview
          meta={meta}
          template={template}
          busy={busy}
          onUse={() => void use()}
          onClose={() => setPreviewing(false)}
        />
      )}
    </>
  )
}

/** Fill the card box with a scaled live render of page 1 */
function ScaledThumb({ template }: { template: Template }) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const ro = new ResizeObserver(() => setW(node.clientWidth))
    ro.observe(node)
    setW(node.clientWidth)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={ref} className="h-full w-full">
      {w > 0 && (
        <PageThumbnail
          page={template.pages[0]}
          width={template.width}
          height={template.height}
          targetWidth={w}
        />
      )}
    </div>
  )
}
