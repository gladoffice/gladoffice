// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { sourceHash } from '../scripts/translation-sources.mjs'
import {
  appendPages,
  baseProblems,
  checksumProblems,
  pagesWithStoredChrome,
  translationJob,
} from './import-pages-core.mjs'
import { importPages } from './import-pages.mjs'

const text = (id, value, role) => ({
  id,
  type: 'text',
  text: value,
  ...(role ? { role } : {}),
  fontFamily: 'Inter',
  fontSize: 16,
  x: 0,
  y: 0,
  width: 200,
  height: 24,
})
const picture = (id, alt) => ({
  id,
  type: 'image',
  role: 'picture',
  src: 'asset:boat.webp',
  x: 0,
  y: 0,
  width: 100,
  height: 80,
  ...(alt ? { alt } : {}),
})
const band = (id, section, children, attrs = {}) => ({
  id,
  type: 'group',
  role: 'section',
  section,
  children,
  ...attrs,
})
const link = (active) => ({
  ...text('link', 'Home'),
  navState: { style: 'underline', ...(active ? { active } : {}) },
})
/** the template as Dot was sent it: no labels on the small print, no alt, the home link active */
const base = () => ({
  id: 'website-boat-g1',
  category: 'website',
  name: 'Boat club',
  palette: ['#ffffff', '#111111'],
  pages: [
    {
      id: 'home',
      role: 'home',
      elements: [
        band('top', 'nav', [text('brand', 'Boat club'), link(true)]),
        picture('hero'),
        band('foot', 'footer', [text('small', '© Boat club')], { y: 900 }),
      ],
    },
  ],
})
/** the same since then: the small print and the hero picture labelled */
const stored = () => {
  const t = base()
  const home = t.pages[0].elements
  home[1].alt = 'A boat.'
  home[2].children[0].role = 'legal'
  return t
}
const added = () => [
  {
    id: 'article',
    role: 'article',
    post: {
      date: '2026-03-12',
      author: 'Ann Lee',
      category: 'Races',
      tags: ['Spring'],
      excerpt: 'A fast start.',
    },
    elements: [
      band('top', 'nav', [text('brand', 'Boat club'), link(false)]),
      band('main', 'article', [
        text('title', 'The spring regatta', 'title'),
        picture('lead', 'Two boats at the start line.'),
        text('page', '12', 'legal'),
      ]),
      band('foot', 'footer', [text('small', '© Boat club')], { y: 500 }),
    ],
  },
  {
    id: 'archive',
    role: 'archive',
    elements: [
      band('top', 'nav', [text('brand', 'Boat club'), link(false)]),
      band('list', 'posts', [
        text('index-title', 'Journal', 'title'),
        picture('card', 'A boat on the water.'),
      ]),
      band('foot', 'footer', [text('small', '© Boat club')], { y: 500 }),
    ],
  },
]
const delivered = () => {
  const t = base()
  t.pages.push(...added())
  return t
}
const json = (value) => JSON.stringify(value, null, 2) + '\n'

describe('baseProblems', () => {
  it('accepts the base plus two pages', () => {
    expect(baseProblems(base(), delivered())).toEqual([])
  })

  it('refuses another field, a changed original page, a wrong page count or roles', () => {
    expect(baseProblems(base(), { ...delivered(), name: 'Other' })).toEqual(['field name differs'])
    const palette = { ...delivered(), palette: ['#ffffff', '#111111', '#222222'] }
    expect(baseProblems(base(), palette)).toEqual(['field palette differs'])
    const edited = delivered()
    edited.pages[0].elements[0].children[0].text = 'Boats'
    expect(baseProblems(base(), edited)).toEqual(['an original page differs'])
    const one = delivered()
    one.pages.pop()
    expect(baseProblems(base(), one)).toEqual(['2 pages, expected 3'])
    const roles = delivered()
    roles.pages[2].role = 'blog'
    expect(baseProblems(base(), roles)[0]).toMatch(/new page roles/)
  })
})

