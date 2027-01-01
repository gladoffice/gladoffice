// SPDX-License-Identifier: Apache-2.0
// The page script of the CLI's design and slide renderer (formats/design-render.ts,
// docs/spec/agent-editors.md, Render): the canvas's own PageRenderer, bundled for the
// browser by design-page.mjs and run in a headless Chrome, which lays the text out as the
// editor does. The CLI takes the picture with the browser's screenshot. The page loads
// nothing: pictures are data URLs; GladOffice fonts come as data URLs from the CLI
// (`gladofficeUseFonts`), other families are the machine's own.
import { flushSync, mount, unmount } from 'svelte'
import PageRenderer from '@gladoffice/artboard/PageRenderer.svelte'
import { hasChart, loadChartRenderer } from '@gladoffice/artboard/chart/render'
import { mountRenderedPage } from '@gladoffice/artboard/export/rasterize'
import { registerArtboardCapabilities } from '@gladoffice/artboard/capabilities'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { pageHeight } from '@gladoffice/artboard/utils/pages'
import { loadDeviceFamilies, probeDeviceFonts } from '@gladoffice/fonts/device'
import { loadPresetPlayer } from '@gladoffice/artboard/animation/preset-player'
import { readySounds } from '@gladoffice/artboard/sound/sounds'
import { artboardPlayer, type Player } from '@gladoffice/artboard/animation/player'
import { livePieces } from '@gladoffice/artboard/animation/pieces'
import { renderPageMarkup } from '@gladoffice/artboard/export/html/render'
import { writeComposition, zipComposition } from '@gladoffice/artboard/export/hyperframes/write'
import { withLiveModelClips } from '@gladoffice/artboard/export/hyperframes/index'
import { isPosterStale } from '@gladoffice/artboard/model3d/camera'
import { renderPoster } from '@gladoffice/artboard/model3d/poster'
import { movingClips } from '@gladoffice/artboard/model3d/site/clips'
import { model3dClip, model3dReader, modelBytes } from '@gladoffice/artboard/export/video/model3d'
import type { Model3dElement } from '@gladoffice/artboard/types'
import { documentText } from '@gladoffice/artboard/layout/direction'
import { documentLanguage } from '@gladoffice/templates/detect-lang'
import { rasterizeOnPage } from '@gladoffice/pptx-artboard/raster'
import { dataUrlBytes, toBase64 } from '@gladoffice/platform/base64'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { captionAt, captionStyle } from '@gladoffice/artboard/video/captions'
import { captionPage } from '@gladoffice/artboard/export/video/captions'
import { clipSettings, elementShown, isVideo } from '@gladoffice/artboard/video/model'
import { forEachElement } from '@gladoffice/artboard/utils/pages'
import { clipReader } from '@gladoffice/artboard/export/video/run'
import { clipState } from '@gladoffice/artboard/export/video/scene'
import { mediaFrameCss } from '@gladoffice/artboard/media/frame'
import { stageLightFields } from '@gladoffice/artboard/video/stage-lightfield'
import { blobOf } from '@gladoffice/platform/base64'
import type { MediaElement } from '@gladoffice/artboard/types'
import { sceneBlocks } from '@gladoffice/artboard/video/rows'
import { videoAt, type VideoPlan } from '@gladoffice/artboard/export/video/plan'
import {
  perspectiveOf,
  planeMatrix,
  flyThroughDrive,
} from '@gladoffice/artboard/export/video/fly-through-frames'
import { pageShot } from '@gladoffice/artboard/fly-through/shot'
import { revealAt, revealPage } from '@gladoffice/artboard/fly-through/reveal'
import { slidesOf } from '@gladoffice/artboard/fly-through/slides'
import { PER_PAGE_MS } from '@gladoffice/artboard/export/dialog-exports'
import { exportAnimationCss, transitionAnimation } from '@gladoffice/artboard/animation/keyframes'
import type { ParamValue } from '@gladoffice/artboard/animation/registry'
import type { TransitionEffect } from '@gladoffice/artboard/types'
import { filmCss, filmOf, hasLook, previewGrainFrame } from '@gladoffice/artboard/video/film'
import { bloomFilter, bloomGain } from '@gladoffice/artboard/video/bloom'
import { grainTileUrl } from '@gladoffice/artboard/export/video/look'
import { pretextMeasurer } from '@gladoffice/artboard/keep/measure'
import { fontStack } from '@gladoffice/fonts/fallback'
import { useArtboardCss } from './design-page-css'
import { planOf, timelineOf } from './design-page-plan'
// the MP4 export (convert --to mp4) and the Export dialog's other exports (convert --to
// pdf, png, jpg, pptx, html) add their own functions to the page
import { drawCode } from './design-page-video'
import './design-page-files'
// so do the SVG editor's video, GIF and frame exports (svg export, convert .svg)
import './design-page-svg'
// sound files Node cannot decode (audio read and apply on MP3, M4A, Ogg)
import './design-page-audio'
// a video file as a GIF (convert clip.mp4 --to gif)
import './design-page-video-gif'
import './design-page-watch'

