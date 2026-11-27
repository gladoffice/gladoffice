// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { groupOf } from '../../animation/showcase/samples'
import type { AutoLayout, CanvasElement, GroupElement } from '../../types'
import {
  createDocument,
  createFormControl,
  createImage,
  createShape,
  createText,
} from '../../utils/factory'
import { buildHtmlFiles } from './bundle'
import { semanticTags } from './semantic-tags'

const layout: AutoLayout = {
  direction: 'column',
  gap: 0,
  padding: { t: 0, r: 0, b: 0, l: 0 },
  align: 'start',
  justify: 'start',
}
const frame = (id: string, children: CanvasElement[], props: Partial<GroupElement> = {}) => ({
  ...groupOf(id, { x: 0, y: 0, width: 600, height: 200 }, children),
  autoLayout: layout,
  ...props,
})
const text = (role: CanvasElement['role'], id: string = role!, fontSize = 24) =>
  createText({ id, role, text: id, fontSize })
const band = (section: GroupElement['section'], children: CanvasElement[]) =>
  frame(section!, children, { role: 'section', section })
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')

it('a website export has one header, one main and one footer landmark', () => {
  const doc = createDocument({ width: 600, height: 800 })
  const page = doc.pages[0]!
  page.autoLayout = layout
  page.elements = [
    band('nav', [
      frame('links', [{ ...text('nav', 'home-link'), link: { page: page.id } }], {
        responsive: { phone: { collapse: true } },
      }),
    ]),
    band('hero', [text('title')]),
    band('footer', [
      text('heading', 'footer-heading'),
      frame('footer-links', [{ ...text('nav', 'footer-link'), link: { page: page.id } }]),
    ]),
  ]
  for (const exact of [false, true]) {
    const dom = parse(
      buildHtmlFiles(doc, 'site', undefined, 'en', undefined, undefined, exact).get(
        'index.html',
      ) as string,
    )
    expect([...dom.querySelectorAll('header, main, footer')].map((node) => node.tagName)).toEqual([
      'HEADER',
      'MAIN',
      'FOOTER',
    ])
    expect(dom.querySelector('header nav[aria-label="Main"] a')).not.toBeNull()
    if (!exact) expect(dom.querySelector('header nav details.al-menu')).not.toBeNull()
    expect(dom.querySelector('footer nav[aria-label="Footer"] a')).not.toBeNull()
    expect(dom.querySelector('main > section.hero')?.getAttribute('aria-labelledby')).toBe(
      dom.querySelector('h1')?.id,
    )
    expect(dom.querySelector('p.site-footer__heading')?.textContent?.trim()).toBe('footer-heading')
    expect(dom.querySelector('a[href="#main"]')?.textContent).toBe('Skip to content')
  }
})

function exported(elements: CanvasElement[]) {
  const doc = createDocument({ width: 600, height: 800 })
  doc.pages[0]!.autoLayout = layout
  doc.pages[0]!.elements = elements
  return parse(buildHtmlFiles(doc, 'site').get('index.html') as string)
}

