// SPDX-License-Identifier: MIT
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readFamilies, readTemplate, TEMPLATES_ROOT } from '../scripts/build-translations.mjs'
import { prepareAltTexts } from './alt-texts-core.mjs'
import { runAltTexts } from './alt-texts.mjs'

const picture = (id, attrs = {}) => ({
  id,
  type: 'image',
  role: 'picture',
  src: 'asset:boat.webp',
  x: 20,
  y: 100,
  width: 120,
  height: 100,
  ...attrs,
})
const copy = (id, role, text, y, x = 20) => ({
  id,
  type: 'text',
  role,
  text,
  x,
  y,
  width: 120,
  height: 24,
})
const site = (id, elements, attrs = {}) => ({
  id,
  category: 'website-portfolio',
  pages: [
    { id: 'home', name: 'Home', elements },
    { id: 'work', name: 'Selected work', elements: [] },
  ],
  ...attrs,
})
const manifest = { 'boat.webp': { prompt: 'Two people rowing a wooden boat' }, 'dock.webp': {} }
const jsonl = (path) =>
  readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)

describe('alt-text labelling CLI', () => {
  let root
  const templatePath = (id) => join(root, 'templates', `${id}.json`)

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'gladoffice-alt-texts-'))
    mkdirSync(join(root, 'templates'))
    mkdirSync(join(root, 'assets'))
    writeFileSync(join(root, 'assets', 'manifest.json'), JSON.stringify({ assets: manifest }))
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('prepare lists only website pictures without alt and splits prompt and no-prompt rows', () => {
    const heading =
      'The old harbour and the small boats that regularly return there from nearby ports'
    const elements = [
      {
        id: 'band',
        type: 'group',
        role: 'section',
        x: 0,
        y: 300,
        children: [
          copy('title', 'title', 'The harbour', 10),
          copy('heading', 'heading', heading, 60),
          {
            id: 'card',
            type: 'group',
            x: 0,
            y: 50,
            link: { page: 'work' },
            children: [picture('boat', { y: 50 }), copy('blank', 'label', ' ', 55)],
          },
          copy('caption', 'caption', 'The rowing club', 208),
          picture('dock', { x: 400, src: 'asset:dock.webp', alt: '' }),
          picture('done', { alt: 'A fishing boat' }),
          picture('logo', { role: 'logo' }),
          picture('decor', { role: undefined, deco: 'ornament' }),
          picture('no-role', { role: undefined }),
        ],
      },
      {
        id: 'aside',
        type: 'group',
        role: 'section',
        x: 0,
        y: 385,
        children: [
          copy('wrong-heading', 'heading', 'Another band', 0),
          copy('wrong-caption', 'caption', 'A different caption', 115),
        ],
      },
    ]
    const templates = [
      site('harbour', elements),
      site(
        'named',
        [
          {
            id: 'card',
            type: 'group',
            x: 0,
            y: 0,
            link: { page: 'work' },
            children: [picture('named'), copy('label', 'label', 'Voir les créations', 0)],
          },
          picture('direct', { link: { page: 'work' } }),
          picture('absent', { src: 'asset:unknown.webp' }),
        ],
        { lang: 'fr-CA' },
      ),
      site('poster', [picture('ignored')], { category: 'poster' }),
    ]
    for (const t of templates) writeFileSync(templatePath(t.id), JSON.stringify(t))

    const out = join(root, 'shards')
    runAltTexts(['prepare', '--out', out, '--size', '2'], root)
    expect(readdirSync(out).sort()).toEqual(['alt-00', 'alt-01', 'no-prompt.jsonl'])
    expect(jsonl(join(out, 'alt-00', 'input.jsonl'))).toEqual([
      {
        t: 'harbour',
        p: 'home',
        e: 'boat',
        lang: 'en',
        prompt: manifest['boat.webp'].prompt,
        heading: heading.slice(0, 80),
        caption: 'The rowing club',
        link: 'Selected work',
      },
      {
        t: 'named',
        p: 'home',
        e: 'named',
        lang: 'fr',
        prompt: manifest['boat.webp'].prompt,
        heading: null,
        caption: null,
        link: null,
      },
    ])
    expect(jsonl(join(out, 'alt-01', 'input.jsonl'))).toMatchObject([
      { t: 'named', e: 'direct', link: 'Selected work' },
    ])
    expect(jsonl(join(out, 'no-prompt.jsonl'))).toMatchObject([
      { t: 'harbour', e: 'dock', prompt: null, caption: null },
      { t: 'named', e: 'absent', prompt: null },
    ])
    const prompt = readFileSync(join(out, 'alt-00', 'prompt.md'), 'utf8')
    expect(prompt).toContain('125 characters')
    expect(prompt).toContain('output.jsonl')
    expect(prompt).toContain('exactly once')
  })

  it('apply refuses an unknown element and writes nothing', () => {
    const first = JSON.stringify(site('first', [picture('boat')]))
    const second = JSON.stringify(site('second', [picture('dock')]))
    writeFileSync(templatePath('first'), first)
    writeFileSync(templatePath('second'), second)
    const firstLabels = join(root, 'first.jsonl')
    const secondLabels = join(root, 'second.jsonl')
    writeFileSync(firstLabels, JSON.stringify({ t: 'first', p: 'home', e: 'boat', alt: 'Rowers' }))
    writeFileSync(
      secondLabels,
      JSON.stringify({ t: 'second', p: 'home', e: 'absent', alt: 'A dock' }),
    )
    expect(() => runAltTexts(['apply', firstLabels, secondLabels], root)).toThrow(
      /unknown element "absent"/,
    )
    expect(readFileSync(templatePath('first'), 'utf8')).toBe(first)
    expect(readFileSync(templatePath('second'), 'utf8')).toBe(second)
  })

  it.each([
    ['an unknown template', { t: 'unknown' }, /unknown template/],
    ['an unknown page', { p: 'unknown' }, /unknown page/],
    ['a logo', { e: 'logo' }, /image with role "picture"/],
    ['a blank alt', { alt: ' ' }, /non-empty alt text/],
    ['a non-string alt', { alt: 123 }, /non-empty alt text/],
    ['an alt over 125 characters', { alt: 'a'.repeat(126) }, /at most 125 characters/],
    ['a repeated picture', {}, /repeated alt text/],
  ])('apply rejects %s before writing any labels', (_description, patch, error) => {
    const before = JSON.stringify(
      site('harbour', [picture('boat'), picture('logo', { role: 'logo' })]),
    )
    writeFileSync(templatePath('harbour'), before)
    const label = { t: 'harbour', p: 'home', e: 'boat', alt: 'A boat' }
    const labels = join(root, 'labels.jsonl')
    writeFileSync(
      labels,
      [label, { ...label, ...patch }].map((row) => JSON.stringify(row)).join('\n'),
    )
    expect(() => runAltTexts(['apply', labels], root)).toThrow(error)
    expect(readFileSync(templatePath('harbour'), 'utf8')).toBe(before)
  })

  it('apply writes alt keeping every other byte and a second apply changes nothing', () => {
    const before = [
      '{ "id": "harbour", "category": "website-portfolio", "pages": [',
      ' { "id": "home", "elements": [',
      '  { "id": "group", "type": "group", "children": [',
      '   {"id":"boat","type":"image","role":"picture","src":"asset:boat.webp","x":1.00},',
      '   {"id":"dock","type":"image","role":"picture",  "alt" : "", "src":"asset:dock.webp"}',
      '  ] }, {"id":"elsewhere","type":"text","text":"\\u00e9"}',
      ' ] }',
      '] }',
      '',
    ].join('\r\n')
    const out = templatePath('harbour')
    writeFileSync(out, before)
    const labels = join(root, 'labels.jsonl')
    writeFileSync(
      labels,
      [
        { t: 'harbour', p: 'home', e: 'boat', alt: 'Two rowers' },
        { t: 'harbour', p: 'home', e: 'dock', alt: 'Wooden dock' },
      ]
        .map((row) => JSON.stringify(row))
        .join('\n'),
    )
    const expected = before
      .replace('"x":1.00}', '"x":1.00,"alt": "Two rowers"}')
      .replace('"alt" : ""', '"alt" : "Wooden dock"')
    expect(runAltTexts(['apply', labels], root)).toMatchObject({ changed: 1 })
    expect(readFileSync(out, 'utf8')).toBe(expected)
    expect(runAltTexts(['apply', labels], root)).toMatchObject({ changed: 0 })
    expect(readFileSync(out, 'utf8')).toBe(expected)
  })
})

