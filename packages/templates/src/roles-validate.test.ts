// SPDX-License-Identifier: MIT
// Roles say what each element and page of a template is for
// (docs/spec/template-semantics.md, Roles); the validator holds them to the listed values.
import { describe, expect, it } from 'vitest'
import * as roles from '../../artboard/src/roles'
import * as model from '@gladoffice/artboard/types'
import { loadCatalog, validateDocument, validateTemplate } from '../scripts/validate-core.mjs'
import * as rules from '../scripts/validate-rules.mjs'
import { TEMPLATE_CATEGORIES } from './categories'

const cat = loadCatalog()

const sizeOf = (category: string) => {
  const { width, height } = TEMPLATE_CATEGORIES.find((c) => c.id === category)!
  return { width, height }
}

const text = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: 'text',
  x: 100,
  y: 100,
  width: 400,
  height: 60,
  rotation: 0,
  opacity: 1,
  text: 'Quarterly results',
  fontFamily: 'Inter',
  fontSize: 24,
  fontWeight: 400,
  italic: false,
  underline: false,
  strike: false,
  align: 'left',
  lineHeight: 1.2,
  letterSpacing: 0,
  color: '#111111',
  ...extra,
})

const group = (id: string, children: unknown[], extra: Record<string, unknown> = {}) => ({
  id,
  type: 'group',
  x: 0,
  y: 300,
  width: 1200,
  height: 400,
  rotation: 0,
  opacity: 1,
  children,
  ...extra,
})

/** both colour schemes, which a website or app template stores (template-semantics.md) */
const schemeSet = {
  ground: '#ffffff',
  surface: '#f4efe6',
  text: '#111111',
  muted: '#222222',
  primary: '#000000',
  accent: '#000000',
  accent2: '#000000',
  line: '#222222',
}
const scheme = { light: schemeSet, dark: { ...schemeSet, ground: '#000000', text: '#ffffff' } }

const template = (category: string, page: Record<string, unknown>, elements: unknown[]) => ({
  ...(category === 'website' || category === 'mobile-app'
    ? { colorScheme: JSON.parse(JSON.stringify(scheme)) }
    : {}),
  id: `${category}-roles`,
  created: '2026-10-08T14:03:22Z',
  uses: ['concert-gig'],
  name: 'Roles',
  category,
  tags: ['a', 'b', 'c'],
  // the size its category has (a category checks its size, Sizes by category)
  ...sizeOf(category),
  palette: ['#000000', '#ffffff', '#111111', '#f4efe6', '#222222'],
  i18n: {
    zh: { name: '角色', tags: ['一', '二', '三'] },
    fr: { name: 'Rôles', tags: ['a', 'b', 'c'] },
  },
  pages: [{ id: 'p1', background: '#ffffff', ...page, elements }],
})

const check = (category: string, page: Record<string, unknown>, elements: unknown[]) =>
  validateTemplate(template(category, page, elements), `${category}-roles.json`, cat)

