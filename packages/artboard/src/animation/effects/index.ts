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
// masks and pictures, text and numbers, material reveals (docs/spec/motion.md, 9.9)
import { blinds } from './blinds'
import { barnDoor } from './barn-door'
import { wheel } from './wheel'
import { blockSlam } from './block-slam'
import { blueprintBuild } from './blueprint-build'
import { chalkWrite } from './chalk-write'
import { colourIn } from './colour-in'
import { decode } from './decode'
import { diagonalWipe } from './diagonal-wipe'
import { fanReveal } from './fan-reveal'
import { filmDevelop } from './film-develop'
import { flipBoard } from './flip-board'
import { focusIn } from './focus-in'
import { foldUp } from './fold-up'
import { glassFocus } from './glass-focus'
import { gridPush } from './grid-push'
import { gridSlide } from './grid-slide'
import { iris } from './iris'
import { kenBurns } from './ken-burns'
import { layerStack } from './layer-stack'
import { lightSweep } from './light-sweep'
import { brushReveal, hatchIn, inkBleed, inkRoll, scribbleIn } from './material'
import { neonOn } from './neon-on'
import { odometer } from './odometer'
import { partsReveal } from './parts-reveal'
import { plateRegister } from './plate-register'
import { polaroid } from './polaroid'
import { spotlight } from './spotlight'
import { textBlur } from './text-blur'
import { textPop } from './text-pop'
import { wordSwap } from './word-swap'
import { textStream } from './text-stream'
import { textRise } from './text-rise'
import { tornReveal } from './torn-reveal'
import { trackIn } from './track-in'
// batch 2: charts, orders, particles and ambient, morph (docs/spec/motion.md, 9.10)
import { barRace } from './bar-race'
import { breeze } from './breeze'
import { cardFlip } from './card-flip'
import { chartGrow } from './chart-grow'
import { chartFocus } from './chart-focus'
import { confetti } from './confetti'
import { fallLoop } from './fall-loop'
import { progressFill } from './progress-fill'
import { shapeMorph } from './shape-morph'
import { twinkle } from './twinkle'
// batch 3, the app and material half (docs/spec/motion.md, 9.12)
import { buildUp } from './build-up'
import { carve } from './carve'
import { drip } from './drip'
import { filmBurn } from './film-burn'
import { infiniteZoom } from './infinite-zoom'
import { meshDrift } from './mesh-drift'
import { tapPress } from './tap-press'
// batch 3, the scroll half (docs/spec/motion.md, 9.11)
import { fixedBackdrop } from './fixed-backdrop'
import { hScroll } from './h-scroll'
import { hoverTilt } from './hover-tilt'
import { marquee } from './marquee'
import { pinScrub } from './pin-scrub'
import { scrollFade } from './scroll-fade'
import { scrollScrub } from './scroll-scrub'
import { scrollTheme } from './scroll-theme'
import { scrollValue } from './scroll-value'
import { stickyStack } from './sticky-stack'
// the gallery effects (docs/spec/motion.md, 9.13)
import { deal } from './deal'
import { calloutDraw, explode } from './explode'
import { fireFlicker } from './fire-flicker'
import { inscribe } from './inscribe'
import { lampFlicker } from './lamp-flicker'
import { lettersConverge } from './letters-converge'
import { needleSweep } from './needle-sweep'
import { neonStrike } from './neon-strike'
import { pendulum } from './pendulum'
import { quake } from './quake'
import { radialStaggerEffect } from './radial-stagger'
import { rippleRing } from './ripple-ring'
import { rowBuild } from './row-build'
import { skewSettle } from './skew-settle'
import { sliderReveal } from './slider-reveal'
// batch 4: shader backgrounds, the turntable, variable axes (docs/spec/motion.md, 9.14)
import { axisLens, axisMorph, axisWave } from './axis'
import { shaderBg } from './shader-bg'
import { brushWrite } from './brush-write'
import { contourRise } from './contour-rise'
import { gateWeave } from './gate-weave'
import { neonHum } from './neon-hum'
import { rackFocus } from './rack-focus'
import { scan } from './scan'
import { livingPhoto } from './living-photo'
import { turntable3d } from './turntable-3d'
// the signature effects (docs/spec/motion.md, 9.17)
import { backlight } from './backlight'
import { crtOn } from './crt-on'
import { glitchIn } from './glitch-in'
import { isoBuild } from './iso-build'
import { keyBlock } from './key-block'
import { patternGrow } from './pattern-grow'
import { pixelResolve } from './pixel-resolve'
import { pullPrint } from './pull-print'
import { leadLight, paintFill } from './regions'
import { scrollUnroll } from './scroll-unroll'
import { dabIn, halftoneDevelop, sprayIn, tileFlip } from './signature-masks'
import { smearIn } from './smear-in'
import { stitch } from './stitch'
import { stomp } from './stomp'
import { cutUnfold, foldUnfold } from './unfold'
import { weave } from './weave'
// gaps the flagship designers found (docs/spec/motion.md, 9.20)
import { blurIn } from './blur-in'
import { glowUp } from './glow-up'
import { shake } from './shake'
import { wiggle } from './wiggle'
// the video line's custom motion (docs/spec/video.md, 5)
import { keyframes } from './keyframes'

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
  // masks and pictures, text and numbers, material reveals (docs/spec/motion.md, 9.9)
  iris,
  diagonalWipe,
  barnDoor,
  wheel,
  blinds,
  tornReveal,
  focusIn,
  colourIn,
  kenBurns,
  polaroid,
  filmDevelop,
  spotlight,
  lightSweep,
  textRise,
  textBlur,
  textPop,
  wordSwap,
  textStream,
  trackIn,
  odometer,
  flipBoard,
  decode,
  chalkWrite,
  neonOn,
  inkRoll,
  brushReveal,
  hatchIn,
  scribbleIn,
  inkBleed,
  plateRegister,
  layerStack,
  foldUp,
  gridSlide,
  gridPush,
  partsReveal,
  fanReveal,
  blueprintBuild,
  glassFocus,
  blockSlam,
  // batch 2: charts, orders, particles and ambient, morph (docs/spec/motion.md, 9.10)
  chartGrow,
  progressFill,
  barRace,
  chartFocus,
  cardFlip,
  confetti,
  fallLoop,
  twinkle,
  breeze,
  shapeMorph,
  // batch 3, the app and material half (docs/spec/motion.md, 9.12)
  tapPress,
  infiniteZoom,
  carve,
  drip,
  buildUp,
  meshDrift,
  filmBurn,
  // batch 3, the scroll half (docs/spec/motion.md, 9.11)
  scrollScrub,
  pinScrub,
  stickyStack,
  hScroll,
  fixedBackdrop,
  scrollTheme,
  scrollFade,
  scrollValue,
  marquee,
  hoverTilt,
  // the gallery effects (docs/spec/motion.md, 9.13)
  radialStaggerEffect,
  rippleRing,
  quake,
  needleSweep,
  neonStrike,
  skewSettle,
  deal,
  explode,
  calloutDraw,
  inscribe,
  pendulum,
  fireFlicker,
  lampFlicker,
  lettersConverge,
  sliderReveal,
  rowBuild,
  // batch 4: shader backgrounds, the turntable, variable axes (docs/spec/motion.md, 9.14)
  shaderBg,
  livingPhoto,
  turntable3d,
  axisMorph,
  axisLens,
  axisWave,
  // the signature effects (docs/spec/motion.md, 9.17)
  stitch,
  weave,
  pullPrint,
  cutUnfold,
  foldUnfold,
  tileFlip,
  leadLight,
  patternGrow,
  backlight,
  halftoneDevelop,
  dabIn,
  sprayIn,
  pixelResolve,
  paintFill,
  keyBlock,
  isoBuild,
  glitchIn,
  crtOn,
  smearIn,
  stomp,
  scrollUnroll,
  // gaps the flagship designers found (docs/spec/motion.md, 9.20)
  blurIn,
  wiggle,
  shake,
  glowUp,
  // the families' last effects (docs/spec/motion.md, 9.38)
  scan,
  brushWrite,
  contourRise,
  gateWeave,
  neonHum,
  rackFocus,
  keyframes,
]

export const EFFECTS: Readonly<Record<string, MotionEffect>> = Object.fromEntries(
  ALL.map((e) => [e.id, e]),
)

/** the effect of an id; an unknown one is an entrance without motion (the element appears) */
export const effectOf = (id: string): MotionEffect =>
  EFFECTS[id] ?? { ...fade, id, keyframes: () => [], pptx: null }
