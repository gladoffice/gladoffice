// SPDX-License-Identifier: Apache-2.0
/**
 * The libraries' twelve colour names (packages/templates/IMAGES.md §12, `colours`;
 * docs/spec/gallery-frame.md, Color): the image library's and the SVG asset library's Color
 * filter, the libraries' `color` address parameter (docs/spec/libraries.md, 1) and the bit
 * order of both indexes' `colours` (bit i is `COLOUR_NAMES[i]`). How a colour is named is the
 * image library's rule (`colourName`, `@gladoffice/templates/picture-records`). Plain
 * JavaScript: the templates package's and the SVG tools' Node scripts read it too.
 */

export const COLOUR_NAMES = Object.freeze([
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
  'brown',
  'black',
  'white',
  'grey',
])

/** Whether `id` is one of the twelve colour names. */
export const isColourName = (id) => typeof id === 'string' && COLOUR_NAMES.includes(id)

/** Whether an index's `colours` bits hold the colour `name`. */
export const hasColour = (bits, name) => {
  const at = COLOUR_NAMES.indexOf(name)
  return at >= 0 && typeof bits === 'number' && (bits & (1 << at)) !== 0
}

/** The bits of a list of colour names, in `COLOUR_NAMES` order. */
export const colourBits = (names) =>
  names.reduce((bits, name) => {
    const at = COLOUR_NAMES.indexOf(name)
    return at < 0 ? bits : bits | (1 << at)
  }, 0)
