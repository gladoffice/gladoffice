// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
// The types of a compiled timeline (split from timeline.ts).
import type { AnimationEffect, ElementTime, PageCamera } from '../types'
import type { MotionKeyframe } from './frame'
import type { MotionKind, Piece, RuntimePlan } from './registry'
import type { Pin } from './scroll'

export interface Step {
  id: string
  /** `time`: a video's element shown only in its time (docs/spec/video.md, 1; timeSteps) */
  effect: AnimationEffect | PageCamera['move'] | 'parallax-push' | 'time'
  duration: number
  /** ms after the previous step of the same group starts (the first: after the group starts) */
  delay: number
  /** which of the element's effects (`effectsOf`) this is */
  index?: number
  /** a motion path's path data */
  path?: string
  /** a By Paragraph build: the paragraph this step plays (`data-para-index`) */
  paragraph?: number
  /** a By Paragraph build's second and later paragraphs */
  more?: true
  /** a count up: the number as written and the frames shown in its place (countup.ts) */
  count?: { number: string; frames: string[]; over?: 'page' }
  /** scrubbed motion over the live page's scroll range */
  over?: 'page'
  /** what the effect does (registry.ts) */
  kind?: MotionKind
  /** keyframes relative to the target at rest, with explicit ends (frame.ts) */
  kf?: MotionKeyframe[]
  /** the CSS easing of each keyframe segment */
  ease?: string
  /** a stroke's length in page px, when the node's own length is in other units (StepPart.len) */
  len?: number
  /** the CSS easing of the whole run (motion paths) */
  curve?: string
  /** the target's own opacity: opacity keyframes are a factor on it */
  base?: number
  /** its end state stays once played (motion paths, the camera, scroll parallax) */
  hold?: true
  /**
   * it only moves fields an earlier step of its element moves: it waits at that step's frames,
   * not at its own first frame (sequence.ts; custom-motion-extras.md 12.12)
   */
  fwd?: true
  /** its move adds to the other effects' (the camera, scroll parallax) */
  add?: true
  /**
   * colour keyframes (`fc`, `sc`, `gc`): the element's own colours, by which the renderers
   * find the nodes they paint (motion/custom-motion-extras.md, 12.9): `fill` the nodes whose
   * fill attribute it is (a text box: whose style's colour it is), `stroke` whose stroke
   * attribute it is (a line's caps: either), `stops` the stops of its gradient fill
   */
  paint?: { fill?: string; stroke?: string; stops?: number; text?: true; line?: true }
  /**
   * it plays under the element's other effects: the player makes it first, so an entrance
   * or emphasis replaces what they share while it runs (loops, the camera's clip; 9.26)
   */
  under?: true
  /**
   * a video element hidden outside its time (docs/spec/video.md, 1, `timeSteps`): the
   * player makes it after every other step, so it covers them all
   */
  win?: true
  /** under reduced motion (registry.ts MotionEffect.reduced) */
  rm?: 'fade' | 'final' | 'none'
  /** scroll: the band of the page (page px) whose passage through the viewport scrubs it */
  range?: { top: number; height: number }
  /**
   * scroll: the section the step's band or window is measured against, when the element is
   * placed outside it (a CSS-laid-out page reads its live box; flow-scroll.ts)
   */
  sec?: string
  /** a loop that stops: how many periods it plays (docs/spec/motion.md, 9.8) */
  reps?: number
  /** generated overlay parts with their keyframes (registry.ts Piece) */
  pieces?: Piece[]
  /** parts of the target the step moves too, with the step's timing (docs/spec/motion.md, 9.7) */
  parts?: StepPart[]
  // what the runtime pieces play (pieces.ts, docs/spec/motion.md, 9.9)
  seg?: RuntimePlan['seg']
  mask?: RuntimePlan['mask']
  ov?: RuntimePlan['ov']
  sty?: RuntimePlan['sty']
  origin?: string
  /** batch 4 (docs/spec/motion.md, 9.14): a shader background, an axis lens */
  gl?: RuntimePlan['gl']
  lens?: RuntimePlan['lens']
  /** Living Photo (docs/spec/living-photo.md, 3): the plan the living runtime draws */
  lp?: RuntimePlan['lp']
  /** batch 2 (docs/spec/motion.md, 9.10): a later part of an effect on a chart's parts */
  chartPart?: true
  // the scroll half of batch 3 (docs/spec/motion.md, 9.11; scroll.ts reads these)
  /** a window of the viewport's top, `[a, av, b, bv]`: from `a + av·vh` to `b + bv·vh` page px;
   * with `pin`, the slice `[from, av, to, 0]` of that pin's progress, starting `av`
   * viewports before `from` (a first slice: −1, from the section's arrival, 9.19) */
  w?: [number, number, number, number]
  /** the index in `Timeline.pins` of the pinned section the step follows */
  pin?: number
  /** sticks for this window of the viewport's top (page px) */
  stick?: [number, number]
  /** scroll-theme: the page's colour from the window's start, mixed in by scroll with `blend` */
  color?: string
  blend?: true
  /** the gallery effects (9.13): a child's part of an effect on its group */
  member?: true
  /** websites: the viewer drags its progress (slider-reveal) */
  drag?: true
  /** a press: the elements whose press plays it, its own among them (press.ts, 9.18) */
  on?: string[]
  /**
   * the key of the sound it plays when it starts (docs/spec/sound-effects.md, sound/sounds.ts
   * soundKey); a By Paragraph build's later paragraphs, a group's members and a chart's
   * parts carry it but never play it
   */
  sound?: string
  /**
   * a video's media step (docs/spec/video.md, 11): the clip plays from its offset at its
   * rate, without sound when muted (the export's frames read it; players: MediaBody)
   */
  clip?: { offset: number; rate: number; muted?: true }
}

