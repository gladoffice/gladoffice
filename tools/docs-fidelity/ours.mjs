// SPDX-License-Identifier: Apache-2.0
/**
 * Our side of the Docs fidelity harness (tools/docs-fidelity/README.md): a headless Chromium
 * opens the file in the Docs editor of a running build, waits until the pagination holds
 * still, then captures every page of the editor's canvas one by one, and the words with
 * their places.
 *
 * The Docs editor is one continuous ProseMirror column (`.page-wrap`) on a shared paper;
 * a page turn is a `.page-gap` widget (the bottom margin, a gray band, the next top margin),
 * so a page is the stretch between two gaps (packages/docs-core/src/editor/pagination-gaps/
 * page-borders.ts, `pageFramesFromGaps`, which this mirrors for the live DOM). The canvas
 * scrolls inside the editor's iframe, so each page is scrolled into view and clipped out
 * of a viewport that is tall enough to show a whole page.
 */
/* global document, getComputedStyle, getSelection, NodeFilter, requestAnimationFrame, window --
   the functions below run in the editor's frame (frame.evaluate), not in Node */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { wordKey } from './score.mjs'

/** the shell's Home button that opens a file chooser (e2e/web/helpers.ts, `openFile`) */
const OPEN_BUTTON = 'Open or drop a file'
const PANEL = '.editor-panel:not([hidden])'
const POLL_MS = 500
/** the viewport around a page: the shell's ribbon and status bar, and some air */
const CHROME_PX = 320
const BASE_VIEWPORT = { width: 1600, height: 1400 }

/** In the editor's frame: the pages (top, bottom, left, width in px of the unzoomed paper), the zoom and a layout signature. */
function readLayout() {
  const wrap = document.querySelector('.page-wrap')
  if (!wrap) return null
  const wr = wrap.getBoundingClientRect()
  /** @type {HTMLElement | null} */
  const zoomEl = document.querySelector('.doc-zoom')
  const zoom = (zoomEl && parseFloat(getComputedStyle(zoomEl).zoom)) || 1
  const paper = wrap.querySelector('.doc-page')
  const paperRect = paper ? paper.getBoundingClientRect() : wr
  const paperX = (paperRect.left - wr.left) / zoom
  const pageW =
    parseFloat(zoomEl?.style.getPropertyValue('--page-w') ?? '') || paperRect.width / zoom
  /** @type {NodeListOf<HTMLElement>} */
  const turns = wrap.querySelectorAll('.page-gap:not(.page-gap-carry), .page-gap-cut')
  const gaps = Array.from(turns)
    .map((g) => {
      const r = g.getBoundingClientRect()
      const cs = getComputedStyle(g)
      const x = parseFloat(g.style.getPropertyValue('--gap-page-x'))
      const w = parseFloat(g.style.getPropertyValue('--gap-page-w'))
      return {
        top: (r.top - wr.top) / zoom,
        height: r.height / zoom,
        mb: parseFloat(cs.getPropertyValue('--gap-mb')) || 0,
        mt: parseFloat(cs.getPropertyValue('--gap-mt')) || 0,
        page: Number.isFinite(x) && Number.isFinite(w) ? { left: x, width: w } : null,
      }
    })
    .sort((p, q) => p.top - q.top)
  const pages = []
  // pages of differing widths each paint their own sheet; the shared paper is as wide as the widest
  /** @type {HTMLElement | null} */
  const sheet = wrap.querySelector(':scope > .page-sheets > .page-sheet')
  let geom = sheet
    ? { left: parseFloat(sheet.style.left) - paperX, width: parseFloat(sheet.style.width) }
    : { left: 0, width: pageW }
  let top = 0
  for (const g of gaps) {
    pages.push({ top, bottom: g.top + g.mb, left: paperX + geom.left, width: geom.width })
    geom = g.page ?? geom
    top = g.top + g.height - g.mt
  }
  pages.push({ top, bottom: wr.height / zoom, left: paperX + geom.left, width: geom.width })
  const status = document.querySelector('.status-page')?.textContent ?? ''
  const loose = Array.from(document.images).filter((img) => !img.complete).length
  return {
    zoom,
    pages,
    status,
    signature: [Math.round(wr.height), gaps.length, status, document.fonts.status, loose].join('|'),
  }
}

