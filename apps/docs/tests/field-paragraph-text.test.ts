// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-source-roundtrip.md, An edited paragraph: text typed beside a field stays on its
// side of the field, in a paragraph shown by its fields (its text comes back as a plain string)
// and in a caption or a letter with merge fields (an ordinary paragraph).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { insertReferenceCaption } from '@gladoffice/docs-core/editor/insert-caption'
import { insertReferencesToc } from '@gladoffice/docs-core/editor/references'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const field = (code: string, result: string) =>
  `${mark('begin')}<w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>${mark('separate')}${result}${mark('end')}`
const styled = (text: string) =>
  `<w:r><w:rPr><w:b/><w:noProof/></w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`

const save = async (inner: string, act: (editor: Editor) => void) => {
  const outcome = await editAndSave(`<w:p w:rsidR="00AA0001">${inner}</w:p>`, act)
  const xml = saved(outcome).xml.replace(/ w14:paraId="[^"]*"/g, '')
  return /<w:p w:rsidR="00AA0001">(.*?)<\/w:p>/s.exec(xml)![1]
}

/** the same in an ordinary paragraph: the letters that differ, typed over those that were there */
function typeInText(editor: Editor, text: string, change: (text: string) => string) {
  let at = -1
  let was = ''
  editor.state.doc.descendants((node, pos) => {
    if (at >= 0 || !node.isTextblock || !node.textContent.includes(text)) return
    at = pos + 1
    was = node.textBetween(0, node.content.size, '', '\ufffc')
  })
  const now = change(was)
  let from = 0
  while (from < was.length && was[from] === now[from]) from++
  let cut = 0
  while (cut < was.length - from && was.at(-1 - cut) === now.at(-1 - cut)) cut++
  const typed = now.slice(from, now.length - cut)
  editor.view.dispatch(editor.state.tr.insertText(typed, at + from, at + was.length - cut))
}

/** the block's text as `change` makes it, typed in the page and committed as before a save */
const typeIn = (editor: Editor, text: string, change: (text: string) => string) => {
  const target = [
    ...editor.view.dom.querySelectorAll<HTMLElement>('.doc-field-text, .doc-toc-title'),
  ].find((el) => el.textContent!.includes(text))
  if (!target) return typeInText(editor, text, change)
  target.textContent = change(target.textContent!)
  target.dispatchEvent(new Event('input', { bubbles: true }))
  window.dispatchEvent(new Event('ai-docs-commit-tables'))
}

