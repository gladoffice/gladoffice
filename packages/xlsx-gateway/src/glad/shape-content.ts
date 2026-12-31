// SPDX-License-Identifier: Apache-2.0
// What a visual edit changes inside a drawing's anchor beyond upstream's: a shape's text and a
// picture's source, and any visual's alternative text (sheets-agent.md, A file's own tables, shapes and visuals).
import { withShapeAlt } from '@gladoffice/ooxml-repair/alt-text'
import type { WorkbookVisualEdit } from '../shared/edit-schemas'
import {
  allocatePartPath,
  appendRelationship,
  escapeXmlText,
  registerContentTypeOverride,
  relativeTarget,
  relsPathFor,
  type MutablePackage,
} from '../gateway/xlsx-drawing-add'
import {
  escapeRegExp,
  VisualEditError,
  type RemovedAnchorRelationship,
} from '../gateway/xlsx-drawing-edit'
import { ANCHOR_PATTERN } from './visual-ids'
import { parseRelationships } from '../gateway/xlsx-sheets'

const DRAWINGML = 'http://schemas.openxmlformats.org/drawingml/2006/main'

/** a whole blip element: its prefix, the prefix of its `embed` and the relationship id */
const EMBEDDED_BLIP =
  /<((?:[\w.-]+:)?)blip\b[^>]*\s([\w.-]+):embed="([^"]+)"[^>]*?(?:\/>|>[\s\S]*?<\/\1blip>)/
const SVG_BLIP_EXT = /<((?:[\w.-]+:)?)ext\b[^>]*>\s*<(?:[\w.-]+:)?svgBlip\b[\s\S]*?<\/\1ext>/

/// The drawing with the edits' texts and pictures, and the relationships of the pictures
/// replaced, which upstream collects with those of removed anchors.
export async function applyVisualContent(
  pkg: MutablePackage,
  drawingPath: string,
  edits: readonly WorkbookVisualEdit[],
  touchedEntries: Set<string>,
): Promise<{ xml: string; replaced: RemovedAnchorRelationship[] }> {
  let xml = drawingMlAsA(await pkg.readText(drawingPath))
  const replaced: RemovedAnchorRelationship[] = []
  for (const edit of edits) {
    if (
      edit.remove ||
      (!edit.anchor?.explicitTo &&
        edit.image === undefined &&
        edit.text === undefined &&
        !edit.decorative &&
        !edit.altText)
    )
      continue
    const anchor = [...xml.matchAll(ANCHOR_PATTERN)][edit.drawingIndex]
    if (!anchor)
      throw new VisualEditError(
        `Drawing anchor #${edit.drawingIndex} was not found — the file may have changed.`,
      )
    const p = anchor[1] ?? ''
    let markup = anchor[0]
    // A drag supplies both corners. Excel's two-marker form can keep one-cell placement
    // without measuring the intervening rows and columns again.
    if (anchor[2] === 'oneCellAnchor' && edit.anchor?.explicitTo) {
      markup = markup
        .replace(`<${p}oneCellAnchor`, () => `<${p}twoCellAnchor editAs="oneCell"`)
        .replace(`</${p}oneCellAnchor>`, () => `</${p}twoCellAnchor>`)
        .replace(
          new RegExp(`<${escapeRegExp(p)}ext\\b[^>]*?(?:/>|>\\s*</${escapeRegExp(p)}ext>)`),
          () => `<${p}to></${p}to>`,
        )
    }
    if (edit.image)
      markup = await withPicture(pkg, drawingPath, markup, p, edit.image, replaced, touchedEntries)
    if (edit.text !== undefined) markup = withText(markup, p, edit.text)
    if (edit.decorative || edit.altText)
      markup = withShapeAlt(markup, edit.decorative ? '' : edit.altText)
    xml = xml.slice(0, anchor.index) + markup + xml.slice(anchor.index + anchor[0].length)
  }
  return { xml, replaced }
}

