// SPDX-License-Identifier: Apache-2.0
// Slide steps ⇄ PowerPoint's show actions (docs/spec/pptx-mapping.md, Hyperlinks).
import { SHOW_STEPS, type SlideStep } from '@gladoffice/artboard/model'
import type { NamedAction } from '@gladoffice/pptx-engine'

export const SHOW_ACTIONS: Record<SlideStep, NamedAction> = {
  first: 'firstslide',
  last: 'lastslide',
  next: 'nextslide',
  previous: 'previousslide',
  'last-viewed': 'lastslideviewed',
  end: 'endshow',
}

export const stepOfAction = (action: string) => SHOW_STEPS.find((s) => SHOW_ACTIONS[s] === action)
