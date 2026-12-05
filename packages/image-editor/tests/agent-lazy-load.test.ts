// SPDX-License-Identifier: Apache-2.0
// The Image tab's agent surface when its chunk fails to load (docs/spec/image-editor.md, Busy).
import { expect, it, vi } from 'vitest'
import { createLazyPictureAgentSurface } from '../src/agent/lazy'
import type { PictureAgentHost } from '../src/agent/surface'

vi.mock('../src/agent/open', () => ({
  openPictureAgentSurface: () => {
    throw new TypeError('Failed to fetch dynamically imported module')
  },
}))

it('a run whose surface fails to load is not kept', async () => {
  const lazy = createLazyPictureAgentSurface({} as PictureAgentHost, (command) => command())
  const run = { runId: 'offline', attachmentIds: [] }
  await expect(lazy.beginRun(run)).rejects.toThrow()
  const call = { id: 'c', name: 'image_apply', input: { ops: [{ op: 'invertColors' }] } }
  expect(await lazy.execute({ ...run, call })).toMatchObject({ ok: false, code: 'stale' })
  lazy.dispose()
})
