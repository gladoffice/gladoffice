// SPDX-License-Identifier: Apache-2.0
// The checked writer asks the app last (docs/spec/agent-connector.md, Open files): a file a
// tab opened while the Office repair ran is refused, and the target stays as it was.
import { readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { writeChecked } from '../src/fs'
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

it('a file a tab opens while the repair runs is refused, and nothing is written', async () => {
  // Codex r11 P1.5: the open-file check runs after the repair, right before the rename
  app = await startFakeApp()
  const path = join(app.env.GLADOFFICE_HOME!, 'B.docx')
  writeFileSync(path, 'newer')
  app.openTabs = () => []
  repair.during = () => {
    app!.openTabs = (asked) =>
      asked === realpathSync(path)
        ? [{ pageId: 'p1', tabId: 't2', title: 'B.docx', dirty: false }]
        : []
  }
  await expect(
    writeChecked(path, new TextEncoder().encode('older'), { env: app.env }),
  ).rejects.toMatchObject({ reason: 'file_open_in_app' })
  expect(readFileSync(path, 'utf8')).toBe('newer')
  // no staged file is left beside it
  expect(readdirSync(app.env.GLADOFFICE_HOME!).filter((name) => name.endsWith('.tmp'))).toEqual([])
  // closed again: written
  app.openTabs = () => []
  repair.during = () => {}
  await writeChecked(path, new TextEncoder().encode('written'), { env: app.env })
  expect(readFileSync(path, 'utf8')).toBe('written')
})
