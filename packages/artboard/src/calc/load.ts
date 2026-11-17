// SPDX-License-Identifier: Apache-2.0
/**
 * The evaluator loads on demand (docs/spec/editors/presentation.md, Interactive slides):
 * only for a document with a calculated result, or when one is inserted.
 */
type CalcModule = typeof import('./evaluate')

let loaded: CalcModule | undefined
let loading: Promise<CalcModule> | undefined

/** the evaluator, loading it once */
export function loadCalc(): Promise<CalcModule> {
  loading ??= import('./evaluate').then((m) => (loaded = m))
  return loading
}

/** the evaluator if it has loaded, else undefined (the caller starts `loadCalc`) */
export const calcModule = (): CalcModule | undefined => loaded
