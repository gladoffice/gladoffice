// SPDX-License-Identifier: Apache-2.0
// The Knowledge site's content files (docs/spec/knowledge-site.md, Content files, Acceptance).
import { describe, expect, it } from 'vitest'
import { makeContent } from '../src/knowledge/lib/content'
import { CONTENT } from '../src/knowledge/lib/content-files'
import { formatIssue, validatePage } from '../src/knowledge/lib/schema'

/** every object in a file, with its JSON path */
function* objects(value: unknown, path = ''): Generator<[Record<string, unknown>, string]> {
  if (Array.isArray(value)) for (const [i, v] of value.entries()) yield* objects(v, `${path}[${i}]`)
  else if (value && typeof value === 'object') {
    yield [value as Record<string, unknown>, path]
    for (const [k, v] of Object.entries(value)) yield* objects(v, path ? `${path}.${k}` : k)
  }
}

describe('knowledge content', () => {
  it('every knowledge content file matches its schema', () => {
    expect(CONTENT.issues.map(formatIssue)).toEqual([])
    expect(CONTENT.pages.length).toBeGreaterThan(0)
  })

  it('every English fact names a source', () => {
    const missing: string[] = []
    for (const page of CONTENT.pages)
      for (const [o, path] of objects(page.en)) {
        // a fact: a text, an answer, a value or a section's paragraphs
        const states = ['text', 'a', 'value', 'paragraphs', 'cells', 'rows'].some((k) => k in o)
        if (!states || 'shared' in o) continue
        // a comparison's rows share its sources
        if ('cells' in o) continue
        const src = o.src
        if (!Array.isArray(src) || !src.length || src.some((s) => typeof s !== 'string' || !s.trim()))
          missing.push(`${page.id}: ${path || '(page)'}`)
      }
    expect(missing).toEqual([])
  })

  it('the validator names the file, the field and the reason', () => {
    const issues = validatePage(
      'convert',
      { title: 'x', faq: [{ shared: 'nope' }], extra: 1 },
      { file: 'content/en/convert/a-to-b.json', english: true },
    )
    const text = issues.map(formatIssue)
    expect(text).toContain('content/en/convert/a-to-b.json: title: must end with " | GladOffice"')
    expect(text).toContain('content/en/convert/a-to-b.json: extra: is not a field of this shape')
    expect(text).toContain(
      'content/en/convert/a-to-b.json: faq[0].shared: must be one of offline, free, uploaded, account',
    )
    expect(text.some((t) => t.includes('steps: is missing'))).toBe(true)
  })

  it('a fact marked coming says so in words', () => {
    const page = structuredClone(CONTENT.byId.get('convert/heic-to-jpg')!.en) as unknown as {
      changes: { text: string; coming?: boolean }[]
    }
    page.changes.push({ text: 'A slider for this.', coming: true, src: ['x'] } as never)
    const issues = validatePage('convert', page, { file: 'f', english: true })
    expect(issues.map((i) => i.reason)).toContain('is marked coming but does not say "coming"')
  })

  it('a translation without sources is valid and falls back per page', () => {
    const en = CONTENT.byId.get('convert/heic-to-jpg')!.en
    const strip = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(strip)
        : v && typeof v === 'object'
          ? Object.fromEntries(
              Object.entries(v)
                .filter(([k]) => k !== 'src')
                .map(([k, x]) => [k, strip(x)]),
            )
          : v
    const content = makeContent({
      'en/pages.json': CONTENT.index.en,
      'en/convert/heic-to-jpg.json': en,
      'en/convert/docx-to-pdf.json': CONTENT.byId.get('convert/docx-to-pdf')!.en,
      'de/convert/heic-to-jpg.json': strip(en),
    })
    expect(content.issues).toEqual([])
    expect(content.byId.get('convert/heic-to-jpg')!.translated).toEqual(['de'])
    expect(content.byId.get('convert/docx-to-pdf')!.translated).toEqual([])
  })
})
