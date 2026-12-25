// SPDX-License-Identifier: Apache-2.0
// Replace All in the parts and text boxes the editor does not hold as text (docs-word-fidelity.md, 10).
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { applyTrackedChangesXml, replaceInPart, replaceOutside } from '../src'
import { buildDocx } from './helpers/build-docx'

const hits = (find: string, text: string) => (line: string) =>
  [...line.matchAll(new RegExp(find, 'g'))].map(({ index, 0: found }) => ({
    from: index,
    to: index + found.length,
    text,
  }))
const r = (text: string, rPr = '') => `<w:r>${rPr}<w:t xml:space="preserve">${text}</w:t></w:r>`
const p = (inner: string) => `<w:p>${inner}</w:p>`
const B = '<w:rPr><w:b/></w:rPr>'
const by = (author: string) => `w:id="4" w:author="${author}" w:date="2026-12-01T00:00:00Z"`
/** neighbouring w:t of a run as one */
const joined = (xml: string) => xml.replaceAll('</w:t><w:t xml:space="preserve">', '')
const words = (xml: string) => xml.replace(/<w:(?:tab|br)\/>/g, '|').replace(/<[^>]+>/g, '')

it('replaces across runs in the format of the run the match starts in, and keeps the other bytes', () => {
  const other = p(r('Beta &amp; Co'))
  const { xml, count } = replaceInPart(
    p(r('My Ac', B) + r('me &lt;x&gt;')) + other,
    hits('Acme', 'A&B'),
  )
  expect(count).toBe(1)
  expect(joined(xml)).toBe(p(r('My A&amp;B', B) + r(' &lt;x&gt;')) + other)
})

it('a match over a tab and a replacement with a tab and a line break', () => {
  const { xml } = replaceInPart(
    p('<w:r><w:t>a</w:t><w:tab/><w:t>b</w:t></w:r>'),
    hits('a\tb', 'x\ty\nz'),
  )
  expect(words(xml)).toBe('x|y|z')
})

it('leaves fields, struck text, and locked or bound content controls', () => {
  const sdt = (pr: string, inner: string) =>
    `<w:sdt><w:sdtPr>${pr}</w:sdtPr><w:sdtContent>${inner}</w:sdtContent></w:sdt>`
  const char = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
  const xml = [
    p(char('begin') + r(' TITLE ') + char('separate') + r('Acme') + char('end')),
    p(`<w:fldSimple w:instr="TITLE">${r('Acme')}</w:fldSimple>`),
    p(`<w:del ${by('Bob')}><w:r><w:delText>Acme</w:delText></w:r></w:del>`),
    p(sdt('<w:lock w:val="contentLocked"/>', r('Acme'))),
    sdt('<w:lock w:val="sdtContentLocked"/>', p(r('Acme'))),
    p(sdt('<w:dataBinding w:xpath="/a"/>', r('Acme'))),
  ].join('')
  expect(replaceInPart(xml, hits('Acme', 'Apex'))).toEqual({ xml, count: 0 })
  const free = p(sdt('<w:lock w:val="sdtLocked"/>', r('Acme')))
  expect(replaceInPart(free, hits('Acme', 'Apex')).count).toBe(1)
})

