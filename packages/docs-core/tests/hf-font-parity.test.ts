// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-shared-agent.md, Header/footer formatting and Font dialog fields: the agent,
// `docs apply` and MCP reach the header/footer formatting and the Font dialog's fields.
import { Editor } from '@tiptap/core'
import { PAGE_MARK, type HfImage, type SectionInfo } from '@gladoffice/docx-engine'
import { beforeAll, expect, it } from 'vitest'
import { executeOps } from '../src/ai/ops'
import { setHf, type HfStore } from '../src/ai/hf-access'
import { loadMoreOps } from '../src/ai/more-op-catalog'
import { editorExtensions } from '../src/editor/extensions'
import {
  hfSaveOptions,
  resolveHf,
  trailingTitlePg,
  type HfSectionState,
} from '../src/editor/hf-sections'
import { applyHfText, hfEditText } from '../src/editor/hf-text'

beforeAll(() => loadMoreOps())

it('set_header_footer leaves a line whose text stays as it was', () => {
  const name = { align: 'right' as const, runs: [{ text: 'Acme ', bold: true }, { text: 'Ltd' }] }
  const tel = { runs: [{ text: 'Tel 1', italic: true }] }
  const { paras } = applyHfText({ text: '', paras: [name, tel] }, 'Acme Ltd\nTel 2')
  expect(paras).toEqual([name, { runs: [{ text: 'Tel 2', italic: true }] }])
})

it('set_header_footer keeps the pictures of a line whose text it changes', () => {
  const picture = (name: string) => ({ text: '', image: { dataUrl: 'data:,', xml: name } })
  const [logo, seal] = [picture('logo'), picture('seal')]
  const line = { runs: [logo, { text: 'Acme ', bold: true }, seal, { text: 'Ltd' }] }
  const { paras } = applyHfText({ text: '', paras: [line] }, 'Acme Inc')
  expect(paras).toEqual([{ runs: [logo, { text: 'Acme Inc', bold: true }, seal] }])
})

it('set_header_footer has a page number only where its text has one', () => {
  const value = { text: '', pageNumber: true, paras: [{ runs: [{ text: `First ${PAGE_MARK}` }] }] }
  expect(applyHfText(value, 'First page').pageNumber).toBe(false)
  expect(applyHfText(value, 'Page {PAGE}').pageNumber).toBe(true)
})

it('set_header_footer keeps the text after a symbol and refuses a locked line', () => {
  const phone = { text: '\u260E', sym: { font: 'Wingdings', char: 'F028' } }
  const logo = { source: 1, locked: true as const, runs: [{ text: 'Logo' }] }
  const blank = { source: 2, locked: true as const, runs: [] }
  const value = { text: '', paras: [{ runs: [phone, { text: ' 555' }] }, logo, blank] }
  const next = applyHfText(value, '\u260E 555!\nLogo')
  expect(next.paras).toEqual([{ runs: [phone, { text: ' 555!' }] }, logo, blank])

  let state = {
    sections: [
      {
        lastBlockIndex: 0,
        headerRefs: { default: 'rId7' },
        footerRefs: {},
      } as unknown as SectionInfo,
      { lastBlockIndex: 1, headerRefs: {}, footerRefs: {} } as unknown as SectionInfo,
    ],
    edits: {},
    links: {},
    parsed: { hfParts: { rId7: { ...value, hasPageNumber: false } } },
  } as unknown as HfSectionState
  const store: HfStore = {
    state: () => state,
    setEdits: (edits) => (state = { ...state, edits }),
    setLinks: (links) => (state = { ...state, links }),
    variantOn: () => false,
    setVariant: () => {},
  }
  const req = { kind: 'header', view: 'default' } as const
  // refused, it changes nothing, the link to the previous section included
  const untouched = state
  expect(setHf(store, { ...req, section: 1, linkToPrevious: false, text: 'Only' })).toMatch(
    /"Logo"/,
  )
  expect(state).toBe(untouched)
  expect(setHf(store, { ...req, text: '\u260E 555\nOther' })).toMatch(/"Logo"/)
  expect(setHf(store, { ...req, text: 'Only' })).toMatch(/"Logo"/)
  expect(state.edits).toEqual({})
  expect(setHf(store, { ...req, text: 'New\nLogo' })).toBeNull()
})

