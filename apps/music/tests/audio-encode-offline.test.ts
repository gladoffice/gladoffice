// SPDX-License-Identifier: Apache-2.0
// docs/spec/quality.md, Data safety: every editor opens offline after the first visit. The
// Opus probe is a chunk of its own that the offline preload does not hold.
import { afterEach, expect, it, vi } from 'vitest'
import { audioExportFormats } from '../src/audio-formats'

vi.mock('@gladoffice/audio-core/encoders/opus-config', () => {
  throw new TypeError('Failed to fetch dynamically imported module')
})
afterEach(() => vi.unstubAllGlobals())

it('the export formats are listed without Ogg when the Opus probe cannot load', async () => {
  vi.stubGlobal('Worker', class {})
  vi.stubGlobal('AudioEncoder', undefined)
  // M4A by the bundled AAC encoder, which needs only WebAssembly
  expect(await audioExportFormats()).toEqual(['mp3', 'm4a', 'flac'])
})
