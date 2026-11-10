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

Object.assign(globalThis, {
  gladofficeRenderPage: renderPage,
  gladofficeFontFamilies: fontFamilies,
  gladofficeUseFonts: useFonts,
})
