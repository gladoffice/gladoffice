// SPDX-License-Identifier: Apache-2.0
// Every field the op reference gives a list of values for refuses another value
// (docs/spec/agent-editors.md, Choices). The list comes from the reference itself, so a new
// op, or a new field of one, needs an instance here before this passes.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { openPptx, savePptx, type OpenedPptx, type SlideElement } from '@gladoffice/pptx-engine'
import { OP_DOCS } from '../../src/op-docs'
import { runTxn } from '../../src/ops/executor'
import { elementDurableId, type Op } from '../../src/ops/registry'
import '../../src/ops/index'

const FIXTURE = join(__dirname, '../../../pptx-engine/tests/fixtures/01_standard_business.pptx')
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const BOX = { x: 1_000_000, y: 1_000_000, cx: 3_000_000, cy: 2_000_000 }
const SHOW = { loop: true, showNarration: true, showAnimation: true, useTimings: true }
const NONSENSE = 'xyz'

const listed = (text: string): string[] =>
  [...text.matchAll(/"([^"]*)"/g)].map((m) => m[1]!).filter((v) => /^[A-Za-z][\w-]*$/.test(v))

/** `kind`, `stroke.cap`, `guides[].orient`: the fields a signature lists values for */
function signatureChoices(sig: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const parents: string[] = []
  let key = ''
  let values: string[] = []
  const flush = () => {
    if (values.length > 1) out.set([...parents, key].filter(Boolean).join('.'), values)
    values = []
  }
  for (const [token, name, value] of sig
    .split(' — ')[0]!
    .matchAll(/(\w+)\??:|"([^"]*)"|[{}[\],]/g)) {
    if (name) {
      flush()
      key = name
    } else if (value !== undefined) values.push(...listed(token))
    else if (token === '[') key += '[]'
    else if (token === '{') {
      flush()
      parents.push(key)
      key = ''
    } else if (token === '}') {
      flush()
      key = parents.pop() ?? ''
    } else if (token === ',') flush()
  }
  return out
}

/** The same from the reference's field tables. */
function tableChoices(body: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const line of body.split('\n')) {
    const [, fields, type] = line.split(/(?<!\\)\|/)
    if (!type || !/^\s*`"[^`]*"`(?: \(default\))?\s*(?:\/|or|,)\s*`"/.test(type)) continue
    const values = listed(type)
    if (values.length > 1) for (const f of fields!.split(',')) out.set(f.trim(), values)
  }
  return out
}

/** fields the reference tells of in prose only */
const IN_PROSE: [string, string, string[]][] = [
  ['setStroke', 'stroke.dash', ['sysDot']],
  ['setTableCell', 'paragraphs[].align', ['center']],
  ['addElement', 'kind', ['roundRect']],
  ['addElement', 'paragraphs[].align', ['center']],
  ['addElement', 'bodyPr.wrap', ['square']],
  ['addElement', 'bodyPr.anchor', ['ctr']],
  ['addElement', 'bodyPr.autoFit', ['shrink']],
  ['addTable', 'cellProps[][].anchor', ['ctr']],
  ['setShapeGeometry', 'prst', ['preset geometry']],
  ['setFont', 'font.underlineStyle', ['wavy']],
  ['setFont', 'font.strikeStyle', ['dbl']],
  ['setFont', 'font.cap', ['small']],
  ['editSmartArtNode', 'action', ['addAfter']],
  ['setSmartArtBranch', 'branch', ['standard']],
  ['setSmartArtLayout', 'layout', ['a layout of "addSmartArt"']],
  ['setSmartArtColors', 'colors', ['colorful']],
  ['setSmartArtStyle', 'style', ['moderate']],
  ['setShowSetup', 'setup.type', ['kiosk']],
]

const CHOICES: [string, string, string[]][] = [
  ...Object.entries(OP_DOCS).flatMap(([op, doc]) =>
    [...new Map([...tableChoices(doc.body), ...signatureChoices(doc.sig)])].map(
      // setChart's table lists the fields of its patch
      ([path, values]): [string, string, string[]] => [
        op,
        op === 'setChart' ? `patch.${path}` : path,
        values,
      ],
    ),
  ),
  ...IN_PROSE,
]

let bytes: Uint8Array
/** the elements of slide 0 that the instances use */
const el: Record<string, string> = {}

