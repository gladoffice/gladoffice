// SPDX-License-Identifier: Apache-2.0
// The published JSON Schema's optional fields (docs/spec/editors/design.md, The .glad file,
// The published JSON Schema): a value the reader would reset fails it, every file
// GladOffice writes passes it.
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import Ajv2020 from 'ajv/dist/2020'
import { gladSchema } from './glad-schema'
import { FONT_FAMILY } from '../text/runs'
import { COLOR, flaglessPattern } from './glad-schema-values'
import { readGlad, writeGlad } from './glad-package'
import { newNotes } from './glad-files'
import { parseGladOfficeFile, serializeDoc } from './gladoffice-file'
import {
  createDocument,
  createFormControl,
  createImage,
  createLine,
  createShape,
  createText,
} from '../utils/factory'
import { createTable } from '../utils/table'
import { textureSpec } from '../textures'
import { createMedia } from '../media/media'
import { createModel3d } from '../model3d/camera'
import { isFontFamilyName, isPlainColor } from '../text/runs'
import { packageOf } from '../../tests/glad-package-of'
import type { ArtboardDocument, CanvasElement } from '../types'

const ID = 'https://gladoffice.com/schema/glad.json'

/** the package's JSON files checked against the schema: document.json at the root, each page
 * file at #/$defs/page; the errors, none when every file passes */
const ajv = new Ajv2020({ strict: true, allowUnionTypes: true })
ajv.addSchema(gladSchema(ID))
const root = ajv.getSchema(ID)!
const pageFile = ajv.compile({ $ref: `${ID}#/$defs/page` })

function schemaErrors(bytes: Uint8Array): string[] {
  const page = pageFile
  const errors: string[] = []
  for (const [path, data] of Object.entries(unzipSync(bytes))) {
    if (!path.endsWith('.json')) continue
    const validate = path === 'document.json' ? root : page
    if (!validate(JSON.parse(strFromU8(data))))
      errors.push(`${path}: ${ajv.errorsText(validate.errors)}`)
  }
  return errors
}

/** an element's own fields, for a type with no factory */
const box = () => {
  const { shapeId: _s, fill: _f, strokeWidth: _w, ...base } = createShape()
  return base
}

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const GLB = `data:model/gltf-binary;base64,${btoa('glTF')}`

/** a document in the file's shape (pages inline) with one element of each kind */
function plainDoc(): Record<string, unknown> {
  return {
    schema: 6,
    name: 'Resets',
    width: 800,
    height: 600,
    pages: [
      {
        id: 'p',
        elements: [
          { id: 't', type: 'text', x: 0, y: 0, width: 100, height: 40, text: 'Hi' },
          { id: 's', type: 'shape', x: 0, y: 0, width: 100, height: 40 },
          { id: 'i', type: 'image', x: 0, y: 0, width: 100, height: 40 },
        ],
      },
    ],
  }
}

type Damage = [what: string, change: (doc: Record<string, any>) => void]
const text = (doc: Record<string, any>) => doc.pages[0].elements[0]
const shape = (doc: Record<string, any>) => doc.pages[0].elements[1]
const image = (doc: Record<string, any>) => doc.pages[0].elements[2]
const page = (doc: Record<string, any>) => doc.pages[0]

