// SPDX-License-Identifier: Apache-2.0
// SVG op catalog, part 1 (svg-ops.ts): the value schemas, the op definitions in catalog
// order, the guide groups and the catalog body.
import {
  signatureOf,
  type GuideTopic,
  type JsonSchema,
  type OpCatalogBody,
} from '@gladoffice/platform/op-catalog'
import type { AnimatableProperty, EasingPresetName } from '../model/types'
import { OCR_LANGUAGE_CODES } from '@gladoffice/i18n/ocr-languages'
import { MAX_PALETTE_COLORS, TRACE_PRESETS } from '@gladoffice/trace-wasm'
import { ARC_TYPES } from '../model/arc'
import { BLEND_MODES } from '../model/effects'
import { MARKER_KINDS } from '../model/markers'
import { BOOLEAN_MODES } from './boolean'
import { svgGuideTopics } from './guide'
import { SVG_INFO_DEF, SVG_INFO_OP, svgInfoEntry } from './info-op'

// ── value schemas ──────────────────────────────────────────────────────

const num = (description?: string, extra: JsonSchema = {}): JsonSchema => ({
  type: 'number',
  ...(description ? { description } : {}),
  ...extra,
})
const int = (description: string, extra: JsonSchema = {}): JsonSchema => ({
  type: 'integer',
  description,
  ...extra,
})
const bool = (description: string): JsonSchema => ({ type: 'boolean', description })
const text = (description: string, extra: JsonSchema = {}): JsonSchema => ({
  type: 'string',
  description,
  ...extra,
})
const ref = (what: string): JsonSchema => text(`${what} id`, { minLength: 1 })
const refs = (what: string, min = 1): JsonSchema => ({
  type: 'array',
  items: ref(what),
  minItems: min,
  description: `${what} ids`,
})
const newId: JsonSchema = text(
  'the new id (letters, digits, _ - . :); a free one is made when left out',
  { pattern: '^[A-Za-z_][A-Za-z0-9_.:-]{0,63}$' },
)
const color: JsonSchema = text('a colour #rrggbb or #rrggbbaa', {
  pattern: '^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$',
})
const rgb: JsonSchema = text('#rrggbb', { pattern: '^#[0-9a-fA-F]{6}$' })
const unit = (description: string): JsonSchema => num(description, { minimum: 0, maximum: 1 })
/** a coordinate or an offset: px, any value */
const px = (description?: string): JsonSchema =>
  num(description ? `px, any; ${description}` : 'px, any')
/** a size: px, at least 0 */
const size = (description?: string): JsonSchema =>
  num(description ? `px; ${description}` : 'px', { minimum: 0 })