// the chart renderer and PowerPoint (convert --to pptx) are the only capabilities these
// pages reach (docs/spec/architecture.md, Artboard capabilities); the others would put
// whole editors into this script
registerArtboardCapabilities({
  pptxChart: () => import('@gladoffice/pptx-artboard/chart'),
  pptx: () => import('@gladoffice/pptx-artboard'),
  pptxOpen: () => import('@gladoffice/pptx-artboard/open'),
  pptxPlayer: () => import('@gladoffice/pptx-artboard/preset-player'),
})

let shown:
  | {
      dispose(): void
      apps: ReturnType<typeof mount>[]
      host: HTMLElement
      player?: Player
      /** the scene under a transition (renderMoment) */
      under?: { dispose(): void; player: Player }
    }
  | undefined

/**
 * Shows page `index` of `doc` at the top-left of the page; its size in CSS px. The page is
 * mounted as every web export mounts it (`mountRenderedPage`: an animated SVG picture as its
 * still drawing, an SVG picture's text with its fonts, media still), then moved from its
 * offscreen place to the top-left corner, where the CLI's screenshot takes it.
 */
async function renderPage(
  doc: ArtboardDocument,
  index: number,
): Promise<{ width: number; height: number }> {
  useArtboardCss()
  if (shown) {
    shown.player?.cancel()
    shown.under?.player.cancel()
    shown.under?.dispose()
    for (const app of shown.apps) void unmount(app)
    shown.dispose()
    shown = undefined
  }
  const page = doc.pages[index]!
  const width = doc.width
  const height = pageHeight(doc, page)
  // only a moment on the video's clock is drawn over black, as the export draws it (renderMoment)
  document.body.style.background = ''
  // a deck's or a video's fly-through behind the page at its stop (fly-through.md, 5)
  const { node, dispose } = await mountRenderedPage(
    page,
    width,
    height,
    index + 1,
    pageShot(doc, page, 'still'),
  )
  const host = node.parentElement!
  host.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;overflow:hidden`
  shown = { dispose, apps: [], host }
  return { width, height }
}

/** Declare the CLI's @font-face rules; the `probe` families this machine has installed. */
async function useFonts(css: string, probe: string[]): Promise<string[]> {
  if (css) {
    const style = document.createElement('style')
    // the fonts' @font-face rules (renderPage adds the stylesheets)
    style.textContent = css
    document.head.append(style)
  }
  return probeDeviceFonts(probe)
}

/**
 * Page `index` as it shows `t` ms into its own clock (docs/spec/video.md, 6, render --time):
 * the player sought to that moment, as the preview stage shows it and the MP4 export
 * captures what it cannot draw from a picture (text segments, count ups, strokes drawn so
 * far, pieces). Transitions show at rest.
 */
async function renderFrame(
  doc: ArtboardDocument,
  index: number,
  t: number,
): Promise<{ width: number; height: number; idle?: boolean }> {
  const size = await renderPage(doc, index)
  await loadPresetPlayer(doc.pages)
  const page = doc.pages[index]!
  const timeline = timelineOf(doc, page)
  const player = artboardPlayer(shown!.host, timeline, livePieces)
  shown!.player = player
  player.reset()
  void player.playAuto()
  player.seek(t)
  await drawClips(doc, index, (el) =>
    elementShown(el, t) ? (clipState(timeline, [], el.id, t)?.seconds ?? null) : null,
  )
  await drawModels(doc, index, t)
  const idle = await drawCode(shown!.host, page, t)
  // the light fields at their clocks, as the stage and the export draw them (video.md, 14)
  const fields = stageLightFields()
  fields.sync(shown!.host, page, t, 1)
  await fields.settled()
  drawFilm(doc, index, t)
  await drawCaption(doc, index, t)
  flushSync()
  await new Promise((resolve) => setTimeout(resolve, 50))
  return idle ? { ...size, idle } : size
}

/**
 * A video's frame `time` ms into it with its transitions (docs/spec/video.md, 6, render
 * --transitions): inside a scene's transition, the scene before under it at its own moment
 * and this one over it with the transition placed at its moment, as the preview stage draws
 * it (PreviewStage: `videoAt`, `transitionAnimation` paused); elsewhere `renderFrame`.
 */
async function renderMoment(
  doc: ArtboardDocument,
  time: number,
): Promise<{ width: number; height: number; index: number; local: number; idle?: boolean }> {
  const size = await drawMoment(doc, time)
  // black where no page or fill paints, as the export's frame (fly-through.md, 5, render)
  document.body.style.background = '#000'
  return size
}

async function drawMoment(
  doc: ArtboardDocument,
  time: number,
): Promise<{ width: number; height: number; index: number; local: number; idle?: boolean }> {
  const plan = await planOf(doc, PER_PAGE_MS)
  const at = videoAt(plan, time)
  const index = plan.pages[at.current]!.index
  if (plan.flyThrough && at.move && at.previous) return renderFlyThroughMove(doc, plan, at)
  const size = await renderFrame(doc, index, at.local)
  const tr = at.transition
  if (!tr || !at.previous || !shown) return { ...size, index, local: at.local }
  const style = placeTransition(shown.host, tr)
  const beforeIndex = plan.pages[at.previous.index]!.index
  const before = doc.pages[beforeIndex]!
  const { node, dispose } = await mountRenderedPage(
    before,
    doc.width,
    pageHeight(doc, before),
    beforeIndex + 1,
  )
  const host = node.parentElement!
  host.style.cssText = `position:absolute;left:0;top:0;width:${size.width}px;height:${size.height}px;overflow:hidden;z-index:0`
  const player = artboardPlayer(host, timelineOf(doc, before), livePieces)
  player.reset()
  void player.playAuto()
  player.seek(at.previous.local)
  await drawModels(doc, beforeIndex, at.previous.local, host)
  const idle = (await drawCode(host, before, at.previous.local)) || size.idle
  shown.under = {
    player,
    dispose: () => {
      dispose()
      style.remove()
    },
  }
  shown.host.style.zIndex = '1'
  flushSync()
  await new Promise((resolve) => setTimeout(resolve, 50))
  return { ...size, index, local: at.local, ...(idle ? { idle } : {}) }
}

function placeTransition(
  host: HTMLElement,
  tr: NonNullable<ReturnType<typeof videoAt>['transition']>,
): HTMLStyleElement {
  const css = transitionAnimation(
    tr.effect as TransitionEffect,
    tr.duration,
    'full',
    '',
    tr.params as Record<string, ParamValue> | undefined,
  )
  const style = document.createElement('style')
  style.textContent = exportAnimationCss([css])
  document.head.append(style)
  host.style.animation = css.replace(/ both$/, ` ${-Math.round(tr.local)}ms 1 normal both paused`)
  return style
}

/**
 * A frame inside a fly-through's move (docs/spec/fly-through.md, 2.7 and 5), as the video export
 * draws it: the two pages' fills (the arriving one fading in by the move's progress), the
 * fly-through's still at the moment's driver (`flyThroughDrive`), and the two pages without their fills
 * laid out by the kind's planes as the export's matrices, each at its own moment.
 */
async function renderFlyThroughMove(
  doc: ArtboardDocument,
  plan: VideoPlan,
  at: ReturnType<typeof videoAt>,
): Promise<{ width: number; height: number; index: number; local: number; idle?: boolean }> {
  const vs = plan.flyThrough!
  const mode = slidesOf(vs.flyThrough)
  const { t, u } = flyThroughDrive(
    vs,
    plan.pages.map((p) => p.stop),
    at,
  )
  const index = plan.pages[at.current]!.index
  const before = plan.pages[at.previous!.index]!.index
  const { from, to } = at.move!
  // a revealing page at zoom reveal's share for its stop at t (11.3)
  const revealed = (p: ArtboardDocument['pages'][number], i: number) => {
    const stop = i === before ? from : i === index ? to : undefined
    const r =
      stop !== undefined && vs.track.stops[stop]?.stop.reveal ? revealAt(vs.track, t, stop) : 1
    return r < 1 ? revealPage(p, r) : p
  }
  // the pages without their fills and without the fly-through at rest
  const bare: ArtboardDocument = {
    ...doc,
    flyThrough: undefined,
    pages: doc.pages.map((p, i) => ({
      ...revealed(p, i),
      background: 'transparent',
      backgroundImage: undefined,
    })),
  }
  const size = await renderFrame(bare, index, at.local)
  const { width, height } = size
  const place = (host: HTMLElement, z: number) =>
    (host.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;overflow:hidden;z-index:${z}`)
  // under them: the fills, then the fly-through's picture at t
  const backdrop = document.createElement('div')
  place(backdrop, 0)
  document.body.append(backdrop)
  const mounted: { dispose(): void }[] = []
  for (const [i, alpha] of [
    [before, 1],
    [index, u],
  ] as const) {
    const page = doc.pages[i]!
    const fill = await mountRenderedPage({ ...page, elements: [] }, width, height, i + 1)
    const host = fill.node.parentElement!
    place(host, 0)
    host.style.opacity = String(alpha)
    backdrop.append(host)
    mounted.push(fill)
  }
  // the fly-through moving the way the move goes, as the export draws it
  const { flyThroughStillUrl } =
    await import('@gladoffice/artboard/export/video/fly-through-picture')
  const img = new Image()
  img.src = await flyThroughStillUrl(vs, t, { moving: to > from ? 1 : -1 })
  await img.decode().catch(() => undefined)
  img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'
  backdrop.append(img)
  const dispose = shown!.dispose
  shown!.dispose = () => {
    for (const m of mounted) m.dispose()
    backdrop.remove()
    dispose()
  }
  place(shown!.host, 2)
  if (mode === 'flat' && !at.transition) return { ...size, index, local: at.local }

  // the page before, at its own moment, as the transitions path mounts it
  const page = bare.pages[before]!
  const under = await mountRenderedPage(page, width, height, before + 1)
  const underHost = under.node.parentElement!
  const player = artboardPlayer(underHost, timelineOf(doc, page), livePieces)
  player.reset()
  void player.playAuto()
  player.seek(at.previous!.local)
  await drawModels(doc, before, at.previous!.local, underHost)
  const idle = (await drawCode(underHost, page, at.previous!.local)) || size.idle
  place(underHost, 1)
  const style = at.transition && placeTransition(shown!.host, at.transition)
  shown!.under = {
    player,
    dispose: () => {
      under.dispose()
      style?.remove()
    },
  }
  if (mode !== 'flat') {
    // the kind's planes, as the export lays the two pages out
    const { flyThroughPlanes } = await import('@gladoffice/artboard/export/video/fly-through')
    const planes = (await flyThroughPlanes(vs))(t)
    const persp = perspectiveOf(vs)
    for (const [stop, host] of [
      [from, underHost],
      [to, shown!.host],
    ] as const) {
      const plane = planes.find((p) => p.index === stop)
      if (!plane) {
        host.style.opacity = '0'
        continue
      }
      const [a, b, c, d, e, f] = planeMatrix(plane.transform, width, height, persp)
      host.style.transformOrigin = '0 0'
      host.style.transform = `matrix(${a}, ${b}, ${c}, ${d}, ${e}, ${f})`
      host.style.opacity = String(Math.min(1, Math.max(0, plane.opacity)))
      // nearer in front, every page over the fly-through
      host.style.zIndex = String(10 + plane.z)
    }
  }
  flushSync()
  await new Promise((resolve) => setTimeout(resolve, 50))
  return { ...size, index, local: at.local, ...(idle ? { idle } : {}) }
}

