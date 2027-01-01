// SPDX-License-Identifier: Apache-2.0
// `design write` as the Alpha trial of 2026-12-11 used it (docs/spec/ai.md, Writing it
// out): a bakery's menu in a website template, the result's honesty and the format.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { WRITE_CONTENT_INPUT } from '@gladoffice/artboard/agent/content'
import { designCommand } from '../src/commands/design'
import { readGladFile, run, tempDir } from './helpers'

type El = { type: string; text?: string; children?: El[] }

const menu = {
  topic: 'Morrow Street Bakery',
  pages: [
    {
      role: 'home',
      brand: 'Morrow Street Bakery',
      nav: ['Home', 'Menu', 'Contact'],
      title: 'Slow bread, baked at dawn',
      cta: 'See the menu',
    },
    {
      role: 'services',
      title: 'Menu',
      items: [
        { heading: 'Country sourdough', body: '48-hour ferment, crackling crust.', price: '£5.50' },
        { heading: 'Dark rye', body: 'Seeded, dense, keeps a week.', price: '£6.00' },
        { heading: 'Cardamom bun', body: 'Swedish style, Saturday only.', price: '£3.20' },
      ],
    },
    {
      role: 'contact',
      title: 'Order or visit',
      body: '12 Morrow Street, Leeds.',
      contact: 'hello@morrowstreet.example',
    },
  ],
}

async function site(
  dir: string,
  content: unknown,
  template = 'website-red-lintel-bakehouse-g31509',
) {
  const file = join(dir, 'site.glad')
  await run(['design', 'create', '--blank', '1440x900', '--kind', 'site', '--out', file])
  const json = join(dir, 'content.json')
  writeFileSync(json, JSON.stringify(content))
  const r = await run([
    'design',
    'write',
    file,
    '--content',
    json,
    '--template',
    template,
    '--json',
  ])
  return { file, r }
}

/** every texture seed in a document's JSON */
function seeds(node: unknown, out: number[] = []): number[] {
  if (Array.isArray(node)) node.forEach((n) => seeds(n, out))
  else if (node && typeof node === 'object') {
    const texture = (node as { texture?: { seed?: number } }).texture
    if (typeof texture?.seed === 'number') out.push(texture.seed)
    Object.values(node).forEach((n) => seeds(n, out))
  }
  return out
}

