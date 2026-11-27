// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { packPackage, unpackPackage } from '@gladoffice/platform/package-folder'
import { applyDesignOps } from '../agent/design-ops'
import { unknownAppearance } from '../media/unknown-appearance'
import { GLADOFFICE_MIME } from './formats'
import { newNotes } from './glad-files'
import { GLAD_MINOR } from './glad-schema'
import { readGlad, writeGlad } from './glad-package'

const box = { width: 120, x: 13, height: 48, y: 17 }
const png = readFileSync(new URL('../../../../apps/web/public/icon-192.png', import.meta.url))
const pathOf = (bytes: Uint8Array, ext: string) =>
  `media/${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.${ext}`
const poster = pathOf(png, 'png')
const payload = new TextEncoder().encode('future format')
const asset = pathOf(payload, 'future')
const future = {
  zeta: { zoom: 2, anchor: 7, files: [asset] },
  id: 'future',
  type: 'code',
  opacity: 1,
  ...box,
  children: [{ type: 'text', unfamiliar: true }],
  app: { role: 'hero', newer: true },
  customData: 'data:image/png;base64,AAAA',
}

function file(elements: unknown[], minor = 0) {
  const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
  return packPackage(
    new Map([
      ['mimetype', new TextEncoder().encode(GLADOFFICE_MIME)],
      [
        'document.json',
        encode({ schema: 6, minor, width: 500, height: 500, name: 'Future', pages: ['p'] }),
      ],
      ['pages/p.json', encode({ id: 'p', elements })],
      [poster, png],
      [asset, payload],
    ]),
  )
}

const elementsOf = (bytes: Uint8Array) =>
  JSON.parse(new TextDecoder().decode(unpackPackage(bytes).get('pages/p.json'))).elements

it('an unknown element type shows its poster and survives a save', async () => {
  const original = { ...future, poster }
  const notes = newNotes()
  const doc = await readGlad(
    file([{ ...box, id: 'g', type: 'group', children: [original] }], GLAD_MINOR + 1),
    notes,
  )
  const group = doc.pages[0]!.elements[0]!
  expect(notes).toMatchObject({ newer: { minor: GLAD_MINOR + 1 }, resets: [], ignored: [] })
  if (group.type !== 'group') throw new Error('expected group')
  const el = group.children[0]!
  if (el.type !== 'unknown') throw new Error('expected unknown element')
  const src = `data:image/png;base64,${png.toString('base64')}`
  expect(el).toMatchObject({ originalType: 'code', poster: src })
  expect(unknownAppearance(el, 'Needs a newer GladOffice')).toMatchObject({
    type: 'image',
    src,
    ...box,
  })
  const saved = await writeGlad(doc)
  expect(JSON.stringify(elementsOf(saved)[0].children[0])).toBe(JSON.stringify(original))
  const entries = unpackPackage(saved)
  expect(Array.from(entries.get(poster)!)).toEqual(Array.from(png))
  expect(entries.get(asset)).toEqual(payload)
  expect(await writeGlad(await readGlad(saved))).toEqual(saved)
})

it('an unknown element without a poster shows the newer-version placeholder', async () => {
  const doc = await readGlad(file([{ ...future, rotation: 15, opacity: 0.6 }]))
  const el = doc.pages[0]!.elements[0]!
  if (el.type !== 'unknown') throw new Error('expected unknown element')
  expect(unknownAppearance(el, 'Needs a newer GladOffice')).toMatchObject({
    type: 'group',
    ...box,
    rotation: 15,
    opacity: 0.6,
    children: [
      { type: 'shape', strokeWidth: 1 },
      { type: 'text', text: 'Needs a newer GladOffice', align: 'center', verticalAlign: 'middle' },
    ],
  })
  const invalid = { ...future, poster: 'data:audio/mpeg;base64,AQ==' }
  const reopened = await readGlad(file([invalid]))
  expect(reopened.pages[0]!.elements[0]!.poster).toBeUndefined()
  expect(elementsOf(await writeGlad(reopened))[0]).toEqual(invalid)
})

it('an unknown element can be moved and deleted but not edited', async () => {
  const doc = await readGlad(file([future]))
  const move = applyDesignOps(doc, [{ op: 'move', id: future.id, x: 20, y: 30 }])
  if ('failure' in move) throw new Error(move.failure.error)
  expect(JSON.stringify(elementsOf(await writeGlad(move.doc))[0])).toBe(
    JSON.stringify({ ...future, x: 20, y: 30 }),
  )
  for (const op of [
    { op: 'setText', text: 'new' },
    { op: 'updateElement', set: { fill: '#ffffff' } },
  ])
    expect(applyDesignOps(doc, [{ ...op, id: future.id }])).toMatchObject({
      failure: { error: expect.stringContaining('an element of an unknown type') },
    })
  const remove = applyDesignOps(doc, [{ op: 'removeElement', id: future.id }])
  if ('failure' in remove) throw new Error(remove.failure.error)
  const saved = await writeGlad(remove.doc)
  expect(elementsOf(saved)).toEqual([])
  expect(unpackPackage(saved).has(asset)).toBe(false)
})

it('an element of an unknown type is accepted at any minor version', async () => {
  for (const minor of [0, GLAD_MINOR, GLAD_MINOR + 1, 37]) {
    const notes = newNotes()
    const doc = await readGlad(file([{ ...future, type: 'unknown' }], minor), notes)
    expect(doc.pages[0]!.elements[0]).toMatchObject({ type: 'unknown', originalType: 'unknown' })
    expect(!!notes.newer).toBe(minor > GLAD_MINOR)
    await expect(readGlad(file([{ ...future, width: null }], minor))).rejects.toThrow(
      'has no position or size',
    )
  }
})

it('any element may carry a poster and a reader keeps it', async () => {
  const text = { ...box, id: 't', type: 'text', text: 'Hello', poster }
  const doc = await readGlad(file([text]))
  expect(doc.pages[0]!.elements[0]).toMatchObject({
    type: 'text',
    text: 'Hello',
    poster: `data:image/png;base64,${png.toString('base64')}`,
  })
  expect(elementsOf(await writeGlad(doc))[0]).toEqual(text)
})
