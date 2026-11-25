// SPDX-License-Identifier: Apache-2.0
/**
 * The keyframes reference (docs/spec/video.md, 5, Keyframes reference): every field of the
 * `keyframes` effect's `params.kf`, its easings and the step's own params, built from the
 * effect's constants so the text names exactly what the parser keeps. The CLI and the MCP
 * server give it as `guide design keyframes`, the in-app agent as its guide topic `keyframes`.
 */
import { POLYGON_POINTS, ROUND_MAX } from '../template-rules/composite-rules.mjs'
import { EASING_IDS, SHAPED_EASINGS, STEPPED_FPS } from '../animation/easing'
import {
  KEYFRAME_CLIP_RANGES,
  KEYFRAME_LIMITS,
  KEYFRAME_PROPS,
  KEYFRAME_REST,
  KF_MAX_LENGTH,
  MAX_KEYFRAMES,
  type KeyframeProp,
} from '../animation/effects/keyframes'
import { COLOUR_FIELDS, MAX_STOPS } from '../animation/effects/keyframes-colour'
import { LINK_FIELDS, LINK_RATIO } from '../animation/effects/keyframes-link'

/** what each field means and an example keyframe naming it */
const FIELDS: Record<KeyframeProp, [string, string]> = {
  x: ['page px moved right (negative: left) from where the element is', '{"offset":0,"x":-400}'],
  y: ['page px moved down (negative: up)', '{"offset":0.5,"y":-60}'],
  scale: ['a factor on the size (1 its own, 0 a point)', '{"offset":0,"scale":0.8}'],
  rotate: ['a turn in degrees, clockwise (360 a full turn)', '{"offset":1,"rotate":-8}'],
  opacity: ['a factor on its opacity (0 unseen)', '{"offset":0,"opacity":0}'],
  blur: ['a blur, px', '{"offset":0,"blur":12}'],
  skewX: ['a shear along x, degrees', '{"offset":0.3,"skewX":-12}'],
  skewY: ['a shear along y, degrees', '{"offset":0.3,"skewY":6}'],
  rx: ['a 3-D turn about the x axis in perspective, degrees', '{"offset":0,"rx":70}'],
  ry: ['a 3-D turn about the y axis (a card flip at 180), degrees', '{"offset":1,"ry":180}'],
  perspective: [
    'the depth in px rx and ry turn in: small is strong (600 a card close to the eye), large nearly flat; nothing without rx or ry',
    '{"offset":0,"ry":-70,"perspective":700}',
  ],
  sx: ['a factor on the width alone (a squash)', '{"offset":0.9,"sx":1.15,"sy":0.85}'],
  sy: ['a factor on the height alone (a stretch)', '{"offset":0.2,"sx":0.9,"sy":1.1}'],
  brightness: ['its own grade, CSS brightness()', '{"offset":0,"brightness":2}'],
  saturate: ['its own grade, CSS saturate() (0 grey)', '{"offset":0,"saturate":0}'],
}

const stepped = (id: keyof typeof STEPPED_FPS) =>
  `a step's own easing, the whole step held at ${STEPPED_FPS[id]} fps; refused as a keyframe ease (it would play linear there): use steps(n)`

/** what each colour field paints and an example keyframe naming it (custom-motion-extras.md 12.9) */
const COLOURS: Record<keyof typeof COLOUR_FIELDS, [string, string]> = {
  fillColor: [
    "a shape's solid fill, or a text box's text colour (a run with its own colour keeps it)",
    '{"offset":1,"fillColor":"#ffb04a"}',
  ],
  strokeColor: [
    "a shape's solid outline, or a line's or connector's line and its end caps",
    '{"offset":1,"strokeColor":"#ffffff80"}',
  ],
  stopColors: [
    `the stops of a shape's gradient fill, one colour per stop in their order along it, exactly as many as it has (1-${MAX_STOPS})`,
    '{"offset":1,"stopColors":["#c9a227","#fff4c2","#c9a227"]}',
  ],
}

/** what each named easing is for */
const EASES: Record<(typeof EASING_IDS)[number], string> = {
  settle: 'fast, then a soft landing (the general arrival)',
  reveal: 'faster out of the start, longer settle (an entrance, a title)',
  glide: 'eases in and out (a move from one place to another, a camera push)',
  leave: 'accelerates away (an exit)',
  linear: 'constant speed (a drift, a crawl, a rotating wheel)',
  overshoot: 'passes the target and comes back (a pop, a badge)',
  ink: 'a sharp start that slows long (a stroke, a wipe)',
  classic: 'the kept effects’ curve',
  'spring-gentle': 'a damped spring, barely bounces',
  'spring-bouncy': 'a spring with a visible bounce',
  'spring-snappy': 'a quick, stiff spring',
  // a step's own easing only: refused as a keyframe ease (kf-step-ease.ts)
  'on-twos': stepped('on-twos'),
  'on-threes': stepped('on-threes'),
  flicker: 'an irregular flicker (a lamp, a glitch)',
}

