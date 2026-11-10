// SPDX-License-Identifier: Apache-2.0
/**
 * The pagination preview's sheets as PDF pages (docs/spec/docs-pdf-export.md, Pages):
 * each sheet's paper size, an invisible copy to read and picture, and its links.
 */

import { CLONE_PRUNE_PAD, type CloneChild } from '../../renderer/pagination-preview-model'

const PT_PER_PX = 72 / 96

/** A sheet's paper in PDF points: its laid-out CSS size (the section's page box). */
export function sheetPoints(sheet: HTMLElement): { width: number; height: number } {
  const rect = sheet.getBoundingClientRect()
  const px = (value: string, fallback: number) => {
    const parsed = Number.parseFloat(value)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
  }
  return {
    width: round(px(sheet.style.width, rect.width) * PT_PER_PX),
    height: round(px(sheet.style.height, rect.height) * PT_PER_PX),
  }
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

/**
 * Editor-only chrome the print stylesheet (`@media print` in styles.css) hides, hidden
 * in the copy too: the export lays pages out in screen media.
 */
const CHROME_CSS = `
.docs-pdf-copy .doc-protected-label,
.docs-pdf-copy .has-sdt::before,
.docs-pdf-copy .page-break-before:where(:not(.doc-li))::before,
.docs-pdf-copy .doc-li.page-break-before::after,
.docs-pdf-copy .img-resize-handle,
.docs-pdf-copy .doc-image-anchor-marker,
.docs-pdf-copy .doc-move-handle,
.docs-pdf-copy .doc-formula-edit,
.docs-pdf-copy .page-margin-annotations { display: none !important; }
.docs-pdf-copy .doc-sectbreak-label,
.docs-pdf-copy .doc-field-pagebreak { visibility: hidden !important; }
.docs-pdf-copy .has-sdt { outline: none !important; background: none !important; }
.docs-pdf-copy .doc-protected,
.docs-pdf-copy .page-hf-header,
.docs-pdf-copy .page-hf-footer { border-color: transparent !important; }
.docs-pdf-copy .doc-protected { background: none !important; }
.docs-pdf-copy .ai-changed { background: none !important; box-shadow: none !important; }
.docs-pdf-copy .pv-page { margin: 0 !important; box-shadow: none !important; }
`

/**
 * An invisible holder for one sheet copy at a time. It sits at the viewport origin,
 * fully transparent, so the copy lays out (and its pictures decode) exactly like the
 * sheet without the user seeing it or the visible preview changing. It hangs from the
 * body, outside the app: the sheets' rules do not depend on their ancestors, while
 * inside the app every change to the copy made Chromium restyle the whole preview
 * (the editor's `:has()` rules), seconds per page in a long document.
 */
export function createHolder(preview: HTMLElement): HTMLElement {
  const holder = preview.ownerDocument.createElement('div')
  holder.className = 'docs-pdf-copy'
  holder.setAttribute('aria-hidden', 'true')
  holder.style.cssText =
    'position:fixed;left:0;top:0;opacity:0;pointer-events:none;z-index:-1;contain:layout'
  const style = preview.ownerDocument.createElement('style')
  style.textContent = CHROME_CSS
  holder.append(style)
  preview.ownerDocument.body.append(holder)
  return holder
}

/** A copy of `sheet` in `holder`, its pictures decoded and its on-screen page number removed. */
export async function copySheet(sheet: HTMLElement, holder: HTMLElement): Promise<HTMLElement> {
  for (const old of holder.querySelectorAll(':scope > .pv-page')) old.remove()
  const copy = sheet.cloneNode(true) as HTMLElement
  copy.classList.remove('pv-print-skip', 'pv-print-tail')
  copy.querySelector('.pv-pageno')?.remove()
  for (const image of copy.querySelectorAll('img')) image.loading = 'eager'
  holder.append(copy)
  pruneOutside(copy)
  await Promise.all(
    Array.from(copy.querySelectorAll('img'), (image) => image.decode().catch(() => undefined)),
  )
  // laying the copy out starts loading the faces it draws
  copy.getBoundingClientRect()
  await facesLoaded(copy.ownerDocument)
  return copy
}

/**
 * Standard properties that change nothing in a still picture: pointer, selection, caret,
 * transitions (they run only on a change), scrolling and printing. Animations,
 * `will-change` (a containing block) and fragmentation stay: they can change pixels.
 */
const STILL_PICTURE_INERT =
  /^(?:cursor|pointer-events|(?:-webkit-)?user-select|-webkit-user-drag|touch-action|-webkit-tap-highlight-color|caret-(?:color|animation|shape)|interactivity|interest-delay-(?:start|end)|speak|app-region|print-color-adjust|transition-.+|scroll-behavior|scroll-initial-target|scroll-(?:margin|padding)(?:-.+)?|scroll-snap-.+|overscroll-behavior-.+)$/

/**
 * The properties a page picture copies onto each element: the computed standard ones.
 * Custom properties are left out: every element inherits the app's ~300 tokens, and
 * the standard values already hold what they resolve to; so are the standard ones a
 * still picture ignores, each read being one computed-style call per element
 * (docs/spec/docs-pdf-export.md, Pages).
 */
export function pictureStyleProperties(computed: CSSStyleDeclaration): string[] {
  const names: string[] = []
  for (let i = 0; i < computed.length; i++) {
    const name = computed.item(i)
    if (!name.startsWith('--') && !STILL_PICTURE_INERT.test(name)) names.push(name)
  }
  return names
}

/** The longest a copy waits for its faces; a face still loading then draws as it is. */
const FACES_WAIT_MS = 10_000

/**
 * Once no font face in `doc` is loading any more (each loaded or failed), at most
 * `limit` ms. Not `document.fonts.ready`: WebKit keeps the editor frame's font set
 * "loading" with no face loading, for 30 s to minutes, which held a one-page render
 * past the AI step's deadline (docs/spec/docs-pdf-export.md, Pages). The faces' status
 * is polled as well: there a face's `loaded` can stay pending after it has loaded.
 */
export async function facesLoaded(doc: Document, limit = FACES_WAIT_MS): Promise<void> {
  const faces = doc.fonts as (FontFaceSet & Iterable<FontFace>) | undefined
  if (!faces) return
  const deadline = Date.now() + limit
  for (;;) {
    const loading = Array.from(faces).filter((face) => face.status === 'loading')
    const left = deadline - Date.now()
    if (loading.length === 0 || left <= 0) return
    await Promise.race([
      Promise.all(loading.map((face) => face.loaded.catch(() => undefined))),
      new Promise((resolve) => setTimeout(resolve, Math.min(50, left))),
    ])
  }
}

/** Blocks without positioned or floating content cannot reach a page from further away. */
const FLOW_PAD = 100
const BLEEDS = '[style*="absolute"], [style*="fixed"], [style*="float"], img, svg, canvas, video'

/**
 * Each sheet holds a clone of much of the document, clipped to its page window. The
 * copy keeps only the blocks near that window, so the picture and the text read stay
 * per page: blocks that may hold floating or positioned content within the preview's
 * own pruning margin, plain blocks within a line or two. Pruned runs become spacers,
 * as in the preview's `prunedCloneHtml`. A pruned copy whose kept blocks moved is put
 * back.
 */
function pruneOutside(copy: HTMLElement): void {
  const view = copy.ownerDocument.defaultView!
  for (const content of copy.querySelectorAll<HTMLElement>('.pv-content')) {
    const clip = content.closest('.pv-clip')
    if (!clip || content.children.length < 2) continue
    const box = content.getBoundingClientRect()
    // layout px: the markup view scales the sheet down
    const k = content.offsetWidth > 0 ? box.width / content.offsetWidth : 1
    const style = view.getComputedStyle(content)
    const origin = box.top + (content.clientTop + Number.parseFloat(style.paddingTop || '0')) * k
    const at = (y: number) => (y - origin) / k
    const kids: CloneChild[] = Array.from(content.children, (child) => {
      const rect = child.getBoundingClientRect()
      const margins = view.getComputedStyle(child)
      return {
        html: child.outerHTML,
        vTop: at(rect.top),
        vBottom: at(rect.bottom),
        mt: Number.parseFloat(margins.marginTop) || 0,
        mb: Number.parseFloat(margins.marginBottom) || 0,
        zero: rect.height === 0,
      }
    })
    const window = clip.getBoundingClientRect()
    const from = at(window.top)
    const to = at(window.bottom)
    const keep = kids.map((kid, i) => {
      const pad = content.children[i]!.matches(`${BLEEDS}, :has(${BLEEDS})`)
        ? CLONE_PRUNE_PAD
        : FLOW_PAD
      return kid.zero || (kid.vBottom > from - pad && kid.vTop < to + pad)
    })
    const kept = kids.filter((_, i) => keep[i])
    if (kept.length === kids.length) continue
    const html = spacedHtml(kids, keep)
    // positions against the clip, which stays put (the content box itself may move:
    // a leading spacer stops the first block's margin collapsing through it)
    const clipTop = window.top
    const top = (child: Element) => (child.getBoundingClientRect().top - clipTop) / k
    const tops = () =>
      Array.from(content.children)
        .filter((child) => !child.classList.contains('pv-prune-spacer'))
        .map(top)
    const before = kept.map((kid) => kid.vTop + (origin - clipTop) / k)
    const original = content.innerHTML
    content.innerHTML = html
    // Each spacer, top down, puts the next kept block back where it was: rounding and
    // margins the computed style does not show (a leading spacer stops the first
    // block's margin collapsing through the content box) move it by a pixel or so.
    let seen = 0
    for (const child of Array.from(content.children) as HTMLElement[]) {
      if (!child.classList.contains('pv-prune-spacer')) {
        seen++
        continue
      }
      const next = child.nextElementSibling
      if (!next || before[seen] === undefined) continue
      const shift = top(next) - before[seen]!
      if (Math.abs(shift) > 0.01)
        child.style.height = `${Math.max(0, Number.parseFloat(child.style.height) - shift)}px`
    }
    const after = tops()
    if (after.length !== before.length || after.some((y, i) => Math.abs(y - before[i]!) > 0.5))
      content.innerHTML = original
  }
}

/**
 * The kept blocks with each pruned run replaced by a spacer that puts the next kept
 * block's border box where it was (spacers stop margin collapsing, so both adjacent
 * margins apply in full).
 */
function spacedHtml(kids: readonly CloneChild[], keep: readonly boolean[]): string {
  const parts: string[] = []
  let lastKept: CloneChild | null = null
  let pruned = false
  kids.forEach((kid, i) => {
    if (!keep[i]) {
      pruned = true
      return
    }
    if (pruned) {
      const base = lastKept ? lastKept.vBottom + lastKept.mb : 0
      const height = Math.max(0, kid.vTop - kid.mt - base)
      parts.push(
        `<div class="pv-prune-spacer" style="margin:0;border:0;padding:0;height:${height}px"></div>`,
      )
      pruned = false
    }
    parts.push(kid.html)
    lastKept = kid
  })
  return parts.join('')
}

/** A link of the page, in page px. */
export interface SheetLink {
  url: string
  left: number
  top: number
  right: number
  bottom: number
}

/** The web and mail links of a laid-out sheet, one rectangle per line box. */
export function sheetLinks(sheet: HTMLElement): SheetLink[] {
  const origin = sheet.getBoundingClientRect()
  const links: SheetLink[] = []
  for (const anchor of sheet.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const url = anchor.getAttribute('href')?.trim() ?? ''
    if (!/^(https?:|mailto:)/i.test(url)) continue
    for (const rect of anchor.getClientRects()) {
      if (rect.width <= 0 || rect.height <= 0) continue
      links.push({
        url,
        left: rect.left - origin.left,
        top: rect.top - origin.top,
        right: rect.right - origin.left,
        bottom: rect.bottom - origin.top,
      })
    }
  }
  return links
}
