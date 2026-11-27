// SPDX-License-Identifier: Apache-2.0
// The continuous stage in the `.glad` file (docs/spec/slides-stage.md, 1, The file): a core
// field of a deck's or a video's document and of a website's pages, cleaned on reading,
// pruned on saving.
import type { ArtboardDocument, Page } from '../types'
import type { Stage } from '../types-stage'
import { docStaged, pruneStage } from '../stage/edit'
import { sanitizeStage, stageStopIds } from '../stage/sanitize'
import { resolveKind } from './html/kind'

/** the reader: a deck's, a video's and a website's pages' stages cleaned; any other dropped */
export function sanitizeStages(doc: ArtboardDocument): void {
  const kind = resolveKind(doc)
  const clean = (holder: { stage?: Stage }, keep: boolean, of: ArtboardDocument | Page) => {
    if (holder.stage === undefined) return
    const stage = keep ? sanitizeStage(holder.stage, stageStopIds(of)) : null
    if (stage) holder.stage = stage
    else delete holder.stage
  }
  clean(doc, docStaged(doc), doc)
  for (const page of doc.pages) clean(page, kind === 'site', page)
  for (const master of doc.masters ?? []) clean(master.page, false, master.page)
}

/** a stage without the entries and items of stops that are gone */
const pruned = (stage: Stage, holder: ArtboardDocument | Page): Stage => {
  const copy = structuredClone(stage)
  pruneStage(copy, stageStopIds(holder))
  return copy
}

/** the writer: the deck's stage and the pages with a stage, pruned; nothing without a stage */
export function prunedStages(doc: ArtboardDocument): Partial<ArtboardDocument> {
  const out: Partial<ArtboardDocument> = {}
  if (doc.stage) out.stage = pruned(doc.stage, doc)
  if (doc.pages.some((p) => p.stage))
    out.pages = doc.pages.map((p) => (p.stage ? { ...p, stage: pruned(p.stage, p) } : p))
  return out
}
