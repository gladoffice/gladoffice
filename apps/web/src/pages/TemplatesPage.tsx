import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  catalogLanguages,
  chroma,
  hue,
  languageName,
  luminance,
  rankByLanguage,
  useLocale,
  useT,
  type TemplateMeta,
} from '@artboard/editor'
import { TEMPLATE_CATEGORIES, TEMPLATE_INDEX, categoryLabel } from '@artboard/templates'
import { SiteFooter, SiteNav } from '../components/SiteNav'
import { TemplateCard } from '../components/TemplateCard'
import { prefetchCatalogSearch, useCatalogSearch } from '../lib/catalogSearch'

type Orientation = 'all' | 'portrait' | 'landscape' | 'square'

const ORIENTATION_LABELS: Record<Orientation, string> = {
  all: 'All',
  portrait: 'Portrait',
  landscape: 'Landscape',
  square: 'Square',
}

/**
 * Shared, non-AI template search engine (prefix + fuzzy + CJK-aware, indexes
 * every locale at once) — built once over the whole catalog.
 */

const byId = new Map(TEMPLATE_INDEX.map((t) => [t.id, t]))

/** Distinct template authors (Claude models), most recent first */
const AUTHORS = Array.from(
  new Set(TEMPLATE_INDEX.map((t) => t.author).filter((a): a is string => !!a)),
).sort((a, b) => b.localeCompare(a))

const LANGUAGES = catalogLanguages(TEMPLATE_INDEX)

/** Color families for the palette filter */
const COLOR_FILTERS: { id: string; label: string; swatch: string; test: (c: string) => boolean }[] =
  [
    { id: 'red', label: 'Red', swatch: '#e5383b', test: (c) => isHue(c, 345, 15) },
    { id: 'orange', label: 'Orange', swatch: '#f77f00', test: (c) => isHue(c, 15, 42) },
    { id: 'yellow', label: 'Yellow', swatch: '#fcbf49', test: (c) => isHue(c, 42, 68) },
    { id: 'green', label: 'Green', swatch: '#2a9d8f', test: (c) => isHue(c, 68, 165) },
    { id: 'teal', label: 'Teal', swatch: '#00b4d8', test: (c) => isHue(c, 165, 200) },
    { id: 'blue', label: 'Blue', swatch: '#3a86ff', test: (c) => isHue(c, 200, 250) },
    { id: 'purple', label: 'Purple', swatch: '#8338ec', test: (c) => isHue(c, 250, 290) },
    { id: 'pink', label: 'Pink', swatch: '#ff5d8f', test: (c) => isHue(c, 290, 345) },
    {
      id: 'black',
      label: 'Black',
      swatch: '#111318',
      test: (c) => luminance(c) < 0.16 && chroma(c) < 0.2,
    },
    {
      id: 'white',
      label: 'White',
      swatch: '#ffffff',
      test: (c) => luminance(c) > 0.9 && chroma(c) < 0.12,
    },
  ]

function isHue(c: string, from: number, to: number) {
  if (chroma(c) < 0.2) return false
  const h = hue(c)
  return from < to ? h >= from && h < to : h >= from || h < to
}

const PAGE = 48

function orientationOf(t: TemplateMeta): Orientation {
  const r = t.width / t.height
  if (r > 1.05) return 'landscape'
  if (r < 0.95) return 'portrait'
  return 'square'
}

