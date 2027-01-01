// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-export-lifecycle.md, What an export leaves out: every kind of node the schema has
// comes out of every export as its words, and what the editor draws besides is marked
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, expect, it } from 'vitest'
import { getSchema, type JSONContent } from '@tiptap/core'
import { DOMSerializer } from '@tiptap/pm/model'
import type { Run, TableModel } from '@gladoffice/docx-engine'
import { inlineEquationNodeJson, latexParserReady } from '@gladoffice/docs-core/editor/equation'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { textboxSubExtensions } from '@gladoffice/docs-core/editor/extensions/inline-nodes'
import { exportContent } from '@gladoffice/docs-core/export-content'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import { setBodyFieldResults } from '@gladoffice/docs-core/editor/layout-field-decos'
import {
  EQUATION,
  everyExport,
  exported,
  letters,
  lettersOf,
  opened,
  walkWords,
} from './export-harness'

beforeAll(async () => {
  setModuleLang('en')
  await latexParserReady
})

const PICTURE = 'data:image/png;base64,iVBORw0KGgo='
const text = (value: string): JSONContent => ({ type: 'text', text: value })
const line = (...content: object[]) => ({ type: 'docParagraph', content }) as JSONContent
const kept = (attrs: object): JSONContent => ({ type: 'docProtected', attrs })
const cell = (...content: object[]) => ({ type: 'docTableCell', content })
const table = (...cells: object[]) =>
  ({ type: 'docTable', content: [{ type: 'docTableRow', content: cells }] }) as JSONContent

const gone = { kind: 'del', author: 'Ann' } as const
const del = { del: { author: 'Ann' } }
const equation = inlineEquationNodeJson('x+y').attrs!
const math = { omml: String(equation.omml) }
/** a run of each kind, and three that no export has */
const runs = [
  { text: 'Run' },
  { text: 'x+y', math },
  { text: 'base', ruby: { rt: 'over', xml: '<w:ruby/>' } },
  { text: '', xeTerm: 'TERM' },
  { text: '', image: { dataUrl: PICTURE, xml: '' } },
  { text: 'GONE', ...del },
  { text: 'SECRET', vanish: true, vanishOwn: true },
  { text: '7', noteRef: { kind: 'footnote', id: '9', hidden: true } },
  { text: 'end' },
] as unknown as Run[]
const RUNS = 'Runxybaseoverend'
const boxes = (more = {}) => [{ paras: [{ runs }], widthPx: 90, heightPx: 40, ...more }]
const formula = { tokens: ['x', '+', 'y'], omml: math.omml }
const chart = {
  title: 'Sales',
  categories: ['CATEGORY'],
  series: [{ name: 'Sales', values: [41] }],
  kind: 'bar',
}
const emptyField = { instrField: 'MERGEFIELD NAME', fldXml: '<w:r/>' }
const caption = { kind: 'text', left: 'Caption 1' }
const placed = { widthPx: 90, heightPx: 40 }
const diagram = { ...placed, shapes: [{ xPx: 0, yPx: 0, wPx: 9, hPx: 9, texts: ['Shape'] }] }
const model = (more: Partial<TableModel> = {}): TableModel => ({
  rows: [[{ paras: [], richParas: [{ runs }] }, { paras: ['Plain'] }]],
  ...more,
})

/** Each kind of node with the words it stands for. A new kind, or a new content of a kept block,
 * fails the first test until it has its own here. */