/** In the editor's frame: every word above `maxY` with its box in px of the unzoomed `.page-wrap`. */
function readWords({ limit, maxY }) {
  const wrap = /** @type {Element} */ (document.querySelector('.page-wrap'))
  const wr = wrap.getBoundingClientRect()
  const zoomEl = document.querySelector('.doc-zoom')
  const zoom = (zoomEl && parseFloat(getComputedStyle(zoomEl).zoom)) || 1
  const words = []
  const range = document.createRange()
  const walker = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node && words.length < limit; node = walker.nextNode()) {
    const text = node.nodeValue ?? ''
    if (
      !/\S/.test(text) ||
      node.parentElement?.closest(
        'script, style, [aria-hidden="true"], .doc-move-handle, .box-resize-handle',
      )
    )
      continue
    for (const m of text.matchAll(/\S+/g)) {
      range.setStart(node, m.index)
      range.setEnd(node, m.index + m[0].length)
      const r = range.getClientRects()[0]
      if (!r || (r.width === 0 && r.height === 0) || (r.top - wr.top) / zoom > maxY) continue
      words.push([
        m[0],
        (r.left - wr.left) / zoom,
        (r.top - wr.top) / zoom,
        (r.bottom - wr.top) / zoom,
      ])
    }
  }
  return { words, truncated: words.length >= limit }
}

/** Scrolls the editor so page `top` (px of the unzoomed paper) is `pad` below the canvas top; resolves with the page's box in the frame's viewport. */
function scrollToPage({ top, left, width, height, pad }) {
  const wrap = /** @type {Element} */ (document.querySelector('.page-wrap'))
  const scroller = /** @type {Element} */ (document.querySelector('.editor-scroll'))
  const zoomEl = document.querySelector('.doc-zoom')
  const zoom = (zoomEl && parseFloat(getComputedStyle(zoomEl).zoom)) || 1
  const wr = wrap.getBoundingClientRect()
  const sr = scroller.getBoundingClientRect()
  scroller.scrollTop += wr.top + top * zoom - sr.top - pad
  return new Promise((resolve) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const now = wrap.getBoundingClientRect()
        resolve({
          x: now.left + left * zoom,
          y: now.top + top * zoom,
          width: width * zoom,
          height: height * zoom,
        })
      }),
    ),
  )
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** The shell's Home page, or the build behind the URL, is unusable: every file would fail the same way. */
export class HomePageError extends Error {
  home = true
}

/**
 * Waits for the Home page's Open button. A page that shows the shell's crash panel ("This part
 * of GladOffice stopped working") or no button at all rejects with a HomePageError that says
 * so, instead of leaving the click to time out.
 */
async function waitForHome(page, timeout) {
  const open = page.getByRole('button', { name: OPEN_BUTTON })
  const crash = page.locator('.crash-panel:not([hidden])').first()
  const state = await Promise.race([
    open.waitFor({ timeout }).then(
      () => 'ready',
      () => 'missing',
    ),
    crash.waitFor({ timeout }).then(
      () => 'crashed',
      () => 'missing',
    ),
  ])
  if (state === 'crashed') {
    const message = await crash
      .locator('p')
      .first()
      .innerText({ timeout: 5000 })
      .catch(() => '')
    throw new HomePageError(
      `the Home page stopped working: ${message.replace(/\s+/g, ' ').slice(0, 200)}`,
    )
  }
  if (state === 'missing')
    throw new HomePageError(`the Home page shows no "${OPEN_BUTTON}" button within ${timeout} ms`)
  return open
}

/**
 * Opens `file` in a fresh page of `context` and resolves with the Docs editor's frame.
 * Rejects with the editor's own error notice when the file does not open, and with a
 * HomePageError when the Home page itself is broken.
 */
export async function openInEditor(context, file, { url, signal, timeout }) {
  const page = await context.newPage()
  signal?.addEventListener('abort', () => page.close().catch(() => {}), { once: true })
  await page.addInitScript(() => {
    // the real input and download path, as e2e/web/helpers.ts `fallbackFileApis` does
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true })
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })
  })
  const t0 = Date.now()
  await page.goto(url, { timeout }).catch((error) => {
    throw new HomePageError(`${url} did not load: ${String(error.message).split('\n')[0]}`)
  })
  const open = await waitForHome(page, timeout)
  const chooser = page.waitForEvent('filechooser', { timeout })
  // a click that fails first would leave this rejection unhandled, and Node ends the process on one
  chooser.catch(() => {})
  await open.click({ timeout })
  await (await chooser).setFiles(file)
  const iframe = page.locator(`${PANEL} iframe[data-editor-kind="docs"]`)
  const notice = page.locator('#notices [role="alert"]').first()
  // a file the editor cannot open leaves its frame empty and the panel says so (.editor-error)
  const failed = page.locator(`${PANEL} .editor-error`)
  await iframe.waitFor({ timeout })
  const frame = await (await iframe.elementHandle()).contentFrame()
  const winner = await Promise.race([
    frame.waitForSelector('.page-wrap .tiptap', { timeout }).then(() => 'editor'),
    failed.waitFor({ timeout }).then(() => failed),
    notice.waitFor({ timeout }).then(() => notice),
  ])
  if (winner !== 'editor') {
    // the panel's own sentence (its heading names the file, which would make every message its own class)
    const text = await (winner === failed ? failed.locator('p').first() : winner).innerText()
    throw new Error(`the editor did not open the file: ${text.replace(/\s+/g, ' ').slice(0, 200)}`)
  }
  await frame.addStyleTag({
    content:
      '*{caret-color:transparent!important;animation:none!important;transition:none!important}',
  })
  return { page, frame, iframe, openMs: Date.now() - t0 }
}

