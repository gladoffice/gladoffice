// SPDX-License-Identifier: Apache-2.0
// PowerPoint presets GladOffice plays, and writes, as another effect (docs/spec/pptx-mapping.md,
// Animations): a module of its own, so a save does not load the import.
import type { AnimationEffect } from '@gladoffice/artboard/model'
import { animClassOf, isMediaEffect, type SlideAnimation } from '@gladoffice/pptx-engine'

type Effect = SlideAnimation['effect']

/** the effects the import has one of its own for */
const OURS = new Set<Effect>([
  ...(['appear', 'fade', 'flyIn', 'zoom', 'wipe', 'wipeDown'] as const),
  ...(['pulse', 'spin', 'grow', 'teeter', 'shrink', 'motionPath'] as const),
  ...(['disappear', 'fadeOut', 'flyOut', 'wipeOut', 'zoomOut'] as const),
])

/** a preset the engine does not know is read as one of these, whose own ids these are */
const STAND_IN: Partial<Record<Effect, number>> = { fade: 10, pulse: 26, fadeOut: 10 }

/**
 * The effect a preset we do not have plays as, and is written as once its slide's timing is:
 * the nearest of its class. Null for one we have, and for one a click on an object starts
 * beside the slide's own, which keeps its XML.
 */
export function nearestEffect(a: SlideAnimation): AnimationEffect | null {
  if (a.triggerSpid != null || isMediaEffect(a.effect)) return null
  const id = STAND_IN[a.effect]
  if (OURS.has(a.effect) && (!a.preset || !id || a.preset.id === id)) return null
  if (a.effect === 'fadedZoom') return 'zoom'
  if (a.effect === 'fadedZoomOut') return 'zoom-out'
  const kind = animClassOf(a.effect)
  return kind === 'exit' ? 'fade-out' : kind === 'emphasis' ? 'pulse' : 'fade'
}
