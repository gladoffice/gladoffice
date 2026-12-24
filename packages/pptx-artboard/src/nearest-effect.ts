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

/** what the engine calls a preset it keeps verbatim, and PowerPoint's Zoom (its 53) */
const NEAREST: Partial<Record<Effect, AnimationEffect>> = {
  fade: 'fade',
  zoom: 'zoom',
  pulse: 'pulse',
  fadeOut: 'fade-out',
  zoomOut: 'zoom-out',
  fadedZoom: 'zoom',
  fadedZoomOut: 'zoom-out',
}

/**
 * The effect a preset we do not have plays as, and is written as once its slide's timing is:
 * the nearest of its class. Null for one we have, and for one a click on an object starts,
 * which does not play and keeps its XML.
 */
export function nearestEffect(a: SlideAnimation): AnimationEffect | null {
  if (a.triggerSpid != null || isMediaEffect(a.effect)) return null
  if (OURS.has(a.effect)) return a.presetXml ? (NEAREST[a.effect] ?? null) : null
  const kind = animClassOf(a.effect)
  const ofClass = kind === 'exit' ? 'fade-out' : kind === 'emphasis' ? 'pulse' : 'fade'
  return NEAREST[a.effect] ?? ofClass
}