describe('pagesWithStoredChrome', () => {
  it('gives the new pages the stored home page’s header and footer, no link active', () => {
    const { pages, problems } = pagesWithStoredChrome(base(), stored(), delivered())
    expect(problems).toEqual([])
    for (const page of pages) {
      expect(page.elements[0]).toEqual({
        ...stored().pages[0].elements[0],
        children: [text('brand', 'Boat club'), link(false)],
      })
      expect(page.elements.at(-1).children[0].role).toBe('legal')
      // where the page puts the footer, not where the home page does
      expect(page.elements.at(-1).y).toBe(500)
    }
    // the pages' own bands stay
    expect(pages[0].elements[1]).toEqual(added()[0].elements[1])
  })

  it('refuses a header that is not the base home page’s', () => {
    const wrong = delivered()
    wrong.pages[1].elements[0].children[0].text = 'Another club'
    const { problems } = pagesWithStoredChrome(base(), stored(), wrong)
    expect(problems).toEqual(["article: its nav band top is not the home page's"])
  })

  describe('a header lifted out of the first band', () => {
    const ground = { id: 'ground', type: 'shape', x: 0, y: 0, width: 1440, height: 60 }
    /** the home page's first band is a hero with the nav inside it */
    const nestedBase = () => {
      const t = base()
      const [top, , foot] = t.pages[0].elements
      t.pages[0].elements = [band('hero', 'hero', [top, text('big', 'Welcome', 'title')]), foot]
      return t
    }
    const nestedStored = () => {
      const t = nestedBase()
      t.pages[0].elements[0].children[0].children[0].role = 'brand'
      return t
    }
    /** the pages carry the nav as a band of their own, with a ground added */
    const liftedDelivered = (change = (nav) => nav) => {
      const t = nestedBase()
      for (const page of added()) {
        const nav = band('top', 'nav', [{ ...ground }, text('brand', 'Boat club'), link(false)], {
          y: 0,
          height: 60,
          layout: { width: 'fill' },
        })
        t.pages.push({ ...page, elements: [change(nav), ...page.elements.slice(1)] })
      }
      return t
    }

    it('takes the home page’s content, keeps the lifted band’s own box and ground', () => {
      const { pages, problems } = pagesWithStoredChrome(
        nestedBase(),
        nestedStored(),
        liftedDelivered(),
      )
      expect(problems).toEqual([])
      const nav = pages[0].elements[0]
      expect(nav).toMatchObject({
        id: 'top',
        section: 'nav',
        height: 60,
        layout: { width: 'fill' },
      })
      expect(nav.children.map((k) => k.id)).toEqual(['ground', 'brand', 'link'])
      // the stored label, no link active
      expect(nav.children[1].role).toBe('brand')
      expect(nav.children[2].navState.active).toBeUndefined()
    })

    it('refuses a lifted band that changes the content or adds more than a ground', () => {
      const changed = liftedDelivered((nav) => {
        nav.children[1].text = 'Another club'
        return nav
      })
      expect(pagesWithStoredChrome(nestedBase(), nestedStored(), changed).problems[0]).toMatch(
        /does not hold the home page's content/,
      )
      const tooMuch = liftedDelivered((nav) => {
        nav.children.push(text('extra', 'Join us'))
        return nav
      })
      expect(pagesWithStoredChrome(nestedBase(), nestedStored(), tooMuch).problems[0]).toMatch(
        /adds more than a ground/,
      )
    })
  })
})

describe('appendPages', () => {
  it('puts the pages after the last page and changes no other byte', () => {
    const before = json(stored())
    const out = appendPages(before, added())
    expect(JSON.parse(out).pages.map((p) => p.id)).toEqual(['home', 'article', 'archive'])
    expect(JSON.parse(out).pages.slice(1)).toEqual(added())
    const tail = before.slice(before.lastIndexOf('\n  ]'))
    expect(out.endsWith(tail)).toBe(true)
    expect(out.startsWith(before.slice(0, before.lastIndexOf('\n  ]')))).toBe(true)
  })
})

