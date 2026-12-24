// SPDX-License-Identifier: Apache-2.0
// PowerPoint presets GladOffice plays, and writes, as another effect (docs/spec/pptx-mapping.md,
// Animations): a module of its own, so a save does not load the import.
import type { AnimationEffect } from '@gladoffice/artboard/model'
import { isMediaEffect, type SlideAnimation } from '@gladoffice/pptx-engine'
import { presetOf, subtyped } from './anim-presets'

const NEAREST: Partial<Record<SlideAnimation['effect'], AnimationEffect>> = {
  bounce: 'fade',
  flipIn: 'fade',
  fade: 'fade',
  zoom: 'zoom',
  pulse: 'pulse',
  fadeOut: 'fade-out',
  zoomOut: 'zoom-out',
}

/** a preset the engine keeps verbatim, as the preset table lists it */
export const listedPreset = (a: SlideAnimation) => {
  const preset =
    a.presetXml && a.preset && !isMediaEffect(a.effect) && presetOf(a.preset.cls, a.preset.id)
  return preset ? subtyped(preset, a.preset!.sub) : undefined
}

/**
 * The effect a preset we do not have plays as, and is written as once its slide's timing is;
 * null for one we have. One the table does not list has the nearest of its class.
 */
export function nearestEffect(a: SlideAnimation): AnimationEffect | null {
  const listed = listedPreset(a)
  if (listed) return listed.exact ? null : listed.effect
  const ours = !a.presetXml && !['bounce', 'flipIn'].includes(a.effect)
  return ours ? null : (NEAREST[a.effect] ?? null)
}
