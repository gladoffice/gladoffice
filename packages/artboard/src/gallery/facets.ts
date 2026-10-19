// SPDX-License-Identifier: Apache-2.0
// Every way to narrow the template catalogue is one facet: how its choices are
// derived from the catalogue, how a template matches a choice, and what (if
// anything) a card shows for it. The gallery renders whichever facets the host
// lists, in that order, so a new "filter by …" is one entry here.
import type { TemplateMeta } from '../types'
import { chroma, hue, luminance } from '../utils/color'
import { catalogLanguages, languageName } from '../utils/lang'

export interface FacetOption {
  value: string
  /** English label, translated by the gallery (`raw` options are shown as is) */
  label: string
  raw?: boolean
  count?: number
  /** color swatch for `swatches` controls */
  swatch?: string
}

export interface CardBadge {
  /** text shown on the card (English unless `raw`) */
  text: string
  params?: Record<string, string | number>
  raw?: boolean
  /** tooltip (English) */
  title?: string
  titleParams?: Record<string, string | number>
  corner: 'start' | 'end'
}

export interface FacetFilter {
  control: 'segmented' | 'select' | 'swatches' | 'toggle'
  /** English accessible label of the control */
  label: string
  /** the choice that applies no filter */
  any: string
  options(index: TemplateMeta[], locale: string): FacetOption[]
  matches(meta: TemplateMeta, value: string): boolean
  /** hide the control when it has fewer than this many choices (default 2) */
  minOptions?: number
}

/** A facet can filter the gallery, label the cards, or both. */
export interface TemplateFacet {
  id: string
  filter?: FacetFilter
  /** badges this facet puts on a template card */
  badges?(meta: TemplateMeta): CardBadge[]
}

/** Which facets a host shows as filters and which as card badges, in order. */
export interface TemplateView {
  filters: string[]
  badges: string[]
}

// No language filter (templates show in the reader's language, which ranks first
// through the language facet's default) and no photo filter, as in the Slides panel.
export const DEFAULT_TEMPLATE_VIEW: TemplateView = {
  filters: ['orientation', 'color', 'author'],
  badges: ['author', 'pages'],
}

export type Orientation = 'portrait' | 'landscape' | 'square'

export function orientationOf(meta: TemplateMeta): Orientation {
  const ratio = meta.width / meta.height
  if (ratio > 1.05) return 'landscape'
  if (ratio < 0.95) return 'portrait'
  return 'square'
}

const isHue = (color: string, from: number, to: number) => {
  if (chroma(color) < 0.2) return false
  const h = hue(color)
  return from < to ? h >= from && h < to : h >= from || h < to
}

/** Color families; swatches show template colors (document data), not chrome. */
export const COLOR_FAMILIES: {
  id: string
  label: string
  swatch: string
  test(c: string): boolean
}[] = [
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

export const TEMPLATE_FACETS: Record<string, TemplateFacet> = {
  orientation: {
    id: 'orientation',
    filter: {
      label: 'Orientation',
      control: 'segmented',
      any: 'all',
      options: () => [
        { value: 'all', label: 'All' },
        { value: 'portrait', label: 'Portrait' },
        { value: 'landscape', label: 'Landscape' },
        { value: 'square', label: 'Square' },
      ],
      matches: (meta, value) => orientationOf(meta) === value,
    },
  },
  language: {
    id: 'language',
    filter: {
      label: 'Language of the design',
      control: 'select',
      // "mine" keeps every design and ranks the reader's language first (see rankByLanguage)
      any: 'mine',
      options: (index, locale) => [
        { value: 'mine', label: 'My language first' },
        { value: 'all', label: 'All languages' },
        ...catalogLanguages(index).map(({ code, count }) => ({
          value: code,
          label: `${languageName(code, locale)} (${count})`,
          raw: true,
        })),
      ],
      matches: (meta, value) => value === 'all' || meta.lang === value,
    },
  },
  color: {
    id: 'color',
    filter: {
      label: 'Color',
      control: 'swatches',
      any: '',
      options: () =>
        COLOR_FAMILIES.map((family) => ({
          value: family.id,
          label: family.label,
          swatch: family.swatch,
        })),
      matches: (meta, value) => {
        const family = COLOR_FAMILIES.find((candidate) => candidate.id === value)
        return !family || meta.palette.some(family.test)
      },
    },
  },
  photos: {
    id: 'photos',
    filter: {
      label: 'No photos needed',
      control: 'toggle',
      any: '',
      options: () => [{ value: 'none', label: 'No photos needed' }],
      matches: (meta) => !meta.photos,
      minOptions: 1,
    },
  },
  author: {
    id: 'author',
    filter: {
      label: 'Made with',
      control: 'select',
      any: 'all',
      options: (index) => [
        { value: 'all', label: 'Made with: any model' },
        // most recent model names sort first
        ...[...new Set(index.map((meta) => meta.author).filter((a): a is string => !!a))]
          .sort((a, b) => b.localeCompare(a))
          .map((author) => ({ value: author, label: author, raw: true })),
      ],
      matches: (meta, value) => meta.author === value,
      // the "any model" choice plus at least two models
      minOptions: 3,
    },
    badges: (meta) =>
      meta.author
        ? [
            {
              text: meta.author,
              raw: true,
              title: 'Made with {author}',
              titleParams: { author: meta.author },
              corner: 'start',
            },
          ]
        : [],
  },
  pages: {
    id: 'pages',
    badges: (meta) => [
      ...(meta.scroll ? [{ text: 'Long page', corner: 'end' as const }] : []),
      ...((meta.pageCount ?? 1) > 1
        ? [
            {
              text: '{count} pages',
              params: { count: meta.pageCount ?? 1 },
              corner: 'end' as const,
            },
          ]
        : []),
    ],
  },
}

/** Apply every active facet choice; unknown facet ids are ignored. */
export function filterByFacets(
  list: TemplateMeta[],
  choices: Record<string, string>,
): TemplateMeta[] {
  const active = Object.entries(choices)
    .map(([id, value]) => [TEMPLATE_FACETS[id]?.filter, value] as const)
    .filter(([filter, value]) => filter && value !== filter.any && value !== '')
  if (!active.length) return list
  return list.filter((meta) => active.every(([filter, value]) => filter!.matches(meta, value)))
}

/** a card badge's look: on the scrim, in both themes */
export const BADGE_CLASS =
  'rounded-full bg-scrim/65 px-1.5 py-0.5 text-[9px] font-semibold leading-none text-on-scrim backdrop-blur-sm'

/** The badges a card shows for the host's chosen facets, in that order. */
export function cardBadges(meta: TemplateMeta, ids: string[]): CardBadge[] {
  return ids.flatMap((id) => TEMPLATE_FACETS[id]?.badges?.(meta) ?? [])
}