it('set_header_footer aligns, formats and adds a date field, and reading shows its token', () => {
  const next = applyHfText({ text: '' }, 'Draft {DATE}\n{PAGE}', {
    align: 'right',
    font: { bold: true, fontSize: 9, fontFamily: 'Arial', color: '#336699' },
  })
  expect(next.paras!.map((p) => p.align)).toEqual(['right', 'right'])
  const [draft, date] = next.paras![0]!.runs
  expect(draft).toMatchObject({ text: 'Draft ', bold: true, sizeHalfPoints: 18, color: '336699' })
  expect(draft!.fontAscii).toBe('Arial')
  expect(date).toMatchObject({ instrField: 'DATE', bold: true })
  expect(date!.text).toMatch(/\d/)
  expect(next.paras![1]!.runs[0]!.text).toBe(PAGE_MARK)
  expect(hfEditText(next)).toBe('Draft {DATE}\n{PAGE}')
  // other text changed: the field stays a field, the format stays
  const again = applyHfText(next, 'Final {DATE}\n{PAGE}')
  expect(again.paras![0]!.runs[1]).toMatchObject({ instrField: 'DATE', bold: true })
  expect(again.paras![0]!.align).toBe('right')
  // a Word date with its own format keeps its code; a time field is a field too
  const word = { text: '', paras: [{ runs: [{ text: '2026', instrField: 'DATE \\@ "yyyy"' }] }] }
  expect(hfEditText(word)).toBe('{DATE}')
  const kept = applyHfText(word, 'Year {DATE} at {TIME}').paras![0]!.runs
  expect(kept.map((r) => r.instrField)).toEqual([undefined, 'DATE \\@ "yyyy"', undefined, 'TIME'])
  expect(applyHfText(null, 'constructor').paras![0]!.runs).toEqual([{ text: 'constructor' }])
})

it("setFont writes the Font dialog's effects, scale, spacing, position and kerning", () => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.commands.setContent({
    type: 'doc',
    content: [
      { type: 'docParagraph', attrs: { docxIndex: 0 }, content: [{ type: 'text', text: 'Word' }] },
    ],
  } as never)
  const outcome = executeOps(editor, [
    {
      op: 'setFont',
      target: { blockIndexes: [0] },
      doubleStrike: true,
      caps: 'small',
      hidden: true,
      scale: 150,
      spacing: -1.5,
      position: 3,
      kerning: 8,
    },
  ])
  expect(outcome.ok, outcome.summary).toBe(true)
  const mark = editor.state.doc.firstChild!.firstChild!.marks.find(
    (m) => m.type.name === 'docTextStyle',
  )
  expect(mark?.attrs).toMatchObject({
    dstrike: true,
    caps: 'small',
    vanish: true,
    vanishOwn: true,
    charScalePct: 150,
    charSpacingTwips: -30,
    positionHalfPoints: 6,
    kernHalfPoints: 16,
  })
  expect(mark?.attrs.charScaleEm).not.toBeNull()
  editor.destroy()
})

it('setMatchedFont gives a match over two sizes the Font dialog fields and keeps each size', () => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  const sized = (text: string, sizeHalfPoints: number) => ({
    type: 'text',
    text,
    marks: [{ type: 'docTextStyle', attrs: { sizeHalfPoints } }],
  })
  editor.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        attrs: { docxIndex: 0 },
        content: [sized('Big', 40), sized('small', 20), sized(' rest', 20)],
      },
    ],
  } as never)
  const outcome = executeOps(editor, [
    { op: 'setMatchedFont', text: 'Bigsmall', scale: 150, kerning: 8, caps: 'small' },
  ])
  expect(outcome.ok, outcome.summary).toBe(true)
  const runs: Array<[string, Record<string, unknown>]> = []
  editor.state.doc.firstChild!.forEach((n) =>
    runs.push([n.text!, n.marks.find((m) => m.type.name === 'docTextStyle')!.attrs]),
  )
  expect(runs.map(([text, a]) => [text, a.sizeHalfPoints])).toEqual([
    ['Big', 40],
    ['small', 20],
    [' rest', 20],
  ])
  for (const [text, attrs] of runs.slice(0, 2))
    expect(attrs, text).toMatchObject({ charScalePct: 150, kernHalfPoints: 16, caps: 'small' })
  expect(runs[2]![1]).toMatchObject({ charScalePct: null, kernHalfPoints: null, caps: null })
  editor.destroy()
})