/**
 * Each video clip of page `index` showing its own frame at the second `at` gives it (null:
 * not showing; it keeps its poster), decoded as the MP4 export decodes it (export/video/run.ts
 * `clipReader`) and drawn in its box contained, or covering it (`fit`), in place of its
 * poster or play icon (docs/spec/video.md, 11, Clips from outside). A clip that cannot be
 * decoded keeps its poster, as in the export.
 */
async function drawClips(
  doc: ArtboardDocument,
  index: number,
  at: (el: MediaElement) => number | null,
): Promise<void> {
  const clips: MediaElement[] = []
  forEachElement(doc.pages[index]!, (el) => {
    if (el.type === 'media' && el.kind === 'video' && !el.hidden) clips.push(el)
  })
  for (const el of clips) {
    const box = shown?.host.querySelector(`[data-el-id="${CSS.escape(el.id)}"] .artboard-media`)
    const seconds = box ? at(el) : null
    if (seconds === null) continue
    const reader = await clipReader(await blobOf(el.src), !!el.loop)
    const frame = await reader?.frame(seconds)
    if (frame) {
      const canvas = document.createElement('canvas')
      canvas.width = frame.width
      canvas.height = frame.height
      canvas.getContext('2d')!.drawImage(frame, 0, 0)
      canvas.style.cssText = `width:100%;height:100%;${mediaFrameCss(el)}`
      box!.replaceChildren(canvas)
    }
    reader?.close()
  }
}

