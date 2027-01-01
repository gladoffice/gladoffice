// SPDX-License-Identifier: Apache-2.0
/**
 * Each element type's own fields in the published JSON Schema of a `.glad` file
 * (glad-schema.ts), as the reader's checks keep them (gladoffice-file.ts `sanitizeBasics`
 * and `sanitizeExtras`, glad-chart.ts, form/glad.ts, model3d/glad.ts, video/model.ts,
 * text/runs.ts). The fields every element has are glad-schema-values.ts.
 */
import {
  CHART_MARKERS,
  CHART_STYLE_RANGES,
  NAV_STYLES,
  SKETCH_FILL_STYLES,
  STROKE_KINDS,
  STROKE_PARAMS,
} from '../types'
import { CHART_PALETTES } from '../chart/data'
import { NUMBER_STYLES } from '../text/list'
import { STRETCH_MAX, STRETCH_MIN } from '../text/axes'
import { TABLE_STYLES } from '../utils/table'
import { NEUTRAL_FILTERS } from '../types-image'
import { SHAPES } from '../data/shapes'
import {
  DIAGRAM_LAYOUTS,
  MAX_DIAGRAM_LEVEL,
  MAX_DIAGRAM_NODES,
  MAX_NODE_LINKS,
  NODE_KINDS,
} from '@gladoffice/diagram-core'
import { RATE_MAX, RATE_MIN } from '../video/model'
import { mapSpec } from '../map/glad-schema'
import { LIMITS } from './glad-limits'
import {
  autoLayout,
  ALIGNS,
  array,
  atLeast0,
  backgroundImage,
  bool,
  color,
  dataOr,
  fill,
  finite,
  flaglessPattern,
  fontFamily,
  fontWeight,
  gradient,
  int,
  linkUrl,
  list,
  mediaPath,
  obj,
  object,
  named,
  oneOf,
  pattern,
  PLACEHOLDERS,
  positive,
  range,
  str,
  strokeDash,
  VERTICAL_ALIGNS,
  yes,
  type Fields,
  type Schema,
} from './glad-schema-values'

const MAX = Number.MAX_VALUE
const fontStretch = range(STRETCH_MIN, STRETCH_MAX)
const baseline = oneOf(['none', 'super', 'sub'])
const textTransform = oneOf(['none', 'uppercase', 'lowercase', 'capitalize'])

/** a run's own style (text/runs.ts RUN_STYLE_KEYS), each kept only when well-formed */
const runStyle: Fields = {
  fontFamily,
  fontSize: { ...positive, maximum: 4000 },
  fontWeight,
  fontStretch,
  italic: bool,
  underline: bool,
  strike: bool,
  color,
  letterSpacing: finite,
  baseline,
  textTransform,
  href: {
    anyOf: [
      pattern(/^page:[\w-]+$/),
      pattern(/^show:(first|last|next|previous|last-viewed|end)$/),
      linkUrl,
    ],
  },
  highlight: color,
}
const paragraphs = list(
  obj(
    {
      runs: list(obj({ text: str, ...runStyle }, ['text'], true)),
      align: oneOf(ALIGNS),
      inherited: object,
      marker: object,
      // the reader keeps only `true` (right to left; absent: left to right)
      rtl: yes,
    },
    ['runs'],
  ),
  { minItems: 1 },
)
const textStyle: Fields = {
  fontFamily,
  fontSize: positive,
  fontWeight,
  color,
  align: oneOf(ALIGNS),
  lineHeight: finite,
  letterSpacing: finite,
  italic: bool,
  underline: bool,
  strike: bool,
}

const cellBorder = obj({ color, width: atLeast0, strokeDash }, ['color', 'width'])
const cell = obj(
  {
    text: str,
    paragraphs,
    fill,
    verticalAlign: oneOf(VERTICAL_ALIGNS),
    colSpan: int(2, MAX),
    rowSpan: int(2, MAX),
    merged: yes,
    borders: obj(
      Object.fromEntries(['top', 'right', 'bottom', 'left', 'tlToBr'].map((s) => [s, cellBorder])),
    ),
  },
  ['text'],
  true,
)

