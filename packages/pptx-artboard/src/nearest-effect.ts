// SPDX-License-Identifier: Apache-2.0
// PowerPoint presets GladOffice plays, and writes, as another effect (docs/spec/pptx-mapping.md,
// Animations): a module of its own, so a save does not load the import.
import type { AnimationEffect } from '@gladoffice/artboard/model'
import type { SlideAnimation } from '@gladoffice/pptx-engine'

const NEAREST: Partial<Record<SlideAnimation['effect'], AnimationEffect>> = {
  splitIn: 'fade',
  bounce: 'fade',
  flipIn: 'fade',
  fade: 'fade',
  zoom: 'zoom',
  pulse: 'pulse',
  fadeOut: 'fade-out',
  zoomOut: 'zoom-out',
}

/**
 * The effect a preset we do not have plays as, and is written as once its slide's timing is;
 * null for one we have. A preset the engine keeps verbatim has the nearest of its class.
 */
export function nearestEffect(a: SlideAnimation): AnimationEffect | null {
  const ours = !a.presetXml && !['splitIn', 'bounce', 'flipIn'].includes(a.effect)
  return ours ? null : (NEAREST[a.effect] ?? null)
}
