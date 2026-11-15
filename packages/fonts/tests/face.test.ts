// SPDX-License-Identifier: Apache-2.0
// docs/spec/fonts.md, Faces from bytes
import { afterEach, expect, it, vi } from 'vitest'
import { loadFontFace } from '../src/face'

afterEach(() => vi.unstubAllGlobals())

class FakeFace {
  static made: FakeFace[] = []
  constructor(
    readonly family: string,
    readonly source: unknown,
    readonly descriptors?: FontFaceDescriptors,
  ) {
    if (family === 'throws') throw new SyntaxError('bad descriptor')
    FakeFace.made.push(this)
  }
  load() {
    return this.family === 'rejects' ? Promise.reject(new Error('corrupt')) : Promise.resolve(this)
  }
}

it('loads a face from font bytes with its descriptors, not yet added to the document', async () => {
  vi.stubGlobal('FontFace', FakeFace)
  const bytes = new Uint8Array([0, 1, 0, 0, 9])
  const face = (await loadFontFace('Embedded', bytes, { weight: '700' })) as unknown as FakeFace
  expect(face.family).toBe('Embedded')
  expect(face.source).toBe(bytes)
  expect(face.descriptors).toEqual({ weight: '700' })
})

it('resolves null for bytes the browser cannot read, and is null at once without a face', async () => {
  vi.stubGlobal('FontFace', FakeFace)
  expect(await loadFontFace('rejects', new Uint8Array(4))).toBeNull()
  // a caller holding a budget for the bytes frees it before its next face
  expect(loadFontFace('throws', new Uint8Array(4))).toBeNull()
  vi.stubGlobal('FontFace', undefined)
  expect(loadFontFace('none', new Uint8Array(4))).toBeNull()
})
