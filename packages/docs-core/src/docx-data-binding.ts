// SPDX-License-Identifier: Apache-2.0
/**
 * Data-bound content controls (w:sdtPr/w:dataBinding). Word shows the value of the bound
 * node of a custom XML part (or of the core or extended properties), not the text cached
 * in w:sdtContent, and writes that value back when it saves. The main document part is
 * refreshed before the engine reads it (parseDocx's documentPass); the save builds the body
 * from the same text (docs/spec/docs-word-fidelity.md, 16).
 */
import type { ParseOptions } from '@gladoffice/docx-engine'
import {
  children,
  escapeText,
  localName,
  parse,
  textOf,
  type El,
} from '@gladoffice/ooxml-repair/xml'

// the built-in stores have fixed ids and no itemProps part
const BUILT_IN_STORES: Record<string, string> = {
  '{6C3C8BC8-F283-45AE-878A-BAB7291924A1}': 'docProps/core.xml',
  '{6668398D-A668-4E3E-A5EB-62B293D839F1}': 'docProps/app.xml',
}

// controls whose shown text is not the node's text as it is (Word formats dates; a list shows
// the item's display text)
const NOT_PLAIN =
  /<w:(?:date|richText|picture|docPartObj|group|dropDownList|comboBox)[\s/>]|<w14:checkbox[\s/>]/

// content a text refresh could damage: fields, objects, nested controls, tracked changes,
// comment ranges, mc branches
const UNSAFE_CONTENT =
  /<(?:w:(?:fldChar|fldSimple|instrText|drawing|pict|object|sdt|ins|del|moveFrom|moveTo|rPrChange|commentRangeStart|commentRangeEnd|footnoteReference|endnoteReference)|mc:AlternateContent)[\s/>]/

const RUN = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g
const TEXT = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g

/** The text of the element a plain /prefix:name[n]/… path selects; other paths are not read. */
function boundValue(store: El, xpath: string): string | undefined {
  let nodes: El[] = [store]
  let node: El | undefined
  for (const step of xpath.split('/').filter(Boolean)) {
    const m = /^(?:[\w.-]+:)?([\w.-]+)(?:\[(\d+)\])?$/.exec(step)
    if (!m) return undefined
    node = nodes.filter((n) => localName(n) === m[1])[Number(m[2] ?? 1) - 1]
    if (!node) return undefined
    nodes = children(node)
  }
  return node && textOf(node)
}

/** End of the w:sdtContent that opens at `from` (nested controls have their own). */
function contentEnd(xml: string, from: number): number {
  const tag = /<(\/?)w:sdtContent>/g
  tag.lastIndex = from
  let depth = 0
  for (let m = tag.exec(xml); m; m = tag.exec(xml)) {
    depth += m[1] ? -1 : 1
    if (depth === 0) return m.index
  }
  return -1
}

/** The first text run takes the value (in its own formatting); the other text runs go. */
function refreshedContent(content: string, value: string, br: string): string | undefined {
  if (UNSAFE_CONTENT.test(content) || (content.match(/<w:p[\s>]/g) ?? []).length > 1) return
  const runs = [...content.matchAll(RUN)].filter((r) => /<w:t[\s>]/.test(r[0]))
  const cached = runs.map((r) => [...r[0].matchAll(TEXT)].map((t) => t[1]).join('')).join('')
  if (runs.length === 0 || cached === escapeText(value)) return
  const text = value
    .split(/\r\n?|\n/)
    .map((line) => `<w:t xml:space="preserve">${escapeText(line)}</w:t>`)
    .join(br)
  let out = ''
  let at = 0
  runs.forEach((run, i) => {
    out += content.slice(at, run.index)
    if (i === 0) {
      const open = /^<w:r(?:\s[^>]*)?>/.exec(run[0])![0]
      out += `${open}${/<w:rPr>[\s\S]*?<\/w:rPr>/.exec(run[0])?.[0] ?? ''}${text}</w:r>`
    }
    at = run.index + run[0].length
  })
  return out + content.slice(at)
}

function refreshBoundControls(xml: string, stores: Map<string, () => El | undefined>): string {
  let out = ''
  let at = 0
  const sdtPr =
    /<w:sdtPr>((?:(?!<\/w:sdtPr>)[\s\S])*)<\/w:sdtPr>(\s*(?:<w:sdtEndPr\/>|<w:sdtEndPr>[\s\S]*?<\/w:sdtEndPr>)?\s*)<w:sdtContent>/g
  for (let m = sdtPr.exec(xml); m; m = sdtPr.exec(xml)) {
    const binding = /<w:dataBinding\b[^>]*>/.exec(m[1])?.[0]
    if (!binding || NOT_PLAIN.test(m[1])) continue
    const attr = (name: string) => new RegExp(`\\bw:${name}\\s*=\\s*"([^"]*)"`).exec(binding)?.[1]
    const store = stores.get(attr('storeItemID')?.toUpperCase() ?? '')?.()
    const value = store && boundValue(store, attr('xpath') ?? '')
    const close = contentEnd(xml, sdtPr.lastIndex - '<w:sdtContent>'.length)
    if (!value || close < 0) continue
    // Word runs the lines of a control that is not multi-line together
    const br = /<w:text\b[^>]*\bw:multiLine\s*=\s*["'](?:1|true|on)["']/.test(m[1]) ? '<w:br/>' : ''
    const content = refreshedContent(xml.slice(sdtPr.lastIndex, close), value, br)
    if (content === undefined) continue
    // the value replaces the placeholder text, so the control no longer shows it
    const shell = m[0].replace(/<w:showingPlcHdr\/>/, '')
    out += xml.slice(at, m.index) + shell + content
    at = close
    sdtPr.lastIndex = close
  }
  return at === 0 ? xml : out + xml.slice(at)
}

export const refreshDataBindings: NonNullable<ParseOptions['documentPass']> = async (xml, pkg) => {
  if (!xml.includes('<w:dataBinding')) return xml
  // a store is parsed on first use, once per open; textOf drops CDATA, so a store holding some
  // is not read
  const tree = (x?: string) => {
    let t: El | false | undefined
    return () =>
      (t ??= (x?.includes('<![CDATA[') === false && parse(x)?.root) || false) || undefined
  }
  const stores = new Map<string, () => El | undefined>()
  for (const [id, path] of Object.entries(BUILT_IN_STORES))
    stores.set(id, tree(await pkg.read(path)))
  for (const name of pkg.names.filter((n) => /^customXml\/itemProps[^/]*\.xml$/i.test(n))) {
    const id = /\bds:itemID\s*=\s*["']([^"']+)["']/.exec((await pkg.read(name)) ?? '')?.[1]
    const item = await pkg.read(name.replace(/itemProps/i, 'item'))
    if (id && item) stores.set(id.toUpperCase(), tree(item))
  }
  return refreshBoundControls(xml, stores)
}
