// SPDX-License-Identifier: Apache-2.0
// The styles of a chart film (docs/spec/data-film.md, Styles): the charts are drawn in the
// Isotype look, whose colours and font this changes for another's.
import type { Page } from '../types'
import { LOOK, SERIES } from './data-film-kit'
import type { FilmStyle } from './data-film-plan'

type Look = typeof LOOK & { series: readonly string[] }

/**
 * Colours of the styles of the same id (stylepick), the muted one readable as small text; the
 * second of `series` is `primary`, as in the Isotype look. A font is no wider than Jost, which
 * the texts are fitted for.
 */
const LOOKS: Record<Exclude<FilmStyle, 'isotype'>, Look> = {
  swiss: {
    ground: '#F5F5F2',
    ink: '#111111',
    muted: '#5F5D5E',
    line: '#C6C6C4',
    primary: '#E1251B',
    font: 'Inter',
    series: [
      '#1D3557',
      '#E1251B',
      '#5E8C61',
      '#D9902F',
      '#3D8C95',
      '#7B506F',
      '#8A7356',
      '#6C8EBF',
      '#93933A',
      '#6E6C6D',
    ],
  },
  editorial: {
    ground: '#F7F4EE',
    ink: '#151515',
    muted: '#635F5E',
    line: '#C9C7C2',
    primary: '#8C2F1F',
    font: 'Lora',
    series: [
      '#2F4858',
      '#8C2F1F',
      '#7D8F69',
      '#C08A3E',
      '#4F7C82',
      '#80566B',
      '#9A7B5B',
      '#6F87A8',
      '#A19A52',
      '#67635E',
    ],
  },
  'dark-tech': {
    ground: '#07080B',
    ink: '#ECEEF3',
    muted: '#9A9DA5',
    line: '#34363D',
    primary: '#7C8CFF',
    font: 'Inter',
    series: [
      '#36E2C4',
      '#7C8CFF',
      '#FFB454',
      '#FF7A90',
      '#5CC8FF',
      '#C792EA',
      '#B5E45A',
      '#F2D16B',
      '#FF9E6D',
      '#A3A8B4',
    ],
  },
  chalkboard: {
    ground: '#2F3E36',
    ink: '#F2F0E6',
    muted: '#B4C0B8',
    line: '#566A5F',
    primary: '#E8C76A',
    font: 'Figtree',
    series: [
      '#9AD0EC',
      '#E8C76A',
      '#E79A9A',
      '#A8D8A0',
      '#F2B27A',
      '#C9B1E4',
      '#D9D3B8',
      '#7FB8B0',
      '#D6D46D',
      '#C3CCC6',
    ],
  },
}

/** the pages in another style */
export function inStyle(pages: Page[], style: FilmStyle | undefined): Page[] {
  if (!style || style === 'isotype') return pages
  const look = LOOKS[style]
  const colours = new Map(SERIES.map((c, i) => [c, look.series[i]!]))
  for (const key of ['ground', 'ink', 'muted', 'line', 'primary'] as const)
    colours.set(LOOK[key], look[key])
  const paint = (v: unknown) => colours.get(v as string) ?? v
  return JSON.parse(JSON.stringify(pages), (key, v: unknown) => {
    if (key === 'fontFamily') return v === LOOK.font ? look.font : v
    if (key === 'pointColors') return (v as unknown[]).map(paint)
    return ['fill', 'stroke', 'color', 'background'].includes(key) ? paint(v) : v
  }) as Page[]
}
