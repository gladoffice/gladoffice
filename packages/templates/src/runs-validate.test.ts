// SPDX-License-Identifier: MIT
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadCatalog, validateDocument } from '../scripts/validate-core.mjs'
import { validatePages } from '../scripts/validate-rules.mjs'

const cat = loadCatalog()

const text = (extra: Record<string, unknown>) => ({
  id: 't1',
  type: 'text',
  x: 10,
  y: 10,
  width: 400,
  height: 60,
  rotation: 0,
  opacity: 1,
  text: 'Hello world',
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

const doc = (schema: number, el: Record<string, unknown>) => ({
  schema,
  name: 'Runs',
  width: 1000,
  height: 1000,
  pages: [{ id: 'p1', background: '#ffffff', elements: [el] }],
})

describe('validator: text runs (schema 2)', () => {
  it('accepts schema 1 plain text and schema 2 runs', () => {
    expect(validateDocument(doc(1, text({})), cat).errors).toEqual([])
    const runs = [
      { runs: [{ text: 'Hello ' }, { text: 'world', fontWeight: 700, color: '#ff0000' }] },
    ]
    expect(validateDocument(doc(2, text({ paragraphs: runs })), cat).errors).toEqual([])
    expect(validateDocument(doc(3, text({ verticalAlign: 'middle' })), cat).errors).toEqual([])
    expect(
      validateDocument(doc(3, text({ verticalAlign: 'baseline' })), cat).errors.join(),
    ).toMatch(/verticalAlign/)
    expect(validateDocument(doc(4, text({})), cat).errors.join()).toMatch(/schema/)
  })

  it('checks run fonts, colours, sizes and that the runs join to the text', () => {
    const bad = [
      {
        runs: [
          { text: 'Hello ', fontFamily: 'Comic Nope' },
          { text: 'there', color: 'reddish', fontSize: 9000, italic: 'yes' },
        ],
      },
    ]
    const verdict = validateDocument(doc(2, text({ paragraphs: bad })), cat)
    const errors = verdict.errors.join('\n')
    // a saved document may name a device font: a warning
    expect(verdict.warnings.map((w: { message: string }) => w.message).join('\n')).toContain(
      'run font "Comic Nope" is not a GladOffice font',
    )
    expect(errors).toContain('invalid color "reddish"')
    expect(errors).toContain('run fontSize out of range')
    expect(errors).toContain('run italic must be boolean')
    expect(errors).toContain('runs do not join')
  })

  it("checks a run font's script coverage", () => {
    const runs = [{ runs: [{ text: 'Hello ' }, { text: '你好', fontFamily: 'Inter' }] }]
    const errors = validateDocument(
      doc(2, text({ text: 'Hello 你好', paragraphs: runs })),
      cat,
    ).errors
    expect(errors.join()).toMatch(/cannot render Han/)
  })
})

describe('templates and text runs', () => {
  it('template runs set only fonts, weights, widths and contact links, paragraphs only alignment and direction', () => {
    // templates may style part of a text (a display face for the digits, a bolder word) and
    // link an address or a number inside it (template-semantics.md, Contact details are
    // links); a translation replaces the whole text, keeping only the links whose words it
    // carries (docs/spec/editors.md, Reading files)
    const dir = fileURLToPath(new URL('../templates', import.meta.url))
    const odd: string[] = []
    type Paragraph = { runs: Record<string, unknown>[] } & Record<string, unknown>
    type El = { id?: string; type: string; paragraphs?: Paragraph[]; children?: El[] }
    const RUN_KEYS = new Set(['text', 'fontFamily', 'fontWeight', 'fontStretch'])
    const PARAGRAPH_KEYS = new Set(['runs', 'rtl', 'align'])
    const contactLink = (run: Record<string, unknown>) =>
      typeof run.href === 'string' && /^(mailto:\S+@\S+|tel:\+?\d{7,15})$/.test(run.href)
    const allowed = (p: Paragraph) =>
      Object.keys(p).every((key) => PARAGRAPH_KEYS.has(key)) &&
      p.runs.every((run) =>
        Object.keys(run).every((key) => RUN_KEYS.has(key) || (key === 'href' && contactLink(run))),
      )
    const visit = (file: string, els: El[]) => {
      for (const el of els) {
        if (el.type === 'text' && el.paragraphs && !el.paragraphs.every(allowed))
          odd.push(`${file}#${el.id}`)
        if (el.children) visit(file, el.children)
      }
    }
    const files = readdirSync(dir).filter((f) => f.endsWith('.json'))
    for (const f of files) {
      const t = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { pages: { elements: El[] }[] }
      for (const p of t.pages) visit(f, p.elements)
    }
    expect(files.length).toBeGreaterThan(2000)
    expect(odd).toEqual([])
  }, 30_000)
})

describe('validator: font width and axes', () => {
  const template = (el: Record<string, unknown>) =>
    validatePages(doc(3, el), cat, { minElements: 1 }).errors.join('\n')
  const archivo = { fontFamily: 'Archivo', text: 'Wide' }

  it('the validator checks font width and axes against the hosted axes', () => {
    // a template: within the axes the family hosts
    expect(template(text({ ...archivo, fontStretch: 125 }))).toBe('')
    expect(template(text({ ...archivo, fontStretch: 150 }))).toContain(
      `wdth 150 is outside "Archivo"'s 62–125`,
    )
    expect(template(text({ fontStretch: 80 }))).toContain('"Inter" has no wdth axis')
    expect(template(text({ fontStretch: '125%' }))).toContain('fontStretch must be a percentage')
    expect(
      template(text({ fontFamily: 'Fraunces', fontVariation: { SOFT: 50, WONK: 1, opsz: 72 } })),
    ).toBe('')
    expect(template(text({ fontFamily: 'Fraunces', fontVariation: { opsz: 200 } }))).toContain(
      'opsz 200 is outside',
    )
    expect(template(text({ fontVariation: { wght: 300, 'x}y;': 1 } }))).toMatch(
      /"wght" is not an axis tag[\s\S]*"x}y;" is not an axis tag/,
    )
    expect(template(text({ fontVariation: 'opsz 72' }))).toContain('fontVariation must map')
    // a run's width in its own family
    const runs = [{ runs: [{ text: 'Wi' }, { text: 'de', fontStretch: 140 }] }]
    expect(template(text({ ...archivo, paragraphs: runs }))).toContain('wdth 140 is outside')
    // a saved document: a warning, the text draws at the family's default
    const verdict = validateDocument(doc(3, text({ fontStretch: 80 })), cat)
    expect(verdict.errors).toEqual([])
    expect(verdict.warnings.map((w: { code: string }) => w.code)).toContain('font-axes')
  })
})
