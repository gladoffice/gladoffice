// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'vitest'
import { SECTION_KINDS } from '../scripts/validate-rules.mjs'
import { applySectionLabels, inferSections, writeSections } from './infer-sections-core.mjs'

const txt = (id, role, text = id, y = 0) => ({ id, type: 'text', role, text, y, height: 20 })
const group = (id, children, extra = {}) => ({ id, type: 'group', y: 0, children, ...extra })
const section = (id, kind, children) => group(id, children, { role: 'section', section: kind })
const picture = (id) => ({ id, type: 'image', role: 'picture' })
const item = (id, children) => group(id, children, { role: 'item' })
const collection = (children) => group('cards', children, { role: 'collection' })
const page = (id, role, elements, extra = {}) => ({ id, role, elements, ...extra })
const site = (...pages) => ({ id: 'website-fixture', category: 'website', height: 900, pages })
const label = (t) => JSON.parse(writeSections(JSON.stringify(t), inferSections(t).edits))

test('infer-sections keeps authored kinds and every other byte', () => {
  const input = String.raw`{
 "id": "website-fixture", "category": "website", "height": 9e2,
 "pages": [{"id":"home", "role":"home", "elements":[
  {"id":"authored", "role":"section", "section":"gallery", "type":"group", "children":[{"id":"headline","type":"text","role":"title","text":"A\u0020title"}]},
  {"id":"copy",  "type":"group", "children":[{"id":"body","type":"text","role":"body","text":"Artboard"}]},
  {"id":"ornament", "type":"group", "children":[{"id":"line","type":"shape"}]}
 ]}]
}
`
  const result = inferSections(JSON.parse(input))
  assert.equal(
    writeSections(input, result.edits),
    input.replace('"id":"copy",', '"id":"copy",  "role":"section",  "section":"features",'),
  )
  assert.deepEqual(
    result.disagreements.map(({ b, kept, suggested }) => [b, kept, suggested]),
    [['authored', 'gallery', 'hero']],
  )
  assert.deepEqual(result.ambiguousBands, [
    { t: 'website-fixture', p: 'home', b: 'copy', guesses: ['features', 'intro'], conf: 0.6 },
  ])
})

test('a second write changes nothing', () => {
  const t = site(
    page('prices', 'pricing', [
      group('top', [txt('headline', 'title'), txt('basics', 'subtitle')]),
      group('foot', [txt('notice', 'footer', '© 2026 Studio')]),
    ]),
  )
  const once = writeSections(JSON.stringify(t, null, 1), inferSections(t).edits)
  const again = inferSections(JSON.parse(once))
  assert.deepEqual(again.edits, [])
  assert.equal(writeSections(once, again.edits), once)
  assert.equal(JSON.parse(once).pages[0].elements[0].children[1].role, 'subtitle')
})

test('the one-band page is split into its frames', () => {
  const t = site(
    page('home', 'home', [
      group(
        'outer',
        [
          group('first', [
            group('inner', [
              section('nav-home', 'nav', [txt('brand', 'brand'), txt('a', 'nav'), txt('b', 'nav')]),
            ]),
            txt('headline', 'title'),
          ]),
          group('second', [txt('heading', 'heading'), txt('button', 'cta')], { y: 900 }),
        ],
        { height: 1700 },
      ),
    ]),
  )
  const result = inferSections(t)
  const [outer] = label(t).pages[0].elements
  assert.equal(outer.role, undefined)
  assert.deepEqual(
    outer.children.map((e) => [e.id, e.section]),
    [
      ['first', 'hero'],
      ['second', 'cta'],
    ],
  )
  assert.deepEqual(outer.children[0].children[0], t.pages[0].elements[0].children[0].children[0])
  assert.equal(result.bandsKept, 1)
})

