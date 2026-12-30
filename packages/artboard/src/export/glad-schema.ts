// SPDX-License-Identifier: Apache-2.0
/**
 * The JSON Schema of a `.glad` file (docs/spec/architecture.md, Site metadata), made from
 * the tables `parseGladOfficeFile` checks a file against. A file it refuses fails the
 * schema, and so does a malformed optional value, which the reader resets or drops while it
 * opens the file (docs/spec/editors/design.md, The .glad file, Resets are named): the
 * optional fields' types and ranges are glad-schema-values.ts and glad-schema-doc.ts.
 */
import { CHART_TYPES } from '../chart/data'
import { FORM_CONTROLS } from '../types'
import { GLB_DATA_URL } from '../model3d/glb-url'
import { CODE_SRC } from '../code/glad'
import { COMMON_ELEMENT_FIELDS, DOC_FIELDS, ELEMENT_FIELDS, PAGE_FIELDS } from './glad-fields'
import {
  APP_ELEMENT_RULES,
  APP_ELEMENT_VALUES,
  ELEMENT_VALUES,
  fill,
  finite,
  flaglessPattern,
  mediaPath,
  positive,
  type Fields,
  type Schema,
} from './glad-schema-values'
import { APP_DOC_VALUES, APP_PAGE_VALUES, DOC_VALUES, PAGE_VALUES } from './glad-schema-doc'
import { TYPE_VALUES } from './glad-schema-types'
import { MUSIC_SCORE_URL } from '../video/model'

import { GLAD_FORMAT, GLAD_MINOR, GLAD_SCHEMA_VERSION } from './glad-version'
export { GLAD_FORMAT, GLAD_SCHEMA_VERSION, GLAD_MINOR }
export const GLAD_ELEMENT_TYPES = [
  'text',
  'image',
  'shape',
  'line',
  'group',
  'table',
  'chart',
  'media',
  'embed',
  'form',
  'model3d',
  'lightfield',
  'code',
] as const
export const GLAD_DOC_KINDS = ['deck', 'site', 'app', 'design', 'video'] as const
export const GLAD_MEDIA_KINDS = ['video', 'audio'] as const
export const GLAD_EMBED_KINDS = ['iframe', 'snippet'] as const
/** media plays from the document itself: a data URL of audio or video, or a blob URL */
/** a file inside the package (`media/<first 16 hex of its SHA-256>.<ext>`, glad-package.ts) */
const MEDIA_PATH = mediaPath()
export const GLAD_MEDIA_SRC = /^(data:(audio|video)\/[a-z0-9.+-]+(;[a-z0-9=-]+)*;base64,|blob:)/i
/** a stored music score: the `.gladmusic` file as a data URL (an optional field) */
export const GLAD_MUSIC_SCORE = MUSIC_SCORE_URL

export { flaglessPattern }

const element = { $ref: '#/$defs/element' }
/**
 * GladOffice's own fields at each level, which a file keeps in that level's `app` object
 * apart from the core fields (docs/spec/editors/design.md, The .glad file, App fields)
 */
export const APP_FIELDS = {
  doc: ['defaultShape', 'design', 'guides', 'motion', 'ramps', 'template'],
  page: ['custom', 'decor', 'role'],
  element: [
    'assetId',
    'assetIds',
    'assetPack',
    'custom',
    'deco',
    'generated',
    'ornamentKind',
    'picture',
    'pictureOrigin',
    'plateCorners',
    'role',
    'section',
    'slot',
  ],
} as const

/** a page file's name: `pages/<name>.json` (glad-files.ts) */
export const PAGE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

const withoutApp = (fields: readonly string[], app: readonly string[]) =>
  fields.filter((f) => !app.includes(f))
const ownApp = (fields: readonly string[], app: readonly string[]) =>
  app.filter((f) => fields.includes(f))

/**
 * the fields a level may have (glad-fields.ts) with their types and ranges (`true`: any
 * value), `extensions` a JSON object kept verbatim
 */
const known = (fields: readonly string[], values: Fields) =>
  Object.fromEntries(
    fields.map((f) => [f, f === 'extensions' ? { type: 'object' } : (values[f] ?? true)]),
  )
/** the values every element type shares, written once in `$defs` and referred to by each type */
const SHARED_REFS: Fields = Object.fromEntries(
  Object.keys(ELEMENT_VALUES).map((f) => [f, { $ref: `#/$defs/element-${f}` }]),
)
/** a level's `app` object: only its own GladOffice fields */
const appOf = (fields: readonly string[], values: Fields, rules?: Schema) => ({
  description: "GladOffice's own fields (template and style semantics, editor settings)",
  type: 'object',
  properties: known(fields, values),
  additionalProperties: false,
  ...(rules
    ? {
        dependentSchemas: Object.fromEntries(
          Object.entries(rules).filter(([field]) => fields.includes(field)),
        ),
      }
    : {}),
})
const when = (type: string, then: Record<string, unknown>) => ({
  if: { properties: { type: { const: type } } },
  then,
})