const KINDS: Record<string, [JSONContent, words: string][]> = {
  text: [[line(text('Words')), 'Words']],
  hardBreak: [[line(text('One'), { type: 'hardBreak' }, text('two')), 'Onetwo']],
  docParagraph: [[line(text('Line')), 'Line']],
  docHeading: [
    [{ type: 'docHeading', attrs: { level: 1 }, content: [text('Head')] }, 'Head'],
    [
      {
        type: 'docHeading',
        attrs: { paraMarkDel: '{"author":"Ann"}' },
        content: [{ ...text('GONE'), marks: [{ type: 'del', attrs: { author: 'Ann' } }] }],
      },
      '',
    ],
  ],
  docListItem: [[{ type: 'docListItem', attrs: { numId: '1' }, content: [text('Item')] }, 'Item']],
  docNoteRef: [
    [line(text('Noted'), { type: 'docNoteRef', attrs: { kind: 'footnote', id: '1' } }), 'Noted1'],
  ],
  docXeMark: [
    [line(text('Marked'), { type: 'docXeMark', attrs: { term: 'TERM' } }), 'Marked'],
    // a field without a result: its label is no word
    [line(text('Dear'), { type: 'docXeMark', attrs: { kept: emptyField } }), 'Dear'],
  ],
  docEqLayout: [
    [
      line({
        type: 'docEqLayout',
        attrs: { base: 'ab', layout: { kind: 'combine', a: 'a', b: 'b' } },
      }),
      'ab',
    ],
    [
      line({
        type: 'docEqLayout',
        attrs: { base: 'c', layout: { kind: 'enclose', a: '\u25cb', b: 'c' } },
      }),
      'c',
    ],
  ],
  docRuby: [[line({ type: 'docRuby', attrs: { base: 'base', rt: 'over' } }), 'baseover']],
  docInlineMath: [
    [line(text('Sum'), { type: 'docInlineMath', attrs: equation }), 'Sumxy'],
    // no LaTeX and no MathML: its parts
    [line({ type: 'docInlineMath', attrs: { text: 'a+b' } }), 'ab'],
  ],
  docInlineImage: [
    [line(text('Pictured'), { type: 'docInlineImage', attrs: { dataUrl: PICTURE } }), 'Pictured'],
  ],
  docTable: [[table(cell(line(text('Cell'))), cell(line(text('two')))), 'Celltwo']],
  docTableRow: [
    [
      {
        type: 'docTable',
        content: [
          { type: 'docTableRow', attrs: { rowRevision: gone }, content: [cell(line(text('ROW')))] },
          { type: 'docTableRow', content: [cell(line(text('Row')))] },
        ],
      },
      'Row',
    ],
  ],
  docTableCell: [[table(cell(line(text('A')), line(text('B')))), 'AB']],
  docTableHeader: [[table({ type: 'docTableHeader', content: [line(text('Header'))] }), 'Header']],
  docNestedTable: [
    [table(cell({ type: 'docNestedTable', attrs: { model: model() } })), RUNS + 'Plain'],
    [
      table(
        cell({
          type: 'docNestedTable',
          attrs: {
            model: {
              rows: [
                [{ paras: ['ROW'] }],
                [{ paras: ['Row'] }, { paras: ['CELL'], cellRevision: gone }],
              ],
              rowRevisions: [gone, null],
            },
          },
        }),
      ),
      'Row',
    ],
  ],
  docCellBoxes: [
    [
      table(cell({ type: 'docCellBoxes', attrs: { boxes: boxes() } }, line(text('In')))),
      RUNS + 'In',
    ],
  ],
  docProtected: [
    [kept({ label: 'Field (DOCPROPERTY)', previewText: 'Preview' }), 'Preview'],
    [kept({ label: 'Section break paragraph' }), ''],
    [kept({ label: 'Field end marker' }), ''],
    [kept({ label: 'Embedded object', oleProgId: 'Excel.Sheet.12', imageDataUrl: PICTURE }), ''],
    [kept({ blockType: 'image', imageDataUrl: PICTURE, imageWrap: 'square-left' }), ''],
    [kept({ blockType: 'image', brokenImage: true, previewText: 'ALT' }), ''],
    [kept({ blockType: 'image', imageDataUrl: PICTURE, imageLeadingText: ' ' }), ''],
    [kept({ decorative: true }), ''],
    [kept({ invisibleMarker: true, anchorLine: {} }), ''],
    [kept({ blockType: 'table', table: model() }), RUNS + 'Plain'],
    [kept({ textboxes: boxes(), strayRuns: runs }), RUNS + RUNS],
    [kept({ textboxes: boxes({ floating: true }), anchorLine: {} }), RUNS],
    [kept({ textboxes: boxes({ floating: true }) }), RUNS],
    [kept({ textboxes: boxes({ readOnly: true }) }), RUNS],
    [kept({ fieldDisplay: { kind: 'text', left: 'Field' } }), 'Field'],
    [kept({ fieldDisplay: { kind: 'text', left: 'GONE', deleted: true } }), ''],
    [kept({ fieldDisplay: { kind: 'tocLine', num: '1', left: 'Title', right: '7' } }), '1Title7'],
    [kept({ fieldDisplay: { kind: 'tocLine', left: 'GONE', right: '7', deleted: true } }), ''],
    [kept({ fieldDisplay: { kind: 'pageBreak' } }), ''],
    [kept({ fieldDisplay: { kind: 'pageBreak' }, previewText: 'Beside\nit' }), 'Besideit'],
    [kept({ formulaDisplay: { ...formula, mathml: equation.mathml } }), 'xy'],
    [kept({ formulaDisplay: { tokens: ['a', '+', 'b'] } }), 'ab'],
    [kept({ chartDisplay: chart, previewText: 'Sales' }), 'Sales'],
    [kept({ chartDisplay: chart, fieldDisplay: caption }), 'SalesCaption1'],
    [
      kept({ chartDisplay: chart, fieldDisplay: { ...caption, beforeDrawing: true } }),
      'Caption1Sales',
    ],
    [kept({ diagramDisplay: diagram, previewText: 'Shape' }), 'Shape'],
  ],
}