test('a header nested in the first band becomes the nav band', () => {
  const links = (extra = []) => [txt('brand', 'brand'), txt('a', 'nav'), txt('b', 'nav'), ...extra]
  const hero = (...children) => section('top', 'hero', children)
  const body = group('copy', [txt('headline', 'title'), txt('lead', 'body')], { y: 300 })
  const walkIds = function* (el) {
    if (el.section) yield el
    for (const child of el.children ?? []) yield* walkIds(child)
  }
  const sections = (t) => {
    const [band] = label(t).pages[0].elements
    return [...walkIds(band)].map(({ id, section }) => [id, section])
  }
  // the outermost group without a title: its background decoration stays inside the header
  const wrapped = site(
    page('home', 'home', [
      hero(
        group('wrap', [
          group('header', [
            { id: 'bar', type: 'shape', deco: 'card', y: 0, height: 64 },
            group('links', links(), { y: 10 }),
          ]),
          group('main', [txt('headline', 'title'), txt('lead', 'body')], { y: 200 }),
        ]),
      ),
    ]),
  )
  assert.deepEqual(sections(wrapped), [
    ['top', 'hero'],
    ['header', 'nav'],
  ])
  const result = inferSections(wrapped)
  assert.deepEqual(result.disagreements, [])
  assert.equal(result.bandsNewlyKinded.filter((kind) => kind === 'nav').length, 1)
  const once = label(wrapped)
  assert.deepEqual(inferSections(once).edits, [])

  assert.deepEqual(sections(site(page('home', 'home', [hero(group('links', links()), body)]))), [
    ['top', 'hero'],
    ['links', 'nav'],
  ])
  // not a header: a title inside, fewer than two links, no brand, or links below the top 220 px
  const none = (...children) => sections(site(page('home', 'home', [hero(...children)])))
  assert.deepEqual(none(group('links', links([txt('headline', 'title')])), body), [['top', 'hero']])
  assert.deepEqual(none(group('links', [txt('brand', 'brand'), txt('a', 'nav')]), body), [
    ['top', 'hero'],
  ])
  assert.deepEqual(none(group('links', [txt('a', 'nav'), txt('b', 'nav')]), body), [
    ['top', 'hero'],
  ])
  assert.deepEqual(none(group('links', links(), { y: 230 }), body), [['top', 'hero']])
  // a nav section that already exists on the page, nested or later, is kept as the only one
  const later = site(
    page('home', 'home', [
      hero(group('links', links()), body),
      section('menu', 'nav', links()),
      section('end', 'footer', [txt('copyright', 'footer')]),
    ]),
  )
  assert.deepEqual(
    inferSections(later).edits.filter(({ section }) => section === 'nav'),
    [],
  )
  const nested = site(
    page('home', 'home', [
      hero(section('menu', 'nav', links()), group('links', links(), { y: 80 }), body),
    ]),
  )
  assert.deepEqual(sections(nested), [
    ['top', 'hero'],
    ['menu', 'nav'],
  ])
  // a stage page is not touched
  const stage = page('home', 'home', [hero(group('links', links()), body)], { stage: {} })
  assert.deepEqual(label(site(stage)).pages, [stage])
})

test('a header drawn over the hero at the top of the page becomes the nav band', () => {
  const links = [txt('brand', 'brand'), txt('a', 'nav'), txt('b', 'nav')]
  // the hero fills the first screen and the header is stored after it; both start at y 0
  const overlay = (bar) =>
    site(
      page('home', 'home', [
        group('hero', [txt('headline', 'title')], {
          height: 900,
          role: 'section',
          section: 'hero',
        }),
        bar,
        group('end', [txt('copyright', 'footer')], { y: 900 }),
      ]),
    )
  const kinds = (t) => label(t).pages[0].elements.map(({ section }) => section)
  const unlabelled = overlay(group('bar', links, { height: 84 }))
  assert.deepEqual(kinds(unlabelled), ['hero', 'nav', 'footer'])
  // a band that was left as the catch-all `features` is split off the same way
  const features = overlay(
    group('bar', links, { height: 84, role: 'section', section: 'features' }),
  )
  assert.deepEqual(kinds(features), ['hero', 'nav', 'footer'])
  assert.deepEqual(inferSections(features).featuresResplit, ['nav'])
  assert.deepEqual(inferSections(label(features)).edits, [])
})

