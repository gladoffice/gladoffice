// SPDX-License-Identifier: Apache-2.0
// The gallery's size filter (docs/spec/shell.md, Home › Templates › Gallery filters): All
// sizes, then by orientation, then named formats grouped by use and aspect, not by exact
// pixels; a size no format names is one of the Other sizes.
import type { TemplateMeta } from '../types'
import { sameAspect } from '../utils/lang'
import { orientationOf, type Orientation } from './facets'

interface SizeFormat {
  id: string
  /** English label, translated by the gallery */
  label: string
  /** `<width>x<height>` of the sizes it holds */
  sizes: string[]
}

/** the named formats, in the order the filter lists them */
export const SIZE_FORMATS: SizeFormat[] = [
  { id: 'slide-16-9', label: 'Slide or screen 16:9', sizes: ['1920x1080'] },
  { id: 'youtube-thumbnail', label: 'YouTube Thumbnail', sizes: ['1280x720'] },
  { id: 'story-9-16', label: 'Story 9:16', sizes: ['1080x1920'] },
  { id: 'square-post', label: 'Square post', sizes: ['1080x1080', '1200x1200', '2000x2000'] },
  { id: 'portrait-4-5', label: 'Portrait 4:5', sizes: ['1080x1350'] },
  // A-series proportions (√2); 816 × 1123 is Letter's width on A4's height, closer to A4
  {
    id: 'a4-portrait',
    label: 'A4 / A5 portrait',
    sizes: ['794x1123', '816x1123', '816x1120', '1000x1414', '1123x1587', '559x794'],
  },
  { id: 'a4-landscape', label: 'A4 landscape', sizes: ['1123x794', '1122x794', '1123x810'] },
  { id: 'us-letter', label: 'US Letter', sizes: ['816x1056'] },
  { id: 'poster', label: 'Poster', sizes: ['1296x1728', '1080x1620', '1191x1684', '1240x1754'] },
  {
    id: 'card-5-7',
    label: 'Card 5×7',
    sizes: ['1000x1400', '1400x1000', '1500x2100', '1063x1535', '1080x1512', '1080x1400'],
  },
  {
    id: 'business-card',
    label: 'Business Card',
    sizes: ['321x208', '525x300', '1050x600', '600x1050', '525x320', '1296x864', '600x600'],
  },
  { id: 'logo', label: 'Logo', sizes: ['500x500', '800x800', '1000x1000', '1000x500', '1400x700'] },
  {
    id: 'banner',
    label: 'Banner',
    sizes: ['1500x500', '1640x624', '2560x1440', '1584x396', '1456x180', '1128x191', '1500x900'],
  },
  { id: 'web-page', label: 'Web page', sizes: ['1440x900', '1440x4000', '1440x4200'] },
  { id: 'mobile-screen', label: 'Mobile screen', sizes: ['390x844'] },
  // 800 wide and at least 2.2 times as tall: an infographic or a long scroll
  { id: 'long-page', label: 'Long page', sizes: ['800x2000'] },
  // 600 wide and at least 1.6 times as tall: an email
  { id: 'email', label: 'Email', sizes: ['600x1100', '600x1200', '600x1300', '600x1400'] },
]

export const OTHER_SIZES = 'other'

const BY_SIZE = new Map(SIZE_FORMATS.flatMap((f) => f.sizes.map((size) => [size, f.id])))

/** a template's format id, or OTHER_SIZES */
export function formatOf(meta: Pick<TemplateMeta, 'width' | 'height'>): string {
  const { width, height } = meta
  const named = BY_SIZE.get(`${width}x${height}`)
  if (named) return named
  if (width === 800 && height >= 2.2 * width) return 'long-page'
  if (width === 600 && height >= 1.6 * width) return 'email'
  return OTHER_SIZES
}

/**
 * a size choice: `all`, an orientation (`o:portrait`), a format (`f:poster`, `f:other`),
 * from an address one exact size (`s:525x300`), or in an editor the open document's shape
 * (`a:1080x1350`, This size: every template of that aspect)
 */
export type SizeChoice = string

export const ALL_SIZES = 'all'

/** This size: the shape of a document of `size` (docs/spec/editors/design.md) */
export const thisSize = (size: { width: number; height: number }): SizeChoice =>
  `a:${size.width}x${size.height}`

const ASPECT = /^a:(\d+)x(\d+)$/

/** the size choice shown: This size with no template of that shape shows every size */
export const shownSize = (list: TemplateMeta[], choice: SizeChoice): SizeChoice =>
  ASPECT.test(choice) && !withSize(list, choice).length ? ALL_SIZES : choice

/** the templates of a size choice; every template for All sizes */
export function withSize(list: TemplateMeta[], choice: SizeChoice): TemplateMeta[] {
  if (choice.startsWith('o:')) return list.filter((meta) => `o:${orientationOf(meta)}` === choice)
  if (choice.startsWith('f:')) return list.filter((meta) => `f:${formatOf(meta)}` === choice)
  if (choice.startsWith('s:'))
    return list.filter((meta) => `s:${meta.width}x${meta.height}` === choice)
  const aspect = ASPECT.exec(choice)
  if (aspect) {
    const size = { width: Number(aspect[1]), height: Number(aspect[2]) }
    return list.filter((meta) => sameAspect(meta, size))
  }
  return list
}

export interface SizeOption {
  value: SizeChoice
  /** English label, translated by the gallery (`raw` labels are shown as is) */
  label: string
  raw?: boolean
  count: number
  tier: 'all' | 'orientation' | 'format'
}

const ORIENTATIONS: [Orientation, string][] = [
  ['portrait', 'Portrait'],
  ['landscape', 'Landscape'],
  ['square', 'Square'],
]

/**
 * The size filter's options over `list` (the templates every other filter keeps): All
 * sizes, the orientations and the formats with templates, Other sizes last; the chosen
 * option stays listed at 0. A chosen exact size follows All sizes, and so does This size
 * (`here`, in an editor: the open document's shape).
 */
export function sizeOptions(
  list: TemplateMeta[],
  chosen: SizeChoice = ALL_SIZES,
  here?: { width: number; height: number },
): SizeOption[] {
  const counts = new Map<string, number>()
  for (const meta of list)
    for (const key of [`o:${orientationOf(meta)}`, `f:${formatOf(meta)}`])
      counts.set(key, (counts.get(key) ?? 0) + 1)
  const option = (value: string, label: string, tier: SizeOption['tier']): SizeOption => ({
    value,
    label,
    count: counts.get(value) ?? 0,
    tier,
  })
  const exact = /^s:(\d+)x(\d+)$/.exec(chosen)
  return [
    { value: ALL_SIZES, label: 'All sizes', count: list.length, tier: 'all' as const },
    ...(here
      ? [
          {
            value: thisSize(here),
            label: 'This size',
            count: withSize(list, thisSize(here)).length,
            tier: 'all' as const,
          },
        ]
      : []),
    ...(exact
      ? [
          {
            value: chosen,
            label: `${exact[1]} × ${exact[2]} px`,
            raw: true,
            count: withSize(list, chosen).length,
            tier: 'all' as const,
          },
        ]
      : []),
    ...ORIENTATIONS.map(([id, label]) => option(`o:${id}`, label, 'orientation')),
    ...SIZE_FORMATS.map((f) => option(`f:${f.id}`, f.label, 'format')),
    option(`f:${OTHER_SIZES}`, 'Other sizes', 'format'),
  ].filter((o) => o.tier === 'all' || o.count > 0 || o.value === chosen)
}
