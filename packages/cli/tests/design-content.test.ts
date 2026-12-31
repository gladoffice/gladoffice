// SPDX-License-Identifier: Apache-2.0
// The template tools outside the app (docs/spec/ai.md, Content first and template tools).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { forEachElement } from '@gladoffice/artboard/utils/pages'
import { isSample } from '@gladoffice/artboard/utils/sample'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { loadTypedSchemas } from '../src/mcp/op-schemas'
import { TOOLS } from '../src/mcp/tools'
import { readGladFile, run, tempDir, writeGladFile } from './helpers'

const DECK_A = 'presentation-alberta-living-ornament-g7026'
const DECK_B = 'presentation-annual-report-liquid-blob-g294'
const FLYER = 'flyer-aangan-color-notebook-g5046'
const SITE = 'website-cusco-andean-weavers-cooperative-g2265'

const slides = [
  { role: 'title', title: 'Solar for every roof', subtitle: 'Seed round, 2026' },
  { title: 'Why now', bullets: ['Panel prices fell 80%', 'Installers are idle'] },
  {
    title: 'Traction',
    stats: [
      { value: '1,200', label: 'roofs' },
      { value: '$3.1M', label: 'revenue' },
    ],
  },
  { title: 'Thank you', contact: 'hello@sunroof.example' },
]

async function blankDeck(dir: string) {
  const file = join(dir, 'deck.glad')
  const r = await run([
    'design',
    'create',
    '--blank',
    '1920x1080',
    '--kind',
    'deck',
    '--out',
    file,
    '--json',
  ])
  expect(r.code, r.stdout).toBe(0)
  return file
}

async function texts(file: string): Promise<string[]> {
  const doc = (await readGladFile(file)) as {
    pages: { elements: { type: string; text?: string; children?: unknown[] }[] }[]
  }
  const out: string[] = []
  const walk = (els: { type: string; text?: string; children?: unknown[] }[]) => {
    for (const el of els) {
      if (el.type === 'text' && el.text) out.push(el.text)
      if (el.children) walk(el.children as typeof els)
    }
  }
  for (const page of doc.pages) walk(page.elements)
  return out
}

