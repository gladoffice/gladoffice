// SPDX-License-Identifier: Apache-2.0
// A deck with a fly-through as PowerPoint (docs/spec/fly-through.md, 5): a copy of the
// document in which every slide carries its stop's still as its background picture and the
// transition that maps (a strip a push from the right, a road a zoom); a 3D model fly-through becomes a
// 3D model element on every slide with Morph (`withFlyThroughModels`); a canvas's plane is one picture that
// Morph pans and zooms (`withCanvasPlane`). A fixed camera's objects are shapes on every slide
// that Morph moves (`withFixedScene`). The deck's own fly-through is left out.
import type { ArtboardDocument, ElementAnimation } from '../types'
import type { FlyThrough } from '../types-fly-through'
import type { MessageKey } from '../i18n/en'
import { effectOf } from '../animation/effects/index'
import { flyThroughStops } from './edit'
import { withFlyThroughModels } from './model/pptx'
import { withCanvasPlane } from './canvas/pptx'
import { withFixedScene } from './fixed/pptx'
import { revealing } from './reveal'
import { slidesOf } from './slides'
import { pageShot } from './shot'
import { withStill } from './still'
import { flyThroughTrack, type Track } from './track'
import { drawnLayers } from './layers/fit'

/** the PowerPoint transition each kind's move maps to (a space's flight is not mapped: a fade) */
const TRANSITION = {
  strip: 'push',
  road: 'zoom',
  model: 'morph',
  space: 'fade',
  canvas: 'morph',
  fixed: 'morph',
} as const

/**
 * What of the fly-through PowerPoint does not play, for the export's notice (5): one line per kind,
 * only what this fly-through uses
 */
export function flyThroughPptxLosses(flyThrough: FlyThrough): MessageKey[] {
  const own = kindLosses(flyThrough)
  // the background layers are flattened into each slide's background (12.6)
  const moving = drawnLayers(flyThrough)?.some((l) => (l.depth ?? 0) > 0)
  const layers = 'the parallax layers|fly-through pptx loss' as const
  if (moving && flyThrough.kind !== 'model' && !own.includes(layers)) own.push(layers)
  if (slidesOf(flyThrough) === 'canvas')
    own.push('the 2D canvas camera moves|fly-through pptx loss')
  return own
}

function kindLosses(flyThrough: FlyThrough): MessageKey[] {
  switch (flyThrough.kind) {
    case 'strip':
      return [
        "the hero's walk and jumps|fly-through pptx loss",
        'the parallax layers|fly-through pptx loss',
      ]
    case 'road':
      return ['the flight along the road|fly-through pptx loss']
    case 'model':
      return Object.values(flyThrough.stops ?? {}).some(
        (s) => s.motion === 'bounce' || s.motion === 'burst',
      )
        ? ['the bounce and burst moves|fly-through pptx loss']
        : []
    case 'canvas':
      if (!flyThrough.depth) return []
      return [
        "the plane's lean|fly-through pptx loss",
        ...(flyThrough.decorations?.some((d) => d.lift)
          ? ["the decorations' lift|fly-through pptx loss" as const]
          : []),
      ]
    case 'space': {
      const env = flyThrough.environment
      const stops = Object.values(flyThrough.stops ?? {})
      return [
        'the camera flight between the boards|fly-through pptx loss' as const,
        ...(flyThrough.objects?.some((o) => o.spin || (o.poses && Object.keys(o.poses).length))
          ? ["the 3D objects' moves|fly-through pptx loss" as const]
          : []),
        ...(env?.sky || env?.stars || env?.clouds?.length
          ? ['the sky, stars and clouds in motion|fly-through pptx loss' as const]
          : []),
        ...(stops.some((s) => s.globe)
          ? ['the flights over the globe|fly-through pptx loss' as const]
          : []),
      ]
    }
    default:
      return []
  }
}

/** the deck as PowerPoint draws it; the document itself when it has no fly-through */
export async function withFlyThroughPptx(doc: ArtboardDocument): Promise<ArtboardDocument> {
  const flyThrough = doc.flyThrough
  if (!flyThrough || doc.kind !== 'deck') return doc
  // the slides' backgrounds draw the layers (12.6): their code, as the kinds take it
  if (flyThrough.layers?.length) await (await import('./load')).loadLayers()
  const track = flyThroughTrack(flyThrough, flyThroughStops(doc), {
    width: doc.width,
    height: doc.height,
  })
  return withRevealFades(await flyThroughPages(doc, flyThrough, track), track)
}

/** a revealing element's entrance in PowerPoint (11.3) */
const REVEAL_FADE: ElementAnimation = {
  effect: 'fade',
  duration: 500,
  delay: 0,
  trigger: 'auto',
  order: -1,
}

/**
 * Zoom reveal in PowerPoint (docs/spec/fly-through.md, 11.3): each revealing element of a slide
 * whose stop reveals fades in first, with the slide; one with an entrance of its own keeps it
 */
export function withRevealFades(doc: ArtboardDocument, track: Track): ArtboardDocument {
  const stops = new Set(track.stops.filter((s) => s.stop.reveal).map((s) => s.id))
  if (!stops.size) return doc
  const entering = (a?: ElementAnimation) => !!a && effectOf(a.effect).kind === 'entrance'
  return {
    ...doc,
    pages: doc.pages.map((page) => {
      if (!stops.has(page.id)) return page
      const fading = new Set(revealing(page.elements))
      return {
        ...page,
        elements: page.elements.map((el) =>
          !fading.has(el) || entering(el.animation) || el.animations?.some(entering)
            ? el
            : {
                ...el,
                animation: REVEAL_FADE,
                ...(el.animation ? { animations: [el.animation, ...(el.animations ?? [])] } : {}),
              },
        ),
      }
    }),
  }
}

async function flyThroughPages(
  doc: ArtboardDocument,
  flyThrough: FlyThrough,
  track: Track,
): Promise<ArtboardDocument> {
  const { flyThrough: _flyThrough, ...rest } = doc
  const frame = { width: doc.width, height: doc.height }
  const slides = slidesOf(flyThrough)
  if (slides === 'scene') {
    if (flyThrough.kind === 'model') return withFlyThroughModels(rest, flyThrough, track)
    if (flyThrough.kind === 'canvas') return withCanvasPlane(rest, flyThrough, track)
    if (flyThrough.kind === 'fixed') return withFixedScene(rest, flyThrough, track)
  }
  const pages = await Promise.all(
    doc.pages.map(async (page) => {
      const shot = pageShot(doc, page, 'still')
      if (!shot) return page
      const { still } = await withStill(shot, frame)
      const stop = track.stops[shot.t]
      const backgroundImage = { src: still!, mode: 'stretch' as const }
      if (slides === 'flat') return { ...page, backgroundImage }
      const { transition: _own, ...base } = page
      return {
        ...base,
        backgroundImage,
        ...(stop && stop.index > 0
          ? { transition: { effect: TRANSITION[flyThrough.kind], duration: stop.duration } }
          : {}),
      }
    }),
  )
  return { ...rest, pages }
}
