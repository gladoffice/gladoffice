import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { buildTemplateSearch, useLocale, useT, type TemplateMeta } from 'artboard'
import { TEMPLATE_CATEGORIES, TEMPLATE_INDEX, categoryLabel } from '@artboard/templates'
import { SiteFooter, SiteNav } from '../components/SiteNav'
import { TemplateCard } from '../components/TemplateCard'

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
const templateSearch = buildTemplateSearch(TEMPLATE_INDEX)

const byId = new Map(TEMPLATE_INDEX.map((t) => [t.id, t]))

/** Distinct template authors (Claude models), most recent first */
const AUTHORS = Array.from(
  new Set(TEMPLATE_INDEX.map((t) => t.author).filter((a): a is string => !!a)),
).sort((a, b) => b.localeCompare(a))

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

  const results = useMemo(() => {
    let list: TemplateMeta[]
    if (query.trim()) {
      list = templateSearch
        .search(query)
        .map((id) => byId.get(id))
        .filter((meta): meta is TemplateMeta => !!meta)
    } else {
      list = TEMPLATE_INDEX
    }
    if (category) list = list.filter((meta) => meta.category === category)
    if (orientation !== 'all') list = list.filter((meta) => orientationOf(meta) === orientation)
    if (author !== 'all') list = list.filter((meta) => meta.author === author)
    return list
  }, [query, category, orientation, author])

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
                placeholder={t('Search by name, tag or style — fuzzy search, no AI')}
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
            {AUTHORS.length > 1 && (
              <div className="flex rounded-xl bg-ink-100 p-0.5" title={t('Made with')}>
                <button
                  onClick={() => setAuthor('all')}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                    author === 'all' ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500'
                  }`}
                >
                  {t('All')}
                </button>
                {AUTHORS.map((a) => (
                  <button
                    key={a}
                    onClick={() => setAuthor(a)}
                    className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                      author === a ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500'
                    }`}
                  >
                    {a}
                  </button>
                ))}
              </div>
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
            {results.length} {results.length === 1 ? t('template') : t('templates')}
          </p>

          {results.length ? (
            <div className="mt-3 columns-2 gap-4 sm:columns-3 xl:columns-4 [&>*]:mb-4 [&>*]:break-inside-avoid">
              {results.map((meta) => (
                <TemplateCard key={meta.id} meta={meta} />
              ))}
            </div>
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