/** a part of a step's target (registry.ts MotionEffect.parts) and its compiled keyframes */
export interface StepPart {
  part: string
  kf: MotionKeyframe[]
  ease: string
  curve?: string
  /**
   * a shape's stroke length in page px: its outline is drawn in a 0–100 box with a
   * non-scaling stroke, whose dashes are in px while the browser's getTotalLength is in
   * the box's units
   */
  len?: number
}

/**
 * What a page plays: when it appears (`auto`), on each click / next key (`clicks`), and the
 * groups that run on their own (docs/spec/motion.md, 1.9): the page camera (with the page,
 * never holding up its sequence), loops (after the automatic sequence), hover and scroll
 * steps (websites). The groups on their own are left out when empty.
 */
export interface Timeline {
  auto: Step[]
  clicks: Step[][]
  /** what clicks on an element (`on`) play, group by group (`TimelineContext.triggers`) */
  triggers?: { on: string; clicks: Step[][] }[]
  camera?: Step[]
  loops?: Step[]
  hover?: Step[]
  scroll?: Step[]
  /** the steps the scroll module plays (docs/spec/motion.md, 9.11) and the page's pins */
  scrub?: Step[]
  pins?: Pin[]
  /**
   * a video's timed elements (docs/spec/video.md, 1), by id: each is drawn only from
   * `start` (absent: 0) until `end` (absent: the scene's end), ms on the page's clock
   */
  times?: Record<string, ElementTime>
}

/** the page's size and the document's motion seed, which effects are computed from */
export interface TimelineContext {
  width: number
  height: number
  seed: string
  /**
   * a scene of a video document (docs/spec/video.md, 1): click steps play as automatic
   * steps, and timed elements show in their time with their automatic steps from its start
   */
  video?: boolean
  /**
   * the reader can tell which element is clicked (the show, the Animations pane): it gets
   * `Timeline.triggers`; for others what they hold is left out
   */
  triggers?: boolean
  /** the deck's theme colours, which PowerPoint's colour presets name */
  scheme?: Record<string, string>
}

export const DEFAULT_CONTEXT: TimelineContext = { width: 1920, height: 1080, seed: '' }