const instances = (): Record<string, Op> => {
  const at = (name: string) => ({ slide: 0, el: el[name] })
  const cell = [{ row: 0, col: 0 }]
  const text = [{ runs: [{ text: 'Text' }] }]
  return {
    setText: { op: 'setText', target: at('shape'), paragraphs: text },
    setTableCell: { op: 'setTableCell', target: at('table'), row: 0, col: 0, paragraphs: text },
    setFont: { op: 'setFont', target: at('shape'), font: { bold: true } },
    setShapeGeometry: { op: 'setShapeGeometry', target: at('shape') },
    editSmartArtNode: { op: 'editSmartArtNode', target: at('diagram'), node: [0] },
    setSmartArtBranch: { op: 'setSmartArtBranch', target: at('diagram'), node: [0] },
    setSmartArtLayout: { op: 'setSmartArtLayout', target: at('diagram') },
    setSmartArtColors: { op: 'setSmartArtColors', target: at('diagram') },
    setSmartArtStyle: { op: 'setSmartArtStyle', target: at('diagram') },
    setShowSetup: { op: 'setShowSetup', setup: SHOW },
    recolorDeck: { op: 'recolorDeck', palette: ['#0B1F3A', '#F5F7FA'] },
    addTable: {
      op: 'addTable',
      target: { slide: 0 },
      rows: 1,
      cols: 1,
      offset: BOX,
      cellProps: [[{}]],
    },
    setParagraphFormat: { op: 'setParagraphFormat', target: at('shape'), format: {} },
    setStroke: {
      op: 'setStroke',
      target: at('shape'),
      stroke: { color: '#112233', widthEmu: 12700 },
    },
    setTextAnchor: { op: 'setTextAnchor', target: at('shape') },
    setTextBodyProps: { op: 'setTextBodyProps', target: at('shape'), props: { numCol: 2 } },
    setLink: { op: 'setLink', target: at('shape'), link: { kind: 'action', action: 'endshow' } },
    flipElements: { op: 'flipElements', target: { slide: 0 }, els: [el.shape] },
    reorderElement: { op: 'reorderElement', target: at('shape') },
    setShapeCustomGeometry: {
      op: 'setShapeCustomGeometry',
      target: at('shape'),
      path: {
        w: 10,
        h: 10,
        cmds: [
          { op: 'M', pts: [0, 0] },
          { op: 'L', pts: [10, 10] },
        ],
      },
    },
    mergeShapes: { op: 'mergeShapes', target: { slide: 0 }, ids: [el.shape, el.shape2] },
    alignElements: {
      op: 'alignElements',
      target: { slide: 0 },
      els: [el.shape, el.shape2],
      mode: 'left',
    },
    distributeElements: {
      op: 'distributeElements',
      target: { slide: 0 },
      els: [el.shape, el.shape2, el.shape3],
      axis: 'horizontal',
    },
    addElement: {
      op: 'addElement',
      target: { slide: 0 },
      kind: 'textbox',
      offset: BOX,
      paragraphs: text,
    },
    addConnector: { op: 'addConnector', target: { slide: 0 }, from: el.shape, to: el.shape2 },
    addChart: {
      op: 'addChart',
      target: { slide: 0 },
      kind: 'bar',
      categories: ['a'],
      series: [{ name: 's', values: [1] }],
      offset: BOX,
    },
    setChart: { op: 'setChart', target: at('chart'), patch: { title: 'T' } },
    addSmartArt: {
      op: 'addSmartArt',
      target: { slide: 0 },
      layout: 'list',
      items: ['a', 'b'],
      offset: BOX,
    },
    convertSmartArt: { op: 'convertSmartArt', target: at('diagram') },
    addMedia: {
      op: 'addMedia',
      target: { slide: 0 },
      kind: 'video',
      bytes: 'AAAA',
      ext: 'mp4',
      offset: BOX,
    },
    addOleObject: {
      op: 'addOleObject',
      target: { slide: 0 },
      bytes: 'AAAA',
      ext: 'bin',
      icon: PNG,
      offset: BOX,
    },
    tableMerge: { op: 'tableMerge', target: at('table'), row: 0, col: 0 },
    tableStructure: { op: 'tableStructure', target: at('table'), index: 0 },
    setTableCellAnchor: { op: 'setTableCellAnchor', target: at('table'), row: 0, col: 0 },
    setTableCellTextDirection: {
      op: 'setTableCellTextDirection',
      target: at('table'),
      cells: cell,
    },
    setTableStyle: { op: 'setTableStyle', target: at('table'), firstRow: true },
    setBackground: {
      op: 'setBackground',
      target: { slide: 0 },
      kind: 'solid',
      color: '#112233',
      from: '#112233',
      to: '#445566',
      source: { bytes: PNG },
    },
    setTransition: { op: 'setTransition', target: { slide: 0 } },
    addAnimation: { op: 'addAnimation', target: at('shape'), effect: 'flyIn' },
    setViewSettings: { op: 'setViewSettings', guides: [{ pos: 100 }] },
    setPartGuides: {
      op: 'setPartGuides',
      part: 'ppt/slideMasters/slideMaster1.xml',
      guides: [{ pos: 100 }],
    },
    setMasterPlaceholder: {
      op: 'setMasterPlaceholder',
      master: 'notes',
      placeholder: 'hdr',
      visible: false,
    },
    setTransitionSound: { op: 'setTransitionSound', target: { slide: 0 } },
    setProperties: { op: 'setProperties', custom: { name: 'x' } },
    setHandoutSetup: { op: 'setHandoutSetup' },
    moveSection: { op: 'moveSection', id: el.section },
  }
}

