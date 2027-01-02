// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md: how the canvas draws the display models the engine
// builds for Word constructs the fidelity review found wrong.
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import type { Block, ChartDisplay, DiagramDisplay } from '@gladoffice/docx-engine'
import { editorExtensions } from '../src/editor/extensions'
import { blocksToPmDoc } from '../src/editor/convert'
// loaded here, as a chart's node asks for it lazily and the file may end before it has come
import '../src/editor/protected-render/chart-svg'

;(globalThis as { ClipboardEvent?: unknown }).ClipboardEvent ??= class extends Event {}

const editors: Editor[] = []
afterEach(() => {
  for (const e of editors.splice(0)) e.destroy()
  document.body.replaceChildren()
})

function render(blocks: Block[]): HTMLElement {
  const element = document.body.appendChild(document.createElement('div'))
  const e = new Editor({ element, extensions: editorExtensions })
  editors.push(e)
  e.commands.setContent(blocksToPmDoc(blocks) as never)
  return e.view.dom
}

const TEXT = 'Lorem ipsum dolor sit amet.'

function smartArt(diagram: Partial<DiagramDisplay>): Block {
  return {
    type: 'passthrough',
    label: 'SmartArt',
    docxIndex: 0,
    previewText: `${TEXT}\nNunc`,
    strayRuns: [{ text: TEXT }],
    diagramDisplay: {
      widthPx: 218,
      heightPx: 118,
      shapes: [{ xPx: 0, yPx: 0, wPx: 100, hPx: 50, fillHex: '808080', texts: ['Nunc'] }],
      offsetXEmu: 3657600,
      offsetYEmu: 55245,
      ...diagram,
    },
  } as Block
}

