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

const adjust = (id: string, values: Values): LookStep => ({ kind: 'adjustment', id, values })
const filter = (id: string, values: FilterValues, mix?: number): LookStep => ({
  kind: 'filter',
  id,
  values,
  ...(mix === undefined ? {} : { mix }),
})
const straight = [0, 0, 255, 255]
/**
 * Curves with an RGB curve and, optionally, a red, a green and a blue one, each a list of its
 * points' in and out values in turn
 */
const curves = (rgb: number[], r = straight, g = straight, b = straight) =>
  adjust('curves', {
    curves: [rgb, r, g, b].map((c) => c.flatMap((v, i) => (i % 2 ? [] : [[v, c[i + 1]!]]))),
  })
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
const mono = (reds = 40, yellows = 60, greens = 40, cyans = 60, blues = 20, magentas = 80) =>
  adjust('blackAndWhite', { reds, yellows, greens, cyans, blues, magentas })
const tinted = (tintColor: string) => adjust('blackAndWhite', { tint: true, tintColor })
/** each output channel's [red, green, blue] shares, in percent */
const mixer = (...rows: number[][]) => {
  const [red, green, blue] = rows.map(([red, green, blue]) => ({ red, green, blue }))
  return adjust('channelMixer', { red, green, blue })
}
/** HSL by colour: each range's [hue, saturation, lightness] */
const hsl = (
  ...ranges: [yellows: number[], greens: number[], cyans: number[], blues: number[]]
) => {
  const [yellows, greens, cyans, blues] = ranges.map(([hue, saturation, lightness = 0]) => ({
    hue,
    saturation,
    lightness,
  }))
  return adjust('hslRanges', { yellows, greens, cyans, blues })
}
const look = (group: Look['group'], id: string, ...steps: LookStep[]): Look => ({
  id,
  group,
  steps,
})