const styleRange = (key: keyof typeof CHART_STYLE_RANGES) =>
  range(CHART_STYLE_RANGES[key][0], CHART_STYLE_RANGES[key][1])
const text500 = { type: 'string', maxLength: LIMITS.name }
/** a chart's data and options, as `sanitizeChart` (glad-chart.ts) rebuilds them */
const chart = obj(
  {
    // the type and the lists' presence are the reader's gate (glad-schema.ts)
    type: true,
    grouping: oneOf(['clustered', 'stacked', 'percent']),
    categories: list(text500, { maxItems: LIMITS.chartCategories }),
    series: list(
      obj(
        {
          name: text500,
          values: list({ anyOf: [finite, { type: 'null' }] }),
          color,
          pointColors: list({ anyOf: [color, { type: 'null' }] }),
          plot: oneOf(['column', 'line']),
          secondary: bool,
        },
        ['name', 'values'],
        true,
      ),
      { maxItems: LIMITS.chartSeries },
    ),
    title: text500,
    legend: oneOf(['none', 'bottom', 'top', 'right', 'left']),
    threeD: bool,
    dataLabels: bool,
    dataLabelFmt: text500,
    valAxisFmt: text500,
    gridlines: bool,
    axisTitles: obj({ category: text500, value: text500 }, [], true),
    palette: oneOf(Object.keys(CHART_PALETTES)),
    fontFamily,
    background: color,
    style: int(1, 9),
    color,
    lineWidth: styleRange('lineWidth'),
    barRadius: styleRange('barRadius'),
    gapWidthPct: styleRange('gapWidthPct'),
    gridColor: color,
    fontSize: styleRange('fontSize'),
    marker: oneOf(CHART_MARKERS),
  },
  [],
  true,
)

const vec3 = list(finite, { minItems: 3, maxItems: 3 })
const capSize = obj({ length: finite, width: finite }, ['length', 'width'])
const alt = { type: 'string', maxLength: 2000 }
const LINE_CAPS = ['none', 'arrow', 'triangle', 'stealth', 'diamond', 'circle', 'square', 'bar']
const STROKE_STYLES = ['solid', 'dashed', 'dotted', 'dash-dot']
const COMPOUNDS = ['dbl', 'thickThin', 'thinThick', 'tri']
const strokeParams = obj(Object.fromEntries(STROKE_PARAMS.map((k) => [k, range(0, 1)])), [
  ...STROKE_PARAMS,
])
/** a hand-drawn fill: the reader keeps any finite numbers, the renderers clamp them */
const sketchFill = obj(
  {
    style: oneOf(SKETCH_FILL_STYLES),
    angle: finite,
    gap: finite,
    width: finite,
    roughness: finite,
  },
  ['style'],
)
const fourSides = (side: Schema) =>
  obj(Object.fromEntries(['l', 't', 'r', 'b'].map((k) => [k, side])), ['l', 't', 'r', 'b'])
const posInt = { type: 'integer', exclusiveMinimum: 0, maximum: MAX }
/** a picture of the document itself, a same-origin path or an empty frame; never remote */
const IMAGE_SRC = /(data:image\/[a-z0-9.+-]+[;,]|blob:|\/(?![/\\])|$)/i