/** a copy of the op with the field at `path` set, its parents made where they are missing */
function withField(op: Op, path: string, value: unknown): Op {
  const copy = structuredClone(op) as Record<string, unknown>
  const keys = path.replaceAll('[]', '.0').split('.')
  const last = keys.pop()!
  let at = copy
  for (const [i, key] of keys.entries())
    at = (at[key] ??= (keys[i + 1] ?? last) === '0' ? [] : {}) as Record<string, unknown>
  at[last] = value
  return copy as Op
}

const run = async (op: Op) => {
  const opened: OpenedPptx = await openPptx(bytes)
  return runTxn(opened, { ops: [op], isolation: 'per_op' })
}

beforeAll(async () => {
  const opened = await openPptx(new Uint8Array(readFileSync(FIXTURE)))
  const target = { slide: 0 }
  const shape = (x: number) => ({
    op: 'addElement',
    target,
    kind: 'rect',
    offset: { ...BOX, x: x * 1_500_000 },
  })
  const r = runTxn(opened, {
    ops: [
      shape(1),
      shape(2),
      shape(4),
      { op: 'addTable', target, rows: 3, cols: 3, offset: BOX },
      {
        op: 'addChart',
        target,
        kind: 'bar',
        categories: ['a'],
        series: [{ name: 's', values: [1] }],
        offset: BOX,
      },
      {
        op: 'addSmartArt',
        target,
        layout: 'hierarchy',
        items: ['a', 'b'],
        offset: BOX,
        real: true,
      },
      { op: 'addSection', atSlideIndex: 0, name: 'One' },
      { op: 'addSection', atSlideIndex: 1, name: 'Two' },
      { op: 'addSection', atSlideIndex: 3, name: 'Three' },
    ],
  })
  expect(r.failures ?? []).toEqual([])
  bytes = new Uint8Array(await savePptx(opened))
  const again = await openPptx(bytes)
  const elements = again.deck.slides[0]!.elements.slice(-6) as SlideElement[]
  for (const [i, name] of ['shape', 'shape2', 'shape3', 'table', 'chart', 'diagram'].entries())
    el[name] = elementDurableId(elements[i]!)!
  el.section = (r.records!.at(-1)!.after as { id: string }[])[1]!.id
})

describe('a field with a list of values', () => {
  it('is read from the reference', () => {
    const names = CHOICES.map(([op, path]) => `${op}.${path}`)
    for (const name of [
      'tableStructure.kind',
      'setStroke.stroke.cap',
      'setViewSettings.guides[].orient',
      'setText.paragraphs[].align',
    ])
      expect(names).toContain(name)
    expect(CHOICES.filter(([op]) => !instances()[op]).map(([op, path]) => `${op}.${path}`)).toEqual(
      [],
    )
  })

  it.each(CHOICES)('%s refuses another %s', async (op, path, values) => {
    const r = await run(withField(instances()[op]!, path, NONSENSE))
    const error = r.failures?.[0]?.error.split('Usage:')[0] ?? 'applied'
    expect(r.records ?? [], error).toEqual([])
    expect(
      values.some((v) => error.includes(v)),
      error,
    ).toBe(true)
  })
})