/**
 * Each moving 3D model of page `index` in `host` at `t` ms on its clock in place of its
 * poster, as the preview stage draws it (docs/spec/video.md, 12); one that cannot open keeps
 * its poster. The frame is transparent round the model, so the poster is hidden under it.
 */
async function drawModels(
  doc: ArtboardDocument,
  index: number,
  t: number,
  host: HTMLElement | undefined = shown?.host,
): Promise<void> {
  for (const { el, clock } of movingClips(doc)[index] ?? []) {
    const node = host?.querySelector(`[data-el-id="${CSS.escape(el.id)}"]`)
    const bytes = modelBytes(el)
    if (!node || !bytes) continue
    const glb = new Blob([bytes.slice()], { type: 'model/gltf-binary' })
    const reader = await model3dReader(glb, model3dClip(el, devicePixelRatio || 1))
    const frame = await reader?.frame(Math.max(0, t - clock) / 1000)
    if (frame) {
      const canvas = document.createElement('canvas')
      canvas.width = frame.width
      canvas.height = frame.height
      canvas.getContext('2d')!.drawImage(frame, 0, 0)
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'
      for (const child of node.children) (child as HTMLElement).style.visibility = 'hidden'
      node.append(canvas)
    }
    reader?.close()
  }
}

/**
 * A video's film look over the frame (docs/spec/motion/film-post.md, 11.3), as the preview
 * stage draws it: the bloom and the grade on the page, the wash, vignette and grain over it,
 * under the caption (11.8: the bloom as the stage's SVG filter). No motion blur (10.2).
 */
