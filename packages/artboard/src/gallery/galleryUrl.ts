// SPDX-License-Identifier: Apache-2.0
// Gallery addresses (docs/spec/shell.md, Home › Templates › Links › Gallery addresses): every
// filter of the template gallery has a fixed query parameter, so every filtered view has a
// stable address. Values are ids or the catalogue's own values, never interface labels; a
// filter at its default is left out, and a value that is malformed or names nothing is
// ignored.
import { ALL_SIZES, OTHER_SIZES, SIZE_FORMATS, type SizeChoice } from './sizes'

/** Everything that narrows the gallery. */
export interface GalleryFilters {
  /** search text */
  query: string
  /** a category id; none is every category */
  category?: string
  /** one tag, as the catalogue writes it (own or translated) */
  tag?: string
  /** a size choice (sizes.ts): `all`, `o:<orientation>`, `f:<format>` or `s:<w>x<h>` */
  size: SizeChoice
  /** the authors ("Made with"), any of them; none is every model */
  authors: string[]
  style?: string
  /** look ids (any of them) */
  looks: string[]
  /** motion ids (any of them) */
  motions: string[]
  /** use-case or group ids (any of them) */
  uses: string[]
  /** `mine` (the reader's language first), `all`, or a language code (only designs in it) */
  language: string
}

export const GALLERY_DEFAULTS: GalleryFilters = {
  query: '',
  size: ALL_SIZES,
  authors: [],
  looks: [],
  motions: [],
  uses: [],
  language: 'mine',
}

const ORIENTATIONS = ['portrait', 'landscape', 'square']
const FORMATS = new Set([...SIZE_FORMATS.map((format) => format.id), OTHER_SIZES])
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const LANGUAGE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/
const EXACT = /^([1-9]\d{0,4})x([1-9]\d{0,4})$/
/** free text values (search, tag, model) longer than this are not an address's */
const MAX_TEXT = 200

function sizeParam(size: SizeChoice): string | undefined {
  return size === ALL_SIZES ? undefined : size.replace(/^[ofs]:/, '')
}

function sizeChoice(value: string | null): SizeChoice {
  if (!value) return ALL_SIZES
  if (ORIENTATIONS.includes(value)) return `o:${value}`
  if (FORMATS.has(value)) return `f:${value}`
  return EXACT.test(value) ? `s:${value}` : ALL_SIZES
}

const text = (value: string | null) => {
  const trimmed = value?.trim() ?? ''
  return trimmed && trimmed.length <= MAX_TEXT ? trimmed : undefined
}
const id = (value: string | null) => (value && ID.test(value) ? value : undefined)
/** a list parameter: one per value or comma-separated, sorted, without repeats */
const list = (params: URLSearchParams, name: string, valid: (value: string) => boolean) =>
  [
    ...new Set(
      params
        .getAll(name)
        .flatMap((value) => value.split(','))
        .map((value) => value.trim())
        .filter((value) => value && valid(value)),
    ),
  ].sort()
const sorted = (values: readonly string[]) => [...new Set(values)].sort()

/** The query string (without `?`) of a gallery view; '' when every filter is at its default. */
export function encodeGalleryFilters(filters: Partial<GalleryFilters>): string {
  const f = { ...GALLERY_DEFAULTS, ...filters }
  const params = new URLSearchParams()
  const add = (name: string, value: string | undefined) => value && params.append(name, value)
  add('q', f.query.trim())
  add('category', f.category)
  add('tag', f.tag)
  add('size', sizeParam(f.size))
  for (const author of sorted(f.authors)) add('model', author)
  add('style', f.style)
  for (const look of sorted(f.looks)) add('look', look)
  for (const motion of sorted(f.motions)) add('motion', motion)
  for (const use of sorted(f.uses)) add('use', use)
  add('language', f.language === GALLERY_DEFAULTS.language ? undefined : f.language)
  return params.toString()
}

/** The gallery view a query string names (with or without `?`); unknown values are ignored. */
export function decodeGalleryFilters(search: string): GalleryFilters {
  const params = new URLSearchParams(search)
  const language = params.get('language')
  const filters: GalleryFilters = {
    query: text(params.get('q')) ?? '',
    size: sizeChoice(params.get('size')),
    authors: list(params, 'model', (author) => !!text(author)),
    looks: list(params, 'look', (look) => ID.test(look)),
    motions: list(params, 'motion', (motion) => ID.test(motion)),
    uses: list(params, 'use', (use) => ID.test(use)),
    language: language && (language === 'all' || LANGUAGE.test(language)) ? language : 'mine',
  }
  const category = id(params.get('category'))
  const tag = text(params.get('tag'))
  const style = id(params.get('style'))
  if (category) filters.category = category
  if (tag) filters.tag = tag
  if (style) filters.style = style
  return filters
}

/** The gallery's address (a hash route) for a view. */
export function galleryHref(filters: Partial<GalleryFilters> = {}): string {
  const query = encodeGalleryFilters(filters)
  return query ? `#/templates?${query}` : '#/templates'
}

/** A template's address: its preview, which Copy link gives too. */
export function templateHref(id: string): string {
  return `#/templates/${encodeURIComponent(id)}`
}
