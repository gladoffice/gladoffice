// SPDX-License-Identifier: Apache-2.0
// A deck with a continuous stage as PowerPoint (docs/spec/slides-stage.md, 5): a copy of the
// document in which every slide carries its stop's still as its background picture and the
// transition that maps (a strip a push from the right, a road a zoom); a 3D object becomes a
// 3D model on every slide with Morph (`withStageModels`); a canvas's plane is one picture that
// Morph pans and zooms (`withCanvasPlane`). A fixed camera's objects are shapes on every slide
// that Morph moves (`withFixedScene`). The deck's own stage is left out.
import type { ArtboardDocument, ElementAnimation } from '../types'
import type { Stage } from '../types-stage'
import type { MessageKey } from '../i18n/en'
import { effectOf } from '../animation/effects/index'
import { stageStops } from './edit'
import { withStageModels } from './model/pptx'
import { withCanvasPlane } from './canvas/pptx'
import { withFixedScene } from './fixed/pptx'
import { staysVisible } from './reveal'
import { pageShot } from './shot'
import { withStill } from './still'
import { stageTrack, type Track } from './track'

/** the PowerPoint transition each kind's move maps to (a space's flight is not mapped: a fade) */
const TRANSITION = { strip: 'push', road: 'zoom', model: 'fade', space: 'fade' } as const

/**
 * What of the stage PowerPoint does not play, for the export's notice (5): one line per kind,
 * only what this stage uses
 */
export function stagePptxLosses(stage: Stage): MessageKey[] {
  const own = kindLosses(stage)
  // the background layers are flattened into each slide's background (12.6)
  const moving = stage.layers?.some((l) => (l.depth ?? 0) > 0)
  const layers = 'the parallax layers|stage pptx loss' as const
  return moving && stage.kind !== 'model' && !own.includes(layers) ? [...own, layers] : own
}

function kindLosses(stage: Stage): MessageKey[] {
  switch (stage.kind) {
    case 'strip':
      return ["the hero's walk and jumps|stage pptx loss", 'the parallax layers|stage pptx loss']
    case 'road':
      return ['the flight along the road|stage pptx loss']
    case 'model':
      return Object.values(stage.stops ?? {}).some(
        (s) => s.motion === 'bounce' || s.motion === 'burst',
      )
        ? ['the bounce and burst moves|stage pptx loss']
        : []
    case 'canvas':
      if (!stage.depth) return []
      return [
        "the plane's lean|stage pptx loss",
        ...(stage.decorations?.some((d) => d.lift)
          ? ["the decorations' lift|stage pptx loss" as const]
          : []),
      ]
    case 'space': {
      const env = stage.environment
      const stops = Object.values(stage.stops ?? {})
      return [
        'the camera flight between the boards|stage pptx loss' as const,
        ...(stage.objects?.some((o) => o.spin || (o.poses && Object.keys(o.poses).length))
          ? ["the 3D objects' moves|stage pptx loss" as const]
          : []),
        ...(env?.sky || env?.stars || env?.clouds?.length
          ? ['the sky, stars and clouds in motion|stage pptx loss' as const]
          : []),
        ...(stops.some((s) => s.globe)
          ? ['the flights over the globe|stage pptx loss' as const]
          : []),
      ]
    }
    default:
      return []
  }
}

/** the deck as PowerPoint draws it; the document itself when it has no stage */
export async function withStagePptx(doc: ArtboardDocument): Promise<ArtboardDocument> {
  const stage = doc.stage
  if (!stage || doc.kind !== 'deck') return doc
  // the slides' backgrounds draw the layers (12.6): their code, as the kinds take it
  if (stage.layers?.length) await (await import('./load')).loadLayers()
  const track = stageTrack(stage, stageStops(doc), { width: doc.width, height: doc.height })
  return withRevealFades(await stagePages(doc, stage, track), track)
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
 * Zoom reveal in PowerPoint (docs/spec/slides-stage.md, 11.3): each revealing element of a slide
 * whose stop reveals fades in first, with the slide; one with an entrance of its own keeps it
 */
export function withRevealFades(doc: ArtboardDocument, track: Track): ArtboardDocument {
  const revealing = new Set(track.stops.filter((s) => s.stop.reveal).map((s) => s.id))
  if (!revealing.size) return doc
  const entering = (a?: ElementAnimation) => !!a && effectOf(a.effect).kind === 'entrance'
  return {
    ...doc,
    pages: doc.pages.map((page) =>
      !revealing.has(page.id)
        ? page
        : {
            ...page,
            elements: page.elements.map((el) =>
              staysVisible(el) || entering(el.animation) || el.animations?.some(entering)
                ? el
                : {
                    ...el,
                    animation: REVEAL_FADE,
                    ...(el.animation
                      ? { animations: [el.animation, ...(el.animations ?? [])] }
                      : {}),
                  },
            ),
          },
    ),
  }
}

async function stagePages(
  doc: ArtboardDocument,
  stage: Stage,
  track: Track,
): Promise<ArtboardDocument> {
  const { stage: _stage, ...rest } = doc
  const frame = { width: doc.width, height: doc.height }
  if (stage.kind === 'model') return withStageModels(rest, stage, track)
  if (stage.kind === 'canvas') return withCanvasPlane(rest, stage, track)
  if (stage.kind === 'fixed') return withFixedScene(rest, stage, track)
  const pages = await Promise.all(
    doc.pages.map(async (page) => {
      const shot = pageShot(doc, page, 'still')
      if (!shot) return page
      const { still } = await withStill(shot, frame)
      const stop = track.stops[shot.t]
      // the stage's move replaces the slide's own transition
      const { transition: _own, ...base } = page
      return {
        ...base,
        backgroundImage: { src: still!, mode: 'stretch' as const },
        // the move arriving at this slide; the first slide has none
        ...(stop && stop.index > 0
          ? {
              transition: {
                effect: TRANSITION[stage.kind],
                duration: stop.duration,
              },
            }
          : {}),
      }
    }),
  )
  return { ...rest, pages }
}