const DAMAGE: Damage[] = [
  ['a font size "huge"', (d) => (text(d).fontSize = 'huge')],
  ['a negative font size', (d) => (text(d).fontSize = -3)],
  ['an opacity of 7', (d) => (text(d).opacity = 7)],
  ['a colour 42', (d) => (text(d).color = 42)],
  ['a colour with a semicolon', (d) => (text(d).color = 'red;x')],
  ['an align "middle"', (d) => (text(d).align = 'middle')],
  ['a font weight 1.5', (d) => (text(d).fontWeight = 1.5)],
  ['a font family with markup', (d) => (text(d).fontFamily = 'Inter"><b')],
  ['a vertical align "centre"', (d) => (text(d).verticalAlign = 'centre')],
  ['twenty columns', (d) => (text(d).columns = 20)],
  ['a bullet of two letters', (d) => (text(d).bulletChar = 'ab')],
  ['a text rotation "x"', (d) => (text(d).rotation = 'x')],
  ['a negative stroke width', (d) => (shape(d).strokeWidth = -1)],
  ['a shape fill 7', (d) => (shape(d).fill = 7)],
  [
    'a gradient with one stop',
    (d) => (shape(d).fill = { type: 'linear', angle: 0, stops: [{ color: 'red', offset: 0 }] }),
  ],
  ['a shadow without a colour', (d) => (shape(d).shadow = { x: 1, y: 1, blur: 2 })],
  ['a glow of size 0', (d) => (shape(d).glow = { color: 'red', size: 0 })],
  ['a shape path with a script', (d) => (shape(d).path = 'M0 0 <script>')],
  ['a blend "glow"', (d) => (shape(d).blend = 'glow')],
  ['a depth of 3', (d) => (shape(d).depth = 3)],
  ['a time ending before 0', (d) => (shape(d).time = { start: 0, end: 0 })],
  [
    'an animation effect "no pe"',
    (d) =>
      (shape(d).animation = { effect: 'no pe', duration: 1, delay: 0, order: 0, trigger: 'auto' }),
  ],
  [
    'an animation trigger "tap"',
    (d) =>
      (shape(d).animation = { effect: 'fade', duration: 1, delay: 0, order: 0, trigger: 'tap' }),
  ],
  ['a script link', (d) => (shape(d).link = { url: 'javascript:alert(1)' })],
  ['a remote picture', (d) => (image(d).src = 'https://example.com/a.png')],
  ['a picture radius of -3', (d) => (image(d).radius = -3)],
  ['a crop scale of 0', (d) => (image(d).cropScale = 0)],
  ['a mask that is no name', (d) => (image(d).mask = '<blob>')],
  ['a role "<b>"', (d) => (text(d).app = { role: '<b>' })],
  ['a section band without the section role', (d) => (text(d).app = { section: 'hero' })],
  ['a decoration with a role', (d) => (shape(d).app = { deco: 'card', role: 'title' })],
  [
    'a page transition effect "no pe"',
    (d) => (page(d).transition = { effect: 'no pe', duration: 500 }),
  ],
  ['a page height of 10', (d) => (page(d).height = 10)],
  ['a page background "url(x)"', (d) => (page(d).background = 'url(x)')],
  ['a page camera move "fly away"', (d) => (page(d).camera = { move: 'fly away' })],
  ['a page role "-"', (d) => (page(d).app = { role: '-' })],
  ['a document kind "book"', (d) => (d.kind = 'book')],
  ['an info title 7', (d) => (d.info = { title: 7 })],
  ['fonts without embed', (d) => (d.fonts = { scope: 'characters' })],
  ['an unknown font scope', (d) => (d.fonts = { embed: true, scope: 'all' })],
  [
    'a theme colour "red"',
    (d) => (d.theme = { colors: { dk1: 'red' }, fonts: { major: 'Inter', minor: 'Inter' } }),
  ],
  ['a guide "diagonal"', (d) => (d.app = { guides: [{ orient: 'd', pos: 4 }] })],
  ['a page decor texture 7', (d) => (page(d).app = { decor: { texture: 7 } })],
  ['a page decor "layout"', (d) => (page(d).app = { decor: { layout: 'grid' } })],
]

