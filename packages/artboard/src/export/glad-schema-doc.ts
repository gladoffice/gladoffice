// SPDX-License-Identifier: Apache-2.0
/**
 * The types and ranges of a `.glad` document's and page's optional fields in the published
 * JSON Schema (glad-schema.ts), as the reader's checks keep them (gladoffice-file.ts
 * `sanitizeExtras`, glad-fonts.ts, glad-info.ts, site/settings.ts); the element fields are
 * glad-schema-values.ts.
 */
import { DESIGN_ITEMS, SCHEME_ROLES } from '../types'
import { DECOR_ITEMS } from '../types-style'
import { PANEL_COUNTS } from '../fold/check'
import { FOLD_TYPES } from '../types-fold'
import { TALK_CORNERS, TALK_SHAPES, TALK_SIZES } from '../types-show'
import { PICTURE, VOICE } from '../talk/recording'
import { PAGE_ROLES } from '../roles'
import { THEME_SLOTS } from '../utils/theme'
import { CLIPS_GUARD, MUSIC_SCORE_URL, SCENE_MAX, SCENE_MIN } from '../video/model'
import { EASING_IDS } from '../animation/easing'
import { LIMITS } from './glad-limits'
import { CAMERA_MOVES } from './glad-transitions'
import { GLB_DATA_URL } from '../model3d/glb-url'
import { EASING_MAX, STATE_EASING, STATE_RANGES } from '../utils/states'
import { FACE_STYLES, FONT_EMBED_SCOPES } from '@gladoffice/platform/font-embed'
import { OFFICE_INFO_FIELDS } from '@gladoffice/ooxml-repair/doc-info-fields'
import { METADATA_JSON_SCHEMA } from '@gladoffice/gladformat/metadata'
import {
  atLeast0,
  autoLayout,
  responsive,
  backgroundImage,
  bool,
  color,
  custom,
  dataOr,
  fill,
  finite,
  fontFamily,
  fontWeight,
  grain,
  hex6,
  int,
  list,
  obj,
  object,
  named,
  oneOf,
  pattern,
  positive,
  PLACEHOLDERS,
  range,
  shadow,
  sound,
  str,
  transition,
  yes,
  type Schema,
} from './glad-schema-values'

const at = (limit: number) => range(-limit, limit)

const talkClip = (src: RegExp) =>
  obj({ src: dataOr(src), at: atLeast0, duration: atLeast0 }, ['src', 'at', 'duration'])

/** one hover or press look (utils/states.ts; stylepick.md 5.8.8) */
const stateLook = obj(
  {
    ...Object.fromEntries(Object.entries(STATE_RANGES).map(([k, [lo, hi]]) => [k, range(lo, hi)])),
    easing: { ...pattern(STATE_EASING), maxLength: EASING_MAX },
  },
  ['tint', 'lift', 'shadow', 'duration', 'easing'],
)

/** a space fly-through's vectors and poses (docs/spec/fly-through.md, 9.1) */
const spaceDistance = range(0, 10_000_000)
const spaceVector = list(at(10_000_000), { minItems: 3, maxItems: 3 })
const spacePose = {
  at: spaceVector,
  turn: list(at(3600), { minItems: 3, maxItems: 3 }),
  scale: range(0.01, 100),
}
const flyThroughName = { ...str, maxLength: 256 }
const flyThroughGlb = dataOr(GLB_DATA_URL, ['glb'])
const flyThroughBounds = obj(
  { center: list(finite, { minItems: 3, maxItems: 3 }), radius: positive },
  ['center', 'radius'],
)

