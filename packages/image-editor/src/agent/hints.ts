// SPDX-License-Identifier: Apache-2.0
// The adjustment and filter ops' field hints (docs/spec/image-editor.md, AI): what the
// registries' sliders and fields do not say, their units and the ranges of nested values.
import type { Field } from './catalog'

/** a tone level of an 8-bit channel */
const LEVEL = '8-bit level units'
const SLIDER = 'slider units, 0 unchanged'
const BW = (colour: string) => ({
  min: -200,
  max: 300,
  description: `percent: how light ${colour} turn`,
})
/** ranges and choices the registry's slider list does not give, by adjustment and path (`*` an item) */
export const HINTS: Record<string, Partial<Field>> = {
  'brightnessContrast.brightness': { description: SLIDER },
  'brightnessContrast.contrast': { description: SLIDER },
  'hueSaturation.hue': { description: 'degrees around the colour wheel, 0 unchanged' },
  'hueSaturation.saturation': { description: 'percent, 0 unchanged' },
  'hueSaturation.lightness': { description: 'percent, 0 unchanged' },
  'hslRanges.hue': { description: 'degrees around the colour wheel, 0 unchanged' },
  'hslRanges.saturation': { description: 'percent, 0 unchanged' },
  'hslRanges.lightness': { description: 'percent, 0 unchanged' },
  'photoFilter.density': { description: 'percent of the filter colour' },
  'temperatureTint.temperature': {
    description: 'percent toward warm (+) or cool (-), 0 unchanged',
  },
  'temperatureTint.tint': { description: 'percent toward magenta (+) or green (-), 0 unchanged' },
  'channelMixer.red': { description: 'percent of the source red channel' },
  'channelMixer.green': { description: 'percent of the source green channel' },
  'channelMixer.blue': { description: 'percent of the source blue channel' },
  'channelMixer.constant': { description: 'percent of white added' },
  'selectiveColor.cyan': { description: 'percent of cyan ink, 0 unchanged' },
  'selectiveColor.magenta': { description: 'percent of magenta ink, 0 unchanged' },
  'selectiveColor.yellow': { description: 'percent of yellow ink, 0 unchanged' },
  'selectiveColor.black': { description: 'percent of black ink, 0 unchanged' },
  'emboss.angle': { description: 'degrees, the light direction' },
  'emboss.amount': { description: 'percent strength' },
  'motionBlur.angle': { description: 'degrees, the direction of the motion' },
  'levels.channels': {
    description:
      'RGB, then red, green and blue: given items change those channels; default {black:0,gamma:1,white:255,low:0,high:255}',
  },
  'levels.channels.*.black': {
    min: 0,
    max: 255,
    integer: true,
    description: `input black point, ${LEVEL}`,
  },
  'levels.channels.*.white': {
    min: 0,
    max: 255,
    integer: true,
    description: `input white point, ${LEVEL}`,
  },
  'levels.channels.*.gamma': {
    min: 0.1,
    max: 9.99,
    description: 'midtone gamma, a factor: 1 unchanged, > 1 lighter',
  },
  'levels.channels.*.low': {
    min: 0,
    max: 255,
    integer: true,
    description: `output black, ${LEVEL}`,
  },
  'levels.channels.*.high': {
    min: 0,
    max: 255,
    integer: true,
    description: `output white, ${LEVEL}`,
  },
  'curves.curves': {
    description:
      'RGB, then red, green and blue: given items change those channels; each a list of [input, output] points',
  },
  'curves.curves.*.*.*': { min: 0, max: 255, description: LEVEL },
  'colorBalance.shadows': { description: '[cyan-red, magenta-green, yellow-blue]' },
  'colorBalance.midtones': { description: '[cyan-red, magenta-green, yellow-blue]' },
  'colorBalance.highlights': { description: '[cyan-red, magenta-green, yellow-blue]' },
  'colorBalance.shadows.*': { min: -100, max: 100, description: SLIDER },
  'colorBalance.midtones.*': { min: -100, max: 100, description: SLIDER },
  'colorBalance.highlights.*': { min: -100, max: 100, description: SLIDER },
  'blackAndWhite.reds': BW('reds'),
  'blackAndWhite.yellows': BW('yellows'),
  'blackAndWhite.greens': BW('greens'),
  'blackAndWhite.cyans': BW('cyans'),
  'blackAndWhite.blues': BW('blues'),
  'blackAndWhite.magentas': BW('magentas'),
  'threshold.level': {
    min: 1,
    max: 255,
    integer: true,
    description: `${LEVEL}: pixels whose luma reaches it turn white`,
  },
  'gradientMap.colors': { values: ['foregroundToBackground', 'twoColors'] },
  // the filters' fields that are not distances in px
  'addNoise.amount': { description: 'percent' },
  'filmGrain.amount': { description: 'percent: at 100 a midtone varies by about 24 levels (σ)' },
  'filmGrain.roughness': { description: 'percent: mixes in a finer grain at half the size' },
  'vignette.amount': { description: 'percent: above 0 darkens the edges, below 0 lightens them' },
  'vignette.size': {
    description: 'percent of the centre-to-corner distance where the vignette starts',
  },
  'vignette.feather': {
    description: 'percent of the centre-to-corner distance over which it reaches full strength',
  },
  'vignette.roundness': {
    description: 'percent: 0 follows the picture aspect, 100 a circle',
  },
  'lightLeak.amount': { description: 'percent' },
  'lightLeak.size': { description: 'percent: how far the light reaches into the picture' },
  'lightLeak.angle': {
    description: 'degrees: the side the light comes from: 0 right, 90 top, 180 left, -90 bottom',
  },
  'lightLeak.hue': { description: 'degrees: 0 leaves it orange-red' },
  'lightLeak.variation': { description: 'seed: another set of light patches' },
  'flare.amount': { description: 'percent' },
  'flare.placeX': { description: 'where the light is: percent of the width from the left' },
  'flare.placeY': { description: 'percent of the height from the top' },
  'flare.size': { description: "the glow, percent of the picture's longer side" },
  'flare.angle': { description: 'degrees: the streak and the rays; 0 level' },
  'flare.hue': { description: 'degrees: 0 leaves it warm with a blue streak' },
  'rainbow.amount': { description: 'percent' },
  'rainbow.placeX': { description: "the bow's top: percent of the width from the left" },
  'rainbow.placeY': { description: 'percent of the height from the top' },
  'rainbow.size': { description: "the bow's radius, percent of the picture's longer side" },
  'rainbow.angle': { description: 'degrees: 0 stands upright, above 0 leans left' },
  'rainbow.width': { description: "the band, percent of the bow's radius" },
  'halation.amount': { description: 'percent' },
  'halation.threshold': { description: `${LEVEL}: only lighter pixels glow` },
  'halftone.angle': { description: 'degrees, the black screen; the other inks turn with it' },
  'glitch.amount': { description: 'percent' },
  'glitch.variation': { description: 'seed: another set of broken bands' },
  'pencilSketch.amount': { description: 'percent: how dark the lines are' },
  'pencilSketch.shading': { description: 'percent: how dark the slanting strokes are' },
  'comic.colorSteps': { description: 'steps of lightness' },
  'comic.amount': { description: 'percent: how dark the ink lines are' },
  'reduceNoise.strength': {
    description: 'steps: how different a colour may be and still count as similar',
  },
  'reduceNoise.preserveDetails': { description: 'percent' },
  'unsharpMask.amount': { description: 'percent' },
  'removeScratches.sensitivity': { description: 'percent: higher finds fainter marks' },
  'smoothSkin.amount': {
    description:
      'percent: how far blotches on skin colours are evened out (skin retouch, beauty, 磨皮, 美颜); pores and edges stay. Wood, sand or red hair may count as skin: select the skin first',
  },
  'smoothSkin.size': { description: "the marks' size, percent of the picture's longer side" },
  'unsharpMask.threshold': { description: `${LEVEL}: the least difference sharpened` },
}