function drawFilm(doc: ArtboardDocument, index: number, t: number): void {
  const film = filmOf(doc)
  if (!shown || (!hasLook(film) && !film.bloom)) return
  const start = sceneBlocks(doc).find((b) => b.index === index)?.start ?? 0
  const tile = film.grain > 0 ? grainTileUrl() : undefined
  const height = pageHeight(doc, doc.pages[index]!)
  const look = filmCss(film, previewGrainFrame(start + t), doc.width, height, tile)
  const page = shown.host.firstElementChild as HTMLElement | null
  let filter = look.filter
  if (film.bloom) {
    const holder = document.createElement('div')
    const gain = bloomGain(film.bloom, start + t)
    holder.innerHTML = trustedHtml(bloomFilter('film-bloom', film.bloom, gain, height))
    shown.host.append(holder)
    filter = `url(#film-bloom) ${filter}`.trim()
  }
  if (page && filter) page.style.filter = filter
  for (const css of look.layers) {
    const layer = document.createElement('div')
    layer.style.cssText = css
    shown.host.append(layer)
  }
}

/**
 * A video's caption over the frame (docs/spec/video.md, 10): the cue showing `t` ms into
 * scene `index`, laid out and drawn as the preview stage draws it (CaptionLayer).
 */
async function drawCaption(doc: ArtboardDocument, index: number, t: number): Promise<void> {
  const block = isVideo(doc) ? sceneBlocks(doc).find((b) => b.index === index) : undefined
  const cue = block ? captionAt(doc, block.start + t) : null
  if (!cue || !shown) return
  await document.fonts
    .load(`600 16px ${fontStack(captionStyle(doc).font)}`, cue.text)
    .catch(() => [])
  // at the moment itself: a word-timed cue is lit to the words spoken by then
  const page = captionPage(doc, block!.start + t, await pretextMeasurer().catch(() => undefined))
  if (!page) return
  const target = document.createElement('div')
  target.style.cssText = 'position:absolute;left:0;top:0'
  shown.host.append(target)
  shown.apps.push(
    mount(PageRenderer, { target, props: { page, width: doc.width, height: doc.height } }),
  )
  flushSync()
  await document.fonts.ready
}

