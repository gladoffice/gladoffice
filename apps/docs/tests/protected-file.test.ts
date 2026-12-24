// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Sheets and Slides around a password-protected file (docs/spec/docs-encrypted-files.md,
// Sheets and Slides): any package stands in for a workbook here.
import { readFileSync } from 'node:fs'
import { webcrypto } from 'node:crypto'
import { join } from 'node:path'
import * as CFB from 'cfb'
import { unzipSync, zipSync } from 'fflate'
import { flushSync } from 'svelte'
import { beforeEach, expect, it, vi } from 'vitest'
import type { EditorCapture, EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { decryptDocx, isEncryptedPackage } from '@gladoffice/docs-core/docx-crypto'
import { isInputError } from '@gladoffice/platform/error-report'
import { mountProtected } from '../src/web/protected-file'

const SLOW = { timeout: 20_000 }
const PASSWORD = 'GladOffice pässwörd 1'
const fixture = join(
  import.meta.dirname,
  '../../../packages/docs-core/tests/fixtures/encrypted/agile.docx',
)
const locked = new Uint8Array(readFileSync(fixture))
const own = new Uint8Array(
  readFileSync(join(import.meta.dirname, '../../../e2e/fixtures/protected/excel-own.xlsx')),
)
const file: OfficeFile = {
  id: 'budget',
  name: 'Budget.xlsx',
  bytes: locked,
  mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  lastModified: 1,
}

beforeEach(() => {
  if (!globalThis.crypto?.subtle) vi.stubGlobal('crypto', webcrypto)
  document.body.innerHTML = ''
})

/** Mounts the prompt; the editor inside answers saves with `captured`. */
function start(
  captured: () => Partial<EditorCapture> = () => ({}),
  opened = file,
  asDocument = async (bytes: Uint8Array) => bytes,
) {
  const container = document.body.appendChild(document.createElement('div'))
  const editor = vi.fn(
    async (_container: HTMLElement, context: EditorContext) =>
      ({
        save: async () => ({ ...context.file!, rev: 0, ...captured() }),
        exportAs: async () => ({ ...context.file!, ...captured() }),
        dispose: vi.fn(),
      }) as unknown as EditorHandle,
  )
  const onOpeningProgress = vi.fn()
  const onSigned = vi.fn()
  const exportFile = vi.fn(async (_file: OfficeFile & { notices?: string[] }) => true)
  const context = {
    file: opened,
    lang: 'en',
    onOpeningProgress,
    onSigned,
    exportFile,
  } as unknown as EditorContext
  const opening = mountProtected(container, context, editor, asDocument)
  opening.catch(() => {})
  const dialog = () =>
    vi.waitFor(() => container.querySelector('.pwd-dialog') ?? Promise.reject(), SLOW)
  const submit = async (password: string) => {
    const input = (await dialog()).querySelector('input')!
    flushSync(() => {
      input.value = password
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    flushSync(() =>
      container.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!.click(),
    )
  }
  return { container, editor, opening, dialog, submit, onOpeningProgress, onSigned, exportFile }
}

it('a protected workbook opens after its password, the wrong one asks again', async () => {
  const view = start()
  await view.submit('wrong')
  await vi.waitFor(
    () => expect(view.container.querySelector('.fld-error')?.textContent).toMatch(/incorrect/),
    SLOW,
  )
  expect(view.editor).not.toHaveBeenCalled()
  await view.submit(PASSWORD)
  await view.opening
  const { plain } = await decryptDocx(locked, PASSWORD)
  expect(view.editor.mock.calls[0]![1].file).toMatchObject({ id: 'budget', bytes: plain })
  expect(view.container.querySelector('.pwd-dialog')).toBeNull()
  expect(view.onOpeningProgress.mock.calls).toEqual([[true], [false]])
}, 30_000)

it('a protected workbook keeps its password on save, and its bytes when untouched', async () => {
  let captured: Partial<EditorCapture> = {}
  const view = start(() => captured)
  await view.submit(PASSWORD)
  const handle = await view.opening
  expect((await handle.save()).bytes).toEqual(locked)
  // Save As names the format even when it is the file's own
  expect((await handle.save({ format: 'xlsx' })).bytes).toEqual(locked)

  captured = { bytes: new Uint8Array([80, 75, 3, 4, 9]), rev: 1 }
  const saved = await handle.save()
  expect(isEncryptedPackage(saved.bytes)).toBe(true)
  expect((await decryptDocx(saved.bytes, PASSWORD)).plain).toEqual(captured.bytes)
  expect(saved.notices).toBeUndefined()

  // a format that cannot hold a password is written without it, and says so
  captured = { ...captured, name: 'Budget.ods' }
  const other = await handle.save({ format: 'ods' })
  expect(other.bytes).toEqual(captured.bytes)
  expect(other.notices).toEqual([expect.stringMatching(/ods file was saved without a password/)])
}, 30_000)

it('a protected template opens as a document, and its first save is one under the password', async () => {
  const made = new Uint8Array([80, 75, 3, 4, 7])
  const view = start(undefined, file, async () => made)
  await view.submit(PASSWORD)
  const handle = await view.opening
  expect(view.editor.mock.calls[0]![1].file!.bytes).toEqual(made)
  // untouched, yet never the template's own bytes under a document's name
  const saved = await handle.save()
  expect((await decryptDocx(saved.bytes, PASSWORD)).plain).toEqual(made)
}, 30_000)

it('cancelling the password leaves the workbook closed, with the reason', async () => {
  const view = start()
  ;(await view.dialog()).querySelector<HTMLButtonElement>('[data-close]')!.click()
  const refusal: unknown = await view.opening.catch((error: unknown) => error)
  expect(String(refusal)).toContain('it needs its password')
  expect(isInputError(refusal), 'no bug report').toBe(true)
  expect(view.editor).not.toHaveBeenCalled()
})

it('an export of a protected deck keeps the password, or says that its format has none', async () => {
  let captured: Partial<EditorCapture> = { name: 'Talk.pptx', bytes: new Uint8Array([80, 75, 1]) }
  const view = start(() => captured)
  await view.submit(PASSWORD)
  const handle = await view.opening
  const inner = view.editor.mock.calls[0]![1]
  const plain = async (bytes: Uint8Array) => (await decryptDocx(bytes, PASSWORD)).plain

  // an outside AI's export, then the Export dialog's
  expect(await plain((await handle.exportAs!('pptx')).bytes)).toEqual(captured.bytes)
  await inner.exportFile({ ...file, ...captured })
  expect(await plain(view.exportFile.mock.lastCall![0].bytes)).toEqual(captured.bytes)

  captured = { name: 'Talk.pdf', bytes: new Uint8Array([37]) }
  const without = [expect.stringMatching(/pdf file was saved without a password/)]
  expect(await handle.exportAs!('pdf')).toMatchObject({ ...captured, notices: without })
  await inner.exportFile({ ...file, ...captured })
  expect(view.exportFile.mock.lastCall![0]).toMatchObject({ ...captured, notices: without })
}, 30_000)

it("a workbook under Excel's own password opens without asking and keeps it", async () => {
  let captured: Partial<EditorCapture> = {}
  const view = start(() => captured, { ...file, bytes: own })
  const handle = await view.opening
  expect(view.onOpeningProgress).not.toHaveBeenCalled()
  captured = { bytes: new Uint8Array([80, 75, 3, 4, 9]), rev: 1 }
  const saved = await handle.save()
  expect((await decryptDocx(saved.bytes, 'VelvetSweatshop')).plain).toEqual(captured.bytes)
  // nobody set a password, so nobody is told that one is gone
  captured = { ...captured, name: 'Budget.ods' }
  expect((await handle.save({ format: 'ods' })).notices).toBeUndefined()
}, 30_000)

it('a protected file whose package is signed tells the shell', async () => {
  const { encrypt, plain } = await decryptDocx(locked, PASSWORD)
  const signed = zipSync({ ...unzipSync(plain), '_xmlsignatures/origin.sigs': new Uint8Array() })
  for (const [inside, times] of [
    [plain, 0],
    [signed, 1],
  ] as const) {
    const view = start(undefined, { ...file, bytes: await encrypt(inside) })
    await view.submit(PASSWORD)
    await view.opening
    expect(view.onSigned).toHaveBeenCalledTimes(times)
  }
}, 30_000)

it('a file no password opens is refused before the prompt', async () => {
  // rights management: an encrypted package without EncryptionInfo
  const irm = CFB.utils.cfb_new()
  CFB.utils.cfb_add(irm, '/EncryptedPackage', new Uint8Array(8192))
  const bytes = new Uint8Array(CFB.write(irm, { type: 'array' }) as number[])
  const view = start(undefined, { ...file, name: 'Talk.pptx', bytes })
  const refusal: unknown = await view.opening.catch((error: unknown) => error)
  expect(String(refusal)).toContain('an encryption GladOffice cannot open')
  expect(isInputError(refusal), 'no bug report').toBe(true)
  expect(view.onOpeningProgress).not.toHaveBeenCalled()
})