/// Upstream's patterns read and write DrawingML with the prefix `a`, which a file may bind on
/// single elements only or write otherwise.
function drawingMlAsA(xml: string): string {
  const root = /<(?:[\w.-]+:)?wsDr\b[^>]*>/.exec(xml)
  const a = /\sxmlns:a="([^"]*)"/.exec(root?.[0] ?? '')?.[1]
  if (!root || (a !== undefined && a !== DRAWINGML)) return xml
  const at = root.index + root[0].length - (root[0].endsWith('/>') ? 2 : 1)
  const bound = a ? xml : `${xml.slice(0, at)} xmlns:a="${DRAWINGML}"${xml.slice(at)}`
  const others = [
    ...bound.matchAll(new RegExp(`\\sxmlns:([\\w.-]+)="${escapeRegExp(DRAWINGML)}"`, 'g')),
  ]
  return [...new Set(others.map((match) => match[1]!))]
    .filter((prefix) => prefix !== 'a')
    .reduce(
      (text, prefix) => text.replaceAll(new RegExp(`<(/?)${escapeRegExp(prefix)}:`, 'g'), '<$1a:'),
      bound,
    )
}

async function withPicture(
  pkg: MutablePackage,
  drawingPath: string,
  anchorXml: string,
  p: string,
  image: NonNullable<WorkbookVisualEdit['image']>,
  replaced: RemovedAnchorRelationship[],
  touchedEntries: Set<string>,
): Promise<string> {
  const blip = EMBEDDED_BLIP.exec(anchorXml)
  if (!anchorXml.includes(`<${p}pic`) || !blip)
    throw new VisualEditError('The selected drawing is not an embedded picture.')
  const mediaPath = await allocatePartPath(pkg, 'xl/media/image', '.png')
  pkg.addBinary(
    mediaPath,
    Uint8Array.from(atob(image.base64), (char) => char.charCodeAt(0)),
  )
  touchedEntries.add(mediaPath)
  await registerContentTypeOverride(pkg, mediaPath, 'image/png', touchedEntries)
  const relsPath = relsPathFor(drawingPath)
  const relId = await appendRelationship(
    pkg,
    relsPath,
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
    relativeTarget(drawingPath, mediaPath),
  )
  touchedEntries.add(relsPath)
  replaced.push({ id: blip[3]!, kind: 'image' })
  // Excel draws the SVG version over the embedded picture, so the old one goes too
  const svgExt = SVG_BLIP_EXT.exec(blip[0])?.[0]
  const svgId = svgExt && /:embed="([^"]+)"/.exec(svgExt)?.[1]
  const rels = parseRelationships(await pkg.readText(relsPath))
  if (svgId && rels.some((rel) => rel.id === svgId)) replaced.push({ id: svgId, kind: 'image' })
  return anchorXml.replace(blip[0], () =>
    blip[0]
      .replace(`${blip[2]}:embed="${blip[3]}"`, () => `${blip[2]}:embed="${relId}"`)
      .replace(svgExt ?? '', '')
      .replace(/<((?:[\w.-]+:)?)extLst>\s*<\/\1extLst>/, ''),
  )
}

/// One paragraph per line, keeping the first paragraph's and run's properties.
function withText(anchorXml: string, p: string, text: string): string {
  const pre = escapeRegExp(p)
  const sp = new RegExp(`<${pre}sp\\b[\\s\\S]*?</${pre}sp>`).exec(anchorXml)
  if (!sp || anchorXml.includes(`<${p}grpSp`))
    throw new VisualEditError('The selected drawing is not a shape — only a shape takes text.')
  const body = new RegExp(`<${pre}txBody\\b[^>]*?(?:/>|>([\\s\\S]*?)</${pre}txBody>)`).exec(sp[0])
  const children = topLevelChildren(body?.[1] ?? '')
  const head = children.filter((child) => child.local === 'bodyPr' || child.local === 'lstStyle')
  const first = children.find((child) => child.local === 'p')?.xml ?? ''
  const properties = (name: string) =>
    new RegExp(`<a:${name}\\b[^>]*?(?:/>|>[\\s\\S]*?</a:${name}>)`).exec(first)?.[0] ?? ''
  const pPr = properties('pPr')
  const rPr = properties('rPr')
  const paragraphs = text
    .split('\n')
    .map((line) => `<a:p>${pPr}<a:r>${rPr}<a:t>${escapeXmlText(line)}</a:t></a:r></a:p>`)
    .join('')
  const txBody =
    `<${p}txBody>` +
    (head.map((child) => child.xml).join('') ||
      '<a:bodyPr wrap="square" rtlCol="0"/><a:lstStyle/>') +
    `${paragraphs}</${p}txBody>`
  const shape = body
    ? sp[0].replace(body[0], () => txBody)
    : sp[0].replace(new RegExp(`</${pre}sp>$`), () => `${txBody}</${p}sp>`)
  return anchorXml.slice(0, sp.index) + shape + anchorXml.slice(sp.index + sp[0].length)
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
