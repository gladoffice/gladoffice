// SPDX-License-Identifier: Apache-2.0
/**
 * The JSON Schema of a `.glad` file (docs/spec/architecture.md, Site metadata), made from
 * the tables `parseGladOfficeFile` checks a file against: a file the schema accepts
 * opens, one it rejects does not. Only what decides that is a constraint here. Every
 * other field is optional, and the reader resets or drops a malformed optional value
 * instead of refusing the file, so the schema leaves such values alone: it never
 * rejects a file GladOffice opens.
 */
import { CHART_TYPES } from '../chart/data'
import { FORM_CONTROLS } from '../types'
import { GLB_DATA_URL } from '../model3d/glb-url'
import { DOC_FIELDS, ELEMENT_FIELDS, PAGE_FIELDS } from './glad-fields'

/**
 * the major version (`schema`) of the `.glad` files this version reads and writes; a file
 * of another major is refused (docs/format/README.md, Versions and extensions)
 */
export const GLAD_SCHEMA_VERSION = 6
/**
 * the minor version this version knows (`minor`, absent: 0, not written when 0); a file of
 * a higher minor opens with the fields this version does not know dropped, read-only
 */
export const GLAD_MINOR = 0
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
] as const
export const GLAD_DOC_KINDS = ['deck', 'site', 'app', 'design', 'video'] as const
export const GLAD_MEDIA_KINDS = ['video', 'audio'] as const
export const GLAD_EMBED_KINDS = ['iframe', 'snippet'] as const
/** media plays from the document itself: a data URL of audio or video, or a blob URL */
/** a file inside the package (`media/<first 16 hex of its SHA-256>.<ext>`, glad-package.ts) */
const MEDIA_PATH = { type: 'string', pattern: '^media/[0-9a-f]{16}\\.[a-z0-9]{1,10}$' }
export const GLAD_MEDIA_SRC = /^(data:(audio|video)\/[a-z0-9.+-]+(;[a-z0-9=-]+)*;base64,|blob:)/i
/** background music's edited score: the `.gladmusic` file as a data URL (an optional field) */
export const GLAD_MUSIC_SCORE =
  /^data:application\/vnd\.gladoffice\.music\+json;base64,[A-Za-z0-9+/]*={0,2}$/

/**
 * A JSON Schema `pattern` (ECMA-262, no flags) that matches what `re` matches: for a
 * case-insensitive expression each letter outside a class becomes `[xX]`, and `a-z`
 * inside a class `a-zA-Z`. Enough for the simple expressions above.
 */
export function flaglessPattern(re: RegExp): string {
  if (/[^iu]/.test(re.flags)) throw new Error(`unsupported flags ${re.flags}`)
  const source = re.source
  if (!re.flags.includes('i')) return source
  let out = ''
  let inClass = false
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!
    if (c === '\\') {
      if (/[a-zA-Z]/.test(source[i + 1] ?? '')) throw new Error('unsupported escape')
      out += c + source[++i]
    } else if (inClass) {
      if (c === ']') inClass = false
      if (source.startsWith('a-z', i)) {
        out += 'a-zA-Z'
        i += 2
      } else if (/[a-zA-Z]/.test(c)) out += c.toLowerCase() + c.toUpperCase()
      else out += c
    } else if (c === '[') {
      inClass = true
      out += c
    } else if (/[a-zA-Z]/.test(c)) out += `[${c.toLowerCase()}${c.toUpperCase()}]`
    else out += c
  }
  return out
}

/** a number the reader takes: JSON reads 1e999 as Infinity, which it refuses */
const finite = { type: 'number', minimum: -Number.MAX_VALUE, maximum: Number.MAX_VALUE }
const positive = { type: 'number', exclusiveMinimum: 0, maximum: Number.MAX_VALUE }
const element = { $ref: '#/$defs/element' }
/**
 * GladOffice's own fields at each level, which a file keeps in that level's `app` object
 * apart from the core fields (docs/spec/editors/design.md, The .glad file, App fields)
 */
