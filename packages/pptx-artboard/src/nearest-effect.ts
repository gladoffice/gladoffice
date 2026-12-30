// SPDX-License-Identifier: Apache-2.0
// PowerPoint presets GladOffice plays, and writes, as another effect (docs/spec/pptx-mapping.md,
// Animations): a module of its own, so a save does not load the import.
import type { AnimationEffect } from '@gladoffice/artboard/model'
import { animClassOf, animIdsOf, isMediaEffect, type SlideAnimation } from '@gladoffice/pptx-engine'
import { presetOf, subtyped } from './anim-presets'

type Effect = SlideAnimation['effect']

/** the effects the import has one of its own for */
const OURS = new Set<Effect>([
  ...(['appear', 'fade', 'flyIn', 'zoom', 'wipe', 'wipeDown'] as const),
  ...(['pulse', 'spin', 'grow', 'teeter', 'shrink', 'motionPath'] as const),
  ...(['disappear', 'fadeOut', 'flyOut', 'wipeOut', 'zoomOut'] as const),
])

/** a preset the engine does not know is read as one of these, whose own ids these are */
const STAND_IN: Partial<Record<Effect, number>> = { fade: 10, pulse: 26, fadeOut: 10 }

/** one a click on an object starts beside the slide's own keeps its XML */
function isOurs(a: SlideAnimation): boolean {
  if (a.triggerSpid != null || isMediaEffect(a.effect)) return true
  const id = STAND_IN[a.effect]
  return OURS.has(a.effect) && (!a.preset || !id || a.preset.id === id)
}

/** an effect the import has none of its own for, as the preset table lists it */
export function listedPreset(a: SlideAnimation) {
  const ids = isOurs(a) ? undefined : animIdsOf(a)
  const preset = ids && presetOf(ids.cls, ids.id)
  return preset ? subtyped(preset, ids.sub) : undefined
}

/**
 * The effect a preset we do not have plays as, and is written as once its slide's timing is;
 * null for one we have. One the table does not list has the nearest of its class.
 */
export function nearestEffect(a: SlideAnimation): AnimationEffect | null {
  if (isOurs(a)) return null
  const listed = listedPreset(a)
  if (listed) return listed.exact ? null : listed.effect
  const kind = animClassOf(a.effect)
  return kind === 'exit' ? 'fade-out' : kind === 'emphasis' ? 'pulse' : 'fade'
}
