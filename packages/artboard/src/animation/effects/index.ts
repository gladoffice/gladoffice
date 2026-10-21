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
// batch 1, part 1 (docs/spec/motion.md, 9.7)
import { cutoutDrop } from './cutout-drop'
import { depthParallax } from './depth-parallax'
import { drawOn } from './draw-on'
import { drop } from './drop'
import { float } from './float'
import { heartbeat } from './heartbeat'
import { highlighter } from './highlighter'
import { hoverFill, hoverLift, hoverUnderline, hoverZoom } from './hover'
import { lineBoil } from './line-boil'
import { parallaxPush } from './parallax-push'
import { pullOut, pushIn } from './push'
import { rise } from './rise'
import { rotateLoop } from './rotate-loop'
import { routeDraw } from './route-draw'
import { scaleIn } from './scale-in'
import { sheen } from './sheen'
import { squashPop } from './squash-pop'
import { stamp } from './stamp'
import { stopMotion } from './stop-motion'
import { tape } from './tape'
import { underlineDraw } from './underline-draw'
// the humour families (docs/spec/motion.md, 3.12 and 9.8)
import { annotate } from './annotate'
import { blink } from './blink'
import { captionSlam } from './caption-slam'
import { chatPop } from './chat-pop'
import { crashZoom } from './crash-zoom'
import { cursorTrail } from './cursor-trail'
import { danmaku } from './danmaku'
import { deepFry } from './deep-fry'
import { fireworks } from './fireworks'
import { glitter } from './glitter'
import { hourglass } from './hourglass'
import { popupSlam } from './popup-slam'
import { rainbowCycle } from './rainbow-cycle'
import { stuckProgress } from './stuck-progress'
import { tierDrop } from './tier-drop'
import { windowDrag } from './window-drag'
import { wordartBounce } from './wordart-bounce'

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
  // batch 1, part 1 (docs/spec/motion.md, 9.7)
  rise,
  scaleIn,
  drop,
  squashPop,
  stopMotion,
  stamp,
  tape,
  cutoutDrop,
  drawOn,
  lineBoil,
  underlineDraw,
  highlighter,
  routeDraw,
  float,
  rotateLoop,
  heartbeat,
  sheen,
  hoverLift,
  hoverZoom,
  hoverFill,
  hoverUnderline,
  pushIn,
  pullOut,
  depthParallax,
  parallaxPush,
  // the humour families
  windowDrag,
  popupSlam,
  wordartBounce,
  captionSlam,
  crashZoom,
  annotate,
  tierDrop,
  chatPop,
  danmaku,
  deepFry,
  blink,
  rainbowCycle,
  glitter,
  stuckProgress,
  hourglass,
  fireworks,
  cursorTrail,
]

export const EFFECTS: Readonly<Record<string, MotionEffect>> = Object.fromEntries(
  ALL.map((e) => [e.id, e]),
)

/** the effect of an id; an unknown one is an entrance without motion (the element appears) */
export const effectOf = (id: string): MotionEffect =>
  EFFECTS[id] ?? { ...fade, id, keyframes: () => [], pptx: null }
