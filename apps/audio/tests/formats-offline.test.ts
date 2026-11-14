// SPDX-License-Identifier: Apache-2.0
// docs/spec/quality.md, Data safety: every editor opens offline after the first visit. The
// Opus probe is a chunk of its own that the offline preload does not hold.
import { expect, it, vi } from 'vitest'
import { availableFormats } from '../src/formats'

vi.mock('@gladoffice/audio-core/encoders/opus-config', () => {
  throw new TypeError('Failed to fetch dynamically imported module')
})

it('the Save As formats are listed without Ogg when the Opus probe cannot load', async () => {
  const ids = (await availableFormats(48000, 2)).map((f) => f.id)
  expect(ids).not.toContain('ogg')
  expect(ids).toContain('wav')
})
