// SPDX-License-Identifier: Apache-2.0
// What the app's store does after every change, done after each design op and batch, so the
// CLI saves what the editor would show (docs/spec/agent-editors.md, Editor actions and fields).
import type { ArtboardDocument, GroupElement } from '../types'
import { routeConnectors } from '../utils/connectors'
import { uid } from '../utils/id'
import { followVideoEnd, isVideo } from '../video/model'
import { relayIn } from './op-common'

type Created = { op: string; created?: string }

/** Where a batch's new elements went on a page laid out automatically. */
export interface Sectioned {
  page: number
  section: string
  ids: string[]
  /** the section it was placed before (a new section only) */
  before?: string
}

/**
 * On a page laid out automatically, each top-level element is a layout block: the
 * elements a batch adds there become one section in reading order instead (t06: an FAQ's
 * band, rule and texts stacked as separate blocks after the footer). Inside one section's
 * box they join it, out of its layout; otherwise they are a new section of the page's
 * width, before the first section starting below them and never after the footer.
 */
function sectionAdded(doc: ArtboardDocument, created: Created[]): Sectioned[] {
  const out: Sectioned[] = []
  // inserted ones (add…), not a duplicate by its original or a group of elements already there
  const wanted = new Set(created.filter((r) => /^add[A-Z]/.test(r.op)).map((r) => r.created))
  doc.pages.forEach((page, index) => {
    if (!page.autoLayout) return
    // one an op put at an index of its own (addFormControl `index`) stays where it was put
    let last = page.elements.length - 1
    while (last >= 0 && wanted.has(page.elements[last]!.id)) last--
    const added = page.elements.slice(last + 1)
    if (!added.length) return
    const top = Math.min(...added.map((el) => el.y))
    const bottom = Math.max(...added.map((el) => el.y + el.height))
    const left = Math.min(...added.map((el) => el.x))
    const right = Math.max(...added.map((el) => el.x + el.width))
    const rest = page.elements.slice(0, last + 1)
    const home = rest.find(
      (el): el is GroupElement =>
        el.type === 'group' &&
        !el.layout?.absolute &&
        el.y <= top &&
        bottom <= el.y + el.height &&
        el.x <= left &&
        right <= el.x + el.width,
    )
    if (home) {
      for (const el of added)
        home.children.push({
          ...el,
          x: el.x - home.x,
          y: el.y - home.y,
          layout: { ...el.layout, absolute: true },
        })
      page.elements = rest
      out.push({ page: index, section: home.id, ids: added.map((el) => el.id) })
      return
    }
    const group: GroupElement = {
      id: uid(),
      type: 'group',
      role: 'section',
      x: 0,
      y: top,
      width: doc.width,
      height: bottom - top,
      rotation: 0,
      opacity: 1,
      layout: { width: 'fill' },
      children: added.map((el) => ({ ...el, y: el.y - top })),
    }
    const footer = rest.findIndex((el) => el.type === 'group' && el.section === 'footer')
    let at = rest.findIndex((el) => !el.layout?.absolute && el.y >= top)
    if (at < 0) at = rest.length
    if (footer >= 0 && at > footer) at = footer
    rest.splice(at, 0, group)
    page.elements = rest
    out.push({
      page: index,
      section: group.id,
      ids: added.map((el) => el.id),
      ...(rest[at + 1] ? { before: rest[at + 1]!.id } : {}),
    })
  })
  return out
}

/** what `settleOp` compares with: a video's scene lengths and clips before the op */
export const beforeOp = (doc: ArtboardDocument): ArtboardDocument | undefined =>
  isVideo(doc)
    ? ({
        pages: doc.pages.map(({ hidden, advanceAfter }) => ({ hidden, advanceAfter })),
        audio: doc.audio?.map((clip) => ({ ...clip })),
      } as ArtboardDocument)
    : undefined

/**
 * In place, after each op, as the store after each edit, so the next op reads the result:
 * glued connector ends follow their shapes, and a video's music that ended with it follows
 * its new length (video.md, 3, V-N5).
 */
export function settleOp(doc: ArtboardDocument, before: ArtboardDocument | undefined): void {
  for (const page of doc.pages) routeConnectors(page)
  const followed = before && followVideoEnd(before, doc)
  if (followed && followed !== doc) doc.audio = followed.audio
}

/**
 * In place, after a batch: its new elements on a laid-out page join its sections, and the
 * page is laid out again.
 */
export function settleBatch(doc: ArtboardDocument, records: Created[]): Sectioned[] {
  const sectioned = sectionAdded(doc, records)
  for (const { page } of sectioned) {
    relayIn(doc, doc.pages[page]!)
    routeConnectors(doc.pages[page]!)
  }
  return sectioned
}
