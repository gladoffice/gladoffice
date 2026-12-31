// SPDX-License-Identifier: Apache-2.0
// docs/spec/cli-merge.md: filling a Word document from records.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  mergeDocument,
  mergeFieldNames,
  recordsForFields,
  type MergeHit,
  type MergeRecord,
} from '../src/mail-merge'
import { joinCopies } from '../src/mail-merge-join'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const p = (content: string) => `<w:p>${content}</w:p>`
const r = (text: string, format = '') =>
  `<w:r>${format}<w:t xml:space="preserve">${text}</w:t></w:r>`
const field = (code: string, shown = 'x', format = '') =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>` +
  `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${r(shown, format)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
const docx = (body: string, more: Record<string, string> = {}) =>
  zipSync({
    'word/document.xml': strToU8(
      `<w:document xmlns:w="${W}"><w:body>${body}<w:sectPr/></w:body></w:document>`,
    ),
    ...Object.fromEntries(Object.entries(more).map(([name, xml]) => [name, strToU8(xml)])),
  })
const people = (...names: string[]): MergeRecord[] =>
  names.map((name) => ({ values: new Map([['Name', name]]) }))
const xmlOf = (parts: Record<string, Uint8Array>, part = 'word/document.xml') =>
  strFromU8(parts[part]!)
const textOf = (xml: string) => xml.replace(/<\/w:p>/g, '|').replace(/<[^>]+>/g, '')

describe('mail merge of a Word document', () => {
  it('fills {{fields}} across runs, and never takes a value for a field', () => {
    const file = docx(p(r('Dear {{Na', '<w:rPr><w:b/></w:rPr>') + r('me}}, {{Gone}}')))
    const hits: MergeHit[] = []
    const [first, second] = mergeDocument(file, people('{{Name}}', 'A & B'), {
      onHit: (hit) => hits.push(hit),
    })
    expect(textOf(xmlOf(first!.parts))).toBe('Dear {{Name}}, {{Gone}}|')
    expect(textOf(xmlOf(second!.parts))).toBe('Dear A &amp; B, {{Gone}}|')
    expect(hits.map(({ key, filled, record }) => [key, filled, record])).toEqual([
      ['Name', true, 0],
      ['Gone', false, 0],
      ['Name', true, 1],
      ['Gone', false, 1],
    ])
  })

  it('fills Word’s merge fields in the format of their result, and leaves other fields', () => {
    const bold = '<w:rPr><w:b/></w:rPr>'
    const file = docx(
      p(field('MERGEFIELD First_Name \\* Upper', '«First_Name»', bold) + field('PAGE', '1')) +
        p(
          `<w:fldSimple w:instr=" MERGEFIELD &quot;Town&quot; \\f &quot;!&quot; ">${r('«Town»')}</w:fldSimple>`,
        ) +
        p(field('MERGEFIELD Other', '«Other»')),
    )
    const hits: MergeHit[] = []
    const values = new Map([
      ['First Name', 'Ada'],
      ['Town', 'Oslo'],
    ])
    const [copy] = mergeDocument(file, [{ values }], { onHit: (hit) => hits.push(hit) })
    const xml = xmlOf(copy!.parts)
    expect(xml).toContain(`<w:r>${bold}<w:t xml:space="preserve">ADA</w:t></w:r>`)
    expect(textOf(xml)).toBe('ADA PAGE 1|Oslo!| MERGEFIELD Other «Other»|')
    expect(hits.filter(({ filled }) => !filled).map(({ placeholder }) => placeholder)).toEqual([
      '«Other»',
    ])
  })

  it('a NEXT field goes on with the next record on the same copy', () => {
    const file = docx(p(r('{{Name}} ') + field('NEXT') + r('{{Name}}')))
    const copies = mergeDocument(file, people('Ada', 'Lin', 'Sam'))
    expect(copies.map(({ parts, first }) => [first, textOf(xmlOf(parts))])).toEqual([
      [0, 'Ada Lin|'],
      [2, 'Sam |'],
    ])
  })

  it('labels fill the cells as wide as the first, one record each, over as many sheets as needed', () => {
    const cell = (width: number, content: string) =>
      `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${content}</w:tc>`
    const label = `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${r('To {{Name}}')}</w:p>`
    const row = (first: string) =>
      `<w:tr>${cell(3000, first)}${cell(100, '<w:p/>')}${cell(3000, '<w:p/>')}</w:tr>`
    const file = docx(`<w:tbl>${row(label)}${row('<w:p/>')}</w:tbl><w:p/>`)
    const copies = mergeDocument(file, people('A', 'B', 'C', 'D', 'E'), { labels: true })
    expect(copies.map(({ first }) => first)).toEqual([0, 4])
    expect(textOf(xmlOf(copies[0]!.parts)).split('|').filter(Boolean)).toEqual([
      'To A',
      'To B',
      'To C',
      'To D',
    ])
    // the last sheet's other labels are empty, without the words around the field
    expect(textOf(xmlOf(copies[1]!.parts))).toBe('To E||||')
    expect(xmlOf(copies[0]!.parts).match(/<w:jc w:val="center"\/>/g)).toHaveLength(4)
  })

  it('a row naming a list repeats for each entry, its text no field; an empty list takes it away', () => {
    const cells = (...texts: string[]) =>
      `<w:tr>${texts.map((text) => `<w:tc>${p(r(text))}</w:tc>`).join('')}</w:tr>`
    const file = docx(
      `<w:tbl>${cells('Item', 'For')}${cells('{{items.name}}', '{{Name}}')}</w:tbl>${p('')}`,
    )
    const merge = (items: unknown[]) => {
      const hits: MergeHit[] = []
      const [copy] = mergeDocument(
        file,
        [{ values: new Map([['Name', 'Ada']]), arrays: new Map([['items', items]]) }],
        { onHit: (hit) => hits.push(hit) },
      )
      return { text: textOf(xmlOf(copy!.parts)), hits }
    }
    const { text, hits } = merge([{ name: 'Tea' }, { name: '{{Name}}' }])
    expect(text).toBe('Item|For|Tea|Ada|{{Name}}|Ada||')
    expect(hits.map(({ key }) => key)).toEqual(['items.name', 'Name'])
    expect(merge([]).text).toBe('Item|For||')
  })

  it('text in the runs of a field’s marks stays', () => {
    const mark = (type: string) => `<w:fldChar w:fldCharType="${type}"/>`
    const code = (name: string) => `<w:instrText> MERGEFIELD ${name} </w:instrText>`
    const bold = '<w:rPr><w:b/></w:rPr>'
    const file = docx(
      p(
        `<w:r>${bold}<w:t>Dear </w:t>${mark('begin')}</w:r><w:r>${code('Name')}${mark('separate')}<w:t>x</w:t></w:r>` +
          `<w:r>${bold}${mark('end')}<w:t>, of </w:t>${mark('begin')}${code('Town')}${mark('end')}<w:t>!</w:t></w:r>`,
      ),
    )
    const values = new Map([
      ['Name', 'Ada'],
      ['Town', 'Oslo'],
    ])
    const xml = xmlOf(mergeDocument(file, [{ values }])[0]!.parts)
    expect(textOf(xml)).toBe('Dear Ada, of Oslo!|')
    expect(xml.match(/<w:r>/g)).toHaveLength(xml.match(/<\/w:r>/g)!.length)
    expect(xml).toContain(`<w:r>${bold}<w:t>!</w:t></w:r>`)
  })

  const table = (content: string) => `<w:tbl><w:tr><w:tc>${p(content)}</w:tc></w:tr></w:tbl>`

  it('a row after NEXT repeats for the next record’s list', () => {
    const file = docx(p(r('{{Name}}') + field('NEXT')) + table(r('{{Name}} {{items}}')))
    const record = (name: string, ...items: string[]) => ({
      values: new Map([['Name', name]]),
      arrays: new Map([['items', items]]),
    })
    const hits: MergeHit[] = []
    const copies = mergeDocument(file, [record('Ada', 'x'), record('Bo', 'a', 'b')], {
      onHit: (hit) => hits.push(hit),
    })
    expect(copies.map(({ parts }) => textOf(xmlOf(parts)))).toEqual(['Ada|Bo a|Bo b|'])
    expect(hits.map(({ key, record }) => [key, record])).toEqual([
      ['Name', 1],
      ['items', 1],
      ['Name', 0],
    ])
  })

  it('a picture that divides a field stays in a repeated row', () => {
    const file = docx(table(r('{{items}} {{na') + '<w:r><w:drawing/></w:r>' + r('me}}')))
    const record = { values: new Map([['name', 'Ann']]), arrays: new Map([['items', ['x', 'y']]]) }
    const xml = xmlOf(mergeDocument(file, [record])[0]!.parts)
    expect(textOf(xml)).toBe('x {{name}}|y {{name}}|')
    expect(xml.match(/<w:drawing\/>/g)).toHaveLength(2)
  })

  it('a merge field reads its column in a repeated row, and one record without it is told', () => {
    const file = docx(
      p(field('MERGEFIELD First_Name')) +
        table(r('{{items}} ') + field('MERGEFIELD First_Name \\* Upper')),
    )
    const arrays = new Map([['items', ['x', 'y']]])
    const hits: MergeHit[] = []
    const copies = mergeDocument(
      file,
      [
        { values: new Map([['First Name', 'Ada']]), arrays },
        { values: new Map(), arrays },
      ],
      { onHit: (hit) => hits.push(hit) },
    )
    expect(copies.map(({ parts }) => textOf(xmlOf(parts)))).toEqual([
      'Ada|x ADA|y ADA|',
      '«First_Name»|x «First_Name»|y «First_Name»|',
    ])
    const told = hits.filter(({ key }) => key !== 'items')
    expect(told.map(({ key, filled, record }) => [key, filled, record])).toEqual([
      ['First Name', true, 0],
      ['First Name', true, 0],
      ['First_Name', false, 1],
      ['First_Name', false, 1],
    ])
  })

  it('names the fields after NEXT', () => {
    const file = docx(p(r('{{Name}}') + field('NEXT') + r('{{Town}}')))
    expect(mergeFieldNames(file)).toEqual(['Name', 'Town'])
  })

  it('a label with a recorded paragraph change stays whole', () => {
    const change =
      '<w:pPr><w:jc w:val="center"/><w:pPrChange w:id="1" w:author="A"><w:pPr><w:jc w:val="left"/></w:pPr></w:pPrChange></w:pPr>'
    const cell = (content: string) => `<w:tc>${content}</w:tc>`
    const label = `<w:p>${change}${r('{{Name}}')}</w:p>`
    const row = `<w:tr>${cell(label)}${cell('<w:p/>')}${cell('<w:p/>')}</w:tr>`
    const xml = xmlOf(
      mergeDocument(docx(`<w:tbl>${row}</w:tbl>`), people('A', 'B'), { labels: true })[0]!.parts,
    )
    expect(textOf(xml)).toBe('A|B||')
    expect(xml.split(change)).toHaveLength(4)
    expect(xml).toContain(`<w:p>${change}</w:p></w:tc>`)
  })

  it('names the fields of the body and headers, and finds their columns in any case', () => {
    const file = docx(p(r('{{Name}} {{name}} {{Fee}}') + field('MERGEFIELD Post_Code')), {
      'word/header1.xml': `<w:hdr xmlns:w="${W}">${p(r('{{Ref}}'))}</w:hdr>`,
    })
    const names = mergeFieldNames(file)
    expect(new Set(names)).toEqual(new Set(['Name', 'name', 'Fee', 'Post_Code', 'Ref']))
    const { records, missing } = recordsForFields(
      names,
      ['NAME', 'fee', 'Post code'],
      [{ NAME: 'Ada', fee: '3', 'Post code': '0150' }],
    )
    expect(missing).toEqual(['Ref'])
    const [copy] = mergeDocument(file, records)
    expect(textOf(xmlOf(copy!.parts))).toBe('Ada Ada 30150|')
    expect(textOf(xmlOf(copy!.parts, 'word/header1.xml'))).toBe('{{Ref}}|')
  })

  it('joined copies end their sections in the last paragraph, with no page more', () => {
    const table = `<w:tbl><w:tr><w:tc>${p(r('{{Name}}'))}</w:tc></w:tr></w:tbl>`
    for (const last of [
      '<w:p/>',
      '<w:p/><w:p/>',
      '<w:p><w:pPr><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>',
    ]) {
      const file = docx(table + last)
      const joined = unzipSync(
        joinCopies(mergeDocument(file, people('A', 'B')).map(({ parts }) => parts)),
      )
      const xml = xmlOf(joined)
      expect(textOf(xml)).toMatch(/^A\|\|B\|+$/)
      expect(xml.match(/<w:sectPr\/>/g)).toHaveLength(2)
      expect(xml).toMatch(/<w:sectPr\/><\/w:pPr><\/w:p><w:tbl>/)
    }
  })
})