/** the contents of a kept block: the attributes the editor draws words from */
const isContent = (attr: string) => /(?:Display|Runs|Text|boxes|^table|^label)$/.test(attr)

const samples = Object.entries(KINDS).flatMap(([kind, list]) =>
  list.map(([node, words], i) => ({ name: `${kind} ${i + 1}`, node, words })),
)

it('every kind of node, and every content of a kept block, has its words here', () => {
  const { nodes } = getSchema(editorExtensions)
  expect(Object.keys(nodes).filter((name) => name !== 'doc' && !KINDS[name])).toEqual([])
  const given = new Set(KINDS.docProtected!.flatMap(([node]) => Object.keys(node.attrs!)))
  const contents = Object.keys(nodes.docProtected!.spec.attrs!).filter(isContent)
  expect(contents.length).toBeGreaterThan(8)
  expect(contents.filter((attr) => !given.has(attr))).toEqual([])
})

it("a text box's editor knows every kind of node a line can hold", () => {
  const inline = Object.values(getSchema(editorExtensions).nodes).filter((type) => type.isInline)
  const known = getSchema(textboxSubExtensions).nodes
  expect(inline.map((type) => type.name).filter((name) => !known[name])).toEqual([])
})

/** Elements drawn empty that are the document's, or that a later step fills. */
const EMPTY = [
  'br, img, col, colgroup',
  // a row's or line's own box, and a table's cell
  'p, tr, td, th, .doc-textbox-para, .cell-clip, .cell-vert',
  // a rule, a shape without text, the place of a chart's drawing
  '.doc-rule-line, .doc-diagram-shape, .doc-chart-canvas',
  // a kept block or note mark with nothing to show here
  '.doc-protected, [data-note-ref]',
  // a field without a result
  '[data-field-label]',
  // the MathML goes in after the drawing
  'svg, svg *, math *, .doc-formula-math',
].join()

// the empty line at an anchor is of the editor too: the box it holds the place of is written
const CONTROLS =
  'button, input, select, textarea, [draggable], [class*="handle"], [tabindex], .doc-anchor-strut'

function unmarkedControls(root: Element): string[] {
  return [...root.querySelectorAll('*')]
    .filter((el) => !el.closest('[data-not-exported]') && !el.matches('svg, svg *'))
    .filter(
      (el) =>
        (el.matches(CONTROLS) &&
          !el.matches('.ProseMirror, img, .doc-protected, .doc-inline-img')) ||
        (!el.matches(EMPTY) && !el.hasChildNodes()),
    )
    .map((el) => (el.cloneNode(false) as Element).outerHTML)
}

/** The signs drawn without the mark that are not among the words; a contents line's leader is. */
function unmarkedSigns(root: Element, words: string): string[] {
  const drawn = root.cloneNode(true) as Element
  drawn
    .querySelectorAll('[data-not-exported], math, svg, .doc-toc-dots')
    .forEach((el) => el.remove())
  return [...drawn.textContent!.replace(/[\p{L}\p{N}\s]/gu, '')].filter((c) => !words.includes(c))
}

it.each(samples)('$name is its words in every export', async ({ node, words }) => {
  const notes = { footnotes: [{ id: '1', text: '' }], endnotes: [] }
  const content = [line(text('First')), node, line(text('Last'))]
  const made = await opened({ type: 'doc', content }, notes)
  const { walk, exports, markdown } = await everyExport(made)
  const listed = walk.notes.map((note) => note.label).join('')
  const all = 'First' + words + 'Last'
  expect(letters(walkWords(walk.document))).toBe(all)
  // a table and a read-only box draw an equation as its parts
  const parts = (value: string) => value.replaceAll(EQUATION, 'xy')
  for (const [format, [written, expected]] of Object.entries(exports))
    expect(parts(written), format).toBe(parts(expected))
  expect(letters(markdown).replaceAll('dataimagepngbase64iVBORw0KGgo', '')).toBe(all + listed)
  expect(unmarkedControls(made.editor.view.dom)).toEqual([])
  expect(unmarkedSigns(made.editor.view.dom, walkWords(walk.document) + '+\u25cb')).toEqual([])
})

