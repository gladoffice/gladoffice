import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import MiniSearch from 'minisearch'
import type { TemplateMeta } from 'artboard'
import { TEMPLATE_CATEGORIES, TEMPLATE_INDEX } from '@artboard/templates'
import { SiteFooter, SiteNav } from '../components/SiteNav'
import { TemplateCard } from '../components/TemplateCard'

type Orientation = 'all' | 'portrait' | 'landscape' | 'square'

/**
 * Non-AI template search: MiniSearch (prefix + fuzzy + field boosts) over
 * name/tags/category/description, combined with exact facet filters.
 */
const mini = new MiniSearch<TemplateMeta & { tagsText: string }>({
  fields: ['name', 'tagsText', 'category', 'description'],
  storeFields: ['id'],
  searchOptions: {
    boost: { name: 3, tagsText: 2 },
    prefix: true,
    fuzzy: 0.2,
  },
})
mini.addAll(TEMPLATE_INDEX.map((t) => ({ ...t, tagsText: t.tags.join(' ') })))

const byId = new Map(TEMPLATE_INDEX.map((t) => [t.id, t]))

function orientationOf(t: TemplateMeta): Orientation {
  const r = t.width / t.height
  if (r > 1.05) return 'landscape'
  if (r < 0.95) return 'portrait'
  return 'square'
}

export default function TemplatesPage() {
  const { category } = useParams<{ category?: string }>()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState(params.get('q') ?? '')
  const [orientation, setOrientation] = useState<Orientation>('all')

  // keep the URL shareable
  useEffect(() => {
    const q = params.get('q') ?? ''
    if (q !== query) {
      const next = new URLSearchParams(params)
      if (query) next.set('q', query)
      else next.delete('q')
      setParams(next, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  const results = useMemo(() => {
    let list: TemplateMeta[]
    if (query.trim()) {
      list = mini
        .search(query)
        .map((r) => byId.get(r.id as string))
        .filter((t): t is TemplateMeta => !!t)
    } else {
      list = TEMPLATE_INDEX
    }
    if (category) list = list.filter((t) => t.category === category)
    if (orientation !== 'all') list = list.filter((t) => orientationOf(t) === orientation)
    return list
  }, [query, category, orientation])

  const activeCategory = TEMPLATE_CATEGORIES.find((c) => c.id === category)

  return (
    <div className="min-h-screen bg-white">
      <SiteNav />
      <div className="mx-auto flex max-w-6xl gap-8 px-4 pt-8">
        {/* category sidebar */}
        <aside className="hidden w-48 shrink-0 lg:block">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-ink-400">
            Categories
          </p>
          <nav className="flex flex-col gap-0.5">
            <CategoryLink to="/templates" active={!category} label="All templates" />
            {TEMPLATE_CATEGORIES.map((c) => (
              <CategoryLink
                key={c.id}
                to={`/templates/${c.id}`}
                active={category === c.id}
                label={c.label}
              />
            ))}
          </nav>
        </aside>

        <main className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold tracking-tight text-ink-950">
            {activeCategory ? `${activeCategory.label} templates` : 'All templates'}
          </h1>

          {/* search + filters */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <div className="flex min-w-60 flex-1 items-center gap-2 rounded-xl border border-ink-200 px-3 focus-within:border-brand-400">
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-ink-400" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" strokeLinecap="round" />
              </svg>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name, tag or style — fuzzy search, no AI"
                className="w-full bg-transparent py-2.5 text-sm outline-none placeholder:text-ink-400"
              />
              {query && (
                <button onClick={() => setQuery('')} className="text-ink-400 hover:text-ink-700" title="Clear">
                  ✕
                </button>
              )}
            </div>
            <div className="flex rounded-xl bg-ink-100 p-0.5">
              {(['all', 'portrait', 'landscape', 'square'] as const).map((o) => (
                <button
                  key={o}
                  onClick={() => setOrientation(o)}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold capitalize ${
                    orientation === o ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500'
                  }`}
                >
                  {o}
                </button>
              ))}
            </div>
          </div>

          {/* mobile categories */}
          <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1 lg:hidden">
            <ChipLink to="/templates" active={!category} label="All" />
            {TEMPLATE_CATEGORIES.map((c) => (
              <ChipLink key={c.id} to={`/templates/${c.id}`} active={category === c.id} label={c.label} />
            ))}
          </div>

          <p className="mt-4 text-xs font-medium text-ink-400">
            {results.length} template{results.length === 1 ? '' : 's'}
          </p>

          {results.length ? (
            <div className="mt-3 columns-2 gap-4 sm:columns-3 xl:columns-4 [&>*]:mb-4 [&>*]:break-inside-avoid">
              {results.map((t) => (
                <TemplateCard key={t.id} meta={t} />
              ))}
            </div>
          ) : (
            <div className="mt-16 text-center text-ink-400">
              <p className="text-lg font-semibold text-ink-600">No templates found</p>
              <p className="mt-1 text-sm">Try a different keyword or category.</p>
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
