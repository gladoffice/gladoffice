// SPDX-License-Identifier: Apache-2.0
// A fly-through kind or strip item role this version does not know (docs/spec/fly-through.md, 1):
// kept verbatim, written back, not drawn.
import { describe, expect, it } from 'vitest'
import { packPackage, unpackPackage } from '@gladoffice/platform/package-folder'
import { GLADOFFICE_MIME } from '../export/formats'
import { readGlad, writeGlad } from '../export/glad-package'

function deck(flyThrough: unknown) {
  const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
  return packPackage(
    new Map([
      ['mimetype', new TextEncoder().encode(GLADOFFICE_MIME)],
      [
        'document.json',
        encode({
          schema: 6,
          width: 500,
          height: 500,
          name: 'FlyThrough',
          kind: 'deck',
          flyThrough,
          pages: ['p'],
        }),
      ],
      ['pages/p.json', encode({ id: 'p', elements: [] })],
    ]),
  )
}

const docJson = (bytes: Uint8Array) =>
  JSON.parse(new TextDecoder().decode(unpackPackage(bytes).get('document.json')))

describe('unknown fly-through', () => {
  it('an unknown fly-through kind is kept verbatim, written back and not drawn', async () => {
    const future = { kind: 'future-space', depth: { far: [1, 2] }, stops: { p: { gap: 3 } } }
    const doc = await readGlad(deck(future))
    // nothing that draws a fly-through sees it
    expect(doc.flyThrough).toBeUndefined()
    expect(doc.unknownFlyThrough).toEqual(future)
    expect(docJson(await writeGlad(doc)).flyThrough).toEqual(future)
    // a fly-through whose kind is no name is malformed and dropped
    const bad = await readGlad(deck({ kind: '<x>' }))
    expect([bad.flyThrough, bad.unknownFlyThrough]).toEqual([undefined, undefined])
  })

  it('an unknown strip item role is kept verbatim and written back', async () => {
    const item = { id: 'i1', stop: 'p', dx: 40, role: 'future-spring', bounce: { power: 2 } }
    const known = { id: 'i2', stop: 'p', dx: 10, role: 'coin' }
    const doc = await readGlad(deck({ kind: 'strip', theme: 'meadow', items: [known, item] }))
    expect(doc.flyThrough?.kind === 'strip' && doc.flyThrough.items).toEqual([known])
    const saved = docJson(await writeGlad(doc)).flyThrough
    expect(saved.items).toEqual([known, item])
  })
})