describe('text typed in a paragraph shown by its fields', () => {
  const typed = (inner: string, text: string, change: (text: string) => string) =>
    save(inner, (editor) => typeIn(editor, text, change))
  const table = `${run('Table ')}${field('DOCPROPERTY Table', styled('2'))}${run('. Headcount')}`

  it('before the field, beside it on either side, and a letter deleted next to it', async () => {
    expect(await typed(table, 'Headcount', (s) => `My ${s}`)).toBe(
      table.replace('Table <', 'My Table <'),
    )
    expect(await typed(table, 'Headcount', (s) => s.replace('2', 'A2'))).toBe(
      table.replace('Table <', 'Table A<'),
    )
    expect(await typed(table, 'Headcount', (s) => s.replace('. H', 'b. H'))).toBe(
      table.replace('. Headcount', 'b. Headcount'),
    )
    expect(await typed(table, 'Headcount', (s) => s.replace('. H', ' H'))).toBe(
      table.replace('. Headcount', ' Headcount'),
    )
    expect(await typed(table, 'Headcount', (s) => s.replace('Table ', 'Table'))).toBe(
      table.replace('Table <', 'Table<'),
    )
  })

  it('between two fields and round a field that stands alone', async () => {
    const [chapter, number] = [
      field('STYLEREF 1 \\s', styled('2')),
      field('DOCPROPERTY T', run('3')),
    ]
    expect(await typed(chapter + number, '23', () => '2.3')).toBe(
      `${chapter}<w:r><w:t>.</w:t></w:r>${number}`,
    )
    const round = (lone: string) =>
      `<w:r><w:t xml:space="preserve">Fig. </w:t></w:r>${lone}<w:r><w:t xml:space="preserve"> b</w:t></w:r>`
    expect(await typed(number, '3', () => 'Fig. 3 b')).toBe(round(number))
    const simple = `<w:fldSimple w:instr=" DOCPROPERTY T ">${run('4')}</w:fldSimple>`
    expect(await typed(simple, '4', () => 'Fig. 4 b')).toBe(round(simple))
  })

  it('in a letter with merge fields and a property', async () => {
    const letter = `${run('Order ')}${field('DOCPROPERTY Order', run('7'))}${run(' of ')}${field('MERGEFIELD OrderDate', styled('«OrderDate»'))}${run(' goes to ')}${field('MERGEFIELD City', styled('«City»'))}${run('.')}`
    expect(await typed(letter, 'Order', (s) => `Your ${s}`)).toBe(
      letter.replace('>Order <', '>Your Order <'),
    )
    expect(await typed(letter, 'Order', (s) => s.replace('goes to', 'is sent to'))).toBe(
      letter.replace('goes to', 'is sent to'),
    )
    expect(await typed(letter, 'Order', (s) => s.replace('».', '» now.'))).toBe(
      letter.replace('>.<', '> now.<'),
    )
  })

  it('in the result of a field stays in it, with its look', async () => {
    expect(await typed(table, 'Headcount', (s) => s.replace('2', '17'))).toBe(
      table.replace('>2<', '>17<'),
    )
  })

  it('a deleted text is gone, and the field stays when its result went too', async () => {
    expect(await typed(table, 'Headcount', () => 'Head')).toBe(
      `${field('DOCPROPERTY Table', '')}${run('Head')}`,
    )
  })

  it('another text in place of the whole is all there, and the field once', async () => {
    const now = (await typed(table, 'Headcount', () => 'New'))!
    expect(now.replace(/<w:instrText.*?<\/w:instrText>|<[^>]*>/g, '')).toBe('New')
    expect(now.match(/fldCharType="\w+"/g)).toEqual(table.match(/fldCharType="\w+"/g))
  })

  it('another title keeps the number in its field, whatever its length and script', async () => {
    const caption = (label: string, number: string, title: string) =>
      `${run(label)}${field('DOCPROPERTY F', run(number))}${title && run(title)}`
    for (const [label, was, now] of [
      ['図 ', ' 売上高の推移と見通し', ' 地域別の顧客構成比率'],
      ['图 ', ' 全球供应链风险评估以及对策', ' 各地区客户构成'],
      ['Figure ', ': Costs', ': Why customers in the north buy more telephones'],
      ['Figure ', ': Why customers in the north buy more telephones', ': Costs'],
    ] as const) {
      const change = (s: string) => s.replace(was, now)
      expect(await typed(caption(label, '3', was), was, change)).toBe(caption(label, '3', now))
    }
    const last = (title: string) => caption(title, '3', '')
    expect(await typed(last('売上高の推移 図 '), '売上高', () => '顧客構成比率 図 3')).toBe(
      last('顧客構成比率 図 '),
    )
    const two = (title: string) =>
      `${run('図 ')}${field('STYLEREF 1 \\s', run('2'))}${run('-')}${field('DOCPROPERTY F', run('3'))}${run(title)}`
    expect(await typed(two(' 売上高の推移'), '売上高', () => '図 2-3 顧客構成比率')).toBe(
      two(' 顧客構成比率'),
    )
  })

  it('another number and another title leave one number, in the field', async () => {
    for (const [label, was, now] of [
      ['Figure ', ' Costs', ' Revenue'],
      ['図 ', ' 売上高の推移と見通し', ' 地域別の顧客構成比率'],
    ] as const) {
      const caption = `${run(label)}${field('DOCPROPERTY F', run('3'))}${run(was)}`
      expect(await typed(caption, was, () => `${label}4${now}`)).toBe(
        `${run(label)}${field('DOCPROPERTY F', run('4'))}${run(now)}`,
      )
    }
  })

  it.each([
    // was, now, and the text before the number, in its field and behind it
    ['Table |2|. Headcount', 'New', '||New'],
    ['Table |2|. Headcount', 'Table of staff', 'Table ||of staff'],
    ['Table |2|. Headcount', 'Tab. 2. Staff', 'Tab. |2|. Staff'],
    ['Table |2|. Headcount', '2 offices, Table 2. Staff', '2 offices, Table |2|. Staff'],
    ['Table |2|. Headcount', 'FY 2026 Table 2. Staff', 'FY 2026 Table |2|. Staff'],
    ['Figure|3|Market', 'Figure4Supply', 'Figure|4|Supply'],
    ['图|3|市场规模', '图4供应规模', '图|4|供应规模'],
    ['Figure |3| 2024 results', 'Figure 4 Costs', 'Figure |4| Costs'],
    ['Figure |3| 2024 results', 'Figure 4 Revenue', 'Figure |4| Revenue'],
    ['Figure |3| 2024 results', 'Figure 2024 results', 'Figure ||2024 results'],
    ['Figure |3| Costs', 'Revenue 2024', '||Revenue 2024'],
    ['Figure |3| Costs', 'Figure 13 Staff', 'Figure |13| Staff'],
    ['Figure |2|-|3| Costs', 'Figure 3-1 Staff', 'Figure |3|-|1| Staff'],
    ['Figure |12| Costs', 'Figure 1.12 Costs', 'Figure 1.|12| Costs'],
    ['Figure |12| Costs', 'Figure 1.12 Prices', 'Figure 1.|12| Prices'],
    ['Figure |2| Costs', 'Figure 2026/2 Costs', 'Figure 2026/|2| Costs'],
  ])(
    'a caption typed anew, "%s" to "%s", keeps to the sides of its number',
    async (was, now, is) => {
      const parts = (text: string) =>
        text.split('|').map((part, i) => (i % 2 ? field('SEQ F', part && run(part)) : part))
      const simple = (text: string) =>
        text
          .split('|')
          .map((part, i) =>
            i % 2 ? `<w:fldSimple w:instr=" SEQ F ">${run(part)}</w:fldSimple>` : part,
          )
      const built = (all: string[]) =>
        all.map((part, i) => (i % 2 || !part ? part : run(part))).join('')
      const text = was.replaceAll('|', '')
      const sides = (xml: string) =>
        xml
          .replace(/<w:instrText.*?<\/w:instrText>/g, '')
          .replace(/<w:fldChar w:fldCharType="(?:separate|end)"\/>|<\/?w:fldSimple\b[^>]*>/g, '|')
          .replace(/<[^>]*>/g, '')
      for (const of of [parts, simple]) {
        const xml = await typed(built(of(was)) + field('DOCPROPERTY x', ''), text, () => now)
        expect(sides(xml!)).toBe(`${is}||`)
      }
    },
  )

  it('in a line of a table of figures keeps the link and its page number field', async () => {
    const line = `<w:pPr><w:pStyle w:val="TOC1"/></w:pPr><w:hyperlink w:anchor="_Toc1">${styled('Table 2. ')}${run('Heads')}<w:r><w:tab/></w:r>${field('PAGEREF _Toc1 \\h', run('12'))}</w:hyperlink>`
    expect(await typed(line, 'Heads', (s) => `My ${s}`)).toBe(line.replace('Table', 'My Table'))
    expect(await typed(line, 'Heads', (s) => `${s}!`)).toBe(line.replace('Heads', 'Heads!'))
  })

  const toc = '<w:pPr><w:pStyle w:val="TOC1"/></w:pPr>'
  it('another page number stays whole in its field', async () => {
    const numbered = async (chapter: string, was: string, now: string, beside = '') => {
      const line = (number: string, stray = '') =>
        `${toc}${run('Heads')}<w:r><w:tab/></w:r>${chapter && run(chapter)}${stray && run(stray)}${field('PAGEREF _Toc1 \\h', run(number))}`
      const out = await save(line(was, beside), (editor) => {
        const { fieldDisplay } = editor.state.doc.firstChild!.attrs
        const next = { ...fieldDisplay, right: chapter + now }
        editor.view.dispatch(editor.state.tr.setNodeAttribute(0, 'fieldDisplay', next))
      })
      expect(out!.replaceAll('<w:r><w:t xml:space="preserve"></w:t></w:r>', '')).toBe(line(now))
    }
    for (const [was, now] of [
      ['45', '34'],
      ['21', '18'],
      ['9', '19'],
      ['1', '14'],
      ['xi', 'xii'],
    ] as const)
      for (const chapter of ['', '1-']) await numbered(chapter, was, now)
    // the digit a version of December 2026 wrote beside the field goes
    await numbered('', '34', '35', '3')
  })

  it('a contents field goes on after a line that takes another page number', async () => {
    const line = (code: string, text: string, end = '') =>
      `<w:p>${toc}${code}${run(text)}<w:r><w:tab/></w:r>${field('PAGEREF _Toc1 \\h', run('12'))}${end}</w:p>`
    const open = `${mark('begin')}<w:r><w:instrText xml:space="preserve"> TOC \\h </w:instrText></w:r>${mark('separate')}`
    const body = line(open, 'One') + line('', 'Two') + line('', 'Three', mark('end'))
    const outcome = await editAndSave(body, (editor) => {
      const { fieldDisplay } = editor.state.doc.firstChild!.attrs
      const next = { ...fieldDisplay, right: '34' }
      editor.view.dispatch(editor.state.tr.setNodeAttribute(0, 'fieldDisplay', next))
    })
    expect(saved(outcome).xml.replace(/ w14:paraId="[^"]*"/g, '')).toBe(
      `<w:body>${body.replace('>12<', '>34<')}`,
    )
  })

  it('leaves what stands unseen beside it', async () => {
    const own = `<w:proofErr w:type="spellStart"/>${run('Tabel ')}<w:proofErr w:type="spellEnd"/><w:bookmarkStart w:id="4" w:name="t"/>${field('DOCPROPERTY Table', run('1'))}<w:bookmarkEnd w:id="4"/><w:r w:rsidR="00AA0002"><w:t xml:space="preserve"> non</w:t><w:noBreakHyphen/><w:t>stop</w:t></w:r>`
    expect(await typed(own, 'Tabel', (s) => s.replace('stop', 'stops'))).toBe(
      own.replace('stop<', 'stops<'),
    )
  })

  it('a caption with more words after its number keeps its SEQ result and bookmark', async () => {
    const bytes = new Uint8Array(
      readFileSync(join(__dirname, '../../../fixtures/docs/28-fields-captions.docx')),
    )
    let before = ''
    const outcome = await editAndSave(bytes, (editor, parsed) => {
      before = parsed.internal.documentXml
      typeIn(editor, '. Headcount by site', (s) => s.replace('. Head', ' FY 2026. Head'))
    })
    const body = (xml: string) =>
      xml
        .slice(xml.indexOf('<w:body'))
        .replace(/ w14:paraId="[^"]*"/g, '')
        .replace(/<w:sectPr(?![^]*<w:sectPr)[^]*/, '')
    expect(body(saved(outcome).xml)).toBe(
      body(before.replace('>. Headcount by site', '> FY 2026. Headcount by site')),
    )
  })
})

