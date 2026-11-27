// SPDX-License-Identifier: Apache-2.0
// Trace image reads the picture under the app's Content-Security-Policy, whose connect-src
// has no data: (docs/spec/svg-editor.md, Trace image).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pictureOf } from './trace-dialog'

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

afterEach(() => vi.unstubAllGlobals())

describe('the Trace image picture', () => {
  it('is read from its data URL without fetching it, as the app CSP requires', async () => {
    // the CSP refuses a data: fetch: any fetch of one fails the test
    const fetch = vi.fn((url: string) =>
      /^data:/i.test(String(url))
        ? Promise.reject(new TypeError('refused by connect-src'))
        : Promise.reject(new Error(`unexpected fetch ${url}`)),
    )
    vi.stubGlobal('fetch', fetch)
    const blob = await pictureOf(PNG)
    expect(fetch).not.toHaveBeenCalled()
    expect(blob.type).toBe('image/png')
    expect(blob.size).toBeGreaterThan(60)
  })
})
