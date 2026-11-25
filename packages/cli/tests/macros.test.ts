// SPDX-License-Identifier: Apache-2.0
// Macro-enabled Office files in the CLI (docs/spec/conversions.md, 11): macros never run, the
// same type keeps them, every other target drops them and the result says so, and .gladdoc
// and .gladsheet keep them.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { BUSINESS_DECK, run, tempDir, withMacros } from './helpers'

const REPO = resolve(__dirname, '../../..')
const DOCX = join(REPO, 'fixtures/docs/06-images-inline.docx')
const XLSM = join(REPO, 'apps/sheets/fixtures/compatibility-macro.xlsm')

const parts = (path: string) => unzipSync(new Uint8Array(readFileSync(path)))
const hasVba = (path: string) => Object.keys(parts(path)).some((name) => /vbaProject/i.test(name))
const contentTypes = (path: string) => strFromU8(parts(path)['[Content_Types].xml']!)

async function convert(source: string, out: string) {
  const r = await run(['convert', source, out, '--json'])
  expect(r.code, r.stdout || r.stderr).toBe(0)
  return r.json() as { detail: Record<string, unknown>; warnings?: { code: string }[] }
}
/** the result says the macros were removed: `detail.macros_removed` and the warning */
const saysRemoved = (result: Awaited<ReturnType<typeof convert>>) => {
  expect(result.detail.macros_removed).toBe(true)
  expect(result.warnings?.map((warning) => warning.code)).toContain('macros_removed')
}
const saysNothing = (result: Awaited<ReturnType<typeof convert>>) => {
  expect(result.detail.macros_removed).toBeUndefined()
  expect(result.warnings?.map((warning) => warning.code) ?? []).not.toContain('macros_removed')
}

describe('macro-enabled files in gladoffice convert', () => {
  it('convert docm to docx, md and html drops the macros with a warning, gladdoc keeps them', async () => {
    const dir = tempDir()
    const docm = withMacros(DOCX, 'docm', dir, 'report')
    const docx = join(dir, 'report.docx')
    saysRemoved(await convert(docm, docx))
    expect(hasVba(docx)).toBe(false)
    expect(contentTypes(docx)).toContain('wordprocessingml.document.main+xml')
    expect(contentTypes(docx)).not.toMatch(/macroEnabled|vbaProject/)
    for (const to of ['md', 'html']) saysRemoved(await convert(docm, join(dir, `report.${to}`)))
    // the docx's targets are a docm's: the help lists them
    const help = await run(['convert', docm, '--to', 'odt', '--json'])
    expect(help.json().detail.supported).toEqual(
      expect.arrayContaining(['docx', 'md', 'html', 'epub', 'gladdoc', 'pdf']),
    )
    const gladdoc = join(dir, 'report.gladdoc')
    saysNothing(await convert(docm, gladdoc))
    expect(hasVba(gladdoc)).toBe(true)
  })

  it('a gladdoc with macros converts to docm with them and to docx without them', async () => {
    const dir = tempDir()
    const gladdoc = join(dir, 'report.gladdoc')
    await convert(withMacros(DOCX, 'docm', dir, 'report'), gladdoc)
    const docm = join(dir, 'back.docm')
    saysNothing(await convert(gladdoc, docm))
    expect(Object.keys(parts(docm))).toContain('word/vbaProject.bin')
    expect(contentTypes(docm)).toContain('application/vnd.ms-word.document.macroEnabled.main+xml')
    const docx = join(dir, 'back.docx')
    saysRemoved(await convert(gladdoc, docx))
    expect(hasVba(docx)).toBe(false)
    expect(contentTypes(docx)).not.toMatch(/macroEnabled/)
    saysRemoved(await convert(gladdoc, join(dir, 'back.md')))
    // a .gladdoc without macros is no .docm
    const plain = join(dir, 'plain.gladdoc')
    await convert(DOCX, plain)
    const refused = await run(['convert', plain, join(dir, 'plain.docm'), '--json'])
    expect(refused.code).toBe(1)
    expect(refused.json().code).toBe('unsupported')
  })

  it('convert xlsm to xlsx and csv drops the macros with a warning', async () => {
    const dir = tempDir()
    const xlsx = join(dir, 'book.xlsx')
    saysRemoved(await convert(XLSM, xlsx))
    expect(hasVba(xlsx)).toBe(false)
    expect(contentTypes(xlsx)).not.toMatch(/macroEnabled|vbaProject/)
    saysRemoved(await convert(XLSM, join(dir, 'book.csv')))
    const gladsheet = join(dir, 'book.gladsheet')
    saysNothing(await convert(XLSM, gladsheet))
  })

  it('convert pptm to pptx and glad drops the macros with a warning', async () => {
    const dir = tempDir()
    const pptm = withMacros(BUSINESS_DECK, 'pptm', dir, 'talk')
    const pptx = join(dir, 'talk.pptx')
    saysRemoved(await convert(pptm, pptx))
    expect(hasVba(pptx)).toBe(false)
    expect(contentTypes(pptx)).toContain('presentationml.presentation.main+xml')
    expect(contentTypes(pptx)).not.toMatch(/macroEnabled|vbaProject/)
    const glad = await convert(pptm, join(dir, 'talk.glad'))
    saysRemoved(glad)
    expect(glad.detail).toMatchObject({ format: 'glad', pages: 5 })
  })
})