it('set_header_footer writes a later section, links it to the previous one and switches a variant off', () => {
  const section = (lastBlockIndex: number, rId?: string) =>
    ({ lastBlockIndex, headerRefs: rId ? { default: rId } : {}, footerRefs: {} }) as SectionInfo
  const parsed = { hfParts: { rId7: { text: 'Intro', hasPageNumber: false, paras: [] } } }
  let state: HfSectionState = {
    sections: [section(3, 'rId7'), section(9)],
    edits: {},
    links: {},
    parsed,
  }
  const flags = { first: false, even: true }
  const store: HfStore = {
    state: () => state,
    setEdits: (edits) => (state = { ...state, edits }),
    setLinks: (links) => (state = { ...state, links }),
    variantOn: (view) => flags[view],
    setVariant: (view, on) => (flags[view] = on),
  }
  const header = (si: number) => hfEditText(resolveHf(state, si, 'header', 'default').value!)
  // section 1 inherits: an edit there writes the part it shows (section 0's), as Word does
  expect(setHf(store, { kind: 'header', view: 'default', text: 'Both', section: 1 })).toBeNull()
  expect(Object.keys(state.edits)).toEqual(['3:header'])
  // Link to Previous off: section 1 gets its own copy, then its own text
  const unlink = { kind: 'header', view: 'default', section: 1, linkToPrevious: false } as const
  expect(setHf(store, unlink)).toBeNull()
  setHf(store, { kind: 'header', view: 'default', text: 'Body', section: 1 })
  expect([header(0), header(1)]).toEqual(['Both', 'Body'])
  expect(hfSaveOptions(state)).toMatchObject({
    sectionHf: [{ lastBlockIndex: 3, kind: 'header' }],
    header: { text: 'Body' },
  })
  // on again: the own part goes, and the save drops its reference
  setHf(store, { ...unlink, linkToPrevious: true })
  expect(header(1)).toBe('Both')
  expect(hfSaveOptions(state).sectionHfUnlink).toEqual([
    { lastBlockIndex: 9, kind: 'header', variant: 'default' },
  ])
  expect(setHf(store, { ...unlink, section: 0 })).toMatch(/after the first/)
  expect(setHf(store, { kind: 'footer', view: 'default', text: 'x', section: 2 })).toMatch(/0-1/)
  expect(setHf(store, { kind: 'footer', view: 'even', off: true })).toBeNull()
  expect(flags.even).toBe(false)
  expect(setHf(store, { kind: 'footer', view: 'default', off: true })).toMatch(/first.*even/)

  // two sections sharing one part: the newest edit is the one the save writes
  state = {
    sections: [section(3, 'rId7'), section(9, 'rId7')],
    edits: {},
    links: {},
    parsed,
  }
  setHf(store, { kind: 'header', view: 'default', text: 'B', section: 1 })
  setHf(store, { kind: 'header', view: 'default', text: 'A', section: 0 })
  expect(Object.keys(state.edits)).toEqual(['3:header'])
  expect([header(0), header(1)]).toEqual(['A', 'A'])
  // an earlier section's first page is its own setting, switched in set_page_setup
  const cover = { kind: 'header', view: 'first', section: 0 } as const
  expect(setHf(store, { ...cover, off: true })).toMatch(/set_page_setup/)
  expect(setHf(store, { ...cover, text: 'Cover' })).toBeNull()
  expect(flags.first).toBe(false)
  // unlinking copies the inherited part whole: the copy names it, shows its logo and keeps
  // naming it through later text edits
  const logo = {} as HfImage
  state = {
    sections: [section(3, 'rId7'), section(9)],
    edits: {},
    links: {},
    parsed: { hfParts: { rId7: { ...parsed.hfParts.rId7, images: [logo] } } },
  }
  expect(setHf(store, unlink)).toBeNull()
  setHf(store, { kind: 'header', view: 'default', text: 'Own', section: 1 })
  expect(state.edits['9:header']).toMatchObject({ sourcePart: 'rId7', text: 'Own' })
  expect(resolveHf(state, 1, 'header', 'default').images).toEqual([logo])
})

it("set_header_footer adds a picture line that text edits keep, and the first-page flag is the last section's", () => {
  let state: HfSectionState = {
    sections: [{ lastBlockIndex: 0, headerRefs: {}, footerRefs: {} } as SectionInfo],
    edits: {},
    links: {},
  }
  const store: HfStore = {
    state: () => state,
    setEdits: (edits) => (state = { ...state, edits }),
    setLinks: (links) => (state = { ...state, links }),
    variantOn: () => false,
    setVariant: () => {},
  }
  const png = { base64: 'iVBORw0KGgo=', mime: 'image/png', widthPx: 200, heightPx: 100 } as const
  const req = { kind: 'footer', view: 'default' } as const
  expect(
    setHf(store, { ...req, text: 'Acme', picture: png, format: { align: 'right' } }),
  ).toBeNull()
  const footer = () => resolveHf(state, 0, 'footer', 'default')
  const line = footer().value!.paras!.at(-1)!
  expect(line.align).toBe('right')
  // at most 48 pt (64 px) high, aspect kept
  expect(line.runs[0]!.image!.newImage).toMatchObject({ widthPx: 128, heightPx: 64 })
  // the line carries it (drawn inline there), not the part's picture list
  expect(footer().images ?? []).toEqual([])
  setHf(store, { ...req, text: 'Acme Ltd' })
  expect(hfEditText(footer().value!)).toBe('Acme Ltd')
  expect(footer().value!.paras!.at(-1)!.runs[0]!.image).toBeDefined()
  // a picture put inline in a text line (the strip's Insert › Picture): the line stays text,
  // and rewriting it keeps the picture at its end
  const pictureRun = footer().value!.paras!.at(-1)!.runs[0]!
  const mixed = { text: 'Original', paras: [{ runs: [{ text: 'Original' }, pictureRun] }] }
  expect(hfEditText(mixed)).toBe('Original')
  const rewritten = applyHfText(mixed, 'New')
  expect(rewritten.paras).toHaveLength(1)
  expect(rewritten.paras![0]!.runs.map((r) => [r.text, !!r.image])).toEqual([
    ['New', false],
    ['', true],
  ])

  const parsed = {
    titlePg: true,
    blocks: [
      { docxIndex: 0, originalXml: '<w:p><w:pPr><w:sectPr><w:titlePg/></w:sectPr></w:pPr></w:p>' },
      { docxIndex: 1, hidden: true, originalXml: '<w:sectPr><w:pgSz w:w="11906"/></w:sectPr>' },
    ],
  }
  expect(trailingTitlePg(parsed as never)).toBe(false)
})