describe('design write', () => {
  it('design write reports what did not fit and agrees with design check', async () => {
    const { file, r } = await site(tempDir(), menu)
    expect(r.code, r.stdout).toBe(0)
    const j = r.json()
    expect(j.detail).toMatchObject({ requested: 3, added: 0 })
    expect(j.detail).not.toHaveProperty('placed')
    // each dish keeps its name, description and price on one row of the menu
    const doc = (await readGladFile(file)) as { pages: { elements: El[] }[] }
    const rows: El[] = []
    const walk = (els: El[]) => {
      for (const el of els) {
        if (el.children?.some((c) => c.type === 'text' && /^£/.test(c.text ?? ''))) rows.push(el)
        if (el.children) walk(el.children)
      }
    }
    walk(doc.pages[1]!.elements)
    for (const { heading, body, price } of menu.pages[1]!.items!) {
      const row = rows.find((g) => g.children!.some((c) => c.text?.startsWith(heading)))
      expect(row, heading).toBeDefined()
      const texts = row!.children!.map((c) => c.text)
      expect(texts).toContain(`${heading}\n${body}`)
      expect(texts).toContain(price)
    }
    // the result's check counts what design check finds in the same file
    const check = await run(['design', 'check', file, '--json'])
    const { error, warning, info } = check.json().detail.counts
    expect(j.detail.check).toMatchObject({ errors: error, warnings: warning, info })
    const { unplaced, emptySections, sampleText } = j.detail
    const anything = !!unplaced || !!emptySections || !!sampleText || error > 0
    expect(j.status).toBe(anything ? 'partial' : 'ok')
    if (j.detail.emptySections) expect(j.summary).toContain('left without text')
  })

  it('design write names the sample texts of the template that are still in place', async () => {
    const { file, r } = await site(tempDir(), menu, 'website-hamburg-workshop-table-g12125')
    expect(r.code, r.stdout).toBe(0)
    const j = r.json()
    const { count, texts } = j.detail.sampleText
    expect(count).toBeGreaterThanOrEqual(texts.length)
    expect(j.summary).toContain(`${count} sample text(s) of the template`)
    const written = JSON.stringify(await readGladFile(file))
    for (const { id, text } of texts) {
      expect(written).toContain(id)
      expect(JSON.stringify(menu)).not.toContain(JSON.stringify(text))
    }
  })

  it('design write keeps a template texture whose seed is above 9999, with no value_reset', async () => {
    // the template's number is its textures' seed (33686), past Shuffle's 0–9999
    const { file, r } = await site(tempDir(), menu, 'website-translation-day-izmir-g33686')
    expect(r.code, r.stdout).toBe(0)
    expect(seeds(await readGladFile(file))).toContain(33686)
    const check = await run(['design', 'check', file, '--json'])
    const issues = check.json().detail.issues as { code: string }[]
    // the write names what it leaves out, so the file alone would not show it
    const told = [...issues, ...((r.json().warnings ?? []) as { code: string }[])]
    expect(told.filter((i) => i.code === 'value_reset')).toEqual([])
  })

  it('design create names ignored template fields', async () => {
    const dir = tempDir()
    const file = join(dir, 'template.json')
    writeFileSync(
      file,
      JSON.stringify({
        id: 'demo',
        name: 'Demo',
        category: 'presentation',
        width: 800,
        height: 600,
        widht: 400,
        pages: [{ id: 'p', elements: [] }],
      }),
    )
    const r = await run([
      'design',
      'create',
      '--template',
      file,
      '--out',
      join(dir, 'demo.glad'),
      '--json',
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().warnings).toMatchObject([
      { code: 'unknown_field', message: expect.stringMatching(/widht.*did you mean "width"/) },
    ])
  })

  it('design write ignores an unknown field with a warning that names the right one', async () => {
    const team = {
      extra: true,
      pages: [
        { role: 'home', title: 'Tidewell', id: 'p1' },
        { title: 'Team', people: [{ name: 'Ana Ruiz', role: 'CEO' }] },
      ],
    }
    const { r } = await site(tempDir(), team)
    expect(r.code, r.stdout).toBe(0)
    const j = r.json()
    expect(j.warnings).toContainEqual(
      expect.objectContaining({ code: 'unknown_field', message: expect.stringContaining('extra') }),
    )
    expect(j.detail.ignored).toEqual([
      expect.objectContaining({ field: 'pages[0].id' }),
      expect.objectContaining({ field: 'pages[1].people[0].role', did_you_mean: 'title' }),
    ])
    expect(j.warnings).toContainEqual(
      expect.objectContaining({ code: 'unknown_field', suggestion: 'use "title"' }),
    )
  })

  it('the --content format is in the help and found by guide search', async () => {
    const help = designCommand.options!.find((o) => o.name === 'content')!.description
    const page = WRITE_CONTENT_INPUT.properties.pages.items.properties
    for (const field of Object.keys(page)) expect(help).toContain(field)
    for (const list of ['stats', 'items', 'people'] as const)
      for (const sub of Object.keys(page[list].items.properties))
        expect(help, `${list}.${sub}`).toMatch(new RegExp(`${list}\\[\\] of \\{[^}]*\\b${sub}\\b`))
    const found = await run(['guide', 'search', 'design write content', '--json'])
    expect(found.code, found.stdout).toBe(0)
    expect(found.json().detail.matches[0]).toMatchObject({
      domain: 'design',
      guide: 'guide("design", "write-content")',
    })
    const guide = await run(['guide', 'design', 'write-content'])
    expect(guide.stdout).toContain('people: array of {name (required), title (job title), body}')
  })
})
