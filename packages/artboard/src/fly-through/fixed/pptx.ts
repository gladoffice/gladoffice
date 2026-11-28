// SPDX-License-Identifier: Apache-2.0
/**
 * A fixed camera deck for PowerPoint (docs/spec/fly-through.md, 13.6): native shapes and
 * Morph. Every slide gets each scene object as an ordinary element at that slide's state (an
 * in-between colour mixed), first on the slide so it stands behind the slide's elements, named
 * `!!fixed-<id>` so that Morph pairs it across slides; the backdrop as the slide's fill.
 */
import type { ArtboardDocument, CanvasElement } from '../../types'
import type { FixedFlyThrough } from '../../types-fly-through'
import { mixColors } from '../../utils/color'
import type { Track } from '../track'
import { fixedBox, fixedPlace } from './paint'
import { objectAtStop, type FixedObjectAt } from './scene'

/** the Morph name PowerPoint pairs an object by */
const fixedMorphName = (id: string) => `!!fixed-${id}`

/** the looks' colours blended by their shares, as the layer draws them over one another */
function blended(at: FixedObjectAt): string | undefined {
  let colour: string | undefined
  let sum = 0
  for (const { look, weight } of at.looks) {
    if (look.colour === undefined || weight <= 0) continue
    sum += weight
    colour = colour === undefined ? look.colour : mixColors(colour, look.colour, weight / sum)
  }
  return colour
}

/** the object as an element of slide `page` at its state there */
function objectOnSlide(at: FixedObjectAt, track: Track, page: string): CanvasElement {
  const el = at.element
  const colour = blended(at)
  const field = el.type === 'shape' ? 'fill' : el.type === 'text' ? 'color' : null
  const box = fixedBox(el, fixedPlace(track, track))
  return {
    ...el,
    x: box.left,
    y: box.top,
    width: box.width,
    height: box.height,
    id: `${el.id}-${page}`,
    name: fixedMorphName(el.id),
    ...(field && colour !== undefined ? { [field]: colour } : {}),
  } as CanvasElement
}

/** a copy of `doc` with the scene on every slide of the fly-through and Morph between them */
export function withFixedScene(
  doc: ArtboardDocument,
  flyThrough: FixedFlyThrough,
  track: Track,
): ArtboardDocument {
  const { flyThrough: _left, ...rest } = doc
  const stops = new Map(track.stops.map((s, i) => [s.id, i]))
  return {
    ...rest,
    pages: doc.pages.map((page) => {
      const i = stops.get(page.id)
      if (i === undefined) return page
      const scene = (flyThrough.objects ?? [])
        .filter((o) => !o.element.hidden)
        .map((o) => objectOnSlide(objectAtStop(o, track, i), track, page.id))
      const { transition: _own, ...base } = page
      return {
        ...base,
        ...(flyThrough.backdrop
          ? { background: flyThrough.backdrop, backgroundImage: undefined }
          : {}),
        elements: [...scene, ...page.elements],
        ...(i > 0
          ? { transition: { effect: 'morph' as const, duration: track.stops[i]!.duration } }
          : {}),
      }
    }),
  }
}