/** a fly-through (docs/spec/fly-through.md, 1), as fly-through/sanitize.ts keeps it */
const flyThroughStop = obj(
  {
    gap: range(0, 1_000_000),
    duration: range(300, 6000),
    ease: {
      anyOf: [named(EASING_IDS), pattern(/^(steps|cubic-bezier|spring|back|elastic)\(.*\)$/)],
    },
    motion: oneOf(['straight', 'spin', 'bounce', 'burst']),
    pose: obj(
      {
        x: at(50000),
        y: at(50000),
        size: range(1, 50000),
        rx: at(3600),
        ry: at(3600),
        rz: at(3600),
      },
      ['x', 'y', 'size', 'rx', 'ry', 'rz'],
      true,
    ),
    poster: dataOr(/^data:image\/(png|jpeg|webp);base64,/, ['png', 'jpg', 'webp']),
    posterOf: str,
    bend: range(-1, 1),
    rise: at(3000),
    // a camera stop and zoom reveal (fly-through.md, 11.2 and 11.3)
    camera: { const: true },
    reveal: { const: true },
    board: obj(spacePose, ['at'], true),
    view: obj(
      { eye: spaceVector, target: spaceVector, fov: range(10, 100), roll: at(3600) },
      ['eye', 'target'],
      true,
    ),
    globe: obj(
      { lat: at(90), lon: at(180), alt: spaceDistance, name: flyThroughName },
      ['lat', 'lon'],
      true,
    ),
    shape: str,
  },
  [],
  true,
)
/** a background layer (docs/spec/fly-through.md, 11.1); unknown fields are kept */
const flyThroughLayer = obj({
  src: dataOr(/^data:image\/(png|jpeg|webp);base64,/, ['png', 'jpg', 'webp']),
  asset: str,
  colors: list({ ...str, maxLength: 64 }, { maxItems: 4 }),
  pieces: obj(
    {
      assets: list(str),
      every: range(20, 100_000),
      height: range(0.005, 4),
      lift: list(range(-2, 2), { minItems: 2, maxItems: 2 }),
    },
    ['assets', 'every', 'lift'],
  ),
  depth: range(0, 2),
  repeat: str,
  align: str,
  height: range(0.02, 4),
  lift: range(-1, 1),
  mirror: bool,
  opacity: range(0, 1),
  drift: range(-1, 1),
  name: flyThroughName,
})
const flyThroughBase = {
  slides: named(['scene', 'canvas', 'flat']),
  stops: { type: 'object', additionalProperties: flyThroughStop },
  seed: int(0, 2 ** 32 - 1),
  layers: list(flyThroughLayer, { maxItems: 12 }),
  assets: { type: 'object', additionalProperties: pattern(/<svg[\s>]/) },
  boards: {
    type: 'object',
    additionalProperties: obj(
      {
        x: at(1e6),
        y: at(1e6),
        rotation: at(180),
        scale: range(0.05, 20),
        fill: str,
        shape: str,
      },
      ['x', 'y'],
    ),
  },
  decorations: list(
    obj({ element: { $ref: '#/$defs/element' }, lift: range(0, 1000) }, ['element']),
    { maxItems: 200 },
  ),
  card: {
    anyOf: [{ type: 'null' }, obj({ fill: str, radius: range(0, 2000), shadow: bool })],
  },
  depth: { anyOf: [{ type: 'null' }, obj({ tilt: range(0, 20) })] },
  tiltAtRest: bool,
}
const stripItem = obj(
  {
    id: { type: 'string', minLength: 1 },
    stop: { type: 'string', minLength: 1 },
    dx: at(1_000_000),
    role: oneOf(['coin', 'block', 'hazard', 'step', 'gap', 'prop']),
    asset: str,
    w: { type: 'number', exclusiveMinimum: 0, maximum: 50000 },
    h: { type: 'number', exclusiveMinimum: 0, maximum: 50000 },
    y: at(50000),
    layer: oneOf(['far', 'mid', 'near', 'front']),
  },
  ['id', 'stop', 'dx', 'role'],
  true,
)
const theme = { type: 'string', minLength: 1 }
const spaceObject = {
  ...obj(
    {
      id: str,
      src: flyThroughGlb,
      body: { ...str, minLength: 1 },
      bounds: flyThroughBounds,
      name: flyThroughName,
      pose: obj(spacePose, ['at'], true),
      poses: {
        type: 'object',
        additionalProperties: obj({ ...spacePose, motion: str }, ['at'], true),
      },
      spin: at(3600),
    },
    ['id', 'pose'],
    true,
  ),
  oneOf: [obj({ src: true }, ['src']), obj({ body: true }, ['body'])],
}
const spaceColor = { ...str, maxLength: 64 }
const spaceEnvironment = obj(
  {
    field: object,
    theme: str,
    sky: str,
    fog: {
      anyOf: [
        { type: 'null' },
        obj({ color: spaceColor, near: spaceDistance, far: spaceDistance }, ['near', 'far'], true),
      ],
    },
    stars: range(0, 1),
    clouds: list(
      obj(
        {
          kind: str,
          count: range(1, 5000),
          spread: spaceVector,
          at: spaceVector,
          color: spaceColor,
        },
        ['kind'],
        true,
      ),
      { maxItems: 8 },
    ),
    light: obj({ sun: spaceVector, intensity: range(0, 10) }, [], true),
  },
  [],
  true,
)