test('a top band of links only becomes the nav band, brand or not', () => {
  const body = group('copy', [txt('headline', 'title')], { y: 120 })
  const kinds = (...bar) =>
    label(
      site(page('home', 'home', [section('bar', 'features', bar), body])),
    ).pages[0].elements.map(({ section }) => section)
  const links = [txt('a', 'nav'), txt('b', 'nav'), txt('c', 'nav')]
  assert.deepEqual(kinds(...links), ['nav', 'hero'])
  assert.deepEqual(kinds(txt('mark', 'logo'), ...links, txt('book', 'cta')), ['nav', 'hero'])
  // a single link, or any other text, is not a header
  assert.deepEqual(kinds(txt('a', 'nav'), txt('b', 'label')), ['features', 'hero'])
  assert.deepEqual(kinds(...links, txt('note', 'body')), ['features', 'hero'])
})

test('a footer nested in the last band becomes the footer band', () => {
  const small = [txt('brand', 'brand'), txt('mail', 'contact'), txt('legal', 'legal', '© 2026')]
  const top = group('top', [txt('headline', 'title')])
  const closing = (foot) =>
    section('closing', 'cta', [txt('ask', 'heading'), txt('book', 'cta', 'Book', 60), foot])
  const nestedKind = (t, ...path) =>
    path.reduce((el, index) => el.children[index], label(t).pages[0].elements[1]).section
  const t = site(page('home', 'home', [top, closing(group('foot', small, { y: 200 }))]))
  assert.deepEqual([label(t).pages[0].elements[1].section, nestedKind(t, 2)], ['cta', 'footer'])
  assert.deepEqual(inferSections(label(t)).edits, [])
  // the outermost group of footer texts, not the band's own content
  const wrapped = site(
    page('home', 'home', [top, closing(group('wrap', [group('foot', small)], { y: 200 }))]),
  )
  assert.deepEqual([nestedKind(wrapped, 2), nestedKind(wrapped, 2, 0)], ['footer', undefined])
  // not a footer: no footer or legal text, a heading inside, or a footer on the page already
  const quiet = [txt('brand', 'brand'), txt('mail', 'contact')]
  const kindOf = (...foot) =>
    nestedKind(site(page('home', 'home', [top, closing(group('foot', foot, { y: 200 }))])), 2)
  assert.equal(kindOf(...quiet), undefined)
  assert.equal(kindOf(...small, txt('more', 'heading')), undefined)
  const has = site(
    page('home', 'home', [
      top,
      closing(group('foot', small, { y: 200 })),
      section('end', 'footer', [txt('copyright', 'legal')]),
    ]),
  )
  assert.equal(nestedKind(has, 2), undefined)
  // a page of one band holds its small print inside that band
  const flat = site(page('home', 'home', [closing(group('foot', small, { y: 200 }))]))
  const [only] = label(flat).pages[0].elements
  assert.equal(only.children.at(-1).section, undefined)
})

