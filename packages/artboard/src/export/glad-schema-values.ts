// SPDX-License-Identifier: Apache-2.0
/**
 * The types and ranges of a `.glad` file's optional fields in the published JSON Schema
 * (glad-schema.ts; docs/spec/editors/design.md, The .glad file, The published JSON Schema):
 * what the reader's checks (gladoffice-file.ts and the modules it calls) keep unchanged.
 * A value the reader resets or drops fails here where JSON Schema says it simply; where its
 * rule is intricate the constraint is looser (an object, an array), never stricter. Here
 * the building blocks, the fields every element has and the elements' `app` fields; each
 * type's own fields are glad-schema-types.ts, the document's and page's glad-schema-doc.ts.
 */
import { POSTER_DATA } from './glad-unknown'
import {
  DECO_KINDS,
  ICON_LIBRARIES,
  ICON_WEIGHTS,
  ORNAMENT_KINDS,
  SHOW_STEPS,
  TEXTURE_KINDS,
} from '../types'
import { SHADOW_ALIGNS } from '../utils/shadow'
import { ELEMENT_ROLES, SECTION_KINDS } from '../roles'
import { EASING_IDS } from '../animation/easing'
import { AT_MAX } from '../animation/params'
import { ANIMATION_EFFECTS } from '../template-rules/animation-effects.mjs'
import { BLEND_MODES } from '../template-rules/composite-rules.mjs'
import { GRAIN_KINDS } from '../textures/grain'
import { COMMON_SFX } from '@gladoffice/music-core/sfx-ids'
import { GLAD_TRANSITIONS } from './glad-transitions'
import { CATALOG_NAME } from '@gladoffice/platform/catalog-name'
import { PLATE_SHAPES } from './glad-names'
import { LIMITS } from './glad-limits'
import { FONT_FAMILY } from '../text/runs'

export type Schema = Record<string, unknown>
/** a level's fields and their schemas (`false`: never written, `true`: any value) */
export type Fields = Record<string, Schema | boolean>

/**
 * A JSON Schema `pattern` (ECMA-262, no flags) that matches what `re` matches: for a
 * case-insensitive expression each letter outside a class becomes `[xX]`, and a letter or
 * letter range inside a class takes its other case too. `\d`, `\s` and `\w` stay; other
 * letter escapes are refused. Enough for the simple expressions of the reader.
 */
export function flaglessPattern(re: RegExp): string {
  if (/[^iu]/.test(re.flags)) throw new Error(`unsupported flags ${re.flags}`)
  const source = re.source
  if (!re.flags.includes('i')) return source
  const letter = (c: string | undefined) => !!c && /[a-zA-Z]/.test(c)
  const both = (c: string) => c.toLowerCase() + c.toUpperCase()
  let out = ''
  let inClass = false
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!
    if (c === '\\') {
      const next = source[i + 1] ?? ''
      if (letter(next) && !/[dDsSwW]/.test(next)) throw new Error('unsupported escape')
      out += c + next
      i++
    } else if (inClass) {
      if (c === ']') inClass = false
      if (letter(c) && source[i + 1] === '-' && letter(source[i + 2])) {
        const to = source[i + 2]!
        out += `${c.toLowerCase()}-${to.toLowerCase()}${c.toUpperCase()}-${to.toUpperCase()}`
        i += 2
      } else out += letter(c) ? both(c) : c
    } else if (c === '[') {
      inClass = true
      out += c
    } else out += letter(c) ? `[${both(c)}]` : c
  }
  return out
}

// ── building blocks

const MAX = Number.MAX_VALUE
/** a number the reader takes: JSON reads 1e999 as Infinity, which it refuses */
export const finite: Schema = { type: 'number', minimum: -MAX, maximum: MAX }
export const positive: Schema = { type: 'number', exclusiveMinimum: 0, maximum: MAX }
export const atLeast0: Schema = { type: 'number', minimum: 0, maximum: MAX }
export const range = (minimum: number, maximum: number): Schema => ({
  type: 'number',
  minimum,
  maximum,
})
export const int = (minimum: number, maximum: number): Schema => ({
  type: 'integer',
  minimum,
  maximum,
})
export const bool: Schema = { type: 'boolean' }
export const str: Schema = { type: 'string' }
export const yes: Schema = { const: true }
export const oneOf = (values: Iterable<string>): Schema => ({ enum: [...values] })
/**
 * a name from a growing list (docs/format/README.md, Names from a growing list): any name is
 * kept; `examples` lists the ones this version knows
 */
