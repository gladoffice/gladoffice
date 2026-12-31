// SPDX-License-Identifier: Apache-2.0
// The Remotion project export as the Export dialog runs it (docs/spec/video.md, 13): charts
// drawn, new pictures inlined and the fonts carried as the HyperFrames export does, then
// the project (./write) zipped. Loaded on demand.
import { loadPresetPlayer } from '../../animation/preset-player'
import { hasChart, loadChartRenderer } from '../../chart/render'
import { collectFonts, embeddedFontCss } from '../../fonts/embed'
import { readySounds } from '../../sound/sounds'
import type { ArtboardDocument, Page } from '../../types'
import { captionMeasurer } from '../video/captions'
import { captionFontPage } from '../hyperframes/captions'
import { inlineBlobImages } from '../picture-metadata'
import { renderPageMarkup } from '../html/render'
import { decodeDataUrl, fileExt } from '../html/assets'
import { resolveKind } from '../html/kind'
import { flyThroughPlanes, videoFlyThrough } from '../video/fly-through'
import { flyThroughStillsFor } from '../../fly-through/site/export'
import type { FlyThroughShot } from '../../fly-through/shot'
import { canvasOf, slidesOf } from '../../fly-through/slides'
import { cameraAt, nodeMatrix } from '../../fly-through/canvas/camera'
import { writeRemotion, zipRemotion, type LeftOut } from './write'

interface RemotionExport {
  blob: Blob
  /** what the project leaves out (the notice names the elements) */
  leftOut: LeftOut[]
  /** font families the export does not carry */
  missingFonts: string[]
}

/**
 * A fly-through deck's or video's kind planes and each slide's still of its world, the stills
 * as files in public/media/ (video.md 13, Fly-through); nothing without a moving fly-through
 */
async function flyThroughWorld(doc: ArtboardDocument) {
  const stills = new Map<string, FlyThroughShot>()
  const paths = new Map<string, string>()
  const media = new Map<string, Uint8Array>()
  const vs = videoFlyThrough(doc)
  if (!vs || slidesOf(vs.flyThrough) === 'flat') return { stills, paths, media }
  for (const [id, shot] of await flyThroughStillsFor(doc, resolveKind(doc))) {
    const still = shot.still && decodeDataUrl(shot.still)
    if (!still) continue
    stills.set(id, shot)
    if (paths.has(shot.still!)) continue
    const path = `media/world-${paths.size + 1}.${fileExt(still.mime)}`
    paths.set(shot.still!, path)
    media.set(path, still.bytes)
  }
  const planes = await flyThroughPlanes(vs)
  const flat = canvasOf(vs.flyThrough)
  // a flat 2D canvas is one world under one camera: its stills are drawn as a layer under
  // the slides that moves with the camera (cameraAt, as the stills were taken)
  if (!flat || flat.kind !== 'canvas' || flat.depth) return { stills, paths, media, planes }
  const frame = { width: vs.track.width, height: vs.track.height }
  const camera = (t: number) =>
    nodeMatrix(cameraAt(flat, vs.track, t), { x: 0, y: 0 }, frame, frame)
  const layer = new Map<string, string>()
  for (const [id, shot] of stills) layer.set(id, paths.get(shot.still!)!)
  return { stills: new Map(), paths, media, planes, world: { camera, stills: layer } }
}

export async function exportRemotion(source: ArtboardDocument): Promise<RemotionExport> {
  if (source.pages.some((page) => hasChart(page.elements))) await loadChartRenderer()
  await loadPresetPlayer(source.pages)
  await readySounds(source)
  const doc = await inlineBlobImages(source)
  const captionFonts = captionFontPage(doc)
  const embedded = await collectFonts(captionFonts ? [...doc.pages, captionFonts] : doc.pages)
  const fonts = new Map<string, Uint8Array>()
  for (const f of embedded.fonts) fonts.set(`fonts/${f.path}`, f.bytes)
  for (const l of embedded.licenses) fonts.set(`fonts/${l.path}`, l.bytes)
  const world = await flyThroughWorld(doc)
  const project = writeRemotion(doc, {
    scene: (i, fileFor) =>
      renderPageMarkup(
        doc,
        i,
        () => null,
        (u) => world.paths.get(u) ?? fileFor(u),
        world.stills.get(doc.pages[i]!.id),
      ),
    ...(world.planes ? { planes: world.planes, media: world.media } : {}),
    ...(world.world ? { world: world.world } : {}),
    fontCss: embeddedFontCss(embedded.fonts, (f) => `fonts/${f.path}`),
    fonts,
    missingFonts: embedded.missing,
    ...(captionFonts
      ? {
          caption: {
            markup: (page: Page) =>
              renderPageMarkup(
                { ...doc, pages: [page] },
                0,
                () => null,
                (u) => u,
              ),
            measurer: await captionMeasurer(doc),
          },
        }
      : {}),
  })
  return {
    blob: new Blob([zipRemotion(project) as BlobPart], { type: 'application/zip' }),
    leftOut: project.leftOut,
    missingFonts: embedded.missing,
  }
}
