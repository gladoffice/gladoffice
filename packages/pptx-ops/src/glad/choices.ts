// SPDX-License-Identifier: Apache-2.0
/**
 * The fields whose values upstream's validators leave to the engine, where a value it does not
 * know falls into a default (an unknown tableStructure kind deleted a column) or is written
 * into the file as it is (docs/spec/agent-editors.md, Choices).
 */
import { isPresetShapeType, type NewChartKind } from '@gladoffice/pptx-engine'
import { GuidedError, type Op } from '../ops/registry'

/** the compiler keeps this complete: every kind the engine writes */
const CHART_KINDS = Object.keys({
  bar: 1,
  barStacked: 1,
  barPercentStacked: 1,
  line: 1,
  lineStacked: 1,
  linePercentStacked: 1,
  lineNoMarkers: 1,
  lineStackedNoMarkers: 1,
  linePercentStackedNoMarkers: 1,
  lineMarkers: 1,
  lineStackedMarkers: 1,
  linePercentStackedMarkers: 1,
  area: 1,
  areaStacked: 1,
  areaPercentStacked: 1,
  pie: 1,
  doughnut: 1,
  scatter: 1,
  scatterMarkers: 1,
  scatterSmoothMarkers: 1,
  scatterSmooth: 1,
  scatterStraightMarkers: 1,
  scatterStraight: 1,
  bubble: 1,
  bubble3D: 1,
  stockHLC: 1,
  stockOHLC: 1,
  radar: 1,
  surface3D: 1,
  surfaceWireframe3D: 1,
  contour: 1,
  contourWireframe: 1,
  comboBarLine: 1,
  comboBarLinePrimary: 1,
  comboBarLineSecondary: 1,
  comboAreaColumn: 1,
  pie3D: 1,
  bar3D: 1,
  bar3DStacked: 1,
  bar3DPercentStacked: 1,
  bar3DStandard: 1,
  line3D: 1,
  area3D: 1,
  area3DStacked: 1,
  area3DPercentStacked: 1,
  waterfall: 1,
  funnel: 1,
  treemap: 1,
  sunburst: 1,
  boxWhisker: 1,
  histogram: 1,
  pareto: 1,
} satisfies Record<NewChartKind, 1>)

const LINE_KINDS = ['line', 'lineArrow', 'lineArrowDouble', 'lineBent', 'lineCurved']
const BAR_DIR = ['bar', 'col']
const PARAGRAPHS = {
  'paragraphs[].align?': ['left', 'center', 'right', 'justify'],
  'paragraphs[].bullet?': ['char', 'number', 'blip', 'none'],
}

/** Per op, the field's path (`?`: may be left out) and its values. */
export const CHOICES: Record<string, Record<string, readonly string[]>> = {
  setText: PARAGRAPHS,
  setTableCell: PARAGRAPHS,
  addElement: {
    ...PARAGRAPHS,
    'bodyPr.wrap?': ['square', 'none'],
    'bodyPr.anchor?': ['t', 'ctr', 'b'],
  },
  setParagraphFormat: {
    'format.align?': PARAGRAPHS['paragraphs[].align?'],
    'format.bullet?': PARAGRAPHS['paragraphs[].bullet?'],
  },
  setStroke: {
    'stroke.dash?': [
      'solid',
      'dot',
      'dash',
      'lgDash',
      'dashDot',
      'lgDashDot',
      'lgDashDotDot',
      'sysDash',
      'sysDot',
      'sysDashDot',
      'sysDashDotDot',
    ],
    'stroke.cap?': ['flat', 'rnd', 'sq'],
    'stroke.compound?': ['sng', 'dbl', 'thickThin', 'thinThick', 'tri'],
    'stroke.join?': ['round', 'bevel', 'miter'],
  },
  addTable: { 'cellProps[][].anchor?': ['t', 'ctr', 'b'] },
  addChart: {
    kind: [...CHART_KINDS, 'column'],
    'barDir?': BAR_DIR,
    'dataSource?': ['user', 'document', 'search', 'sample'],
  },
  setChart: { 'patch.kind?': CHART_KINDS, 'patch.barDir?': BAR_DIR },
  tableMerge: { kind: ['merge-right', 'merge-down', 'merge-range', 'split'] },
  tableStructure: { kind: ['insert-row', 'delete-row', 'insert-col', 'delete-col'] },
  moveSection: { dir: ['up', 'down'] },
}

/** the values at a path, with `[]` every entry of a list */
function valuesAt(from: unknown, keys: string[]): unknown[] {
  if (from == null) return [from]
  if (!keys.length) return [from]
  const [key, ...rest] = keys
  if (key === '[]') return Array.isArray(from) ? from.flatMap((v) => valuesAt(v, rest)) : []
  return valuesAt((from as Record<string, unknown>)[key!], rest)
}

export function requireChoices(op: Op): void {
  for (const [spec, choices] of Object.entries(CHOICES[op.op] ?? {})) {
    const path = spec.replace('?', '')
    for (const value of valuesAt(op, path.replaceAll('[]', '.[]').split('.')))
      if (value == null ? path === spec : !choices.includes(value as string))
        throw new GuidedError(
          `op "${op.op}": "${path}" must be one of ${choices.join(', ')}, got ${JSON.stringify(value)}.`,
        )
  }
  // written into prstGeom as it is, and PowerPoint repairs a file with an unknown one
  if (op.op === 'addElement' && typeof op.kind === 'string' && op.kind) {
    if (op.kind !== 'textbox' && !LINE_KINDS.includes(op.kind) && !isPresetShapeType(op.kind))
      throw new GuidedError(
        `op "addElement": "kind" must be "textbox", a line (${LINE_KINDS.join(', ')}) or a preset geometry such as rect, roundRect, ellipse, rightArrow, got ${JSON.stringify(op.kind)}.`,
      )
  }
}
