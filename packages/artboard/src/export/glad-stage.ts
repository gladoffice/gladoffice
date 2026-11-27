// SPDX-License-Identifier: Apache-2.0
// The continuous stage in the `.glad` file (docs/spec/slides-stage.md, 1, The file): a core
// field of a deck's or a video's document and of a website's pages, cleaned on reading,
// pruned on saving. A stage of a kind this version does not know is kept verbatim as
// `unknownStage` and written back as `stage`; a strip's items of an unknown role likewise
// (`unknownItems`).
import type { ArtboardDocument, Page } from '../types'
import type { Stage } from '../types-stage'
import { docStaged, pruneStage } from '../stage/edit'
import { isUnknownStage, sanitizeStage, stageStopIds } from '../stage/sanitize'
import { resolveKind } from './html/kind'

type Holder = { stage?: Stage; unknownStage?: Record<string, unknown> }

/** the reader: a deck's, a video's and a website's pages' stages cleaned; any other dropped */
export function sanitizeStages(doc: ArtboardDocument): void {
  const kind = resolveKind(doc)
  const clean = (holder: Holder, keep: boolean, of: ArtboardDocument | Page) => {
    delete holder.unknownStage
    if (holder.stage === undefined) return
    if (keep && isUnknownStage(holder.stage)) {
      holder.unknownStage = structuredClone(holder.stage)
      delete holder.stage
      return
    }
    const stage = keep ? sanitizeStage(holder.stage, stageStopIds(of)) : null
    if (stage) holder.stage = stage
    else delete holder.stage
  }
  clean(doc, docStaged(doc), doc)
  for (const page of doc.pages) clean(page, kind === 'site', page)
  for (const master of doc.masters ?? []) clean(master.page, false, master.page)
}

/** a stage without the entries and items of stops that are gone; unknown items back in `items` */
const pruned = (stage: Stage, holder: ArtboardDocument | Page): Stage => {
  const copy = structuredClone(stage)
  pruneStage(copy, stageStopIds(holder))
  if (copy.kind === 'strip' && copy.unknownItems) {
    const stops = new Set(stageStopIds(holder).map((s) => s.id))
    const kept = copy.unknownItems.filter((item) => stops.has(item.stop as string))
    copy.items = [...(copy.items ?? []), ...(kept as never[])]
    delete copy.unknownItems
  }
  return copy
}

/** what a holder writes as `stage`: its own, pruned, or the unknown one as it was read */
const written = (holder: Holder, of: ArtboardDocument | Page) =>
  holder.stage ? pruned(holder.stage, of) : holder.unknownStage

/** the writer: the deck's stage and the pages with a stage, pruned; nothing without a stage */
export function prunedStages(doc: ArtboardDocument): Partial<ArtboardDocument> {
  const out: Record<string, unknown> = {}
  const stage = written(doc, doc)
  if (stage) out.stage = stage
  if (doc.pages.some((p) => p.stage || p.unknownStage))
    out.pages = doc.pages.map(({ unknownStage: _u, ...p }) => {
      const own = written({ ...p, unknownStage: _u }, p)
      return own ? { ...p, stage: own } : p
    })
  return out as Partial<ArtboardDocument>
}
