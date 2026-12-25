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
  // Review's markup view is a class of the app (`rev-display-none`, `rev-balloon`), which
  // the holder sits outside: without it a No Markup copy showed its deletions again
  for (const name of preview.closest('.app')?.classList ?? [])
    if (name.startsWith('rev-')) holder.classList.add(name)
  holder.setAttribute('aria-hidden', 'true')
  holder.style.cssText =
    'position:fixed;left:0;top:0;opacity:0;pointer-events:none;z-index:-1;contain:layout'
  const style = preview.ownerDocument.createElement('style')
  style.textContent = CHROME_CSS
  holder.append(style)
  preview.ownerDocument.body.append(holder)
  return holder
}

/**
 * A copy of `sheet` in `holder`, its pictures decoded and its on-screen page number removed.
 * `late` holds the faces an earlier page of the same export has waited for in vain.
 */
export async function copySheet(
  sheet: HTMLElement,
  holder: HTMLElement,
  late?: Set<FontFace>,
): Promise<HTMLElement> {
  for (const old of holder.querySelectorAll(':scope > .pv-page')) old.remove()
  // measured on the sheet, which the preview has laid out already: measured on the copy,
  // the whole document it holds was laid out again for every page
  const plans = prunePlans(sheet)
  const copy = sheet.cloneNode(true) as HTMLElement
  copy.classList.remove('pv-print-skip', 'pv-print-tail')
  copy.querySelector('.pv-pageno')?.remove()
  for (const image of copy.querySelectorAll('img')) image.loading = 'eager'
  const pruned = pruneCopy(copy, plans)
  holder.append(copy)
  for (const content of pruned) settleSpacers(content)
  await Promise.all(
    Array.from(copy.querySelectorAll('img'), (image) => image.decode().catch(() => undefined)),
  )
  // laying the copy out starts loading the faces it draws
  copy.getBoundingClientRect()
  await facesLoaded(copy.ownerDocument, FACES_WAIT_MS, late)
  return copy
}

/**
 * The elements (`NodeFilter.SHOW_ELEMENT`) or text nodes (`NodeFilter.SHOW_TEXT`) of
 * `sheets`, each document block once: every sheet holds a clone of much of the document
 * (all of it in a 38-page report), so a block (`data-idx`) another sheet already gave is
 * skipped with everything in it.
 */
export function* sheetNodes(
  sheets: readonly HTMLElement[],
  show: typeof NodeFilter.SHOW_ELEMENT | typeof NodeFilter.SHOW_TEXT,
): Generator<Node> {
  const seen = new Set<string>()
  for (const sheet of sheets) {
    const walker = sheet.ownerDocument.createTreeWalker(
      sheet,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      (node) => {
        if (node.nodeType !== Node.ELEMENT_NODE) return NodeFilter.FILTER_ACCEPT
        const element = node as Element
        const block = element.getAttribute('data-idx')
        if (block !== null && element.parentElement?.classList.contains('pv-content')) {
          const key = `${element.localName}:${block}`
          if (seen.has(key)) return NodeFilter.FILTER_REJECT
          seen.add(key)
        }
        return NodeFilter.FILTER_ACCEPT
      },
    )
    if (show === NodeFilter.SHOW_ELEMENT) yield sheet
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      if ((node.nodeType === Node.ELEMENT_NODE) === (show === NodeFilter.SHOW_ELEMENT)) yield node
  }
}

/** The longest a copy waits for its faces; a face still loading then draws as it is. */
const FACES_WAIT_MS = 10_000

/**
 * Once no font face in `doc` is loading any more (each loaded or failed), at most
 * `limit` ms; those still loading then join `late`, which no later page waits for. Not
 * `document.fonts.ready`: WebKit keeps the editor frame's font set "loading" with no face
 * loading, for 30 s to minutes, which held a one-page render past the AI step's deadline
 * (docs/spec/docs-pdf-export.md, Pages). The faces' status
 * is polled as well: there a face's `loaded` can stay pending after it has loaded. And
 * WebKit reads a face it is still fetching as "error" (at once with `font-display: swap`,
 * after 3 s with `block`): only a rejected `loaded` tells that it failed.
 */
export async function facesLoaded(
  doc: Document,
  limit = FACES_WAIT_MS,
  late = new Set<FontFace>(),
): Promise<void> {
  const faces = doc.fonts as (FontFaceSet & Iterable<FontFace>) | undefined
  if (!faces) return
  const deadline = Date.now() + limit
  const failed = new Set<FontFace>()
  for (;;) {
    const loading = Array.from(faces).filter(
      (face) =>
        !late.has(face) &&
        (face.status === 'loading' || (face.status === 'error' && !failed.has(face))),
    )
    const left = deadline - Date.now()
    if (left <= 0) for (const face of loading) late.add(face)
    if (loading.length === 0 || left <= 0) return
    await Promise.race([
      Promise.all(loading.map((face) => face.loaded.catch(() => failed.add(face)))),
      new Promise((resolve) => setTimeout(resolve, Math.min(50, left))),
    ])
  }
}