test('a first band labelled nav that holds the title becomes the hero, its header group the nav', () => {
  const links = [txt('brand', 'brand'), txt('a', 'nav'), txt('b', 'nav')]
  const first = (...children) =>
    site(
      page('home', 'home', [
        section('top', 'nav', children),
        section('end', 'footer', [txt('copyright', 'legal')]),
      ]),
    )
  const copy = group('copy', [txt('headline', 'title')], { y: 300 })
  const kinds = (t) => {
    const [band] = label(t).pages[0].elements
    return [band.section, ...band.children.map((child) => child.section)]
  }
  const t = first(group('bar', links), copy)
  assert.deepEqual(kinds(t), ['hero', 'nav', undefined])
  assert.deepEqual(inferSections(t).disagreements, [])
  assert.deepEqual(inferSections(label(t)).edits, [])
  // the whole band is the header when no title is in it, or when its header texts are loose
  assert.deepEqual(kinds(first(group('bar', links))), ['nav', undefined])
  assert.deepEqual(kinds(first(...links, copy)), [
    'nav',
    undefined,
    undefined,
    undefined,
    undefined,
  ])
  // a header group with the title inside is no header group
  assert.deepEqual(kinds(first(group('bar', [...links, txt('headline', 'title')]))), [
    'nav',
    undefined,
  ])
  // an authored nav section elsewhere on the page stays the only one
  const other = site(
    page('home', 'home', [
      section('top', 'nav', [group('bar', links), copy]),
      section('menu', 'nav', links),
    ]),
  )
  assert.equal(label(other).pages[0].elements[0].section, 'nav')
})

test('a stage page is skipped', () => {
  const p = page('home', 'home', [group('stop', [txt('headline', 'title')])], {
    stage: { kind: 'strip' },
  })
  const t = site(p)
  assert.deepEqual(inferSections(t).stagePagesSkipped, [{ t: t.id, p: p.id }])
  assert.deepEqual(label(t).pages, [p])
})

test('pricing becomes services and blog is relabelled by content', () => {
  const t = site(
    page('plans', 'pricing', []),
    page('notes', 'blog', [section('plans', 'pricing', [txt('rates', 'price')])]),
    page('programme', 'blog', []),
    page('stories', 'blog', []),
    page('calendar', 'about', []),
    page('old-blog', 'blog', []),
    page('mystery', 'other', []),
    page('location', 'archive', []),
    page('aktuell', 'other', [], { name: 'Veranstaltungen' }),
  )
  assert.deepEqual(
    label(t).pages.map((p) => p.role),
    ['services', 'services', 'events', 'work', 'about', 'other', 'other', 'archive', 'events'],
  )
  assert.deepEqual(
    inferSections(t).ambiguousPages.map(({ p, role }) => [p, role]),
    [
      ['old-blog', 'blog'],
      ['mystery', 'other'],
    ],
  )
})

test('apply refuses an unknown band id and writes nothing', () => {
  const t = site(page('home', 'home', [group('band', [txt('name', 'heading')])]))
  const source = JSON.stringify(t, null, 1)
  const templates = new Map([[t.id, source]])
  const good = { t: t.id, p: 'home', b: 'band', k: 'intro' }
  assert.throws(
    () => applySectionLabels(templates, [good, { ...good, b: 'missing' }]),
    /unknown band "missing"/,
  )
  assert.equal(templates.get(t.id), source)
  const changes = applySectionLabels(templates, [good, { t: t.id, p: 'home', role: 'article' }])
  assert.equal(
    changes.get(t.id),
    source
      .replace('"role": "home"', '"role": "article"')
      .replace('"id": "band",', '"id": "band",\n     "role": "section",\n     "section": "intro",'),
  )
  assert.equal(templates.get(t.id), source)
})

test('a copyright line in the footer becomes legal', () => {
  const t = site(
    page('home', 'home', [
      section('footer', 'footer', [
        txt('copyright', 'footer', 'Cedar Studio\n© 2026 Cedar Studio', 20),
        {
          ...txt('rights', 'footer', 'menu', 40),
          paragraphs: [{ runs: [{ text: 'Derechos ' }, { text: 'reservados' }] }],
        },
        txt('period', 'footer', '2020–2026 Cedar Studio', 80),
        txt('dates', 'footer', '2020–2026 Open Season', 0),
        txt('years-alone', 'footer', '2020–2026', 80),
        txt('tagline', 'subtitle', '© This remains a subtitle', 80),
      ]),
    ]),
  )
  assert.deepEqual(
    label(t).pages[0].elements[0].children.map((e) => e.role),
    ['legal', 'legal', 'legal', 'footer', 'footer', 'subtitle'],
  )
})

