// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import JSZip from 'jszip'
import { buildBlankDocx, parseDocx, saveDocx } from '@gladoffice/docx-engine'
import {
  docsFormatForName,
  docsMimeType,
  validateDocsFamily,
  convertLegacyDocs,
} from '../src/web/docs-formats'

it('Docs formats resolve source extensions and MIME types without guessing unknown files', () => {
  expect(docsFormatForName('REPORT.DOTM')).toBe('dotm')
  expect(docsFormatForName('notes.markdown')).toBe('md')
  expect(docsFormatForName('page.htm')).toBe('html')
  expect(docsFormatForName('unknown.zip')).toBeNull()
  expect(docsMimeType('docm')).toBe('application/vnd.ms-word.document.macroEnabled.12')
  expect(docsMimeType('dotx')).toBe(
    'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
  )
})
const mainType = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
  docm: 'application/vnd.ms-word.document.macroEnabled.main+xml',
  dotx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml',
  dotm: 'application/vnd.ms-word.template.macroEnabledTemplate.main+xml',
} as const
async function family(format: keyof typeof mainType) {
  const zip = await JSZip.loadAsync(await buildBlankDocx())
  const types = await zip.file('[Content_Types].xml')!.async('string')
  zip.file('[Content_Types].xml', types.replace(mainType.docx, mainType[format]))
  zip.file('word/vbaProject.bin', new Uint8Array([0, 128, 255, 13, 10]))
  const relationships = await zip.file('word/_rels/document.xml.rels')!.async('string')
  zip.file(
    'word/_rels/document.xml.rels',
    relationships.replace(
      '</Relationships>',
      '<Relationship Id="rIdMacros" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>',
    ),
  )
  zip.file('customXml/retained.xml', '<untouched/>')
  return zip.generateAsync({ type: 'uint8array' })
}
it.each(['docx', 'docm', 'dotx', 'dotm'] as const)(
  'Docs OOXML families preserve main content types and macro parts after editing: %s',
  async (format) => {
    const bytes = await family(format)
    await expect(validateDocsFamily(bytes, format)).resolves.toBeUndefined()
    const parsed = await parseDocx(bytes)
    const saved = await saveDocx(parsed, [
      { kind: 'xml', xml: '<w:p><w:r><w:t>Edited family</w:t></w:r></w:p>' },
    ])
    await expect(validateDocsFamily(saved, format)).resolves.toBeUndefined()
    const before = await JSZip.loadAsync(bytes)
    const after = await JSZip.loadAsync(saved)
    for (const path of [
      '[Content_Types].xml',
      'word/_rels/document.xml.rels',
      'word/vbaProject.bin',
      'customXml/retained.xml',
    ])
      expect(await after.file(path)!.async('uint8array')).toEqual(
        await before.file(path)!.async('uint8array'),
      )
    expect(await after.file('word/document.xml')!.async('string')).toContain('Edited family')
  },
)
it('Docs formats reject mismatched OOXML main content types', async () => {
  await expect(validateDocsFamily(await family('docm'), 'docx')).rejects.toThrow('content type')
  await expect(validateDocsFamily(await family('docm'), 'docx')).rejects.toMatchObject({
    key: 'appDocsFormatMismatch',
    params: { format: 'docx' },
  })
})
it('Docs formats validate a Word family from its content types without parsing the body', async () => {
  // the body is parsed once, by the editor (in its worker); validation reads one part
  const zip = await JSZip.loadAsync(await buildBlankDocx())
  zip.file('word/document.xml', '<not-closed')
  const bytes = await zip.generateAsync({ type: 'uint8array' })
  await expect(validateDocsFamily(bytes, 'docx')).resolves.toBeUndefined()
  await expect(validateDocsFamily(new Uint8Array([1, 2, 3]), 'docx')).rejects.toMatchObject({
    key: 'appDocsInvalidPackage',
  })
})
it('Docs formats accept a byte-order mark and a main part named only by the package relationships', async () => {
  const blank = await JSZip.loadAsync(await buildBlankDocx())
  const types = await blank.file('[Content_Types].xml')!.async('string')
  const pack = async (contentTypes: string, mainPath = 'word/document.xml') => {
    const zip = await JSZip.loadAsync(await buildBlankDocx())
    zip.file('[Content_Types].xml', contentTypes)
    if (mainPath !== 'word/document.xml') {
      zip.file(mainPath, await zip.file('word/document.xml')!.async('uint8array'))
      zip.remove('word/document.xml')
      const rels = await zip.file('_rels/.rels')!.async('string')
      zip.file('_rels/.rels', rels.replace('word/document.xml', `/${mainPath}`))
    }
    return zip.generateAsync({ type: 'uint8array' })
  }
  await expect(
    validateDocsFamily(await pack(String.fromCharCode(0xfeff) + types), 'docx'),
  ).resolves.toBeUndefined()
  const noOverride = types.replace(/<Override PartName="\/word\/document\.xml"[^>]*\/>/, '')
  expect(noOverride).not.toBe(types)
  await expect(validateDocsFamily(await pack(noOverride), 'docx')).resolves.toBeUndefined()
  const renamed = types.replace('/word/document.xml', '/word/main.xml')
  await expect(
    validateDocsFamily(await pack(renamed, 'word/main.xml'), 'docx'),
  ).resolves.toBeUndefined()
  await expect(
    validateDocsFamily(
      await pack(renamed.replace(mainType.docx, mainType.docm), 'word/main.xml'),
      'docx',
    ),
  ).rejects.toMatchObject({ key: 'appDocsFormatMismatch' })
})
it('Docs legacy converter consumer refuses unavailable, invalid and aborted output', async () => {
  const request = {
    direction: 'import' as const,
    format: 'doc' as const,
    bytes: new Uint8Array([1]),
  }
  await expect(convertLegacyDocs(request)).rejects.toThrow('unavailable')
  await expect(
    convertLegacyDocs(request, {
      convert: async () => ({ bytes: new Uint8Array([1]), diagnostics: [] }),
    }),
  ).rejects.toThrow()
  const abort = new AbortController()
  abort.abort()
  await expect(
    convertLegacyDocs(
      { ...request, signal: abort.signal },
      { convert: async () => ({ bytes: await buildBlankDocx(), diagnostics: [] }) },
    ),
  ).rejects.toMatchObject({ name: 'AbortError' })
})
it('Docs legacy converter consumer retains diagnostics and guards source identity', async () => {
  const bytes = await buildBlankDocx()
  const diagnostics = [
    { code: 'embedded-object-omitted', severity: 'warning' as const, path: 'body/2' },
  ]
  const converter = { convert: async () => ({ bytes, diagnostics }) }
  const result = await convertLegacyDocs(
    { direction: 'import', format: 'odt', bytes: new Uint8Array([1]), isCurrent: () => true },
    converter,
  )
  expect(result.diagnostics).toEqual(diagnostics)
  expect(result.bytes).not.toBe(bytes)
  await expect(
    convertLegacyDocs(
      { direction: 'import', format: 'odt', bytes, isCurrent: () => false },
      converter,
    ),
  ).rejects.toMatchObject({ name: 'AbortError' })
})

it('Docs legacy converter discards late success and rejection after cancellation', async () => {
  for (const rejects of [false, true]) {
    const abort = new AbortController()
    let finish!: () => void
    const result = convertLegacyDocs(
      { direction: 'import', format: 'doc', bytes: new Uint8Array([1]), signal: abort.signal },
      {
        convert: () =>
          new Promise((resolve, reject) => {
            finish = () =>
              rejects
                ? reject(new Error('Late failure'))
                : resolve({ bytes: new Uint8Array([1]), diagnostics: [] })
          }),
      },
    )
    abort.abort()
    finish()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
  }
})
it.each(['doc', 'odt', 'rtf'] as const)(
  'Docs legacy converter rejects incorrectly labeled export bytes: %s',
  async (format) => {
    await expect(
      convertLegacyDocs(
        { direction: 'export', format, bytes: await buildBlankDocx() },
        { convert: async () => ({ bytes: new Uint8Array([1, 2, 3]), diagnostics: [] }) },
      ),
    ).rejects.toThrow()
  },
)
