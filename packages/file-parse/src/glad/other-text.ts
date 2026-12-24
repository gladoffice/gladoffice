// SPDX-License-Identifier: Apache-2.0
import type JSZip from 'jszip'
import { symbolGlyph } from '@gladoffice/docx-engine'
import { toRoman } from '@gladoffice/i18n/numbering'
import { ommlToLatex } from '@gladoffice/math-latex'
import { resolveTarget } from '../opc'

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]
/** the text runs of a DrawingML part, or the values a chart keeps of the cells its title names */
const texts = (xml: string) =>
  [...xml.matchAll(/<(a:t|c:v)(?:\s[^>]*)?>([^<]+)<\/\1>/g)].map((m) => m[2]!).join('')
const paragraphs = (xml: string) => xml.split('</a:p>').map(texts)
const escaped = (text: string) => text.replace(/[&<]/g, (c) => `&#${c.charCodeAt(0)};`)
const asRuns = (lines: string[]) =>
  lines
    .filter((line) => line.trim())
    .map((line) => `<w:t>${line}</w:t>`)
    .join('<w:br/>')

/**
 * Upstream's scan reads `w:t` alone. Equations, symbols, a form's dropdowns and check boxes,
 * WordArt, note numbers, chart titles and SmartArt are text to a reader too: written into the
 * parts as `w:t` where they stand, before the scan. Equations and note numbers read as in
 * Docs' plain text (packages/docs-core/src/plain-text.ts).
 */
export async function addOtherText(zip: JSZip, documentPath: string): Promise<void> {
  const slash = documentPath.lastIndexOf('/') + 1
  const dir = documentPath.slice(0, slash)
  const rels = await zip.file(`${dir}_rels/${documentPath.slice(slash)}.rels`)?.async('string')
  const part = async (id: string | undefined): Promise<string> => {
    const rel = rels?.match(/<Relationship\s[^>]*>/g)?.find((tag) => id && attr(tag, 'Id') === id)
    const path = rel && resolveTarget(documentPath, attr(rel, 'Target') ?? '')
    return (path && (await zip.file(path)?.async('string'))) || ''
  }
  const notes = new Map<string, string>()
  // the document first: its marks number the notes
  for (const path of new Set([documentPath, `${dir}footnotes.xml`, `${dir}endnotes.xml`])) {
    const xml = await zip.file(path)?.async('string')
    if (!xml) continue
    const drawings = new Map<string, string>()
    if (path === documentPath)
      for (const [tag] of xml.matchAll(/<(?:c:chart|dgm:relIds)\s[^>]*>/g)) {
        const source = await part(attr(tag, 'r:id') ?? attr(tag, 'r:dm'))
        drawings.set(tag, tag.startsWith('<c:chart') ? chartTitle(source) : diagramTexts(source))
      }
    const read = withOtherText(xml, drawings, notes)
    if (read !== xml) zip.file(path, read)
  }
}

const chartTitle = (chart: string) =>
  asRuns(paragraphs(/<c:title>[\s\S]*?<\/c:title>/.exec(chart.split('<c:plotArea')[0]!)?.[0] ?? ''))

const diagramTexts = (data: string) =>
  asRuns(
    [...data.matchAll(/<dgm:pt\s([^>]*)>([\s\S]*?)<\/dgm:pt>/g)]
      .filter((point) => !/type="(?:pres|parTrans|sibTrans)"/.test(point[1]!))
      .flatMap((point) => paragraphs(point[2]!)),
  )

function equation(omml: string): string {
  const latex = ommlToLatex(omml)
  return latex
    ? `$${escaped(latex)}$`
    : [...omml.matchAll(/<m:t(?:\s[^>]*)?>([^<]*)<\/m:t>/g)].map((m) => m[1]).join('')
}

function withOtherText(
  xml: string,
  drawings: Map<string, string>,
  notes: Map<string, string>,
): string {
  const count = { footnote: 0, endnote: 0 }
  let label = ''
  return xml
    .replace(/<(?:c:chart|dgm:relIds)\s[^>]*>/g, (tag) => tag + (drawings.get(tag) ?? ''))
    .replace(
      /<m:oMath(?:\s[^>]*)?>[\s\S]*?<\/m:oMath>/g,
      (omml) => `<w:r><w:t>${equation(omml)}</w:t></w:r>`,
    )
    .replace(/<w:sym\s[^>]*>/g, (tag) => {
      const glyph = symbolGlyph(attr(tag, 'w:font') ?? '', attr(tag, 'w:char') ?? '')
      return glyph ? `<w:t>${escaped(glyph)}</w:t>` : tag
    })
    .replace(/<w:ddList>[\s\S]*?<\/w:ddList>/g, (list) => {
      const chosen = /<w:(?:result|default)\s[^>]*>/.exec(list)?.[0] ?? ''
      const entries = list.match(/<w:listEntry\s[^>]*>/g) ?? []
      return asRuns([attr(entries[Number(attr(chosen, 'w:val') ?? 0)] ?? '', 'w:val') ?? ''])
    })
    .replace(/<w:checkBox>[\s\S]*?<\/w:checkBox>/g, (box) => {
      const state = /<w:checked\b[^>]*>/.exec(box)?.[0] ?? /<w:default\s[^>]*>/.exec(box)?.[0]
      const on = state && !/w:val="(?:0|false|off)"/.test(state)
      return `<w:t>${on ? '☒' : '☐'}</w:t>`
    })
    .replace(/<v:textpath\s[^>]*>/g, (tag) => tag + asRuns([attr(tag, 'string') ?? '']))
    .replace(/<w:(footnote|endnote)Reference\s[^>]*>/g, (tag, kind: keyof typeof count) => {
      if (attr(tag, 'w:customMarkFollows')) return tag
      const number = ++count[kind]
      const mark = `[${kind === 'endnote' ? toRoman(number) : number}]`
      notes.set(`${kind} ${attr(tag, 'w:id')}`, mark)
      return `${tag}<w:t>${mark}</w:t>`
    })
    .replace(
      /<w:(footnote|endnote)\s[^>]*>|<w:(?:foot|end)noteRef\s*\/>/g,
      (tag, kind?: string) => {
        if (!kind) return label && `<w:t>${label} </w:t>`
        label = notes.get(`${kind} ${attr(tag, 'w:id')}`) ?? ''
        return tag
      },
    )
}
