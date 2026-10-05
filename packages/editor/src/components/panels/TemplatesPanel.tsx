import { useEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import type { Template, TemplateMeta } from '../../types'
import { useEditor } from '../../store/editorStore'
import { useEditorConfig } from '../config'
import { localized, tr, useLocale, useT } from '../../i18n'
import {
  buildTemplateSearch,
  buildTemplateSearchAsync,
  type TemplateSearch,
} from '../../search/templateSearch'
import { PageThumbnail } from '../canvas/renderers'
import { Segmented, toast } from '../ui'
import { choiceDialog } from '../overlays'
import { clonePageWithNewIds, resizePageContent } from '../../utils/resize'
import { inlineTemplateImages } from '../../utils/inlineImages'
import { catalogLanguages, languageName, rankByLanguage, sameAspect } from '../../utils/lang'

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

// ───────────────────────────── apply template

type ApplyMode = 'page' | 'add' | 'design'

/** Template pages with fresh ids, re-laid-out for the open design's size. */
function pagesFor(template: Template) {
  const { doc } = useEditor.getState()
  return template.pages.map((p) => {
    const copy = clonePageWithNewIds(p)
    resizePageContent(copy, template, doc)
    return copy
  })
}

function applyTemplate(template: Template, mode: ApplyMode) {
  const s = useEditor.getState()
  if (mode === 'design') {
    // undoable, unlike loading a new document
    s.mapDocument((d) => {
      if (d.name === 'Untitled design') d.name = template.name
      d.width = template.width
      d.height = template.height
      d.pages = template.pages.map(clonePageWithNewIds)
    })
    s.setPageIndex(0)
    s.requestFit()
  } else {
    s.insertPages(
      pagesFor(template),
      s.pageIndex,
      mode === 'page' ? { replaceIndex: s.pageIndex } : {},
    )
  }
}

/** Ask how to use the template when the design already has content. */
async function chooseAndApply(template: Template) {
  const { doc } = useEditor.getState()
  const hasContent = doc.pages.some((p) => p.elements.length > 0)
  if (!hasContent) {
    applyTemplate(template, 'design')
    return
  }
  const n = template.pages.length
  const differs = template.width !== doc.width || template.height !== doc.height
  const fitted = differs ? tr('Laid out to fit your current size') : undefined
  const mode = await choiceDialog<ApplyMode>({
    title: tr('Use this template'),
    message: n > 1 ? `${tr('This template has')} ${n} ${tr('pages')}.` : undefined,
    choices: [
      { id: 'page', label: tr('Replace the current page'), primary: true, hint: fitted },
      { id: 'add', label: tr('Add as new pages'), hint: fitted },
      {
        id: 'design',
        label: tr('Replace the whole design'),
        hint: differs
          ? `${tr('Changes the size to')} ${template.width} × ${template.height}px`
          : undefined,
      },
    ],
  })
  if (!mode) return
  applyTemplate(template, mode)
  toast(tr('Template applied'), {
    action: { label: tr('Undo'), onClick: () => useEditor.getState().undo() },
  })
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
    let full: Template
    try {
      full = template ?? (await fetchTemplate(meta.id, loadTemplate))
    } catch {
      toast(t('Could not load template'))
      return
    }
    await chooseAndApply(await inlineTemplateImages(full))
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
        className="relative flex w-full items-center justify-center overflow-hidden rounded-lg border border-ink-100 bg-ink-50 transition-shadow group-hover:shadow-[0_4px_16px_-4px_rgba(31,35,45,0.25)] group-hover:ring-1 group-hover:ring-brand-300"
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
        {(meta.pageCount ?? 1) > 1 && (
          <span className="absolute bottom-1 right-1 rounded-full bg-ink-900/70 px-1.5 py-0.5 text-[9px] font-semibold text-white">
            {meta.pageCount} {t('pages')}
          </span>
        )}
      </div>
      <div className="mt-1 truncate text-[11px] text-ink-500">{loc.name}</div>
    </button>
  )
}

// ───────────────────────────── panel

const PAGE = 60

