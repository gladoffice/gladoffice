// SPDX-License-Identifier: Apache-2.0
// What the template preview hands PageRenderer for a fly-through page (docs/spec/fly-through.md,
// 2.3; docs/spec/shell.md, Home › Templates › Preview).
import { expect, it } from 'vitest'
import { createDocument, createShape } from '../utils/factory'
import type { Template } from '../types'
import { templateShot } from './shot'

it("a fly-through template's preview page draws its fly-through still", () => {
  const section = (id: string, y: number) => ({
    ...createShape({ y }),
    id,
    role: 'section' as const,
  })
  // a website: each page's fly-through, at its first section, with the viewport as the frame
  const site = createDocument({ width: 1440, height: 900 })
  site.pages[0]!.elements = [section('hero', 0), section('end', 900)]
  site.pages[0]!.flyThrough = { kind: 'strip', stops: {} } as never
  const web = { ...site, category: 'website' } as unknown as Template
  expect(templateShot(web, 'site', web.pages[0]!)).toMatchObject({
    flyThrough: { kind: 'strip' },
    stops: [{ id: 'hero' }, { id: 'end' }],
    t: 0,
    mode: 'still',
    frame: { width: 1440, height: 900 },
  })
  // a deck: the template's fly-through, each slide at its stop; light for the small pictures
  const deck = { ...createDocument({ width: 1920, height: 1080 }), category: 'presentation' }
  deck.pages = [deck.pages[0]!, { ...deck.pages[0]!, id: 'two' }]
  ;(deck as { flyThrough?: unknown }).flyThrough = { kind: 'road', stops: {} }
  const slides = deck as unknown as Template
  expect(templateShot(slides, 'deck', slides.pages[1]!, true)).toMatchObject({
    flyThrough: { kind: 'road' },
    t: 1,
    light: true,
  })
  // a template without a fly-through: nothing
  expect(
    templateShot(
      { ...web, pages: [{ ...web.pages[0]!, flyThrough: undefined }] },
      'site',
      web.pages[0]!,
    ),
  ).toBeUndefined()
})
