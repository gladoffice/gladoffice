// SPDX-License-Identifier: Apache-2.0
// Macro-enabled Office files in the CLI (docs/spec/conversions.md, 11): macros never run, the
// same type keeps them, every other target drops them and the result says so, and .gladdoc
// and .gladsheet keep them.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { BUSINESS_DECK, deckAs, run, tempDir, withMacros } from './helpers'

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
  it.each([
    {
      ext: 'docm',
      name: 'convert docm to docx, md and html drops the macros with a warning, gladdoc keeps them',
    },
    {
      ext: 'dotm',
      name: 'convert dotm to docx, md and html drops the macros with a warning and writes a document, gladdoc keeps them',
    },
  ] as const)('$name', async ({ ext }) => {
    const dir = tempDir()
    const source = withMacros(DOCX, ext, dir, 'report')
    const docx = join(dir, 'report.docx')
    saysRemoved(await convert(source, docx))
    expect(hasVba(docx)).toBe(false)
    expect(contentTypes(docx)).toContain('wordprocessingml.document.main+xml')
    expect(contentTypes(docx)).not.toMatch(/template|macroEnabled|vbaProject/)
    for (const to of ['md', 'html']) saysRemoved(await convert(source, join(dir, `report.${to}`)))
    const help = await run(['convert', source, '--to', 'odt', '--json'])
    expect(help.json().detail.supported).toEqual(
      expect.arrayContaining(['docx', 'md', 'html', 'epub', 'gladdoc', 'pdf']),
    )
    const gladdoc = join(dir, 'report.gladdoc')
    saysNothing(await convert(source, gladdoc))
    expect(parts(gladdoc)['parts/word/vbaProject.bin']).toEqual(
      parts(source)['word/vbaProject.bin'],
    )
    const fromGladdoc = join(dir, 'from-gladdoc.docx')
    saysRemoved(await convert(gladdoc, fromGladdoc))
    expect(contentTypes(fromGladdoc)).toContain('wordprocessingml.document.main+xml')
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

  it.each([
    { ext: 'xlsm', name: 'convert xlsm to xlsx and csv drops the macros with a warning' },
    {
      ext: 'xltm',
      name: 'convert xltm to xlsx and csv drops the macros with a warning and writes a workbook, gladsheet keeps them',
    },
  ] as const)('$name', async ({ ext }) => {
    const dir = tempDir()
    const source =
      ext === 'xlsm'
        ? XLSM
        : withMacros(join(REPO, 'apps/sheets/fixtures/compatibility-basic.xlsx'), ext, dir)
    const xlsx = join(dir, 'book.xlsx')
    saysRemoved(await convert(source, xlsx))
    expect(hasVba(xlsx)).toBe(false)
    expect(contentTypes(xlsx)).toContain('spreadsheetml.sheet.main+xml')
    expect(contentTypes(xlsx)).not.toMatch(/template|macroEnabled|vbaProject/)
    saysRemoved(await convert(source, join(dir, 'book.csv')))
    const gladsheet = join(dir, 'book.gladsheet')
    saysNothing(await convert(source, gladsheet))
    expect(Object.values(parts(gladsheet))).toContainEqual(parts(source)['xl/vbaProject.bin'])
    const fromGladsheet = join(dir, 'from-gladsheet.xlsx')
    saysRemoved(await convert(gladsheet, fromGladsheet))
    expect(contentTypes(fromGladsheet)).toContain('spreadsheetml.sheet.main+xml')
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

  it('convert ppsm and potm to pptx and glad drops the macros with a warning, pptm keeps them', async () => {
    const dir = tempDir()
    for (const ext of ['ppsm', 'potm'] as const) {
      const source = withMacros(BUSINESS_DECK, ext, dir, ext)
      const pptx = join(dir, `${ext}.pptx`)
      saysRemoved(await convert(source, pptx))
      expect(hasVba(pptx)).toBe(false)
      expect(contentTypes(pptx)).toContain('presentationml.presentation.main+xml')
      expect(contentTypes(pptx)).not.toMatch(/macroEnabled|slideshow|template|vbaProject/)
      const pptm = join(dir, `${ext}.pptm`)
      saysNothing(await convert(source, pptm))
      expect(hasVba(pptm)).toBe(true)
      expect(contentTypes(pptm)).toContain('ms-powerpoint.presentation.macroEnabled.main+xml')
      const glad = await convert(source, join(dir, `${ext}.glad`))
      saysRemoved(glad)
      expect(glad.detail).toMatchObject({ format: 'glad', pages: 5 })
    }
  })
})

describe('Office templates in gladoffice convert', () => {
  const OOXML = 'application/vnd.openxmlformats-officedocument'
  /** `source` with its main part typed as the template of its family */
  const template = (source: string, family: string, main: string, path: string) => {
    const zip = parts(source)
    const types = strFromU8(zip['[Content_Types].xml']!)
    zip['[Content_Types].xml'] = strToU8(
      types.replace(`${OOXML}.${family}.${main}.main+xml`, `${OOXML}.${family}.template.main+xml`),
    )
    writeFileSync(path, zipSync(zip))
    return path
  }

  it('convert dotx, xltx and potx to the document Office makes from them', async () => {
    const dir = tempDir()
    for (const [source, ext, to, family, main] of [
      [
        template(DOCX, 'wordprocessingml', 'document', join(dir, 'letter.dotx')),
        'dotx',
        'docx',
        'wordprocessingml',
        'document',
      ],
      [
        template(
          join(REPO, 'apps/sheets/fixtures/compatibility-basic.xlsx'),
          'spreadsheetml',
          'sheet',
          join(dir, 'budget.xltx'),
        ),
        'xltx',
        'xlsx',
        'spreadsheetml',
        'sheet',
      ],
      [deckAs('potx', dir, 'pitch'), 'potx', 'pptx', 'presentationml', 'presentation'],
    ] as const) {
      const out = join(dir, `from-${ext}.${to}`)
      saysNothing(await convert(source, out))
      expect(contentTypes(out)).toContain(`${OOXML}.${family}.${main}.main+xml`)
      expect(contentTypes(out)).not.toContain('template')
    }
    // and to the targets of that document
    await convert(join(dir, 'letter.dotx'), join(dir, 'letter.md'))
    expect(readFileSync(join(dir, 'letter.md'), 'utf8').trim()).not.toBe('')
    // through a .gladdoc too: the package it holds is the document, not the template
    await convert(join(dir, 'letter.dotx'), join(dir, 'letter.gladdoc'))
    await convert(join(dir, 'letter.gladdoc'), join(dir, 'round.docx'))
    expect(contentTypes(join(dir, 'round.docx'))).toContain(
      `${OOXML}.wordprocessingml.document.main+xml`,
    )
    expect(contentTypes(join(dir, 'round.docx'))).not.toContain('template')
  })
})

describe('Word templates as convert targets', () => {
  it('convert docx to dotx and docm to dotm types the document as the template, its macros kept', async () => {
    const dir = tempDir()
    const dotx = join(dir, 'letter.dotx')
    saysNothing(await convert(DOCX, dotx))
    expect(contentTypes(dotx)).toContain('wordprocessingml.template.main+xml')
    expect(contentTypes(dotx)).not.toContain('wordprocessingml.document.main+xml')
    // every other part is the document's own; a folder's own zip entry is no part
    const others = (path: string) =>
      Object.fromEntries(
        Object.entries(parts(path)).filter(([name]) => !/^\[Content_Types\]|\/$/.test(name)),
      )
    expect(others(dotx)).toEqual(others(DOCX))

    const docm = withMacros(DOCX, 'docm', dir, 'report')
    const dotm = join(dir, 'report.dotm')
    saysNothing(await convert(docm, dotm))
    expect(hasVba(dotm)).toBe(true)
    expect(contentTypes(dotm)).toContain('ms-word.template.macroEnabledTemplate.main+xml')
    const plain = join(dir, 'report.dotx')
    saysRemoved(await convert(docm, plain))
    expect(hasVba(plain)).toBe(false)
    expect(contentTypes(plain)).toContain('wordprocessingml.template.main+xml')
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
      ops(dir, [{ op: 'setCell', address: 'A1', value: 'edited' }]),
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

  it('docs apply, sheet apply and slides apply keep the VBA signature and data parts with their relationships and content types', async () => {
    const dir = tempDir()
    const SIG_TYPE = 'application/vnd.ms-office.vbaProjectSignature'
    const DATA_TYPE = 'application/vnd.ms-word.vbaData+xml'
    // the parts Office writes beside a signed project; vbaData.xml is Word's
    const sign = (path: string, folder: string, data: boolean) => {
      const zip = parts(path)
      zip[`${folder}_rels/vbaProject.bin.rels`] = strToU8(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProjectSignature" Target="vbaProjectSignature.bin"/>' +
          '</Relationships>',
      )
      zip[`${folder}vbaProjectSignature.bin`] = new Uint8Array([0x30, 0x82, 1, 2, 3, 4, 5])
      let overrides = `<Override PartName="/${folder}vbaProjectSignature.bin" ContentType="${SIG_TYPE}"/>`
      if (data) {
        zip[`${folder}vbaData.xml`] = strToU8(
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><wne:vbaSuppData xmlns:wne="http://schemas.microsoft.com/office/word/2006/wordml"/>',
        )
        overrides += `<Override PartName="/${folder}vbaData.xml" ContentType="${DATA_TYPE}"/>`
        zip[`${folder}_rels/vbaProject.bin.rels`] = strToU8(
          strFromU8(zip[`${folder}_rels/vbaProject.bin.rels`]!).replace(
            '</Relationships>',
            '<Relationship Id="rId2" Type="http://schemas.microsoft.com/office/2006/relationships/wordVbaData" Target="vbaData.xml"/></Relationships>',
          ),
        )
      }
      zip['[Content_Types].xml'] = strToU8(
        strFromU8(zip['[Content_Types].xml']!).replace('</Types>', `${overrides}</Types>`),
      )
      writeFileSync(path, zipSync(zip))
      return Object.fromEntries(
        Object.entries(parts(path)).filter(([name]) => /vbaProject|vbaData/.test(name)),
      )
    }
    const kept = (path: string, before: Record<string, Uint8Array>, data: boolean) => {
      const after = parts(path)
      for (const [name, bytes] of Object.entries(before)) expect(after[name], name).toEqual(bytes)
      expect(contentTypes(path)).toContain(SIG_TYPE)
      if (data) expect(contentTypes(path)).toContain(DATA_TYPE)
    }

    const docm = withMacros(DOCX, 'docm', dir, 'signed')
    const docParts = sign(docm, 'word/', true)
    const d = await run([
      'docs',
      'apply',
      docm,
      '--ops',
      ops(dir, [{ op: 'insert_content', afterBlockIndex: 0, html: '<p>Edited by the CLI.</p>' }]),
      '--json',
    ])
    expect(d.code, d.stdout).toBe(0)
    kept(docm, docParts, true)

    const xlsm = join(dir, 'signed.xlsm')
    copyFileSync(XLSM, xlsm)
    const bookParts = sign(xlsm, 'xl/', false)
    const s = await run([
      'sheet',
      'apply',
      xlsm,
      '--ops',
      ops(dir, [{ op: 'setCell', address: 'A1', value: 'edited' }]),
      '--json',
    ])
    expect(s.code, s.stdout).toBe(0)
    kept(xlsm, bookParts, false)

    const pptm = withMacros(BUSINESS_DECK, 'pptm', dir, 'signed')
    const deckParts = sign(pptm, 'ppt/', false)
    const p = await run([
      'slides',
      'apply',
      pptm,
      '--ops',
      ops(dir, [{ op: 'setNotes', target: { slide: 0 }, text: 'edited by the CLI' }]),
      '--json',
    ])
    expect(p.code, p.stdout).toBe(0)
    kept(pptm, deckParts, false)
  }, 120_000)

  it('an edit of a signed file warns that its signature is removed, one of an unsigned file does not', async () => {
    const dir = tempDir()
    const signed = join(dir, 'signed.docx')
    writeFileSync(
      signed,
      zipSync({ ...parts(DOCX), '_xmlsignatures/origin.sigs': new Uint8Array() }),
    )
    const edit = ops(dir, [{ op: 'insert_content', afterBlockIndex: 0, html: '<p>Edited.</p>' }])
    for (const removed of [true, false]) {
      const r = await run(['docs', 'apply', signed, '--ops', edit, '--json'])
      expect(r.code, r.stdout).toBe(0)
      const codes = (r.json().warnings ?? []).map((warning: { code: string }) => warning.code)
      expect(codes.includes('signature_removed')).toBe(removed)
    }
    expect(Object.keys(parts(signed)).filter((name) => /signature/.test(name))).toEqual([])
  })

  it('convert ods to xlsx says a Basic macro is not kept, and nothing without one', async () => {
    const dir = tempDir()
    const plain = join(REPO, 'fixtures/generated/styled-workbook.ods')
    const source = join(dir, 'macro.ods')
    writeFileSync(
      source,
      zipSync({ ...parts(plain), 'Basic/Standard/Module1.xml': strToU8('<script:module/>') }),
    )
    saysRemoved(await convert(source, join(dir, 'macro.xlsx')))
    saysNothing(await convert(plain, join(dir, 'plain.xlsx')))
  })
})