const SHAPED_TEXT: Record<string, (r: [number, number][]) => string> = {
  spring: ([z, w]) =>
    `spring(z,w): a custom spring, damping z ${z![0]}-${z![1]} (under 1 bounces), frequency w ${w![0]}-${w![1]}; e.g. "spring(0.5,12)"`,
  back: ([s]) => `back(s): overshoots by s, ${s![0]}-${s![1]} (1.7 about 10 %); e.g. "back(1.7)"`,
  elastic: ([n]) => `elastic(n): n wobbles, ${n![0]}-${n![1]}; e.g. "elastic(3)"`,
}

const range = ([lo, hi]: readonly [number, number]) => `${lo} to ${hi}`

/** The `guide design keyframes` text. */
export function keyframesGuide(): string {
  const [ilo, ihi] = KEYFRAME_CLIP_RANGES.inset
  const [plo, phi] = POLYGON_POINTS
  return [
    'Keyframes reference: the effect "keyframes" (label Custom motion) of addAnimation and setAnimation. Its other fields (trigger, duration, delay, at, sound): guide animation.',
    '',
    `params.kf is JSON text (a string, not an array) of a list of 1-${MAX_KEYFRAMES} keyframes, at most ${KF_MAX_LENGTH} characters. A keyframe is {"offset", fields..., "ease"?}: offset 0-1 is its moment in the step's run (0 the start, 1 the end of duration ms). Write offsets in increasing order; equal offsets are a jump.`,
    'Example: addAnimation {"id":"title","effect":"keyframes","duration":900,"at":500,"params":{"kf":"[{\\"offset\\":0,\\"y\\":40,\\"opacity\\":0,\\"ease\\":\\"reveal\\"},{\\"offset\\":1,\\"y\\":0,\\"opacity\\":1}]"}} rises 40 px and fades in.',
    '',
    'Fields (meaning; range; at rest), each with an example keyframe:',
    ...KEYFRAME_PROPS.map((p) => {
      const [what, example] = FIELDS[p]
      return `- ${p}: ${what}; ${range(KEYFRAME_LIMITS[p])}; rest ${KEYFRAME_REST[p]}. ${example}`
    }),
    'A value outside its range is clamped. A field a keyframe leaves out is interpolated between the keyframes that name it; before the first keyframe naming it and after the last it runs from and to its rest at offsets 0 and 1. So name every field that moves at offset 0, and again at offset 1 to keep its end value: {"offset":0.4,"x":200} alone slides from x 0 at offset 0 and back to 0 at offset 1.',
    '',
    `Clips (one kind for the whole list; it replaces the element's clipShape; on a group the children move under it):`,
    `- inset [top, right, bottom, left]: % of the box cut away from each side, each ${ilo} to ${ihi}, rest [0,0,0,0]. A wipe from the left: [{"offset":0,"inset":[0,100,0,0]},{"offset":1,"inset":[0,0,0,0]}]`,
    `- round: the inset's corner radius, px 0 to ${ROUND_MAX}. {"offset":0,"inset":[10,10,10,10],"round":24}`,
    `- circle [r, cx, cy]: radius and centre, % of the box (r ${range(KEYFRAME_CLIP_RANGES.size)}, centre ${range(KEYFRAME_CLIP_RANGES.centre)}). An iris: [{"offset":0,"circle":[0,50,50]},{"offset":1,"circle":[75,50,50]}]`,
    `- ellipse [rx, ry, cx, cy]: % of the box, as circle. {"offset":0,"ellipse":[10,40,50,50]}`,
    `- polygon [x, y, ...]: ${plo}-${phi} points, % of the box; every polygon of the list has as many points. {"offset":0,"polygon":[50,0,100,100,0,100]}`,
    'circle, ellipse, polygon and round hold their nearest keyframe before the first and after the last (no rest).',
    '',
    'Colours, hex "#rgb", "#rrggbb" or "#rrggbbaa" (anything else is dropped):',
    ...(Object.keys(COLOUR_FIELDS) as (keyof typeof COLOUR_FIELDS)[]).map(
      (f) => `- ${f}: ${COLOURS[f][0]}. ${COLOURS[f][1]}`,
    ),
    'They mix in OKLab (even lightness, the hue kept) and, like the clip shapes, hold their nearest keyframe before the first and after the last (no rest): name the element\'s own colour at offset 0 to start from it. A toggle knob grey to amber in 0.2 s: duration 200, [{"offset":0,"fillColor":"#3a3f4c","ease":"glide"},{"offset":1,"fillColor":"#ffb04a"}] (glow: add an emphasis or a second step). Ignored: on pictures, groups, charts and other elements, a field the element has no such paint for (a picture or pattern fill, a gradient outline, fillColor on a gradient fill), a By Paragraph step and an additive step. The player, the preview, render --time, the MP4/WebM export and HyperFrames (not gradient stops) play them; Remotion leaves them out; still exports (PNG, PDF, PPTX) show the element\'s own colours.',
    '',
    'ease: eases the segment that starts at its keyframe, up to the next (as in CSS); absent: linear. An unknown ease is dropped. {"offset":0,"x":-300,"ease":"glide"}',
    ...EASING_IDS.map((id) => `- ${id}: ${EASES[id]}`),
    '- CSS: ease, ease-in, ease-out, ease-in-out, cubic-bezier(x1,y1,x2,y2) (x1 and x2 0-1), steps(n) or steps(n, start|end) (n held values).',
    ...Object.entries(SHAPED_EASINGS).map(([name, r]) => `- ${SHAPED_TEXT[name]!(r)}`),
    '',
    "The step's own params (beside kf in params):",
    '- origin "x y": the point turns and scales keep still, % of the box, each -1000 to 1000, default "50 50" (the centre). A lid on its hinge: {"origin":"0 100","kf":"[{\\"offset\\":0,\\"rotate\\":0},{\\"offset\\":1,\\"rotate\\":-70}]"}',
    '- A turn without origin is about the centre. To turn about a hinge at (px, py) from the centre in a step that also moves, add x = px - (px cos a - py sin a), y = py - (px sin a + py cos a) to each keyframe, one keyframe per 10-15° of turn; or put the element in a group centred on the hinge and turn the group.',
    '- add true: the step adds to the element\'s other steps: x, y and rotate add, scale multiplies, other fields are ignored. A handheld hold over the whole scene: {"add":true,"noise":6,"noiseTurn":0.6,"kf":"[{\\"offset\\":0}]"}',
    '- noise (px, 0-1000), noiseTurn (degrees, 0-180), noiseHz (0.05-10, default 0.7), seed (a whole number; default the element\'s): a smooth seeded drift on x, y and the turn, easing in and out over the first and last 10 % (at most 400 ms). {"noise":8,"noiseHz":0.5,"seed":3,"kf":"[{\\"offset\\":0}]"}',
    `- link: JSON text {"field":{"from":"elementId.field","ratio":r,"offset":o}}: during the step its field is the source element's own sampled field times ratio (default 1, ${LINK_RATIO[0]} to ${LINK_RATIO[1]}) plus offset (default 0), whatever its keyframes say for it; fields ${LINK_FIELDS.join(', ')} (bright is brightness). Gears meshing (B has half A's teeth, turns the other way, twice as fast): on B {"kf":"[{\\"offset\\":0}]","link":"{\\"rotate\\":{\\"from\\":\\"gearA.rotate\\",\\"ratio\\":-2}}"} with B's duration and start those of A's turn. Eyes that follow a card: {"x":{"from":"card.x","ratio":0.5,"offset":10}}. One level only: a source that is itself linked, the element itself or an id not on the page is ignored (validate names it). It reads the source's own steps, not its group's or the camera's; a linked turn is about the centre (origin does not move it), and in a click group it reads a source in the same click.`,
    'A curved route is the effect "path" instead: its path field is SVG path data (M, L, C, Z) in page px from where the element is; params.orient true turns the element along the path, params.facing the way the drawing points at rest (degrees, 0 right, -90 up). {"effect":"path","path":"M0 0 C200 -150 400 -150 600 0","params":{"orient":true,"facing":0}}',
    '',
    'Timing:',
    "- Before its step starts, the element shows the step's first frame (the values at offset 0; a field first named later is at rest there), and after the step it keeps the last frame, as CSS animation-fill-mode both. The player, the preview, render --time and the video export agree. So an element that must look untouched until the motion names its rest values at offset 0, and one that must be unseen until then names opacity 0 at offset 0.",
    "- Steps in sequence on one element: a later keyframes step that moves only fields an earlier step of the element moves waits at that step's frames until it starts. A later step that also moves a new field shows its first frame over the earlier step from the start (the op warns): move the new field in a step of its own or on a wrapper group.",
    '- In a video, outside its element time (setElementTime) the element is not drawn at all, whatever its steps.',
    "- at is ms on the scene's clock, from the scene's start, not from the element's time start: an element with time start 2000 and a step at 2500 moves 500 ms after it appears. Give at at or after the element's start; a step without at counts its delay from the element's start (or from the step before it).",
  ].join('\n')
}