const scale = num('multiple, any (negative flips), default 1')
const point: JsonSchema = {
  type: 'object',
  properties: { x: px(), y: px() },
  required: ['x', 'y'],
  additionalProperties: false,
}
const stops: JsonSchema = {
  type: 'array',
  minItems: 2,
  items: {
    type: 'object',
    properties: { offset: unit('0 to 1'), color, opacity: unit('0 to 1, default 1') },
    required: ['offset', 'color'],
    additionalProperties: false,
  },
}
const ownPoint = (description: string): JsonSchema => ({ ...point, description })
const gradient: JsonSchema = {
  type: 'object',
  description: "a linear gradient {from, to, stops} in the shape's own coordinates",
  properties: {
    type: { enum: ['linear'], description: 'optional' },
    from: ownPoint("the start, px in the shape's own coordinates"),
    to: ownPoint("the end, px in the shape's own coordinates"),
    stops,
  },
  required: ['from', 'to', 'stops'],
  additionalProperties: false,
}
const radialGradient: JsonSchema = {
  type: 'object',
  description:
    "a radial gradient {type:'radial', center, radius, focal?, stops} in the shape's own coordinates",
  properties: {
    type: { enum: ['radial'] },
    center: ownPoint("the end circle's centre, px in the shape's own coordinates"),
    radius: num('px, more than 0', { exclusiveMinimum: 0 }),
    focal: ownPoint(
      "where the first stop starts, px in the shape's own coordinates; default the centre",
    ),
    stops,
  },
  required: ['type', 'center', 'radius', 'stops'],
  additionalProperties: false,
}
const paint: JsonSchema = {
  anyOf: [{ enum: ['none'] }, color, gradient, radialGradient],
  description: '"none" (or null), a colour #rrggbb(aa) or a gradient (guide svg style)',
}
const strokeFields: JsonSchema = {
  type: 'object',
  description: 'the stroke fields to change; a new stroke starts black, 1 px',
  properties: {
    paint: {
      anyOf: [color, gradient, radialGradient],
      description: 'a colour, a linear gradient or a radial gradient',
    },
    width: num('px', { minimum: 0 }),
    cap: { enum: ['butt', 'round', 'square'] },
    join: { enum: ['miter', 'round', 'bevel'] },
    dash: { type: 'array', items: size(), description: 'dash and gap lengths, px' },
    dashOffset: px(),
  },
  additionalProperties: false,
}
const stroke: JsonSchema = {
  anyOf: [{ enum: ['none'] }, strokeFields],
  description: '"none" (or null) or the fields to change',
}
const shadowFields: JsonSchema = {
  type: 'object',
  description:
    'the shadow fields to change; a new shadow starts {x:0, y:4, blur:4, color:"#000000", opacity:0.35}',
  properties: {
    x: num('offset px', { minimum: -1000, maximum: 1000 }),
    y: num('offset px', { minimum: -1000, maximum: 1000 }),
    blur: num('standard deviation px', { minimum: 0, maximum: 100 }),
    color: rgb,
    opacity: unit('0 to 1'),
  },
  additionalProperties: false,
}
const shadow: JsonSchema = {
  anyOf: [{ enum: ['none'] }, shadowFields],
  description: '"none" or the fields to change',
}
const marker = (where: string): JsonSchema => ({
  enum: ['none', ...MARKER_KINDS],
  description: `the marker at ${where} of a stroked line, path or polygon`,
})
const EASING_PRESETS: EasingPresetName[] = [
  'easeInQuad',
  'easeOutQuad',
  'easeInOutQuad',
  'easeInCubic',
  'easeOutCubic',
  'easeInOutCubic',
  'easeInBack',
  'easeOutBack',
  'easeInOutBack',
  'easeOutBounce',
  'easeOutElastic',
]
const easing: JsonSchema = {
  anyOf: [
    { enum: ['linear', 'hold', ...EASING_PRESETS] },
    {
      type: 'array',
      items: num('fraction of the key interval: x1, x2 0 to 1, y1, y2 any'),
      minItems: 4,
      maxItems: 4,
      description: 'a cubic bezier [x1, y1, x2, y2]',
    },
  ],
  description:
    'how the value moves on to the next key: linear (default), hold, a preset name or a cubic bezier [x1, y1, x2, y2]',
}
const PROPERTIES: AnimatableProperty[] = [
  'x',
  'y',
  'rotation',
  'scaleX',
  'scaleY',
  'opacity',
  'fillColor',
  'strokeColor',
  'strokeWidth',
  'pathD',
  'dashOffset',
  'ikMix',
  'ikBend',
]
const property: JsonSchema = {
  enum: PROPERTIES,
  description:
    'a bone takes x, y, rotation and scaleX (its stretch, 1: none); an IK chain’s last bone also ikMix, ikBend',
}
const ikMix = unit('0 to 1, IK over FK')
const ikSoftness = size('ease-out near full reach')
const target: Record<string, JsonSchema> = {
  node: ref('the animated layer (or give bone)'),
  bone: ref('the animated bone (or give node)'),
}
const time: JsonSchema = num('ms from the start', { minimum: 0 })

/** An anchor of a path: its subpath and its place in it, both from 0 (as the d lists them). */
const anchorRef: Record<string, JsonSchema> = {
  subpath: int('subpath index, 0-based', { minimum: 0 }),
  index: int('anchor index in the subpath, 0-based', { minimum: 0 }),
}

/** An ellipse's arc (docs/spec/svg-editor.md, Shape handles). */
const arcSchema: Record<string, JsonSchema> = {
  startAngle: num('ellipse arc start, degrees clockwise from the right, any'),
  endAngle: num('ellipse arc end, degrees, any; equal angles: the whole ellipse'),
  arcType: { enum: [...ARC_TYPES], description: 'ellipse arc: slice (default), arc or chord' },
}

/** Fields every add op takes besides its geometry. */
const placement: Record<string, JsonSchema> = {
  id: newId,
  name: text('the layer name people see'),
  parent: ref('a group to add it to (default: the top level)'),
  index: int('0-based index among the parent’s layers from the back (0 = bottom); default on top', {
    minimum: 0,
  }),
  fill: paint,
  stroke,
  opacity: unit('0 to 1'),
  rotation: num('degrees, clockwise, any, about the shape’s anchor'),
  scaleX: scale,
  scaleY: scale,
}

