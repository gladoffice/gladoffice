// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect } from 'vitest'
import * as browser from '../../src/glad'
import { solidPng } from '../../src/media-insert'
import JSZip from 'jszip'
import { build } from 'esbuild'
import { runInNewContext } from 'node:vm'
import { fileURLToPath } from 'node:url'

describe('portable presentation engine boundary', () => {
  it('opens, edits notes, and saves in a bundled browser realm without global Buffer', async () => {
    const built = await build({
      entryPoints: [fileURLToPath(new URL('../../src/glad/index.ts', import.meta.url))],
      bundle: true,
      platform: 'browser',
      // what savePptxToFile loads when it is called is an empty module in the page
      // (apps/web/config/web-boundary.ts); any other Node module fails the bundle
      external: ['node:fs', 'node:stream/promises'],
      format: 'iife',
      globalName: 'Portable',
      write: false,
    })
    const realm = {
      crypto: globalThis.crypto,
      TextEncoder,
      TextDecoder,
      Uint8Array,
      ArrayBuffer,
      DataView,
      Blob,
      ReadableStream,
      TransformStream,
      DecompressionStream,
      setTimeout,
      clearTimeout,
      console,
      Portable: undefined as unknown as typeof browser,
    }
    Object.assign(realm, { window: realm, self: realm })
    runInNewContext(built.outputFiles[0]!.text, realm)
    const portable = realm.Portable
    const deck = await portable.openPptx(await portable.createBlankPptx())
    portable.setSlideNotes(deck, 0, 'Browser-native save: café العربية 日本語')
    const reopened = await portable.openPptx(await portable.savePptx(deck))
    expect(portable.getSlideNotes(reopened.archive, reopened.deck.slides[0]!.path)).toContain(
      'العربية 日本語',
    )
  })
  it('keeps unrelated OOXML members when notes are changed', async () => {
    const zip = await JSZip.loadAsync(await browser.createBlankPptx())
    zip.file('customXml/private.xml', '<original>Ω &amp; 漢</original>')
    const deck = await browser.openPptx(await zip.generateAsync({ type: 'uint8array' }))
    browser.setSlideNotes(deck, 0, 'A private note')
    const result = await JSZip.loadAsync(await browser.savePptx(deck))
    expect(await result.file('customXml/private.xml')!.async('string')).toBe(
      '<original>Ω &amp; 漢</original>',
    )
  })
  it('creates valid PNG poster bytes with browser compression', () => {
    const png = solidPng(2, 2, [12, 34, 56])
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
  })
})
