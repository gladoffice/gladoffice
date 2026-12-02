// SPDX-License-Identifier: Apache-2.0
// The motion checker's thresholds and finding shape (docs/spec/motion/checker.md, Thresholds):
// one table, so the spec, the checks and their tests read the same numbers.

/** every check the motion checker runs */
/** every motion check, as findings name it */
export const MOTION_CHECK_IDS = [
  'still',
  'end-hold',
  'crossfade',
  'slow-push',
  'read-time',
  'shot-length',
  'movers',
  'transition-kinds',
  'hard-cuts',
  'same-ground-grid-push',
  'camera-kinds',
  'camera-repeat',
  'entrance-variety',
  'easing-monotony',
  'exit-length',
  'overshoot',
  'text-led',
  'off-beat',
  'text-loop',
  'cutout-travel',
  'magnification',
  'heavy-fast',
  'text-stack',
  'no-actor',
  'no-turn',
  'end-still',
  'landing-only',
  'subject-size',
  'text-size',
  'safe-margin',
  'label-cover',
  'label-overlap',
  'jump',
] as const

export type MotionCheckId = (typeof MOTION_CHECK_IDS)[number]

export interface MotionFinding {
  check: MotionCheckId
  /** a fail blocks a video template (docs/spec/motion/checker.md, Wiring); a warning or note does not */
  level: 'fail' | 'warn' | 'info'
  /** the scene's page index */
  scene?: number
  /** ms on the scene's clock, and on the video's */
  at?: number
  time?: number
  ids?: string[]
  message: string
  fix?: string
}

export const MOTION_LIMITS = {
  /** frames a second the film is sampled at */
  fps: 30,
  /** a box corner moving slower than this (px a second: one px a frame at 30 fps) is still */
  stillSpeed: 30,
  /** an opacity changing slower than this (a second) is still */
  stillFade: 0.5,
  /** a blur changing slower than this (px a second) is still */
  stillBlur: 3,
  /** the longest still stretch, ms: fail over, warn over */
  stillFail: 1500,
  stillWarn: 1000,
  /** a marked breath (`breath <from>-<to>` in the scene's notes) is excused up to this, ms */
  breathMax: 3000,
  /** the end hold after the last arrival: fail under this share of the film's length, asked at least `endHoldFloor` and at most `endHoldCap` ms */
  endHoldShare: 0.1,
  endHoldFloor: 1000,
  endHoldCap: 2000,
  /** a text's read time: this, plus `readPerWord` for each word, ms; a one-word line `readWord` */
  readBase: 500,
  readPerWord: 300,
  readWord: 400,
  /** shot length, ms: warn over or under */
  shotLong: 6000,
  shotShort: 400,
  /** elements moving at once: warn over this share of the visible ones, for at least `moversFor` ms */
  moversShare: 1 / 3,
  moversFor: 150,
  /** … counted with at least this many on screen and this many moving */
  moversVisible: 4,
  moversMin: 3,
  /** kinds of transition across the seams: warn under or over */
  transitionKindsMin: 3,
  transitionKindsMax: 5,
  /** plain hard cuts: warn over this share of the seams */
  hardCutShare: 1 / 3,
  /** kinds of camera move across the film: warn under */
  cameraKindsMin: 4,
  /** the same camera move this many shots in a row: warn */
  cameraRepeat: 3,
  /** a uniform slow push: one move over at least this share of the scene … */
  pushSpan: 0.75,
  /** … that scales by at most this factor (either way) and travels at most this share of the width */
  pushScale: 1.25,
  pushTravel: 0.15,
  /** a move of an element besides the camera counts when it travels this share of the frame's diagonal or scales by this */
  ownMove: 0.05,
  ownScale: 0.1,
  /** … or, not a picture, draws, fills or grows for this long, ms */
  ownDraw: 600,
  /** the same entrance on more than this share of the texts: warn */
  entranceShare: 0.6,
  /** one easing and duration on more than this share of the steps: warn */
  easingShare: 0.7,
  /** text-led shots: warn over this share (the last shot, the end card, left out) */
  textLedShare: 0.3,
  /** cuts and hits further than this from a beat, ms (one frame at 30 fps): warn */
  beatTolerance: 1000 / 30,
  /** a cut-out moving against its own plate further than this, px: warn */
  plateSlip: 4,
  /** a cut-out travelling across another photo further than this share of the diagonal: warn */
  cutoutTravel: 0.03,
  /** … not while it is shown this much larger than its own size against the photo (a wipe or a dive) */
  cutoutGrown: 1.15,
  /** a photo shown larger than this times its fitted size: warn */
  zoomMax: 1.15,
  /** screen px per source px: warn over */
  pixelMax: 1.5,
  /** a heavy element covers this share of the frame (its box) … */
  heavyArea: 0.15,
  /** … and moves faster than this (frame widths a second) without blur: warn */
  heavySpeed: 1,
  /** blur that covers a fast move, px */
  motionBlur: 2,
  /** camera move kinds: a scale change of this, a travel of this share of the width, a turn of this (°) */
  camScale: 0.02,
  camTravel: 0.03,
  camTurn: 3,
  /** a dive scales by this; a whip moves this many frame widths a second */
  camDive: 1.5,
  camWhip: 1.5,
  /** a rack focus changes blur by this, px */
  camRack: 3,
  /** texts stacked as a slide's block: share of the film's time to warn over and to fail over; sizes this far apart */
  stackWarn: 0.2,
  stackFail: 0.4,
  stackRatio: 1.2,
  /** an actor travels this share of the diagonal or turns this far (°); warn under this share of shots */
  actorTravel: 0.1,
  actorTurn: 8,
  actorShare: 0.6,
  /** something turns this far (°) in at least this share of shots */
  turnMin: 3,
  turnShare: 0.4,
  /** the end hold stands still at most this long, ms, counting a change at a tenth of the still speeds */
  endStill: 1200,
  /** a travel move goes this share of the diagonal; a crossing this share of the frame; landings over this share note */
  travelMin: 0.05,
  crossShare: 0.3,
  landingShare: 0.9,
  /** framing at key moments: an element counts as shown at this opacity */
  keyVisible: 0.6,
  /** … and as the world, not a subject, when its box covers this share of the frame */
  worldCover: 0.85,
  /** the subject's height (or width) against the frame's: warn under */
  subjectMin: 1 / 3,
  /** text sizes at 1080p (scaled by the frame's short side): warn under */
  textTitle: 64,
  textCaption: 36,
  textLabel: 28,
  /** the safe margin, a share of the frame's width (sides) and height (top and bottom) */
  safeMargin: 0.05,
  /** a label covering more than this share of the element it labels: warn */
  labelCover: 0.25,
  /** a jump within one frame: a corner moving this share of the diagonal, a size changing by this factor, or opacity by this */
  jumpMove: 0.05,
  jumpScale: 1.2,
  jumpFade: 0.5,
  /** … that is more than this many times the change in the frame before and after */
  jumpSpike: 3,
  /** a fade from or to under this opacity is an appearance, not a jump */
  jumpSeen: 0.35,
  /** an element under this share of the diagonal (its box's) in either frame is not measured */
  jumpMinSize: 0.02,
  /** a place or size change counts only while opacity changes less than this in the frame */
  jumpSteady: 0.1,
} as const

/** transitions that cross-fade one scene into the next (the video export plays morph as a fade) */
export const CROSSFADES: ReadonlySet<string> = new Set(['fade', 'dissolve', 'morph'])

/** transitions whose move is blurred (a fast move under them needs no blur of its own) */
export const BLURRED_TRANSITIONS: ReadonlySet<string> = new Set(['whip-pan'])
