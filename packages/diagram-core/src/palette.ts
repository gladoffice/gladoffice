// SPDX-License-Identifier: Apache-2.0
// A mind map's and a flowchart's colours from a document's theme (docs/spec/diagrams.md, Look).
import { contrastRatio } from '@gladoffice/platform/contrast'
import type { GraphBox, GraphLink } from './graph'

export interface DiagramPalette {
  /** #rrggbb, the theme's in order */
  accents: readonly string[]
  /** what the diagram lies on, and text that reads there */
  paper: string
  ink: string
}

export const OFFICE_PALETTE: DiagramPalette = {
  accents: ['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47'],
  paper: '#FFFFFF',
  ink: '#262626',
}

const ACCENT_SLOTS = ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'] as const

/** an Office theme's colours (rrggbb); a slot it does not say is the Office theme's */
export function themePalette(
  colors: Partial<Record<(typeof ACCENT_SLOTS)[number] | 'dk1' | 'lt1', string>> | null | undefined,
): DiagramPalette {
  const { accents, paper, ink } = OFFICE_PALETTE
  const of = (c: string | undefined, other: string) => (c ? `#${c}` : other)
  return {
    accents: ACCENT_SLOTS.map((slot, i) => of(colors?.[slot], accents[i]!)),
    paper: of(colors?.lt1, paper),
    ink: of(colors?.dk1, ink),
  }
}

const channels = (c: string) =>
  [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number]
const mix = (a: string, b: string, share: number) => {
  const [from, to] = [channels(a), channels(b)]
  const hex = from.map((v, i) =>
    Math.round(v + (to[i]! - v) * share)
      .toString(16)
      .padStart(2, '0'),
  )
  return `#${hex.join('')}`.toUpperCase()
}
const readable = (on: string, colors: readonly string[]) =>
  colors.reduce((best, c) =>
    contrastRatio(channels(c), channels(on)) > contrastRatio(channels(best), channels(on))
      ? c
      : best,
  )

const accentOf = (palette: DiagramPalette, accent: number) =>
  palette.accents[accent % palette.accents.length]!

export const linkColor = ({ accent }: Pick<GraphLink, 'accent'>, palette: DiagramPalette) =>
  accent === undefined ? mix(palette.ink, palette.paper, 0.3) : accentOf(palette, accent)

/** a node's fill, outline and text */
export function boxColors(box: Pick<GraphBox, 'accent' | 'tone'>, palette: DiagramPalette) {
  const accent = accentOf(palette, box.accent)
  // white unless it reads poorly: Office's own accents take white
  if (box.tone === 'solid') {
    const white = contrastRatio(channels('#FFFFFF'), channels(accent)) >= 3
    return {
      fill: accent,
      stroke: accent,
      text: white ? '#FFFFFF' : readable(accent, ['#FFFFFF', '#262626']),
    }
  }
  const fill = mix(accent, palette.paper, 0.82)
  return { fill, stroke: accent, text: readable(fill, [palette.ink, '#262626', '#FFFFFF']) }
}