describe('translationJob', () => {
  it('makes a stale job of the delivered texts with the template’s own text as source', () => {
    const { job, missing } = translationJob(delivered(), 'fr', {
      texts: { 'article/title': 'La régate de printemps' },
    })
    expect(job).toMatchObject({ id: 'website-boat-g1', targetLang: 'fr', mode: 'stale' })
    expect(job.items).toEqual([
      { key: 'article/title', text: 'The spring regatta', translation: 'La régate de printemps' },
    ])
    // the header, the footer, the archive's title and the pictures' alt still need a translation
    expect(missing).toEqual([
      'article/brand',
      'article/link',
      'article/lead#alt',
      'article/small',
      'archive/brand',
      'archive/link',
      'archive/index-title',
      'archive/card#alt',
      'archive/small',
    ])
  })

  it('makes an item of each delivered alt, with the picture’s alt as source', () => {
    const { job } = translationJob(delivered(), 'fr', {
      alt: { 'article/lead': 'Deux bateaux sur la ligne de départ.' },
    })
    expect(job.items).toEqual([
      {
        key: 'article/lead#alt',
        text: 'Two boats at the start line.',
        translation: 'Deux bateaux sur la ligne de départ.',
      },
    ])
  })
})

describe('importing a delivery', () => {
  let dir
  let root
  let baseDir
  const put = (path, content) => {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
  const checksum = () => {
    const files = ['templates/website-boat-g1.json', 'translations/fr/website-boat-g1.json']
    const lines = files.map((f) => {
      const sum = createHash('sha256')
        .update(readFileSync(join(dir, 'delivery', f)))
        .digest('hex')
      return `${sum}  delivery/${f}`
    })
    put(join(dir, 'delivery', 'SHA256SUMS'), lines.join('\n') + '\n')
  }
  const overlay = () => ({
    texts: {
      'article/brand': 'Club nautique',
      'article/link': 'Maison',
      'article/small': '© Club nautique',
      'article/title': 'La régate de printemps',
      'archive/brand': 'Club nautique',
      'archive/link': 'Accueil',
      'archive/small': '© Club nautique',
      'archive/index-title': 'Journal',
    },
    alt: {
      'article/lead': 'Deux bateaux sur la ligne de départ.',
      'archive/card': 'A boat on the water.',
    },
    post: {
      article: {
        author: 'Ann Lee',
        category: 'Courses',
        tags: ['Printemps'],
        excerpt: 'Un départ rapide.',
      },
    },
  })
  const run = (extra = {}) => importPages({ dir, base: baseDir, root, ...extra })

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'gladoffice-import-pages-'))
    root = mkdtempSync(join(tmpdir(), 'gladoffice-import-pages-root-'))
    baseDir = mkdtempSync(join(tmpdir(), 'gladoffice-import-pages-base-'))
    put(join(baseDir, 'website-boat-g1.json'), json(base()))
    put(join(root, 'templates', 'website-boat-g1.json'), json(stored()))
    put(
      join(root, 'translations', 'fr', 'website-boat-g1.json'),
      json({
        texts: { 'home/brand': 'Club nautique', 'home/link': 'Accueil' },
        name: 'Club nautique',
        source: {
          'home/brand': sourceHash('Boat club'),
          'home/link': sourceHash('Home'),
          // kept as it is
          'home/small': sourceHash('© Boat club'),
        },
      }),
    )
    put(join(dir, 'delivery', 'templates', 'website-boat-g1.json'), json(delivered()))
    put(join(dir, 'delivery', 'translations', 'fr', 'website-boat-g1.json'), json(overlay()))
    checksum()
  })
  afterEach(() => {
    for (const path of [dir, root, baseDir]) rmSync(path, { recursive: true, force: true })
  })

  it('refuses a delivery whose file differs from its checksum', () => {
    writeFileSync(join(dir, 'delivery', 'templates', 'website-boat-g1.json'), '{}')
    expect(checksumProblems(dir)).toEqual([
      'delivery/templates/website-boat-g1.json: checksum differs',
    ])
    expect(run({ write: true }).imported).toEqual([])
  })

  it('reads the sums of a delivery that lists its files without the delivery folder in front', () => {
    const lines = ['templates/website-boat-g1.json', 'translations/fr/website-boat-g1.json'].map(
      (f) =>
        `${createHash('sha256')
          .update(readFileSync(join(dir, 'delivery', f)))
          .digest('hex')}  ${f}`,
    )
    put(join(dir, 'delivery', 'SHA256SUMS'), lines.join('\n') + '\n')
    expect(checksumProblems(dir)).toEqual([])
    writeFileSync(join(dir, 'delivery', 'templates', 'website-boat-g1.json'), '{}')
    expect(checksumProblems(dir)).toEqual(['templates/website-boat-g1.json: checksum differs'])
    put(join(dir, 'delivery', 'templates', 'website-boat-g1.json'), json(delivered()))
    rmSync(join(dir, 'delivery', 'translations'), { recursive: true })
    expect(checksumProblems(dir)).toEqual(['translations/fr/website-boat-g1.json: missing'])
  })

  it('changes nothing without --write', () => {
    const before = readFileSync(join(root, 'templates', 'website-boat-g1.json'), 'utf8')
    expect(run().imported).toEqual(['website-boat-g1'])
    expect(readFileSync(join(root, 'templates', 'website-boat-g1.json'), 'utf8')).toBe(before)
  })

  it('appends the pages and merges texts, alt texts and post fields into the translation', () => {
    const result = run({ write: true })
    expect(result.problems).toEqual({})
    expect(result.written).toBe(1)
    const template = JSON.parse(
      readFileSync(join(root, 'templates', 'website-boat-g1.json'), 'utf8'),
    )
    expect(template.pages.map((p) => p.id)).toEqual(['home', 'article', 'archive'])
    // the stored labels stay, and the new pages have them too
    expect(template.pages[0].elements[1].alt).toBe('A boat.')
    expect(template.pages[1].elements[2].children[0].role).toBe('legal')
    const fr = JSON.parse(
      readFileSync(join(root, 'translations', 'fr', 'website-boat-g1.json'), 'utf8'),
    )
    expect(fr.texts['home/brand']).toBe('Club nautique')
    expect(fr.texts['article/title']).toBe('La régate de printemps')
    // the header and footer are translated as the home page's are, whatever the delivery says
    expect(fr.texts['article/link']).toBe('Accueil')
    expect(fr.texts['article/small']).toBeUndefined()
    expect(fr.source['article/small']).toBe(sourceHash('© Boat club'))
    expect(fr.texts['article/lead#alt']).toBe('Deux bateaux sur la ligne de départ.')
    // an alt kept as it is has its hash only
    expect(fr.texts['archive/card#alt']).toBeUndefined()
    expect(fr.source['archive/card#alt']).toBe(sourceHash('A boat on the water.'))
    expect(fr.source['article/title']).toBe(sourceHash('The spring regatta'))
    expect(fr.post.article.category).toBe('Courses')
    expect(fr.name).toBe('Club nautique')
    expect(Object.keys(fr).at(-1)).toBe('source')
  })

  it('names a key of no text or picture of the new pages and imports nothing of that template', () => {
    const extra = overlay()
    extra.alt['article/nothing'] = 'A boat.'
    extra.texts['home/brand'] = 'Club'
    put(join(dir, 'delivery', 'translations', 'fr', 'website-boat-g1.json'), json(extra))
    checksum()
    const result = run({ write: true })
    expect(result.problems['website-boat-g1']).toEqual([
      'fr: home/brand is no text or picture of the new pages',
      'fr: article/nothing#alt is no text or picture of the new pages',
    ])
    expect(result.imported).toEqual([])
  })

  it('names a text with language the delivery left out and imports nothing of that template', () => {
    const missing = overlay()
    delete missing.texts['archive/index-title']
    put(join(dir, 'delivery', 'translations', 'fr', 'website-boat-g1.json'), json(missing))
    checksum()
    const result = run({ write: true })
    expect(result.problems['website-boat-g1']).toEqual([
      'fr: archive/index-title has language and no translation',
    ])
    expect(result.imported).toEqual([])
  })
})