export const FLY_THROUGH: Schema = {
  oneOf: [
    obj(
      {
        kind: { const: 'strip' },
        theme,
        ...flyThroughBase,
        ground: range(0.5, 0.95),
        scale: int(2, 8),
        hero: {
          anyOf: [
            { type: 'null' },
            obj(
              {
                asset: { type: 'string', minLength: 1 },
                height: range(1, 5000),
                frames: {
                  type: 'object',
                  additionalProperties: {
                    type: 'object',
                    additionalProperties: list(finite, { minItems: 6, maxItems: 6 }),
                  },
                },
              },
              ['asset'],
              true,
            ),
          ],
        },
        items: list(stripItem, { maxItems: 400 }),
      },
      ['kind', 'theme'],
      true,
    ),
    obj(
      {
        kind: { const: 'model' },
        src: flyThroughGlb,
        bounds: flyThroughBounds,
        name: flyThroughName,
        ...flyThroughBase,
      },
      ['kind', 'src', 'bounds'],
      true,
    ),
    obj(
      {
        kind: { const: 'road' },
        theme,
        ...flyThroughBase,
        field: object,
        width: { type: 'number', exclusiveMinimum: 0, maximum: 1_000_000 },
        foreground: { enum: ['skis', 'car', null] },
      },
      ['kind', 'theme'],
      true,
    ),
    obj(
      {
        kind: { const: 'space' },
        ...flyThroughBase,
        objects: list(spaceObject, { maxItems: 24 }),
        environment: spaceEnvironment,
        show: str,
        follow: range(0, 30),
      },
      ['kind'],
      true,
    ),
    // a canvas keeps fields it does not know (docs/spec/fly-through.md, 10.1)
    obj(
      {
        kind: { const: 'canvas' },
        ...flyThroughBase,
        plane: str,
      },
      ['kind'],
    ),
    // a fixed camera keeps fields it does not know too (docs/spec/fly-through.md, 13.1)
    obj(
      {
        kind: { const: 'fixed' },
        ...flyThroughBase,
        backdrop: str,
        objects: list(
          obj(
            {
              element: { $ref: '#/$defs/element' },
              states: {
                type: 'object',
                additionalProperties: obj({
                  x: at(1e6),
                  y: at(1e6),
                  width: range(0, 1e6),
                  height: range(0, 1e6),
                  rotation: at(3600),
                  opacity: range(0, 1),
                  fill: str,
                  color: str,
                }),
              },
            },
            ['element'],
          ),
          { maxItems: 200 },
        ),
      },
      ['kind'],
    ),
  ],
}

/** a page's own fields (types.ts Page) */
export const PAGE_VALUES: Record<string, Schema> = {
  background: fill,
  backgroundImage,
  height: range(50, LIMITS.pageHeight),
  name: str,
  notes: str,
  hidden: bool,
  hidesGraphics: bool,
  layout: str,
  advanceAfter: range(0, 86_400_000),
  transition: { ...transition(finite), required: ['effect', 'duration'] },
  transitionSound: sound,
  camera: obj(
    {
      move: named(CAMERA_MOVES),
      amount: range(0, 0.1),
      duration: range(0, 120_000),
      direction: oneOf(['right', 'left', 'up', 'down']),
    },
    ['move'],
  ),
  timeline: obj(
    {
      length: range(SCENE_MIN, SCENE_MAX),
      segments: list(obj({ start: range(0, SCENE_MAX), notes: str }, ['start']), { minItems: 1 }),
    },
    ['length', 'segments'],
  ),
  comments: list(
    obj(
      {
        id: str,
        author: str,
        text: str,
        at: str,
        x: at(50000),
        y: at(50000),
        parent: str,
        resolved: yes,
      },
      ['id', 'author', 'text', 'at', 'x', 'y'],
    ),
    { minItems: 1 },
  ),
  grain,
  autoLayout,
  responsive,
  flyThrough: FLY_THROUGH,
  // the first field above minor 0 (docs/spec/leaflets.md, File)
  fold: {
    ...obj(
      {
        type: oneOf(FOLD_TYPES),
        direction: { const: 'horizontal' },
        panels: list({ type: 'number', exclusiveMinimum: 0 }),
        side: { const: 'inside' },
      },
      ['type'],
    ),
    allOf: FOLD_TYPES.map((type) => ({
      if: { properties: { type: { const: type } } },
      then: {
        properties: {
          panels: {
            type: 'array',
            minItems: PANEL_COUNTS[type][0],
            maxItems: PANEL_COUNTS[type][1],
          },
        },
      },
    })),
  },
  post: obj(
    {
      date: pattern(/^\d{4}-\d{2}-\d{2}$/),
      author: str,
      category: str,
      tags: list(str),
      excerpt: str,
      draft: bool,
      slug: str,
    },
    ['date'],
    true,
  ),
}

