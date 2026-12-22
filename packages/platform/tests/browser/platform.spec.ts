// SPDX-License-Identifier: Apache-2.0
import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type {} from './harness'

const binary = Buffer.from([80, 75, 3, 4, 0, 255, 128, 1, 2, 3, 4, 5, 6])
test.beforeEach(async ({ page }, info) => {
  const database = encodeURIComponent(`gladoffice-test-${info.project.name}-${info.testId}`)
  await page.goto(`/?database=${database}`)
  await expect(page.locator('#status')).toHaveText('Ready')
})

test('file input, binary download, recents and recovery survive reload', async ({ page }) => {
  const chooser = page.waitForEvent('filechooser')
  await page.locator('#open').click()
  await (
    await chooser
  ).setFiles({
    name: 'unchanged.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: binary,
  })
  await expect(page.locator('#status')).toHaveText('Opened unchanged.docx')
  const imported = await page.evaluate(() => ({
    id: window.gladofficeTest.state.file!.id,
    bytes: Array.from(window.gladofficeTest.state.file!.bytes),
  }))
  expect(imported.bytes).toEqual([...binary])
  const downloadPromise = page.waitForEvent('download')
  await page.locator('#save').click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('unchanged.docx')
  expect(await readFile((await download.path())!)).toEqual(binary)
  await expect(page.locator('#status')).toHaveText('Saved via download')
  await page.evaluate(async () => {
    const { state } = window.gladofficeTest
    await state.platform.autosave.put({
      ...state.file!,
      bytes: new Uint8Array([9, 0, 255]),
      lastModified: 9999,
    })
    await state.platform.settings.set('appearance', { mode: 'dark' })
  })
  await page.reload()
  await expect(page.locator('#status')).toHaveText('Ready')
  const recovered = await page.evaluate(async (id) => {
    const { platform } = window.gladofficeTest.state
    return {
      recent: (await platform.files.recent()).map(({ id, size }) => ({ id, size })),
      bytes: Array.from((await platform.files.get(id))!.bytes),
      autosave: Array.from((await platform.autosave.get(id))!.bytes),
      settings: await platform.settings.get('appearance', null),
    }
  }, imported.id)
  expect(recovered).toEqual({
    recent: [{ id: imported.id, size: binary.length }],
    bytes: [...binary],
    autosave: [9, 0, 255],
    settings: { mode: 'dark' },
  })
})

test('new untitled documents recover without requiring a recent original', async ({ page }) => {
  await page.evaluate(async () => {
    await window.gladofficeTest.state.platform.autosave.put({
      id: 'unsaved',
      name: 'Untitled.md',
      bytes: new TextEncoder().encode('Unsaved edits'),
      mimeType: 'text/markdown',
      lastModified: 123,
    })
  })
  await page.reload()
  await expect(page.locator('#status')).toHaveText('Ready')
  expect(
    await page.evaluate(async () => {
      const { platform } = window.gladofficeTest.state
      return {
        recents: (await platform.files.recent()).length,
        recovery: (await platform.autosave.list()).map((file) =>
          new TextDecoder().decode(file.bytes),
        ),
      }
    }),
  ).toEqual({ recents: 0, recovery: ['Unsaved edits'] })
})

test('native FileSystemHandle writes and persists through IndexedDB when supported', async ({
  page,
}) => {
  const support = await page.evaluate(async () => {
    if (!navigator.storage?.getDirectory) return false
    const directory = await navigator.storage.getDirectory()
    const handle = await directory.getFileHandle('platform-native-test.bin', { create: true })
    return typeof handle.createWritable === 'function'
  })
  test.skip(!support, 'This browser does not provide writable origin-private FileSystemHandles')
  const result = await page.evaluate(async () => {
    const directory = await navigator.storage.getDirectory()
    const handle = await directory.getFileHandle('platform-native-test.bin', { create: true })
    const platform = window.gladofficeTest.makeNativePlatform(handle)
    const file = {
      id: 'native',
      name: 'platform-native-test.bin',
      bytes: new Uint8Array([0, 255, 128, 64]),
      mimeType: 'application/octet-stream',
      lastModified: 1,
    }
    await platform.files.save(file, { saveAs: true })
    const restarted = window.gladofficeTest.makePlatform()
    await restarted.files.save({ ...file, bytes: new Uint8Array([1, 2, 0, 255]) })
    return {
      bytes: Array.from(new Uint8Array(await (await handle.getFile()).arrayBuffer())),
      method: restarted.files.lastSaveResult(file.id)?.method,
    }
  })
  expect(result).toEqual({ bytes: [1, 2, 0, 255], method: 'file-system' })
})

test('with no app dialog host a confirmation is unsupported, never the browser dialog', async ({
  page,
}) => {
  const shown: string[] = []
  page.on('dialog', (dialog) => {
    shown.push(dialog.type())
    void dialog.dismiss()
  })
  expect(
    await page.evaluate(() =>
      window.gladofficeTest.state.platform.dialogs.confirm('Discard changes?').then(
        () => 'answered',
        (error: Error) => error.name,
      ),
    ),
  ).toBe('UnsupportedCapabilityError')
  expect(shown).toEqual([])
})

test('cancelled input can be reopened without leaving pending DOM pickers', async ({ page }) => {
  const cancelled = page.waitForEvent('filechooser')
  await page.locator('#open').click()
  await (await cancelled).setFiles([])
  await expect(page.locator('#status')).toHaveText('Cancelled')
  await expect(page.locator('input[type=file]')).toHaveCount(0)
  const reopened = page.waitForEvent('filechooser')
  await page.locator('#open').click()
  await (
    await reopened
  ).setFiles({ name: 'retry.md', mimeType: 'text/markdown', buffer: Buffer.from('# Retry') })
  await expect(page.locator('#status')).toHaveText('Opened retry.md')
  await expect(page.locator('input[type=file]')).toHaveCount(0)
})

test('dropping same-named files preserves both byte streams as separate documents', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { platform } = window.gladofficeTest.state
    const first = await platform.files.fromFile(new File([new Uint8Array([1, 0, 255])], 'same.pdf'))
    const second = await platform.files.fromFile(
      new File([new Uint8Array([2, 0, 128])], 'same.pdf'),
    )
    const stored = await Promise.all([first.id, second.id].map((id) => platform.files.get(id)))
    return {
      distinct: first.id !== second.id,
      stored: stored.map((file) => Array.from(file?.bytes ?? [])),
    }
  })
  expect(result).toEqual({
    distinct: true,
    stored: [
      [1, 0, 255],
      [2, 0, 128],
    ],
  })
})

// These exercise platform transport only; editor parse/edit roundtrips have separate gates.
for (const [extension, relativePath] of [
  ['docx', '../../../../fixtures/generated/kitchen-sink.docx'],
  ['xlsx', '../../../../fixtures/blank/blank.xlsx'],
  ['pptx', '../../../../fixtures/blank/blank.pptx'],
] as const) {
  test(`platform preserves complete upstream ${extension} fixture bytes`, async ({ page }) => {
    const path = fileURLToPath(new URL(relativePath, import.meta.url))
    const original = await readFile(path)
    const chooser = page.waitForEvent('filechooser')
    await page.locator('#open').click()
    await (await chooser).setFiles(path)
    await expect(page.locator('#status')).toContainText('Opened')
    const downloading = page.waitForEvent('download')
    await page.locator('#save').click()
    const output = await downloading
    expect(await readFile((await output.path())!)).toEqual(original)
  })
}
