// SPDX-License-Identifier: Apache-2.0
// Mail merge over records (docs/spec/cli-merge.md).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { joinCopies } from '@gladoffice/docs-core/mail-merge-join'
import { run, tempDir } from './helpers'

async function documentXml(path: string): Promise<string> {
  const zip = await JSZip.loadAsync(readFileSync(path))
  return zip.file('word/document.xml')!.async('string')
}

async function template(dir: string, md: string, ext = 'docx'): Promise<string> {
  const source = join(dir, 'template.md')
  writeFileSync(source, md)
  const out = join(dir, `template.${ext}`)
  expect((await run(['create', '--type', ext, '--from', source, '--out', out])).code).toBe(0)
  return out
}

const LETTER = '# Dear {{name}}\n\nYour order ships on {{date}}.\n'

describe('gladoffice merge with records', () => {
  it('an array of records makes one docx with a section per record', async () => {
    const dir = tempDir()
    const docx = await template(dir, LETTER)
    const out = join(dir, 'letters.docx')
    const data = JSON.stringify([
      { name: 'Ada', date: 'Monday' },
      { name: 'Lin', date: 'Tuesday' },
      { name: 'Sam' },
    ])
    const r = await run(['merge', docx, '--data', data, '--out', out, '--json'])
    expect(r.code).toBe(0)
    const j = r.json()
    expect(j.summary).toBe(
      '3 records merged into one document: 5 placeholders filled, 1 unresolved',
    )
    expect(j.detail).toMatchObject({ format: 'docx', records: 3, filled: 5 })
    expect(j.detail.unresolved_placeholders).toEqual([
      { placeholder: '{{date}}', key: 'date', cause: 'no_key', location: { record: 3, block: 1 } },
    ])
    const xml = await documentXml(out)
    const text = xml.replace(/<[^>]+>/g, '')
    expect(text.indexOf('Dear Ada')).toBeGreaterThan(-1)
    expect(text.indexOf('Dear Lin')).toBeGreaterThan(text.indexOf('Dear Ada'))
    expect(text.indexOf('Dear Sam')).toBeGreaterThan(text.indexOf('Dear Lin'))
    // two section breaks between the three letters, then the body's own section
    expect(xml.match(/<w:sectPr\b/g)).toHaveLength(3)
    expect(xml).toMatch(/<\/w:sectPr><\/w:body>/)
    // the joined package is as valid as the template
    const { validateOoxml, newProblems, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    if (xmllintAvailable())
      expect(newProblems(await validateOoxml(docx), await validateOoxml(out))).toEqual([])
    // --on-missing error refuses the whole run and writes nothing
    const strict = join(dir, 'strict.docx')
    const refused = await run([
      'merge',
      docx,
      '--data',
      data,
      '--out',
      strict,
      '--on-missing',
      'error',
    ])
    expect(refused.code).not.toBe(0)
    expect(existsSync(strict)).toBe(false)
  })

  it('a CSV file is read as records, every value as text', async () => {
    const dir = tempDir()
    const docx = await template(dir, '# {{name}} {{postcode}}\n\nFee: {{fee}}\n')
    const csv = join(dir, 'records.csv')
    writeFileSync(csv, 'name,postcode,fee\nAgaña,01067,980.00\n"B, Jr",00501,1e3\n', 'latin1')
    const out = join(dir, 'letters.docx')
    const r = await run(['merge', docx, '--data', csv, '--out', out, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({ records: 2, filled: 6 })
    const text = (await documentXml(out)).replace(/<[^>]+>/g, '')
    expect(text).toContain('Agaña 01067')
    expect(text).toContain('Fee: 980.00')
    expect(text).toContain('B, Jr 00501')
    expect(text).toContain('Fee: 1e3')
  })

  it('a CSV file with two columns of one name is refused', async () => {
    const dir = tempDir()
    const docx = await template(dir, '# {{name}} {{amount}}\n')
    const csv = join(dir, 'records.csv')
    writeFileSync(csv, 'name,amount,,amount,\nA,12,,13,\n')
    const out = join(dir, 'letters.docx')
    const r = await run(['merge', docx, '--data', csv, '--out', out, '--json'])
    expect(r.code).not.toBe(0)
    expect(r.json().message).toMatch(/named "amount";/)
    expect(existsSync(out)).toBe(false)
  })

  it('--split writes one file per record named by {n} or a field', async () => {
    const dir = tempDir()
    const docx = await template(dir, LETTER)
    const data = JSON.stringify([
      { name: 'Ada', date: 'Monday' },
      { name: 'Lin / Co', date: 'Tuesday' },
    ])
    const r = await run([
      'merge',
      docx,
      '--data',
      data,
      '--out',
      join(dir, 'letter-{{name}}.docx'),
      '--split',
      '--json',
    ])
    expect(r.code).toBe(0)
    expect(r.json().detail.outputs).toEqual([
      join(dir, 'letter-Ada.docx'),
      join(dir, 'letter-Lin - Co.docx'),
    ])
    expect(await documentXml(join(dir, 'letter-Ada.docx'))).toContain('Monday')
    expect(await documentXml(join(dir, 'letter-Lin - Co.docx'))).toContain('Tuesday')
    // without {n} or a field each file is numbered
    const numbered = await run([
      'merge',
      docx,
      '--data',
      data,
      '--out',
      join(dir, 'n.docx'),
      '--split',
    ])
    expect(numbered.code).toBe(0)
    expect(existsSync(join(dir, 'n-1.docx')) && existsSync(join(dir, 'n-2.docx'))).toBe(true)
  })

  it('a table row naming an array field repeats once per entry', async () => {
    const dir = tempDir()
    const docx = await template(
      dir,
      '# Order for {{customer}}\n\n| Item | Qty |\n| --- | --- |\n| {{items.name}} | {{items.qty}} |\n| Total | {{total}} |\n',
    )
    const out = join(dir, 'order.docx')
    const data = {
      customer: 'Ada',
      items: [
        { name: 'Bread', qty: 2 },
        { name: 'Milk & honey', qty: 1 },
      ],
      total: 3,
    }
    const r = await run(['merge', docx, '--data', JSON.stringify(data), '--out', out, '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail.unresolved_placeholders).toEqual([])
    const xml = await documentXml(out)
    expect(xml).not.toContain('{{')
    expect(xml.match(/<w:tr\b/g)).toHaveLength(4)
    const text = xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
    expect(text).toMatch(/Bread 2 Milk &amp; honey 1 Total 3/)
    // an empty array removes the row
    const none = join(dir, 'none.docx')
    const empty = { ...data, items: [] }
    expect((await run(['merge', docx, '--data', JSON.stringify(empty), '--out', none])).code).toBe(
      0,
    )
    expect((await documentXml(none)).match(/<w:tr\b/g)).toHaveLength(2)
  })

  it('two records that would write the same file are refused', async () => {
    const dir = tempDir()
    const docx = await template(dir, LETTER)
    // equal after the file-name cleaning: "/" and ":" both become "-"
    const data = JSON.stringify([
      { name: 'A/B', date: 'Monday' },
      { name: 'C', date: 'Tuesday' },
      { name: 'A:B', date: 'Friday' },
    ])
    const r = await run([
      'merge',
      docx,
      '--data',
      data,
      '--out',
      join(dir, 'letter-{{name}}.docx'),
      '--split',
      '--json',
    ])
    expect(r.code).toBe(1)
    expect(r.json().message).toMatch(/two records would write the same file/)
    for (const name of ['letter-A-B.docx', 'letter-C.docx'])
      expect(existsSync(join(dir, name)), name).toBe(false)
  })

  it('each record starts a new page with the template page size, margins and headers', async () => {
    const dir = tempDir()
    const plain = await template(dir, LETTER)
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    const files = unzipSync(readFileSync(plain))
    const section = `<w:sectPr><w:headerReference w:type="default" r:id="rIdLetterhead"/><w:type w:val="continuous"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="2268" w:right="1134" w:bottom="1134" w:left="1701" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>`
    files['word/document.xml'] = strToU8(
      strFromU8(files['word/document.xml']!)
        .replace(/<w:document\b/, `<w:document xmlns:r="${R}"`)
        .replace(/xmlns:r="[^"]*"(?=[^>]*xmlns:r=)/, '')
        .replace(/<w:sectPr\b[^]*?<\/w:sectPr>|<w:sectPr\/>/, section),
    )
    files['word/header9.xml'] = strToU8(
      `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>ACME LETTERHEAD</w:t></w:r></w:p></w:hdr>`,
    )
    files['word/_rels/document.xml.rels'] = strToU8(
      strFromU8(files['word/_rels/document.xml.rels']!).replace(
        '</Relationships>',
        `<Relationship Id="rIdLetterhead" Type="${R}/header" Target="header9.xml"/></Relationships>`,
      ),
    )
    files['[Content_Types].xml'] = strToU8(
      strFromU8(files['[Content_Types].xml']!).replace(
        '</Types>',
        '<Override PartName="/word/header9.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>',
      ),
    )
    const docx = join(dir, 'letterhead.docx')
    writeFileSync(docx, zipSync(files))
    const out = join(dir, 'letters.docx')
    const data = JSON.stringify([
      { name: 'Ada', date: 'Monday' },
      { name: 'Lin', date: 'Tuesday' },
      { name: 'Sam', date: 'Friday' },
    ])
    const r = await run(['merge', docx, '--data', data, '--out', out, '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const xml = await documentXml(out)
    const sections = xml.match(/<w:sectPr\b[^]*?<\/w:sectPr>/g)!
    expect(sections).toHaveLength(3)
    for (const s of sections) {
      expect(s).toContain('<w:pgSz w:w="11906" w:h="16838"/>')
      expect(s).toMatch(/<w:pgMar w:top="2268" w:right="1134" w:bottom="1134" w:left="1701"/)
      expect(s).toMatch(/<w:headerReference w:type="default" r:id="rIdLetterhead"\/>/)
      // no type means a new page; a continuous section would run a letter on after the last
      expect(s).not.toMatch(/<w:type w:val="(continuous|nextColumn)"\/>/)
    }
    // the records are split exactly at the section breaks, in order
    const text = (s: string) => s.replace(/<[^>]+>/g, '')
    const pieces = xml.split(/<w:sectPr\b[^]*?<\/w:sectPr>/)
    expect(text(pieces[0]!)).toContain('Dear Ada')
    expect(text(pieces[1]!)).toContain('Dear Lin')
    expect(text(pieces[1]!)).not.toContain('Ada')
    expect(text(pieces[2]!)).toContain('Dear Sam')
    const zip = await JSZip.loadAsync(readFileSync(out))
    expect(await zip.file('word/header9.xml')!.async('string')).toContain('ACME LETTERHEAD')
  })

  it('records merge into one file for docx only', async () => {
    const dir = tempDir()
    const xlsx = join(dir, 'table.json')
    writeFileSync(xlsx, JSON.stringify({ sheets: [{ name: 'A', rows: [['{{name}}']] }] }))
    const book = join(dir, 'template.xlsx')
    expect((await run(['create', '--type', 'xlsx', '--from', xlsx, '--out', book])).code).toBe(0)
    const data = JSON.stringify([{ name: 'Ada' }, { name: 'Lin' }])
    const r = await run(['merge', book, '--data', data, '--out', join(dir, 'out.xlsx'), '--json'])
    expect(r.code).not.toBe(0)
    expect(r.stdout + r.stderr).toMatch(/--split/)
    const split = await run([
      'merge',
      book,
      '--data',
      data,
      '--out',
      join(dir, 'book-{n}.xlsx'),
      '--split',
    ])
    expect(split.code).toBe(0)
    expect(existsSync(join(dir, 'book-2.xlsx'))).toBe(true)
  })
})

describe('joining records into one document', () => {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const copy = (body: string) => ({
    'word/document.xml': strToU8(
      `<w:document xmlns:w="${W}"><w:body>${body}<w:sectPr/></w:body></w:document>`,
    ),
  })
  const mark = (name: string, id: number) =>
    `<w:p><w:bookmarkStart w:id="${id}" w:name="${name}"/><w:r><w:t>x</w:t></w:r><w:bookmarkEnd w:id="${id}"/></w:p>`

  it('two records sharing a bookmark name are refused', () => {
    expect(() => joinCopies([copy(mark('Person_2', 1)), copy(mark('Person', 2))])).toThrow(
      /share the bookmark Person_2/,
    )
  })

  it('two records sharing a bookmark id are refused', () => {
    expect(() => joinCopies([copy(mark('A', 100002)), copy(mark('B', 2))])).toThrow(
      /share the bookmark/,
    )
  })

  it('a bookmark in a text box and in its fallback copy is read once', () => {
    const box = (name: string, id: number) =>
      `<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps">${mark(name, id)}</mc:Choice><mc:Fallback>${mark(name, id)}</mc:Fallback></mc:AlternateContent></w:r></w:p>`
    expect(() =>
      joinCopies([copy(box('BillingAddress', 1)), copy(box('BillingAddress', 1))]),
    ).not.toThrow()
  })

  it('bookmarks written with single quotes are read by their names and ids', () => {
    const single = (name: string, id: number) => mark(name, id).replaceAll('"', "'")
    expect(() => joinCopies([copy(`${single('Party', 1)}${single('Amount', 2)}`)])).not.toThrow()
  })

  it('each record keeps its own _GoBack, written as before', () => {
    const joined = joinCopies([copy(mark('_GoBack', 0)), copy(mark('_GoBack', 0))])
    const xml = strFromU8(unzipSync(joined)['word/document.xml']!)
    expect(xml.match(/w:name="_GoBack"/g)).toHaveLength(2)
    expect(xml).toContain('w:id="100000"')
  })
})

it('each letter keeps its own filled notes and comment threads', async () => {
  const dir = tempDir(),
    doc = await template(dir, LETTER),
    out = join(dir, 'out.docx')
  const parts = unzipSync(readFileSync(doc))
  const p = '<w:p><w:r><w:t>{{name}}</w:t></w:r></w:p>'
  let refs =
    '<w:commentRangeStart w:id="0"/><w:r><w:t>Here</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>'
  for (const n of ['footnote', 'endnote']) {
    refs += '<w:r><w:' + n + 'Reference w:id="1"/></w:r>'
    parts['word/' + n + 's.xml'] = strToU8(
      `<w:${n}s><w:${n} w:type="separator" w:id="-1"><w:p/></w:${n}><w:${n} w:id="1">${p}</w:${n}></w:${n}s>`,
    )
  }
  parts['word/document.xml'] = strToU8(
    strFromU8(parts['word/document.xml']!).replace(
      '<w:body>',
      `<w:body><w:p>${refs}</w:p><w:sdt><w:sdtPr><w:id w:val="-42"/></w:sdtPr><w:sdtContent><w:p/></w:sdtContent></w:sdt>`,
    ),
  )
  parts['word/comments.xml'] = strToU8(
    '<w:comments><w:comment w:id="0"><w:p w14:paraId="000000AB"/></w:comment><w:comment w:id="1"><w:p w14:paraId="000000CD"/></w:comment></w:comments>',
  )
  parts['word/commentsExtended.xml'] = strToU8(
    '<w15:commentsEx><w15:commentEx w15:paraId="000000AB"/><w15:commentEx w15:paraId="000000CD" w15:paraIdParent="000000AB"/></w15:commentsEx>',
  )
  parts['word/commentsIds.xml'] = strToU8(
    '<w16cid:commentsIds><w16cid:commentId w16cid:paraId="000000AB" w16cid:durableId="000000EF"/></w16cid:commentsIds>',
  )
  parts['word/commentsExtensible.xml'] = strToU8(
    '<w16cex:commentsExtensible><w16cex:commentExtensible w16cex:durableId="000000EF"/></w16cex:commentsExtensible>',
  )
  writeFileSync(doc, zipSync(parts))
  const r = await run(['merge', doc, '--data', '[{"name":"Ada"},{"name":"Lin"}]', '--out', out])
  expect(r.code, r.stderr).toBe(0)
  const zip = unzipSync(readFileSync(out))
  const xml = (n: string) => strFromU8(zip['word/' + n + '.xml']!)
  const ids = (n: string, re: RegExp) => Array.from(xml(n).matchAll(re), (m) => m[1])
  for (const n of ['footnote', 'endnote']) {
    const refs = ids('document', new RegExp(n + 'Reference w:id="(.*?)"', 'g'))
    expect(new Set(refs).size).toBe(2)
    expect(ids(n + 's', /w:id="(.*?)"/g)).toEqual(['-1', ...refs])
    expect(xml(n + 's')).toMatch(/Ada.*Lin/s)
  }
  expect(new Set(ids('document', /<w:id w:val="(.*?)"/g)).size).toBe(2)
  const comments = ids('comments', /w:id="(.*?)"/g)
  expect(new Set(comments).size).toBe(4)
  for (const tag of ['RangeStart', 'RangeEnd', 'Reference'])
    expect(ids('document', new RegExp('comment' + tag + ' w:id="(.*?)"', 'g'))).toEqual([
      comments[0],
      comments[2],
    ])
  const paras = ids('comments', /paraId="(.*?)"/g)
  expect(new Set(paras).size).toBe(4)
  expect(ids('commentsExtended', /paraId="(.*?)"/g)).toEqual(paras)
  for (const n of ['commentsExtended', 'commentsIds'])
    expect(
      ids(n, /paraId(?:Parent)?="(.*?)"/g).filter((_, i) => n === 'commentsIds' || i % 3 === 2),
    ).toEqual([paras[0], paras[2]])
  const durable = ids('commentsIds', /durableId="(.*?)"/g)
  expect(new Set(durable).size).toBe(2)
  expect(ids('commentsExtensible', /durableId="(.*?)"/g)).toEqual(durable)
})

it('repeated rows keep field syntax in supplied text literal', async () => {
  const dir = tempDir()
  const path = await template(
    dir,
    '| Example | Author |\n| --- | --- |\n| {{examples}} | {{name}} |\n',
  )
  const out = join(dir, 'examples.docx')
  const data = { examples: ['Use {{name}}', 'R&D'], name: 'Sam' }
  const r = await run(['merge', path, '--data', JSON.stringify(data), '--out', out, '--json'])
  expect(r.code).toBe(0)
  expect((await documentXml(out)).replace(/<[^>]+>/g, '')).toContain('Use {{name}}SamR&amp;DSam')
})

it('strict merge refuses a field that another field divides', async () => {
  const dir = tempDir()
  const path = await template(dir, 'Hello MARK\n')
  const parts = unzipSync(readFileSync(path))
  const page = '<w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple>'
  parts['word/document.xml'] = strToU8(
    strFromU8(parts['word/document.xml']!).replace(
      /<w:p\b(?:(?!<w:p\b)[^])*?MARK[^]*?<\/w:p>/,
      `<w:p><w:r><w:t>{{na</w:t></w:r>${page}<w:r><w:t>me}}</w:t></w:r></w:p>`,
    ),
  )
  writeFileSync(path, zipSync(parts))
  const out = join(dir, 'order.docx')
  const r = await run([
    'merge',
    path,
    '--data',
    JSON.stringify({ name: 'Tea' }),
    '--out',
    out,
    '--on-missing',
    'error',
    '--json',
  ])
  expect(r.code).toBe(1)
  expect(r.stdout).toContain('split_placeholder')
  expect(existsSync(out)).toBe(false)
})

it('strict merge refuses a divided field also where NEXT puts two records on a copy', async () => {
  const dir = tempDir()
  const path = await template(dir, 'Hello MARK\n')
  const parts = unzipSync(readFileSync(path))
  const fieldOf = (code: string) =>
    `<w:fldSimple w:instr=" ${code} "><w:r><w:t>1</w:t></w:r></w:fldSimple>`
  const text = (words: string) => `<w:r><w:t>${words}</w:t></w:r>`
  const make = (divided: string) => {
    const line = `${text('{{name}}')}${fieldOf('NEXT')}${text('{{name}}')}`
    const xml = strFromU8(unzipSync(readFileSync(path))['word/document.xml']!).replace(
      /<w:p\b(?:(?!<w:p\b)[^])*?MARK[^]*?<\/w:p>/,
      `<w:p>${line}</w:p><w:p>${divided}</w:p>`,
    )
    const file = join(dir, `next-${divided.length}.docx`)
    writeFileSync(file, zipSync({ ...parts, 'word/document.xml': strToU8(xml) }))
    return file
  }
  const data = JSON.stringify([{ name: 'Tea' }, { name: 'Rye' }])
  const merge = (file: string, out: string) =>
    run(['merge', file, '--data', data, '--out', join(dir, out), '--on-missing', 'error', '--json'])
  const divided = await merge(make(`${text('{{na')}${fieldOf('PAGE')}${text('me}}')}`), 'a.docx')
  expect(divided.code).toBe(1)
  expect(divided.stdout).toContain('split_placeholder')
  expect((await merge(make(text('Bye')), 'b.docx')).code).toBe(0)
})

it('--labels fills the first table, a record a cell, on as many sheets as it takes', async () => {
  const dir = tempDir()
  const path = await template(dir, '| To {{name}} |  |\n| --- | --- |\n|  |  |\n')
  const out = join(dir, 'labels.docx')
  const names = ['Ada', 'Lin', 'Sam', 'Kim', 'Bo']
  const data = JSON.stringify(names.map((name) => ({ name })))
  const r = await run(['merge', path, '--data', data, '--labels', '--out', out, '--json'])
  expect(r.code, r.stderr).toBe(0)
  expect(r.json().detail).toMatchObject({ records: 5, filled: 5, unresolved_placeholders: [] })
  const xml = await documentXml(out)
  expect([...xml.replace(/<[^>]+>/g, '').matchAll(/To [A-Z][a-z]{1,2}/g)].map(String)).toEqual(
    names.map((name) => `To ${name}`),
  )
  expect(xml.match(/<w:tbl>/g)).toHaveLength(2)
  const deck = await run(['merge', join(dir, 'x.xlsx'), '--data', data, '--labels', '--out', out])
  expect(deck.code).not.toBe(0)
})

it('unused keys include optional columns no record used', async () => {
  const dir = tempDir()
  const path = await template(dir, 'Hello {{name}}')
  const data = [{ name: 'Sam', phone: '123' }, { name: 'Lee' }]
  const r = await run([
    'merge',
    path,
    '--data',
    JSON.stringify(data),
    '--out',
    join(dir, 'letters.docx'),
    '--json',
  ])
  expect(r.json().detail.unused_keys).toEqual(['phone'])
})