test('an explicit copyright line with a footer role does not need a band', () => {
  const notice = txt('notice', 'footer', 'Copyright 2026 Cedar Studio')
  const t = site(page('home', 'home', [notice]))
  assert.deepEqual(label(t).pages[0].elements, [{ ...notice, role: 'legal' }])
})

test('rules classify header, form, collection, questions, pictures and long copy in order', () => {
  const control = (id, kind) => ({ id, type: 'form', control: kind })
  const questions = ['?', '？', '؛'].map((mark, i) =>
    group(`question-${i}`, [
      txt(`q-${i}`, 'heading', `Question${mark}`),
      txt(`answer-${i}`, 'body'),
    ]),
  )
  const t = site(
    page('home', 'home', [
      group('header', [
        group('links', [txt('brand', 'brand'), txt('one', 'nav'), txt('two', 'nav')], { y: 20 }),
      ]),
      group('hero', [txt('title', 'title')], { y: 220 }),
      section('mail', 'features', [control('email', 'email'), control('subscribe', 'button')]),
      group('contact', [control('message', 'textarea')], { y: 990 }),
      group('offers', [item('tier', [txt('price', 'price')])], { y: 1000 }),
      group('quotes', [item('quote-item', [txt('quote', 'quote'), txt('speaker', 'name')])], {
        y: 1010,
      }),
      group('people', [item('person', [txt('person-name', 'name'), txt('job', 'role-title')])], {
        y: 1020,
      }),
      group('faq', questions, { y: 1030 }),
      group('gallery', ['a', 'b', 'c'].map(picture), { y: 1040 }),
      section('intro', 'features', [
        txt('heading', 'heading'),
        txt('copy', 'body', '文字'.repeat(120)),
      ]),
      group('end', [txt('notice', 'footer')], { y: 1200 }),
    ]),
  )
  const result = inferSections(t)
  assert.deepEqual(
    label(t).pages[0].elements.map((e) => e.section),
    [
      'nav',
      'hero',
      'newsletter',
      'contact',
      'pricing',
      'testimonial',
      'team',
      'faq',
      'gallery',
      'intro',
      'footer',
    ],
  )
  assert.deepEqual(result.featuresResplit, ['newsletter', 'intro'])
})

test('a drawn newsletter is recognised from sign-up and email cues in each template language', () => {
  const cues = [
    ['Subscribe', 'Your e-mail'],
    ['Newsletter', '[Your address]'],
    ['Sign up', 'name＠example.com'],
    ['Mailing list', 'Enter your address'],
    ['Get updates in your inbox', 'name@example.com'],
    ['S’abonner', 'Votre adresse courriel'],
    ['Suscríbete', 'Tu correo electrónico'],
    ['订阅晨间来信', '您的邮箱地址'],
    ['訂閱最新消息', '您的電子郵件'],
    ['登録する', 'メールアドレス'],
    ['구독하기', '이메일 주소'],
  ]
  const bands = cues.map(([signup, email], i) => {
    const children = [
      txt('heading', 'heading'),
      txt('subheading', 'heading'),
      { id: 'field', type: 'shape' },
      txt('placeholder', 'label', email),
      {
        ...txt('button', 'cta', ''),
        paragraphs: [{ runs: [{ text: signup.slice(0, 2) }, { text: signup.slice(2) }] }],
      },
    ]
    return i === 0 ? section('mail-0', 'features', children) : group(`mail-${i}`, children)
  })
  const t = site(
    page('home', 'home', [
      group('start', [txt('headline', 'title')]),
      ...bands,
      group('end', [txt('copyright', 'footer')]),
    ]),
  )
  assert.deepEqual(
    label(t)
      .pages[0].elements.slice(1, -1)
      .map(({ section }) => section),
    cues.map(() => 'newsletter'),
  )
  const result = inferSections(t)
  assert.deepEqual(result.featuresResplit, ['newsletter'])
  assert.deepEqual(result.ambiguousBands, [])
})

