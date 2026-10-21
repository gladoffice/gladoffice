// SPDX-License-Identifier: Apache-2.0
// The effect registry (docs/spec/motion.md, Adding an effect): every element effect by id.
import type { MotionEffect } from '../registry'
import { countUp } from './count-up'
import { disappear } from './disappear'
import { drift } from './drift'
import { fade } from './fade'
import { fadeOut } from './fade-out'
import { flyDown, flyLeft, flyRight, flyUp } from './fly'
import { flyOutDown, flyOutLeft, flyOutRight, flyOutUp } from './fly-out'
import { grow } from './grow'
import { pause, play, stop } from './media'
import { path } from './path'
import { pulse } from './pulse'
import { scrollParallax } from './scroll-parallax'
import { shrinkTurn } from './shrink-turn'
import { spin } from './spin'
import { teeter } from './teeter'
import { typewriter } from './typewriter'
import { wipe } from './wipe'
import { wipeOut } from './wipe-out'
import { zoom } from './zoom'
import { zoomOut } from './zoom-out'

const ALL: MotionEffect[] = [
  fade,
  flyLeft,
  flyRight,
  flyUp,
  flyDown,
  zoom,
  wipe,
  typewriter,
  countUp,
  play,
  pause,
  stop,
  pulse,
  spin,
  grow,
  teeter,
  disappear,
  fadeOut,
  flyOutDown,
  flyOutUp,
  flyOutLeft,
  flyOutRight,
  wipeOut,
  zoomOut,
  shrinkTurn,
  path,
  scrollParallax,
  drift,
]

export const EFFECTS: Readonly<Record<string, MotionEffect>> = Object.fromEntries(
  ALL.map((e) => [e.id, e]),
)

/** the effect of an id; an unknown one is an entrance without motion (the element appears) */
export const effectOf = (id: string): MotionEffect =>
  EFFECTS[id] ?? { ...fade, id, keyframes: () => [], pptx: null }