describe('text typed in a paragraph the editor made', () => {
  const words = (xml: string) => xml.replace(/<w:instrText.*?<\/w:instrText>|<[^>]*>/g, '')

  it('a caption typed on after Insert Caption is saved, its number in its field', async () => {
    const typed = async (change: (text: string) => string) => {
      const outcome = await editAndSave(`<w:p>${run('Body')}</w:p>`, (editor) => {
        insertReferenceCaption(editor, [], 'Figure', 'Red picture')
        typeIn(editor, 'Red picture', change)
      })
      return saved(outcome).xml
    }
    const more = await typed((text) => `${text} EDITED`)
    expect(words(more)).toContain('Figure 1 Red picture EDITED')
    expect(more).toMatch(
      /"separate"\/><\/w:r><w:r>.{0,120}<w:t[^>]*>1<\/w:t><\/w:r><w:r>.{0,120}"end"/,
    )
    expect(words(await typed(() => ''))).not.toMatch(/Figure|picture/)
  })

  it('a line of an inserted table of contents takes its new title', async () => {
    const heading = `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run('1\tCosts')}</w:p>`
    const outcome = await editAndSave(heading, (editor) => {
      insertReferencesToc(editor, (key) => key)
      typeIn(editor, 'Costs', (text) => text.replace('Costs', 'Costs in May'))
    })
    expect(words(saved(outcome).xml).match(/Costs in May/g)).toHaveLength(1)
  })
})

