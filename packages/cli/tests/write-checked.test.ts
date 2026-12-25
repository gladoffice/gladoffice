// SPDX-License-Identifier: Apache-2.0
// The checked writer asks the app before it repairs and again right before it writes
// (docs/spec/agent-connector.md, Open files): a file a tab has open at either moment is
// refused, and the target stays as it was.
import { chmodSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { packPackage } from '@gladoffice/platform/package-folder'
import { afterEach, expect, it, vi } from 'vitest'
import { writeChecked } from '../src/fs'
import { tempDir } from './helpers'
import { startFakeApp, type FakeApp } from './live-helpers'

const repair = vi.hoisted(() => ({ during: () => {} }))
vi.mock('@gladoffice/ooxml-repair', () => ({
  officeKind: () => 'docx',
  repairPackage: async (bytes: Uint8Array) => {
    repair.during()
    return bytes
  },
}))
vi.mock('../src/formats/picture-convert', () => ({
  pictureConverter: () => ({ convert: undefined, close: async () => {}, missed: () => undefined }),
}))

let app: FakeApp | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
  repair.during = () => {}
})

const tab = (title: string) => [{ pageId: 'p1', tabId: 't1', title, dirty: false }]
const staged = () => readdirSync(app!.env.GLADOFFICE_HOME!).filter((name) => name.endsWith('.tmp'))

it('a file a tab opens while the repair runs is refused, and nothing is written', async () => {
  // Codex r11 P1.5: the open-file check runs again after the repair, right before the write
  app = await startFakeApp()
  const path = join(app.env.GLADOFFICE_HOME!, 'B.docx')
  writeFileSync(path, 'newer')
  app.openTabs = () => []
  repair.during = () => {
    app!.openTabs = (asked) => (asked === realpathSync(path) ? tab('B.docx') : [])
  }
  await expect(
    writeChecked(path, new TextEncoder().encode('older'), { env: app.env }),
  ).rejects.toMatchObject({ reason: 'file_open_in_app' })
  expect(readFileSync(path, 'utf8')).toBe('newer')
  expect(staged()).toEqual([])
  // closed again: written
  app.openTabs = () => []
  repair.during = () => {}
  await writeChecked(path, new TextEncoder().encode('written'), { env: app.env })
  expect(readFileSync(path, 'utf8')).toBe('written')
})

it('an audio project of a newer version saved there while the repair runs is never written over', async () => {
  // Codex r18 P3: the newer-version check runs again right before the write too
  app = await startFakeApp()
  const path = join(app.env.GLADOFFICE_HOME!, 'D.docx')
  writeFileSync(path, 'older')
  app.openTabs = () => []
  const newer = packPackage(
    new Map([
      ['mimetype', new TextEncoder().encode('application/vnd.gladoffice.audio+zip')],
      ['project.json', new TextEncoder().encode('{"format":"gladaudio","schema":1,"minor":3}')],
    ]),
  )
  repair.during = () => writeFileSync(path, newer)
  await expect(
    writeChecked(path, new TextEncoder().encode('repaired'), { env: app.env }),
  ).rejects.toThrow(/newer GladOffice/)
  expect(new Uint8Array(readFileSync(path))).toEqual(newer)
  expect(staged()).toEqual([])
})

it('a write-protected file is refused by name and stays as it was', async () => {
  const path = join(tempDir(), 'kept.docx')
  writeFileSync(path, 'kept')
  chmodSync(path, 0o444)
  await expect(writeChecked(path, new TextEncoder().encode('new'))).rejects.toMatchObject({
    reason: 'not_writable',
    message: expect.stringContaining('kept.docx is write-protected'),
  })
  expect(readFileSync(path, 'utf8')).toBe('kept')
  chmodSync(path, 0o644)
  await writeChecked(path, new TextEncoder().encode('new'))
  expect(readFileSync(path, 'utf8')).toBe('new')
})

it('a file a tab has open before the repair is refused, even if the tab closes meanwhile', async () => {
  // Codex r17 P1: the user saves and closes the tab while the CLI repairs older bytes
  app = await startFakeApp()
  const path = join(app.env.GLADOFFICE_HOME!, 'A.docx')
  writeFileSync(path, 'saved by the user')
  app.openTabs = () => tab('A.docx')
  repair.during = () => {
    app!.openTabs = () => []
  }
  await expect(
    writeChecked(path, new TextEncoder().encode('older'), { env: app.env }),
  ).rejects.toMatchObject({ reason: 'file_open_in_app' })
  expect(readFileSync(path, 'utf8')).toBe('saved by the user')
  expect(staged()).toEqual([])
})
