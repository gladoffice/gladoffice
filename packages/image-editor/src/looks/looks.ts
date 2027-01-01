// SPDX-License-Identifier: Apache-2.0
// Filter › Looks… (docs/spec/image-editor.md, Looks): each look is a chain of the editor's
// own adjustments and filters, so it has no pixel maths of its own. Plain data: the dialog,
// the filter worker, the AI's op and the command line read the same list. The recipes were
// tuned on a contact sheet of library photos (portraits, landscapes, food, street).
import type { Values } from '../adjust/registry'
import type { FilterValues } from '../filters/def'

export type LookStep =
  /** `id`: an adjustment's registry id; `values` are laid over its defaults, key by key */
  | { kind: 'adjustment'; id: string; values: Values }
  /** `id`: a filter's name; `mix` 0–100 (100): how much of the result is laid over the step's input */
  | { kind: 'filter'; id: string; values: FilterValues; mix?: number }

export interface Look {
  id: string
  group: 'film' | 'colour' | 'mono' | 'mood'
  steps: readonly LookStep[]
}

export const LOOK_GROUPS: readonly Look['group'][] = ['film', 'colour', 'mono', 'mood']

type Point = [number, number]
const adjust = (id: string, values: Values): LookStep => ({ kind: 'adjustment', id, values })
const filter = (id: string, values: FilterValues, mix?: number): LookStep => ({
  kind: 'filter',
  id,
  values,
  ...(mix === undefined ? {} : { mix }),
})
const straight: Point[] = [
  [0, 0],
  [255, 255],
]
/** Curves with an RGB curve and, optionally, a red, a green and a blue one */
const curves = (rgb: Point[], r = straight, g = straight, b = straight) =>
  adjust('curves', { curves: [rgb, r, g, b] })
const saturation = (saturation: number, hue = 0, lightness = 0) =>
  adjust('hueSaturation', { hue, saturation, lightness })
const temperature = (temperature: number, tint = 0) =>
  adjust('temperatureTint', { temperature, tint })
/** Colour balance's [cyan–red, magenta–green, yellow–blue] by tone */
const balance = (shadows: number[], midtones: number[], highlights: number[]) =>
  adjust('colorBalance', { shadows, midtones, highlights, preserveLuminosity: true })
const grain = (amount: number, size: number, roughness: number, monochromatic = true) =>
  filter('filmGrain', { amount, size, roughness, monochromatic })
const vignette = (amount: number, size = 50, feather = 60, roundness = 0) =>
  filter('vignette', { amount, size, feather, roundness })
const mono = (values: Values = {}) => adjust('blackAndWhite', values)
/** the Channel mixer's [red, green, blue] shares of each output channel, in percent */
const mixer = (...rows: [red: number[], green: number[], blue: number[]]) => {
  const [red, green, blue] = rows.map(([r, g, b]) => ({ red: r!, green: g!, blue: b! }))
  return adjust('channelMixer', { red, green, blue })
}
/** HSL by colour's shift of one range */
const shift = (hue: number, saturation: number) => ({ hue, saturation, lightness: 0 })