describe('validator: roles', () => {
  it('roles take only the listed values', () => {
    const ok = [text('t1', { role: 'title' }), text('t2', { role: 'body', y: 300 })]
    expect(check('presentation', { role: 'title' }, ok)).toEqual([])
    expect(check('website', { role: 'home' }, ok)).toEqual([])
    expect(check('mobile-app', { role: 'settings' }, ok)).toEqual([])
    expect(check('poster', {}, ok)).toEqual([])
    expect(check('presentation', {}, [text('t1', { role: 'headline' }), ok[1]]).join()).toMatch(
      /unknown role "headline"/,
    )
    expect(check('presentation', { role: 'cover' }, ok).join()).toMatch(/unknown page role "cover"/)
    // a page role belongs to its kind of document: a deck has no home page
    expect(check('presentation', { role: 'home' }, ok).join()).toMatch(/page role "home"/)
    expect(check('website', { role: 'closing' }, ok).join()).toMatch(/page role "closing"/)
    // a band of a web page is a section group
    const band = (extra: Record<string, unknown>) => group('g', [text('t3')], extra)
    expect(check('website', {}, [...ok, band({ role: 'section', section: 'hero' })])).toEqual([])
    expect(
      check('website', {}, [...ok, band({ role: 'section', section: 'aside' })]).join(),
    ).toMatch(/unknown section "aside"/)
    expect(check('website', {}, [...ok, band({ section: 'hero' })]).join()).toMatch(
      /section "hero" needs role "section"/,
    )
    // a saved document keeps to the same values, by its kind
    const doc = (kind: string, pageRole: string) => ({
      schema: 6,
      name: 'Doc',
      width: 1920,
      height: 1080,
      kind,
      pages: [{ id: 'p1', background: '#ffffff', role: pageRole, elements: ok }],
    })
    expect(validateDocument(doc('deck', 'agenda'), cat).errors).toEqual([])
    expect(validateDocument(doc('deck', 'pricing'), cat).errors.join()).toMatch(/page role/)
  })

  it('every template page has an element with a text or media role', () => {
    const plain = [text('t1'), text('t2', { y: 300 })]
    expect(check('poster', {}, plain).join()).toMatch(/page 0: no element has a text or media role/)
    // a role inside a group counts; structure alone does not
    const grouped = [
      group('g', [text('t3', { role: 'title' })], { role: 'section', section: 'hero' }),
      plain[1],
    ]
    expect(check('website', {}, grouped)).toEqual([])
    // a saved document needs no roles
    const doc = {
      schema: 6,
      name: 'Doc',
      width: 1920,
      height: 1080,
      pages: [{ id: 'p1', background: '#ffffff', elements: plain }],
    }
    expect(validateDocument(doc, cat).errors).toEqual([])
  })

  it('website bands carry kinds and every content picture has alt text', () => {
    const picture = (extra: Record<string, unknown>) => ({
      id: 'pic',
      type: 'image',
      src: '',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      rotation: 0,
      opacity: 1,
      role: 'picture',
      ...extra,
    })
    const nav = group('n', [text('b', { role: 'brand' })], {
      role: 'section',
      section: 'nav',
      y: 0,
    })
    const hero = group('h', [text('t', { role: 'title' }), picture({})], { y: 100 })
    const foot = group('f', [text('c', { role: 'legal' })], { role: 'section', section: 'footer' })
    const t = template('website', { role: 'home' }, [nav, hero, foot])
    const errors = validateTemplate(t, 'website-roles.json', cat).join('\n')
    expect(errors).toMatch(/1 band\(s\) without a section kind/)
    expect(errors).toMatch(/1 picture\(s\) without alt text/)
    const done: string[] = []
    ;(hero as Record<string, unknown>).role = 'section'
    ;(hero as Record<string, unknown>).section = 'hero'
    ;(hero.children[1] as Record<string, unknown>).alt = 'A potter at the wheel'
    const semantic = /band|alt|title|nav|footer/
    const fixed = validateTemplate(
      template('website', { role: 'home' }, [nav, hero, foot]),
      'website-roles.json',
      cat,
      done,
    )
    expect([...fixed, ...done].filter((n) => semantic.test(n))).toEqual([])
    expect(
      validateTemplate(
        // a header below the hero (bands go top to bottom, whatever their layer order)
        template('website', { role: 'home' }, [hero, { ...nav, y: 600 }, foot]),
        'w.json',
        cat,
      ).join(),
    ).toMatch(/the nav band is not first/)
    // alt belongs to a picture, a chart or a group
    const titled = [text('t1', { role: 'title', alt: 'x' }), text('t2', { role: 'body', y: 300 })]
    expect(check('website', {}, titled).join()).toMatch(/alt is for pictures/)
  })

  it('page roles take the merged website list', () => {
    const ok = [text('t1', { role: 'title' }), text('t2', { role: 'body', y: 300 })]
    expect(check('website', { role: 'events' }, ok)).toEqual([])
    // a standard page holds its band: an article band, a posts band with a collection
    expect(check('website', { role: 'article' }, ok).join()).toMatch(/one article band/)
    expect(check('website', { role: 'archive' }, ok).join()).toMatch(/a posts band/)
    // retired, no compatibility (owner, 2026-11-27)
    expect(check('website', { role: 'pricing' }, ok).join()).toMatch(/page role "pricing"/)
    expect(check('website', { role: 'blog' }, ok).join()).toMatch(/page role "blog"/)
  })

  it('the validator lists the same roles as the document model', () => {
    expect(rules.ELEMENT_ROLES).toEqual([...roles.ELEMENT_ROLES])
    expect(rules.TEXT_ROLES).toEqual([...roles.TEXT_ROLES])
    expect(rules.MEDIA_ROLES).toEqual([...roles.MEDIA_ROLES])
    expect(rules.DECK_PAGE_ROLES).toEqual([...roles.DECK_PAGE_ROLES])
    expect(rules.SITE_PAGE_ROLES).toEqual([...roles.SITE_PAGE_ROLES])
    expect(rules.APP_PAGE_ROLES).toEqual([...roles.APP_PAGE_ROLES])
    expect(rules.SECTION_KINDS).toEqual([...roles.SECTION_KINDS])
  })

  it('a collection holds items', () => {
    const item = (id: string, x: number) =>
      group(
        id,
        [text(`${id}-name`, { role: 'name' }), text(`${id}-role`, { role: 'role-title', y: 200 })],
        {
          role: 'item',
          x,
          y: 0,
          width: 400,
        },
      )
    const team = (items: unknown[]) =>
      check('presentation', { role: 'team' }, [
        text('t1', { role: 'title' }),
        group('people', items, { role: 'collection' }),
      ])
    expect(team([item('a', 0), item('b', 500)])).toEqual([])
    expect(team([item('a', 0), { ...item('b', 500), role: undefined }]).join()).toMatch(
      /collection needs at least 2 children with role "item"/,
    )
    // a collection is a group
    expect(
      check('presentation', {}, [
        text('t1', { role: 'title' }),
        text('t2', { role: 'collection' }),
      ]).join(),
    ).toMatch(/role "collection" needs a group/)
  })
})