export function TemplatesPanel() {
  const t = useT()
  const [locale] = useLocale()
  const { templates, loadTemplate, categoryLabel, loadSearchResources } = useEditorConfig()
  const docWidth = useEditor((s) => s.doc.width)
  const docHeight = useEditor((s) => s.doc.height)
  const docSize = useMemo(() => ({ width: docWidth, height: docHeight }), [docWidth, docHeight])
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [lang, setLang] = useState('mine')
  const [shown, setShown] = useState(PAGE)

  // the basic index answers at once; the multilingual one is built in the background
  // after the first query (its data is heavy) and takes over when ready
  const basicEngine = useMemo(
    () => (templates?.length ? buildTemplateSearch(templates) : null),
    [templates],
  )
  const [fullEngine, setFullEngine] = useState<TemplateSearch | null>(null)
  const wantsFull = !!query.trim() && !!loadSearchResources && !fullEngine && !!templates?.length
  useEffect(() => {
    if (!wantsFull) return
    let alive = true
    loadSearchResources!()
      .then((r) => buildTemplateSearchAsync(templates!, r))
      .then((built) => {
        if (alive) setFullEngine(built)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [wantsFull, loadSearchResources, templates])
  const engine = fullEngine ?? basicEngine

  const sizeMatches = useMemo(
    () => (templates ?? []).filter((m) => sameAspect(m, docSize)).length,
    [templates, docSize],
  )
  const [sizeMode, setSizeMode] = useState<'this' | 'all'>('this')
  const onlyThisSize = sizeMode === 'this' && sizeMatches > 0

  const categories = useMemo(() => {
    const counts = new Map<string, number>()
    for (const m of templates ?? []) counts.set(m.category, (counts.get(m.category) ?? 0) + 1)
    return [...counts.keys()]
  }, [templates])
  const languages = useMemo(() => catalogLanguages(templates ?? []), [templates])

  const filtered = useMemo(() => {
    if (!templates) return []
    const q = query.trim()
    let list = templates
    if (q && engine) {
      const byId = new Map(templates.map((meta) => [meta.id, meta]))
      list = engine
        .search(q)
        .map((id) => byId.get(id))
        .filter((meta): meta is TemplateMeta => meta !== undefined)
    }
    if (onlyThisSize) list = list.filter((m) => sameAspect(m, docSize))
    if (category !== 'all') list = list.filter((m) => m.category === category)
    if (lang !== 'mine' && lang !== 'all') list = list.filter((m) => m.lang === lang)
    // search relevance wins when searching; otherwise your language first
    if (!q && lang === 'mine') list = rankByLanguage(list, locale)
    return list
  }, [templates, engine, query, onlyThisSize, category, lang, locale, docSize])

  useEffect(() => setShown(PAGE), [filtered])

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
        {sizeMatches > 0 && (
          <div className="mt-2">
            <Segmented<'this' | 'all'>
              options={[
                { value: 'this', label: `${t('This size')} (${sizeMatches})` },
                { value: 'all', label: t('All sizes') },
              ]}
              value={sizeMode}
              onChange={setSizeMode}
            />
          </div>
        )}
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label={t('Category')}
            className="min-w-0 rounded-lg border border-ink-200 bg-white px-1.5 py-1 text-xs text-ink-700 outline-none focus:border-brand-400"
          >
            <option value="all">{t('All categories')}</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {categoryLabel ? categoryLabel(c, locale) : c}
              </option>
            ))}
          </select>
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            aria-label={t('Language of the design')}
            className="min-w-0 rounded-lg border border-ink-200 bg-white px-1.5 py-1 text-xs text-ink-700 outline-none focus:border-brand-400"
          >
            <option value="mine">{t('My language first')}</option>
            <option value="all">{t('All languages')}</option>
            {languages.map(({ code, count }) => (
              <option key={code} value={code}>
                {languageName(code, locale)} ({count})
              </option>
            ))}
          </select>
        </div>
      </div>
      {filtered.length === 0 ? (
        <div className="px-6 py-10 text-center text-xs text-ink-400">
          {t('No templates match')} “{query.trim()}”.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 p-3">
            {filtered.slice(0, shown).map((meta) => (
              <TemplateCard key={meta.id} meta={meta} />
            ))}
          </div>
          {shown < filtered.length && <LoadMore onVisible={() => setShown((n) => n + PAGE)} />}
        </>
      )}
    </div>
  )
}

/** Sentinel that grows the list when scrolled into view (keeps the DOM small) */
function LoadMore({ onVisible }: { onVisible: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = ref.current
    if (!node || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onVisible()
      },
      { rootMargin: '400px' },
    )
    io.observe(node)
    return () => io.disconnect()
  }, [onVisible])
  return <div ref={ref} className="h-8" />
}