export const LOOKS: readonly Look[] = [
  {
    id: 'vintageFilm',
    group: 'film',
    steps: [
      curves(
        [
          [0, 28],
          [64, 74],
          [192, 196],
          [255, 238],
        ],
        [
          [0, 8],
          [255, 252],
        ],
        straight,
        [
          [0, 26],
          [255, 220],
        ],
      ),
      temperature(8),
      saturation(-18),
      grain(22, 1.2, 50),
      vignette(25, 60, 70),
    ],
  },
  {
    id: 'faded',
    group: 'film',
    steps: [
      curves([
        [0, 42],
        [128, 132],
        [255, 228],
      ]),
      saturation(-28),
    ],
  },
  {
    id: 'instant',
    group: 'film',
    steps: [
      curves([
        [0, 30],
        [70, 80],
        [190, 200],
        [255, 240],
      ]),
      balance([-10, 8, 6], [4, 0, -4], [6, 0, -14]),
      saturation(-10),
      grain(14, 1, 40),
      vignette(30, 55, 65),
    ],
  },
  {
    id: 'lofi',
    group: 'film',
    steps: [
      filter('gaussianBlur', { radius: 2.5 }),
      adjust('brightnessContrast', { brightness: 6, contrast: 12 }),
      saturation(18),
      grain(60, 2.5, 70),
      vignette(45, 45, 70),
    ],
  },
  {
    id: 'expiredFilm',
    group: 'film',
    steps: [
      balance([-6, 10, 8], [8, -6, 0], [0, 0, -14]),
      curves([
        [0, 36],
        [128, 128],
        [255, 222],
      ]),
      saturation(-14, 6),
      grain(40, 2, 70, false),
    ],
  },
  {
    id: 'crossProcessed',
    group: 'film',
    steps: [
      curves(
        [
          [0, 0],
          [64, 58],
          [192, 200],
          [255, 255],
        ],
        [
          [0, 0],
          [64, 50],
          [192, 212],
          [255, 255],
        ],
        [
          [0, 0],
          [64, 54],
          [192, 214],
          [255, 255],
        ],
        [
          [0, 44],
          [128, 128],
          [255, 196],
        ],
      ),
      saturation(22),
      vignette(20),
    ],
  },
  {
    id: 'bleachBypass',
    group: 'film',
    steps: [
      saturation(-55),
      curves([
        [0, 0],
        [64, 44],
        [192, 212],
        [255, 255],
      ]),
    ],
  },
  {
    id: 'twoColorFilm',
    group: 'film',
    steps: [
      mixer([110, -5, -5], [20, 45, 35], [0, 50, 50]),
      curves([
        [0, 0],
        [64, 58],
        [192, 198],
        [255, 255],
      ]),
    ],
  },
  {
    id: 'redscale',
    group: 'film',
    steps: [
      mono({ reds: 60, yellows: 60, greens: 45, cyans: 50, blues: 30, magentas: 60 }),
      curves(
        straight,
        [
          [0, 24],
          [110, 196],
          [255, 255],
        ],
        [
          [0, 0],
          [110, 62],
          [255, 226],
        ],
        [
          [0, 0],
          [150, 14],
          [255, 110],
        ],
      ),
    ],
  },
  {
    id: 'colorInfrared',
    group: 'film',
    steps: [
      mixer([50, 140, -90], [25, 25, 50], [0, 30, 70]),
      curves([
        [0, 0],
        [64, 60],
        [192, 196],
        [255, 255],
      ]),
    ],
  },
  { id: 'warm', group: 'colour', steps: [temperature(25, 3)] },
  { id: 'cool', group: 'colour', steps: [temperature(-25, -2)] },
  {
    id: 'fresh',
    group: 'colour',
    steps: [
      curves([
        [0, 24],
        [128, 158],
        [255, 255],
      ]),
      saturation(-4),
      temperature(-4),
    ],
  },
  {
    id: 'goldenHour',
    group: 'colour',
    steps: [
      temperature(20, 4),
      balance([0, 0, 0], [6, 0, -8], [10, 0, -20]),
      curves([
        [0, 6],
        [128, 134],
        [255, 255],
      ]),
      saturation(8),
      vignette(15),
    ],
  },
  {
    id: 'tealOrange',
    group: 'colour',
    steps: [
      balance([-22, 0, 26], [8, 0, -10], [10, 0, -14]),
      curves([
        [0, 0],
        [64, 56],
        [192, 202],
        [255, 255],
      ]),
      saturation(10),
    ],
  },
  {
    id: 'vivid',
    group: 'colour',
    steps: [
      saturation(30),
      curves([
        [0, 0],
        [64, 56],
        [192, 202],
        [255, 255],
      ]),
    ],
  },
  {
    id: 'muted',
    group: 'colour',
    steps: [
      saturation(-35),
      curves([
        [0, 18],
        [128, 128],
        [255, 240],
      ]),
    ],
  },
  {
    id: 'food',
    group: 'colour',
    steps: [
      temperature(10),
      saturation(18),
      curves([
        [0, 0],
        [128, 138],
        [255, 255],
      ]),
    ],
  },
  {
    id: 'landscape',
    group: 'colour',
    steps: [
      adjust('hslRanges', {
        blues: { hue: 0, saturation: 25, lightness: -4 },
        cyans: { hue: 0, saturation: 20, lightness: -3 },
        greens: { hue: 0, saturation: 20, lightness: -3 },
        yellows: { hue: 0, saturation: 10, lightness: 0 },
      }),
      curves([
        [0, 0],
        [64, 58],
        [192, 200],
        [255, 255],
      ]),
      filter('unsharpMask', { amount: 40, radius: 1.5, threshold: 2 }),
    ],
  },
  {
    id: 'autumn',
    group: 'colour',
    steps: [
      adjust('hslRanges', {
        yellows: shift(-22, 15),
        greens: shift(-65, 10),
        cyans: shift(0, -30),
        blues: shift(0, -25),
      }),
      balance([4, 0, -6], [6, 0, -6], [0, 0, 0]),
    ],
  },
  {
    id: 'tropical',
    group: 'colour',
    steps: [
      adjust('hslRanges', {
        yellows: shift(0, 10),
        greens: shift(12, 15),
        cyans: shift(-8, 20),
        blues: shift(-28, 15),
      }),
      curves([
        [0, 0],
        [128, 140],
        [255, 255],
      ]),
    ],
  },
  {
    id: 'cottonCandy',
    group: 'colour',
    steps: [
      curves([
        [0, 46],
        [128, 160],
        [255, 252],
      ]),
      balance([-16, 0, 20], [6, -8, 8], [8, -9, 4]),
    ],
  },
  { id: 'blackWhite', group: 'mono', steps: [mono()] },
  {
    id: 'highContrastBw',
    group: 'mono',
    steps: [
      mono({ reds: 50, yellows: 70, greens: 40, cyans: 40, blues: 10, magentas: 70 }),
      curves([
        [0, 0],
        [60, 36],
        [196, 224],
        [255, 255],
      ]),
    ],
  },
  {
    id: 'sepia',
    group: 'mono',
    steps: [
      mono({ tint: true, tintColor: '#a5835e' }),
      curves([
        [0, 14],
        [255, 248],
      ]),
    ],
  },
  {
    id: 'silver',
    group: 'mono',
    steps: [
      mono({ tint: true, tintColor: '#7e8b98' }),
      curves([
        [0, 12],
        [255, 246],
      ]),
    ],
  },
  {
    id: 'darkSkyBw',
    group: 'mono',
    steps: [
      mono({ reds: 80, yellows: 85, greens: 45, cyans: 15, blues: -25, magentas: 60 }),
      curves([
        [0, 4],
        [64, 62],
        [192, 200],
        [255, 255],
      ]),
    ],
  },
  {
    id: 'cyanotype',
    group: 'mono',
    steps: [
      mono({ reds: 40, yellows: 60, greens: 45, cyans: 60, blues: 40, magentas: 60 }),
      curves(
        [
          [0, 0],
          [64, 54],
          [192, 202],
          [255, 255],
        ],
        [
          [0, 4],
          [128, 66],
          [255, 246],
        ],
        [
          [0, 28],
          [128, 124],
          [255, 250],
        ],
        [
          [0, 74],
          [128, 168],
          [255, 240],
        ],
      ),
    ],
  },
  {
    id: 'duotone',
    group: 'mono',
    steps: [
      mono(),
      curves(
        straight,
        [
          [0, 36],
          [128, 205],
          [255, 255],
        ],
        [
          [0, 18],
          [128, 84],
          [255, 226],
        ],
        [
          [0, 92],
          [128, 120],
          [255, 190],
        ],
      ),
    ],
  },
  {
    id: 'night',
    group: 'mood',
    steps: [
      saturation(-35),
      balance([-5, 0, 20], [-8, 0, 15], [0, 0, 5]),
      curves([
        [0, 0],
        [128, 90],
        [255, 215],
      ]),
      temperature(-20, 6),
      vignette(40),
    ],
  },
  {
    id: 'dreamy',
    group: 'mood',
    steps: [
      filter('gaussianBlur', { radius: 16 }, 40),
      curves([
        [0, 26],
        [128, 142],
        [255, 252],
      ]),
      saturation(-10),
      temperature(5, 6),
    ],
  },
  {
    id: 'sunset',
    group: 'mood',
    steps: [
      balance([10, -14, 26], [16, -8, -4], [22, -4, -28]),
      curves([
        [0, 8],
        [128, 122],
        [255, 250],
      ]),
      saturation(8),
    ],
  },
  {
    id: 'neon',
    group: 'mood',
    steps: [
      curves(
        [
          [0, 0],
          [128, 112],
          [255, 255],
        ],
        [
          [0, 30],
          [90, 70],
          [180, 210],
          [255, 255],
        ],
        [
          [0, 0],
          [90, 62],
          [200, 190],
          [255, 240],
        ],
        [
          [0, 70],
          [100, 145],
          [255, 255],
        ],
      ),
      saturation(10),
    ],
  },
  {
    id: 'thriller',
    group: 'mood',
    steps: [
      saturation(-30),
      balance([-14, 12, 2], [-9, 9, -6], [0, 4, -8]),
      curves([
        [0, 0],
        [64, 46],
        [192, 186],
        [255, 246],
      ]),
    ],
  },
]

/** whether it can be adjustment layers: no step is a filter, which has no such layer */
export const layered = (look: Look): boolean => look.steps.every((s) => s.kind === 'adjustment')

export const lookById = (id: string): Look | undefined => LOOKS.find((look) => look.id === id)
