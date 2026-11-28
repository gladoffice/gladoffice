// SPDX-License-Identifier: Apache-2.0
// The fly-through in the `.glad` file (docs/spec/fly-through.md, 1, The file): a core
// field of a deck's or a video's document and of a website's pages, cleaned on reading,
// pruned on saving. A fly-through of a kind this version does not know is kept verbatim as
// `unknownFlyThrough` and written back as `fly-through`; a strip's items of an unknown role likewise
// (`unknownItems`).
import type { ArtboardDocument, Page } from '../types'
import type { FlyThrough } from '../types-fly-through'
import { docHoldsFlyThrough, pruneFlyThrough } from '../fly-through/edit'
import { isUnknownFlyThrough, sanitizeFlyThrough, flyThroughStopIds } from '../fly-through/sanitize'
import { resolveKind } from './html/kind'

type Holder = { flyThrough?: FlyThrough; unknownFlyThrough?: Record<string, unknown> }

/** the reader: a deck's, a video's and a website's pages' fly-throughs cleaned; any other dropped */
export function sanitizeFlyThroughs(doc: ArtboardDocument): void {
  const kind = resolveKind(doc)
  const clean = (holder: Holder, keep: boolean, of: ArtboardDocument | Page) => {
    delete holder.unknownFlyThrough
    if (holder.flyThrough === undefined) return
    if (keep && isUnknownFlyThrough(holder.flyThrough)) {
      holder.unknownFlyThrough = structuredClone(holder.flyThrough)
      delete holder.flyThrough
      return
    }
    const flyThrough = keep ? sanitizeFlyThrough(holder.flyThrough, flyThroughStopIds(of)) : null
    if (flyThrough) holder.flyThrough = flyThrough
    else delete holder.flyThrough
  }
  clean(doc, docHoldsFlyThrough(doc), doc)
  for (const page of doc.pages) clean(page, kind === 'site', page)
  for (const master of doc.masters ?? []) clean(master.page, false, master.page)
}

/** a fly-through without the entries and items of stops that are gone; unknown items back in `items` */
const pruned = (flyThrough: FlyThrough, holder: ArtboardDocument | Page): FlyThrough => {
  const copy = structuredClone(flyThrough)
  pruneFlyThrough(copy, flyThroughStopIds(holder))
  if (copy.kind === 'strip' && copy.unknownItems) {
    const stops = new Set(flyThroughStopIds(holder).map((s) => s.id))
    const kept = copy.unknownItems.filter((item) => stops.has(item.stop as string))
    copy.items = [...(copy.items ?? []), ...(kept as never[])]
    delete copy.unknownItems
  }
  return copy
}

/** what a holder writes as `fly-through`: its own, pruned, or the unknown one as it was read */
const written = (holder: Holder, of: ArtboardDocument | Page) =>
  holder.flyThrough ? pruned(holder.flyThrough, of) : holder.unknownFlyThrough

/** the writer: the deck's fly-through and the pages with a fly-through, pruned; nothing without a fly-through */
export function prunedFlyThroughs(doc: ArtboardDocument): Partial<ArtboardDocument> {
  const out: Record<string, unknown> = {}
  const flyThrough = written(doc, doc)
  if (flyThrough) out.flyThrough = flyThrough
  if (doc.pages.some((p) => p.flyThrough || p.unknownFlyThrough))
    out.pages = doc.pages.map(({ unknownFlyThrough: _u, ...p }) => {
      const own = written({ ...p, unknownFlyThrough: _u }, p)
      return own ? { ...p, flyThrough: own } : p
    })
  return out as Partial<ArtboardDocument>
}