describe('design template tools', () => {
  it('design search lists templates with their page roles', async () => {
    const r = await run(['design', 'search', 'annual report', '--kind', 'deck', '--json'])
    expect(r.code, r.stdout).toBe(0)
    const { hits } = r.json().detail
    expect(hits.length).toBeGreaterThan(0)
    for (const hit of hits) expect(hit.category).toBe('presentation')
    expect(hits[0].pageRoles[0]).toBe('title')
    // and how many entries each page is made for
    expect(hits[0].pageEntries).toHaveLength(hits[0].pageRoles.length)
    const counts = hits.flatMap((h: { pageEntries?: object[] }) => h.pageEntries ?? [])
    expect(counts.some((c: object | null) => c && Object.values(c).some((n) => n > 1))).toBe(true)
    // a query in another language finds the same kind of templates
    const zh = await run(['design', 'search', '年度报告', '--category', 'presentation', '--json'])
    expect(zh.json().detail.hits.length).toBeGreaterThan(0)
    const none = await run(['design', 'search', '--json'])
    expect(none.json().code).toBe('missing_argument')
  })

  // showcase 06 (2026-11-05): a SaaS landing page written into a four-page site template
  it('a landing-page search steers to one blank page instead of a multi-page site template', async () => {
    const r = await run(['design', 'search', 'SaaS landing page', '--kind', 'site', '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.hint).toMatch(/one page.*--blank/)
    const plain = await run(['design', 'search', 'SaaS website', '--kind', 'site', '--json'])
    expect(plain.json().detail.hint).not.toMatch(/one page/)
  })

  it('design write fills a template with content by role', async () => {
    const dir = tempDir()
    const file = await blankDeck(dir)
    const content = join(dir, 'content.json')
    writeFileSync(content, JSON.stringify({ pages: slides }))
    // a blank deck has no design of its own
    const missing = await run(['design', 'write', file, '--content', content, '--json'])
    expect(missing.code).toBe(1)
    expect(missing.json().message).toMatch(/--template/)

    const r = await run([
      'design',
      'write',
      file,
      '--content',
      content,
      '--template',
      DECK_A,
      '--json',
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({
      template: DECK_A,
      // the template's stats slide has one stat: the second gets a slide of its own
      slides: 5,
      split: 1,
      moved: 0,
      roles: ['title', 'content', 'stats', 'closing'],
    })
    const written = await texts(file)
    for (const t of ['Solar for every roof', 'Why now', '1,200', 'roofs', 'hello@sunroof.example'])
      expect(written).toContain(t)
    const check = (await run(['design', 'check', file, '--json'])).json().detail
    expect(check.counts.error).toBe(0)

    // another template is refused: its layout would sit under the first one's pictures
    const again = await run(['design', 'apply-template', file, '--template', DECK_B, '--json'])
    expect(again.code, again.stdout).toBe(1)
    expect(again.json().message).toMatch(/recolorDesign/)
    expect(again.json().message).toMatch(/design write/)
    for (const t of ['Solar for every roof', 'Why now', '$3.1M'])
      expect([...(await texts(file)), ...(await notes(file))].join('\n')).toContain(t)
  })

  // docs/spec/template-semantics.md, Samples: the editor then takes them for the template's
  it('design create marks what comes in with the template, its embedded pictures too', async () => {
    const file = join(tempDir(), 'flyer.glad')
    const made = await run(['design', 'create', '--template', FLYER, '--out', file, '--json'])
    expect(made.code, made.stdout).toBe(0)
    const doc = (await readGladFile(file)) as unknown as ArtboardDocument
    const types = new Set<string>()
    for (const page of doc.pages) {
      expect(isSample(page)).toBe(true)
      forEachElement(page, (el) => {
        types.add(el.type)
        expect(isSample(el), `${el.type} ${el.id}`).toBe(true)
      })
    }
    expect([...types]).toEqual(expect.arrayContaining(['image', 'text']))
  })

  it('apply-template refuses to restyle a design with content and points to recolorDesign', async () => {
    const dir = tempDir()
    const file = join(dir, 'flyer.glad')
    expect(
      (await run(['design', 'create', '--blank', '794x1123', '--out', file, '--json'])).code,
    ).toBe(0)
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        {
          op: 'addElement',
          page: 0,
          element: { type: 'text', text: 'Bake sale', fontSize: 60, y: 80 },
        },
        {
          op: 'addElement',
          page: 0,
          element: {
            type: 'text',
            text: 'Cakes, bread and scones at the school hall, for the new roof.',
            y: 600,
          },
        },
      ]),
    )
    expect((await run(['design', 'apply', file, '--ops', ops, '--json'])).code).toBe(0)
    // design items chosen for the old design (docs/spec/ai.md, design_apply_template)
    const withItems = (await readGladFile(file)) as Record<string, unknown>
    await writeGladFile(file, { ...withItems, design: { items: { colour: 'ocean' }, version: 1 } })
    // a template of another kind and one of its own kind alike: the file is left as it was
    for (const template of [DECK_A, FLYER]) {
      const refused = await run([
        'design',
        'apply-template',
        file,
        '--template',
        template,
        '--json',
      ])
      expect(refused.code).toBe(1)
      expect(refused.json().message).toMatch(/recolorDesign/)
      expect(refused.json().message).toMatch(/--sample-content/)
    }
    expect(((await readGladFile(file)) as Record<string, unknown>).design).toBeDefined()
    expect(await texts(file)).toEqual(
      expect.arrayContaining([
        'Bake sale',
        'Cakes, bread and scones at the school hall, for the new roof.',
      ]),
    )
    const taken = await run([
      'design',
      'apply-template',
      file,
      '--template',
      DECK_A,
      '--sample-content',
      '--json',
    ])
    expect(taken.code, taken.stdout).toBe(0)
    expect(taken.json().detail).toMatchObject({ keptContent: false })
    expect(await texts(file)).not.toContain('Bake sale')
  })

  // docs/spec/agent-editors.md, One template page
  it('apply-template --template-page adds one page of a template, or lays a page out with --layout', async () => {
    const dir = tempDir()
    const file = await blankDeck(dir)
    const pagesOf = async () => ((await readGladFile(file)) as { pages: unknown[] }).pages.length
    // the blank deck's empty slide is replaced
    const first = await run([
      'design',
      'apply-template',
      file,
      '--template',
      DECK_A,
      '--template-page',
      '1',
      '--json',
    ])
    expect(first.code, first.stdout).toBe(0)
    expect(first.json().detail).toMatchObject({ added: 'replaced', page: 0 })
    expect(await pagesOf()).toBe(1)
    // then after the last page
    const second = await run([
      'design',
      'apply-template',
      file,
      '--template',
      DECK_A,
      '--template-page',
      '2',
      '--json',
    ])
    expect(second.json().detail).toMatchObject({ added: 'after', page: 1 })
    expect(await pagesOf()).toBe(2)
    const own = await texts(file)
    // --layout names the page it lays out
    const missing = await run([
      'design',
      'apply-template',
      file,
      '--template',
      DECK_B,
      '--template-page',
      '1',
      '--layout',
      '--json',
    ])
    expect(missing.code).toBe(1)
    expect(missing.json().message).toMatch(/--page/)
    // --page alone never falls back to the whole template
    const partial = await run([
      'design',
      'apply-template',
      file,
      '--template',
      DECK_B,
      '--page',
      '0',
      '--json',
    ])
    expect(partial.code).toBe(1)
    expect(partial.json().message).toMatch(/--template-page/)
    expect(await texts(file)).toEqual(own)
    // --layout without --template-page takes the page that fits the content best
    const best = await run([
      'design',
      'apply-template',
      file,
      '--template',
      DECK_B,
      '--page',
      '0',
      '--layout',
      '--dry-run',
      '--json',
    ])
    expect(best.code, best.stdout).toBe(0)
    expect(best.json().detail).toMatchObject({ layout: true, page: 0, added: 0 })
    expect(best.json().detail.templatePage).toBeGreaterThan(0)
    // a bare --template-page (or --page) is an error, never the whole template
    for (const bare of [['--template-page'], ['--template-page', '1', '--page']]) {
      const valueless = await run([
        'design',
        'apply-template',
        file,
        '--template',
        DECK_B,
        ...bare,
        '--dry-run',
        '--json',
      ])
      expect(valueless.code).toBe(1)
      expect(valueless.json().message).toMatch(/needs a value/)
    }
    expect(await texts(file)).toEqual(own)
    // the user's own title on the first page, beside the template's sample words
    const edited = (await readGladFile(file)) as {
      pages: { elements: { role?: string; text?: string }[] }[]
    }
    edited.pages[0]!.elements.find((e) => e.role === 'title')!.text = 'Solar for every roof'
    await writeGladFile(file, edited)
    const laid = await run([
      'design',
      'apply-template',
      file,
      '--template',
      DECK_B,
      '--template-page',
      '1',
      '--page',
      '0',
      '--layout',
      '--json',
    ])
    expect(laid.code, laid.stdout).toBe(0)
    expect(laid.json().detail).toMatchObject({ layout: true, page: 0 })
    expect(await pagesOf()).toBe(2)
    // the user's words stay, the samples go with their template
    const now = await texts(file)
    expect(now.filter((t) => t === 'Solar for every roof')).toHaveLength(1)
    expect(now).not.toContain('Atelier Alberta')
    expect(await pagesOf()).toBe(2)
    // a page the template has not
    const wrong = await run([
      'design',
      'apply-template',
      file,
      '--template',
      DECK_A,
      '--template-page',
      '999',
      '--json',
    ])
    expect(wrong.code).toBe(1)
    expect(wrong.json().message).toMatch(/the template has pages 1 to/)
  })

  it('design write reports partial, with the check errors, when the written file does not validate', async () => {
    // a template whose unused slots leave empty groups (docs/spec/ai.md, Outside agents)
    const dir = tempDir()
    const file = join(dir, 'tea.glad')
    await run(['design', 'create', '--blank', '1440x900', '--kind', 'site', '--out', file])
    const content = join(dir, 'content.json')
    writeFileSync(
      content,
      JSON.stringify([
        {
          role: 'home',
          brand: 'Tea',
          nav: ['Home', 'Menu', 'Shops', 'Contact'],
          eyebrow: 'Taipei',
          title: 'Slow tea',
          cta: 'Menu',
        },
        {
          role: 'services',
          title: 'Today',
          items: [
            { heading: 'Oolong', body: 'Roasted', price: '48' },
            { heading: 'Black', body: 'Malty', price: '52' },
            { heading: 'White', body: 'Light', price: '68' },
          ],
        },
        { role: 'contact', title: 'Visit', body: 'Daily 10-21', contact: 'hi@tea.example' },
      ]),
    )
    const r = await run([
      'design',
      'write',
      file,
      '--content',
      content,
      '--template',
      'website-fujian-tea-garden-table-g8142',
      '--json',
    ])
    expect(r.code, r.stdout).toBe(0)
    const j = r.json()
    expect(j.summary).toMatch(/^wrote \d+ page\(s\) to tea\.glad/)
    expect(j.summary).not.toContain('undefined')
    const errors = j.detail.check.errors as number
    if (errors > 0) {
      expect(j.status).toBe('partial')
      expect(j.summary).toContain(`${errors} check error(s)`)
      expect(j.detail.check.issues.length).toBeGreaterThan(0)
    } else expect(j.status).toBe(j.detail.unplaced ? 'partial' : 'ok')
  })

  it('design write reports partial when content found no slot', async () => {
    // the text left out is in detail.unplaced: the result is not ok (docs/spec/ai.md, Outside agents)
    const dir = tempDir()
    const file = join(dir, 'tea.glad')
    await run(['design', 'create', '--blank', '1440x900', '--kind', 'site', '--out', file])
    const content = join(dir, 'content.json')
    const nav = Array.from({ length: 30 }, (_, i) => `Link ${i + 1}`)
    const items = Array.from({ length: 30 }, (_, i) => ({
      heading: `Tea ${i + 1}`,
      body: 'Roasted',
      price: `${i}`,
    }))
    writeFileSync(
      content,
      JSON.stringify([
        {
          role: 'home',
          brand: 'Tea',
          nav,
          eyebrow: 'Taipei',
          title: 'Slow tea',
          subtitle: 'Daily',
          cta: 'Menu',
        },
        { role: 'services', brand: 'Tea', nav, title: 'Today', items },
        {
          role: 'contact',
          brand: 'Tea',
          nav,
          title: 'Visit',
          body: 'Daily 10-21',
          contact: 'hi@tea.example',
          cta: 'Book',
        },
      ]),
    )
    const template = 'website-quiet-kettle-seasonal-table-g30061'
    const r = await run([
      'design',
      'write',
      file,
      '--content',
      content,
      '--template',
      template,
      '--json',
    ])
    expect(r.code, r.stdout).toBe(0)
    const j = r.json()
    const left = (j.detail.unplaced as { texts: string[] }[]).flatMap((u) => u.texts).length
    expect(left).toBeGreaterThan(0)
    expect(j.status).toBe('partial')
    expect(j.summary).toContain(`${left} text(s) found no slot`)
  })

  it('design write lays a website out with a website template', async () => {
    const dir = tempDir()
    const file = join(dir, 'site.glad')
    const created = await run([
      'design',
      'create',
      '--blank',
      '1440x900',
      '--kind',
      'site',
      '--out',
      file,
      '--json',
    ])
    expect(created.code, created.stdout).toBe(0)
    const content = join(dir, 'content.json')
    writeFileSync(
      content,
      JSON.stringify({
        pages: [
          {
            brand: 'Andes Loom',
            title: 'Hand-woven in Cusco',
            subtitle: 'A cooperative of forty weavers',
            cta: 'See the cloth',
          },
          {
            title: 'Prices',
            items: [
              { heading: 'Scarf', price: '$40', body: 'Alpaca, natural dyes' },
              { heading: 'Blanket', price: '$180', body: 'Two months on the loom' },
            ],
          },
          { title: 'Visit the workshop', body: 'Open on weekdays.', contact: 'hola@loom.example' },
        ],
      }),
    )
    const r = await run([
      'design',
      'write',
      file,
      '--content',
      content,
      '--template',
      SITE,
      '--json',
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({
      template: SITE,
      roles: ['home', 'services', 'contact'],
    })
    const doc = (await readGladFile(file)) as { kind: string; pages: unknown[] }
    expect(doc.kind).toBe('site')
    const written = [...(await texts(file)), ...(await notes(file))].join('\n')
    for (const t of ['Hand-woven in Cusco', 'Scarf', '$180', 'hola@loom.example'])
      expect(written).toContain(t)
    // a presentation template is not a website template
    const deck = await run(['design', 'write', file, '--content', content, '--template', DECK_A])
    expect(deck.code).toBe(1)
  })

  it('the template tools are MCP tools with typed content', async () => {
    const names = TOOLS.map((t) => t.name)
    expect(names).toEqual(
      expect.arrayContaining(['design_templates', 'design_apply_template', 'design_write']),
    )
    const typed = await loadTypedSchemas()
    expect(typed['content-pages']).toMatchObject({ type: 'array' })
  })
})

async function notes(file: string): Promise<string[]> {
  const doc = (await readGladFile(file)) as { pages: { notes?: string }[] }
  return doc.pages.flatMap((p) => (p.notes ? [p.notes] : []))
}