it('prepare finds each eligible picture once across 10 real website templates', () => {
  const ids = readdirSync(join(TEMPLATES_ROOT, 'templates'))
    .filter((name) => name.startsWith('website-') && name.endsWith('.json'))
    .sort()
    .slice(0, 10)
    .map((name) => name.slice(0, -5))
  expect(ids).toHaveLength(10)
  const templates = ids.map((id) => readTemplate(id))
  const assets = JSON.parse(
    readFileSync(join(TEMPLATES_ROOT, 'assets', 'manifest.json'), 'utf8'),
  ).assets
  const { shards, noPrompt } = prepareAltTexts(templates, {
    manifest: assets,
    families: readFamilies(),
    size: 10,
  })
  const rows = [...shards.flat(), ...noPrompt]
  const keys = new Set(rows.map(({ t, p, e }) => JSON.stringify([t, p, e])))
  expect(rows.length).toBeGreaterThan(0)
  expect(keys.size).toBe(rows.length)
  for (const t of templates) {
    for (const p of t.pages) {
      const remaining = [...p.elements]
      while (remaining.length) {
        const e = remaining.pop()
        if (e.type === 'group') remaining.push(...e.children)
        if (e.type === 'image' && e.role === 'picture' && !e.deco && !e.alt?.trim())
          expect(keys.has(JSON.stringify([t.id, p.id, e.id]))).toBe(true)
      }
    }
  }
  expect(shards.flat().every(({ prompt }) => typeof prompt === 'string' && prompt.trim())).toBe(
    true,
  )
  expect(noPrompt.every(({ prompt }) => prompt === null)).toBe(true)
  expect(
    rows.every(({ heading, lang }) => (heading?.length ?? 0) <= 80 && /^[a-z]{2,3}$/.test(lang)),
  ).toBe(true)
  expect(rows.find(({ t }) => t === 'website-a-book-to-find-your-way-g10442')?.lang).toBe('zh')
})