/** each element type's fields, over ELEMENT_VALUES where a name means another thing */
export const TYPE_VALUES: Record<string, Fields> = {
  text: {
    ...textStyle,
    text: str,
    paragraphs,
    fontStretch,
    fontVariation: {
      type: 'object',
      minProperties: 1,
      propertyNames: { pattern: '^(?!wght$|wdth$|ital$)[A-Za-z0-9]{4}$' },
      additionalProperties: finite,
    },
    verticalAlign: oneOf(VERTICAL_ALIGNS),
    textTransform,
    baseline,
    autoHeight: bool,
    autofit: { const: 'shrink' },
    fontScale: { ...positive, maximum: 1 },
    lnSpcReduction: { type: 'number', minimum: 0, exclusiveMaximum: 1 },
    listStyle: oneOf(['none', 'bullet', 'number']),
    bulletChar: { type: 'string', pattern: '^[\\s\\S]$' },
    bulletColor: color,
    bulletSize: range(25, 400),
    numberStyle: oneOf(NUMBER_STYLES),
    numberStart: int(1, LIMITS.numberStart),
    vertical: oneOf(['vert', 'vert270', 'stacked']),
    columns: int(1, 16),
    columnGap: range(0, LIMITS.gap),
    navState: obj({ style: oneOf(NAV_STYLES), active: bool, color }, ['style']),
    warp: obj(
      {
        preset: pattern(/^text[A-Za-z0-9]{1,40}$/),
        adj: { ...object, additionalProperties: finite },
      },
      ['preset'],
    ),
    insets: fourSides(range(0, LIMITS.gap)),
    wrap: bool,
    field: oneOf(['slide-number', 'date']),
    fieldType: pattern(/^datetime(?:[1-9]|1[0-3])$/),
    footer: oneOf(['date', 'text', 'number']),
    placeholder: named(PLACEHOLDERS),
    calc: object,
  },
  table: {
    ...textStyle,
    padding: atLeast0,
    borderWidth: atLeast0,
    look: obj(
      { style: oneOf(Object.keys(TABLE_STYLES)), header: bool, banded: bool },
      ['style'],
      true,
    ),
    rtl: yes,
    styleId: str,
    ...Object.fromEntries(
      ['firstRow', 'lastRow', 'firstCol', 'lastCol', 'bandRow', 'bandCol'].map((k) => [k, bool]),
    ),
    pptxStyle: object,
    rows: list(obj({ height: finite, cells: list(cell) })),
  },
  image: {
    alt,
    src: {
      anyOf: [
        { type: 'string', pattern: `^(?![\\s\\S]*\\p{Cc})${flaglessPattern(IMAGE_SRC)}` },
        mediaPath(['png', 'jpg', 'webp', 'gif', 'svg', 'avif']),
      ],
    },
    cropX: finite,
    cropY: finite,
    cropScale: positive,
    radius: { anyOf: [{ const: 'circle' }, atLeast0] },
    flipH: bool,
    flipV: bool,
    filters: obj(
      Object.fromEntries(Object.keys(NEUTRAL_FILTERS).map((k) => [k, finite])),
      [],
      true,
    ),
    mask: named(SHAPES.map((s) => s.id)),
    stretch: fourSides({ type: 'number', exclusiveMinimum: -1, exclusiveMaximum: 1 }),
    zoom: obj({ kind: oneOf(['slide', 'section']), section: str, return: bool }, ['kind']),
    equation: str,
    naturalAspect: finite,
    borderWidth: finite,
    recolor: object,
    living: object,
    pixelated: bool,
  },
  shape: {
    shapeId: str,
    path: { ...pattern(/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]+$/), maxLength: 500000 },
    fillRule: { const: 'evenodd' },
    ink: yes,
    adjust: { ...object, additionalProperties: finite },
    fill,
    fillImage: backgroundImage,
    fillPattern: obj({ preset: pattern(/^[a-zA-Z0-9]{2,16}$/), fg: color, bg: color }, [
      'preset',
      'fg',
      'bg',
    ]),
    fillSketch: sketchFill,
    bevel: obj(
      { width: range(0, 2000), height: range(0, 2000), preset: pattern(/^[a-zA-Z]{1,16}$/) },
      ['width', 'height', 'preset'],
    ),
    stroke: color,
    strokeStyle: oneOf(STROKE_STYLES),
    strokeDash,
    strokeGradient: gradient,
    strokeCap: oneOf(['flat', 'round', 'square']),
    strokeJoin: oneOf(['round', 'bevel', 'miter']),
    strokeCompound: oneOf(COMPOUNDS),
    strokeKind: oneOf(STROKE_KINDS),
    strokeParams,
    strokePasses: { const: 2 },
    strokeFade: range(0, 1),
    flipH: bool,
    flipV: bool,
    swatch: object,
  },
  line: {
    connector: obj(
      {
        kind: oneOf(['straight', 'elbow', 'curved']),
        vertical: bool,
        bend: finite,
        flipH: bool,
        flipV: bool,
        start: obj({ id: str, site: int(0, 63) }, ['id', 'site']),
        end: obj({ id: str, site: int(0, 63) }, ['id', 'site']),
      },
      ['kind'],
    ),
    stroke: color,
    strokeStyle: oneOf(STROKE_STYLES),
    strokeDash,
    strokeCompound: oneOf(COMPOUNDS),
    strokeKind: oneOf(STROKE_KINDS),
    strokeParams,
    strokePasses: { const: 2 },
    startCap: oneOf(LINE_CAPS),
    endCap: oneOf(LINE_CAPS),
    startCapSize: capSize,
    endCapSize: capSize,
  },
  group: {
    alt,
    // a group takes no blend (blend its parts); its draw scale is never stored
    blend: false,
    drawScale: false,
    autoLayout,
    scaleContent: yes,
    honeycomb: obj({ columns: int(1, 24), gap: atLeast0 }, ['columns', 'gap'], true),
    diagram: obj(
      {
        layout: oneOf(DIAGRAM_LAYOUTS),
        rtl: bool,
        nodes: list(
          obj(
            {
              id: str,
              text: str,
              level: int(0, MAX_DIAGRAM_LEVEL),
              picture: str,
              kind: oneOf(NODE_KINDS.slice(1)),
              label: str,
              links: list(obj({ to: str, label: str }, ['to'], true), {
                maxItems: MAX_NODE_LINKS,
              }),
              collapsed: yes,
            },
            ['id', 'text', 'level'],
            true,
          ),
          { minItems: 1, maxItems: MAX_DIAGRAM_NODES },
        ),
      },
      ['layout', 'nodes'],
      true,
    ),
    diagramParts: { type: 'object', additionalProperties: str },
    assetSwatches: array,
    assetRig: object,
    assetFrames: object,
    assetFrame: str,
    pivot: list(finite, { minItems: 2, maxItems: 2 }),
    map: mapSpec,
  },
  chart: { alt, chart },
  media: {
    poster: dataOr(/^data:image\/(png|jpeg|webp|gif);/i, ['png', 'jpg', 'webp', 'gif']),
    loop: yes,
    volume: range(0, 1),
    duration: positive,
    fit: { const: 'cover' },
    // a video's framing (docs/spec/video.md, 11, Framing a clip): the ranges the reader keeps
    cropX: range(0, 1),
    cropY: range(0, 1),
    cropScale: range(1, 10),
    filters: obj(
      Object.fromEntries(Object.keys(NEUTRAL_FILTERS).map((k) => [k, finite])),
      [],
      true,
    ),
    clip: {
      ...obj(
        {
          offset: posInt,
          rate: { type: 'number', minimum: RATE_MIN, maximum: RATE_MAX, not: { const: 1 } },
          muted: yes,
          fadeIn: posInt,
          fadeOut: posInt,
          still: yes,
          voice: yes,
        },
        [],
        true,
      ),
      minProperties: 1,
    },
  },
  embed: { host: str, src: str, title: str, aspect: finite },
  form: {
    fieldName: str,
    value: str,
    placeholder: str,
    checked: bool,
    step: positive,
    min: finite,
    max: finite,
    options: list(str),
    fontFamily,
    fontSize: positive,
    fontWeight,
    color,
    fill: color,
    stroke: color,
    radius: atLeast0,
  },
  model3d: {
    bounds: obj({ center: vec3, radius: positive }, ['center', 'radius']),
    poster: dataOr(/^data:image\/(png|jpeg|webp);base64,/, ['png', 'jpg', 'webp']),
    posterOf: str,
    matrix: list(finite, { minItems: 16, maxItems: 16 }),
    pptx: object,
    interactive: yes,
    autoRotate: yes,
    turn: { type: 'number', minimum: -360, maximum: 360, not: { const: 0 } },
  },
  lightfield: {
    poster: dataOr(/^data:image\/png;base64,/, ['png']),
    posterOf: str,
  },
  // docs/spec/code-layer.md, 1
  code: {
    params: object,
    seek: yes,
    posterTime: atLeast0,
    posterOf: str,
  },
}