/**
 * Waits until the layout signature (document height, page turns, status text, fonts, pictures)
 * stays the same for `quiet` ms. Resolves with whether it did before `timeout`.
 * @param {import('playwright').Frame} frame
 * @param {{ quiet?: number, timeout?: number, signal?: AbortSignal }} [options]
 */
export async function waitSettled(frame, { quiet = 1500, timeout = 60_000, signal } = {}) {
  const t0 = Date.now()
  let last = null
  let since = Date.now()
  while (Date.now() - t0 < timeout) {
    if (signal?.aborted) throw new Error('aborted')
    const layout = await frame.evaluate(readLayout)
    if (layout && layout.signature === last) {
      if (Date.now() - since >= quiet) return { settled: true, ms: Date.now() - t0 }
    } else {
      last = layout?.signature ?? null
      since = Date.now()
    }
    await sleep(POLL_MS)
  }
  return { settled: false, ms: Date.now() - t0 }
}

/** The page index of a y position, the nearest page when it lies in a gap. */
export function pageAt(pages, y) {
  let best = 0
  let distance = Infinity
  pages.forEach((p, i) => {
    const d = y < p.top ? p.top - y : y > p.bottom ? y - p.bottom : 0
    if (d < distance) {
      distance = d
      best = i
    }
  })
  return best
}

/**
 * Pages, words and PNGs of the open document. Pages past `maxPages` are counted but not
 * captured, and their words are not read (`wordLimit` caps the rest).
 */
export async function captureDocument(
  { page, frame, iframe },
  outDir,
  { maxPages, wordLimit, signal },
) {
  mkdirSync(outDir, { recursive: true })
  // a file with a password to modify asks for it over a dimmed page; Word prints it as it is
  const readOnly = frame.getByRole('button', { name: 'Open Read-Only' })
  if (await readOnly.isVisible()) {
    await readOnly.click()
    await waitSettled(frame, { signal })
  }
  // an editor that opens with a box selected draws its handles and anchor mark: drop focus and the pointer
  await frame.evaluate(() => {
    const focused = /** @type {HTMLElement | null} */ (document.activeElement)
    focused?.blur?.()
    getSelection()?.removeAllRanges()
  })
  await page.mouse.move(1, 1)
  const layout = await frame.evaluate(readLayout)
  if (!layout) throw new Error('no .page-wrap in the editor')
  const pages = layout.pages
  const maxY = pages[Math.min(pages.length, maxPages) - 1].bottom
  const { words: raw, truncated } = await frame.evaluate(readWords, { limit: wordLimit, maxY })
  const words = raw.flatMap(([text, left, top, bottom]) => {
    const t = wordKey(text)
    if (!t) return []
    const index = pageAt(pages, (top + bottom) / 2)
    return [
      { t, page: index, x: left - pages[index].left, y: (top + bottom) / 2 - pages[index].top },
    ]
  })
  // the viewport shows a whole page, scrollbar and ribbon included
  const tallest = Math.max(...pages.slice(0, maxPages).map((p) => p.bottom - p.top)) * layout.zoom
  const widest = Math.max(...pages.slice(0, maxPages).map((p) => p.left + p.width)) * layout.zoom
  const viewport = {
    width: Math.max(BASE_VIEWPORT.width, Math.ceil(widest + 200)),
    height: Math.max(BASE_VIEWPORT.height, Math.ceil(tallest + CHROME_PX)),
  }
  await page.setViewportSize(viewport)
  await sleep(500)
  const files = []
  for (let i = 0; i < Math.min(pages.length, maxPages); i++) {
    if (signal?.aborted) throw new Error('aborted')
    const p = pages[i]
    const box = await frame.evaluate(scrollToPage, {
      top: p.top,
      left: p.left,
      width: p.width,
      height: p.bottom - p.top,
      pad: 8,
    })
    const frameBox = await iframe.boundingBox()
    const clip = {
      x: Math.round(frameBox.x + box.x),
      y: Math.round(frameBox.y + box.y),
      width: Math.round(box.width),
      height: Math.round(box.height),
    }
    const path = join(outDir, `ours-${String(i + 1).padStart(3, '0')}.png`)
    // openInEditor already hides the caret and disables CSS animations in the frame.
    // The caller owns the file deadline and closes the page on abort.
    await page.screenshot({ path, clip, caret: 'initial', timeout: signal ? 0 : undefined })
    files.push(path)
  }
  const status = /(\d+)\s*$/.exec(layout.status.trim())
  return {
    files,
    words,
    wordsTruncated: truncated,
    zoom: layout.zoom,
    pages: pages.length,
    statusPages: status ? Number(status[1]) : null,
    pageSizes: pages
      .slice(0, maxPages)
      .map((p) => [Math.round(p.width), Math.round(p.bottom - p.top)]),
  }
}
