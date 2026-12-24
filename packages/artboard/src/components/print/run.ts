// SPDX-License-Identifier: Apache-2.0
// Print (docs/spec/editors.md, Print): the sheets go into this document and the browser
// prints them, so slides keep their vectors and text.
import { flushSync, mount, unmount } from 'svelte'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { hasChart, loadChartRenderer } from '../../chart/render'
import { ensureDocumentFonts, fontsSettled } from '../../fonts/loader'
import { sheetSize, type PrintOptions } from '../../export/print'
import type { ArtboardDocument } from '../../types'
import PrintSheets from './PrintSheets.svelte'
import { pageShot, type FlyThroughShot } from '../../fly-through/shot'

let active: (() => void) | null = null
let latest = 0

/** each printed slide's fly-through with its still, so the sheets draw it at once (fly-through.md, 5) */
async function flyThroughStills(doc: ArtboardDocument, sheets: number[][]) {
  const out = new Map<number, FlyThroughShot>()
  if (!doc.flyThrough) return out
  const { withStill } = await import('../../fly-through/still')
  for (const index of new Set(sheets.flat())) {
    const page = doc.pages[index]
    const shot = page && pageShot(doc, page, 'still')
    if (shot) out.set(index, await withStill(shot, { width: doc.width, height: doc.height }))
  }
  return out
}

/**
 * Render the sheets into a print root, wait for fonts, pictures and charts, print.
 * `beforePrint` runs once they are ready, and its change paints before the browser's print;
 * nothing prints when it answers false.
 */
export async function printSheets(
  doc: ArtboardDocument,
  options: PrintOptions,
  sheets: number[][],
  beforePrint?: () => boolean,
): Promise<void> {
  active?.()
  const job = ++latest
  if (doc.pages.some((p) => hasChart(p.elements))) await loadChartRenderer()
  await ensureDocumentFonts(doc)
  const stills = await flyThroughStills(doc, sheets)
  // cancelled while it waited, and another print started since: that one's sheets stay
  if (job !== latest) return

  const root = document.createElement('div')
  // the editor's stylesheet applies inside its root class only
  root.className = 'gladoffice-artboard'
  root.dataset.printRoot = ''
  const size = sheetSize(doc, options)
  const style = document.createElement('style')
  style.textContent = `
@page { size: ${size.width}in ${size.height}in; margin: 0 }
@media screen { [data-print-root] { position: fixed; left: -100000px; top: 0 } }
@media print {
  html, body { margin: 0 !important; padding: 0 !important; height: auto !important; overflow: visible !important }
  body > :not([data-print-root]) { display: none !important }
  [data-print-root] .print-sheets { gap: 0 !important }
  [data-print-root] .print-sheet { break-after: page; print-color-adjust: exact; -webkit-print-color-adjust: exact }
  [data-print-root] .print-sheet:last-child { break-after: auto }
}`
  root.append(style)
  document.body.append(root)
  const app = mount(PrintSheets, { target: root, props: { doc, options, sheets, stills } })
  const cleanup = () => {
    if (active !== cleanup) return
    active = null
    void unmount(app)
    root.remove()
    window.removeEventListener('afterprint', cleanup)
  }
  active = cleanup

  flushSync()
  await fontsSettled()
  await Promise.all(
    Array.from(root.querySelectorAll('img')).map((img) =>
      img.complete
        ? undefined
        : new Promise<void>((resolve) => {
            img.addEventListener('load', () => resolve(), { once: true })
            img.addEventListener('error', () => resolve(), { once: true })
          }),
    ),
  )
  // charts draw on the next tick once their renderer is there
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50)))
  if (active !== cleanup) return
  if (beforePrint) {
    if (!beforePrint()) return cleanup()
    await nextPaint()
    if (active !== cleanup) return
  }
  window.addEventListener('afterprint', cleanup)
  window.print()
}
