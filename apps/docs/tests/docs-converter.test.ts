// SPDX-License-Identifier: Apache-2.0
// The Docs consumer of the office converter (docs/spec/docs-format-entry.md).
import { expect, it, vi } from 'vitest'
import { buildBlankDocx } from '@gladoffice/docx-engine'
import * as officeConvert from '@gladoffice/office-convert'
import { createDocsConverter, type OfficeConvertApi } from '../src/web/docs-converter'
import { convertLegacyDocs, DocsConverterUnavailableError } from '../src/web/docs-formats'

class Unavailable extends officeConvert.ConverterUnavailableError {}
function fakeApi(overrides: Partial<OfficeConvertApi> = {}): OfficeConvertApi {
  return {
    canConvert: vi.fn(() => true),
    convert: vi.fn(async (_bytes, _from, to) => ({
      bytes: to === 'docx' ? await buildBlankDocx() : new TextEncoder().encode('{\\rtf1 x}'),
      format: to,
    })),
    ConverterUnavailableError: Unavailable,
    ...overrides,
  }
}

it('Docs office converter adapter maps directions, progress and cancellation', async () => {
  const api = fakeApi()
  const converter = createDocsConverter(api)
  const onProgress = vi.fn()
  const source = new Uint8Array([1, 2, 3])
  const imported = await convertLegacyDocs(
    { direction: 'import', format: 'rtf', bytes: source, onProgress },
    converter,
  )
  expect(vi.mocked(api.convert).mock.calls[0].slice(1, 3)).toEqual(['rtf', 'docx'])
  expect(vi.mocked(api.convert).mock.calls[0][0]).toEqual(source)
  expect(vi.mocked(api.convert).mock.calls[0][0]).not.toBe(source)
  expect(vi.mocked(api.convert).mock.calls[0][3]?.onProgress).toBe(onProgress)
  expect(imported.diagnostics).toEqual([])
  const exported = await convertLegacyDocs(
    { direction: 'export', format: 'rtf', bytes: await buildBlankDocx() },
    converter,
  )
  expect(vi.mocked(api.convert).mock.calls[1].slice(1, 3)).toEqual(['docx', 'rtf'])
  expect(new TextDecoder().decode(exported.bytes)).toBe('{\\rtf1 x}')
  expect(converter.canExport!('odt')).toBe(true)
  expect(api.canConvert).toHaveBeenLastCalledWith('docx', 'odt')

  // what the conversion says it lost reaches the format notes
  const notes = [{ code: 'odt-hidden-section', path: 'Prices', severity: 'warning' as const }]
  const lossy = fakeApi({
    convert: async (_bytes, _from, to) => ({ bytes: await buildBlankDocx(), format: to, notes }),
  })
  const lost = await convertLegacyDocs(
    { direction: 'import', format: 'odt', bytes: source },
    createDocsConverter(lossy),
  )
  expect(lost.diagnostics).toEqual(notes)

  // a cancelled conversion discards its late result
  const abort = new AbortController()
  let finish!: () => void
  const slow = fakeApi({
    convert: vi.fn(
      (_bytes, _from, to, options) =>
        new Promise<officeConvert.ConvertResult>((resolve) => {
          expect(options?.signal).toBe(abort.signal)
          finish = async () => resolve({ bytes: await buildBlankDocx(), format: to })
        }),
    ),
  })
  const pending = convertLegacyDocs(
    { direction: 'import', format: 'odt', bytes: source, signal: abort.signal },
    createDocsConverter(slow),
  )
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
  abort.abort()
  finish()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
})

it('Docs office converter adapter refuses output in another format', async () => {
  const api = fakeApi({
    convert: vi.fn(async () => ({
      bytes: await buildBlankDocx(),
      format: 'odt' as const,
    })),
  })
  await expect(
    convertLegacyDocs(
      { direction: 'import', format: 'doc', bytes: new Uint8Array([1]) },
      createDocsConverter(api),
    ),
  ).rejects.toThrow('format')
})

it("Docs office converter adapter reports an unavailable converter in the user's language", async () => {
  const thrown = fakeApi({
    convert: vi.fn(async () => {
      throw new Unavailable('not-deployed')
    }),
  })
  const request = {
    direction: 'import' as const,
    format: 'odt' as const,
    bytes: new Uint8Array([1]),
  }
  await expect(convertLegacyDocs(request, createDocsConverter(thrown))).rejects.toBeInstanceOf(
    DocsConverterUnavailableError,
  )
  const unsupported = fakeApi({ canConvert: vi.fn(() => false) })
  await expect(convertLegacyDocs(request, createDocsConverter(unsupported))).rejects.toBeInstanceOf(
    DocsConverterUnavailableError,
  )
  expect(unsupported.convert).not.toHaveBeenCalled()
  await expect(convertLegacyDocs(request)).rejects.toBeInstanceOf(DocsConverterUnavailableError)
  // the real package: Writer formats are supported pairs, but no module is deployed in
  // this build, so Save as type does not offer them and a conversion reports the
  // converter as unavailable
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 404 })),
  )
  expect(createDocsConverter().canExport!('rtf')).toBe(false)
  await expect(officeConvert.convert(new Uint8Array([1]), 'odt', 'docx')).rejects.toMatchObject({
    reason: 'not-deployed',
  })
  await expect(convertLegacyDocs(request, createDocsConverter())).rejects.toBeInstanceOf(
    DocsConverterUnavailableError,
  )
  // a page without cross-origin isolation is unavailable too, with the same message
  const runner = { run: vi.fn() }
  const notIsolated = createDocsConverter({
    canConvert: officeConvert.canConvert,
    ConverterUnavailableError: officeConvert.ConverterUnavailableError,
    convert: (bytes, from, to, options) =>
      officeConvert.convert(bytes, from, to, options, {
        base: 'https://gladoffice.test/',
        isolated: false,
        runner,
      }),
  })
  await expect(convertLegacyDocs(request, notIsolated)).rejects.toBeInstanceOf(
    DocsConverterUnavailableError,
  )
  expect(runner.run).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})

it('Docs office converter adapter passes on why a file is refused', async () => {
  const refused = fakeApi({
    convert: vi.fn(async () => {
      throw new officeConvert.ConvertRefusedError('needsPassword')
    }),
  })
  const request = { direction: 'import' as const, format: 'doc' as const, bytes: new Uint8Array(1) }
  const error = await convertLegacyDocs(request, createDocsConverter(refused)).catch((e) => e)
  expect(await officeConvert.refusalIn('en', error)).toMatchObject({
    message: expect.stringMatching(/protected with a password/),
  })
})

it('Docs office converter adapter is ready once it knows which formats it writes', async () => {
  let answer!: (yes: boolean) => void
  const probe = new Promise<boolean>((resolve) => (answer = resolve))
  const converter = createDocsConverter(fakeApi({ available: vi.fn(() => probe) }))
  let ready = false
  void converter.ready!.then(() => (ready = true))
  await Promise.resolve()
  expect(ready).toBe(false)
  expect(converter.canExport!('doc')).toBe(false)
  answer(true)
  await converter.ready
  expect(converter.canExport!('doc')).toBe(true)
  // a failing probe means unavailable, and still ready
  const failing = createDocsConverter(fakeApi({ available: vi.fn(async () => Promise.reject()) }))
  await failing.ready
  expect(failing.canExport!('odt')).toBe(false)
})