/** a gallery shape's yellow-handle values */
const adjust: JsonSchema = {
  type: 'object',
  // PowerPoint's adjustment units: a share of the shape's reference length, or an angle
  additionalProperties: {
    type: 'number',
    description: 'a length 1/100000 (100000 = 100 %), an angle 1/60000° (5400000 = 90°), any',
  },
  description:
    'shape: its handles by name, PowerPoint units (lengths 1/100000; angles, as a pie\'s adj1 and adj2, 1/60000°), e.g. {"adj":25000}',
}

// ── the catalog ────────────────────────────────────────────────────────

export type SvgOpGroup = 'shapes' | 'style' | 'arrange' | 'path' | 'animate' | 'bones' | 'document'

interface OpDef {
  group: SvgOpGroup
  note: string
  fields: Record<string, JsonSchema>
  required?: string[]
  examples?: string[]
}

export const OPS = {
  // shapes
  addRect: {
    group: 'shapes',
    note: 'Add a rectangle; x, y is its top-left corner',
    fields: {
      ...placement,
      x: px(),
      y: px(),
      width: size(),
      height: size(),
      rx: size('corner radius'),
      ry: size('vertical corner radius, default rx'),
      artboard: bool('no paint; exports what lies in it, as `name`'),
    },
    required: ['x', 'y', 'width', 'height'],
    examples: ['{"op":"addRect","id":"sky","x":0,"y":0,"width":800,"height":600,"fill":"#bfe3ff"}'],
  },
  addEllipse: {
    group: 'shapes',
    note: 'Add an ellipse or circle around its centre cx, cy; with both angles an arc',
    fields: {
      ...placement,
      cx: px(),
      cy: px(),
      rx: size(),
      ry: size(),
      ...arcSchema,
    },
    required: ['cx', 'cy', 'rx', 'ry'],
    examples: [
      '{"op":"addEllipse","cx":200,"cy":200,"rx":80,"ry":80,"startAngle":30,"endAngle":330,"arcType":"slice","fill":"#f5c400"}',
    ],
  },
  addShape: {
    group: 'shapes',
    note: 'Add a shape of the gallery (star, heart, arrow, callout, flowchart…), kept parametric; x, y is its top-left corner',
    fields: {
      ...placement,
      shapeId: text('a gallery shape id, an everyday name or an OOXML preset (see How to)'),
      x: px(),
      y: px(),
      width: size('at most 10000000'),
      height: size('at most 10000000'),
      adjust: adjust,
    },
    required: ['shapeId', 'x', 'y', 'width', 'height'],
    examples: ['{"op":"addShape","shapeId":"star-5","x":100,"y":80,"width":200,"height":200}'],
  },
  addLine: {
    group: 'shapes',
    note: 'Add a line from x1, y1 to x2, y2 (stroked, no fill)',
    fields: { ...placement, x1: px(), y1: px(), x2: px(), y2: px() },
    required: ['x1', 'y1', 'x2', 'y2'],
  },
  addPolygon: {
    group: 'shapes',
    note: 'Add a polygon (or an open polyline) through points',
    fields: {
      ...placement,
      points: { type: 'array', items: point, minItems: 2 },
      closed: bool('default true; false makes a polyline'),
    },
    required: ['points'],
  },
  addPath: {
    group: 'shapes',
    note: 'Add a path from SVG path data d, placed at x, y',
    fields: { ...placement, d: text('SVG path data', { minLength: 1 }), x: px(), y: px() },
    required: ['d'],
    examples: [
      '{"op":"addPath","d":"M0 0 C40 -60 120 -60 160 0","x":100,"y":300,"fill":"none","stroke":{"paint":"#222222","width":4}}',
    ],
  },
  addText: {
    group: 'shapes',
    note: 'Add a line of text; x, y is the start of its baseline',
    fields: {
      ...placement,
      text: text('the text'),
      x: px(),
      y: px(),
      fontSize: num('px', { minimum: 1 }),
      fontFamily: text('a CSS font family'),
      fontWeight: int('CSS weight units, 100 to 900', { minimum: 1, maximum: 1000 }),
      align: { enum: ['start', 'middle', 'end'], description: 'where x is on the line' },
    },
    required: ['text', 'x', 'y'],
  },
  addImage: {
    group: 'shapes',
    note: 'Add an image from a data URL; x, y is its top-left corner',
    fields: {
      ...placement,
      href: text('a data:image/png, jpeg, gif, webp or svg+xml URL or "attachment:<n>"', {
        pattern: '^data:image/(png|jpeg|gif|webp|svg\\+xml)[;,]',
      }),
      x: px(),
      y: px(),
      width: size(),
      height: size(),
    },
    required: ['href', 'x', 'y', 'width', 'height'],
  },
  addGroup: {
    group: 'shapes',
    note: 'Add an empty group at x, y (fill it with moveInto)',
    fields: { ...placement, x: px(), y: px() },
  },
  update: {
    group: 'shapes',
    note: 'Change a layer’s geometry or text (the fields of its type)',
    fields: {
      id: ref('layer'),
      width: size('rectangle, image, shape (at most 10000000)'),
      height: size('rectangle, image, shape (at most 10000000)'),
      adjust,
      shapeId: text('shape: another gallery shape'),
      rx: size('rectangle corner radius, ellipse'),
      ry: size('rectangle vertical corner radius, ellipse'),
      ...arcSchema,
      x1: px('line start'),
      y1: px('line start'),
      x2: px('line end'),
      y2: px('line end'),
      points: { type: 'array', items: point, minItems: 2, description: 'polygon' },
      closed: bool('polygon'),
      text: text('text'),
      fontSize: num('text, px', { minimum: 1 }),
      fontFamily: text('text'),
      fontWeight: int('text, CSS weight units, 100 to 900', { minimum: 1, maximum: 1000 }),
      align: { enum: ['start', 'middle', 'end'], description: 'text' },
      href: text('image: a data:image URL', {
        pattern: '^data:image/(png|jpeg|gif|webp|svg\\+xml)[;,]',
      }),
    },
    required: ['id'],
  },
  remove: {
    group: 'shapes',
    note: 'Delete layers (a group with its contents) and their tracks',
    fields: { ids: refs('layer') },
    required: ['ids'],
  },
  duplicate: {
    group: 'shapes',
    note: 'Copy a layer (a group with its contents) above itself, moved by dx, dy',
    fields: { id: ref('layer'), newId, dx: px('default 10'), dy: px('default 10') },
    required: ['id'],
  },
  rename: {
    group: 'shapes',
    note: 'Rename a layer',
    fields: { id: ref('layer'), name: text('the new name') },
    required: ['id', 'name'],
  },
  setHidden: {
    group: 'shapes',
    note: 'Hide or show layers',
    fields: { ids: refs('layer'), hidden: bool('true hides') },
    required: ['ids', 'hidden'],
  },
  setLocked: {
    group: 'shapes',
    note: 'Lock or unlock layers on the canvas',
    fields: { ids: refs('layer'), locked: bool('true locks') },
    required: ['ids', 'locked'],
  },
  reorder: {
    group: 'shapes',
    note: 'Move a layer within its parent: to front, back, forward, backward or an index',
    fields: {
      id: ref('layer'),
      to: { enum: ['front', 'back', 'forward', 'backward'] },
      index: int('0-based index from the back (0 = bottom)', { minimum: 0 }),
    },
    required: ['id'],
  },
  group: {
    group: 'shapes',
    note: 'Wrap layers in a new group, keeping how they look',
    fields: { ids: refs('layer'), id: newId, name: text('the group name') },
    required: ['ids'],
  },
  ungroup: {
    group: 'shapes',
    note: 'Dissolve a group; its layers keep how they look',
    fields: { id: ref('group') },
    required: ['id'],
  },
  clip: {
    group: 'shapes',
    note: 'Make a clipping group: the top-most layer (a rectangle, ellipse, polygon, path or text) cuts the others',
    fields: { ids: refs('layer', 2), id: newId, name: text('the group name') },
    required: ['ids'],
  },
  releaseClip: {
    group: 'shapes',
    note: 'Release a clipping group: it stays a group and draws its clipping shape again',
    fields: { id: ref('clipping group') },
    required: ['id'],
  },
  mask: {
    group: 'shapes',
    note: 'Make an opacity mask: the top-most layer is not drawn and masks the others by its luminance (white shows, black hides) or alpha',
    fields: {
      ids: refs('layer', 2),
      id: newId,
      name: text('the group name'),
      mode: { enum: ['luminance', 'alpha'], description: 'default luminance' },
    },
    required: ['ids'],
    examples: ['{"op":"mask","ids":["photo","fade"],"mode":"luminance"}'],
  },
  releaseMask: {
    group: 'shapes',
    note: 'Release an opacity mask: it stays a group and draws its mask layer again',
    fields: { id: ref('masked group') },
    required: ['id'],
  },
  setMaskMode: {
    group: 'shapes',
    note: 'Set a masked group’s mode: luminance (white shows, black hides) or alpha (the mask’s opacity)',
    fields: { id: ref('masked group'), mode: { enum: ['luminance', 'alpha'] } },
    required: ['id', 'mode'],
  },
  moveInto: {
    group: 'shapes',
    note: 'Move layers into a group (or to the top level with null), keeping how they look',
    fields: {
      ids: refs('layer'),
      parent: {
        anyOf: [ref('group'), { type: 'null' }],
        description: 'a group id, or null for the top level',
      },
      index: int('0-based index from the back (0 = bottom); default on top', { minimum: 0 }),
    },
    required: ['ids', 'parent'],
  },
  // style
  setStyle: {
    group: 'style',
    note: 'Set the style of layers',
    fields: {
      ids: refs('layer'),
      fill: paint,
      stroke,
      opacity: unit('0 to 1'),
      blur: num('standard deviation, px; 0 removes it', {
        minimum: 0,
        maximum: 100,
      }),
      shadow,
      markerStart: marker('the first point'),
      markerEnd: marker('the last point'),
      blend: {
        enum: ['normal', ...BLEND_MODES],
        description: 'how the layer mixes with what is below',
      },
    },
    required: ['ids'],
    examples: [
      '{"op":"setStyle","ids":["sun"],"fill":"#ffcc00","stroke":{"paint":"#aa6600","width":3}}',
      '{"op":"setStyle","ids":["sun"],"fill":{"type":"radial","center":{"x":0,"y":0},"radius":40,"stops":[{"offset":0,"color":"#ffffff"},{"offset":1,"color":"#ff9900"}]}}',
    ],
  },
  setSwatch: {
    group: 'style',
    note: "Recolour an asset's swatch (svg_read swatches) and every use of it; its tones follow",
    fields: {
      swatch: text('id, or id.tone', { minLength: 1 }),
      color: rgb,
    },
    required: ['swatch', 'color'],
  },
  // arrange
  transform: {
    group: 'arrange',
    note: 'Set position (x, y or by dx, dy), rotation and scale of layers',
    fields: {
      ids: refs('layer'),
      x: px(),
      y: px(),
      dx: px('move by'),
      dy: px('move by'),
      rotation: num('degrees, clockwise, any'),
      scaleX: scale,
      scaleY: scale,
      ax: px('the pivot, own coordinates; set first, the layer stays put'),
      ay: px('the pivot'),
    },
    required: ['ids'],
    examples: ['{"op":"transform","ids":["ball"],"dx":40,"rotation":15,"scaleX":1.5}'],
  },
  align: {
    group: 'arrange',
    note: 'Align two or more layers to their common box',
    fields: {
      ids: refs('layer', 2),
      to: { enum: ['left', 'centerX', 'right', 'top', 'centerY', 'bottom'] },
    },
    required: ['ids', 'to'],
  },
  distribute: {
    group: 'arrange',
    note: 'Space three or more layers evenly by their centres',
    fields: { ids: refs('layer', 3), axis: { enum: ['horizontal', 'vertical'] } },
    required: ['ids', 'axis'],
  },
  // path
  setPath: {
    group: 'path',
    note: 'Replace the path data of a path',
    fields: { id: ref('path'), d: text('SVG path data', { minLength: 1 }) },
    required: ['id', 'd'],
  },
  toPath: {
    group: 'path',
    note: 'Turn rectangles, ellipses, lines and polygons into paths',
    fields: { ids: refs('layer') },
    required: ['ids'],
  },
  boolean: {
    group: 'path',
    note: 'Combine two or more shapes into one path (union, subtract, intersect, exclude)',
    fields: {
      ids: refs('shape', 2),
      mode: {
        enum: [...BOOLEAN_MODES],
        description: 'subtract takes the later shapes from the first',
      },
      id: newId,
      name: text('the path name (default: the first shape’s)'),
    },
    required: ['ids', 'mode'],
    examples: ['{"op":"boolean","ids":["a","b"],"mode":"union","id":"blob"}'],
  },
  reversePath: {
    group: 'path',
    note: 'Draw paths the other way round (an open path starts at its end)',
    fields: { ids: refs('path') },
    required: ['ids'],
  },
  simplifyPath: {
    group: 'path',
    note: 'Remove anchors of straight runs that lie within tolerance px of the line; curves stay',
    fields: {
      ids: refs('path'),
      tolerance: num('px, default 0.5', { minimum: 0.01, maximum: 100 }),
    },
    required: ['ids'],
  },
  breakPath: {
    group: 'path',
    note: 'Break a path at an anchor: an open subpath splits in two, a closed one opens there',
    fields: { id: ref('path'), ...anchorRef },
    required: ['id', 'subpath', 'index'],
  },
  joinPath: {
    group: 'path',
    note: 'Join two end anchors of open subpaths: one subpath’s two ends close it, else a line joins them',
    fields: {
      id: ref('path'),
      from: {
        type: 'object',
        properties: anchorRef,
        required: ['subpath', 'index'],
        additionalProperties: false,
      },
      to: {
        type: 'object',
        properties: anchorRef,
        required: ['subpath', 'index'],
        additionalProperties: false,
      },
    },
    required: ['id', 'from', 'to'],
  },
  offsetPath: {
    group: 'path',
    note: 'Grow paths’ filled area by distance px (negative shrinks), round, bevel or miter corners; curves are flattened within 0.1 px',
    fields: {
      ids: refs('path'),
      distance: num('px, own units', { minimum: -1000, maximum: 1000 }),
      join: { enum: ['round', 'bevel', 'miter'], description: 'corner style; default round' },
      miterLimit: num(
        'miter corners longer than this many times the distance are bevelled; default 4',
        {
          minimum: 1,
          maximum: 100,
        },
      ),
    },
    required: ['ids', 'distance'],
    examples: ['{"op":"offsetPath","ids":["logo"],"distance":4}'],
  },
  traceImage: {
    group: 'path',
    note: 'Trace an image layer into vector shapes, as Edit › Trace image does: one group per colour just above it, the image hidden unless keepOriginal. The image must be in the drawing before the batch',
    fields: {
      image: ref('image layer'),
      preset: {
        enum: [...TRACE_PRESETS],
        description: 'auto (default) picks the settings for the picture',
      },
      colors: int('a fixed colour count, 2 to 32', { minimum: 2, maximum: 32 }),
      keepOriginal: bool('keep the image visible'),
      // the Trace image dialog's settings over the preset's (trace-wasm settings.ts)
      mode: { enum: ['color', 'bw'] },
      detail: int('level, 0 to 100', { minimum: 0, maximum: 100 }),
      smoothness: int('level, 0 to 100', { minimum: 0, maximum: 100 }),
      corners: { enum: ['smooth', 'auto', 'sharp'] },
      layers: { enum: ['stacked', 'cutout'] },
      ignoreBackground: { enum: ['off', 'color'] },
      draw: { enum: ['fill', 'stroke', 'centerline'], description: 'centerline: mode bw' },
      perfectShapes: bool('default on'),
      gradients: bool('default off'),
      quality: { enum: ['low', 'medium', 'high'] },
      palette: {
        type: 'object',
        properties: {
          colors: { type: 'array', items: rgb, minItems: 1, maxItems: MAX_PALETTE_COLORS },
          strict: bool('only these colours'),
        },
        required: ['colors'],
        additionalProperties: false,
      },
      decimals: int('count of decimal places, 0 to 4, default 2', { minimum: 0, maximum: 4 }),
      keepText: bool(
        'lines read surely (OCR) in a font close to a GladOffice one become text layers in it, at their size, place and colour; other letters stay shapes. Some seconds a line; default off',
      ),
      language: {
        enum: [...OCR_LANGUAGE_CODES],
        description: "keepText: the text's main language, a Tesseract code (English is read too)",
      },
    },
    required: ['image'],
    examples: ['{"op":"traceImage","image":"photo","preset":"flat"}'],
  },
  // animate
  setTiming: {
    group: 'animate',
    note: 'Set the animation’s duration (ms), frame rate and loop',
    fields: {
      duration: num('ms', { minimum: 1 }),
      fps: int('frames per second', { minimum: 1, maximum: 240 }),
      loop: bool('default true; false plays once and holds the end (a reveal)'),
    },
  },
  setKeys: {
    group: 'animate',
    note: 'Set keyframes of a layer’s or a bone’s property (adds the track)',
    fields: {
      ...target,
      property,
      keys: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          properties: {
            time,
            value: {
              anyOf: [{ type: 'number' }, { type: 'string' }],
              description:
                'a number (any: px for x, y, strokeWidth, dashOffset; degrees for rotation; multiple for scaleX, scaleY; 0 to 1 for opacity); a colour #rrggbb(aa) for fillColor and strokeColor; path data for pathD',
            },
            easing,
          },
          required: ['time', 'value'],
          additionalProperties: false,
        },
      },
    },
    required: ['property', 'keys'],
    examples: [
      '{"op":"setKeys","node":"ball","property":"y","keys":[{"time":0,"value":100,"easing":"easeInQuad"},{"time":500,"value":400}]}',
    ],
  },
  moveKey: {
    group: 'animate',
    note: 'Move one keyframe to another time',
    fields: { ...target, property, time, to: time },
    required: ['property', 'time', 'to'],
  },
  setEasing: {
    group: 'animate',
    note: 'Set how existing keys move on to the next key, keeping their values (the curve editor’s handles)',
    fields: {
      ...target,
      property,
      times: { type: 'array', items: time, minItems: 1 },
      easing,
    },
    required: ['property', 'times', 'easing'],
    examples: [
      '{"op":"setEasing","node":"ball","property":"y","times":[0],"easing":[0.2,0,0.4,1]}',
    ],
  },
  removeKeys: {
    group: 'animate',
    note: 'Remove keyframes at the given times',
    fields: { ...target, property, times: { type: 'array', items: time, minItems: 1 } },
    required: ['property', 'times'],
  },
  removeTrack: {
    group: 'animate',
    note: 'Remove a whole track (every key of one property)',
    fields: { ...target, property },
    required: ['property'],
  },
  // bones
  addBone: {
    group: 'bones',
    note: 'Add a bone from its pivot to its tip (artboard px); no tip: a zero-length bone',
    fields: {
      id: newId,
      name: text('the bone name'),
      parent: ref('the parent bone (default: a root bone)'),
      from: { ...point, description: 'the pivot, artboard px' },
      to: { ...point, description: 'the tip, artboard px' },
    },
    required: ['from'],
    examples: [
      '{"op":"addBone","id":"spine","parent":"hip","from":{"x":400,"y":300},"to":{"x":400,"y":200}}',
    ],
  },
  setBone: {
    group: 'bones',
    note: 'Change a bone’s name or setup pose',
    fields: {
      id: ref('bone'),
      name: text('the bone name'),
      x: px('in the parent bone’s space'),
      y: px('in the parent bone’s space'),
      rotation: num('degrees, clockwise, any, relative to the parent bone'),
      length: size(),
      carry: bool(
        'default true: attached parts and child bones follow; false moves the bone alone',
      ),
    },
    required: ['id'],
  },
  removeBone: {
    group: 'bones',
    note: 'Delete a bone: children move up, parts are detached, its tracks and IK go',
    fields: { id: ref('bone') },
    required: ['id'],
  },
  reparentBone: {
    group: 'bones',
    note: 'Move a bone under another (or to the root with null), keeping its place',
    fields: {
      id: ref('bone'),
      parent: { anyOf: [ref('bone'), { type: 'null' }], description: 'a bone id or null' },
    },
    required: ['id', 'parent'],
  },
  attach: {
    group: 'bones',
    note: 'Attach layers to a bone; they move rigidly with it, or paths bend with bendWith too',
    fields: { ids: refs('layer'), bone: ref('bone'), bendWith: refs('bone', 0) },
    required: ['ids', 'bone'],
  },
  detach: {
    group: 'bones',
    note: 'Detach layers from their bones',
    fields: { ids: refs('layer') },
    required: ['ids'],
  },
  addIk: {
    group: 'bones',
    note: 'Add IK to a bone and its parent (a limb), with a new target bone at its tip: key the target, not the constraint',
    fields: {
      bone: ref('the chain’s last bone'),
      id: newId,
      target: { ...newId, description: 'the new target bone’s id (made when left out)' },
      oneBone: bool('true: the bone alone aims at the target'),
      mix: ikMix,
      softness: ikSoftness,
    },
    required: ['bone'],
    examples: ['{"op":"addIk","bone":"shin","id":"legIk","target":"foot"}'],
  },
  setIk: {
    group: 'bones',
    note: 'Set an IK’s own mix or softness',
    fields: { id: ref('IK constraint'), mix: ikMix, softness: ikSoftness },
    required: ['id'],
  },
  removeIk: {
    group: 'bones',
    note: 'Remove an IK constraint; its target bone stays',
    fields: { id: ref('IK constraint') },
    required: ['id'],
  },
  flipBend: {
    group: 'bones',
    note: 'Flip which way a two-bone IK limb bends',
    fields: { id: ref('IK constraint') },
    required: ['id'],
  },
  autoRig: {
    group: 'bones',
    note: 'Give a drawn person the standard rig (bones, attached parts, IK, motions) from layers named chest, head, upper-arm-l, forearm-l, hand-l (may be left out), thigh-l, shin-l, foot-l and the same with -r; hips, spine and neck too if drawn. The drawing has no bones yet and a side view faces right',
    fields: { view: { enum: ['side', 'front'], description: 'read off the feet when left out' } },
  },
  applyMotion: {
    group: 'bones',
    note: 'Key a motion of a rigged or pixel asset (svg_read motions: walk, run…), as the Motion menu does; the duration grows to fit; on a rig the other fields blend it with the keys there',
    fields: {
      motion: text('a motion id', { minLength: 1 }),
      at: num('ms, default 0', { minimum: 0 }),
      crossfade: num('ms to blend in (and out)', { minimum: 0 }),
      mask: {
        anyOf: [{ type: 'string' }, refs('rig bone')],
        description: 'upperBody, lowerBody or bone ids',
      },
      additive: bool('add its offsets to the keys there'),
      weight: unit('0 to 1, default 1'),
    },
    required: ['motion'],
    examples: ['{"op":"applyMotion","motion":"wave","at":1000,"mask":"upperBody","crossfade":300}'],
  },
  // document
  setArtboard: {
    group: 'document',
    note: 'Set the artboard size and background colour',
    fields: {
      width: num('px', { minimum: 1 }),
      height: num('px', { minimum: 1 }),
      background: color,
    },
    examples: ['{"op":"setArtboard","width":1080,"height":1080,"background":"#fff8ec"}'],
  },
  // the shared Info op (info-op.ts)
  [SVG_INFO_OP]: SVG_INFO_DEF,
  importLottie: {
    group: 'document',
    note: 'Replace the drawing with a Lottie (.json or .lottie) or a DragonBones 5.5+ skeleton (.json, or a .zip with its pictures), as File › Import Lottie does; read it again for its ids',
    fields: {
      file: text('"attachment:<index>" in the app, a file path on the command line', {
        minLength: 1,
      }),
    },
    required: ['file'],
  },
  replaceMarkup: {
    group: 'document',
    note: 'Replace the drawing with SVG markup, as Code mode’s Apply does; read it again for its ids',
    fields: { markup: text('the whole SVG document', { minLength: 1 }) },
    required: ['markup'],
  },
  importVector: {
    group: 'document',
    note: 'Replace the drawing with one page of an Illustrator (.ai) or PDF file, as File › Import Illustrator or PDF does; read it again for its ids',
    fields: {
      file: text('"attachment:<index>" in the app, a file path on the command line', {
        minLength: 1,
      }),
      page: int('1-based; the first when absent', { minimum: 1 }),
    },
    required: ['file'],
    examples: ['{"op":"importVector","file":"logo.ai","page":1}'],
  },
} satisfies Record<string, OpDef>