export const LOOKS: readonly Look[] = [
  look(
    'film',
    'vintageFilm',
    curves([0, 28, 64, 74, 192, 196, 255, 238], [0, 8, 255, 252], straight, [0, 26, 255, 220]),
    temperature(8),
    saturation(-18),
    grain(22, 1.2, 50),
    vignette(25, 60, 70),
  ),
  look('film', 'faded', curves([0, 42, 128, 132, 255, 228]), saturation(-28)),
  look(
    'film',
    'instant',
    curves([0, 30, 70, 80, 190, 200, 255, 240]),
    balance([-10, 8, 6], [4, 0, -4], [6, 0, -14]),
    saturation(-10),
    grain(14, 1, 40),
    vignette(30, 55, 65),
  ),
  look(
    'film',
    'lofi',
    filter('gaussianBlur', { radius: 2.5 }),
    adjust('brightnessContrast', { brightness: 6, contrast: 12 }),
    saturation(18),
    grain(60, 2.5, 70),
    vignette(45, 45, 70),
  ),
  look(
    'film',
    'expiredFilm',
    balance([-6, 10, 8], [8, -6, 0], [0, 0, -14]),
    curves([0, 36, 128, 128, 255, 222]),
    saturation(-14, 6),
    grain(40, 2, 70, false),
  ),
  look(
    'film',
    'crossProcessed',
    curves(
      [0, 0, 64, 58, 192, 200, 255, 255],
      [0, 0, 64, 50, 192, 212, 255, 255],
      [0, 0, 64, 54, 192, 214, 255, 255],
      [0, 44, 128, 128, 255, 196],
    ),
    saturation(22),
    vignette(20),
  ),
  look('film', 'bleachBypass', saturation(-55), curves([0, 0, 64, 44, 192, 212, 255, 255])),
  look('film', 'twoColorFilm', mixer([110, -5, -5], [20, 45, 35], [0, 50, 50])),
  look(
    'film',
    'redscale',
    mono(),
    curves(
      straight,
      [0, 24, 110, 196, 255, 255],
      [0, 0, 110, 62, 255, 226],
      [0, 0, 150, 14, 255, 110],
    ),
  ),
  look('film', 'colorInfrared', mixer([50, 140, -90], [25, 25, 50], [0, 30, 70])),
  look('colour', 'warm', temperature(25, 3)),
  look('colour', 'cool', temperature(-25, -2)),
  look('colour', 'fresh', curves([0, 24, 128, 158, 255, 255]), saturation(-4), temperature(-4)),
  look(
    'colour',
    'goldenHour',
    temperature(20, 4),
    balance([0, 0, 0], [6, 0, -8], [10, 0, -20]),
    curves([0, 6, 128, 134, 255, 255]),
    saturation(8),
    vignette(15),
  ),
  look(
    'colour',
    'tealOrange',
    balance([-22, 0, 26], [8, 0, -10], [10, 0, -14]),
    curves([0, 0, 64, 56, 192, 202, 255, 255]),
    saturation(10),
  ),
  look('colour', 'vivid', saturation(30), curves([0, 0, 64, 56, 192, 202, 255, 255])),
  look('colour', 'muted', saturation(-35), curves([0, 18, 128, 128, 255, 240])),
  look('colour', 'food', temperature(10), saturation(18), curves([0, 0, 128, 138, 255, 255])),
  look(
    'colour',
    'landscape',
    hsl([0, 10], [0, 20, -3], [0, 20, -3], [0, 25, -4]),
    curves([0, 0, 64, 58, 192, 200, 255, 255]),
    filter('unsharpMask', { amount: 40, radius: 1.5, threshold: 2 }),
  ),
  look(
    'colour',
    'autumn',
    hsl([-22, 15], [-65, 10], [0, -30], [0, -25]),
    balance([4, 0, -6], [6, 0, -6], [0, 0, 0]),
  ),
  look(
    'colour',
    'tropical',
    hsl([0, 10], [12, 15], [-8, 20], [-28, 15]),
    curves([0, 0, 128, 140, 255, 255]),
  ),
  look(
    'colour',
    'cottonCandy',
    curves([0, 46, 128, 160, 255, 252]),
    balance([-16, 0, 20], [6, -8, 8], [8, -9, 4]),
  ),
  look('mono', 'blackWhite', mono()),
  look(
    'mono',
    'highContrastBw',
    mono(50, 70, 40, 40, 10, 70),
    curves([0, 0, 60, 36, 196, 224, 255, 255]),
  ),
  look('mono', 'sepia', tinted('#a5835e'), curves([0, 14, 255, 248])),
  look('mono', 'silver', tinted('#7e8b98'), curves([0, 12, 255, 246])),
  look(
    'mono',
    'darkSkyBw',
    mono(80, 85, 45, 15, -25, 60),
    curves([0, 4, 64, 62, 192, 200, 255, 255]),
  ),
  look(
    'mono',
    'cyanotype',
    mono(),
    curves(
      straight,
      [0, 4, 128, 66, 255, 246],
      [0, 28, 128, 124, 255, 250],
      [0, 74, 128, 168, 255, 240],
    ),
  ),
  look(
    'mono',
    'duotone',
    mono(),
    curves(
      straight,
      [0, 36, 128, 205, 255, 255],
      [0, 18, 128, 84, 255, 226],
      [0, 92, 128, 120, 255, 190],
    ),
  ),
  look(
    'mood',
    'night',
    saturation(-35),
    balance([-5, 0, 20], [-8, 0, 15], [0, 0, 5]),
    curves([0, 0, 128, 90, 255, 215]),
    temperature(-20, 6),
    vignette(40),
  ),
  look(
    'mood',
    'dreamy',
    filter('gaussianBlur', { radius: 16 }, 40),
    curves([0, 26, 128, 142, 255, 252]),
    saturation(-10),
    temperature(5, 6),
  ),
  look(
    'mood',
    'sunset',
    balance([10, -14, 26], [16, -8, -4], [22, -4, -28]),
    curves([0, 8, 128, 122, 255, 250]),
    saturation(8),
  ),
  look(
    'mood',
    'neon',
    curves(
      [0, 0, 128, 112, 255, 255],
      [0, 30, 90, 70, 180, 210, 255, 255],
      [0, 0, 90, 62, 200, 190, 255, 240],
      [0, 70, 100, 145, 255, 255],
    ),
    saturation(10),
  ),
  look(
    'mood',
    'thriller',
    saturation(-30),
    balance([-14, 12, 2], [-9, 9, -6], [0, 4, -8]),
    curves([0, 0, 64, 46, 192, 186, 255, 246]),
  ),
]

/** whether it can be adjustment layers: no step is a filter, which has no such layer */
export const layered = (look: Look): boolean => look.steps.every((s) => s.kind === 'adjustment')

export const lookById = (id: string): Look | undefined => LOOKS.find((look) => look.id === id)
