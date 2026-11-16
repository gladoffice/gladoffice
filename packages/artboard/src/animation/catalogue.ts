// SPDX-License-Identifier: Apache-2.0
/**
 * The Animate panel's catalogue (docs/spec/editors.md, Animate panel): every effect, camera
 * move and transition of the motion engine with its group, its English label and
 * description (keys of the artboard dictionary, i18n/en.ts), the sample its preview plays
 * on and the parameters the panel shows. Defaults stay in the registry
 * (effects/index.ts, effects/transitions.ts); which categories and triggers an effect
 * suits follows its registry kind unless a row says otherwise.
 *
 * Adding an effect: one row here, its English keys in i18n/en.ts and English placeholders
 * in i18n/locales/*.ts (catalogue.test.ts fails while a registered id has no row).
 */
import type { ArtboardDocument, ElementAnimation, ElementType } from '../types'
import { EFFECTS } from './effects/index'
import { KITSCH_TRANSITIONS, TRANSITIONS } from './effects/transitions'
import type { MotionKind } from './registry'

/** where the picker lists an entry */
export type MotionGroup =
  | 'entrance'
  | 'text'
  | 'emphasis'
  | 'exit'
  | 'loop'
  | 'material'
  | 'data'
  | 'humour'
  | 'web'
  | 'path'
  | 'media'
  | 'camera'
  | 'transition'

/** what a document is for, as far as motion goes */
export type MotionCategory = 'presentation' | 'website' | 'app' | 'video' | 'design' | 'print'

export type Trigger = ElementAnimation['trigger']

/** the sample page the picker's preview plays an entry on */
export type PreviewSample =
  | 'shape'
  | 'text'
  | 'number'
  | 'lines'
  | 'stroke'
  | 'bar'
  | 'chart'
  /** no preview: it needs a scrolling viewport (Present shows it) */
  | 'none'

/** one choice of a `choice` parameter: its value and English label */
export interface ParamOption {
  value: string
  label: string
}

/** a parameter the panel shows, with its control and English label */
export type ParamSpec = { key: string; label: string } & (
  | {
      control: 'range'
      min: number
      max: number
      step: number
      /** shown after the number */
      unit?: 'px' | 'ms' | 's' | '%' | '°' | 'em' | '×' | 'Hz' | 'px/s'
      /** the value times this is what the control shows (0.6 → 60 %) */
      scale?: number
    }
  | { control: 'choice'; options: readonly ParamOption[] }
  | { control: 'toggle' }
  | { control: 'color' }
  | {
      control: 'text'
      placeholder?: string
      /** at most this many characters */
      max?: number
    }
)

export interface CatalogueRow {
  id: string
  group: MotionGroup
  /** English label: a key of i18n/en.ts */
  label: string
  /** English one-line description: a key of i18n/en.ts */
  description: string
  preview?: PreviewSample
  /** element types it applies to; absent: any */
  only?: readonly ElementType[]
  params?: readonly ParamSpec[]
  /** overrides of what the registry kind suits */
  categories?: readonly MotionCategory[]
  triggers?: readonly Trigger[]
}

// ── parameter vocabulary

const SIDES_FROM: readonly ParamOption[] = [
  { value: 'left', label: 'From left' },
  { value: 'right', label: 'From right' },
  { value: 'top', label: 'From top' },
  { value: 'bottom', label: 'From bottom' },
]
const CAMERA_WAYS: readonly ParamOption[] = [
  { value: 'right', label: 'Right' },
  { value: 'left', label: 'Left' },
  { value: 'up', label: 'Up' },
  { value: 'down', label: 'Down' },
]
const LINE_STYLES: readonly ParamOption[] = [
  { value: 'straight', label: 'Straight' },
  { value: 'double', label: 'Double' },
  { value: 'hand', label: 'Hand-drawn' },
  { value: 'stitch', label: 'Stitched' },
  { value: 'chalk', label: 'Chalk' },
]