it("the title is the page's only h1 and heading levels never skip", () => {
  const bands = [
    band('hero', [text('title'), text('heading', 'small', 14)]),
    band('features', [text('heading', 'section-heading'), text('heading', 'subheading', 20)]),
    band('cta', [text('title', 'second-title')]),
  ]
  const dom = exported(bands)
  expect([...dom.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((node) => node.tagName)).toEqual([
    'H1',
    'H2',
    'H2',
    'H3',
    'H2',
  ])
  const withoutTitle = exported([
    band('nav', [text('heading', 'nav-label', 90)]),
    band('features', [text('heading', 'small', 14), text('heading', 'largest', 42)]),
  ])
  expect(withoutTitle.querySelector('h1')?.textContent?.trim()).toBe('largest')
})

it("a heading in a card is one level below its band's heading", () => {
  const card = frame('card', [text('heading', 'card-heading', 90)], { role: 'item' })
  const dom = exported([
    band('hero', [text('title')]),
    band('features', [text('heading', 'band-heading'), card]),
  ])
  expect(dom.querySelector('h2.features__heading')?.textContent?.trim()).toBe('band-heading')
  expect(dom.querySelector('h3.card__title')?.textContent?.trim()).toBe('card-heading')
})

it('a collection whose flow children are all items is a list', () => {
  const card = frame('card', [text('heading')], { role: 'item' })
  const deco = createShape({ id: 'ground', layout: { absolute: true }, deco: 'card' })
  const list = frame('collection', [deco, card], { role: 'collection' })
  const mixed = frame('mixed', [{ ...card, id: 'mixed-card', children: [] }, text('body')], {
    role: 'collection',
  })
  const dom = exported([band('features', [list, mixed])])
  expect(dom.querySelector('ul.al-in.features__list > li.card')?.getAttribute('data-el-id')).toBe(
    'card',
  )
  expect(dom.querySelector('[role="list"] [role="listitem"]')?.getAttribute('data-el-id')).toBe(
    'mixed-card',
  )
})

it('a quote with its attribution is a figure with a blockquote and a figcaption', () => {
  const quote = frame('review', [text('quote'), text('attribution')], { role: 'item' })
  const dom = exported([band('testimonial', [quote])])
  expect(dom.querySelector('figure.quote blockquote.quote__text')?.textContent?.trim()).toBe(
    'quote',
  )
  expect(dom.querySelector('figure.quote figcaption.quote__cite cite')?.textContent?.trim()).toBe(
    'attribution',
  )
})

it('the active nav link carries aria-current', () => {
  const doc = createDocument({ width: 600, height: 800 })
  const page = doc.pages[0]!
  page.autoLayout = layout
  page.elements = [
    band('nav', [
      frame(
        'links',
        [
          createText({
            id: 'current',
            role: 'nav',
            text: 'Home',
            link: { page: page.id },
            navState: { style: 'bar', active: true },
          }),
        ],
        { responsive: { phone: { collapse: true } } },
      ),
    ]),
  ]
  const dom = parse(buildHtmlFiles(doc, 'site').get('index.html') as string)
  expect(dom.querySelector('nav a.site-nav__link')?.getAttribute('aria-current')).toBe('page')
  expect(dom.querySelector('details.al-menu a')?.getAttribute('aria-current')).toBe('page')
})

it('decoration is hidden from assistive technology', () => {
  const rule = createShape({ id: 'rule', deco: 'accent' })
  const dom = exported([band('hero', [text('title'), rule])])
  expect(dom.querySelector('[data-el-id="rule"]')?.getAttribute('aria-hidden')).toBe('true')
})

it('a picture exports its alt text, a decorative one an empty alt', () => {
  const picture = createImage({ id: 'photo', src: 'photo.png', role: 'picture', alt: 'A field' })
  const dom = exported([
    band('hero', [
      picture,
      { ...picture, id: 'decorative', deco: 'accent' },
      frame('figure', [{ ...picture, id: 'with-caption', alt: '' }, text('caption')]),
    ]),
  ])
  expect(dom.querySelector('[data-el-id="photo"] img')?.getAttribute('alt')).toBe('A field')
  expect(dom.querySelector('[data-el-id="decorative"] img')?.getAttribute('alt')).toBe('')
  expect(dom.querySelector('figure img')?.getAttribute('alt')).toBe('caption')
  expect(dom.querySelector('figure figcaption')?.textContent?.trim()).toBe('caption')
})

it("a team member's name is plain text, not a heading", () => {
  const dom = exported([band('team', [frame('card', [text('name')], { role: 'item' })])])
  expect(dom.querySelector('p.person__name')?.textContent?.trim()).toBe('name')
  expect(dom.querySelector('h1,h2,h3,h4,h5,h6')).toBeNull()
})

it('semantic tags change no box: every data-el-id keeps its parent chain', () => {
  const page = createDocument({ width: 600, height: 800 }).pages[0]!
  page.elements = [
    band('nav', []),
    band('features', [
      frame('collection', [frame('card', [text('heading')], { role: 'item' })], {
        role: 'collection',
      }),
    ]),
    band('footer', []),
  ]
  const markup = `<div data-artboard-page class="al-page">
    <div data-el-id="nav"></div><div data-el-id="features"><div class="al-in">
      <div data-el-id="collection"><div class="al-in"><div data-el-id="card"><div data-el-id="heading"><div>heading</div></div></div></div></div>
    </div></div><div data-el-id="footer"></div></div>`
  const structure = (html: string) =>
    Array.from(parse(html).querySelectorAll('[data-el-id],.al-in'), (node) => {
      const path: string[] = []
      for (let current: Element | null = node; current; current = current.parentElement) {
        const id = current.getAttribute('data-el-id')
        if (id) path.unshift(id)
        else if (current.classList.contains('al-in')) path.unshift('.al-in')
      }
      return path
    })
  expect(structure(semanticTags(page, markup, { lang: 'en' }))).toEqual(structure(markup))
})

it('a role-less website infers its landmarks and title without changing the document', () => {
  const doc = createDocument({ width: 600, height: 800 })
  const page = doc.pages[0]!
  const link = { page: page.id }
  page.elements = [
    frame('top', [createText({ text: 'Home', link }), createText({ text: 'About', link })], {
      height: 70,
    }),
    frame(
      'intro',
      [createText({ text: 'Headliner', fontSize: 64 }), createText({ text: 'Lead', fontSize: 28 })],
      { y: 70 },
    ),
    frame('bottom', [createText({ text: '© 2026 Studio' })], { y: 700 }),
  ]
  const original = JSON.stringify(page)
  const dom = parse(buildHtmlFiles(doc, 'site').get('index.html') as string)
  expect(dom.querySelector('header [data-el-id]')).not.toBeNull()
  expect(dom.querySelector('main h1')?.textContent?.trim()).toBe('Headliner')
  expect(dom.querySelector('footer')?.textContent).toContain('© 2026 Studio')
  expect(JSON.stringify(page)).toBe(original)
})

it('a textarea keeps its authored value and label in the exported form', () => {
  const message = createFormControl('textarea', { label: 'Message', value: '\nFirst line' })
  const dom = exported([band('contact', [text('heading'), message])])
  const field = dom.querySelector<HTMLTextAreaElement>('main textarea')
  expect(field?.value).toBe('\nFirst line')
  expect(field?.labels?.[0]?.querySelector('span')?.textContent?.trim()).toBe('Message')
})
