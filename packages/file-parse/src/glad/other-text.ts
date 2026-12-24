// SPDX-License-Identifier: Apache-2.0
import type JSZip from 'jszip'
import { symbolGlyph } from '@gladoffice/docx-engine'
import { resolveTarget } from '../opc'

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]
/** the text runs of a DrawingML part, or the values a chart keeps of the cells its title names */
const texts = (xml: string) =>
  [...xml.matchAll(/<(a:t|c:v)(?:\s[^>]*)?>([^<]+)<\/\1>/g)].map((m) => m[2]!).join('')
const asRuns = (lines: string[]) =>
  lines
    .filter((line) => line.trim())
    .map((line) => `<w:t>${line}</w:t>`)
    .join('<w:br/>')

/**
 * Upstream's scan reads `w:t` alone. Equations, symbols, a form's dropdown, WordArt, note
 * numbers, chart titles and SmartArt are text to a reader too: written into the parts as
 * `w:t` where they stand, before the scan.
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
  for (const path of new Set([documentPath, `${dir}footnotes.xml`, `${dir}endnotes.xml`])) {
    const xml = await zip.file(path)?.async('string')
    if (!xml) continue
    const drawings = new Map<string, string>()
    if (path === documentPath)
      for (const [tag] of xml.matchAll(/<(?:c:chart|dgm:relIds)\s[^>]*>/g)) {
        const source = await part(attr(tag, 'r:id') ?? attr(tag, 'r:dm'))
        drawings.set(tag, tag.startsWith('<c:chart') ? chartTitle(source) : diagramTexts(source))
      }
    const read = withOtherText(xml, drawings)
    if (read !== xml) zip.file(path, read)
  }
}

const chartTitle = (chart: string) =>
  asRuns([texts(/<c:title>[\s\S]*?<\/c:title>/.exec(chart.split('<c:plotArea')[0]!)?.[0] ?? '')])

const diagramTexts = (data: string) =>
  asRuns(
    [...data.matchAll(/<dgm:pt\s([^>]*)>([\s\S]*?)<\/dgm:pt>/g)]
      .filter((point) => !/type="(?:pres|parTrans|sibTrans)"/.test(point[1]!))
      .map((point) => texts(point[2]!)),
  )

function withOtherText(xml: string, drawings: Map<string, string>): string {
  const notes = { footnote: 0, endnote: 0 }
  return xml
    .replace(/<(?:c:chart|dgm:relIds)\s[^>]*>/g, (tag) => tag + (drawings.get(tag) ?? ''))
    .replace(/<m:t(?:\s[^>]*)?>([^<]*)<\/m:t>/g, (_, text) => `<w:r><w:t>${text}</w:t></w:r>`)
    .replace(/<w:sym\s[^>]*>/g, (tag) => {
      const glyph = symbolGlyph(attr(tag, 'w:font') ?? '', attr(tag, 'w:char') ?? '')
      return glyph ? `<w:t>${glyph.replace(/[&<]/g, (c) => `&#${c.charCodeAt(0)};`)}</w:t>` : tag
    })
    .replace(/<w:ddList>[\s\S]*?<\/w:ddList>/g, (list) => {
      const chosen = /<w:(?:result|default)\s[^>]*>/.exec(list)?.[0] ?? ''
      const entries = list.match(/<w:listEntry\s[^>]*>/g) ?? []
      return asRuns([attr(entries[Number(attr(chosen, 'w:val') ?? 0)] ?? '', 'w:val') ?? ''])
    })
    .replace(/<v:textpath\s[^>]*>/g, (tag) => tag + asRuns([attr(tag, 'string') ?? '']))
    .replace(/<w:(footnote|endnote)Reference\s[^>]*>/g, (tag, kind: keyof typeof notes) =>
      attr(tag, 'w:customMarkFollows') ? tag : `${tag}<w:t>${++notes[kind]}</w:t>`,
    )
}