/**
 * A HyperFrames composition of `doc` as a zip in base64 (docs/spec/video.md, 5 and 6):
 * the editor's writer with the HTML export's page markup; `fontCss` the CLI's @font-face
 * rules (the fonts inline as data URLs).
 */
async function composition(
  doc: ArtboardDocument,
  fontCss: string,
): Promise<{ zip: string; lossy: unknown[] }> {
  if (doc.pages.some((page) => hasChart(page.elements))) await loadChartRenderer()
  await loadPresetPlayer(doc.pages)
  await readySounds(doc)
  const c = writeComposition(doc, {
    scene: (i, fileFor) => renderPageMarkup(doc, i, () => null, fileFor),
    fontCss,
    lang: documentLanguage(documentText(doc), 'en').lang,
    // a video's captions, a clip per cue (docs/spec/video.md, 10)
    caption: { markup: (page) => renderPageMarkup({ ...doc, pages: [page] }, 0, () => null) },
  })
  // a moving 3D model plays live, as in the editor's export (docs/spec/video.md, 12)
  await withLiveModelClips(doc, c)
  return { zip: toBase64(zipComposition(c)), lossy: c.lossy }
}

/**
 * Each 3D model's poster drawn where it is missing or stale (docs/spec/video.md, 12,
 * Outside agents): a model the CLI added has none, and every picture and export of the
 * page would show its stand-in. One that cannot be drawn (no WebGL) keeps the stand-in:
 * the ids of those, without any poster, for the result's warning.
 */
async function fillPosters(doc: ArtboardDocument): Promise<string[]> {
  const models: Model3dElement[] = []
  for (const page of doc.pages)
    forEachElement(page, (el) => {
      if (el.type === 'model3d' && isPosterStale(el)) models.push(el)
    })
  const undrawn: string[] = []
  for (const el of models) {
    try {
      Object.assign(el, await renderPoster(el))
    } catch {
      // no WebGL, or a model core cannot read
      if (!el.poster) undrawn.push(el.id)
    }
  }
  return undrawn
}

const METAFILE = /^data:image\/x-(emf|wmf|emz|wmz|tiff?);base64,/

/**
 * The WMF, EMF and TIFF pictures of a .pptx as the editor draws them (pptx-mapping.md, Pictures);
 * one that cannot be read stays an empty frame.
 */
async function drawMetafiles(doc: object): Promise<void> {
  const drawn = new Map<string, string>()
  const walk = async (node: object): Promise<void> => {
    for (const [key, value] of Object.entries(node)) {
      if (value && typeof value === 'object') await walk(value)
      const ext = typeof value === 'string' && METAFILE.exec(value)?.[1]
      if (!ext) continue
      if (!drawn.has(value))
        drawn.set(value, (await rasterizeOnPage(dataUrlBytes(value), ext)) ?? '')
      Object.assign(node, { [key]: drawn.get(value) })
    }
  }
  await walk(doc)
}

/**
 * A page at rest; in a video, each clip shows the frame its scene opens on (its offset),
 * not its poster.
 */
async function renderStill(doc: ArtboardDocument, index: number) {
  const size = await renderPage(doc, index)
  if (isVideo(doc)) await drawClips(doc, index, (el) => clipSettings(el).offset / 1000)
  return size
}

Object.assign(globalThis, {
  gladofficeRenderPage: renderStill,
  gladofficeRenderFrame: renderFrame,
  gladofficeRenderMoment: renderMoment,
  gladofficeComposition: composition,
  gladofficeFillPosters: fillPosters,
  gladofficeDrawMetafiles: drawMetafiles,
  gladofficeUseFonts: useFonts,
  gladofficeDeviceFontFamilies: loadDeviceFamilies,
})
