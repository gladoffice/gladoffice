// SPDX-License-Identifier: Apache-2.0
// A chart film made again from changed data (docs/spec/data-film.md, Made again): its three
// scenes are drawn anew in the film they come from, which keeps all that was added to it. What
// the film drew is known by its ids, so a file needs no field for it.
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import { CLOSE, OPEN } from './data-film-kit'
import {
  FILM_KINDS,
  FILM_STYLES,
  type FilmKind,
  type FilmOptions,
  type FilmStyle,
} from './data-film-plan'

const OWN = 'film-'
const chartId = (kind: FilmKind, style: FilmStyle) => `${OWN}chart-${kind}-${style}`
const [OPENING, CLOSING] = [`${OWN}opening`, `${OWN}closing`]
const CHARTS = new Map(
  FILM_KINDS.flatMap((kind) =>
    FILM_STYLES.map((style) => [chartId(kind, style), { kind, style }] as const),
  ),
)

/** the three scenes with the ids they are known by */
export function signed(pages: Page[], kind: FilmKind, style: FilmStyle): Page[] {
  let n = 0
  const own = (el: CanvasElement): CanvasElement => ({
    ...el,
    id: `${OWN}${++n}`,
    ...(el.type === 'group' ? { children: el.children.map(own) } : {}),
  })
  const ids = [OPENING, chartId(kind, style), CLOSING]
  return pages.map((p, i) => ({ ...p, id: ids[i]!, elements: p.elements.map(own) }))
}

/** what a film was made with, or null for a document that is no chart film */
export function filmOf(
  doc: ArtboardDocument,
): Required<Pick<FilmOptions, 'kind' | 'style' | 'title' | 'seconds' | 'portrait'>> | null {
  const chart = doc.pages.find((p) => CHARTS.has(p.id))
  const portrait = doc.height > doc.width
  const [width, height] = portrait ? [1080, 1920] : [1920, 1080]
  if (doc.kind !== 'video' || !chart || doc.width !== width || doc.height !== height) return null
  const titles = [doc.pages.find((p) => p.id === OPENING), chart].flatMap(
    (p) => p?.elements.find((el) => el.name === 'Title' && el.id.startsWith(OWN)) ?? [],
  )
  // a cut title is whole in the document's name
  const title = titles.map((el) => (el.type === 'text' ? el.text : '')).find((s) => s.trim())
  return {
    ...CHARTS.get(chart.id)!,
    title: !title || title.endsWith('…') ? doc.name : title,
    seconds: Math.round(((chart.advanceAfter ?? 0) + OPEN + CLOSE) / 1000),
    portrait,
  }
}

/** the elements that are not the film's own; a group that is left empty goes */
const added = (els: readonly CanvasElement[]): CanvasElement[] =>
  els.flatMap((el): CanvasElement[] => {
    if (el.id.startsWith(OWN)) return []
    if (el.type !== 'group') return [el]
    const children = added(el.children)
    return children.length ? [{ ...el, children }] : []
  })

/** the `earlier` film with its scenes as `fresh` draws them */
export function drawnAgain(earlier: ArtboardDocument, fresh: ArtboardDocument): ArtboardDocument {
  const drawn = (p: Page) =>
    fresh.pages.find((f) => f.id === p.id || (CHARTS.has(f.id) && CHARTS.has(p.id)))
  return {
    ...earlier,
    pages: earlier.pages.map((p) => {
      const now = drawn(p)
      if (!now) return p
      const first = p.elements.findIndex((el) => el.id.startsWith(OWN))
      const [below, above] = [
        p.elements.slice(0, Math.max(0, first)),
        p.elements.slice(Math.max(0, first)),
      ]
      return {
        ...p,
        id: now.id,
        background: now.background,
        elements: [...added(below), ...now.elements, ...added(above)],
        ...(CHARTS.has(p.id) ? { advanceAfter: now.advanceAfter } : {}),
      }
    }),
  }
}