test('newsletter text requires both cues, an interior band and at most two headings without a collection', () => {
  const signup = txt('signup', 'heading', 'Subscribe')
  const email = txt('email', 'label', 'Your email')
  const signals = [signup, email]
  const t = site(
    page('home', 'home', [
      group('first', signals),
      group('signup-only', [signup]),
      group('japanese-signup-only', [txt('newsletter', 'heading', 'メールマガジン')]),
      group('email-only', [txt('heading', 'heading', 'Unsubscribe'), email]),
      group('too-many-headings', [
        ...signals,
        txt('heading-2', 'heading'),
        txt('heading-3', 'heading'),
      ]),
      group('with-collection', [
        ...signals,
        collection(['a', 'b'].map((id) => item(id, [picture(id)]))),
      ]),
      group('last', signals),
    ]),
  )
  assert.ok(label(t).pages[0].elements.every(({ section }) => section !== 'newsletter'))
})

test('a contact or location majority takes priority over newsletter cues', () => {
  const children = [
    txt('subscribe', 'heading', 'Newsletter'),
    txt('email', 'contact', 'mail@example.com'),
    txt('phone', 'contact', 'Phone'),
    txt('location', 'location'),
  ]
  const t = site(
    page('home', 'home', [
      group('start', [txt('headline', 'title')]),
      group('textual', children),
      group('form', [...children, { id: 'field', type: 'form', control: 'email' }]),
      group('end', [txt('copyright', 'footer')]),
    ]),
  )
  assert.deepEqual(
    label(t)
      .pages[0].elements.slice(1, -1)
      .map(({ section }) => section),
    ['contact', 'contact'],
  )
})

test('a collection of at least three items with headings or pictures is confidently labelled features', () => {
  const pictures = ['a', 'b', 'c'].map((id) => item(id, [picture(id)]))
  const t = site(
    page('home', 'home', [
      group('picture-cards', [collection([group('row', pictures, { scaleContent: true })])]),
      group('mixed-cards', [
        collection([item('first', [txt('heading', 'heading')]), ...pictures.slice(1)]),
      ]),
      { ...collection(pictures), id: 'collection-band' },
      group('two-cards', [collection(pictures.slice(0, 2))]),
      group('incomplete-cards', [
        collection([...pictures.slice(0, 2), item('third', [txt('copy', 'body')])]),
      ]),
    ]),
  )
  assert.deepEqual(
    label(t).pages[0].elements.map(({ section }) => section),
    ['features', 'features', 'features', 'features', 'features'],
  )
  assert.deepEqual(
    inferSections(t).ambiguousBands.map(({ b }) => b),
    ['two-cards', 'incomplete-cards'],
  )
})

test('three heading and body pairs outside items are confidently labelled features', () => {
  const pairs = ['a', 'b', 'c'].map((id) => [
    txt(`heading-${id}`, 'heading'),
    txt(`body-${id}`, 'body', 'word '.repeat(40)),
  ])
  const t = site(
    page('home', 'home', [
      group(
        'three-pairs',
        pairs.map((children, i) => group(`pair-${i}`, children)),
      ),
      group('item-pairs', [
        ...pairs[0],
        ...pairs.slice(1).map((children, i) => item(`item-${i}`, children)),
      ]),
      group('unpaired', [pairs[0][0], pairs[1][0], pairs[2][0], pairs[0][1]]),
      group('collection-present', [...pairs.flat(), collection([])]),
    ]),
  )
  assert.deepEqual(
    label(t).pages[0].elements.map(({ section }) => section),
    ['features', 'intro', 'features', 'features'],
  )
  assert.deepEqual(
    inferSections(t).ambiguousBands.map(({ b }) => b),
    ['item-pairs', 'unpaired', 'collection-present'],
  )
})