describe('macro-enabled files in the apply commands', () => {
  const ops = (dir: string, value: unknown) => {
    const path = join(dir, `ops-${Math.random().toString(36).slice(2)}.json`)
    writeFileSync(path, JSON.stringify(value))
    return path
  }

  it('docs apply, sheet apply and slides apply keep the VBA project of a macro file', async () => {
    const dir = tempDir()
    const docm = withMacros(DOCX, 'docm', dir, 'report')
    const vba = (path: string, name: string) => parts(path)[name]
    const docVba = vba(docm, 'word/vbaProject.bin')
    const d = await run([
      'docs',
      'apply',
      docm,
      '--ops',
      ops(dir, [{ op: 'insert_content', afterBlockIndex: 0, html: '<p>Edited by the CLI.</p>' }]),
      '--json',
    ])
    expect(d.code, d.stdout).toBe(0)
    expect(vba(docm, 'word/vbaProject.bin')).toEqual(docVba)
    expect(strFromU8(parts(docm)['word/_rels/document.xml.rels']!)).toContain('vbaProject')
    expect(contentTypes(docm)).toContain('macroEnabled')

    const xlsm = join(dir, 'book.xlsm')
    copyFileSync(XLSM, xlsm)
    const bookVba = vba(xlsm, 'xl/vbaProject.bin')
    const s = await run([
      'sheet',
      'apply',
      xlsm,
      '--ops',
      ops(dir, [{ op: 'set_cell', address: 'A1', value: 'edited' }]),
      '--json',
    ])
    expect(s.code, s.stdout).toBe(0)
    expect(vba(xlsm, 'xl/vbaProject.bin')).toEqual(bookVba)
    expect(contentTypes(xlsm)).toContain('macroEnabled')

    const pptm = withMacros(BUSINESS_DECK, 'pptm', dir, 'talk')
    const deckVba = vba(pptm, 'ppt/vbaProject.bin')
    const p = await run([
      'slides',
      'apply',
      pptm,
      '--ops',
      ops(dir, [{ op: 'setNotes', target: { slide: 0 }, text: 'edited by the CLI' }]),
      '--json',
    ])
    expect(p.code, p.stdout).toBe(0)
    expect(vba(pptm, 'ppt/vbaProject.bin')).toEqual(deckVba)
    expect(contentTypes(pptm)).toContain('macroEnabled')
  })
})
