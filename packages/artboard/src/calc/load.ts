// SPDX-License-Identifier: Apache-2.0
/**
 * The evaluator loads on demand (docs/spec/editors/presentation.md, Interactive slides):
 * only for a document with a calculated result, or when one is inserted.
 */
import type { ArtboardDocument } from '../types'
import { hasResults } from './model'

type CalcModule = typeof import('./evaluate')

let loaded: CalcModule | undefined
let loading: Promise<CalcModule> | undefined

/** the evaluator, loading it once */
export function loadCalc(): Promise<CalcModule> {
  loading ??= import('./evaluate').then((m) => (loaded = m))
  // one that did not arrive is asked for again
  loading.catch(() => (loading = undefined))
  return loading
}

/** the evaluator if it has loaded, else undefined (the caller starts `loadCalc`) */
export const calcModule = (): CalcModule | undefined => loaded

/**
 * The document with its results' texts in step with the inputs' defaults (`syncResults`)
 * when the evaluator has loaded; otherwise the same document, the evaluator starts loading
 * and `later` runs once it has (the store then syncs without an undo step).
 */
export function keepResults(doc: ArtboardDocument, later: () => void): ArtboardDocument {
  if (!hasResults(doc)) return doc
  if (loaded) return loaded.syncResults(doc)
  void loadCalc().then(later)
  return doc
}
