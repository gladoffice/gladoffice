import rawCatalog from './catalog.json'

export interface FontInfo {
  /** family name */
  f: string
  /** category: sans | serif | display | handwriting | mono */
  c: 'sans' | 'serif' | 'display' | 'handwriting' | 'mono'
  /** available weights */
  w: number[]
  /** has italics */
  i: boolean
  /** popularity rank (1 = most popular) */
  p: number
  /** language subsets */
  s: string[]
}

export const FONT_CATALOG = rawCatalog as FontInfo[]

const byFamily = new Map(FONT_CATALOG.map((f) => [f.f, f]))

export function fontInfo(family: string): FontInfo | undefined {
  return byFamily.get(family)
}

export function fontAvailability(family: string) {
  const info = byFamily.get(family)
  return info ? { weights: info.w, italic: info.i } : undefined
}

export const FONT_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'sans', label: 'Sans serif' },
  { id: 'serif', label: 'Serif' },
  { id: 'display', label: 'Display' },
  { id: 'handwriting', label: 'Script' },
  { id: 'mono', label: 'Mono' },
] as const

/** Families that render CJK; surfaced when the query contains CJK characters */
export function supportsCjk(info: FontInfo): boolean {
  return info.s.some(
    (s) =>
      s.includes('chinese') || s === 'japanese' || s === 'korean',
  )
}

export function searchFonts(
  query: string,
  category: string,
  limit = 400,
): FontInfo[] {
  const q = query.trim().toLowerCase()
  const hasCjkQuery = /[぀-ヿ㐀-鿿가-힯]/.test(query)
  let list = FONT_CATALOG
  if (category !== 'all') list = list.filter((f) => f.c === category)
  if (hasCjkQuery) list = list.filter(supportsCjk)
  else if (q) list = list.filter((f) => f.f.toLowerCase().includes(q))
  return list.slice(0, limit)
}

/** Sensible starting fonts shown before the user searches */
export const FEATURED_FONTS = [
  'Inter', 'Roboto', 'Open Sans', 'Montserrat', 'Poppins', 'Lato', 'Raleway',
  'Playfair Display', 'Merriweather', 'Lora', 'DM Serif Display', 'Libre Baskerville',
  'Oswald', 'Bebas Neue', 'Anton', 'Archivo Black', 'Abril Fatface', 'Alfa Slab One',
  'Pacifico', 'Dancing Script', 'Caveat', 'Great Vibes', 'Satisfy', 'Lobster',
  'Space Grotesk', 'Sora', 'Outfit', 'Manrope', 'Work Sans', 'Josefin Sans',
  'Cormorant Garamond', 'EB Garamond', 'Crimson Text', 'Source Serif 4',
  'JetBrains Mono', 'Space Mono', 'IBM Plex Mono',
  'Noto Sans SC', 'Noto Serif SC', 'ZCOOL XiaoWei', 'Ma Shan Zheng', 'Zhi Mang Xing',
]