describe('in a block content control', () => {
  const p = (inner: string) => `<w:p w:rsidR="00AA0001">${inner}</w:p>`
  const control = (inner: string, pr = '') =>
    `<w:sdt><w:sdtPr>${pr}<w:id w:val="5"/></w:sdtPr><w:sdtContent>${inner}</w:sdtContent></w:sdt>`
  const caption = p(`${run('Table ')}${field('SEQ Table', styled('2'))}${run('. Costs')}`)
  const heading = p(
    `<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${field('SEQ H', run('1'))}${run('. Costs')}`,
  )
  const tracked = p(
    `${run('Table ')}${field('SEQ Table', run('2'))}<w:ins w:id="7" w:author="Ann" w:date="2026-01-01T00:00:00Z">${run('. Costs')}</w:ins>`,
  )
  const other = p(run('Other'))

  it.each([
    ['a caption alone', control(caption)],
    ['a heading with a number', control(heading)],
    ['a caption with a tracked insertion', control(tracked)],
    ['a caption first', control(caption + other)],
    ['a caption between', control(other + caption + other)],
    ['a caption last', control(other + caption)],
    ['a caption in two controls', control(control(caption), '<w:alias w:val="Outer"/>')],
  ])('%s takes the new text and the control stays whole', async (_, body) => {
    const outcome = await editAndSave(body + other, (editor) =>
      typeIn(editor, 'Costs', (s) => s.replace('Costs', 'May Costs')),
    )
    const xml = saved(outcome).xml.replace(/ w14:paraId="[^"]*"/g, '')
    expect(xml).toBe(`<w:body>${(body + other).replace('Costs', 'May Costs')}`)
  })

  it('a caption in a control of a table cell takes the new text too', async () => {
    const cell = control(caption)
    const body = `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid><w:tr><w:tc>${cell}</w:tc></w:tr></w:tbl>${other}`
    const outcome = await editAndSave(body, (editor) => {
      editor.view.dispatch(editor.state.tr.insertText(' in May', after(editor, 'Costs')))
    })
    const xml = saved(outcome).xml.replace(/ w14:paraId="[^"]*"/g, '')
    expect(xml).toContain(cell.replace('Costs', 'Costs in May'))
  })
})

