// SPDX-License-Identifier: Apache-2.0
// What the app's store does after every change, done after each design op and batch, so the
// CLI saves what the editor would show (docs/spec/agent-editors.md, Editor actions and fields).
import type { ArtboardDocument, GroupElement } from '../types'
import { routeConnectors } from '../utils/connectors'
import { findElement } from '../utils/pages'
import { movedTexts, shapeTexts, type ShapeTexts } from '../utils/shape-text'
import { uid } from '../utils/id'
import { followVideoEnd, isVideo } from '../video/model'
import { DUPLICATE_STEP, locate, relayIn } from './op-common'

type Created = { op: string; created?: string; copies?: Record<string, string> }

const isAdd = (r: Created) => /^add[A-Z]/.test(r.op) && r.created !== undefined

type Box = { x: number; y: number; width: number; height: number }

/**
 * What a batch leaves for its page's sections to place, by id, with the box its op gave it
 * (a later op's layout pass moves it into the page's flow): the top-level elements `add…`
 * ops appended without an `index` of their own, and copies of them. An op's index, a
 * duplicate of an element already there and a group of elements already there are where
 * the batch put them.
 */
export type Placing = Map<string, Box>

/**
 * After each op, before the next can lay its page out. An op naming a new element by `id`
 * (a move, a resize) gives it its box again; a duplicate's copy takes its original's, moved.
 */
export function notePlacement(doc: ArtboardDocument, r: Created, op: object, placing: Placing) {
  const take = (id: string) => {
    const at = locate(doc, id)
    if (at && at.list === at.page.elements) {
      const { x, y, width, height } = at.el
      placing.set(id, { x, y, width, height })
    }
  }
  if (isAdd(r) && !('index' in op && op.index !== undefined)) take(r.created!)
  const from = r.op === 'duplicateElement' && placing.get(Object.keys(r.copies ?? {})[0] ?? '')
  if (from) {
    const { dx = DUPLICATE_STEP, dy = DUPLICATE_STEP } = op as { dx?: number; dy?: number }
    placing.set(r.created!, { ...from, x: from.x + dx, y: from.y + dy })
  } else if ('id' in op && typeof op.id === 'string' && placing.has(op.id)) take(op.id)
}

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
 * width, before the first section starting below them and never after the footer. A new
 * section (an authored footer among them) is a band already and stays one.
 */
function sectionAdded(doc: ArtboardDocument, placing: Placing): Sectioned[] {
  const out: Sectioned[] = []
  doc.pages.forEach((page, index) => {
    if (!page.autoLayout) return
    const added = page.elements
      .filter((el) => placing.has(el.id) && el.role !== 'section')
      .map((el) => ({ ...el, ...placing.get(el.id)! }))
    if (!added.length) return
    const top = Math.min(...added.map((el) => el.y))
    const bottom = Math.max(...added.map((el) => el.y + el.height))
    const left = Math.min(...added.map((el) => el.x))
    const right = Math.max(...added.map((el) => el.x + el.width))
    const rest = page.elements.filter((el) => !added.some((a) => a.id === el.id))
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

interface Before {
  video?: ArtboardDocument
  texts: ShapeTexts
}

/** what `settleOp` compares with: a video's scene lengths and clips, and the texts that lie where
 * their shapes put them, before the op */
export const beforeOp = (doc: ArtboardDocument): Before => ({
  texts: shapeTexts(doc.pages.flatMap((page) => page.elements)),
  ...(isVideo(doc)
    ? {
        video: {
          pages: doc.pages.map(({ hidden, advanceAfter }) => ({ hidden, advanceAfter })),
          audio: doc.audio?.map((clip) => ({ ...clip })),
        } as ArtboardDocument,
      }
    : {}),
})

/**
 * In place, after each op, as the store after each edit, so the next op reads the result:
 * a shape's text and glued connector ends follow their shapes, and a video's music that ended with it follows
 * its new length (video.md, 3, V-N5).
 */
export function settleOp(doc: ArtboardDocument, { video, texts }: Before): void {
  if (texts.size)
    for (const page of doc.pages)
      for (const [id, box] of movedTexts(page.elements, texts))
        Object.assign(findElement(page, id)!, box)
  for (const page of doc.pages) routeConnectors(page)
  const followed = video && followVideoEnd(video, doc)
  if (followed && followed !== doc) doc.audio = followed.audio
}

/**
 * In place, after a batch: its new elements on a laid-out page join its sections, and every
 * laid-out page with a new element is laid out again.
 */
export function settleBatch(
  doc: ArtboardDocument,
  records: Created[],
  placing: Placing,
): Sectioned[] {
  const sectioned = sectionAdded(doc, placing)
  const added = records.filter(isAdd).map((r) => r.created!)
  doc.pages.forEach((page, i) => {
    if (!page.autoLayout || !added.some((id) => findElement(page, id))) return
    relayIn(doc, page)
    routeConnectors(doc.pages[i]!)
  })
  return sectioned
}
