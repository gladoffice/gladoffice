import { useEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import type { ArtboardDocument, CanvasElement, Page, Template, TemplateMeta } from '../../types'
import { useEditor } from '../../store/editorStore'
import { useEditorConfig } from '../config'
import { localized, useLocale, useT } from '../../i18n'
import { buildTemplateSearch } from '../../search/templateSearch'
import { PageThumbnail } from '../canvas/renderers'
import { toast } from '../ui'
import { uid } from '../../utils/id'

/** Template gallery: searchable, lazily-rendered thumbnails. */

// ───────────────────────────── shared lazy-visibility observer

let observer: IntersectionObserver | null = null
const visibilityCallbacks = new WeakMap<Element, () => void>()

function observeOnce(el: Element, cb: () => void) {
  if (typeof IntersectionObserver === 'undefined') {
    cb()
    return
  }
  if (!observer) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const fn = visibilityCallbacks.get(entry.target)
          observer!.unobserve(entry.target)
          visibilityCallbacks.delete(entry.target)
          fn?.()
        }
      },
      { rootMargin: '160px' },
    )
  }
  visibilityCallbacks.set(el, cb)
  observer.observe(el)
}

function useInView() {
  const ref = useRef<HTMLButtonElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    observeOnce(node, () => setVisible(true))
    return () => {
      observer?.unobserve(node)
      visibilityCallbacks.delete(node)
    }
  }, [])
  return { ref, visible }
}

// ───────────────────────────── template content cache

const templateCache = new Map<string, Template>()
const pendingLoads = new Map<string, Promise<Template>>()

function fetchTemplate(id: string, load: (id: string) => Promise<Template>): Promise<Template> {
  const cached = templateCache.get(id)
  if (cached) return Promise.resolve(cached)
  let pending = pendingLoads.get(id)
  if (!pending) {
    pending = load(id)
      .then((t) => {
        templateCache.set(id, t)
        pendingLoads.delete(id)
        return t
      })
      .catch((err) => {
        pendingLoads.delete(id)
        throw err
      })
    pendingLoads.set(id, pending)
  }
  return pending
}

// ───────────────────────────── apply template → fresh document

/** Deep-clone a page with new element/page ids. */
function reIdPage(page: Page): Page {
  const copy: Page = JSON.parse(JSON.stringify(page))
  copy.id = uid()
  const visit = (els: CanvasElement[]) =>
    els.forEach((e) => {
      e.id = uid()
      if (e.type === 'group') visit(e.children)
    })
  visit(copy.elements)
  return copy
}

function applyTemplate(template: Template) {
  const { doc, loadDoc, requestFit } = useEditor.getState()
  const next: ArtboardDocument = {
    schema: 1,
    // keep the id so autosave stays on the same record
    id: doc.id,
    name: doc.name === 'Untitled design' ? template.name : doc.name,
    width: template.width,
    height: template.height,
    pages: template.pages.map(reIdPage),
    createdAt: doc.createdAt,
    updatedAt: Date.now(),
  }
  loadDoc(next)
  requestFit()
}

// ───────────────────────────── card

function TemplateCard({ meta }: { meta: TemplateMeta }) {
  const t = useT()
  const [locale] = useLocale()
  const { loadTemplate } = useEditorConfig()
  const { ref, visible } = useInView()
  const [template, setTemplate] = useState<Template | null>(
    () => templateCache.get(meta.id) ?? null,
  )

  useEffect(() => {
    if (!visible || template || !loadTemplate) return
    let alive = true
    fetchTemplate(meta.id, loadTemplate)
      .then((t) => {
        if (alive) setTemplate(t)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [visible, template, loadTemplate, meta.id])

  const placeholder =
    meta.palette.length >= 2
      ? `linear-gradient(135deg, ${meta.palette.join(', ')})`
      : (meta.palette[0] ?? '#f1f3f8')

  const onClick = async () => {
    if (!loadTemplate) return
    const hasContent = useEditor.getState().doc.pages.some((p) => p.elements.length > 0)
    if (hasContent && !window.confirm(t('Replace the current design with this template?'))) return
    try {
      const full = template ?? (await fetchTemplate(meta.id, loadTemplate))
      applyTemplate(full)
    } catch {
      toast(t('Could not load template'))
    }
  }

  const loc = localized(meta, locale)

  return (
    <button
      ref={ref}
      type="button"
      title={loc.description ?? loc.name}
      onClick={() => void onClick()}
      className="group flex min-w-0 flex-col text-left"
    >
      <div
        className="flex w-full items-center justify-center overflow-hidden rounded-lg border border-ink-100 bg-ink-50 transition-shadow group-hover:shadow-[0_4px_16px_-4px_rgba(31,35,45,0.25)] group-hover:ring-1 group-hover:ring-brand-300"
        style={{ aspectRatio: `${meta.width} / ${meta.height}`, maxHeight: 220 }}
      >
        {template ? (
          <PageThumbnail
            page={template.pages[0]}
            width={template.width}
            height={template.height}
            targetWidth={132}
          />
        ) : (
          <div className="h-full w-full" style={{ background: placeholder }} />
        )}
      </div>
      <div className="mt-1 truncate text-[11px] text-ink-500">{loc.name}</div>
    </button>
  )
}

// ───────────────────────────── panel

export function TemplatesPanel() {
  const t = useT()
  const { templates, loadTemplate } = useEditorConfig()
  const [query, setQuery] = useState('')

  const engine = useMemo(
    () => (templates?.length ? buildTemplateSearch(templates) : null),
    [templates],
  )

  const filtered = useMemo(() => {
    if (!templates) return []
    const q = query.trim()
    if (!q || !engine) return templates
    const byId = new Map(templates.map((meta) => [meta.id, meta]))
    return engine
      .search(q)
      .map((id) => byId.get(id))
      .filter((meta): meta is TemplateMeta => meta !== undefined)
  }, [templates, engine, query])

  if (!templates?.length || !loadTemplate) {
    return (
      <div className="px-6 py-10 text-center text-xs text-ink-400">
        {t('No templates available.')}
      </div>
    )
  }

  return (
    <div className="flex flex-col">
      <div className="px-3 pb-1 pt-1">
        <label className="flex items-center gap-2 rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs text-ink-700 focus-within:border-brand-400">
          <Search size={14} className="shrink-0 text-ink-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Search templates')}
            className="w-full bg-transparent outline-none placeholder:text-ink-400"
          />
        </label>
      </div>
      {filtered.length === 0 ? (
        <div className="px-6 py-10 text-center text-xs text-ink-400">
          {t('No templates match')} “{query.trim()}”.
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 p-3">
          {filtered.map((meta) => (
            <TemplateCard key={meta.id} meta={meta} />
          ))}
        </div>
      )}
    </div>
  )
}
