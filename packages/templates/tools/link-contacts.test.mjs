// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest'
import { findContacts, linkTemplate, normalisePhone, planElement } from './link-contacts.mjs'

const text = (id, value, extra = {}) => ({ id, type: 'text', text: value, ...extra })
const template = (...elements) =>
  JSON.stringify(
    { id: 'website-fixture-g1', category: 'website', pages: [{ id: 'home', elements }] },
    null,
    2,
  ) + '\n'
const hrefs = (paragraphs) =>
  paragraphs.flatMap((p) => p.runs.filter((r) => r.href).map((r) => [r.text, r.href]))

describe('link-contacts', () => {
  it('an email in a sentence links only the address, as a run', () => {
    const plan = planElement(text('body', 'For samples, write to hello@leaf.example today.'))
    expect(plan.action).toBe('runs')
    expect(hrefs(plan.paragraphs)).toEqual([['hello@leaf.example', 'mailto:hello@leaf.example']])
    expect(plan.paragraphs[0].runs.map((r) => r.text).join('')).toBe(
      'For samples, write to hello@leaf.example today.',
    )
  })

  it('a text that is the address, or a short label and the address, links as an element', () => {
    expect(planElement(text('mail', 'hello@leaf.example')).link).toEqual({
      url: 'mailto:hello@leaf.example',
    })
    expect(planElement(text('mail', 'Email: hello@leaf.example')).action).toBe('element')
    expect(planElement(text('ph', '+44 (0)20 7946 0018')).link).toEqual({
      url: 'tel:+442079460018',
    })
  })

  it('phones with spaces, dashes, brackets and a country code normalise to digits', () => {
    expect(normalisePhone('+31 10 465 3995')).toBe('+31104653995')
    expect(normalisePhone('(312) 555-0148')).toBe('3125550148')
    expect(normalisePhone('1-800-662-4357')).toBe('18006624357')
    expect(normalisePhone('+33 3.20.55.01.47')).toBe('+33320550147')
    const plan = planElement(text('note', 'Or call +31 10 465 3995 between batches.'))
    expect(hrefs(plan.paragraphs)).toEqual([['+31 10 465 3995', 'tel:+31104653995']])
  })

  it('a number without a country code needs a cue, its own line, or a phone id', () => {
    expect(findContacts('Call 0117 496 0125 to book.').map((c) => c.href)).toEqual([
      'tel:01174960125',
    ])
    expect(findContacts('Harbourside\n12 Welsh Back\n0117 496 0125').map((c) => c.href)).toEqual([
      'tel:01174960125',
    ])
    // a postcode, a tax number and a date are not phones
    expect(findContacts('Rua de Cedofeita 212, 4050-174 Porto')).toEqual([])
    expect(findContacts('© 2026 Capa Roja · NIT 901.552.408-3 · Prices in COP')).toEqual([])
    expect(findContacts('12.05.2026')).toEqual([])
    expect(findContacts('Maya Brown  /  876 555 0148').map((c) => c.href)).toEqual([
      'tel:8765550148',
    ])
  })

  it('a range or an extension is left alone and listed', () => {
    const plan = planElement(text('t', 'Call +1 212 555 0100 ext. 12'))
    expect(plan.action).toBe('skip')
    expect(plan.reason).toBe('extension or range')
  })

  it('a form field’s sample value is not a contact to link', () => {
    expect(planElement(text('fld-ph1', '0803 555 0113')).action).toBe('skip')
    expect(planElement(text('e81', 'you@example.com')).action).toBe('skip')
    expect(
      planElement(text('v', 'ana@example.com'), { ancestorIds: ['email-field', 'al-5'] }).action,
    ).toBe('skip')
    const box = { id: 'f-box-1', type: 'shape' }
    expect(planElement(text('f-ph-1', '+91 98450 00000'), { siblings: [box] }).action).toBe('skip')
    // a sentence in a form section is still the site's contact
    expect(planElement(text('form-note', 'Questions? Write to hola@marzo.example.')).action).toBe(
      'runs',
    )
  })

  it('an address touching another script links without it', () => {
    expect(findContacts('确认邮箱是hello@zhengye.example，再读一遍').map((c) => c.text)).toEqual([
      'hello@zhengye.example',
    ])
    expect(findContacts('hello@gyulleaf.example로 보내세요').map((c) => c.text)).toEqual([
      'hello@gyulleaf.example',
    ])
  })

  it('a text with several contacts links each as a run, keeping its own runs', () => {
    const el = text('foot', 'hello@arc.example · +234 803 412 7710', {
      paragraphs: [
        {
          runs: [{ text: 'hello@arc.example · ' }, { text: '+234 803 412 7710', fontWeight: 700 }],
        },
      ],
    })
    const plan = planElement(el)
    expect(plan.action).toBe('runs')
    expect(plan.paragraphs[0].runs).toEqual([
      { text: 'hello@arc.example', href: 'mailto:hello@arc.example' },
      { text: ' · ' },
      { text: '+234 803 412 7710', fontWeight: 700, href: 'tel:+2348034127710' },
    ])
  })

  it('already-linked text is untouched, and a second run changes nothing', () => {
    const json = template(
      text('a', 'hello@a.example', { link: { url: 'mailto:hello@a.example' } }),
      { id: 'card', type: 'group', link: { page: 'p2' }, children: [text('b', 'hi@b.example')] },
      text('c', 'Write to c@c.example or call +1 212 555 0100.'),
      text('d', 'd@d.example'),
    )
    const first = linkTemplate(json)
    expect(first.rows.map((r) => [r.element, r.action])).toEqual([
      ['a', 'linked'],
      ['b', 'skip'],
      ['c', 'runs'],
      ['d', 'element'],
    ])
    const doc = JSON.parse(first.text)
    expect(doc.pages[0].elements[0]).toEqual(JSON.parse(json).pages[0].elements[0])
    expect(doc.pages[0].elements[1]).toEqual(JSON.parse(json).pages[0].elements[1])
    expect(doc.pages[0].elements[3].link).toEqual({ url: 'mailto:d@d.example' })
    const second = linkTemplate(first.text)
    expect(second.text).toBe(first.text)
    expect(second.rows.filter((r) => r.action === 'runs' || r.action === 'element')).toEqual([])
  })

  it('only website and mobile-app templates change', () => {
    const json = template(text('d', 'd@d.example')).replace('"website"', '"poster"')
    expect(linkTemplate(json).text).toBe(json)
  })
})