test('one heading and sixty words is a confident intro with at most one picture and no collection or CTA', () => {
  const heading = txt('heading', 'heading')
  const body = (count) => txt('copy', 'body', 'word '.repeat(count))
  const intro = [heading, body(60)]
  const t = site(
    page('home', 'home', [
      group('short', [heading, body(59)]),
      group('no-picture', intro),
      group('one-picture', [...intro, picture('a')]),
      group('two-pictures', [...intro, picture('a'), picture('b')]),
      group('with-cta', [...intro, txt('cta', 'cta')]),
      group('with-collection', [...intro, collection([])]),
      group('long', [heading, txt('second', 'heading'), body(120)]),
    ]),
  )
  assert.deepEqual(
    label(t).pages[0].elements.map(({ section }) => section),
    ['features', 'intro', 'intro', 'features', 'cta', 'features', 'intro'],
  )
  assert.deepEqual(
    inferSections(t).ambiguousBands.map(({ b, conf }) => [b, conf]),
    [
      ['short', 0.6],
      ['two-pictures', 0.6],
      ['with-collection', 0.6],
      ['long', 0.7],
    ],
  )
})

test('a dry run reports distinct pages with an ambiguous band or page role without changing templates', () => {
  const heading = (id) => group(id, [txt(`${id}-heading`, 'heading')])
  const hero = section('top', 'hero', [txt('headline', 'title')])
  const named = (id, ...pages) => ({ ...site(...pages), id })
  const fixtures = [
    // a kept band; an ambiguous band; an ambiguous band on a page of unknown role
    named(
      'website-one',
      page('home', 'home', [hero, heading('copy')]),
      page('mystery', 'other', [heading('copy-2')]),
    ),
    named('website-two', page('home', 'home', [heading('copy')])),
    named('website-three', page('mystery', 'other', [hero])),
  ]
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-infer-sections-in-'))
  const report = mkdtempSync(join(tmpdir(), 'gladoffice-infer-sections-'))
  try {
    for (const t of fixtures) writeFileSync(join(dir, `${t.id}.json`), JSON.stringify(t, null, 1))
    const files = readdirSync(dir).sort()
    const sources = () => files.map((file) => readFileSync(join(dir, file), 'utf8'))
    const before = sources()
    const cli = fileURLToPath(new URL('./infer-sections.mjs', import.meta.url))
    const output = execFileSync(process.execPath, [cli, '--dir', dir, '--report', report], {
      encoding: 'utf8',
    })
    const summary = JSON.parse(output)
    assert.equal(summary.websiteTemplates, 3)
    assert.equal(summary.bandsKept, 2)
    assert.deepEqual(Object.keys(summary.bandsNewlyKinded), SECTION_KINDS)
    const pairs = (name) =>
      readFileSync(join(report, `ambiguous-${name}.jsonl`), 'utf8')
        .trim()
        .split('\n')
        .map((line) => {
          const { t, p } = JSON.parse(line)
          return `${t}\t${p}`
        })
    const bands = pairs('bands')
    const pages = pairs('pages')
    assert.deepEqual(bands, ['website-one\thome', 'website-one\tmystery', 'website-two\thome'])
    assert.deepEqual(pages, ['website-one\tmystery', 'website-three\tmystery'])
    const expected = [...new Set([...bands, ...pages])]
    const listed = readFileSync(join(report, 'ambiguous-pages-for-ai.txt'), 'utf8')
    assert.deepEqual(listed.trimEnd().split('\n').sort(), expected.sort())
    assert.equal(summary.pagesForAi, expected.length)
    assert.equal(
      JSON.parse(readFileSync(join(report, 'summary.json'), 'utf8')).pagesForAi,
      expected.length,
    )
    assert.deepEqual(sources(), before)
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(report, { recursive: true, force: true })
  }
})