export const named = (values: Iterable<string>): Schema => ({
  type: 'string',
  pattern: CATALOG_NAME.source,
  examples: [...values],
})
export const pattern = (re: RegExp): Schema => ({ type: 'string', pattern: flaglessPattern(re) })
export const list = (items: Schema, extra: Schema = {}): Schema => ({
  type: 'array',
  items,
  ...extra,
})
/** an object with these properties; `required` its required ones, `closed`: no others */
export const obj = (properties: Fields, required: string[] = [], closed = false): Schema => ({
  type: 'object',
  ...(required.length ? { required } : {}),
  properties,
  ...(closed ? { additionalProperties: false } : {}),
})
export const object: Schema = { type: 'object' }
export const array: Schema = { type: 'array' }

/** a plain colour, as `isPlainColor` (text/runs.ts) takes it */
export const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d.,\s%]+\)|[a-z]+)$/i
export const color = pattern(COLOR)
/** a theme colour: #rrggbb */
export const hex6 = pattern(/^#[0-9a-f]{6}$/i)
export const fontFamily = pattern(FONT_FAMILY)
export const fontWeight = int(1, 1000)
export const ALIGNS = ['left', 'center', 'right', 'justify']
export const VERTICAL_ALIGNS = ['top', 'middle', 'bottom']
/** a slide layout's placeholder roles and a text box's (gladoffice-file.ts) */
export const PLACEHOLDERS = ['title', 'subtitle', 'body', 'body2', 'heading', 'heading2']
/** a plain web, mail or phone link, as `safeLinkUrl` (utils/links.ts) takes it */
export const linkUrl = pattern(/^(https?:\/\/[^\s/]|mailto:|tel:)[^\s<>"]*$/i)

/** a file inside the package that a `data:` URL of these types moved to (glad-package.ts) */
export const mediaPath = (exts?: readonly string[]): Schema => ({
  type: 'string',
  pattern: `^media/[0-9a-f]{16}\\.${exts ? `(${exts.join('|')})` : '[a-z0-9]{1,10}'}$`,
})
/** a `data:` URL as `re` takes it, or the media file it moved to */
export const dataOr = (re: RegExp, exts?: readonly string[]): Schema => ({
  anyOf: [pattern(re), mediaPath(exts)],
})

export const gradient = obj(
  {
    type: oneOf(['linear', 'radial']),
    angle: finite,
    stops: list(obj({ color, offset: finite }, ['color', 'offset']), { minItems: 2 }),
  },
  ['type', 'angle', 'stops'],
)
/** a plain colour or a gradient of them */
export const fill: Schema = { anyOf: [color, gradient] }

export const shadow = obj(
  {
    x: finite,
    y: finite,
    blur: finite,
    color,
    inner: bool,
    sx: range(-10, 10),
    sy: range(-10, 10),
    kx: range(-89, 89),
    ky: range(-89, 89),
    align: oneOf(SHADOW_ALIGNS),
  },
  ['x', 'y', 'blur', 'color'],
)
export const grain = obj(
  { kind: oneOf(GRAIN_KINDS), amount: { ...positive, maximum: 1 }, size: finite },
  ['kind', 'amount'],
)
export const strokeDash = obj({ preset: str, values: list(atLeast0) }, ['preset', 'values'])
/** an effect's sound: a built-in sound's id, or an imported one with its audio */
export const sound: Schema = {
  anyOf: [
    named(COMMON_SFX),
    obj(
      {
        name: { type: 'string', minLength: 1, maxLength: 200 },
        src: dataOr(/^data:audio\/[a-z0-9.+-]+(;[a-z0-9=-]+)*;base64,[a-z0-9+/=]*$/i),
      },
      ['name', 'src'],
      true,
    ),
  ],
}
/** an effect's parameters, as `validParams` (animation/params.ts) takes them */
const params: Schema = {
  type: 'object',
  maxProperties: 16,
  propertyNames: { maxLength: 40 },
  additionalProperties: { type: ['number', 'boolean', 'string'], maximum: MAX, minimum: -MAX },
}
const texture = obj(
  {
    kind: oneOf(TEXTURE_KINDS),
    seed: int(0, 2 ** 32 - 1),
    scale: range(0.25, 4),
    contrast: range(0, 1),
    opacity: range(0, 1),
    blend: oneOf(['normal', 'multiply', 'overlay']),
    base: color,
    colors: list(color, { minItems: 2, maxItems: 2 }),
  },
  ['kind', 'seed', 'scale', 'contrast', 'opacity', 'blend', 'base'],
)
/** a background or shape picture: an embedded image, stretched or tiled */
export const backgroundImage = obj(
  {
    src: dataOr(/^data:image\/(png|jpeg|webp|gif|svg\+xml|bmp);/i),
    mode: oneOf(['fill', 'stretch', 'tile']),
    tile: obj({ width: range(1, 50000), height: range(1, 50000) }, ['width', 'height']),
    transparency: range(0, 1),
    texture,
  },
  ['src', 'mode'],
)
/** a page's or a page link's transition: a known effect, its time and options */
export const transition = (duration: Schema) =>
  obj({ effect: named(GLAD_TRANSITIONS), duration, params }, ['effect'])

// ── the fields every element has

/** an effect an element runs, as `validAnimation` (gladoffice-file.ts) keeps it */
const animation = obj(
  {
    effect: named(ANIMATION_EFFECTS),
    duration: finite,
    delay: finite,
    order: finite,
    trigger: oneOf(['auto', 'click', 'loop', 'hover', 'scroll']),
    path: { type: 'string', maxLength: 4000, pattern: '^[MLCZmlcz0-9.,\\s-]*$' },
    params,
    easing: {
      anyOf: [named(EASING_IDS), pattern(/^(steps|cubic-bezier|spring|back|elastic)\(.*\)$/)],
    },
    sync: { type: 'string', maxLength: 200 },
    clickOn: { type: 'string', maxLength: 200 },
    split: oneOf(['line', 'word', 'grapheme']),
    sound,
    at: range(0, AT_MAX),
    byParagraph: bool,
    pptxPreset: pattern(/^((entr|emph|exit|path):\d{1,3}:\d{1,4})?(#[\da-z]+-[\da-z]+)?$/),
  },
  ['effect', 'duration', 'delay', 'order', 'trigger'],
)
const link: Schema = {
  anyOf: [
    obj({ page: str, element: str, transition: transition(positive) }, ['page']),
    obj({ url: linkUrl }, ['url']),
    // a deck's slide step (editors/design-editing.md, Slide links)
    obj({ show: oneOf([...SHOW_STEPS]) }, ['show']),
  ],
}

/** every element type's own fields (types.ts ElementBase, Effects) */
/** auto layout (layout/sanitize.ts): a whole container layout, a child's fields, breakpoints */
const sides = (side: Schema) => obj({ t: side, r: side, b: side, l: side }, ['t', 'r', 'b', 'l'])
const AUTO_FIELDS: Fields = {
  direction: oneOf(['row', 'column']),
  gap: atLeast0,
  lineGap: atLeast0,
  padding: sides(atLeast0),
  wrap: bool,
  align: oneOf(['start', 'center', 'end', 'stretch']),
  justify: oneOf(['start', 'center', 'end', 'space-between']),
  swipe: bool,
}
export const autoLayout = obj(
  AUTO_FIELDS,
  ['direction', 'gap', 'padding', 'align', 'justify'],
  true,
)
const SIZING = ['fixed', 'fill', 'hug']
const childLayout = {
  ...obj(
    {
      width: oneOf(SIZING),
      height: oneOf([...SIZING, 'ratio']),
      grow: positive,
      minWidth: atLeast0,
      maxWidth: atLeast0,
      minHeight: atLeast0,
      ratio: atLeast0,
      margin: sides(finite),
      absolute: bool,
      pin: oneOf(['top', 'bottom', 'stay', 'none']),
      constraints: obj(
        {
          h: oneOf(['left', 'right', 'left-right', 'center', 'scale']),
          v: oneOf(['top', 'bottom', 'top-bottom', 'center', 'scale']),
        },
        ['h', 'v'],
      ),
    },
    [],
    true,
  ),
  minProperties: 1,
}
const override = {
  ...obj(
    {
      hidden: bool,
      order: finite,
      x: finite,
      y: finite,
      width: atLeast0,
      height: atLeast0,
      fontSize: positive,
      align: oneOf(ALIGNS),
      collapse: bool,
      lineHeight: positive,
      accordion: bool,
      ctaBar: { type: 'string', minLength: 1 },
      layout: childLayout,
      autoLayout: { ...obj(AUTO_FIELDS, [], true), minProperties: 1 },
    },
    [],
    true,
  ),
  minProperties: 1,
}
export const responsive = {
  ...obj({ tablet: override, phone: override }, [], true),
  minProperties: 1,
}

export const ELEMENT_VALUES: Fields = {
  id: str,
  poster: dataOr(POSTER_DATA, ['png', 'jpg', 'webp', 'gif', 'avif', 'svg']),
  name: str,
  rotation: finite,
  opacity: range(0, 1),
  locked: bool,
  hidden: bool,
  master: bool,
  link,
  animation,
  animations: list(animation, { minItems: 1 }),
  depth: { anyOf: [{ type: 'null' }, range(-1, 1)] },
  time: obj({ start: atLeast0, end: positive }, [], true),
  layout: childLayout,
  responsive,
  chrome: { const: 'status-bar' },
  motionBlur: { const: false },
  blend: oneOf(BLEND_MODES),
  clipShape: object,
  shadow,
  glow: obj({ color, size: { ...positive, maximum: LIMITS.effect } }, ['color', 'size']),
  softEdge: { ...positive, maximum: LIMITS.effect },
  reflection: obj(
    { size: range(0, 1), transparency: range(0, 1), distance: range(0, LIMITS.gap) },
    ['size', 'transparency', 'distance'],
  ),
  grain,
  strokeWidth: atLeast0,
  backgroundColor: color,
  strokeColor: color,
  borderColor: color,
}

/** an element's or a page's `custom` list: distinct property names */
export const custom = list(pattern(/^[a-zA-Z]{1,32}$/), {
  minItems: 1,
  maxItems: 64,
  uniqueItems: true,
})

/** an element's `app` fields (glad-schema.ts APP_FIELDS.element) */
export const APP_ELEMENT_VALUES: Fields = {
  assetId: str,
  assetIds: list(str, { uniqueItems: true }),
  assetPack: str,
  custom,
  deco: named(DECO_KINDS),
  ornamentKind: named(ORNAMENT_KINDS),
  role: named(ELEMENT_ROLES),
  // zoom reveal on a fly-through stop (fly-through.md, 11.3)
  reveal: bool,
  section: named(SECTION_KINDS),
  slot: oneOf(['picture', 'video', 'screenshot']),
  picture: pattern(/^[a-z0-9][a-z0-9-]*\.(webp|svg|png|jpg)$/),
  pictureOrigin: pattern(/^[a-z0-9][a-z0-9-]*\.(webp|svg|png|jpg)$/),
  // a plate's template corners (glad-names.ts, stylepick.md 5.8.5)
  plateCorners: obj({ shapeId: oneOf(PLATE_SHAPES), adj: range(0, 50000) }, ['shapeId']),
  generated: {
    ...obj(
      {
        kind: str,
        color,
        background: color,
        accent: color,
        library: oneOf(ICON_LIBRARIES),
        weight: oneOf(ICON_WEIGHTS),
      },
      ['color'],
    ),
    // a QR code has a background colour
    anyOf: [
      { properties: { kind: { not: { const: 'qr' } } } },
      { required: ['background'], properties: { background: color } },
    ],
  },
}

/** what the reader asks of an element's `app` fields together */
export const APP_ELEMENT_RULES: Schema = {
  // a band only on a section
  section: { required: ['role'], properties: { role: { const: 'section' } } },
  // a decoration kind never with a role
  deco: { properties: { role: false } },
  // an ornament's kind only on an ornament
  ornamentKind: { required: ['deco'], properties: { deco: { const: 'ornament' } } },
}
