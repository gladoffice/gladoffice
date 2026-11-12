// SPDX-License-Identifier: Apache-2.0
// The page script of the CLI's design and slide renderer (formats/design-render.ts,
// docs/spec/agent-editors.md, Render): the canvas's own PageRenderer, bundled for the
// browser by design-page.mjs and run in a headless Chrome, which lays the text out as the
// editor does. The CLI takes the picture with the browser's screenshot. The page loads
// nothing: pictures are data URLs; GladOffice fonts come as data URLs from the CLI
// (`gladofficeUseFonts`), other families are the machine's own.
import { flushSync, mount, unmount } from 'svelte'
import css from '../../artboard/src/styles.css?raw'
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

let shown: { app: ReturnType<typeof mount>; host: HTMLElement } | undefined

/** Shows page `index` of `doc` at the top-left of the page; its size in CSS px. */
async function renderPage(
  doc: ArtboardDocument,
  index: number,
): Promise<{ width: number; height: number }> {
  if (!document.getElementById('gladoffice-artboard-css')) {
    const style = document.createElement('style')
    style.id = 'gladoffice-artboard-css'
    style.textContent = css
    document.head.append(style)
    document.body.style.margin = '0'
  }
  if (shown) {
    void unmount(shown.app)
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
  shown = { app, host }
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

/** The families the document's text draws with, and the script fallbacks it needs. */
function fontFamilies(doc: ArtboardDocument): string[] {
  const all = new Set([...documentFamilies(doc), ...documentFallbacks(doc)])
  return [...all].filter((f) => f && !isGenericFamily(f)).sort((a, b) => a.localeCompare(b))
}

/** Declare the CLI's @font-face rules; the `probe` families this machine has installed. */
async function useFonts(css: string, probe: string[]): Promise<string[]> {
  if (css) {
    const style = document.createElement('style')
    style.textContent = css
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
  flushSync()
  await new Promise((resolve) => setTimeout(resolve, 50))
  return size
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
