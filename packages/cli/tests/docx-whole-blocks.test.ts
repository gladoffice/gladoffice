// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const helpers = join(__dirname, '../../docx-engine/tests/helpers/build-docx')
const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
async function make(bodyXml: string, options = {}) {
  const { buildDocx } = await import(helpers)
  const path = join(tempDir(), 'sample.docx')
  writeFileSync(path, await buildDocx({ bodyXml, ...options }))
  return path
}
async function apply(path: string, op: unknown, ...flags: string[]) {
  const ops = join(tempDir(), 'ops.json')
  writeFileSync(ops, JSON.stringify([op]))
  const result = await run(['docs', 'apply', path, '--ops', ops, ...flags])
  expect(result.code, result.stderr).toBe(0)
  return strFromU8(unzipSync(readFileSync(path))['word/document.xml']!)
}
const remove = (...blockIndexes: number[]) => ({ op: 'deleteBlocks', target: { blockIndexes } })
it('a surviving section keeps each inherited header and footer after a break goes or moves', async () => {
  const refs = ['header', 'footer'].flatMap((kind) =>
    ['default', 'first', 'even'].map(
      (type) =>
        `<w:${kind}Reference w:type="${type}" r:id="rId${kind === 'header' ? 'H' : 'F'}1"/>`,
    ),
  )
  const br = (tags: string) => `<w:p><w:pPr><w:sectPr>${tags}</w:sectPr></w:pPr></w:p>`
  for (const mode of ['delete', 'accept', 'move']) {
    const path = await make(br(refs.join('')) + p('A') + br('') + p('B'), {
      headerXml: p('Private'),
      footerXml: p('Mark'),
      sectPrXml: '<w:sectPr ><w:titlePg/></w:sectPr>',
    })
    if (mode === 'accept') await apply(path, remove(0), '--track')
    const xml = await apply(
      path,
      mode === 'accept'
        ? { op: 'acceptChanges', all: true }
        : mode === 'move'
          ? { op: 'moveBlocks', blockIndexes: [0], afterBlockIndex: 2 }
          : remove(0),
    )
    const first = xml.match(/<w:sectPr\b.*?<\/w:sectPr>/)![0]
    for (const ref of refs) expect(first).toContain(ref)
    const final = await apply(path, remove(...(mode === 'move' ? [1, 2] : [1])))
    for (const ref of refs) expect(final).toContain(ref)
  }
}, 120000)

it('deleting empty field boundaries keeps the field around its surviving results', async () => {
  const mark = (kind: string) => `<w:r><w:fldChar w:fldCharType="${kind}"/></w:r>`
  for (const code of ['TOC', 'INDEX', 'BIBLIOGRAPHY', 'FORMTEXT']) {
    const body =
      `<w:p>${mark('begin')}<w:r><w:instrText>${code}</w:instrText></w:r>${mark('separate')}</w:p>` +
      p('Alpha') +
      p('Beta') +
      `<w:p>${mark('end')}</w:p>` +
      p('Outside')
    for (const indexes of [[0], [3], [0, 3]]) {
      const xml = await apply(await make(body), remove(...indexes))
      expect(xml).toMatch(/fldCharType="begin".*Alpha.*Beta.*fldCharType="end".*Outside/s)
      expect(xml).toContain(code)
      expect(xml.match(/fldCharType="end"/g)).toHaveLength(1)
    }
    const blank = await apply(await make(body.replace(p('Alpha'), '<w:p/>')), remove(0))
    expect(blank).toMatch(/<w:p(?: [^>]*[^/])?><w:r><w:fldChar w:fldCharType="begin"/)
    expect(await apply(await make(body), remove(0, 1, 2, 3))).not.toContain('fldChar')
  }
})

it('a flat same-kind list rewrite keeps each level and repeats the last for extra items', async () => {
  const item = (level: number) =>
    `<w:p><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>Clause</w:t></w:r></w:p>`
  const numberingXml =
    '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="1">' +
    [0, 1]
      .map(
        (level) =>
          `<w:lvl w:ilvl="${level}"><w:numFmt w:val="decimal"/><w:lvlText w:val="%${level + 1}."/></w:lvl>`,
      )
      .join('') +
    '</w:abstractNum><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>'
  const path = await make(item(0) + item(1), { numberingXml })
  const replace = { op: 'replaceBlocks', startBlockIndex: 0, endBlockIndex: 1 }
  const xml = await apply(path, { ...replace, html: '<ol><li>A</li><li>B</li><li>C</li></ol>' })
  expect(xml.match(/<w:ilvl w:val="1"/g)).toHaveLength(2)
  expect(xml.match(/<w:numId w:val="2"/g)).toHaveLength(3)
  const below = await apply(path, {
    ...replace,
    startBlockIndex: 1,
    html: '<ol><li>E<ol><li>F</li></ol></li></ol>',
  })
  expect([...below.matchAll(/<w:ilvl w:val="(\d)"/g)].map(([, level]) => level)).toEqual([
    '0',
    '1',
    '2',
    '1',
  ])
  expect(
    await apply(path, { ...replace, endBlockIndex: 3, html: '<ul><li>D</li></ul>' }),
  ).not.toContain('<w:numId w:val="2"')
})