export default function TemplatesPage() {
  const t = useT()
  const [locale] = useLocale()
  const { category } = useParams<{ category?: string }>()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState(params.get('q') ?? '')
  const [orientation, setOrientation] = useState<Orientation>('all')
  const [author, setAuthor] = useState<string>('all')
  const [lang, setLang] = useState<string>('mine')
  const [color, setColor] = useState<string | null>(null)
  const [noPhotos, setNoPhotos] = useState(false)
  const [shown, setShown] = useState(PAGE)

  // keep the URL shareable
  useEffect(() => {
    const q = params.get('q') ?? ''
    if (q !== query) {
      const next = new URLSearchParams(params)
      if (query) next.set('q', query)
      else next.delete('q')
      setParams(next, { replace: true })
    }
  }, [query])

  // the multilingual index (several MB) loads only once the visitor searches
  const engine = useCatalogSearch(!!query.trim())
  const searching = !!query.trim() && !engine
  const results = useMemo(() => {
    let list: TemplateMeta[]
    if (query.trim()) {
      // the multilingual index loads on first search; show nothing until it is ready
      if (!engine) return []
      list = engine
        .search(query)
        .map((id) => byId.get(id))
        .filter((meta): meta is TemplateMeta => !!meta)
    } else {
      list = TEMPLATE_INDEX
    }
    if (category) list = list.filter((meta) => meta.category === category)
    if (orientation !== 'all') list = list.filter((meta) => orientationOf(meta) === orientation)
    if (author !== 'all') list = list.filter((meta) => meta.author === author)
    if (lang !== 'mine' && lang !== 'all') list = list.filter((meta) => meta.lang === lang)
    if (color) {
      const f = COLOR_FILTERS.find((c) => c.id === color)!
      list = list.filter((meta) => meta.palette.some(f.test))
    }
    if (noPhotos) list = list.filter((meta) => !meta.photos)
    // relevance order while searching; otherwise designs in your language first
    if (!query.trim() && lang === 'mine') list = rankByLanguage(list, locale)
    return list
  }, [engine, query, category, orientation, author, lang, color, noPhotos, locale])

  useEffect(() => setShown(PAGE), [results])

  const activeCategory = TEMPLATE_CATEGORIES.find((c) => c.id === category)

  return (
    <div className="min-h-screen bg-white">
      <SiteNav />
      <div className="mx-auto flex max-w-6xl gap-8 px-4 pt-8">
        {/* category sidebar */}
        <aside className="hidden w-48 shrink-0 lg:block">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-ink-400">
            {t('Categories')}
          </p>
          <nav className="flex flex-col gap-0.5">
            <CategoryLink to="/templates" active={!category} label={t('All templates')} />
            {TEMPLATE_CATEGORIES.map((c) => (
              <CategoryLink
                key={c.id}
                to={`/templates/${c.id}`}
                active={category === c.id}
                label={categoryLabel(c.id, locale)}
              />
            ))}
          </nav>
        </aside>

        <main className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold tracking-tight text-ink-950">
            {activeCategory
              ? `${t('Templates')} · ${categoryLabel(activeCategory.id, locale)}`
              : t('All templates')}
          </h1>

          {/* search + filters */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <div className="flex min-w-60 flex-1 items-center gap-2 rounded-xl border border-ink-200 px-3 focus-within:border-brand-400">
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4 shrink-0 text-ink-400"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" strokeLinecap="round" />
              </svg>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={prefetchCatalogSearch}
                placeholder={t('Search by name, tag or style')}
                className="w-full bg-transparent py-2.5 text-sm outline-none placeholder:text-ink-400"
              />
              {query && (
                <button
                  onClick={() => setQuery('')}
                  className="text-ink-400 hover:text-ink-700"
                  title={t('Clear')}
                >
                  ✕
                </button>
              )}
            </div>
            <div className="flex rounded-xl bg-ink-100 p-0.5">
              {(['all', 'portrait', 'landscape', 'square'] as const).map((o) => (
                <button
                  key={o}
                  onClick={() => setOrientation(o)}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                    orientation === o ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500'
                  }`}
                >
                  {t(ORIENTATION_LABELS[o])}
                </button>
              ))}
            </div>
          </div>

          {/* secondary filters */}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              aria-label={t('Language of the design')}
              className="rounded-xl border border-ink-200 bg-white px-3 py-2 text-xs font-medium text-ink-700 outline-none focus:border-brand-400"
            >
              <option value="mine">{t('My language first')}</option>
              <option value="all">{t('All languages')}</option>
              {LANGUAGES.map(({ code, count }) => (
                <option key={code} value={code}>
                  {languageName(code, locale)} ({count})
                </option>
              ))}
            </select>

            <div
              className="flex items-center gap-1 rounded-xl border border-ink-200 px-2 py-1.5"
              role="group"
              aria-label={t('Color')}
            >
              {COLOR_FILTERS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  title={t(c.label)}
                  aria-label={t(c.label)}
                  aria-pressed={color === c.id}
                  onClick={() => setColor(color === c.id ? null : c.id)}
                  className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 ${
                    color === c.id
                      ? 'scale-110 ring-2 ring-brand-500 ring-offset-1'
                      : 'border-ink-200'
                  }`}
                  style={{ background: c.swatch }}
                />
              ))}
            </div>

            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-ink-200 px-3 py-2 text-xs font-medium text-ink-700">
              <input
                type="checkbox"
                checked={noPhotos}
                onChange={(e) => setNoPhotos(e.target.checked)}
                className="accent-brand-600"
              />
              {t('No photos needed')}
            </label>

            {AUTHORS.length > 1 && (
              <select
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                aria-label={t('Made with')}
                title={t('Made with')}
                className="ml-auto rounded-xl border border-ink-200 bg-white px-3 py-2 text-xs text-ink-500 outline-none focus:border-brand-400"
              >
                <option value="all">{t('Made with: any model')}</option>
                {AUTHORS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* mobile categories */}
          <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1 lg:hidden">
            <ChipLink to="/templates" active={!category} label={t('All')} />
            {TEMPLATE_CATEGORIES.map((c) => (
              <ChipLink
                key={c.id}
                to={`/templates/${c.id}`}
                active={category === c.id}
                label={categoryLabel(c.id, locale)}
              />
            ))}
          </div>

          <p className="mt-4 text-xs font-medium text-ink-400">
            {searching
              ? t('Searching…')
              : `${results.length} ${results.length === 1 ? t('template') : t('templates')}`}
          </p>

          {searching ? null : results.length ? (
            <>
              <div className="mt-3 grid grid-cols-2 items-start gap-4 sm:grid-cols-3 xl:grid-cols-4">
                {results.slice(0, shown).map((meta) => (
                  <TemplateCard key={meta.id} meta={meta} />
                ))}
              </div>
              {shown < results.length && <LoadMore onVisible={() => setShown((n) => n + PAGE)} />}
            </>
          ) : (
            <div className="mt-16 text-center text-ink-400">
              <p className="text-lg font-semibold text-ink-600">{t('No templates found')}</p>
              <p className="mt-1 text-sm">{t('Try a different keyword or category.')}</p>
            </div>
          )}
        </main>
      </div>
      <SiteFooter />
    </div>
  )
}

function CategoryLink({ to, active, label }: { to: string; active: boolean; label: string }) {
  return (
    <Link
      to={to}
      className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
        active ? 'bg-brand-50 text-brand-700' : 'text-ink-600 hover:bg-ink-50 hover:text-ink-900'
      }`}
    >
      {label}
    </Link>
  )
}

function ChipLink({ to, active, label }: { to: string; active: boolean; label: string }) {
  return (
    <Link
      to={to}
      className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${
        active ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-600'
      }`}
    >
      {label}
    </Link>
  )
}

/** Grows the grid as the user scrolls — the DOM never holds thousands of cards */
function LoadMore({ onVisible }: { onVisible: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = ref.current
    if (!node || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onVisible()
      },
      { rootMargin: '800px' },
    )
    io.observe(node)
    return () => io.disconnect()
  }, [onVisible])
  return <div ref={ref} className="h-10" aria-hidden />
}
