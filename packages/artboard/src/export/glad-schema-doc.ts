// SPDX-License-Identifier: Apache-2.0
/**
 * The types and ranges of a `.glad` document's and page's optional fields in the published
 * JSON Schema (glad-schema.ts), as the reader's checks keep them (gladoffice-file.ts
 * `sanitizeExtras`, glad-fonts.ts, glad-info.ts, site/settings.ts); the element fields are
 * glad-schema-values.ts.
 */
import { DESIGN_ITEMS, SCHEME_ROLES } from '../types'
import { PAGE_ROLES } from '../roles'
import { THEME_SLOTS } from '../utils/theme'
import { MAX_CLIPS, MUSIC_SCORE_URL } from '../video/model'
import { FACE_STYLES } from '@gladoffice/platform/font-embed'
import { DOC_INFO_FIELDS } from '@gladoffice/ooxml-repair/doc-info-fields'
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
  list,
  obj,
  object,
  oneOf,
  pattern,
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

/** a page's own fields (types.ts Page) */
export const PAGE_VALUES: Record<string, Schema> = {
  background: fill,
  backgroundImage,
  height: range(50, 50000),
  name: str,
  notes: str,
  hidden: bool,
  layout: str,
  advanceAfter: range(0, 86_400_000),
  transition: { ...transition(finite), required: ['effect', 'duration'] },
  transitionSound: sound,
  camera: obj(
    {
      move: oneOf(['drift', 'push-in', 'pull-out', 'depth-parallax']),
      amount: range(0, 0.1),
      duration: range(0, 120_000),
      direction: oneOf(['right', 'left', 'up', 'down']),
    },
    ['move'],
  ),
  comments: list(
    obj({ id: str, author: str, text: str, at: str, x: at(50000), y: at(50000) }, [
      'id',
      'author',
      'text',
      'at',
      'x',
      'y',
    ]),
    { minItems: 1 },
  ),
  grain,
  autoLayout,
  responsive,
}

/** a page's `app` fields */
export const APP_PAGE_VALUES: Record<string, Schema> = { role: oneOf(PAGE_ROLES), custom }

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
  createdAt: finite,
  updatedAt: finite,
  // a clip's score snapshot (docs/spec/video.md, 1): the `.gladmusic` file, shared in media/
  audio: list(obj({ score: dataOr(MUSIC_SCORE_URL, ['gladmusic']) }), {
    minItems: 1,
    maxItems: MAX_CLIPS,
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
  film: object,
  fonts: obj(
    {
      embed: bool,
      subset: bool,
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
  info: {
    ...obj(
      Object.fromEntries(
        DOC_INFO_FIELDS.map((f) => [f, { type: 'string', minLength: 1, maxLength: 4096 }]),
      ),
      [],
      true,
    ),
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
              role: oneOf(PLACEHOLDERS),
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
    obj({ id: str, name: { type: 'string', maxLength: 500 }, start: str, collapsed: bool }, [
      'id',
      'name',
      'start',
    ]),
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
    },
    [],
    true,
  ),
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
