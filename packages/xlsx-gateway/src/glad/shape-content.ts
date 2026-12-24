// SPDX-License-Identifier: Apache-2.0
// A shape's fill, line and text, edited in its own markup.
import { type WorkbookVisualEdit } from '../shared/edit-schemas'
import { escapeXmlText } from '../gateway/xlsx-drawing-add'
import { VisualEditError, ANCHOR_PATTERN, escapeRegExp } from '../gateway/xlsx-drawing-edit'

const DRAWINGML = 'http://schemas.openxmlformats.org/drawingml/2006/main'

const FILLS = new Set(['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill'])

/// A shape's text (one paragraph per line, keeping the first paragraph's and run's
/// properties) and solid fill (sheets-agent.md, A file's own tables, shapes and visuals).
export function applyShapeContent(xml: string, edit: WorkbookVisualEdit): string {
  const match = [...xml.matchAll(ANCHOR_PATTERN)][edit.drawingIndex]
  if (!match) {
    throw new VisualEditError(
      `Drawing anchor #${edit.drawingIndex} was not found — the file may have changed.`,
    )
  }
  const anchorXml = match[0]
  const p = match[1] ?? ''
  const pre = escapeRegExp(p)
  const sp = new RegExp(`<${pre}sp\\b[\\s\\S]*?</${pre}sp>`).exec(anchorXml)
  if (!sp || anchorXml.includes(`<${p}grpSp`)) {
    throw new VisualEditError(
      'The selected drawing is not a shape — only a shape takes text or a fill.',
    )
  }
  let shape = sp[0]
  // the drawing's own DrawingML prefix, or `a` declared on each new element
  const bound = new RegExp(`\\bxmlns:([\\w.-]+)="${escapeRegExp(DRAWINGML)}"`).exec(xml)
  const a = bound ? `${bound[1]}:` : 'a:'
  const ns = bound ? '' : ` xmlns:a="${DRAWINGML}"`
  const dml = escapeRegExp(a)
  if (edit.fillColor !== undefined) {
    const fill = `<${a}solidFill${ns}><${a}srgbClr val="${edit.fillColor.slice(1).toUpperCase()}"/></${a}solidFill>`
    const spPr = new RegExp(`<${pre}spPr\\b[^>]*?(?:/>|>([\\s\\S]*?)</${pre}spPr>)`).exec(shape)
    if (!spPr)
      throw new VisualEditError('The shape has no shape properties — its fill cannot be set.')
    const open = /^<[^>]*?(?=\/?>)/.exec(spPr[0])![0]
    const kept = topLevelChildren(spPr[1] ?? '').filter((child) => !FILLS.has(child.local))
    // schema order: xfrm, geometry, then the fill
    const at = kept.findIndex((child) => !['xfrm', 'custGeom', 'prstGeom'].includes(child.local))
    const parts = kept.map((child) => child.xml)
    parts.splice(at < 0 ? parts.length : at, 0, fill)
    shape = shape.replace(spPr[0], () => `${open}>${parts.join('')}</${p}spPr>`)
  }
  if (edit.text !== undefined) {
    const body = new RegExp(`<${pre}txBody\\b[^>]*?(?:/>|>([\\s\\S]*?)</${pre}txBody>)`).exec(shape)
    const children = topLevelChildren(body?.[1] ?? '')
    const head = children.filter((child) => child.local === 'bodyPr' || child.local === 'lstStyle')
    const first = children.find((child) => child.local === 'p')?.xml ?? ''
    const properties = (name: string) =>
      new RegExp(`<${dml}${name}\\b[^>]*?(?:/>|>[\\s\\S]*?</${dml}${name}>)`).exec(first)?.[0] ?? ''
    const pPr = properties('pPr')
    const rPr = properties('rPr')
    const paragraphs = edit.text
      .split('\n')
      .map(
        (line) => `<${a}p>${pPr}<${a}r>${rPr}<${a}t>${escapeXmlText(line)}</${a}t></${a}r></${a}p>`,
      )
      .join('')
    const txBody =
      `<${p}txBody${ns}>` +
      (head.length
        ? head.map((child) => child.xml).join('')
        : `<${a}bodyPr wrap="square" rtlCol="0"/><${a}lstStyle/>`) +
      `${paragraphs}</${p}txBody>`
    shape = body
      ? shape.replace(body[0], () => txBody)
      : shape.replace(new RegExp(`</${pre}sp>$`), () => `${txBody}</${p}sp>`)
  }
  const patched = anchorXml.slice(0, sp.index) + shape + anchorXml.slice(sp.index + sp[0].length)
  return xml.slice(0, match.index) + patched + xml.slice(match.index + anchorXml.length)
}

/// The child elements of an element's content, by local name.
function topLevelChildren(content: string): { local: string; xml: string }[] {
  const out: { local: string; xml: string }[] = []
  let depth = 0
  let start = 0
  let local = ''
  for (const tag of content.matchAll(/<(\/?)(?:[\w.-]+:)?([\w.-]+)\b[^>]*?(\/?)>/g)) {
    const [text, close, name, selfClosing] = tag
    const end = tag.index + text.length
    if (close) {
      depth -= 1
      if (depth === 0) out.push({ local, xml: content.slice(start, end) })
    } else if (selfClosing) {
      if (depth === 0) out.push({ local: name!, xml: text })
    } else {
      if (depth === 0) [start, local] = [tag.index, name!]
      depth += 1
    }
  }
  return out
}