export type SvgOpName = keyof typeof OPS
export const SVG_OP_NAMES = Object.keys(OPS) as SvgOpName[]

const GROUPS: { name: SvgOpGroup; summary: string }[] = [
  { name: 'shapes', summary: 'add, change, remove, order, group and clip layers' },
  {
    name: 'style',
    summary: "fill, stroke, opacity, blur, drop shadow, blend mode, markers, an asset's swatches",
  },
  { name: 'arrange', summary: 'position, rotation, scale, anchor, align, distribute' },
  {
    name: 'path',
    summary:
      'path data, convert to path, boolean, reverse, simplify, break, join, offset, trace an image',
  },
  { name: 'animate', summary: 'duration, fps, keyframes and easing' },
  { name: 'bones', summary: "bones, attached parts, IK, an asset's motions" },
  {
    name: 'document',
    summary: 'artboard size and background, Info, Lottie import, replace with markup',
  },
]

export function opSchema(name: SvgOpName): JsonSchema {
  const def: OpDef = OPS[name]
  const required = new Set(def.required ?? [])
  // required fields first, so a signature reads {x, y, width, height, id?, …}
  const fields = Object.entries(def.fields).sort(
    ([a], [b]) => Number(required.has(b)) - Number(required.has(a)),
  )
  return {
    type: 'object',
    description: def.note,
    properties: { op: { const: name }, ...Object.fromEntries(fields) },
    required: ['op', ...(def.required ?? [])],
    additionalProperties: false,
  }
}

let cached: OpCatalogBody | undefined
/** The catalog without the CLI's fingerprint: one entry per op with its JSON schema. */
export function svgOpCatalogBody(): OpCatalogBody {
  cached ??= {
    domain: 'svg',
    groups: GROUPS.map((group) => ({
      ...group,
      ops: SVG_OP_NAMES.filter((name) => OPS[name].group === group.name),
    })),
    ops: SVG_OP_NAMES.map((name) => {
      if (name === SVG_INFO_OP) return svgInfoEntry()
      const def: OpDef = OPS[name]
      const schema = opSchema(name)
      return {
        op: name,
        group: def.group,
        signature: signatureOf(schema),
        note: def.note,
        schema,
        ...(def.examples ? { examples: def.examples } : {}),
      }
    }),
  }
  return cached
}

/** One guide topic per op group: its ops with their fields, and how to use them. */
export function svgGuide(shapeNote: string): GuideTopic[] {
  return svgGuideTopics(svgOpCatalogBody(), shapeNote)
}
