import { Link } from 'react-router-dom'
import { useLocale, useT, type TemplateMeta } from '@artboard/editor'
import { categoryLabel } from '@artboard/templates'
import { TemplateCard } from './TemplateCard'

export function TemplateShelf({
  title,
  category,
  total,
  items,
  columns,
  categoryLinks = false,
}: {
  title: string
  category?: string
  total?: number
  items: TemplateMeta[]
  columns: string
  categoryLinks?: boolean
}) {
  const t = useT()
  const [locale] = useLocale()
  if (!items.length) return null
  const headingId = `shelf-${(category ?? title).replace(/\W+/g, '-').toLowerCase()}`
  return (
    <section aria-labelledby={headingId} className="mx-auto max-w-6xl px-4 pt-12">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 id={headingId} className="text-xl font-bold text-ink-950">
          {title}
        </h2>
        {category && (
          <Link
            to={`/templates/${category}`}
            className="shrink-0 text-sm font-semibold text-brand-600 hover:text-brand-700"
          >
            {t('See all')} {total} →
          </Link>
        )}
      </div>
      <div className={`grid items-start gap-4 ${columns}`}>
        {items.map((meta) => (
          <div key={meta.id}>
            <TemplateCard meta={meta} />
            {categoryLinks && (
              <Link
                to={`/templates/${meta.category}`}
                className="mt-1 inline-block px-0.5 text-xs font-semibold text-brand-600 hover:underline"
              >
                {categoryLabel(meta.category, locale)} →
              </Link>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