it('a square-wrapped SmartArt floats beside its paragraph text', () => {
  const dom = render([smartArt({ wrapSide: 'right', wrapEdgePx: 0, wrapGapPx: 12 })])
  const block = dom.querySelector('.doc-protected-textboxes.doc-protected-wrapside')!
  expect(block).not.toBeNull()
  const side = block.querySelector<HTMLElement>(':scope > .doc-textbox-side')!
  expect(side.style.float).toBe('right')
  expect(side.querySelector('.doc-diagram')).not.toBeNull()
  // the float comes first so the text lines wrap beside it
  const stray = block.querySelector(':scope > .doc-textbox-stray')!
  expect(stray.textContent).toBe(TEXT)
  expect(side.compareDocumentPosition(stray) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('a wrapNone SmartArt overlays its paragraph text, which keeps its line', () => {
  const dom = render([smartArt({ floating: true })])
  const block = dom.querySelector('.doc-protected-floating.doc-protected-floating-stray')!
  expect(block).not.toBeNull()
  expect(block.querySelector('.doc-textbox-stray')?.textContent).toBe(TEXT)
  const diagram = block.querySelector<HTMLElement>('.doc-diagram')!
  expect(diagram.style.position).toBe('absolute')
  expect(diagram.style.left).toBe('384px')
})

it('a paragraph holding only a SET field is an empty line, not a chip', () => {
  const dom = render([
    {
      type: 'passthrough',
      label: 'Field (SET)',
      docxIndex: 0,
      previewText: '99',
      fieldDisplay: { kind: 'text', left: '' },
    } as Block,
  ])
  const field = dom.querySelector('.doc-protected-field .doc-field-text')!
  expect(field).not.toBeNull()
  expect(field.textContent).toBe('')
  expect(field.querySelector('br')).not.toBeNull()
})

function chart(extra: Partial<Block>, display: Partial<ChartDisplay> = {}): Block {
  return {
    type: 'passthrough',
    label: 'Chart',
    docxIndex: 0,
    previewText: '',
    chartDisplay: {
      partPath: 'word/charts/chart1.xml',
      kind: 'bar',
      categories: ['a', 'b'],
      series: [{ name: 's', values: [1, 2] }],
      widthPx: 320,
      heightPx: 240,
      ...display,
    },
    ...extra,
  } as Block
}

it('an anchored chart beside its paragraph text floats to its column side', () => {
  const dom = render([
    chart(
      { strayRuns: [{ text: TEXT }] },
      { offsetXEmu: 2415540, offsetYEmu: 1487170, wrapSide: 'right', wrapEdgePx: -74 },
    ),
  ])
  const block = dom.querySelector('.doc-protected-textboxes.doc-protected-wrapside')!
  expect(block).not.toBeNull()
  const side = block.querySelector<HTMLElement>(':scope > .doc-textbox-side')!
  expect(side.style.float).toBe('right')
  expect(side.querySelector('.doc-chart-canvas')).not.toBeNull()
  expect(block.querySelector(':scope > .doc-textbox-stray')?.textContent).toBe(TEXT)
})

it('an inline chart is left-aligned unless its paragraph is centred or right-aligned', () => {
  const left = render([chart({})]).querySelector('.doc-protected-chart')!
  expect(left.className).not.toMatch(/doc-chart-align-/)
  const centred = render([chart({ imageAlign: 'center' })]).querySelector('.doc-protected-chart')!
  expect(centred.classList.contains('doc-chart-align-center')).toBe(true)
})

it('a chart draws its chart-space fill and title colour', () => {
  const dom = render([
    chart({}, { title: 'Chart Title', frameFill: '404040', titleColor: 'FFFFFF' }),
  ])
  const frame = dom.querySelector<HTMLElement>('.doc-chart-frame')!
  expect(frame.style.background).toMatch(/rgb\(64, 64, 64\)|#404040/)
  expect(dom.querySelector<HTMLElement>('.doc-chart-title')!.style.color).toMatch(
    /rgb\(255, 255, 255\)|#ffffff/i,
  )
})

it('deleted and inserted paragraph marks are marked for the Markup views', () => {
  // 22-accept-across: "Two." is deleted with its mark; "Four." keeps its text but loses its
  // mark, so the final views join it to "Five eight."
  const by = { author: 'A' }
  const dom = render([
    { type: 'paragraph', docxIndex: 0, runs: [{ text: 'One.' }] } as Block,
    {
      type: 'paragraph',
      docxIndex: 1,
      runs: [{ text: 'Two.', del: by }],
      paraMarkDel: by,
    } as Block,
    {
      type: 'paragraph',
      docxIndex: 2,
      runs: [{ text: 'Four.' }],
      paraMarkDel: { author: 'A' },
    } as Block,
    { type: 'paragraph', docxIndex: 3, runs: [{ text: 'Five eight.' }] } as Block,
    {
      type: 'paragraph',
      docxIndex: 4,
      runs: [{ text: 'New.', ins: by }],
      paraMarkIns: by,
    } as Block,
    {
      type: 'paragraph',
      docxIndex: 5,
      runs: [{ text: 'Split.' }],
      paraMarkIns: { author: 'A' },
    } as Block,
    {
      type: 'paragraph',
      docxIndex: 6,
      runs: [{ text: 'Typed.', ins: { author: 'A' } }],
      paraMarkIns: { author: 'B' },
    } as Block,
  ])
  const paras = [...dom.querySelectorAll('p')]
  expect(
    paras.map((p) => p.className.match(/doc-(?:block|para)-[\w-]+/g)?.join(' ') ?? ''),
  ).toEqual([
    '',
    'doc-para-mark-del doc-para-del-collapse',
    'doc-para-mark-del',
    '',
    'doc-para-mark-ins doc-para-ins-collapse',
    'doc-para-mark-ins',
    'doc-para-mark-ins doc-para-ins-collapse doc-para-ins-through',
  ])
})

it('a paragraph with a hidden mark and the next one share a line, until Enter parts it', () => {
  const para = (docxIndex: number, text: string, extra: object = {}) =>
    ({ type: 'paragraph', docxIndex, runs: [{ text }], ...extra }) as Block
  const dom = render([
    para(0, 'Apple', { type: 'heading', level: 2, runsOn: true }),
    para(1, ' shall mean a fruit;', { runsOn: true }),
    para(2, ' and no more.'),
    para(3, 'Before a frame', { runsOn: true }),
    para(4, 'Framed', { format: { frame: { xTwips: 0, yTwips: 0 } } }),
  ])
  const classes = () =>
    [...dom.querySelectorAll('h2, p')].map(
      (p) => p.className.match(/doc-para-run[\w-]+/g)?.join(' ') ?? '',
    )
  const [on, into] = ['doc-para-runs-on', 'doc-para-run-in']
  expect(classes()).toEqual([on, `${into} ${on}`, into, '', ''])
  const { view } = editors[0]
  // a page break before the second paragraph parts the two as long as it is there
  const second = view.state.doc.child(0).nodeSize
  const breaks = (on: boolean) =>
    view.dispatch(view.state.tr.setNodeAttribute(second, 'pageBreakBefore', on))
  breaks(true)
  expect(classes().slice(0, 2)).toEqual(['', on])
  breaks(false)
  expect(classes().slice(0, 2)).toEqual([on, `${into} ${on}`])
  view.dispatch(view.state.tr.split(3))
  expect(classes()[0]).toBe('')
})

it('deleted paragraphs between two joined ones carry the join on', () => {
  const by = { author: 'A' }
  const para = (docxIndex: number, text: string, gone: boolean, mark: boolean) =>
    ({
      type: 'paragraph',
      docxIndex,
      runs: text ? [{ text, ...(gone ? { del: by } : {}) }] : [],
      ...(mark ? { paraMarkDel: by } : {}),
    }) as Block
  // tdf141660: "Footnote", an empty paragraph, then "As tracked deletion", in one line
  const dom = render([
    para(0, 'Footnote', false, true),
    para(1, '', false, true),
    para(2, 'Gone.', true, true),
    para(3, 'As tracked deletion', false, false),
    para(4, 'Gone too.', true, true),
    para(5, 'Alone', false, false),
  ])
  const through = [...dom.querySelectorAll('p')].map((p) =>
    p.classList.contains('doc-para-del-through'),
  )
  expect(through).toEqual([false, true, true, false, false, false])
})

it('a paragraph that loses all its words but not its mark keeps an empty line', () => {
  const by = { author: 'A' }
  const para = (docxIndex: number, runs: object[]) =>
    ({ type: 'paragraph', docxIndex, runs }) as Block
  const dom = render([
    para(0, [{ text: 'Gone.', del: by }]),
    para(1, [{ text: 'Typed.', ins: by }]),
    para(2, [{ text: 'Both.', ins: by, del: by }]),
    para(3, [{ text: 'Kept. ' }, { text: 'Gone.', del: by }]),
    para(4, []),
  ])
  const classes = () =>
    [...dom.querySelectorAll('p')].map(
      (p) => p.className.match(/doc-para-[\w-]+/g)?.join(' ') ?? '',
    )
  const first = ['doc-para-del-empty', 'doc-para-ins-empty']
  expect(classes()).toEqual([...first, 'doc-para-ins-empty doc-para-del-empty', '', ''])
  // a word typed into it gives it back its line
  const { view } = editors[0]
  view.dispatch(view.state.tr.insert(1, view.state.schema.text('New ')))
  expect(classes()[0]).toBe('')
})

it('a text box with tracked changes shows its text in the box editor', () => {
  // Comment042: a tracked format change (w:rPrChange) left both text boxes empty
  const rev = { author: 'A', id: '3' }
  const dom = render([
    {
      type: 'passthrough',
      label: 'Text box',
      docxIndex: 0,
      textboxes: [
        {
          paras: [
            {
              runs: [
                { text: 'On the Insert ', ins: rev },
                { text: 'tab', bold: true, ins: rev, rPrChange: { author: 'A', id: '4' } },
              ],
            },
          ],
          txbxIndex: 0,
          widthPx: 200,
          heightPx: 60,
          floating: true,
        },
      ],
    } as unknown as Block,
  ])
  expect(dom.querySelector('.doc-textbox-editor')?.textContent).toBe('On the Insert tab')
})
