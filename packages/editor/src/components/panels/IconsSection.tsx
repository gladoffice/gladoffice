import { createElement, useEffect, useMemo, useState } from 'react'
import { QrCode, Search } from 'lucide-react'
import { useT } from '../../i18n'
import { createIconImage, createQrImage } from '../../utils/generated'
import { designScale, insertElements } from '../actions'

/** lucide's plain-data format: [tag, attributes][] on a 24×24 grid */
type IconNode = [string, Record<string, string | number>][]
type IconMap = Record<string, IconNode>

/**
 * The full icon set (plain data from the framework-free `lucide` package) is
 * its own lazily loaded chunk, fetched only when this section first opens.
 * Aliases point at the same arrays, so they are folded away.
 */
let iconsPromise: Promise<IconMap> | null = null
function loadIcons(): Promise<IconMap> {
  iconsPromise ??= import('lucide').then((m) => {
    const seen = new Set<unknown>()
    const out: IconMap = {}
    for (const [name, node] of Object.entries(m.icons as unknown as IconMap)) {
      if (seen.has(node)) continue
      seen.add(node)
      out[name] = node
    }
    return out
  })
  return iconsPromise
}

const FEATURED = [
  'Star',
  'Heart',
  'Check',
  'CircleCheck',
  'ArrowRight',
  'ArrowUpRight',
  'Phone',
  'Mail',
  'MapPin',
  'Calendar',
  'Clock',
  'Globe',
  'Camera',
  'Music',
  'Gift',
  'Sparkles',
  'Sun',
  'Moon',
  'Leaf',
  'Flower2',
  'Coffee',
  'Utensils',
  'Pizza',
  'Wine',
  'ShoppingBag',
  'Tag',
  'Percent',
  'Trophy',
  'Award',
  'Crown',
  'GraduationCap',
  'BookOpen',
  'Briefcase',
  'Rocket',
  'Lightbulb',
  'Zap',
  'Flame',
  'Smile',
  'Users',
  'User',
  'House',
  'Building2',
  'Car',
  'Plane',
  'Ticket',
  'PartyPopper',
  'Cake',
  'Wifi',
  'Play',
  'Mic',
  'Pencil',
  'Palette',
  'PawPrint',
  'Dumbbell',
  'HeartHandshake',
  'Stethoscope',
  'Scissors',
  'Shield',
  'Lock',
  'Search',
  'ThumbsUp',
  'MessageCircle',
  'Send',
  'Bell',
]

const MAX_RESULTS = 120

const escapeAttr = (v: string | number) =>
  String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** SVG markup of an icon's inner elements */
function iconMarkup(node: IconNode): string {
  return node
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .map(([k, v]) => `${k}="${escapeAttr(v)}"`)
          .join(' ')}/>`,
    )
    .join('')
}

function IconPreview({ node }: { node: IconNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {node.map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs }))}
    </svg>
  )
}

/** "ArrowUpRight" → "arrow up right" for display and search */
function words(name: string) {
  return name.replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase()
}

export function IconsSection() {
  const t = useT()
  const [icons, setIcons] = useState<IconMap | null>(null)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    let alive = true
    loadIcons().then((m) => alive && setIcons(m))
    return () => {
      alive = false
    }
  }, [])

  const names = useMemo(() => {
    if (!icons) return []
    const q = query.trim().toLowerCase()
    if (!q) return FEATURED.filter((n) => icons[n]).slice(0, expanded ? undefined : 18)
    const all = Object.keys(icons)
    const hits = all.filter(
      (n) => words(n).includes(q) || n.toLowerCase().includes(q.replace(/\s+/g, '')),
    )
    // names that start with the query first
    hits.sort((a, b) => Number(!words(a).startsWith(q)) - Number(!words(b).startsWith(q)))
    return hits.slice(0, MAX_RESULTS)
  }, [icons, query, expanded])

  const insertIcon = (name: string) => {
    const node = icons?.[name]
    if (!node) return
    const size = Math.round(160 * designScale())
    insertElements([
      createIconImage(
        { name: words(name), markup: iconMarkup(node), color: '#1f232d', strokeWidth: 2 },
        { width: size, height: size },
      ),
    ])
  }

  const insertQr = () => {
    const size = Math.round(240 * designScale())
    insertElements([
      createQrImage(
        { text: 'https://artboard.com', color: '#1f232d', background: '#ffffff' },
        { width: size, height: size },
      ),
    ])
  }

  return (
    <div>
      <div className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
        {t('Icons')}
      </div>
      <div className="px-3">
        <label className="flex items-center gap-2 rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs text-ink-700 focus-within:border-brand-400">
          <Search size={14} className="shrink-0 text-ink-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Search 1,600+ icons (English)')}
            className="w-full bg-transparent outline-none placeholder:text-ink-400"
          />
        </label>
      </div>
      {!icons ? (
        <div className="px-3 py-6 text-center text-xs text-ink-400">{t('Loading icons…')}</div>
      ) : names.length === 0 ? (
        <div className="px-3 py-6 text-center text-xs text-ink-400">{t('No icons found')}</div>
      ) : (
        <div className="grid grid-cols-6 gap-0.5 px-3 pt-2">
          {names.map((name) => {
            const node = icons[name]
            return (
              <button
                key={name}
                type="button"
                title={words(name)}
                aria-label={words(name)}
                onClick={() => insertIcon(name)}
                className="flex aspect-square items-center justify-center rounded-lg text-ink-600 transition-colors hover:bg-brand-50 hover:text-brand-600"
              >
                <IconPreview node={node} />
              </button>
            )
          })}
        </div>
      )}
      {icons && !query.trim() && !expanded && (
        <div className="px-3 pt-1">
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="w-full rounded-lg py-1 text-[11px] font-semibold text-brand-600 hover:bg-brand-50"
          >
            {t('Show more icons')}
          </button>
        </div>
      )}
      <div className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
        {t('QR code')}
      </div>
      <div className="px-3">
        <button
          type="button"
          onClick={insertQr}
          className="flex w-full items-center gap-2.5 rounded-xl border border-ink-200 p-2.5 text-left transition-colors hover:border-brand-400 hover:bg-brand-50/40"
        >
          <QrCode size={22} className="shrink-0 text-ink-700" />
          <span>
            <span className="block text-xs font-semibold text-ink-800">{t('Add a QR code')}</span>
            <span className="block text-[11px] text-ink-400">
              {t('Links to any website — edit the link in the toolbar')}
            </span>
          </span>
        </button>
      </div>
    </div>
  )
}
