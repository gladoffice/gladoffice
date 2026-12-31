// SPDX-License-Identifier: Apache-2.0
/**
 * PowerPoint's classic comments ⇄ Page.comments (docs/spec/editors.md, Comments), and the threads
 * of PowerPoint 365, which are only read (docs/spec/pptx-mapping.md, Threaded comments).
 * A comment's p:pos is in 1/576 inch; the engine reads author, time and text, and the
 * position is read here from the same part.
 */
import type { CanvasElement, PageComment } from '@gladoffice/artboard/model'
import {
  addSlideComment,
  deleteSlideComment,
  getCommentThreads,
  getSlideComments,
  threadsPart,
  type OpenedPptx,
  type PackageArchive,
} from '@gladoffice/pptx-engine'
import { EMU_PER_PX } from './units'
import { partPath } from '@gladoffice/platform/part-path'

/** a comment's place in the file: PowerPoint's author id and index */
export interface CommentRef {
  authorId: number
  idx: number
}

const EMU_PER_POS = 914400 / 576
const COMMENTS_REL = /\/officeDocument\/(?:2006\/)?relationships\/comments$/

function commentsPart(archive: PackageArchive, slidePath: string) {
  for (const rel of archive.readRels(slidePath).values()) {
    if (COMMENTS_REL.test(rel.type)) return partPath(slidePath, rel.target)
  }
  return null
}

/** the slide's threads of PowerPoint 365, read-only; `shapeOf` finds the element of a shape id */
export function readThreads(
  archive: PackageArchive,
  slidePath: string,
  newId: () => string,
  shapeOf: (spid: number) => CanvasElement | undefined,
): PageComment[] {
  return getCommentThreads(archive, slidePath).flatMap((thread, n) => {
    const { shape, pos, replies, resolved } = thread
    const el = shape === undefined ? undefined : shapeOf(shape)
    // without a place, the pane's own: an element's top-right corner, else a staggered spot
    const spot = pos
      ? {
          x: (el?.x ?? 0) + Math.round(pos.x / EMU_PER_PX),
          y: (el?.y ?? 0) + Math.round(pos.y / EMU_PER_PX),
        }
      : el
        ? { x: el.x + el.width, y: el.y }
        : { x: 20 + (n % 8) * 24, y: 20 + (n % 8) * 24 }
    const comment = ({ author, text, at }: { author: string; text: string; at: string }) => ({
      id: newId(),
      author,
      text,
      at,
      ...spot,
      readOnly: true as const,
    })
    const root: PageComment = { ...comment(thread), ...(resolved ? { resolved } : {}) }
    return [root, ...replies.map((r) => ({ ...comment(r), parent: root.id }))]
  })
}

const key = (r: CommentRef) => `${r.authorId}:${r.idx}`

/** the slide's comments, and where each sits in the file */
export function readComments(
  archive: PackageArchive,
  slidePath: string,
  newId: () => string,
): { comments: PageComment[]; refs: Record<string, CommentRef> } {
  const list = getSlideComments(archive, slidePath)
  const refs: Record<string, CommentRef> = {}
  if (!list.length) return { comments: [], refs }
  const part = commentsPart(archive, slidePath)
  const xml = (part && archive.readText(part)) || ''
  const pos = new Map<string, { x: number; y: number }>()
  for (const m of xml.matchAll(/<p:cm\b([^>]*)>([\s\S]*?)<\/p:cm>/g)) {
    const authorId = Number(/\bauthorId="(\d+)"/.exec(m[1]!)?.[1] ?? 0)
    const idx = Number(/\bidx="(\d+)"/.exec(m[1]!)?.[1] ?? 0)
    const p = /<p:pos\b[^>]*\bx="(-?\d+)"[^>]*\by="(-?\d+)"/.exec(m[2]!)
    if (p) pos.set(key({ authorId, idx }), { x: Number(p[1]), y: Number(p[2]) })
  }
  const px = (v: number) => Math.round((v * EMU_PER_POS) / EMU_PER_PX)
  const comments = list.map((c) => {
    const at = pos.get(key(c)) ?? { x: 0, y: 0 }
    const id = newId()
    refs[id] = { authorId: c.authorId, idx: c.idx }
    return { id, author: c.author, text: c.text, at: c.dt, x: px(at.x), y: px(at.y) }
  })
  return { comments, refs }
}

/** add a comment to slide `index` at its own position; returns its place in the file */
function addComment(opened: OpenedPptx, index: number, c: PageComment): CommentRef | null {
  const added = addSlideComment(opened, index, { author: c.author, text: c.text })
  if (!added) return null
  const slide = opened.deck.slides[index]!
  const part = commentsPart(opened.archive, slide.path)
  const xml = part && opened.archive.readText(part)
  if (part && xml) {
    const pos = (v: number) => Math.max(0, Math.round((v * EMU_PER_PX) / EMU_PER_POS))
    const open = `<p:cm authorId="${added.authorId}" dt="${added.dt}" idx="${added.idx}">`
    const at = xml.lastIndexOf(open)
    if (at >= 0) {
      const start = at + open.length
      const next = xml
        .slice(start)
        .replace(/^<p:pos\b[^>]*\/>/, `<p:pos x="${pos(c.x)}" y="${pos(c.y)}"/>`)
      // keep the comment's own time rather than the save's
      const dt = /^\d{4}-\d\d-\d\dT[\d:.]+Z?$/.test(c.at) ? c.at : added.dt
      opened.archive.entries.set(
        part,
        new TextEncoder().encode(xml.slice(0, at) + open.replace(added.dt, dt) + next),
      )
    }
  }
  return { authorId: added.authorId, idx: added.idx }
}

/**
 * Bring slide `index`'s comments to `comments`: the ones gone from `before` are deleted,
 * the new ones added. Untouched comments keep their bytes. Returns the new refs.
 */
export function writeComments(
  opened: OpenedPptx,
  index: number,
  comments: PageComment[] | undefined,
  before: Record<string, CommentRef> = {},
): Record<string, CommentRef> {
  const refs: Record<string, CommentRef> = {}
  // a thread is in its own part, which stays; where a page came without it, it is written here
  const threaded = threadsPart(opened.archive, opened.deck.slides[index]!.path) !== null
  const keep = new Set((comments ?? []).map((c) => c.id))
  for (const [id, ref] of Object.entries(before))
    if (!keep.has(id)) deleteSlideComment(opened, index, ref)
  for (const c of comments ?? []) {
    if (c.readOnly && threaded) continue
    const ref = before[c.id] ?? addComment(opened, index, c)
    if (ref) refs[c.id] = ref
  }
  return refs
}