describe('.glad JSON Schema values', () => {
  it('accepts each font scope and refuses the boolean subset', () => {
    for (const scope of ['font', 'slices', 'characters']) {
      expect(schemaErrors(packageOf({ ...plainDoc(), fonts: { embed: true, scope } }))).toEqual([])
    }
    expect(
      schemaErrors(packageOf({ ...plainDoc(), fonts: { embed: true, subset: true } })),
    ).not.toEqual([])
  })

  it('the JSON Schema accepts an element of an unknown type and keeps known types strict', () => {
    const el = { ...box(), type: 'hologram', extra: true, poster: 'media/0123456789abcdef.png' }
    const valid = (element: object) => pageFile({ id: 'p', elements: [element] })
    expect(valid(el)).toBe(true)
    expect(valid({ ...el, width: '1' })).toBe(false)
    expect(valid({ ...el, poster: 123 })).toBe(false)
    expect(valid({ ...el, opacity: 2 })).toBe(false)
    expect(valid({ ...el, type: 'text' })).toBe(false)
  })

  it('a validator with its default options checks groups nested 40 deep', () => {
    // the library's deepest website nests 15 groups; each level is one call of the
    // validator's element function, which stays small when each type is a def of its own
    let element: object = { ...box(), type: 'text', text: 'Hi' }
    for (let depth = 0; depth < 40; depth++)
      element = { ...box(), id: `g${depth}`, type: 'group', children: [element] }
    const fresh = new Ajv2020({ strict: true, allowUnionTypes: true })
    fresh.addSchema(gladSchema(ID))
    const valid = fresh.compile({ $ref: `${ID}#/$defs/page` })
    expect(valid({ id: 'p', elements: [element] })).toBe(true)
    expect(
      valid({ id: 'p', elements: [{ ...element, children: [{ ...box(), type: 'text', no: 1 }] }] }),
    ).toBe(false)
  })

  it('glad-schema.json is the generated schema', async () => {
    const written = await import('./glad-schema.json')
    // run `bun run gen:glad-schema` when this fails
    expect(JSON.parse(JSON.stringify(written.default))).toEqual(gladSchema())
  })

  it('the JSON Schema refuses a value the reader would reset', async () => {
    // the undamaged file passes and resets nothing
    const notes = newNotes()
    await readGlad(packageOf(plainDoc()), notes)
    expect(notes.resets).toEqual([])
    expect(schemaErrors(packageOf(plainDoc()))).toEqual([])
    for (const [what, change] of DAMAGE) {
      const doc = plainDoc()
      change(doc)
      const bytes = packageOf(doc)
      // the reader still opens it and names what it reset or dropped
      const notes = newNotes()
      await readGlad(bytes, notes)
      expect(notes.resets, what).not.toEqual([])
      expect(schemaErrors(bytes), what).not.toEqual([])
    }
  })

  it('a texture seed above 9999, a library template number, reads back and passes the schema', async () => {
    const doc = createDocument({ name: 'Seed', width: 800, height: 600 })
    doc.pages[0]!.backgroundImage = {
      src: PNG,
      mode: 'tile',
      texture: textureSpec('paper', '#f4efe6', { seed: 33686 }),
    }
    const bytes = await writeGlad(doc)
    const notes = newNotes()
    const back = await readGlad(bytes, notes)
    expect(notes.resets).toEqual([])
    expect(back.pages[0]!.backgroundImage?.texture?.seed).toBe(33686)
    expect(schemaErrors(bytes)).toEqual([])
  })

  it('the colour and font family patterns take what the reader takes', () => {
    const colour = new RegExp(flaglessPattern(COLOR), 'u')
    for (const v of [
      '#fff',
      '#A0B1C2',
      '#a0b1c2ff',
      'rgb(1, 2, 3)',
      'RGBA(1,2,3,50%)',
      'red',
      'Transparent',
      '#ff',
      'red;',
      'url(x)',
      'rgb(1,2,3);x',
      '',
      'hsl(1,2%,3%)',
      '#12345678 ',
    ])
      expect(colour.test(v), v).toBe(isPlainColor(v))
    const family = new RegExp(flaglessPattern(FONT_FAMILY), 'u')
    for (const v of [
      'Inter',
      'Noto Sans SC',
      '思源黑体',
      'Font-1.2_x',
      '',
      'a"b',
      'a;b',
      'x'.repeat(101),
    ])
      expect(family.test(v), v).toBe(isFontFamilyName(v))
  })

  it('flaglessPattern keeps escapes and folds letter ranges', () => {
    expect(flaglessPattern(/^[a-f\d]x$/i)).toBe('^[a-fA-F\\d][xX]$')
    expect(() => flaglessPattern(/\p{L}/iu)).toThrow()
  })

  it('the JSON Schema accepts every file GladOffice writes: every element type', async () => {
    const doc = createDocument({ name: 'Every field', width: 800, height: 600 })
    doc.kind = 'deck'
    doc.info = {
      title: 'All',
      keywords: ['a'],
      authors: [{ name: 'Ann', role: 'editor' }],
      license: 'MIT',
      language: ['en'],
      subject: 'S',
    }
    doc.guides = [{ orient: 'v', pos: 40 }]
    doc.sections = [{ id: 's1', name: 'One', start: doc.pages[0]!.id }]
    const effect = { effect: 'fade', duration: 400, delay: 0, order: 0, trigger: 'click' } as const
    const els: CanvasElement[] = [
      createText({
        text: 'Hello',
        italic: true,
        verticalAlign: 'middle',
        columns: 2,
        columnGap: 12,
        bulletChar: '•',
        listStyle: 'bullet',
        shadow: { x: 2, y: 2, blur: 4, color: 'rgba(0,0,0,0.3)' },
        glow: { color: '#ff0', size: 4 },
        animation: { ...effect, easing: 'settle' },
        animations: [{ ...effect, effect: 'zoom', order: 1, sound: 'applause' }],
        link: { url: 'https://example.com/' },
        role: 'title',
        custom: ['fill'],
        depth: 0.5,
        time: { start: 100, end: 900 },
        name: 'Title',
        locked: true,
      }),
      createImage({
        src: PNG,
        radius: 'circle',
        flipH: true,
        mask: 'ellipse',
        softEdge: 4,
        picture: 'cat-1.webp',
      }),
      createShape({
        fill: {
          type: 'linear',
          angle: 90,
          stops: [
            { color: '#fff', offset: 0 },
            { color: '#000', offset: 1 },
          ],
        },
        stroke: '#123456',
        strokeWidth: 2,
        strokeStyle: 'dashed',
        reflection: { size: 0.5, distance: 4, transparency: 0.5 },
        blend: 'multiply',
        deco: 'ornament',
        ornamentKind: 'corner',
        link: { page: doc.pages[0]!.id },
      }),
      createLine({ startCap: 'arrow', endCap: 'circle', connector: { kind: 'elbow' } }),
      createTable({ rows: 2, cols: 2 }),
      {
        ...box(),
        type: 'chart',
        chart: {
          type: 'bar',
          categories: ['a'],
          series: [{ name: 's', values: [1] }],
          legend: 'top',
          dataLabelFmt: '0%',
          valAxisFmt: '0.0%',
        },
      } as unknown as CanvasElement,
      createMedia({ kind: 'video', src: 'data:video/mp4;base64,AAAA', mimeType: 'video/mp4' }),
      createFormControl('select'),
      createModel3d({ src: GLB, bounds: { center: [0, 0, 0], radius: 1 }, poster: PNG }),
      {
        ...box(),
        type: 'lightfield',
        field: { layers: [{ kind: 'glow' }] },
      } as unknown as CanvasElement,
      {
        ...box(),
        type: 'group',
        children: [createText({ text: 'in a group' }), createShape({ rotation: 15 })],
      } as unknown as CanvasElement,
    ]
    doc.pages[0]!.elements.push(...els)
    doc.pages[0]!.transition = { effect: 'push', duration: 500 }
    doc.pages[0]!.notes = 'Say hello'
    doc.pages.push({ id: 'p2', background: '#102030', elements: [createShape()], height: 900 })
    const opened = parseGladOfficeFile(serializeDoc(doc as ArtboardDocument))
    expect(new Set(opened.pages[0]!.elements.map((el) => el.type)).size).toBe(11)
    // the optional fields survive the reader, so the schema sees them
    expect(opened.pages[0]!.elements[0]).toMatchObject({
      animations: [{ sound: 'applause' }],
      shadow: { blur: 4 },
      role: 'title',
    })
    expect(opened.pages[0]!.elements[2]).toMatchObject({ deco: 'ornament', blend: 'multiply' })
    expect(opened.pages[0]!.elements).toContainEqual(
      expect.objectContaining({
        chart: expect.objectContaining({ dataLabelFmt: '0%', valAxisFmt: '0.0%' }),
      }),
    )
    const bytes = await writeGlad(opened)
    // the fixture is well formed: the reader resets nothing in it
    const notes = newNotes()
    await readGlad(bytes, notes)
    expect(notes.resets).toEqual([])
    expect(schemaErrors(bytes)).toEqual([])
  })
})
