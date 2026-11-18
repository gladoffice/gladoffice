// SPDX-License-Identifier: Apache-2.0
// The page script of the CLI's design and slide renderer (formats/design-render.ts,
// docs/spec/agent-editors.md, Render): the canvas's own PageRenderer, bundled for the
// browser by design-page.mjs and run in a headless Chrome, which lays the text out as the
// editor does. The CLI takes the picture with the browser's screenshot. The page loads
// nothing: pictures are data URLs; GladOffice fonts come as data URLs from the CLI
// (`gladofficeUseFonts`), other families are the machine's own.
import { flushSync, mount, unmount } from 'svelte'
import resetCss from '@gladoffice/artboard/reset.css?raw'
import themeCss from '@gladoffice/artboard/theme.css?raw'
import editorCss from '@gladoffice/artboard/editor.css?raw'
import PageRenderer from '@gladoffice/artboard/PageRenderer.svelte'
import { hasChart, loadChartRenderer } from '@gladoffice/artboard/chart/render'
import { registerArtboardCapabilities } from '@gladoffice/artboard/capabilities'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { pageHeight } from '@gladoffice/artboard/utils/pages'
import {
  documentFallbacks,
  documentFamilies,
  isGenericFamily,
} from '@gladoffice/artboard/fonts/loader'
import { probeDeviceFonts } from '@gladoffice/fonts/device'
import { buildTimeline, pageContext } from '@gladoffice/artboard/animation/timeline'
import { artboardPlayer, type Player } from '@gladoffice/artboard/animation/player'
import { livePieces } from '@gladoffice/artboard/animation/pieces'
import { exportAnimationCss } from '@gladoffice/artboard/animation/keyframes'
import { renderPageMarkup } from '@gladoffice/artboard/export/html/render'
import { writeComposition, zipComposition } from '@gladoffice/artboard/export/hyperframes/write'
import { documentText } from '@gladoffice/artboard/layout/direction'
import { documentLanguage } from '@gladoffice/templates/detect-lang'
import { toBase64 } from '@gladoffice/platform/base64'
import { captionAt, captionStyle } from '@gladoffice/artboard/video/captions'
import { captionPage } from '@gladoffice/artboard/export/video/captions'
import { captionFontPage } from '@gladoffice/artboard/export/hyperframes/captions'
import { isVideo } from '@gladoffice/artboard/video/model'
import { sceneBlocks } from '@gladoffice/artboard/video/rows'
import { filmCss, filmOf, hasLook, previewGrainFrame } from '@gladoffice/artboard/video/film'
import { grainTileUrl } from '@gladoffice/artboard/export/video/look'
import { pretextMeasurer } from '@gladoffice/artboard/keep/measure'
import { fontStack } from '@gladoffice/fonts/fallback'
// the MP4 export (convert --to mp4) adds its own functions to the page
import './design-page-video'
// so do the SVG editor's video, GIF and frame exports (svg export, convert .svg)
import './design-page-svg'

// the chart renderer is the only capability these pages reach (docs/spec/architecture.md,
// Artboard capabilities); the others would put whole editors into this script
registerArtboardCapabilities({ pptxChart: () => import('@gladoffice/pptx-artboard/chart') })

let shown: { apps: ReturnType<typeof mount>[]; host: HTMLElement; player?: Player } | undefined

/** Shows page `index` of `doc` at the top-left of the page; its size in CSS px. */
async function renderPage(
  doc: ArtboardDocument,
  index: number,
): Promise<{ width: number; height: number }> {
  if (!document.getElementById('gladoffice-artboard-css')) {
    const style = document.createElement('style')
    style.id = 'gladoffice-artboard-css'
    // the sheets src/styles.css imports, in its order, then the player's hidden state for
    // elements waiting for their entrance (render --time)
    style.textContent = [resetCss, themeCss, editorCss].join('\n') + exportAnimationCss()
    document.head.append(style)
    document.body.style.margin = '0'
  }
  if (shown) {
    shown.player?.cancel()
    for (const app of shown.apps) void unmount(app)
    shown.host.remove()
    shown = undefined
  }
  const page = doc.pages[index]!
  if (hasChart(page.elements)) await loadChartRenderer()
  const width = doc.width
  const height = pageHeight(doc, page)
  const host = document.createElement('div')
  host.className = 'gladoffice-artboard'
  host.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;overflow:hidden`
  document.body.append(host)
  const app = mount(PageRenderer, {
    target: host,
    props: { page, width, height, number: index + 1 },
  })
  shown = { apps: [app], host }
  flushSync()
  await document.fonts.ready
  await Promise.all(
    Array.from(host.querySelectorAll('img')).map((img) =>
      img.complete
        ? undefined
        : new Promise<void>((resolve) => {
            img.addEventListener('load', () => resolve(), { once: true })
            img.addEventListener('error', () => resolve(), { once: true })
          }),
    ),
  )
  await new Promise((resolve) => setTimeout(resolve, 50))
  return { width, height }
}

/**
 * The families the document's text draws with, and the script fallbacks it needs; a
 * video's caption font with them.
 */
function fontFamilies(doc: ArtboardDocument): string[] {
  const caption = captionFontPage(doc)
  const texts = caption ? { pages: [...doc.pages, caption] } : doc
  const all = new Set([...documentFamilies(texts), ...documentFallbacks(texts)])
  return [...all].filter((f) => f && !isGenericFamily(f)).sort((a, b) => a.localeCompare(b))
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
): Promise<{ width: number; height: number }> {
  const size = await renderPage(doc, index)
  const page = doc.pages[index]!
  const player = artboardPlayer(
    shown!.host,
    buildTimeline(page, pageContext(doc, page)),
    livePieces,
  )
  shown!.player = player
  player.reset()
  void player.playAuto()
  player.seek(t)
  drawFilm(doc, index, t)
  await drawCaption(doc, index, t)
  flushSync()
  await new Promise((resolve) => setTimeout(resolve, 50))
  return size
}

/**
 * A video's film look over the frame (docs/spec/motion/film-post.md, 11.3), as the preview
 * stage draws it: the grade on the page, the wash, vignette and grain over it, under the
 * caption. No motion blur (10.2).
 */
function drawFilm(doc: ArtboardDocument, index: number, t: number): void {
  const film = filmOf(doc)
  if (!shown || !hasLook(film)) return
  const start = sceneBlocks(doc).find((b) => b.index === index)?.start ?? 0
  const tile = film.grain > 0 ? grainTileUrl() : undefined
  const height = pageHeight(doc, doc.pages[index]!)
  const look = filmCss(film, previewGrainFrame(start + t), doc.width, height, tile)
  const page = shown.host.firstElementChild as HTMLElement | null
  if (page && look.filter) page.style.filter = look.filter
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
  const page = captionPage(doc, cue.start, await pretextMeasurer().catch(() => undefined))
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
  const c = writeComposition(doc, {
    scene: (i, fileFor) => renderPageMarkup(doc, i, () => null, fileFor),
    fontCss,
    lang: documentLanguage(documentText(doc), 'en').lang,
    // a video's captions, a clip per cue (docs/spec/video.md, 10)
    caption: { markup: (page) => renderPageMarkup({ ...doc, pages: [page] }, 0, () => null) },
  })
  return { zip: toBase64(zipComposition(c)), lossy: c.lossy }
}

Object.assign(globalThis, {
  gladofficeRenderPage: renderPage,
  gladofficeRenderFrame: renderFrame,
  gladofficeComposition: composition,
  gladofficeFontFamilies: fontFamilies,
  gladofficeUseFonts: useFonts,
})