/** a named point of a group's bounds (orders.ts Origin) */
const ORIGIN_POINTS: readonly ParamOption[] = [
  { value: 'centre', label: 'Center' },
  { value: 'start', label: 'Reading start' },
  { value: 'end', label: 'Reading end' },
  { value: 'top-left', label: 'Top left' },
  { value: 'top-right', label: 'Top right' },
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-right', label: 'Bottom right' },
  { value: 'top', label: 'Top' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
]

const from = (key = 'from'): ParamSpec => ({
  key,
  label: 'Direction',
  control: 'choice',
  options: SIDES_FROM,
})
const range = (
  key: string,
  label: string,
  min: number,
  max: number,
  step: number,
  unit?: Extract<ParamSpec, { control: 'range' }>['unit'],
  scale?: number,
): ParamSpec => ({
  key,
  label,
  control: 'range',
  min,
  max,
  step,
  ...(unit ? { unit } : {}),
  ...(scale ? { scale } : {}),
})
/** a factor shown as a percentage */
const percent = (key: string, label: string, min: number, max: number, step = 0.01) =>
  range(key, label, min, max, step, '%', 100)
const color = (key: string, label = 'Color'): ParamSpec => ({ key, label, control: 'color' })
const toggle = (key: string, label: string): ParamSpec => ({ key, label, control: 'toggle' })
const choice = (key: string, label: string, options: readonly ParamOption[]): ParamSpec => ({
  key,
  label,
  control: 'choice',
  options,
})
/** a loop that stops after a while (ms; 0 never stops) */
const stop = range('stop', 'Stops after (0: never)', 0, 20000, 1000, 's', 0.001)
const angle = (key = 'angle', label = 'Angle', min = -60, max = 60) =>
  range(key, label, min, max, 1, '°')
const stagger = range('stagger', 'Stagger', 0, 300, 10, 'ms')
/**
 * the text parameters of text rise, focus and pop (docs/spec/motion.md, 9.35); the
 * stagger's default depends on the split, so the registry has none for it
 */
const TEXT_PARAMS: readonly ParamSpec[] = [
  range('stagger', 'Stagger', 0, 500, 2, 'ms'),
  range('distance', 'Distance', 0, 300, 5, '%'),
  range('blur', 'Blur', 0, 40, 1, 'px'),
]
const startSize = (min: number, max: number) => percent('from', 'Start size', min, max)
/** a point in the box, in % of its width and height */
const focus = [
  range('x', 'Center across', 0, 100, 1, '%'),
  range('y', 'Center down', 0, 100, 1, '%'),
]

const row = (
  id: string,
  group: MotionGroup,
  label: string,
  description: string,
  more: Partial<Omit<CatalogueRow, 'id' | 'group' | 'label' | 'description'>> = {},
): CatalogueRow => ({ id, group, label, description, ...more })

// ── element effects

export const EFFECT_ROWS: readonly CatalogueRow[] = [
  // entrance
  row('fade', 'entrance', 'Fade', 'Fades in.'),
  row('rise', 'entrance', 'Rise', 'Fades in while rising a short way: the calm default.', {
    params: [range('distance', 'Distance', 0, 120, 2, 'px')],
  }),
  row('fly-up', 'entrance', 'Fly up', 'Flies in from below the page.'),
  row('fly-down', 'entrance', 'Fly down', 'Flies in from above the page.'),
  row('fly-left', 'entrance', 'Fly in from left', 'Flies in from the left edge.'),
  row('fly-right', 'entrance', 'Fly in from right', 'Flies in from the right edge.'),
  row('zoom', 'entrance', 'Zoom', 'Grows into place while fading in.', {
    params: [startSize(0.1, 1)],
  }),
  row('scale-in', 'entrance', 'Scale in', 'Grows from slightly smaller with a gentle spring.', {
    params: [startSize(0.5, 1), range('rotate', 'Turn', -15, 15, 1, '°')],
  }),
  row('wipe', 'entrance', 'Wipe', 'Uncovered by a straight edge from one side.', {
    params: [from()],
  }),
  row('diagonal-wipe', 'entrance', 'Diagonal wipe', 'Uncovered by a slanted edge.', {
    params: [from(), angle('angle', 'Angle', 0, 60)],
  }),
  row('iris', 'entrance', 'Iris', 'A circle opens from a point.', { params: focus }),
  row('blinds', 'entrance', 'Blinds', 'Slats open to show it.', {
    params: [
      range('slats', 'Slats', 2, 24, 1),
      choice('axis', 'Slats run', [
        { value: 'horizontal', label: 'Horizontal' },
        { value: 'vertical', label: 'Vertical' },
      ]),
      stagger,
    ],
  }),
  row('drop', 'entrance', 'Drop', 'Falls into place and bounces, like a card landing.', {
    params: [
      choice('from', 'Direction', [
        { value: 'above', label: 'From above' },
        { value: 'edge', label: 'From the nearest edge' },
      ]),
      range('height', 'Height', 0, 200, 5, 'px'),
      range('rotate', 'Turn', 0, 15, 1, '°'),
    ],
  }),
  row('squash-pop', 'entrance', 'Squash pop', 'Pops up, squashing and stretching like a cartoon.', {
    params: [percent('k', 'Squash', 0, 0.3)],
  }),
  row('card-flip', 'entrance', 'Card flip', 'Turns over into view, like a card turned face up.', {
    params: [
      choice('axis', 'Turns around', [
        { value: 'y', label: 'Vertical axis' },
        { value: 'x', label: 'Horizontal axis' },
      ]),
      angle('from', 'Start angle', 30, 180),
    ],
  }),
  row('focus-in', 'entrance', 'Focus in', 'Comes into focus as the exposure settles.', {
    preview: 'shape',
    params: [range('blur', 'Blur', 0, 40, 1, 'px'), percent('brightness', 'Exposure', 1, 2, 0.05)],
  }),
  row('blur-in', 'entrance', 'Blur in', 'Comes into focus from blurred and slightly larger.', {
    params: [range('blur', 'Blur', 0, 16, 1, 'px'), startSize(1, 1.2)],
  }),
  row('colour-in', 'entrance', 'Color in', 'Turns from black and white to full color.', {
    params: [
      choice('from', 'Starts in', [
        { value: 'grayscale', label: 'Black and white' },
        { value: 'sepia', label: 'Sepia' },
      ]),
      choice('flood', 'Color comes in', [
        { value: 'none', label: 'Everywhere at once' },
        { value: 'left', label: 'From left' },
        { value: 'centre', label: 'From the center' },
      ]),
    ],
  }),
  row('torn-reveal', 'entrance', 'Torn paper', 'A torn paper edge rips across to show it.', {
    params: [from(), range('tooth', 'Tear size', 4, 40, 1, 'px')],
  }),
  row('polaroid', 'entrance', 'Instant photo', 'Drops in and develops like an instant photo.'),
  row('film-develop', 'entrance', 'Darkroom', 'Rises out of white paper, shadows first.'),
  row('spotlight', 'entrance', 'Spotlight', 'A soft pool of light opens on it.', {
    params: [...focus, range('feather', 'Softness', 0, 60, 1, '%')],
  }),
  row('light-sweep', 'entrance', 'Light sweep', 'A studio light flashes across it.', {
    params: [angle(), range('band', 'Band width', 5, 50, 1, '%')],
  }),
  row('shape-morph', 'entrance', 'Shape morph', 'Its outline morphs from another shape.', {
    only: ['shape'],
    preview: 'stroke',
    params: [
      choice('from', 'Starts as', [
        { value: 'circle', label: 'Circle' },
        { value: 'rect', label: 'Rectangle' },
        { value: 'triangle', label: 'Triangle' },
        { value: 'diamond', label: 'Diamond' },
        { value: 'hexagon', label: 'Hexagon' },
        { value: 'star-5', label: 'Star' },
        { value: 'heart', label: 'Heart' },
      ]),
    ],
  }),
  row('draw-on', 'entrance', 'Draw on', 'Its outline draws along its path, then it fills in.', {
    preview: 'stroke',
    params: [range('fill', 'Fill after', 0, 1000, 50, 'ms')],
  }),
  row('route-draw', 'entrance', 'Route', 'A line draws from its start with a dot riding the tip.', {
    preview: 'stroke',
    params: [
      choice('follower', 'Rider', [
        { value: 'dot', label: 'Dot' },
        { value: 'pin', label: 'Pin' },
        { value: 'none', label: 'None' },
      ]),
    ],
  }),

  // text
  row('typewriter', 'text', 'Typewriter', 'Types one letter at a time.', {
    preview: 'text',
    params: [toggle('caret', 'Caret')],
  }),
  row('text-rise', 'text', 'Text rise', 'Each line rises into view from behind a baseline.', {
    preview: 'lines',
    params: TEXT_PARAMS,
  }),
  row('text-blur', 'text', 'Text focus', 'Words come into focus one after another.', {
    preview: 'text',
    params: TEXT_PARAMS,
  }),
  row('text-pop', 'text', 'Text pop', 'Words pop up with a springy bounce.', {
    preview: 'text',
    params: [startSize(0.2, 1), ...TEXT_PARAMS],
  }),
  row(
    'word-swap',
    'text',
    'Word swap',
    'Shows other words in turn in its place, then its own text.',
    {
      preview: 'text',
      params: [
        {
          key: 'words',
          label: 'Words before the text, separated by a vertical bar',
          control: 'text',
          max: 200,
        },
        range('swap', 'Swap time', 100, 1000, 50, 'ms'),
        choice('split', 'Split', [
          { value: 'none', label: 'Whole word' },
          { value: 'grapheme', label: 'Letter by letter' },
        ]),
        range('stagger', 'Stagger', 0, 500, 2, 'ms'),
      ],
    },
  ),
  row('track-in', 'text', 'Tracking in', 'Letter spacing closes up while it fades in.', {
    preview: 'text',
    params: [range('from', 'Spacing', 0, 1, 0.05, 'em')],
  }),
  row('decode', 'text', 'Decode', 'Letters scramble, then lock in from the start.', {
    preview: 'text',
    params: [range('stagger', 'Stagger', 10, 120, 5, 'ms')],
  }),
  row('chalk-write', 'text', 'Chalk writing', 'Written letter by letter in chalk.', {
    preview: 'text',
    params: [range('speed', 'Time per letter', 10, 200, 5, 'ms')],
  }),
  row('neon-on', 'text', 'Neon sign', 'Flickers on like a neon tube, then glows.', {
    preview: 'text',
  }),
  row('highlighter', 'text', 'Highlighter', 'A marker stroke sweeps behind the words.', {
    preview: 'text',
    only: ['text'],
    params: [
      color('color'),
      percent('opacity', 'Opacity', 0.1, 1),
      angle('skew', 'Slant', -10, 10),
    ],
  }),
  row('underline-draw', 'text', 'Underline', 'A line draws under the text.', {
    preview: 'text',
    only: ['text'],
    params: [
      choice('style', 'Style', LINE_STYLES),
      range('width', 'Thickness', 0.02, 0.2, 0.01, 'em'),
    ],
  }),

  // charts and data
  row('count-up', 'data', 'Count up', 'The number counts up from zero.', {
    preview: 'number',
    only: ['text'],
  }),
  row('odometer', 'data', 'Odometer', 'Each digit rolls up to its value.', {
    preview: 'number',
    only: ['text'],
    params: [range('turns', 'Turns', 0, 5, 1)],
  }),
  row('flip-board', 'data', 'Flip board', 'Characters flip through like a departures board.', {
    preview: 'number',
    only: ['text'],
    params: [range('flip', 'Flip time', 30, 200, 10, 'ms')],
  }),
  row(
    'chart-grow',
    'data',
    'Chart grow',
    'Bars rise, lines draw and pies sweep, category by category.',
    {
      preview: 'chart',
      only: ['chart'],
      params: [stagger],
    },
  ),
  row('progress-fill', 'data', 'Progress fill', 'A bar fills along its length, a ring clockwise.', {
    preview: 'bar',
    params: [
      choice('shape', 'Shape', [
        { value: 'auto', label: 'Automatic' },
        { value: 'bar', label: 'Bar' },
        { value: 'ring', label: 'Ring' },
      ]),
      choice('from', 'Direction', [{ value: 'auto', label: 'Automatic' }, ...SIDES_FROM]),
    ],
  }),
  row(
    'bar-race',
    'data',
    'Bar race',
    'Bars race through earlier values, then settle on the chart.',
    {
      preview: 'chart',
      only: ['chart'],
      categories: ['video', 'presentation'],
      params: [
        { key: 'periods', label: 'Earlier values', control: 'text', placeholder: '1,2,3;2,3,4' },
        range('period', 'Time per period', 400, 3000, 100, 'ms'),
      ],
    },
  ),

  // emphasis
  row('pulse', 'emphasis', 'Pulse', 'Grows a little and back.'),
  // its keyframes come from an import or the AI; the panel shows its duration only
  row(
    'keyframes',
    'emphasis',
    'Custom motion',
    'Plays its own keyframes: moves, scales, turns and fades.',
  ),
  row('spin', 'emphasis', 'Spin', 'Turns around once.'),
  row('grow', 'emphasis', 'Grow/Shrink', 'Grows larger, then returns to its size.'),
  row('teeter', 'emphasis', 'Teeter', 'Rocks from side to side.'),
  row('wiggle', 'emphasis', 'Wiggle', 'Two quick turns either way, then still.', {
    params: [angle('angle', 'Angle', 1, 15)],
  }),
  row('sheen', 'emphasis', 'Sheen', 'A band of light sweeps across, as on gold or glass.', {
    params: [angle(), percent('band', 'Band width', 0.05, 0.4)],
  }),
  row('confetti', 'emphasis', 'Confetti', 'A burst of paper confetti falls from it.', {
    params: [
      range('count', 'Pieces', 10, 64, 1),
      range('origins', 'Bursts', 1, 2, 1),
      { key: 'colors', label: 'Colors', control: 'text', placeholder: '#ff5a5f, #ffd166' },
    ],
  }),

  // exit
  row('fade-out', 'exit', 'Fade', 'Fades out.'),
  row('disappear', 'exit', 'Disappear', 'Disappears at once.'),
  row('fly-out-down', 'exit', 'Fly out down', 'Flies out through the bottom.'),
  row('fly-out-up', 'exit', 'Fly out up', 'Flies out through the top.'),
  row('fly-out-left', 'exit', 'Fly out to left', 'Flies out to the left.'),
  row('fly-out-right', 'exit', 'Fly out to right', 'Flies out to the right.'),
  row('wipe-out', 'exit', 'Wipe', 'Covered by a straight edge from one side.', {
    // the side the edge starts from, like the wipe in's (motion.md 2.1)
    params: [from('to')],
  }),
  row('zoom-out', 'exit', 'Zoom', 'Shrinks away while fading out.'),
  row('shrink-turn', 'exit', 'Shrink & turn', 'Shrinks and turns as it leaves.'),

  // loops
  row('float', 'loop', 'Float', 'Drifts gently up and down.', {
    params: [range('amount', 'Distance', 1, 30, 1, 'px')],
  }),
  row('rotate-loop', 'loop', 'Slow turn', 'Turns slowly and keeps turning.', {
    params: [toggle('steps', 'Tick')],
  }),
  row('heartbeat', 'loop', 'Heartbeat', 'Beats twice, rests and beats again.'),
  row('line-boil', 'loop', 'Line boil', 'Outlines wobble like hand-drawn animation.', {
    preview: 'stroke',
    params: [
      range('amount', 'Wobble', 0.5, 5, 0.5, 'px'),
      range('fps', 'Drawings per second', 4, 24, 1),
      range('frames', 'Drawings', 2, 6, 1),
    ],
  }),
  row('ken-burns', 'loop', 'Ken Burns', 'Slowly pushes in and pans across an image.', {
    params: [percent('scale', 'Zoom', 1, 1.3), range('pan', 'Pan', 0, 10, 1, '%')],
  }),
  row('fall-loop', 'loop', 'Falling', 'Snow, petals, leaves or bubbles drift across it.', {
    params: [
      choice('kind', 'What falls', [
        { value: 'snow', label: 'Snow' },
        { value: 'petals', label: 'Petals' },
        { value: 'leaves', label: 'Leaves' },
        { value: 'bubbles', label: 'Bubbles' },
        { value: 'confetti', label: 'Confetti' },
        { value: 'stars', label: 'Stars' },
      ]),
      range('count', 'Count', 5, 64, 1),
      { key: 'colors', label: 'Colors', control: 'text', placeholder: '#ffffff, #f9c5d1' },
    ],
  }),
  row('twinkle', 'loop', 'Twinkle', 'Dims and shines again, like a star.', {
    params: [percent('amount', 'Amount', 0.1, 1)],
  }),
  row('breeze', 'loop', 'Breeze', 'Sways gently from where it hangs or grows.', {
    params: [
      range('angle', 'Sway', 0.5, 10, 0.5, '°'),
      choice('pivot', 'Sways from', [
        { value: 'top', label: 'The top' },
        { value: 'bottom', label: 'The bottom' },
      ]),
    ],
  }),

  // material and assembly
  row(
    'stop-motion',
    'material',
    'Stop motion',
    'Comes in at 12 frames a second with a slight jitter.',
    {
      params: [
        choice('of', 'Entrance', [
          { value: 'rise', label: 'Rise' },
          { value: 'fade', label: 'Fade' },
          { value: 'zoom', label: 'Zoom' },
          { value: 'drop', label: 'Drop' },
          { value: 'scale-in', label: 'Scale in' },
        ]),
        range('jitter', 'Jitter', 0, 5, 0.5, '°'),
      ],
    },
  ),
  row('stamp', 'material', 'Stamp', 'Comes down hard like a rubber stamp.', {
    params: [toggle('shake', 'Shake the page')],
  }),
  row('tape', 'material', 'Tape', 'Drops in, then strips of tape hold its corners.', {
    params: [color('color', 'Tape color')],
  }),
  row('cutout-drop', 'material', 'Paper cut-out', 'A paper cut-out flutters down onto the page.', {
    params: [range('flutter', 'Flutters', 0, 4, 1)],
  }),
  row(
    'ink-roll',
    'material',
    'Ink roll',
    'Inked by a roller like a woodcut: speckled, then solid.',
    {
      params: [from(), range('passes', 'Passes', 1, 3, 1)],
    },
  ),
  row('brush-reveal', 'material', 'Brush strokes', 'Painted in with a few broad brush strokes.', {
    params: [
      range('strokes', 'Strokes', 1, 6, 1),
      choice('edge', 'Brush', [
        { value: 'matte', label: 'Matte' },
        { value: 'impasto', label: 'Impasto' },
        { value: 'dry', label: 'Dry brush' },
      ]),
    ],
  }),
  row('hatch-in', 'material', 'Hatching', 'Pencil hatching builds up the tone.', {
    params: [
      angle('angle', 'Angle', 0, 90),
      range('layers', 'Layers', 1, 3, 1),
      range('line', 'Line width', 1, 10, 1, 'px'),
    ],
  }),
  row('scribble-in', 'material', 'Crayon', 'Colored in with a crayon scribble.', {
    params: [range('density', 'Density', 0.5, 3, 0.1)],
  }),
  row('ink-bleed', 'material', 'Ink bleed', 'Spreads like watercolor on wet paper.'),
  row(
    'plate-register',
    'material',
    'Print plates',
    'Color plates slide into register like a risograph.',
    { params: [range('distance', 'Offset (0: standard)', 0, 10, 0.5, '%')] },
  ),
  row('layer-stack', 'material', 'Paper layers', 'Settles onto the page like a layer of paper.'),
  row('fold-up', 'material', 'Pop-up', 'Stands up from its bottom edge like a pop-up book.'),
  row('grid-slide', 'material', 'Grid slide', 'Slides exactly one grid unit and stops.', {
    params: [
      choice('axis', 'Direction', [
        { value: 'x', label: 'Across' },
        { value: 'y', label: 'Down' },
      ]),
      range('units', 'Grid units', 1, 4, 1),
    ],
  }),
  row('grid-push', 'material', 'Grid columns', 'Its columns rise into place one after another.', {
    params: [range('columns', 'Columns', 2, 12, 1), stagger],
  }),
  row('parts-reveal', 'material', 'Parts', 'The parts of an image or group appear one by one.', {
    params: [
      choice('as', 'Each part', [
        { value: 'scale-in', label: 'Scale in' },
        { value: 'stamp', label: 'Stamp' },
      ]),
      stagger,
    ],
  }),
  row('fan-reveal', 'material', 'Fan', 'Opens like a fan from its center, in mirrored pairs.', {
    params: [range('pairs', 'Pairs', 1, 12, 1), stagger],
  }),
  row(
    'blueprint-build',
    'material',
    'Blueprint',
    'A grid and construction lines appear, then it fills in.',
  ),
  row('glass-focus', 'material', 'Frosted glass', 'Rises while its frosted blur grows.'),
  row('block-slam', 'material', 'Block slam', 'Slides in from the page edge and stops dead.'),

  // humour
  row(
    'window-drag',
    'humour',
    'Window drag',
    'Dragged into place in choppy steps, leaving a trail.',
    {
      params: [from(), toggle('trail', 'Trail')],
    },
  ),
  row('popup-slam', 'humour', 'Pop-up slam', 'Slams in like an error dialog and shakes.', {
    params: [range('shake', 'Shake', 0, 20, 1, 'px')],
  }),
  row(
    'wordart-bounce',
    'humour',
    'WordArt bounce',
    'Bounces in with a rainbow; as a loop, it waves.',
    {
      preview: 'text',
      triggers: ['auto', 'click', 'loop'],
      params: [percent('wave', 'Wave', 0, 0.3), stop],
    },
  ),
  row('caption-slam', 'humour', 'Caption slam', 'A meme caption slams down and the page shakes.', {
    preview: 'text',
    params: [startSize(1, 2), range('shake', 'Shake', 0, 30, 1, 'px')],
  }),
  row('shake', 'humour', 'Shake', 'Jolts four times, as on an impact.', {
    params: [range('amount', 'Amount', 2, 30, 1, 'px'), toggle('page', 'Shake the page')],
  }),
  row('glow-up', 'humour', 'Glow up', 'Brightens with a glow, a level at a time.', {
    params: [range('level', 'Level', 1, 4, 1)],
  }),
  row('crash-zoom', 'humour', 'Crash zoom', 'Punches in on a face, holds, then lets go.', {
    params: [
      range('to', 'Zoom', 1.2, 4, 0.1, '×'),
      range('hold', 'Hold', 0, 3000, 100, 'ms'),
      percent('fx', 'Center across', 0, 1),
      percent('fy', 'Center down', 0, 1),
    ],
  }),
  row('annotate', 'humour', 'Annotate', 'A red circle or arrow is drawn in one quick stroke.', {
    preview: 'stroke',
    params: [
      choice('shape', 'Mark', [
        { value: 'circle', label: 'Circle' },
        { value: 'arrow', label: 'Arrow' },
        { value: 'underline', label: 'Underline' },
        { value: 'cross', label: 'Cross' },
      ]),
      from(),
    ],
  }),
  row('tier-drop', 'humour', 'Tier drop', 'Drops into its row, squashes and settles.', {
    params: [toggle('wobble', 'Wobble')],
  }),
  row('chat-pop', 'humour', 'Chat bubble', 'Typing dots, then the bubble pops in.', {
    params: [
      range('typing', 'Typing', 0, 3000, 100, 'ms'),
      choice('side', 'Side', [
        { value: 'auto', label: 'Automatic' },
        { value: 'left', label: 'Left' },
        { value: 'right', label: 'Right' },
      ]),
      color('dots', 'Dots color'),
    ],
  }),
  row('danmaku', 'humour', 'Danmaku', 'Each paragraph flies across like a live comment.', {
    preview: 'lines',
    only: ['text'],
    params: [
      range('lanes', 'Lanes', 1, 12, 1),
      range('speed', 'Speed', 60, 600, 10, 'px/s'),
      range('density', 'Gap', 200, 2000, 100, 'ms'),
      stop,
    ],
  }),
  row('deep-fry', 'humour', 'Deep fry', 'Colors pulse and the image jitters.', {
    params: [
      range('pulse', 'Pulse', 0.5, 3, 0.5, 'Hz'),
      range('jitter', 'Jitter', 0, 8, 1, 'px'),
      stop,
    ],
  }),
  row('blink', 'humour', 'Blink', 'Blinks on and off, as on old web pages.', {
    params: [range('rate', 'Rate', 0.5, 3, 0.5, 'Hz'), stop],
  }),
  row('rainbow-cycle', 'humour', 'Rainbow', 'Cycles through the colors of the rainbow.', {
    params: [stop],
  }),
  row('glitter', 'humour', 'Glitter', 'Sparkles twinkle all over it.', {
    params: [range('count', 'Sparkles', 4, 40, 1), color('color'), stop],
  }),
  row(
    'stuck-progress',
    'humour',
    'Stuck progress',
    'A progress bar jumps to 99 %, waits, then fills.',
    {
      preview: 'bar',
      triggers: ['auto', 'click', 'loop'],
      params: [range('hold', 'Hold at 99 %', 0, 5000, 100, 'ms'), toggle('stuck', 'Stays stuck')],
    },
  ),
  row('hourglass', 'humour', 'Hourglass', 'Flips over every two seconds as the sand falls.', {
    params: [color('sand', 'Sand color'), stop],
  }),
  row('fireworks', 'humour', 'Fireworks', 'Fireworks burst over it in gold and red.', {
    params: [
      range('shells', 'Shells', 1, 4, 1),
      color('gold', 'First color'),
      color('red', 'Second color'),
    ],
  }),
  row('cursor-trail', 'humour', 'Cursor trail', 'Stars follow the pointer over it.', {
    categories: ['website'],
    params: [range('size', 'Size', 6, 40, 1, 'px'), color('color')],
  }),

  // websites and apps: scroll and hover
  row('scroll-parallax', 'web', 'Scroll parallax', 'Moves against the scroll by its depth.', {
    params: [percent('strength', 'Strength', 0, 1, 0.05)],
  }),
  row('hover-lift', 'web', 'Lift', 'Rises and casts a deeper shadow under the pointer.', {
    // at most 6 px, 0 the shadow alone (docs/spec/motion.md, 9.31)
    params: [range('distance', 'Distance', 0, 6, 1, 'px')],
  }),
  row('hover-zoom', 'web', 'Zoom in frame', 'The image grows a little inside its frame.'),
  row('hover-fill', 'web', 'Fill', 'Fills with color from the side the pointer comes in.', {
    params: [color('color', 'Fill color')],
  }),
  row('hover-underline', 'web', 'Underline', 'An underline draws under a link.', {
    preview: 'text',
    only: ['text'],
    params: [
      choice('style', 'Style', LINE_STYLES),
      range('width', 'Thickness', 0.02, 0.2, 0.01, 'em'),
    ],
  }),

  // batch 3, websites: scroll and hover (docs/spec/motion.md, 9.11, 9.12)
  row(
    'scroll-scrub',
    'web',
    'Scrub with scroll',
    'Plays an effect forwards and back as the page scrolls.',
    {
      preview: 'none',
      params: [
        choice('of', 'Effect', [
          { value: 'fade', label: 'Fade' },
          { value: 'rise', label: 'Rise' },
          { value: 'zoom', label: 'Zoom' },
          { value: 'scale-in', label: 'Scale in' },
          { value: 'wipe', label: 'Wipe' },
          { value: 'fly-up', label: 'Fly up' },
          { value: 'iris', label: 'Iris' },
          { value: 'draw-on', label: 'Draw on' },
          { value: 'path', label: 'Motion path' },
        ]),
        percent('from', 'Starts at', 0, 1, 0.05),
        percent('to', 'Ends at', 0, 1, 0.05),
        choice('over', 'Counts over', [
          { value: 'section', label: 'Its section' },
          { value: 'page', label: 'The whole page' },
        ]),
      ],
    },
  ),
  row(
    'pin-scrub',
    'web',
    'Pin while scrolling',
    'The section stays on screen while its parts play by scroll.',
    {
      preview: 'none',
      params: [range('length', 'Length (screens)', 0.5, 6, 0.5)],
    },
  ),
  row('sticky-stack', 'web', 'Sticky stack', 'Cards stick in turn as the next one slides over.', {
    preview: 'none',
    params: [
      range('gap', 'Gap', 0, 120, 4, 'px'),
      percent('scale', 'Covered size', 0.8, 1),
      percent('dim', 'Darken', 0, 0.3),
    ],
  }),
  row(
    'h-scroll',
    'web',
    'Scroll sideways',
    'A wide row slides sideways as the page scrolls down.',
    {
      preview: 'none',
    },
  ),
  row('fixed-backdrop', 'web', 'Fixed backdrop', 'Stays in place while the page scrolls over it.', {
    preview: 'none',
    params: [
      choice('span', 'Stays for', [
        { value: 'page', label: 'The whole page' },
        { value: 'section', label: 'Its section' },
      ]),
    ],
  }),
  row(
    'scroll-theme',
    'web',
    'Page color by section',
    'The page takes this color when the section scrolls in.',
    {
      preview: 'none',
      params: [color('color'), toggle('blend', 'Blend by scroll')],
    },
  ),
  row(
    'scroll-fade',
    'web',
    'Fade out on scroll',
    'Fades and shrinks as the page scrolls past it.',
    {
      preview: 'none',
      params: [
        percent('opacity', 'End opacity', 0, 1, 0.05),
        percent('scale', 'End size', 0.5, 1),
        range('y', 'Move', -200, 200, 5, 'px'),
        range('over', 'Over (screens)', 0.1, 2, 0.1),
      ],
    },
  ),
  row('scroll-value', 'web', 'Number by scroll', 'A number or time counts along with the scroll.', {
    preview: 'none',
    only: ['text'],
    params: [
      { key: 'from', label: 'Starts at', control: 'text', placeholder: '0' },
      choice('over', 'Counts over', [
        { value: 'section', label: 'Its section' },
        { value: 'page', label: 'The whole page' },
      ]),
    ],
  }),
  row('marquee', 'web', 'Marquee', 'A line of text or logos scrolls across without end.', {
    preview: 'text',
    params: [
      range('speed', 'Speed', 10, 300, 10, 'px/s'),
      choice('direction', 'Direction', [
        { value: 'left', label: 'Left' },
        { value: 'right', label: 'Right' },
      ]),
    ],
  }),
  row('hover-tilt', 'web', 'Tilt on hover', 'Tilts towards the pointer with a sheen.', {
    params: [angle('angle', 'Angle', 1, 15), toggle('sheen', 'Sheen')],
  }),
  row('tap-press', 'web', 'Press', 'Presses in a little when tapped or clicked.', {
    params: [percent('scale', 'Press to', 0.85, 1)],
  }),
  row(
    'axis-lens',
    'web',
    'Axis lens',
    'Letters near the pointer swell, like a lens over the text.',
    {
      preview: 'text',
      only: ['text'],
      triggers: ['hover', 'loop'],
      categories: ['website', 'app'],
      params: [
        { key: 'axes', label: 'Lens axes', control: 'text', placeholder: 'wght 900, wdth 125' },
        percent('radius', 'Lens size', 0.05, 0.4),
        range('lift', 'Lift', 0, 0.2, 0.01, 'em'),
        color('color'),
      ],
    },
  ),

  // batch 3, material; the gallery effects; batch 4 (docs/spec/motion.md, 9.12 to 9.14)
  row('carve', 'material', 'Carve', 'A raking light shows it carved in relief, then it settles.', {
    params: [angle('angle', 'Light angle', 10, 80), range('depth', 'Depth', 1, 10, 1)],
  }),
  row('drip', 'material', 'Drip', 'Flows down from the top with drips running ahead.', {
    params: [range('drips', 'Drips', 2, 20, 1), range('length', 'Drip length', 0, 50, 1, '%')],
  }),
  row(
    'build-up',
    'material',
    'Build up',
    'Rises out of its bottom edge, a group course by course.',
    {
      params: [stagger],
    },
  ),
  row('film-burn', 'material', 'Film burn', 'Burns in from overexposed under a warm light leak.'),
  row('radial-stagger', 'material', 'Radial stagger', 'A group pops in outwards from a point.', {
    params: [
      choice('origin', 'Starts from', ORIGIN_POINTS),
      range('rate', 'Delay per pixel', 0.1, 3, 0.05, 'ms'),
      range('jitter', 'Jitter', 0, 300, 10, 'ms'),
      choice('of', 'Each part', [
        { value: '', label: 'Pop' },
        { value: 'fade', label: 'Fade' },
        { value: 'rise', label: 'Rise' },
        { value: 'scale-in', label: 'Scale in' },
        { value: 'zoom', label: 'Zoom' },
        { value: 'wipe', label: 'Wipe' },
        { value: 'iris', label: 'Iris' },
      ]),
      choice('dir', 'Direction', [{ value: '', label: 'Automatic' }, ...SIDES_FROM]),
    ],
  }),
  row('deal', 'material', 'Deal', 'A group is dealt out from a stack, like cards.', {
    params: [
      choice('origin', 'Starts from', ORIGIN_POINTS),
      stagger,
      range('turn', 'Turn', 0, 10, 0.2, '°'),
    ],
  }),
  row(
    'explode',
    'material',
    'Explode',
    'The parts of a group spread out from the middle, then labels draw in.',
    {
      params: [
        percent('gather', 'Gathered', 0, 1, 0.05),
        range('lift', 'Lift', 0, 40, 1, 'px'),
        toggle('callouts', 'Callouts'),
      ],
    },
  ),
  row('callout-draw', 'material', 'Callout draw', 'Leader lines draw on and their labels fade in.'),
  row('inscribe', 'material', 'Inscribe', 'Stroke after stroke is drawn, as with a pen.', {
    preview: 'stroke',
    params: [
      range('rate', 'Delay per pixel', 0.1, 3, 0.05, 'ms'),
      percent('overlap', 'Overlap', 0, 0.9, 0.05),
      toggle('nib', 'Nib'),
      range('fill', 'Fill after', 0, 1000, 50, 'ms'),
    ],
  }),
  row('row-build', 'material', 'Row build', 'Appears row by row, as if woven.', {
    params: [range('row', 'Row height', 2, 40, 1, 'px'), from()],
  }),
  row('skew-settle', 'entrance', 'Skew settle', 'Slides in leaning, then kicks level.', {
    params: [
      choice('from', 'Direction', [
        { value: 'bottom', label: 'From bottom' },
        { value: 'left', label: 'From left' },
        { value: 'right', label: 'From right' },
      ]),
    ],
  }),
  row(
    'slider-reveal',
    'entrance',
    'Before and after',
    'A divider sweeps across to show the image after.',
    {
      params: [from(), range('at', 'Stops at', 0, 100, 1, '%'), color('color', 'Handle color')],
    },
  ),
  row('pendulum', 'entrance', 'Pendulum', 'Swings from its pivot and slowly comes to rest.', {
    triggers: ['auto', 'click', 'loop'],
    params: [
      range('angle', 'Swing', 2, 45, 1, '°'),
      range('period', 'Period', 400, 4000, 100, 'ms'),
      choice('pivot', 'Pivot', [
        { value: 'top', label: 'Top' },
        { value: 'bottom', label: 'Bottom' },
      ]),
      range('swing', 'Loop swing', 1, 20, 1, '°'),
      toggle('fade', 'Fade'),
    ],
  }),
  row('neon-strike', 'text', 'Neon strike', 'Each letter flickers on like a neon tube.', {
    preview: 'text',
    params: [toggle('dying', 'A dying letter'), range('glow', 'Glow', 0, 30, 1, 'px')],
  }),
  row(
    'letters-converge',
    'text',
    'Letters converge',
    'Letters close in on the middle while fading in.',
    {
      preview: 'text',
      params: [range('spread', 'Spread', 0, 0.5, 0.02, 'em'), stagger],
    },
  ),
  row(
    'axis-morph',
    'text',
    'Axis morph',
    'The font’s weight and width move to their own while it fades in.',
    {
      preview: 'text',
      only: ['text'],
      triggers: ['auto', 'click', 'loop'],
      params: [
        { key: 'from', label: 'Start axes', control: 'text', placeholder: 'wght 200, wdth 75' },
      ],
    },
  ),
  row('needle-sweep', 'data', 'Needle sweep', 'A gauge needle swings past its value and settles.', {
    triggers: ['auto', 'click', 'loop'],
    params: [
      angle('from', 'Start angle', -180, 180),
      choice('pivot', 'Pivot', [
        { value: 'bottom', label: 'Bottom' },
        { value: 'centre', label: 'Center' },
        { value: 'top', label: 'Top' },
        { value: 'left', label: 'Left' },
        { value: 'right', label: 'Right' },
      ]),
      percent('damping', 'Damping', 0.1, 0.9, 0.05),
      range('quiver', 'Quiver', 0, 3, 0.1, '°'),
    ],
  }),
  row('ripple-ring', 'emphasis', 'Ripple rings', 'Rings spread out from a point and fade.', {
    params: [
      range('rings', 'Rings', 1, 6, 1),
      range('gap', 'Gap', 40, 600, 20, 'ms'),
      range('line', 'Line width', 1, 8, 1, 'px'),
      ...focus,
    ],
  }),
  row('quake', 'emphasis', 'Quake', 'Buzzes, then sways like an earthquake, and settles.', {
    params: [
      range('amount', 'Amount', 2, 40, 1, 'px'),
      percent('lag', 'Sway delay', 0, 0.5, 0.05),
      toggle('page', 'Shake the page'),
    ],
  }),
  row('infinite-zoom', 'loop', 'Infinite zoom', 'Zooms into itself without end.', {
    triggers: ['loop', 'auto'],
    params: [
      range('ratio', 'Zoom per period', 1.5, 6, 0.5, '×'),
      range('fx', 'Center across', 0, 100, 1, '%'),
      range('fy', 'Center down', 0, 100, 1, '%'),
    ],
  }),
  row(
    'mesh-drift',
    'loop',
    'Mesh drift',
    'Colors breathe and drift slowly, like a gradient mesh.',
    {
      params: [percent('amount', 'Amount', 0, 0.3), range('hue', 'Hue swing', 0, 30, 1, '°')],
    },
  ),
  row('fire-flicker', 'loop', 'Fire flicker', 'Flickers and glows like firelight.', {
    params: [percent('amount', 'Amount', 0, 0.4), range('glow', 'Glow', 0, 30, 1, 'px')],
  }),
  row('lamp-flicker', 'loop', 'Lamp flicker', 'Wavers like a candle, now and then dipping.', {
    params: [percent('depth', 'Dip', 0, 1, 0.05)],
  }),
  row(
    'shader-bg',
    'loop',
    'Shader background',
    'A slow generated background: aurora, clouds, stars and more.',
    {
      only: ['shape'],
      params: [
        choice('preset', 'Look', [
          { value: 'aurora', label: 'Aurora' },
          { value: 'mesh-gradient', label: 'Mesh gradient' },
          { value: 'flow-field', label: 'Flow field' },
          { value: 'film-grain', label: 'Film grain' },
          { value: 'liquid-chrome', label: 'Liquid chrome' },
          { value: 'noise-clouds', label: 'Clouds' },
          { value: 'sunset-bands', label: 'Sunset bands' },
          { value: 'starfield', label: 'Starfield' },
          { value: 'caustics', label: 'Caustics' },
          { value: 'plasma-soft', label: 'Soft plasma' },
        ]),
        { key: 'colors', label: 'Colors', control: 'text', placeholder: '#0b1626, #5cf0a6' },
        range('speed', 'Speed', 0.25, 4, 0.25, '×'),
        percent('intensity', 'Intensity', 0, 1, 0.05),
        range('still', 'Still frame at', 0, 20000, 500, 'ms'),
      ],
    },
  ),
  row('turntable-3d', 'loop', 'Turntable', 'Turns to and fro in 3D with a glint of light.', {
    params: [
      angle('angle', 'Angle', 2, 45),
      angle('tilt', 'Tilt', 0, 15),
      toggle('glint', 'Glint'),
    ],
  }),

  // the signature effects (docs/spec/motion.md, 9.17)
  row('stitch', 'material', 'Stitch', 'Stitched in row by row, as cross-stitch or embroidery.', {
    params: [
      choice('kind', 'Stitch', [
        { value: 'cross', label: 'Cross stitch' },
        { value: 'running', label: 'Running stitch' },
        { value: 'satin', label: 'Satin stitch' },
      ]),
      range('cell', 'Stitch size', 1, 10, 0.5, '%'),
      from(),
    ],
  }),
  row('weave', 'material', 'Weave', 'The warp hangs down, then the weft fills it row by row.', {
    params: [range('warp', 'Warp threads', 4, 64, 1), range('weft', 'Weft rows', 4, 64, 1), from()],
  }),
  row('pull-print', 'material', 'Pull print', 'A sheet is laid on the block, then peeled away.', {
    params: [color('paper', 'Paper color')],
  }),
  row('cut-unfold', 'material', 'Cut unfold', 'A folded paper cut opens out along its fold.', {
    params: [
      choice('axis', 'Fold', [
        { value: 'vertical', label: 'Vertical fold' },
        { value: 'horizontal', label: 'Horizontal fold' },
      ]),
    ],
  }),
  row('fold-unfold', 'material', 'Fold unfold', 'Unfolds panel by panel, like a letter.', {
    params: [
      range('panels', 'Panels', 2, 4, 1),
      choice('axis', 'Fold', [
        { value: 'y', label: 'Side by side' },
        { value: 'x', label: 'Top to bottom' },
      ]),
    ],
  }),
  row('tile-flip', 'material', 'Tile flip', 'Tiles turn over one after another.', {
    params: [
      range('tiles', 'Tiles across', 2, 16, 1),
      choice('order', 'Order', [
        { value: 'diagonal', label: 'Diagonal' },
        { value: 'spiral', label: 'Spiral' },
        { value: 'rows', label: 'Row by row' },
        { value: 'random', label: 'Random' },
      ]),
    ],
  }),
  row('lead-light', 'material', 'Lead light', 'Stained glass: each pane lights up from behind.', {
    params: [range('panes', 'Panes', 2, 40, 1)],
  }),
  row(
    'paint-fill',
    'material',
    'Paint fill',
    'Line art first, then color fills it region by region.',
    {
      params: [
        percent('line', 'Line threshold', 0.1, 0.9, 0.05),
        range('regions', 'Regions', 2, 40, 1),
      ],
    },
  ),
  row(
    'pattern-grow',
    'material',
    'Pattern grow',
    'A pattern builds out from its center, ring by ring.',
    {
      params: [range('fold', 'Symmetry', 3, 16, 1), stagger],
    },
  ),
  row('backlight', 'material', 'Backlight', 'A screen lights up warm and silhouettes swing in.', {
    params: [
      choice('part', 'Part', [
        { value: 'auto', label: 'Auto' },
        { value: 'screen', label: 'Screen' },
        { value: 'figure', label: 'Silhouette' },
      ]),
    ],
  }),
  row('halftone-develop', 'material', 'Halftone', 'Appears dot by dot, as a printed halftone.', {
    params: [range('cell', 'Dot spacing', 4, 40, 1, 'px'), angle('angle', 'Screen angle', 0, 90)],
  }),
  row('dab-in', 'material', 'Dab in', 'Painted in with short dabs or dots.', {
    params: [
      choice('shape', 'Mark', [
        { value: 'dab', label: 'Dabs' },
        { value: 'dot', label: 'Dots' },
        { value: 'petal', label: 'Petals' },
      ]),
      range('size', 'Mark size', 1, 8, 0.5, '%'),
    ],
  }),
  row('spray-in', 'material', 'Spray in', 'Sprayed on, as with a spray can.', {
    params: [toggle('stencil', 'Stencil'), from()],
  }),
  row(
    'pixel-resolve',
    'material',
    'Pixel resolve',
    'Blocky pixels halve in size until the image is sharp.',
    {
      params: [range('from', 'Start block', 4, 128, 1, 'px'), range('steps', 'Steps', 2, 8, 1)],
    },
  ),
  row(
    'key-block',
    'material',
    'Key block',
    'The key lines print, then each color block in register.',
    {
      params: [range('blocks', 'Color blocks', 1, 5, 1)],
    },
  ),
  row('iso-build', 'material', 'Iso build', 'Blocks rise from the ground, back to front.', {
    params: [range('rise', 'Rise', 0, 120, 2, 'px'), stagger],
  }),
  row('scroll-unroll', 'material', 'Scroll unroll', 'Unrolls like a hand scroll behind its rod.', {
    params: [
      choice('axis', 'Scroll', [
        { value: 'x', label: 'Hand scroll' },
        { value: 'y', label: 'Hanging scroll' },
      ]),
      from(),
      color('rod', 'Rod color'),
    ],
  }),
  row('glitch-in', 'entrance', 'Glitch in', 'Split color slices jump, then lock in place.', {
    params: [range('slices', 'Slices', 2, 16, 1)],
  }),
  row(
    'crt-on',
    'entrance',
    'CRT on',
    'Switches on like an old screen: a line opens to the image.',
    {
      params: [range('scanlines', 'Scanlines', 0, 30, 1, '%')],
    },
  ),
  row('smear-in', 'entrance', 'Smear in', 'Flies in fast with a smear and a tiny overshoot.', {
    params: [from()],
  }),
  row('stomp', 'entrance', 'Stomp', 'Lands in three hard steps with a heavy shadow.'),

  // motion paths (the picker lists the preset paths) and media commands
  row('path', 'path', 'Motion path', 'Travels along a path and stays at its end.'),
  row('play', 'media', 'Play', 'Plays the clip.', { only: ['media'] }),
  row('pause', 'media', 'Pause', 'Pauses the clip.', { only: ['media'] }),
  row('stop', 'media', 'Stop', 'Stops the clip.', { only: ['media'] }),
]

// ── the page camera (docs/spec/motion.md, 5.1)

export const CAMERA_ROWS: readonly CatalogueRow[] = [
  row('drift', 'camera', 'Drift', 'The camera slides slowly; near and far layers part.', {
    params: [
      percent('amount', 'Amount', 0.002, 0.03, 0.001),
      choice('direction', 'Direction', CAMERA_WAYS),
    ],
  }),
  row('push-in', 'camera', 'Push in', 'The camera moves slowly towards the page.', {
    params: [percent('amount', 'Amount', 0.01, 0.06, 0.005)],
  }),
  row('pull-out', 'camera', 'Pull out', 'The camera starts close and pulls back.', {
    params: [percent('amount', 'Amount', 0.01, 0.06, 0.005)],
  }),
  row(
    'depth-parallax',
    'camera',
    '2.5D parallax',
    'Only the images move, cut-outs apart from their ground.',
    {
      params: [
        percent('amount', 'Amount', 0.002, 0.03, 0.001),
        choice('direction', 'Direction', CAMERA_WAYS),
      ],
    },
  ),
]

// ── page transitions

const tr = (id: string, label: string, description: string, more: Partial<CatalogueRow> = {}) =>
  row(id, 'transition', label, description, more)

export const TRANSITION_ROWS: readonly CatalogueRow[] = [
  tr('fade', 'Fade', 'The new page fades in.', {
    params: [
      choice('through', 'Through', [
        { value: 'none', label: 'None' },
        { value: 'black', label: 'Black' },
      ]),
    ],
  }),
  tr('push', 'Push', 'The new page pushes the old one off.', { params: [from()] }),
  tr('wipe', 'Wipe', 'A straight edge sweeps the new page in.', { params: [from()] }),
  tr('split', 'Split', 'The new page opens from the center outwards.'),
  tr('zoom', 'Zoom', 'The new page zooms in from slightly smaller.'),
  tr('circle', 'Circle', 'A growing circle shows the new page.'),
  tr('cover', 'Cover', 'The new page slides over the old one.', { params: [from()] }),
  tr('uncover', 'Uncover', 'The old page slides away to show the new one.', {
    params: [from()],
  }),
  tr('dissolve', 'Dissolve', 'The new page appears in coarse speckles.'),
  tr('random', 'Random', 'A different classic transition each time.'),
  tr('morph', 'Morph', 'What both pages share moves into its new place.'),
  tr(
    'parallax-push',
    'Parallax push',
    'A push in which near and far layers travel at their own speeds.',
  ),
  tr('zoom-through', 'Zoom through', 'Zooms into the old page to arrive at the new one.'),
  tr('page-curl', 'Page curl', 'The page curls away like paper.'),
  tr('curtains', 'Curtains', 'Theater curtains part to show the new page.'),
  tr('ripple', 'Ripple', 'A ring of ripples spreads from the center.'),
  tr('gallery', 'Gallery', 'Pages slide past like frames on a gallery wall.'),
  tr('conveyor', 'Conveyor', 'Pages ride past on a conveyor belt.'),
  tr('cube', 'Cube', 'The page turns like the face of a cube.'),
  tr('press', 'Press', 'The old page lifts off like a print pulled from the block.'),
  tr('pop-up-page', 'Pop-up page', 'The new page stands up like a pop-up book.'),
  tr('brush-wipe', 'Brush wipe', 'A broad brush stroke paints the new page across.'),
  tr('ink-wipe', 'Ink blot', 'An ink blot spreads to fill the screen.'),
  tr('torn-paper', 'Torn paper', 'The old page is torn away along a jagged line.'),
  tr(
    'plate-slide',
    'Print plates',
    'The new page slides in as color plates that lock into register.',
  ),
  tr('eraser-wipe', 'Eraser', 'An eraser sweeps across and leaves the new page.'),
  tr('grid-push', 'Grid columns', 'Columns of the new page rise into place one by one.'),
  tr('seam', 'Seam', 'A stitched seam opens to show the new page.'),
  tr('shutter', 'Shutter', 'A camera aperture opens on the new page.'),
  tr('pixel-dissolve', 'Pixels', 'The new page appears block by block.'),
  tr('scroll-roll', 'Scroll', 'The old page rolls up like a hand scroll.'),
  tr('whip-pan', 'Whip pan', 'A fast pan with motion blur.'),
  tr(
    'shared-axis',
    'Shared axis',
    'Slides and fades along one axis, as apps move between screens.',
    {
      params: [
        choice('axis', 'Axis', [
          { value: 'x', label: 'Horizontal' },
          { value: 'y', label: 'Vertical' },
          { value: 'z', label: 'Depth' },
        ]),
      ],
    },
  ),
  tr(
    'container-transform',
    'Container transform',
    'The new screen grows out of the card that was tapped.',
  ),
  tr('fade-through', 'Fade through', 'The old screen fades out, then the new one fades in.'),
  tr('film-burn', 'Film burn', 'A warm light leak burns through to the new page.'),
  tr('checkerboard', 'Checkerboard', 'A checkerboard of squares, as in the early 2000s.', {
    categories: ['presentation', 'video', 'design', 'app', 'website'],
  }),
  tr('blinds-tr', 'Blinds', 'Bars grow down like window blinds, as in the early 2000s.', {
    categories: ['presentation', 'video', 'design', 'app', 'website'],
  }),
  tr('newsflash', 'Newsflash', 'The new page spins in from the center like a breaking headline.', {
    categories: ['presentation', 'video', 'design', 'app', 'website'],
  }),
]

// ── groups and triggers

/** the order of groups in the picker */
export const GROUP_ORDER: readonly MotionGroup[] = [
  'entrance',
  'text',
  'data',
  'emphasis',
  'exit',
  'loop',
  'material',
  'humour',
  'web',
  'path',
  'media',
  'camera',
  'transition',
]

export const GROUP_LABEL: Readonly<Record<MotionGroup, string>> = {
  entrance: 'Entrance',
  text: 'Text',
  emphasis: 'Emphasis',
  exit: 'Exit',
  loop: 'Loops',
  material: 'Handmade and material',
  data: 'Charts and data',
  humour: 'Humor',
  web: 'Scroll & hover',
  path: 'Motion paths',
  media: 'Media',
  camera: 'Camera',
  transition: 'Page transition',
}

/** the triggers a category offers, in the order the panel shows them */
export const CATEGORY_TRIGGERS: Readonly<Record<MotionCategory, readonly Trigger[]>> = {
  presentation: ['auto', 'click', 'loop'],
  website: ['auto', 'loop', 'hover', 'scroll'],
  app: ['auto', 'hover'],
  video: ['auto', 'loop'],
  design: ['auto', 'loop'],
  print: [],
}

/** a trigger's English label (websites play `auto` entrances as they scroll into view) */
export function triggerLabel(trigger: Trigger, category: MotionCategory): string {
  if (trigger === 'auto')
    return category === 'website' ? 'When scrolled into view' : 'With the page'
  return { click: 'On click', loop: 'Loop', hover: 'On hover', scroll: 'On scroll' }[trigger]
}

const ANIMATED: readonly MotionCategory[] = ['presentation', 'website', 'app', 'video', 'design']
const STAGED: readonly MotionCategory[] = ['presentation', 'video', 'design']

/** what the registry kind of an effect suits, unless its row says otherwise */
const BY_KIND: Readonly<
  Record<MotionKind, { categories: readonly MotionCategory[]; triggers: readonly Trigger[] }>
> = {
  entrance: { categories: ANIMATED, triggers: ['auto', 'click'] },
  emphasis: { categories: ANIMATED, triggers: ['auto', 'click', 'loop'] },
  exit: { categories: STAGED, triggers: ['auto', 'click'] },
  path: { categories: STAGED, triggers: ['auto', 'click'] },
  media: { categories: STAGED, triggers: ['auto', 'click'] },
  loop: { categories: ['presentation', 'website', 'video', 'design'], triggers: ['loop'] },
  hover: { categories: ['website', 'app'], triggers: ['hover'] },
  scroll: { categories: ['website'], triggers: ['scroll'] },
  camera: { categories: STAGED, triggers: [] },
  transition: { categories: [...STAGED, 'app'], triggers: [] },
}

const kindOf = (r: CatalogueRow): MotionKind =>
  r.group === 'transition' ? 'transition' : (EFFECTS[r.id]?.kind ?? 'entrance')

/** the categories an entry suits */
export const categoriesOf = (r: CatalogueRow): readonly MotionCategory[] =>
  r.categories ?? BY_KIND[kindOf(r)].categories

/** the triggers an element effect allows */
export const triggersOf = (r: CatalogueRow): readonly Trigger[] =>
  r.triggers ?? BY_KIND[kindOf(r)].triggers

// ── lookups

const byId = (rows: readonly CatalogueRow[]) => new Map(rows.map((r) => [r.id, r]))
const EFFECT_BY_ID = byId(EFFECT_ROWS)
const CAMERA_BY_ID = byId(CAMERA_ROWS)
const TRANSITION_BY_ID = byId(TRANSITION_ROWS)

export const effectRow = (id: string) => EFFECT_BY_ID.get(id)
export const cameraRow = (id: string) => CAMERA_BY_ID.get(id)
export const transitionRow = (id: string) => TRANSITION_BY_ID.get(id)

/** an element effect's English label; an id without a row shows as itself */
export const effectLabelKey = (id: string) => effectRow(id)?.label ?? id

/** the ids that must have a row: every registered element effect, camera move and transition */
export function registeredIds(): { effects: string[]; camera: string[]; transitions: string[] } {
  const effects: string[] = []
  const camera: string[] = []
  for (const e of Object.values(EFFECTS)) {
    if (e.kind === 'camera') {
      // a camera-kind id the transitions also play (parallax-push) is a transition
      if (!(e.id in TRANSITIONS)) camera.push(e.id)
    } else if (e.kind !== 'transition') effects.push(e.id)
  }
  return { effects, camera, transitions: [...Object.keys(TRANSITIONS), 'random', 'morph'] }
}

// ── scope

/** the motion category of each template category; every other one is print-first */
const TEMPLATE_CATEGORIES: Readonly<Record<string, MotionCategory>> = {
  presentation: 'presentation',
  website: 'website',
  'mobile-app': 'app',
  video: 'video',
  'mobile-video': 'video',
  'social-story': 'video',
  'social-post': 'design',
  'vertical-post': 'design',
  banner: 'design',
  invitation: 'design',
  card: 'design',
  announcement: 'design',
  // every design shown on screens moves (docs/spec/motion.md, 7.13)
  quote: 'design',
  poster: 'design',
  flyer: 'design',
  infographic: 'design',
  'photo-collage': 'design',
  'youtube-thumbnail': 'design',
  logo: 'design',
}

/**
 * The document's motion category: a video document's is always video
 * (docs/spec/video.md, 1); else its template's gallery category when known, else its
 * kind (a design with timed pages is a video).
 */
export function motionCategory(
  doc: Pick<ArtboardDocument, 'kind' | 'pages' | 'width' | 'height'>,
  templateCategory?: string,
): MotionCategory {
  if (doc.kind === 'video') return 'video'
  if (templateCategory) return TEMPLATE_CATEGORIES[templateCategory] ?? 'print'
  const kind = doc.kind ?? (doc.pages.length > 1 && doc.width > doc.height ? 'deck' : 'design')
  if (kind === 'deck') return 'presentation'
  if (kind === 'site') return 'website'
  if (kind === 'app') return 'app'
  return doc.pages.some((p) => p.advanceAfter !== undefined) ? 'video' : 'design'
}

/** the element effects to list for a category, a trigger and the selection's element types */
export function effectsFor(opts: {
  category: MotionCategory
  trigger: Trigger
  types?: readonly ElementType[]
}): CatalogueRow[] {
  if (!CATEGORY_TRIGGERS[opts.category].includes(opts.trigger)) return []
  return EFFECT_ROWS.filter(
    (r) =>
      categoriesOf(r).includes(opts.category) &&
      triggersOf(r).includes(opts.trigger) &&
      (!r.only || !opts.types?.length || opts.types.every((t) => r.only!.includes(t))),
  )
}

export const transitionsFor = (category: MotionCategory): CatalogueRow[] =>
  TRANSITION_ROWS.filter((r) => categoriesOf(r).includes(category))

export const camerasFor = (category: MotionCategory): CatalogueRow[] =>
  CAMERA_ROWS.filter((r) => categoriesOf(r).includes(category))

/** the kitsch transitions are the only ones a website offers (docs/spec/motion.md, 9.5) */
export const WEBSITE_TRANSITIONS = KITSCH_TRANSITIONS

// ── search

const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase()

/**
 * The rows matching a query: every word of it in the label or the description, in the UI
 * language (`translate`) or in English, or in the id; accents and case ignored.
 */
export function searchRows(
  rows: readonly CatalogueRow[],
  query: string,
  translate: (key: string) => string,
): CatalogueRow[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return [...rows]
  return rows.filter((r) => {
    const hay = fold(
      [
        r.id,
        r.label,
        r.description,
        translate(r.label),
        translate(r.description),
        GROUP_LABEL[r.group],
        translate(GROUP_LABEL[r.group]),
      ].join('\n'),
    )
    return words.every((w) => hay.includes(w))
  })
}
