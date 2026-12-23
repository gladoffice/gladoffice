// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Sheets and Slides around a password-protected file (docs/spec/docs-encrypted-files.md,
// Sheets and Slides): any package stands in for a workbook here.
import { readFileSync } from 'node:fs'
import { webcrypto } from 'node:crypto'
import { join } from 'node:path'
import { flushSync } from 'svelte'
import { beforeEach, expect, it, vi } from 'vitest'
import type { EditorCapture, EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { decryptDocx, isEncryptedPackage } from '@gladoffice/docs-core/docx-crypto'
import { mountProtected } from '../src/web/protected-file'

const SLOW = { timeout: 20_000 }
const PASSWORD = 'GladOffice pässwörd 1'
const fixture = join(
  import.meta.dirname,
  '../../../packages/docs-core/tests/fixtures/encrypted/agile.docx',
)
const locked = new Uint8Array(readFileSync(fixture))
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
function start(captured: () => Partial<EditorCapture> = () => ({})) {
  const container = document.body.appendChild(document.createElement('div'))
  const editor = vi.fn(
    async (_container: HTMLElement, context: EditorContext) =>
      ({
        save: async () => ({ ...context.file!, rev: 0, ...captured() }),
        dispose: vi.fn(),
      }) as unknown as EditorHandle,
  )
  const onOpeningProgress = vi.fn()
  const context = { file, lang: 'en', onOpeningProgress } as unknown as EditorContext
  const opening = mountProtected(container, context, editor)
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
  return { container, editor, opening, dialog, submit, onOpeningProgress }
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

it('cancelling the password leaves the workbook closed, with the reason', async () => {
  const view = start()
  ;(await view.dialog()).querySelector<HTMLButtonElement>('[data-close]')!.click()
  await expect(view.opening).rejects.toThrow('it needs its password')
  expect(view.editor).not.toHaveBeenCalled()
})
