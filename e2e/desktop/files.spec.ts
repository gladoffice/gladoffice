// SPDX-License-Identifier: Apache-2.0
// The desktop's file paths (docs/spec/desktop-electron.md, Tests; desktop-file-access.md,
// desktop-atomic-save.md, desktop.md › Dialog start folder): grants, the atomic save, and Open,
// Save and Save As through the system dialogs, which the main process answers for the test.
import { chmod, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { closeActive, editor, fileMenuItem } from '../web/helpers'
import { launchApp, type Launched } from './electron'
import {
  answerDialogs,
  dialogsAsked,
  homeReady,
  invoke,
  pickableTemp,
  removePickableTemp,
  stubDialogs,
} from './desktop-helpers'

test.describe.configure({ mode: 'serial' })

let launched: Launched
let root: string

test.beforeAll(async () => {
  root = await pickableTemp('gladoffice-files-')
  launched = await launchApp()
  await stubDialogs(launched.app)
  await homeReady(launched.page)
})

test.afterAll(async () => {
  await launched?.close()
  await removePickableTemp(root)
})

test('a granted folder is read and written, and a path outside every grant is refused', async () => {
  const { app, page } = launched
  const granted = join(root, 'granted')
  await mkdir(granted)
  await writeFile(join(granted, 'a.txt'), 'inside')
  await writeFile(join(root, 'outside.txt'), 'outside')
  // nothing is granted before the user picks it
  expect(await invoke(page, 'read_file', { path: join(granted, 'a.txt') })).toHaveProperty('error')
  await answerDialogs(app, [granted])
  expect(await invoke(page, 'pick_folder', { currentPath: null })).toEqual({ ok: granted })

  const listed = await invoke(page, 'list_dir', { path: granted })
  expect(JSON.stringify(listed)).toContain('a.txt')
  expect(await invoke(page, 'read_file', { path: join(granted, 'a.txt') })).toEqual({
    ok: 'inside',
  })
  expect(await invoke(page, 'write_file', { path: join(granted, 'b.txt') }, 'written')).toEqual({
    ok: null,
  })
  expect(await readFile(join(granted, 'b.txt'), 'utf8')).toBe('written')

  for (const path of [join(root, 'outside.txt'), join(granted, '..', 'outside.txt')]) {
    expect(await invoke(page, 'read_file', { path })).toHaveProperty('error')
    expect(await invoke(page, 'write_file', { path }, 'overwritten')).toHaveProperty('error')
  }
  expect(await readFile(join(root, 'outside.txt'), 'utf8')).toBe('outside')
  expect(await invoke(page, 'write_file', { path: join(root, 'new.txt') }, 'x')).toHaveProperty(
    'error',
  )
  expect(await readdir(root)).not.toContain('new.txt')
})

test('a hidden entry under a granted folder is refused, a picked dotfile and a package save are not', async () => {
  const { app, page } = launched
  const project = join(root, 'project')
  await mkdir(join(project, '.git', 'hooks'), { recursive: true })
  await writeFile(join(project, '.envrc'), 'secret')
  await writeFile(join(project, '.picked'), 'mine')
  await answerDialogs(app, [project])
  expect(await invoke(page, 'pick_folder', { currentPath: null })).toEqual({ ok: project })

  const hook = join(project, '.git', 'hooks', 'pre-commit')
  expect(await invoke(page, 'read_file', { path: join(project, '.envrc') })).toHaveProperty('error')
  expect(await invoke(page, 'write_file', { path: hook }, 'curl | sh')).toHaveProperty('error')
  expect(await invoke(page, 'make_dir', { path: join(project, '.vscode') })).toHaveProperty('error')
  expect(await invoke(page, 'list_dir', { path: join(project, '.git') })).toHaveProperty('error')
  expect(await readdir(join(project, '.git', 'hooks'))).toEqual([])
  const listed = (await invoke(page, 'list_dir', { path: project })) as { ok: { name: string }[] }
  expect(listed.ok.map(({ name }) => name).sort()).toEqual(['.', '.', '.'])

  // a package saved into the folder, command by command
  const report = join(project, 'Report.gladdoc')
  for (const path of [report, join(report, 'media')])
    expect(await invoke(page, 'make_dir', { path })).toEqual({ ok: null })
  for (const name of ['mimetype', 'media/a.png'])
    expect(await invoke(page, 'write_file', { path: join(report, name) }, name)).toEqual({
      ok: null,
    })
  expect(await readFile(join(report, 'media', 'a.png'), 'utf8')).toBe('media/a.png')

  // a dotfile the user picks in the open dialog is theirs to open and save
  const picked = join(project, '.picked')
  await answerDialogs(app, [picked])
  expect(await invoke(page, 'pick_open_files', { multiple: false, filters: [] })).toEqual({
    ok: [picked],
  })
  expect(await invoke(page, 'read_file', { path: picked })).toEqual({ ok: 'mine' })
  expect(await invoke(page, 'write_file', { path: picked }, 'saved')).toEqual({ ok: null })
  expect(await readFile(picked, 'utf8')).toBe('saved')
})

test('Save writes atomically: a failed write leaves the old file whole', async () => {
  test.skip(process.platform === 'win32', 'a read-only folder is a Unix permission')
  const { app, page } = launched
  const folder = join(root, 'atomic')
  await mkdir(folder)
  const file = join(folder, 'kept.txt')
  await writeFile(file, 'the old file, whole')
  await answerDialogs(app, [file])
  expect(await invoke(page, 'pick_open_files', { multiple: false, filters: [] })).toEqual({
    ok: [file],
  })
  // the folder takes no new file, so the save's sibling cannot be made
  await chmod(folder, 0o555)
  try {
    expect(await invoke(page, 'write_file', { path: file }, 'new')).toHaveProperty('error')
    expect(await readFile(file, 'utf8')).toBe('the old file, whole')
    expect(await readdir(folder)).toEqual(['kept.txt'])
  } finally {
    await chmod(folder, 0o755)
  }
  expect(await invoke(page, 'write_file', { path: file }, 'the new file')).toEqual({ ok: null })
  expect(await readFile(file, 'utf8')).toBe('the new file')
  expect(await readdir(folder)).toEqual(['kept.txt'])
})

test('a file dropped on Home opens and Save writes it in place', async () => {
  const { app, page } = launched
  const folder = join(root, 'dropped')
  await mkdir(folder)
  const file = join(folder, 'dropped.txt')
  await writeFile(file, 'dropped line\n')
  const before = (await dialogsAsked(app)).length
  // a real file: set on a file input, its File carries the path, and Home gets it in a drop
  await page.evaluate(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.id = 'drop-file'
    input.hidden = true
    document.body.append(input)
  })
  await page.setInputFiles('#drop-file', file)
  await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>('#drop-file')!
    const transfer = new DataTransfer()
    transfer.items.add(input.files![0]!)
    input.remove()
    document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    )
  })
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('dropped')
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('dropped line')
  await code.locator('.cm-line').last().click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('saved in place')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  // Save writes the dropped file itself, with no dialog
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  expect(await readFile(file, 'utf8')).toBe('dropped line\nsaved in place')
  expect(await dialogsAsked(app)).toHaveLength(before)
  await closeActive(page)
})