/** Blocks without positioned or floating content cannot reach a page from further away. */
const FLOW_PAD = 100
const BLEEDS = '[style*="absolute"], [style*="fixed"], [style*="float"], img, svg, canvas, video'

/** A child block of a sheet's content, in layout px from the content box's top. */
type Block = Omit<CloneChild, 'html'>

/** Where a content box's kept blocks sit against its clip, and which blocks it keeps. */
interface PrunePlan {
  /** the content box's index among the sheet's `.pv-content` boxes */
  index: number
  blocks: Block[]
  keep: boolean[]
  /** the kept blocks' tops against the clip, layout px */
  tops: number[]
}

/**
 * Each sheet holds a clone of much of the document, clipped to its page window. The
 * copy keeps only the blocks near that window, so the picture and the text read stay
 * per page: blocks that may hold floating or positioned content within the preview's
 * own pruning margin, plain blocks within a line or two. Measured on the sheet itself.
 */
function prunePlans(sheet: HTMLElement): PrunePlan[] {
  const view = sheet.ownerDocument.defaultView!
  const plans: PrunePlan[] = []
  sheet.querySelectorAll<HTMLElement>('.pv-content').forEach((content, index) => {
    const clip = content.closest('.pv-clip')
    if (!clip || content.children.length < 2) return
    const box = content.getBoundingClientRect()
    // layout px: the preview and the markup view scale the sheet
    const k = content.offsetWidth > 0 ? box.width / content.offsetWidth : 1
    const style = view.getComputedStyle(content)
    const origin = box.top + (content.clientTop + Number.parseFloat(style.paddingTop || '0')) * k
    const at = (y: number) => (y - origin) / k
    const blocks: Block[] = Array.from(content.children, (child) => {
      const rect = child.getBoundingClientRect()
      const margins = view.getComputedStyle(child)
      return {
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
    const near = (block: Block, pad: number) => block.vBottom > from - pad && block.vTop < to + pad
    const keep = blocks.map(
      (block, i) =>
        block.zero ||
        near(block, FLOW_PAD) ||
        // only a block that may bleed is kept from further away
        (near(block, CLONE_PRUNE_PAD) &&
          content.children[i]!.matches(`${BLEEDS}, :has(${BLEEDS})`)),
    )
    if (keep.every(Boolean)) return
    // positions against the clip, which stays put (the content box itself may move:
    // a leading spacer stops the first block's margin collapsing through it)
    const shift = (origin - window.top) / k
    const tops = blocks.filter((_, i) => keep[i]).map((block) => block.vTop + shift)
    plans.push({ index, blocks, keep, tops })
  })
  return plans
}

/** Kept blocks' tops and the blocks a pruned content box held before, by content box. */
const pruneState = new WeakMap<HTMLElement, { tops: number[]; children: Element[] }>()

/**
 * The copy's content boxes with each pruned run of blocks replaced by a spacer that
 * puts the next kept block's border box where it was (spacers stop margin collapsing,
 * so both adjacent margins apply in full). Returns the pruned content boxes.
 */
function pruneCopy(copy: HTMLElement, plans: readonly PrunePlan[]): HTMLElement[] {
  const contents = copy.querySelectorAll<HTMLElement>('.pv-content')
  const pruned: HTMLElement[] = []
  for (const { index, blocks, keep, tops } of plans) {
    const content = contents[index]
    if (!content || content.children.length !== blocks.length) continue
    const children = Array.from(content.children)
    const next: Element[] = []
    let lastKept: Block | null = null
    let skipped = false
    blocks.forEach((block, i) => {
      if (!keep[i]) {
        skipped = true
        return
      }
      if (skipped) {
        const base = lastKept ? lastKept.vBottom + lastKept.mb : 0
        const spacer = content.ownerDocument.createElement('div')
        spacer.className = 'pv-prune-spacer'
        spacer.style.cssText = `margin:0;border:0;padding:0;height:${Math.max(0, block.vTop - block.mt - base)}px`
        next.push(spacer)
        skipped = false
      }
      next.push(children[i]!)
      lastKept = block
    })
    content.replaceChildren(...next)
    pruneState.set(content, { tops, children })
    pruned.push(content)
  }
  return pruned
}

/**
 * Each spacer, top down, puts the next kept block back where it was: rounding and
 * margins the computed style does not show (a leading spacer stops the first block's
 * margin collapsing through the content box) move it by a pixel or so. A content box
 * whose kept blocks still moved gets all its blocks back.
 */
function settleSpacers(content: HTMLElement): void {
  const state = pruneState.get(content)
  const clip = content.closest('.pv-clip')
  if (!state || !clip) return
  const { tops: before, children } = state
  const k =
    content.offsetWidth > 0 ? content.getBoundingClientRect().width / content.offsetWidth : 1
  const clipTop = clip.getBoundingClientRect().top
  const top = (child: Element) => (child.getBoundingClientRect().top - clipTop) / k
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
  const after = Array.from(content.children)
    .filter((child) => !child.classList.contains('pv-prune-spacer'))
    .map(top)
  if (after.length !== before.length || after.some((y, i) => Math.abs(y - before[i]!) > 0.5))
    content.replaceChildren(...children)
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
