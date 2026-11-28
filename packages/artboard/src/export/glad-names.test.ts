// SPDX-License-Identifier: Apache-2.0
// Names from a growing list (docs/format/README.md): a value the reader does not know is
// kept verbatim and written back; a malformed one is still dropped.
import { describe, expect, it } from 'vitest'
import { packPackage, unpackPackage } from '@gladoffice/platform/package-folder'
import { CATALOG_NAME } from '@gladoffice/platform/catalog-name'
import { GLADOFFICE_MIME } from './formats'
import { newNotes } from './glad-files'
import { readGlad, writeGlad } from './glad-package'
import { GLAD_TRANSITIONS } from './glad-transitions'
import { ELEMENT_ROLES, PAGE_ROLES, SECTION_KINDS } from '../roles'
import { DECO_KINDS, ORNAMENT_KINDS } from '../types'
import { EASING_IDS } from '../animation/easing'
import { ANIMATION_EFFECTS } from '../template-rules/animation-effects.mjs'
import { SFX_IDS } from '@gladoffice/music-core/sfx-ids'
import { SHAPES } from '../data/shapes'
import { effectOf } from '../animation/effects/index'
import { sanitizeFlyThrough } from '../fly-through/sanitize'

const box = { x: 10, y: 10, width: 100, height: 50 }
const step = { duration: 400, delay: 0, order: 0, trigger: 'auto' }

const page = {
  id: 'p',
  app: { role: 'future-page' },
  transition: { effect: 'future-wipe', duration: 500 },
  transitionSound: 'future-chime',
  camera: { move: 'future-orbit' },
  elements: [
    {
      ...box,
      id: 's',
      type: 'shape',
      shapeId: 'future-blob',
      fill: '#112233',
      strokeWidth: 0,
      opacity: 1,
      rotation: 0,
      animation: { ...step, effect: 'future-bounce', easing: 'future-ease', sound: 'future-boom' },
      link: { page: 'p', transition: { effect: 'future-wipe' } },
      app: { deco: 'future-deco' },
    },
    {
      ...box,
      id: 't',
      type: 'text',
      text: 'Hi',
      placeholder: 'future-slot',
      app: { role: 'future-role' },
    },
    {
      ...box,
      id: 'g',
      type: 'group',
      children: [],
      app: { role: 'section', section: 'future-band' },
    },
    {
      ...box,
      id: 'o',
      type: 'shape',
      shapeId: 'rect',
      app: { deco: 'ornament', ornamentKind: 'future-kind' },
    },
    { ...box, id: 'i', type: 'image', src: '', mask: 'future-mask' },
    { ...box, id: 'bad', type: 'text', text: 'x', app: { role: '<b>' } },
  ],
}

function file(p: unknown) {
  const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
  return packPackage(
    new Map([
      ['mimetype', new TextEncoder().encode(GLADOFFICE_MIME)],
      [
        'document.json',
        encode({ schema: 6, width: 500, height: 500, name: 'Names', kind: 'deck', pages: ['p'] }),
      ],
      ['pages/p.json', encode(p)],
    ]),
  )
}

const pageOf = (bytes: Uint8Array) =>
  JSON.parse(new TextDecoder().decode(unpackPackage(bytes).get('pages/p.json')))

describe('names from a growing list', () => {
  it('every name GladOffice knows today is a catalogue name', () => {
    for (const list of [
      ELEMENT_ROLES,
      PAGE_ROLES,
      SECTION_KINDS,
      DECO_KINDS,
      ORNAMENT_KINDS,
      EASING_IDS,
      [...ANIMATION_EFFECTS],
      [...GLAD_TRANSITIONS],
      SFX_IDS,
      SHAPES.map((s) => s.id),
    ])
      for (const name of list) expect(name).toMatch(CATALOG_NAME)
  })

  it('the reader keeps unknown names verbatim and the writer writes them back', async () => {
    const notes = newNotes()
    const doc = await readGlad(file(page), notes)
    const saved = pageOf(await writeGlad(doc))
    const byId = (id: string) => saved.elements.find((e: { id: string }) => e.id === id)
    expect(saved.app).toEqual({ role: 'future-page' })
    expect(saved.transition.effect).toBe('future-wipe')
    expect(saved.transitionSound).toBe('future-chime')
    expect(saved.camera).toEqual({ move: 'future-orbit' })
    expect(byId('s')).toMatchObject({
      shapeId: 'future-blob',
      animation: { effect: 'future-bounce', easing: 'future-ease', sound: 'future-boom' },
      link: { page: 'p', transition: { effect: 'future-wipe' } },
      app: { deco: 'future-deco' },
    })
    expect(byId('t')).toMatchObject({ placeholder: 'future-slot', app: { role: 'future-role' } })
    expect(byId('g').app).toEqual({ role: 'section', section: 'future-band' })
    expect(byId('o').app).toEqual({ deco: 'ornament', ornamentKind: 'future-kind' })
    expect(byId('i').mask).toBe('future-mask')
    // a value that is not a name is still malformed
    expect(byId('bad').app).toBeUndefined()
    expect(notes.resets!.join(' ')).toContain('role')
  })

  it('a fly-through stop keeps an unknown easing', () => {
    const flyThrough = sanitizeFlyThrough({
      kind: 'strip',
      theme: 'meadow',
      stops: { a: { ease: 'future-ease' } },
    })
    expect(flyThrough?.stops?.a?.ease).toBe('future-ease')
  })

  it('an unknown effect degrades to an entrance without motion', () => {
    expect(effectOf('future-bounce').keyframes?.({} as never)).toEqual([])
  })
})
