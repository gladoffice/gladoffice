// SPDX-License-Identifier: MIT
// Roles say what each element and page of a template is for
// (docs/spec/template-semantics.md, Roles); the validator holds them to the listed values.
import { describe, expect, it } from 'vitest'
import * as roles from '../../artboard/src/roles'
import { loadCatalog, validateDocument, validateTemplate } from '../scripts/validate-core.mjs'
import * as rules from '../scripts/validate-rules.mjs'

const cat = loadCatalog()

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

const template = (category: string, page: Record<string, unknown>, elements: unknown[]) => ({
  id: `${category}-roles`,
  name: 'Roles',
  category,
  tags: ['a', 'b', 'c'],
  width: 1920,
  height: 1080,
  palette: ['#000000', '#ffffff'],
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
      schema: 3,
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
      group('g', [text('t3', { role: 'heading' })], { role: 'section', section: 'hero' }),
      plain[1],
    ]
    expect(check('website', {}, grouped)).toEqual([])
    // a saved document needs no roles
    const doc = {
      schema: 3,
      name: 'Doc',
      width: 1920,
      height: 1080,
      pages: [{ id: 'p1', background: '#ffffff', elements: plain }],
    }
    expect(validateDocument(doc, cat).errors).toEqual([])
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