export const APP_FIELDS = {
  doc: ['defaultShape', 'design', 'guides', 'motion', 'ramps', 'template'],
  page: ['custom', 'role'],
  element: [
    'assetId',
    'assetPack',
    'custom',
    'deco',
    'generated',
    'ornamentKind',
    'picture',
    'pictureOrigin',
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

/** the fields a level may have (glad-fields.ts), `extensions` a JSON object kept verbatim */
const known = (fields: readonly string[]) =>
  Object.fromEntries(fields.map((f) => [f, f === 'extensions' ? { type: 'object' } : true]))
/** a level's `app` object: only its own GladOffice fields */
const appOf = (fields: readonly string[]) => ({
  description: "GladOffice's own fields (template and style semantics, editor settings)",
  type: 'object',
  properties: known(fields),
  additionalProperties: false,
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
      "The JSON files of a .glad package (a ZIP or a folder: a stored mimetype entry first, then document.json, pages/<name>.json and media/ files; https://gladoffice.com/agents.md): a design, presentation, website, app or video made in GladOffice. The root describes document.json, whose pages list names each page's file in order; #/$defs/page describes a page file. A document, page or element has only the fields this schema names (GladOffice's own in an app object, another tool's data in an extensions object, kept verbatim). GladOffice still opens a file with a malformed optional value: it resets the value to its default or drops it, and gladoffice design check names it.",
    type: 'object',
    required: ['schema', 'name', 'width', 'height', 'pages'],
    unevaluatedProperties: false,
    properties: {
      ...known(withoutApp(DOC_FIELDS, APP_FIELDS.doc)),
      schema: { const: GLAD_SCHEMA_VERSION },
      minor: {
        description: `the minor version (absent: 0); this schema describes minor ${GLAD_MINOR}`,
        type: 'integer',
        minimum: 0,
      },
      app: appOf(APP_FIELDS.doc),
      name: { type: 'string' },
      width: positive,
      height: positive,
      kind: {
        description: `${GLAD_DOC_KINDS.join(', ')}; deck opens in Slides, video in Video, the others in Design. Another value is dropped.`,
        examples: [...GLAD_DOC_KINDS],
      },
      pages: {
        description: 'the pages in order, each the name of its file pages/<name>.json',
        type: 'array',
        minItems: 1,
        uniqueItems: true,
        items: { type: 'string', pattern: PAGE_NAME.source },
      },
      masters: {
        type: 'array',
        items: { type: 'object', properties: { page } },
      },
    },
    $defs: {
      page: {
        type: 'object',
        required: ['id', 'elements'],
        unevaluatedProperties: false,
        properties: {
          ...known(withoutApp(PAGE_FIELDS, APP_FIELDS.page)),
          app: appOf(APP_FIELDS.page),
          id: { type: 'string' },
          background: {
            description:
              'a colour, or a gradient {type, angle, stops}; white when left out, and another value becomes white',
            type: ['string', 'object', 'array'],
          },
          elements: { type: 'array', items: element },
        },
      },
      element: {
        type: 'object',
        required: ['type', 'x', 'y', 'width', 'height'],
        unevaluatedProperties: false,
        properties: {
          type: { enum: [...GLAD_ELEMENT_TYPES] },
          x: finite,
          y: finite,
          width: finite,
          height: finite,
        },
        allOf: [
          ...Object.entries(ELEMENT_FIELDS).map(([type, fields]) => {
            const app = ownApp(fields, APP_FIELDS.element)
            return when(type, {
              properties: {
                ...known(withoutApp(fields, APP_FIELDS.element)),
                ...(app.length ? { app: appOf(app) } : {}),
              },
            })
          }),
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
                  azimuth: finite,
                  elevation: finite,
                  distance: finite,
                  fov: finite,
                  target: { type: 'array', minItems: 3, maxItems: 3, items: finite },
                },
              },
            },
          }),
          when('lightfield', {
            description:
              'a light field (docs/spec/video.md, 14): field is {layers, camera?, bloom?, exposure?, flash?, background?, seed?, still?, keys?}, its numbers clamped to their ranges; a field with no layer drops the element; poster its picture',
            required: ['field'],
            properties: {
              field: {
                type: 'object',
                required: ['layers'],
                properties: { layers: { type: 'array', minItems: 1, maxItems: 8 } },
              },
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
