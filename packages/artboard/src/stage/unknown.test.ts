// SPDX-License-Identifier: Apache-2.0
// A stage kind or strip item role this version does not know (docs/spec/slides-stage.md, 1):
// kept verbatim, written back, not drawn.
import { describe, expect, it } from 'vitest'
import { packPackage, unpackPackage } from '@gladoffice/platform/package-folder'
import { GLADOFFICE_MIME } from '../export/formats'
import { readGlad, writeGlad } from '../export/glad-package'

function deck(stage: unknown) {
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
          name: 'Stage',
          kind: 'deck',
          stage,
          pages: ['p'],
        }),
      ],
      ['pages/p.json', encode({ id: 'p', elements: [] })],
    ]),
  )
}

const docJson = (bytes: Uint8Array) =>
  JSON.parse(new TextDecoder().decode(unpackPackage(bytes).get('document.json')))

describe('unknown stage', () => {
  it('an unknown stage kind is kept verbatim, written back and not drawn', async () => {
    const future = { kind: 'future-space', depth: { far: [1, 2] }, stops: { p: { gap: 3 } } }
    const doc = await readGlad(deck(future))
    // nothing that draws a stage sees it
    expect(doc.stage).toBeUndefined()
    expect(doc.unknownStage).toEqual(future)
    expect(docJson(await writeGlad(doc)).stage).toEqual(future)
    // a stage whose kind is no name is malformed and dropped
    const bad = await readGlad(deck({ kind: '<x>' }))
    expect([bad.stage, bad.unknownStage]).toEqual([undefined, undefined])
  })

  it('an unknown strip item role is kept verbatim and written back', async () => {
    const item = { id: 'i1', stop: 'p', dx: 40, role: 'future-spring', bounce: { power: 2 } }
    const known = { id: 'i2', stop: 'p', dx: 10, role: 'coin' }
    const doc = await readGlad(deck({ kind: 'strip', theme: 'meadow', items: [known, item] }))
    expect(doc.stage?.kind === 'strip' && doc.stage.items).toEqual([known])
    const saved = docJson(await writeGlad(doc)).stage
    expect(saved.items).toEqual([known, item])
  })
})
