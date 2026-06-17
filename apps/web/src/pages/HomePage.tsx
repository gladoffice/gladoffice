import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  PageThumbnail,
  parseOab,
  useLocale,
  useT,
  type ArtboardDocument,
  SIZE_PRESETS,
} from 'artboard'
import { TEMPLATE_CATEGORIES, TEMPLATE_INDEX, categoryLabel } from '@artboard/templates'
import { SiteFooter, SiteNav } from '../components/SiteNav'
import { TemplateCard } from '../components/TemplateCard'
import { deleteDoc, listDocs, newBlankDoc, relativeTime, saveDoc } from '../lib/docs'

const QUICK_SIZES = [
  'Instagram Post',
  'Instagram Story',
  'Presentation 16:9',
  'Poster 18×24 in',
  'Flyer A4',
  'Resume',
  'Business Card',
  'YouTube Thumbnail',
]

export default function HomePage() {
  const navigate = useNavigate()
  const t = useT()
  const [locale] = useLocale()
  const [recent, setRecent] = useState<ArtboardDocument[]>([])
  const [query, setQuery] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    listDocs().then(setRecent)
  }, [])

  const startBlank = async (width: number, height: number, name?: string) => {
    const doc = newBlankDoc(width, height, name)
    await saveDoc(doc)
    navigate(`/editor/${doc.id}`)
  }

  const openOab = async (file: File) => {
    try {
      const doc = parseOab(await file.text())
      await saveDoc(doc)
      navigate(`/editor/${doc.id}`)
    } catch (e) {
      alert((e as Error).message)
    }
  }

  const featured = TEMPLATE_INDEX.slice(0, 10)

  return (
    <div className="min-h-screen bg-white">
      <SiteNav />

      {/* hero */}
      <section className="relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(640px 320px at 18% 8%, rgba(91,108,244,0.14), transparent 65%), radial-gradient(540px 300px at 85% 20%, rgba(255,110,160,0.12), transparent 60%), radial-gradient(480px 280px at 55% 110%, rgba(255,205,90,0.14), transparent 60%)',
          }}
        />
        <div className="relative mx-auto max-w-6xl px-4 pb-14 pt-16 text-center">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-ink-200 bg-white px-3 py-1 text-xs font-semibold text-ink-500">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {t('Free · Open source · Works offline · No AI, no account')}
          </p>
          <h1 className="mx-auto max-w-3xl text-5xl font-extrabold leading-[1.06] tracking-tight text-ink-950 sm:text-6xl">
            {t('Design anything.')}
            <br />
            <span className="bg-gradient-to-r from-brand-600 via-purple-500 to-pink-500 bg-clip-text text-transparent">
              {t('Own everything.')}
            </span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-lg text-ink-500">
            {t(
              'Posters, presentations, social posts, résumés and more — a beautiful editor with every Google font and a growing library of templates. Your work never leaves your device.',
            )}
          </p>

          {/* search */}
          <form
            className="mx-auto mt-8 flex max-w-xl items-center gap-2 rounded-2xl border border-ink-200 bg-white p-2 shadow-[0_8px_30px_-12px_rgba(31,35,45,0.25)] focus-within:border-brand-400"
            onSubmit={(e) => {
              e.preventDefault()
              navigate(
                query.trim() ? `/templates?q=${encodeURIComponent(query.trim())}` : '/templates',
              )
            }}
          >
            <svg
              viewBox="0 0 24 24"
              className="ml-2 h-5 w-5 shrink-0 text-ink-400"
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
              placeholder={t(
                'Search thousands of templates — “birthday”, “minimal resume”, “sale”…',
              )}
              className="w-full bg-transparent py-2 text-[15px] outline-none placeholder:text-ink-400"
            />
            <button
              type="submit"
              className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
            >
              {t('Search')}
            </button>
          </form>

          {/* quick sizes */}
          <div className="mx-auto mt-6 flex max-w-3xl flex-wrap justify-center gap-2">
            {QUICK_SIZES.map((name) => {
              const p = SIZE_PRESETS.find((s) => s.name === name)!
              return (
                <button
                  key={name}
                  onClick={() => startBlank(p.width, p.height, name)}
                  className="rounded-full border border-ink-200 bg-white px-3.5 py-1.5 text-[13px] font-medium text-ink-600 transition-colors hover:border-brand-400 hover:bg-brand-50 hover:text-brand-700"
                  title={`${p.width} × ${p.height}px`}
                >
                  {t(name)}
                </button>
              )
            })}
            <button
              onClick={() => fileRef.current?.click()}
              className="rounded-full border border-dashed border-ink-300 px-3.5 py-1.5 text-[13px] font-medium text-ink-500 hover:border-brand-400 hover:text-brand-700"
            >
              {t('Open .oab file…')}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".oab,application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void openOab(f)
                e.target.value = ''
              }}
            />
          </div>
        </div>
      </section>

      {/* recent designs */}
      {recent.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 pt-4">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-xl font-bold text-ink-950">{t('Recent designs')}</h2>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {recent.slice(0, 10).map((d) => (
              <div key={d.id} className="group relative">
                <button
                  onClick={() => navigate(`/editor/${d.id}`)}
                  className="block w-full text-left"
                >
                  <div
                    className="w-full overflow-hidden rounded-xl border border-ink-100 bg-ink-50 shadow-sm transition-all group-hover:-translate-y-0.5 group-hover:shadow-md"
                    style={{ aspectRatio: `${d.width} / ${d.height}`, maxHeight: 260 }}
                  >
                    <AutoThumb doc={d} />
                  </div>
                  <p className="mt-1.5 truncate px-0.5 text-[13px] font-medium text-ink-800">
                    {d.name}
                  </p>
                  <p className="px-0.5 text-[11px] text-ink-400">{relativeTime(d.updatedAt)}</p>
                </button>
                <button
                  title={t('Delete design')}
                  onClick={async () => {
                    if (confirm(`${t('Delete')} “${d.name}”?`)) {
                      await deleteDoc(d.id)
                      setRecent(await listDocs())
                    }
                  }}
                  className="absolute right-2 top-2 hidden h-7 w-7 items-center justify-center rounded-lg bg-white/95 text-ink-500 shadow hover:text-red-500 group-hover:flex"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-3.5 w-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  >
                    <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* categories */}
      <section className="mx-auto max-w-6xl px-4 pt-12">
        <h2 className="mb-3 text-xl font-bold text-ink-950">{t('Browse by category')}</h2>
        <div className="flex flex-wrap gap-2">
          {TEMPLATE_CATEGORIES.map((c) => (
            <Link
              key={c.id}
              to={`/templates/${c.id}`}
              className="rounded-xl border border-ink-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink-700 transition-all hover:-translate-y-0.5 hover:border-brand-400 hover:text-brand-700 hover:shadow-sm"
            >
              {categoryLabel(c.id, locale)}
            </Link>
          ))}
        </div>
      </section>

      {/* featured templates */}
      <section className="mx-auto max-w-6xl px-4 pt-12">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-xl font-bold text-ink-950">{t('Start from a template')}</h2>
          <Link
            to="/templates"
            className="text-sm font-semibold text-brand-600 hover:text-brand-700"
          >
            {t('Browse all')} {TEMPLATE_INDEX.length} →
          </Link>
        </div>
        <div className="columns-2 gap-4 sm:columns-3 lg:columns-5 [&>*]:mb-4 [&>*]:break-inside-avoid">
          {featured.map((t) => (
            <TemplateCard key={t.id} meta={t} />
          ))}
        </div>
      </section>

      <SiteFooter />
    </div>
  )
}

/** Live render of a stored document's first page, sized to its container */
function AutoThumb({ doc }: { doc: ArtboardDocument }) {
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
        <PageThumbnail page={doc.pages[0]} width={doc.width} height={doc.height} targetWidth={w} />
      )}
    </div>
  )
}
