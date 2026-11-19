// SPDX-License-Identifier: Apache-2.0
// Broken and wrong-kind Office inputs say what is wrong (docs/spec/ai.md, Outside agents).
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { makeWorkbook, run, tempDir } from './helpers'

const REPO = resolve(__dirname, '../../..')
const DOCX = join(REPO, 'apps/docs/tests/pagination-corpus/docx/01-simple-english.docx')
const PPTX = join(REPO, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')

describe('Office inputs', () => {
  it('says a file is empty, plain text, cut off or a legacy OLE file', async () => {
    const dir = tempDir()
    const cases: [string, Buffer, RegExp][] = [
      ['empty.docx', Buffer.alloc(0), /empty\.docx is empty \(0 bytes\)/],
      ['fake.docx', Buffer.from('just some text\n'), /fake\.docx is plain text, not a ZIP package/],
      ['trunc.docx', readFileSync(DOCX).subarray(0, 2000), /trunc\.docx is cut off/],
      ['old.docx', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), /OLE compound file/],
    ]
    for (const [name, bytes, message] of cases) {
      writeFileSync(join(dir, name), bytes)
      const j = (await run(['docs', 'read', join(dir, name), '--json'])).json()
      expect(j, name).toMatchObject({ status: 'error', error: 'invalid_file' })
      expect(j.message, name).toMatch(message)
    }
  })

  it('names the kind of a file given to the wrong tools, or under the wrong extension', async () => {
    const dir = tempDir()
    const book = await makeWorkbook(dir, 'budget.xlsx')
    const asDocs = (await run(['docs', 'read', book, '--json'])).json()
    expect(asDocs).toMatchObject({ error: 'invalid_file', detail: { found: 'xlsx', expected: 'docx' } })
    expect(asDocs.message).toBe('budget.xlsx is an Excel workbook, not a Word document')
    expect(asDocs.suggestion).toContain('`gladoffice sheet read`')
    const asSlides = (await run(['slides', 'read', DOCX, '--json'])).json()
    expect(asSlides.message).toBe('01-simple-english.docx is a Word document, not a PowerPoint presentation')
    const renamed = join(dir, 'wrong.xlsx')
    copyFileSync(DOCX, renamed)
    const wrongExt = (await run(['sheet', 'read', renamed, '--json'])).json()
    expect(wrongExt.message).toBe('wrong.xlsx is a Word document named .xlsx, not an Excel workbook')
    // the right file still reads
    expect((await run(['slides', 'read', PPTX, '--json'])).json().status).toBe('ok')
  })

  it('opens a Word document whose main part is not word/document.xml, found through _rels/.rels', async () => {
    const dir = tempDir()
    // valid OOXML: the package relationship names the main part (LibreOffice's trial.xml, others)
    const zip = await JSZip.loadAsync(readFileSync(DOCX))
    const rename = async (from: string, to: string) => {
      zip.file(to, await zip.file(from)!.async('uint8array'))
      zip.remove(from)
    }
    await rename('word/document.xml', 'word/main-body.xml')
    await rename('word/_rels/document.xml.rels', 'word/_rels/main-body.xml.rels')
    const patch = async (name: string) =>
      zip.file(name, (await zip.file(name)!.async('string')).replace(/\/?word\/document\.xml/g, (m) => m.replace('document.xml', 'main-body.xml')))
    await patch('_rels/.rels')
    await patch('[Content_Types].xml')
    const file = join(dir, 'renamed-main.docx')
    writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
    expect(Object.keys(zip.files)).not.toContain('word/document.xml')

    const info = (await run(['info', file, '--json'])).json()
    expect(info.status, info.message).toBe('ok')
    expect(info.detail).toMatchObject({ format: 'docx' })
    const read = (await run(['docs', 'read', file, '--json'])).json()
    expect(read.status, read.message).toBe('ok')
    expect(read.detail.blocks).toBeGreaterThan(5)
    const md = await run(['convert', file, '--to', 'md', '--out', join(dir, 'out.md'), '--json'])
    expect(md.code, md.stdout).toBe(0)
    expect(readFileSync(join(dir, 'out.md'), 'utf8').length).toBeGreaterThan(100)
    // a ZIP that names no Office main part is still refused
    const bare = new JSZip()
    bare.file('notes.txt', 'x')
    writeFileSync(join(dir, 'bare.docx'), await bare.generateAsync({ type: 'nodebuffer' }))
    expect((await run(['docs', 'read', join(dir, 'bare.docx'), '--json'])).json()).toMatchObject({
      error: 'invalid_file',
    })
  })

  it('info describes a file by its bytes when its extension says another kind', async () => {
    const dir = tempDir()
    const asText = join(dir, 'report.txt')
    copyFileSync(DOCX, asText)
    const j = (await run(['info', asText, '--json'])).json()
    expect(j.status).toBe('ok')
    expect(j.summary).toMatch(/^docx \(named \.txt\) · \d+ blocks/)
    expect(j.detail).toMatchObject({ format: 'docx', extension: 'txt' })
    // a real text file is still text
    const plain = join(dir, 'notes.txt')
    writeFileSync(plain, 'one\ntwo\n')
    expect((await run(['info', plain, '--json'])).json().summary).toMatch(/^txt · /)
  })

  it('expands ~ in paths given without a shell', async () => {
    const home = tempDir()
    mkdirSync(join(home, 'docs'))
    copyFileSync(DOCX, join(home, 'docs', 'a.docx'))
    const env = { ...process.env, HOME: home, USERPROFILE: home, GLADOFFICE_AUDIT_LOG: 'off' }
    const r = (await run(['docs', 'read', '~/docs/a.docx', '--json'], { env })).json()
    expect(r.status).toBe('ok')
    const out = (await run(['convert', '~/docs/a.docx', '--to', 'md', '--out', '~/docs/a.md', '--json'], { env })).json()
    expect(out.output_path).toBe(join(home, 'docs', 'a.md'))
  })
})
