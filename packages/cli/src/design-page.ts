// SPDX-License-Identifier: Apache-2.0
// The page script of the CLI's design and slide renderer (formats/design-render.ts,
// docs/spec/agent-editors.md, Render): the canvas's own PageRenderer, bundled for the
// browser by design-page.mjs and run in a headless Chrome, which lays the text out as the
// editor does. The CLI takes the picture with the browser's screenshot. The page loads
// nothing: pictures are data URLs; GladOffice fonts come as data URLs from the CLI
// (`gladofficeUseFonts`), other families are the machine's own.
import { flushSync, mount, unmount } from 'svelte'
import resetCss from '../../artboard/src/reset.css?raw'
import themeCss from '../../artboard/src/theme.css?raw'
import editorCss from '../../artboard/src/editor.css?raw'
import PageRenderer from '../../artboard/src/components/canvas/PageRenderer.svelte'
import { hasChart, loadChartRenderer } from '../../artboard/src/chart/render'
import type { ArtboardDocument } from '../../artboard/src/types'
import { pageHeight } from '../../artboard/src/utils/pages'
import {
  documentFallbacks,
  documentFamilies,
  isGenericFamily,
} from '../../artboard/src/fonts/loader'
import { probeDeviceFonts } from '../../fonts/src/device'
import { buildTimeline, pageContext } from '../../artboard/src/animation/timeline'
import { sampleTimeline } from '../../artboard/src/animation/sample'
import { frameCss } from '../../artboard/src/animation/keyframes'
import { renderPageMarkup } from '../../artboard/src/export/html/render'
import { writeComposition, zipComposition } from '../../artboard/src/export/hyperframes/write'
import { documentText } from '../../artboard/src/layout/direction'
import { documentLanguage } from '../../templates/scripts/detect-lang.mjs'
import { toBase64 } from '../../platform/src/base64'
import { captionAt, captionStyle } from '../../artboard/src/video/captions'
import { captionPage } from '../../artboard/src/export/video/captions'
import { captionFontPage } from '../../artboard/src/export/hyperframes/captions'
import { isVideo } from '../../artboard/src/video/model'
import { sceneBlocks } from '../../artboard/src/video/rows'
import { pretextMeasurer } from '../../artboard/src/keep/measure'
import { fontStack } from '@gladoffice/fonts/fallback'

let shown: { apps: ReturnType<typeof mount>[]; host: HTMLElement } | undefined

/** Shows page `index` of `doc` at the top-left of the page; its size in CSS px. */
async function renderPage(
  doc: ArtboardDocument,
  index: number,
): Promise<{ width: number; height: number }> {
  if (!document.getElementById('gladoffice-artboard-css')) {
    const style = document.createElement('style')
    style.id = 'gladoffice-artboard-css'
    // the sheets src/styles.css imports, in its order
    style.textContent = [resetCss, themeCss, editorCss].join('\n')
    document.head.append(style)
    document.body.style.margin = '0'
  }
  if (shown) {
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
    // the sheets src/styles.css imports, in its order
    style.textContent = [resetCss, themeCss, editorCss].join('\n')
    document.head.append(style)
  }
  return probeDeviceFonts(probe)
}

/**
 * Page `index` as it shows `t` ms into its own clock (docs/spec/video.md, 6, render --time):
 * the page's timeline sampled as the export samples it, each element's state written as the
 * player writes it. Pieces, segments, count ups and transitions show at rest.
 */
async function renderFrame(
  doc: ArtboardDocument,
  index: number,
  t: number,
): Promise<{ width: number; height: number }> {
  const size = await renderPage(doc, index)
  const page = doc.pages[index]!
  const states = sampleTimeline(buildTimeline(page, pageContext(doc, page)), t)
  for (const [key, state] of states) {
    if (key.includes('#')) continue
    const node = shown?.host.querySelector<HTMLElement>(`[data-el-id="${CSS.escape(key)}"]`)
    if (!node) continue
    if (!state.visible) {
      node.style.visibility = 'hidden'
      continue
    }
    for (const [prop, value] of Object.entries(frameCss(state, state.base)))
      node.style.setProperty(prop, value)
  }
  await drawCaption(doc, index, t)
  flushSync()
  await new Promise((resolve) => setTimeout(resolve, 50))
  return size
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
