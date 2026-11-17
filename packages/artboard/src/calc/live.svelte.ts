// SPDX-License-Identifier: Apache-2.0
// The values typed into number inputs during a show (docs/spec/editors/presentation.md,
// Interactive slides): one object per show, shared by every window that draws it.
import { isEditableTarget } from '@gladoffice/ui/editable-target'
import { getContext, setContext } from 'svelte'
import type { ArtboardDocument } from '../types'
import { calcModule, loadCalc } from './load'
import { hasResults, inputValues, type NumberInput, type ResultElement } from './model'

export class CalcLive {
  /** what was typed, by input name; a name not here shows its default */
  typed = $state<Record<string, string>>({})
  /** the evaluator has loaded (only for a document with a result) */
  ready = $state(false)

  /** `doc`: the show's document (names are per document) */
  constructor(readonly doc: () => ArtboardDocument) {
    if (!hasResults(doc())) return
    if (calcModule()) this.ready = true
    else void loadCalc().then(() => (this.ready = true))
  }

  /** what an input shows: the typed text, else its default */
  value(el: NumberInput): string {
    return Object.hasOwn(this.typed, el.fieldName) ? this.typed[el.fieldName]! : el.value
  }
  type(name: string, text: string) {
    this.typed[name] = text
  }
  /** what a result shows: its value over the typed values, the stored text until loaded */
  text(el: ResultElement): string {
    const calc = this.ready ? calcModule() : undefined
    return calc ? calc.calcText(el.calc, inputValues(this.doc(), this.typed)) : el.text
  }
}

const LIVE = Symbol('artboard-calc-live')
/** the show's slides take typing in number inputs and recalculate their results */
export const provideCalcLive = (live: CalcLive) => setContext(LIVE, live)
export const calcLive = (): CalcLive | undefined => getContext(LIVE)
/** the same, as a `mount` context (the audience window, tests) */
export const calcLiveContext = (live: CalcLive) => new Map([[LIVE, live]])

/**
 * A show key typed into an input (or another field) belongs to the field: the show's keys
 * skip it (true). Escape leaves the field instead of ending the show.
 */
export function fieldKey(e: KeyboardEvent): boolean {
  if (!isEditableTarget(e.target)) return false
  if (e.key === 'Escape') {
    ;(e.target as HTMLElement).blur?.()
    e.preventDefault()
  }
  // the editor's own shortcuts under the show never see it either
  e.stopPropagation()
  return true
}