describe('validator: element ids', () => {
  it('element ids are unique within a page, groups included', () => {
    const t1 = text('t1', { role: 'title' })
    expect(check('poster', {}, [t1, text('t2', { role: 'body', y: 300 })])).toEqual([])
    // a repeated id, at the top or inside a group, would share one translation
    expect(check('poster', {}, [t1, text('t1', { role: 'body', y: 300 })]).join()).toMatch(
      /page 0: element ids must be unique in a page: t1/,
    )
    const nested = [
      group('g1', [text('heading', { role: 'heading' })]),
      group('g2', [text('heading', { role: 'heading' })], { y: 700 }),
    ]
    expect(check('poster', {}, nested).join()).toMatch(/unique in a page: heading/)
    // the same id on two pages is fine: keys name the page too
    const twoPages = template('poster', {}, [t1, text('t2', { role: 'body', y: 300 })])
    twoPages.pages.push({ ...twoPages.pages[0], id: 'p2' })
    expect(validateTemplate(twoPages, 'poster-roles.json', cat)).toEqual([])
    expect(rules.repeatedIds([t1, group('g', [text('t1'), text('t3'), text('t3')])])).toEqual([
      't1',
      't3',
    ])
  })
})

describe('validator: visual style fields', () => {
  const shape = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    type: 'shape',
    shapeId: 'rect',
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
    rotation: 0,
    opacity: 1,
    fill: '#f4efe6',
    strokeWidth: 0,
    ...extra,
  })
  const line = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    type: 'line',
    x: 100,
    y: 600,
    width: 600,
    height: 20,
    rotation: 0,
    opacity: 1,
    stroke: '#222222',
    strokeWidth: 2,
    strokeStyle: 'solid',
    startCap: 'none',
    endCap: 'none',
    ...extra,
  })
  const params = { wobble: 0.4, pressure: 0.6, grain: 0.2, taper: 0.5, segment: 0 }
  const content = [text('t1', { role: 'title' })]
  const poster = (...els: unknown[]) => check('poster', {}, [...content, ...els]).join('\n')

  it('decoration kinds take the listed values, an ornament kind only on an ornament', () => {
    expect(
      poster(
        shape('ground', { deco: 'ground' }),
        shape('corner', { deco: 'ornament', ornamentKind: 'corner', width: 200, height: 200 }),
        line('rule', { deco: 'divider' }),
        // not required yet
        shape('plain', { width: 100, height: 100 }),
      ),
    ).toBe('')
    expect(poster(shape('s', { deco: 'wallpaper' }))).toMatch(/s: unknown deco "wallpaper"/)
    expect(poster(shape('s', { deco: 'ornament', ornamentKind: 'flourish' }))).toMatch(
      /s: unknown ornamentKind "flourish"/,
    )
    expect(poster(shape('s', { deco: 'card', ornamentKind: 'corner' }))).toMatch(
      /s: ornamentKind needs deco "ornament"/,
    )
    expect(poster(shape('s', { ornamentKind: 'corner' }))).toMatch(
      /s: ornamentKind needs deco "ornament"/,
    )
  })

  it('an element with a role has no decoration kind', () => {
    expect(poster(text('t2', { role: 'body', deco: 'card', y: 300 }))).toMatch(
      /t2: an element with a role is content: it takes no deco/,
    )
  })

  it('drawn lines and compound lines on shapes and lines', () => {
    expect(
      poster(
        shape('s', {
          strokeWidth: 3,
          stroke: '#000000',
          strokeKind: 'brush',
          strokeParams: params,
        }),
        line('l', { strokeKind: 'stitch', strokeParams: params, strokeCompound: 'thickThin' }),
        shape('d', { strokeWidth: 3, stroke: '#000000', strokeCompound: 'dbl' }),
      ),
    ).toBe('')
    expect(poster(line('l', { strokeKind: 'neon' }))).toMatch(/l: unknown strokeKind "neon"/)
    expect(
      poster(line('l', { strokeKind: 'yarn', strokeParams: { ...params, grain: 1.5 } })),
    ).toMatch(/l: strokeParams needs wobble, pressure, grain, taper and segment, each 0–1/)
    expect(poster(line('l', { strokeParams: { wobble: 0.5 } }))).toMatch(/l: strokeParams needs/)
    expect(poster(line('l', { strokeCompound: 'quad' }))).toMatch(/l: bad strokeCompound/)
    expect(poster(text('t2', { y: 300, strokeKind: 'chalk' }))).toMatch(
      /t2: strokeKind is for shapes and lines/,
    )
  })

  it('a dash is an object with a preset and lengths, never a bare word', () => {
    const dash = { preset: 'dash', values: [4, 3] }
    expect(
      poster(
        line('l', { strokeStyle: 'dashed', strokeDash: dash }),
        shape('s', { strokeWidth: 3, stroke: '#000000', strokeDash: dash }),
      ),
    ).toBe('')
    for (const bad of ['dash', [4, 3], { preset: 'dash' }, { preset: 'dash', values: [] }])
      expect(poster(line('l', { strokeDash: bad })), JSON.stringify(bad)).toMatch(
        /l: strokeDash must be \{ preset, values \}/,
      )
    expect(poster(shape('s', { strokeDash: { preset: 'dash', values: [4, -1] } }))).toMatch(
      /s: strokeDash must be \{ preset, values \}/,
    )
  })

  it('realistic drawn kinds are accepted; a dash or compound with them only warns', () => {
    const notes: string[] = []
    const doc = template('poster', {}, [
      ...content,
      line('seam', { strokeKind: 'machine-stitch' }),
      shape('rope', {
        strokeWidth: 4,
        stroke: '#000000',
        strokeKind: 'jute',
        strokeParams: params,
      }),
      line('zip', { strokeKind: 'zipper', strokeStyle: 'dashed' }),
      shape('chain', {
        strokeWidth: 3,
        stroke: '#000000',
        strokeKind: 'chain',
        strokeCompound: 'dbl',
      }),
    ])
    expect(validateTemplate(doc, 'poster-roles.json', cat, notes)).toEqual([])
    expect(notes).toEqual([
      'page0#zip: strokeKind "zipper" ignores strokeStyle and strokeCompound',
      'page0#chain: strokeKind "chain" ignores strokeStyle and strokeCompound',
    ])
  })

  it('custom properties never appear in a template; a document may carry them', () => {
    expect(poster(shape('s', { custom: ['fill'] }))).toMatch(
      /s: custom marks a user's own edits and never appears in a template/,
    )
    const doc = (custom: unknown, design?: unknown) => ({
      schema: 6,
      name: 'Doc',
      width: 1920,
      height: 1080,
      ...(design ? { design } : {}),
      pages: [{ id: 'p1', background: '#ffffff', elements: [shape('s', { custom })] }],
    })
    expect(validateDocument(doc(['fill', 'runs']), cat).errors).toEqual([])
    expect(validateDocument(doc('fill'), cat).errors.join()).toMatch(
      /s: custom must be a list of property names/,
    )
    const items = Object.fromEntries(model.DESIGN_ITEMS.map((k) => [k, `${k}-1`]))
    expect(validateDocument(doc(['fill'], { items, version: 1 }), cat).errors).toEqual([])
    // only the items chosen, and photo colour once on
    expect(
      validateDocument(doc(['fill'], { items: { fonts: 'a' }, version: 1, photoColour: true }), cat)
        .errors,
    ).toEqual([])
    for (const bad of [
      { items: { texture: 'a' }, version: 1 },
      { items: { fonts: 3 }, version: 1 },
      { items: { fonts: 'a' } },
      { items: { fonts: 'a' }, version: 1, photoColour: false },
    ])
      expect(validateDocument(doc(['fill'], bad), cat).errors.join()).toMatch(
        /design needs items .* and a version/,
      )
  })

  it('a template names its pictures in src, never in picture', () => {
    const image = {
      id: 'img',
      type: 'image',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      rotation: 0,
      opacity: 1,
      src: '',
      cropX: 0.5,
      cropY: 0.5,
      cropScale: 1,
      radius: 0,
      flipH: false,
      flipV: false,
      filters: {},
      picture: 'woodcut--still.webp',
    }
    expect(poster(image)).toMatch(/img: picture is a document's record/)
  })

  it("a page's custom marks are checked like an element's", () => {
    expect(check('presentation', { custom: ['transition'] }, content).join()).toMatch(
      /page 0: custom marks a user's own edits and never appears in a template/,
    )
    const doc = (custom: unknown) => ({
      schema: 6,
      name: 'Doc',
      width: 1920,
      height: 1080,
      pages: [{ id: 'p1', background: '#ffffff', custom, elements: [] }],
    })
    expect(validateDocument(doc(['transition']), cat).errors).toEqual([])
    expect(validateDocument(doc([7]), cat).errors.join()).toMatch(
      /page 0: custom must be a list of property names/,
    )
  })

  it('lines take every dash style the editor draws', () => {
    for (const strokeStyle of ['solid', 'dashed', 'dotted', 'dash-dot'])
      expect(poster(line('l', { strokeStyle }))).toBe('')
    expect(poster(line('l', { strokeStyle: 'wavy' }))).toMatch(/l: bad strokeStyle/)
  })

  it('the validator lists the same style values as the document model', () => {
    expect(rules.DECO_KINDS).toEqual([...model.DECO_KINDS])
    expect(rules.ORNAMENT_KINDS).toEqual([...model.ORNAMENT_KINDS])
    expect(rules.STROKE_KINDS).toEqual([...model.STROKE_KINDS])
    expect(rules.LAYERED_STROKE_KINDS).toEqual([...model.LAYERED_STROKE_KINDS])
    expect(rules.STROKE_PARAMS).toEqual([...model.STROKE_PARAMS])
    expect(rules.DESIGN_ITEMS).toEqual([...model.DESIGN_ITEMS])
  })
})