/** a page's `app` fields */
export const APP_PAGE_VALUES: Record<string, Schema> = {
  role: named(PAGE_ROLES),
  custom,
  // the texture and ornaments the last whole style wrote (types-style.ts PageDecor)
  decor: { type: 'object', propertyNames: oneOf(DECOR_ITEMS), additionalProperties: str },
}

/** both colour schemes' roles as #rrggbb in lower case, every role in each */
const schemeSet = obj(
  Object.fromEntries(SCHEME_ROLES.map((r) => [r, pattern(/^#[0-9a-f]{6}$/)])),
  [...SCHEME_ROLES],
  true,
)
const name = { type: 'string', minLength: 1, maxLength: 256, pattern: '\\S' }

/** the document's own fields (types.ts ArtboardDocument) */
export const DOC_VALUES: Record<string, Schema> = {
  id: str,
  // a clip's score snapshot (docs/spec/video.md, 1): the `.gladmusic` file, shared in media/
  audio: list(obj({ score: dataOr(MUSIC_SCORE_URL, ['gladmusic']) }), {
    minItems: 1,
    maxItems: CLIPS_GUARD,
  }),
  captions: obj({
    cues: list(
      obj({ id: { type: 'string', minLength: 1 }, start: finite, end: finite, text: str }, [
        'id',
        'start',
        'end',
        'text',
      ]),
    ),
    style: object,
  }),
  colorScheme: obj(
    { light: schemeSet, dark: schemeSet, shown: { const: 'dark' }, map: object },
    ['light', 'dark'],
    true,
  ),
  customShows: list(obj({ id: str, name: str, pages: list(str) }, ['id', 'name', 'pages'])),
  show: obj({ loop: { const: true } }),
  recording: obj(
    {
      duration: atLeast0,
      voice: list(talkClip(VOICE)),
      camera: obj(
        {
          clips: list(talkClip(PICTURE)),
          corner: oneOf(TALK_CORNERS),
          size: oneOf(TALK_SIZES),
          shape: oneOf(TALK_SHAPES),
          place: {
            type: 'array',
            items: { type: 'number', minimum: 0, maximum: 1 },
            minItems: 2,
            maxItems: 2,
          },
          hidden: list(str),
        },
        ['clips'],
      ),
      slides: list(
        obj(
          {
            page: str,
            at: atLeast0,
            back: { const: true },
            zoom: { const: true },
            clicks: list(atLeast0),
            on: list(obj({ at: atLeast0, id: str }, ['at', 'id'])),
          },
          ['page', 'at'],
        ),
        { minItems: 1 },
      ),
      screens: list(
        obj({ at: atLeast0, end: atLeast0, color: oneOf(['black', 'white']) }, [
          'at',
          'end',
          'color',
        ]),
      ),
      ink: list(
        obj(
          {
            page: str,
            at: atLeast0,
            end: atLeast0,
            gone: atLeast0,
            d: str,
            highlighter: { const: true },
          },
          ['page', 'at', 'end', 'd'],
        ),
      ),
      laser: list(list(list({ type: 'number' }, { minItems: 3, maxItems: 3 }), { minItems: 1 })),
    },
    ['duration', 'slides'],
  ),
  film: object,
  fonts: obj(
    {
      embed: bool,
      scope: oneOf(FONT_EMBED_SCOPES),
      families: list(name, { maxItems: 256, uniqueItems: true }),
      files: list(
        obj(
          {
            family: name,
            style: oneOf(FACE_STYLES),
            src: dataOr(/^data:font\/(ttf|otf);base64,[A-Za-z0-9+/]*={0,2}$/, ['ttf', 'otf']),
          },
          ['family', 'style', 'src'],
          true,
        ),
        { minItems: 1, maxItems: 1024 },
      ),
    },
    ['embed'],
    true,
  ),
  // the common metadata and Office's three strings (docs/format/glad.md, Info)
  info: {
    ...obj(
      {
        ...METADATA_JSON_SCHEMA.properties,
        ...Object.fromEntries(
          OFFICE_INFO_FIELDS.map((f) => [f, { type: 'string', minLength: 1, maxLength: 4096 }]),
        ),
      },
      [],
      true,
    ),
    description: METADATA_JSON_SCHEMA.description,
    minProperties: 1,
  },
  layouts: list(
    obj(
      {
        id: str,
        name: str,
        placeholders: list(
          obj(
            {
              role: named(PLACEHOLDERS),
              x: finite,
              y: finite,
              width: finite,
              height: finite,
              fontSize: finite,
              fontWeight,
            },
            ['role', 'x', 'y', 'width', 'height', 'fontSize'],
          ),
        ),
      },
      ['id', 'name', 'placeholders'],
    ),
    { minItems: 1 },
  ),
  sections: list(
    obj(
      { id: str, name: { type: 'string', maxLength: LIMITS.name }, start: str, collapsed: bool },
      ['id', 'name', 'start'],
    ),
    { minItems: 1 },
  ),
  site: obj(
    {
      title: { type: 'string', maxLength: 120, pattern: '\\S' },
      description: { type: 'string', maxLength: 300, pattern: '\\S' },
      shareImage: sitePicture(),
      favicon: sitePicture(),
      lang: pattern(/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i),
      url: pattern(/^https?:\/\//i),
      form: obj(
        { action: pattern(/^(https?:|mailto:)/i), method: oneOf(['post', 'get']) },
        ['action'],
        true,
      ),
      standardPages: obj({ article: { const: true }, lists: { const: true } }, [], true),
      publish: obj(
        {
          cloudflare: obj(
            {
              account: pattern(/^[0-9a-f]{32}$/),
              name: pattern(/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/),
              address: pattern(/^https:\/\//),
            },
            ['account', 'name'],
            true,
          ),
          github: obj(
            {
              // empty: the project is chosen, the website not yet published
              repository: pattern(/^([A-Za-z0-9][A-Za-z0-9_-]{0,38}\/[A-Za-z0-9_.-]{1,100})?$/),
              branch: pattern(/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/),
              folder: pattern(/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/),
              astro: { const: true },
              hugo: { const: true },
              actions: { const: true },
            },
            ['repository'],
            true,
          ),
        },
        [],
        true,
      ),
    },
    [],
    true,
  ),
  flyThrough: FLY_THROUGH,
  theme: obj(
    {
      name: str,
      colors: obj(Object.fromEntries(THEME_SLOTS.map((s) => [s, hex6])), [...THEME_SLOTS]),
      fonts: obj({ major: fontFamily, minor: fontFamily }, ['major', 'minor']),
    },
    ['colors', 'fonts'],
  ),
}

/** a website's share picture or favicon: a picture data URL, or the media file it moved to */
function sitePicture(): Schema {
  return dataOr(/^data:image\/(png|jpeg|webp|gif|svg\+xml|x-icon|vnd\.microsoft\.icon)[;,]/i)
}

/** the document's `app` fields */
export const APP_DOC_VALUES: Record<string, Schema> = {
  defaultShape: obj(
    {
      fill,
      stroke: color,
      strokeWidth: atLeast0,
      strokeStyle: oneOf(['solid', 'dashed', 'dotted', 'dash-dot']),
      shadow,
    },
    [],
    true,
  ),
  design: obj(
    {
      items: { type: 'object', propertyNames: oneOf(DESIGN_ITEMS), additionalProperties: str },
      version: finite,
      photoColour: yes,
      imported: {
        type: 'object',
        propertyNames: oneOf(['colour', 'fonts', 'shapes']),
        additionalProperties: obj({ id: str, values: { type: ['object', 'array'] } }, [
          'id',
          'values',
        ]),
      },
      states: obj({ hover: stateLook, press: stateLook }, ['hover', 'press']),
    },
    ['items', 'version'],
  ),
  guides: list(obj({ orient: oneOf(['v', 'h']), pos: finite }, ['orient', 'pos']), {
    minItems: 1,
  }),
  motion: obj(
    {
      seed: { type: 'string', maxLength: 200 },
      family: { type: 'string', maxLength: 100 },
      palette: list(str, { maxItems: 16 }),
      version: finite,
      policy: oneOf(['never', 'hover-only', 'system', 'always']),
    },
    [],
    true,
  ),
  ramps: list(
    obj(
      { base: color, colors: list(color, { minItems: 5, maxItems: 9 }) },
      ['base', 'colors'],
      true,
    ),
    { minItems: 1, maxItems: 8 },
  ),
  template: { type: 'string', minLength: 1 },
}