/**
 * the schema of a `.glad` package's JSON files, with `id` as its `$id` (the address it is
 * published at): the root is `document.json`, `#/$defs/page` a page file `pages/<name>.json`
 */
export function gladSchema(id?: string): Record<string, unknown> {
  const page = { $ref: '#/$defs/page' }
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    ...(id ? { $id: id } : {}),
    title: `GladOffice document (.glad, schema ${GLAD_SCHEMA_VERSION})`,
    description:
      "The JSON files of a .glad package (a ZIP or a folder: a stored mimetype entry first, then document.json, pages/<name>.json and media/ files; https://gladoffice.com/agents.md): a design, presentation, website, app or video made in GladOffice. The root describes document.json, whose pages list names each page's file in order; #/$defs/page describes a page file. A document, page or known element has only the fields this schema names (GladOffice's own in an app object, another tool's data in an extensions object, kept verbatim). GladOffice still opens a file with a malformed optional value: it resets the value to its default or drops it, and gladoffice design check names it.",
    type: 'object',
    required: ['schema', 'name', 'width', 'height', 'pages'],
    unevaluatedProperties: false,
    properties: {
      ...known(withoutApp(DOC_FIELDS, APP_FIELDS.doc), DOC_VALUES),
      format: { const: GLAD_FORMAT },
      schema: { const: GLAD_SCHEMA_VERSION },
      minor: {
        description: `the minor version (absent: 0); this schema describes minor ${GLAD_MINOR}`,
        type: 'integer',
        minimum: 0,
      },
      app: appOf(APP_FIELDS.doc, APP_DOC_VALUES),
      name: { type: 'string' },
      width: positive,
      height: positive,
      kind: {
        description:
          'deck opens in Slides, video in Video, site and app in Website & App, design in Design',
        enum: [...GLAD_DOC_KINDS],
      },
      pages: {
        description: 'the pages in order, each the name of its file pages/<name>.json',
        type: 'array',
        minItems: 1,
        uniqueItems: true,
        items: { type: 'string', pattern: PAGE_NAME.source },
      },
      masters: {
        description: "a deck's slide masters and layouts, each with its page inline",
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          required: ['id', 'name', 'kind', 'page'],
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            kind: { enum: ['master', 'layout'] },
            layout: { type: 'string' },
            ownBackground: { type: 'boolean' },
            hidesMaster: { type: 'boolean' },
            copyOf: {
              description: 'the layout it was copied from, and its element ids to their copies',
              type: 'object',
              required: ['id', 'elements'],
              properties: {
                id: { type: 'string' },
                elements: { type: 'object', additionalProperties: { type: 'string' } },
              },
            },
            page,
          },
        },
      },
    },
    $defs: {
      ...Object.fromEntries(Object.entries(ELEMENT_VALUES).map(([f, v]) => [`element-${f}`, v])),
      // each element type's fields as a def of its own, so a validator checks them in a
      // function of their own and the element's, called once per level of nested groups,
      // stays small (Ajv copies a def without a $ref into every place that refers to it:
      // inlined into each type, the shared values made the element's function too large for
      // 13 levels of groups on Node's stack)
      ...Object.fromEntries(
        Object.entries(ELEMENT_FIELDS).map(([type, fields]) => {
          const app = ownApp(fields, APP_FIELDS.element)
          const values = { ...SHARED_REFS, ...TYPE_VALUES[type] }
          return [
            `type-${type}`,
            {
              type: 'object',
              properties: {
                ...known(withoutApp(fields, APP_FIELDS.element), values),
                ...(app.length ? { app: appOf(app, APP_ELEMENT_VALUES, APP_ELEMENT_RULES) } : {}),
              },
            },
          ]
        }),
      ),
      page: {
        type: 'object',
        required: ['id', 'elements'],
        unevaluatedProperties: false,
        properties: {
          ...known(withoutApp(PAGE_FIELDS, APP_FIELDS.page), PAGE_VALUES),
          app: appOf(APP_FIELDS.page, APP_PAGE_VALUES),
          id: { type: 'string' },
          background: {
            description: 'a colour, or a gradient {type, angle, stops}; white when left out',
            ...fill,
          },
          elements: { type: 'array', items: element },
        },
      },
      element: {
        type: 'object',
        required: ['type', 'x', 'y', 'width', 'height'],
        unevaluatedProperties: false,
        properties: {
          type: { type: 'string' },
          x: finite,
          y: finite,
          width: finite,
          height: finite,
        },
        allOf: [
          {
            if: { properties: { type: { not: { enum: [...GLAD_ELEMENT_TYPES] } } } },
            then: {
              properties: {
                ...known(withoutApp(COMMON_ELEMENT_FIELDS, APP_FIELDS.element), SHARED_REFS),
                app: {
                  type: 'object',
                  properties: known(
                    ownApp(COMMON_ELEMENT_FIELDS, APP_FIELDS.element),
                    APP_ELEMENT_VALUES,
                  ),
                },
              },
              additionalProperties: true,
            },
          },
          ...Object.keys(ELEMENT_FIELDS).map((type) =>
            when(type, { $ref: `#/$defs/type-${type}` }),
          ),
          when('image', {
            description:
              'a picture; living, optional, makes it a Living Photo (docs/spec/living-photo.md, 2): {v: 1, seed, layers, masks?, horizon?, sun?}; a malformed one is cleaned or dropped, and it is kept as it is where Living Photo is off',
          }),
          when('group', {
            required: ['children'],
            properties: { children: { type: 'array', items: element } },
          }),
          when('table', {
            required: ['columns', 'rows'],
            properties: {
              columns: { type: 'array', minItems: 1, items: positive },
              rows: {
                type: 'array',
                minItems: 1,
                items: { type: 'object', required: ['height'], properties: { height: finite } },
              },
            },
          }),
          when('media', {
            required: ['kind', 'src', 'mimeType'],
            properties: {
              kind: { enum: [...GLAD_MEDIA_KINDS] },
              src: {
                anyOf: [{ type: 'string', pattern: flaglessPattern(GLAD_MEDIA_SRC) }, MEDIA_PATH],
              },
              mimeType: { type: 'string' },
              music: {
                description:
                  "background music's piece, name, score (the library's when added, or edited) and trim",
                type: 'object',
                required: ['name'],
                properties: {
                  piece: { type: 'string' },
                  name: { type: 'string' },
                  edited: { const: true },
                  score: {
                    anyOf: [
                      { type: 'string', pattern: flaglessPattern(GLAD_MUSIC_SCORE) },
                      mediaPath(['gladmusic']),
                    ],
                  },
                  trim: {
                    type: 'object',
                    required: ['start', 'end', 'fadeIn', 'fadeOut', 'length'],
                    properties: {
                      start: { ...finite, minimum: 0 },
                      end: finite,
                      fadeIn: { ...finite, minimum: 0 },
                      fadeOut: { ...finite, minimum: 0 },
                      length: finite,
                    },
                    additionalProperties: false,
                  },
                },
                additionalProperties: false,
              },
            },
          }),
          when('embed', {
            description:
              'content from another site: code is the embed code the site gives (an https iframe, or a script snippet); a code GladOffice refuses is kept as an empty placeholder',
            required: ['kind', 'code'],
            properties: {
              kind: { enum: [...GLAD_EMBED_KINDS] },
              code: { type: 'string' },
            },
          }),
          when('model3d', {
            description:
              'a 3D model (docs/spec/scene3d-embed.md): src is the GLB as a data URL or its media/ path, camera an orbit camera in degrees and metres, poster its picture',
            required: ['src', 'camera'],
            properties: {
              src: {
                anyOf: [{ type: 'string', pattern: flaglessPattern(GLB_DATA_URL) }, MEDIA_PATH],
              },
              camera: {
                type: 'object',
                required: ['azimuth', 'elevation', 'distance', 'fov', 'target'],
                properties: {
                  azimuth: { type: 'number', minimum: -180, exclusiveMaximum: 180 },
                  elevation: { type: 'number', minimum: -89, maximum: 89 },
                  distance: { type: 'number', minimum: 1e-4, maximum: 1e7 },
                  fov: { type: 'number', minimum: 5, maximum: 120 },
                  target: { type: 'array', minItems: 3, maxItems: 3, items: finite },
                },
              },
            },
          }),
          when('lightfield', {
            description:
              'a light field (docs/spec/video.md, 14): field is {layers, camera?, bloom?, exposure?, flash?, background?, seed?, still?, speed?, keys?}, speed scales the field clock (0.25 to 4, default 1); its numbers clamped to their ranges; a field with no layer drops the element; poster its picture',
            required: ['field'],
            properties: {
              field: {
                type: 'object',
                required: ['layers'],
                properties: { layers: { type: 'array', minItems: 1, maxItems: 8 } },
              },
            },
          }),
          when('code', {
            description:
              'a code element (docs/spec/code-layer.md): src is its script as a media/ .js file (or a text/javascript data URL), runtime canvas2d or webgl2 (another name is kept and never run), params the values the script reads, seek true when it draws any moment on request, posterTime the seconds its poster shows; it runs sandboxed with no network, and its poster stands in wherever it cannot',
            required: ['src', 'runtime'],
            properties: {
              src: {
                anyOf: [{ type: 'string', pattern: flaglessPattern(CODE_SRC) }, mediaPath(['js'])],
              },
              runtime: { type: 'string' },
            },
          }),
          when('form', {
            required: ['control', 'label'],
            properties: {
              control: { enum: [...FORM_CONTROLS] },
              label: { type: 'string' },
            },
          }),
          when('chart', {
            required: ['chart'],
            properties: {
              chart: {
                type: 'object',
                required: ['type', 'categories', 'series'],
                properties: {
                  type: { enum: [...CHART_TYPES] },
                  categories: { type: 'array' },
                  series: { type: 'array', minItems: 1 },
                },
              },
            },
          }),
        ],
      },
    },
  }
}