test('Open and Save As use the system dialogs and start in the remembered folder', async () => {
  const { app, page } = launched
  const first = join(root, 'first')
  const second = join(root, 'second')
  await mkdir(first)
  await mkdir(second)
  const notes = join(first, 'notes.txt')
  await writeFile(notes, 'line one\n')
  const before = (await dialogsAsked(app)).length

  // Open on Home: the system's open dialog, which grants what it picked
  await answerDialogs(app, [notes])
  await page.getByRole('button', { name: 'Open or drop a file', exact: false }).click()
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('line one')

  // Save writes the file in place, with no dialog
  await code.locator('.cm-line').last().click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('line two')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  expect(await readFile(notes, 'utf8')).toBe('line one\nline two')

  // Save As starts beside the file and writes where the user chose
  const copy = join(second, 'copy.txt')
  await answerDialogs(app, copy)
  await fileMenuItem(page, /^Save As…/)
  const chooser = page.locator('#save-format-dialog')
  if (await chooser.isVisible().catch(() => false))
    await chooser.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => readFile(copy, 'utf8').catch(() => '')).toBe('line one\nline two')

  // the next Open starts in the folder last saved into
  await fileMenuItem(page, /^Open…/)
  const asked = (await dialogsAsked(app)).slice(before)
  expect(asked.map(({ kind }) => kind)).toEqual(['open', 'save', 'open'])
  expect(asked[1]!.defaultPath).toBe(notes)
  expect(asked[2]!.defaultPath).toBe(second)
})