it('what each node draws outside the editor has no control without the mark either', () => {
  const schema = getSchema(editorExtensions)
  const serializer = DOMSerializer.fromSchema(schema)
  for (const { name, node, words } of samples) {
    const drawn = document.createElement('div')
    drawn.append(serializer.serializeNode(schema.nodeFromJSON(node)))
    expect(unmarkedControls(drawn), name).toEqual([])
    expect(unmarkedSigns(drawn, words + '+\u25cb'), name).toEqual([])
  }
})

it('a node that no writer knows comes out as its words', () => {
  const inline = { type: 'docNew', attrs: { text: 'new' } }
  const block = { type: 'docNewBlock', content: [line(text('block'))] }
  const atom = { type: 'docNewAtom', attrs: { text: 'atom' } }
  const { document } = exportContent({ type: 'doc', content: [line(inline), block, atom] })
  // with a mark that has a writer warn of the lost kind
  const mark = (node: JSONContent) => node.content![0]!.marks!.map(({ type }) => type).join()
  expect(document.content!.map((node) => [node.type, walkWords(node), mark(node)])).toEqual([
    ['docParagraph', 'new', 'docNew'],
    ['docParagraph', 'block', 'docNewBlock'],
    ['docParagraph', 'atom', 'docNewAtom'],
  ])
})

it('of a page reference the number the layout computed is written, not the file’s beside it', async () => {
  const reference = {
    ...text('3'),
    marks: [{ type: 'instrField', attrs: { instr: 'PAGEREF here' } }],
  }
  const { editor, ctx } = await opened({ type: 'doc', content: [line(text('See '), reference)] })
  setBodyFieldResults(editor.view, { bodyField: () => '12' } as never)
  const { page, book } = await exported(ctx)
  expect([page, book].map(lettersOf)).toEqual(['See12', 'See12'])
})

it('every label of the stylesheet is marked, but for a list’s numbers and what is not on the page', () => {
  const css = readFileSync(join(__dirname, '../src/renderer/styles.css'), 'utf8')
  const unmarked = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selector, rule]) => {
      const content = /(?:^|[\s;])content:\s*([^;]+)/.exec(rule!)?.[1]
      return /::(before|after)/.test(selector!) && content && !/^(''|none)$/.test(content)
    })
    .filter(([, , rule]) => !/--not-exported: 1/.test(rule!))
    .map(([, selector]) => selector!.replace(/\s+/g, ' ').trim())
  const known =
    /\.doc-li|data-marker|\.doc-tab-leader|^\.show-marks|^\.view-outline|\.rb-|formula-token|hf-num|\.hf-field/
  expect(unmarked.filter((selector) => !known.test(selector))).toEqual([])
})

it('every widget of the editor is marked, but for those that are of the page', () => {
  const root = join(__dirname, '../../../packages/docs-core/src/editor')
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
  const sources = files
    .filter((name) => name.endsWith('.ts'))
    .map((name) => [name, readFileSync(join(root, name), 'utf8')] as const)
  // the functions that draw a widget, marked in their own body
  const marking = sources.flatMap(([, source]) =>
    [...source.matchAll(/^(?:export )?function (\w+El)\([\s\S]*?^}/gm)]
      .filter(([body]) => body.includes('notExported('))
      .map(([, name]) => `${name}(`),
  )
  expect(marking).toContain('makeGapEl(')
  const unmarked = sources.flatMap(([name, source]) =>
    source
      .split('Decoration.widget(')
      .slice(1)
      // up to the next decoration: what this one draws
      .map((rest) => rest.split(/Decoration\.\w+\(/)[0]!)
      .filter((rest) => !['notExported(', ...marking].some((call) => rest.includes(call)))
      .map((rest) => /className = '([^']+)'/.exec(rest)?.[1] ?? `${name}: no class`),
  )
  // a header's floating pictures, and the page number the layout computed
  expect(unmarked.sort()).toEqual(['doc-field-result', 'page-float-host page-first-floats'])
})