describe('text typed in a letter with merge fields', () => {
  const date = field('MERGEFIELD OrderDate', styled('«OrderDate»'))
  const city = field('MERGEFIELD City', run('«City»'))
  const letter = `${run('Order of ')}${date}${run(' goes to ')}${city}${run('.')}`
  const typed = (inner: string, text: string, at: string, offset: number, cut = 0) =>
    save(inner, (editor) => {
      const pos = after(editor, at, offset)
      editor.view.dispatch(editor.state.tr.insertText(text, pos, pos + cut))
    })

  it('before the first, between two, after the last, and a letter deleted next to one', async () => {
    expect(await typed(letter, 'Your ', 'Order of', 0)).toBe(
      letter.replace('Order of', 'Your Order of'),
    )
    expect(await typed(letter, 'on', ' goes to ', 8)).toBe(letter.replace('goes to', 'goes toon'))
    expect(await typed(letter, ' now', '.', 1)).toBe(letter.replace('>.<', '>. now<'))
    expect(await typed(letter, ' now', '.', 0)).toBe(letter.replace('>.<', '> now.<'))
    expect(await typed(letter, '', ' goes to ', 0, 1)).toBe(letter.replace('> goes', '>goes'))
    expect(await typed(letter, '', ' goes to ', 8, 1)).toBe(letter.replace('to <', 'to<'))
  })

  it('beside a page number in a link', async () => {
    const link = `<w:hyperlink w:anchor="_Toc1">${run('See page ')}${field('PAGEREF _Toc1 \\h', styled('12'))}</w:hyperlink>`
    expect(await typed(link, 'the ', 'See ', 4)).toBe(link.replace('See page', 'See the page'))
  })
})

describe('typing beside a field keeps it as it was read', () => {
  const by = 'w:author="Ann" w:date="2026-01-01T00:00:00Z"'
  const p = (inner: string) => `<w:p>${inner}</w:p>`
  const cell = (inner: string) =>
    `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid><w:tr><w:tc>${p(inner)}</w:tc></w:tr></w:tbl>${p(run('x'))}`
  const begun = (attrs: string, code: string, result = run('r')) =>
    field(code, result).replace('"begin"/>', `"begin" ${attrs}/>`) + run(' tail')
  it.each([
    ['a locked NEXT', p(begun('w:fldLock="1"', 'NEXT'))],
    ['a NEXT to update', p(begun('w:dirty="1"', 'NEXT'))],
    ['an INCLUDETEXT to update', p(begun('w:dirty="1"', 'INCLUDETEXT "a.docx"'))],
    ['a LINK to update, in a cell', cell(begun('w:dirty="1"', 'LINK Excel.Sheet "a.xlsx"'))],
    [
      'a merge field in two looks',
      p(`${field('MERGEFIELD City', run('Ab') + styled('cd'))}${run(' tail')}`),
    ],
    [
      'a check box without its data, in a cell',
      cell(`${field('FORMCHECKBOX', '')}${run(' tail')}`),
    ],
    ['a list without its data, in a cell', cell(`${field('FORMDROPDOWN', '')}${run(' tail')}`)],
    [
      'a move whose range begins between two paragraphs',
      `<w:moveFromRangeStart w:id="1" w:name="m" ${by}/>${p(`<w:moveFrom w:id="2" ${by}>${run('moved')}</w:moveFrom>${run(' tail')}`)}<w:moveFromRangeEnd w:id="1"/>` +
        `<w:moveToRangeStart w:id="3" w:name="m" ${by}/>${p(`<w:moveTo w:id="4" ${by}>${run('moved')}</w:moveTo>`)}<w:moveToRangeEnd w:id="3"/>`,
    ],
  ])('%s', async (_, body) => {
    const outcome = await editAndSave(body, (editor) =>
      editor.view.dispatch(editor.state.tr.insertText('!', after(editor, ' tail'))),
    )
    const xml = saved(outcome).xml.replace(/ w14:paraId="[^"]*"/g, '')
    expect(xml).toBe(`<w:body>${body.replace('tail', 'tail!')}`)
  })
})
