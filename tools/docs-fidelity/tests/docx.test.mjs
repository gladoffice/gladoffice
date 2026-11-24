// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import JSZip from 'jszip'
import { countPageMarkers, hasDeletions, isWord, readDocx, withDeletionsHidden } from '../docx.mjs'

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const settings = `<w:settings ${W}><w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/></w:settings>`
const app = (name) => `<Properties><Application>${name}</Application></Properties>`

async function docx(
  dir,
  name,
  { body = '', settingsXml = settings, application = 'Microsoft Office Word' },
) {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<Types/>')
  zip.file('word/document.xml', `<w:document ${W}><w:body>${body}</w:body></w:document>`)
  if (settingsXml) zip.file('word/settings.xml', settingsXml)
  if (application) zip.file('docProps/app.xml', app(application))
  const path = join(dir, name)
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
  return path
}

test('countPageMarkers counts the page turns Word drew, not the copy in an AlternateContent fallback', () => {
  const turn = '<w:r><w:lastRenderedPageBreak/></w:r>'
  assert.equal(countPageMarkers(`<w:p>${turn}</w:p><w:p>${turn}${turn}</w:p>`), 3)
  assert.equal(
    countPageMarkers(
      `<mc:AlternateContent><mc:Choice>${turn}</mc:Choice><mc:Fallback>${turn}</mc:Fallback></mc:AlternateContent>${turn}`,
    ),
    2,
  )
  assert.equal(countPageMarkers('<w:p><w:r><w:t>none</w:t></w:r></w:p>'), 0)
})

test('isWord reads the application of docProps/app.xml', () => {
  assert.equal(isWord(app('Microsoft Office Word')), true)
  assert.equal(isWord(app('Microsoft Word')), true)
  assert.equal(isWord(app('LibreOffice/7.6')), false)
  assert.equal(isWord(app('Microsoft Excel')), false)
  assert.equal(isWord(undefined), false)
  assert.equal(isWord(null), false)
})

test('hasDeletions sees deleted runs and moved-from text, not the words "delText" or a move range', () => {
  assert.equal(hasDeletions('<w:del w:id="1" w:author="a"><w:r/></w:del>'), true)
  assert.equal(hasDeletions('<w:rPr><w:del w:id="1"/></w:rPr>'), true)
  assert.equal(hasDeletions('<w:moveFrom w:id="2"><w:r/></w:moveFrom>'), true)
  assert.equal(hasDeletions('<w:ins w:id="1"><w:r><w:t>x</w:t></w:r></w:ins>'), false)
  assert.equal(hasDeletions('<w:delText>x</w:delText><w:moveFromRangeStart w:id="3"/>'), false)
})

test('withDeletionsHidden adds the view before the elements the schema puts after it', () => {
  const tracked = `<w:settings ${W}><w:zoom w:percent="100"/><w:trackRevisions/><w:defaultTabStop w:val="720"/></w:settings>`
  assert.equal(
    withDeletionsHidden(tracked),
    `<w:settings ${W}><w:zoom w:percent="100"/><w:revisionView w:insDel="0"/><w:trackRevisions/><w:defaultTabStop w:val="720"/></w:settings>`,
  )
  assert.equal(
    withDeletionsHidden(`<w:settings ${W}><w:zoom w:percent="100"/></w:settings>`),
    `<w:settings ${W}><w:zoom w:percent="100"/><w:revisionView w:insDel="0"/></w:settings>`,
  )
})

test('withDeletionsHidden replaces a view the file has and leaves a part it cannot edit alone', () => {
  const had = `<w:settings ${W}><w:revisionView w:markup="0" w:insDel="1"/><w:defaultTabStop w:val="720"/></w:settings>`
  const out = withDeletionsHidden(had)
  assert.equal(out.match(/<w:revisionView/g).length, 1)
  assert.ok(out.includes('<w:revisionView w:insDel="0"/>'))
  assert.ok(!out.includes('w:markup'))
  assert.equal(withDeletionsHidden('<other/>'), null)
  assert.equal(withDeletionsHidden('<w:settings w:x="1">'), null)
})

test('readDocx gives Word pages for a Word file with page-turn markers and no copy without deletions', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'docs-fidelity-docx-'))
  try {
    const turn = '<w:p><w:r><w:lastRenderedPageBreak/><w:t>x</w:t></w:r></w:p>'
    const file = await docx(dir, 'a.docx', { body: turn + turn + turn })
    assert.deepEqual(await readDocx(file, join(dir, 'out')), { wordPages: 4, markers: 3 })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('readDocx gives no Word pages for a file another program wrote, or a Word file without markers', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'docs-fidelity-docx-'))
  try {
    const turn = '<w:p><w:r><w:lastRenderedPageBreak/></w:r></w:p>'
    const other = await docx(dir, 'b.docx', { body: turn, application: 'LibreOffice/7.6' })
    assert.deepEqual(await readDocx(other, join(dir, 'out')), {})
    const none = await docx(dir, 'c.docx', { body: '<w:p/>' })
    assert.deepEqual(await readDocx(none, join(dir, 'out')), {})
    const unknown = await docx(dir, 'd.docx', { body: turn, application: '' })
    assert.deepEqual(await readDocx(unknown, join(dir, 'out')), {})
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('readDocx writes a reference copy that hides deletions, leaving the file itself alone', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'docs-fidelity-docx-'))
  try {
    const body = '<w:p><w:del w:id="1"><w:r><w:delText>gone</w:delText></w:r></w:del></w:p>'
    const file = await docx(dir, 'e.docx', { body })
    const before = readFileSync(file)
    const { copy } = await readDocx(file, join(dir, 'out'))
    assert.equal(copy, join(dir, 'out', 'e.docx'))
    const copied = await JSZip.loadAsync(readFileSync(copy))
    assert.ok((await copied.file('word/settings.xml').async('string')).includes('w:insDel="0"'))
    assert.ok((await copied.file('word/document.xml').async('string')).includes('gone'))
    assert.deepEqual(readFileSync(file), before)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('readDocx finds deletions in a footnote part and skips a file with no settings.xml or no zip', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'docs-fidelity-docx-'))
  try {
    const zip = new JSZip()
    zip.file('word/document.xml', `<w:document ${W}><w:body/></w:document>`)
    zip.file('word/footnotes.xml', '<w:footnotes><w:del w:id="1"/></w:footnotes>')
    zip.file('word/settings.xml', settings)
    const path = join(dir, 'f.docx')
    writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
    assert.ok((await readDocx(path, join(dir, 'out'))).copy)

    const bare = await docx(dir, 'g.docx', {
      body: '<w:del w:id="1"/>',
      settingsXml: '',
    })
    assert.equal((await readDocx(bare, join(dir, 'out'))).copy, undefined)

    const junk = join(dir, 'h.docx')
    writeFileSync(junk, 'not a zip')
    assert.deepEqual(await readDocx(junk, join(dir, 'out')), {})
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