it('with an author, the change is tracked: accepted it reads as new, rejected as before', () => {
  const xml =
    p(r('To Ac', B) + r('me now')) + p(`<w:hyperlink r:id="rId1">${r('Acme')}</w:hyperlink>`)
  const done = replaceInPart(xml, hits('Acme', 'Apex'), 'Ann')
  expect(done.count).toBe(2)
  expect(done.xml.match(/w:author="Ann"/g)).toHaveLength(5)
  const ids = [...done.xml.matchAll(/w:id="(\d+)"/g)].map(([, id]) => id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(words(applyTrackedChangesXml(done.xml, 'accept').xml)).toBe('To Apex nowApex')
  expect(words(applyTrackedChangesXml(done.xml, 'reject').xml)).toBe('To Acme nowAcme')
  expect(done.xml.indexOf('Apex')).toBeLessThan(done.xml.indexOf('delText'))
})

it("the author's own insertion is changed directly, another's stays", () => {
  const inserted = (author: string) => p(`<w:ins ${by(author)}>${r('Acme one')}</w:ins>`)
  const own = replaceInPart(inserted('Ann'), hits('Acme', 'Apex'), 'Ann')
  expect(joined(own.xml)).toBe(inserted('Ann').replace('Acme', 'Apex'))
  const bobs = inserted('Bob')
  expect(replaceInPart(bobs, hits('Acme', 'Apex'), 'Ann')).toEqual({ xml: bobs, count: 0 })
  expect(replaceInPart(bobs, hits('Acme', 'Apex')).count).toBe(1)
})

it('text beside a kept space keeps it, and a run with a text box changes the box alone', () => {
  const spaced = '<w:r><w:t>abc</w:t><w:t xml:space="preserve">Acme </w:t></w:r>'
  expect(replaceInPart(p(spaced), hits('Acme', 'Apex')).xml).toContain(
    '<w:t xml:space="preserve"> </w:t>',
  )
  const box = `<w:r><w:t>Acme</w:t><w:pict><w:txbxContent>${p(r('Acme'))}</w:txbxContent></w:pict></w:r>`
  const { xml, count } = replaceInPart(p(box), hits('Acme', 'Apex'))
  expect([words(xml), count]).toEqual(['AcmeApex', 1])
})

it('a recorded format change goes with each piece under its own id', () => {
  const format = `<w:rPr><w:b/><w:rPrChange ${by('Bob')}><w:rPr/></w:rPrChange></w:rPr>`
  const { xml } = replaceInPart(p(r('To Acme now', format)), hits('Acme', 'Apex'), 'Ann')
  expect(xml.match(/<w:rPrChange/g)).toHaveLength(3)
  const ids = [...xml.matchAll(/w:id="(\d+)"/g)].map(([, id]) => id)
  expect(new Set(ids).size).toBe(ids.length)
})

it('in the file: every header, footer, note and text box, and neither the body nor a kept place', async () => {
  const box = (text: string) => `<w:txbxContent>${p(r(text))}</w:txbxContent>`
  const shape = `<w:r><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice Requires="wps">${box('Acme')}</mc:Choice><mc:Fallback>${box('Acme')}</mc:Fallback></mc:AlternateContent></w:r>`
  const bytes = new Uint8Array(
    await buildDocx({
      bodyXml: p(r('Acme') + shape),
      headerXml: p(r('Acme')),
      footerXml: p(r('Acme')),
    }),
  )
  const parts = async (file: Uint8Array) => {
    const zip = await JSZip.loadAsync(file)
    const xml = await Promise.all(
      Object.values(zip.files)
        .filter(({ name }) => /word\/(?:document|header|footer)\d*\.xml$/.test(name))
        .map(async (part) => [
          part.name.replace(/word\/|\d*\.xml/g, ''),
          words(await part.async('string')).trim(),
        ]),
    )
    return Object.fromEntries(xml)
  }
  const done = await replaceOutside(bytes, hits('Acme', 'Apex'))
  // the text box is counted by what the session takes of it (takenHits)
  expect(done!.count).toBe(2)
  expect(await parts(done!.bytes)).toEqual({
    document: 'AcmeApexApex',
    header: 'Apex',
    footer: 'Apex',
  })
  const kept = await replaceOutside(bytes, hits('Acme', 'Apex'), undefined, 'header footer')
  expect(await parts(kept!.bytes)).toEqual({
    document: 'AcmeApexApex',
    header: 'Acme',
    footer: 'Acme',
  })
  expect(await replaceOutside(bytes, hits('Nowhere', ''))).toBeNull()
})
