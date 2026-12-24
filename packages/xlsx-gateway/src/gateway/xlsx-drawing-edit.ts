// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Surgical edits to visuals that already live in the file: remove an
/// anchor, replace its picture source, or move/resize its from/to markers. Visuals are
/// located by the sidecar's (drawingPath, drawingIndex) pair — the index
/// counts every anchor element in document order, matching visuals.rs.

import type { WorkbookVisualEdit } from '../shared/edit-schemas'
import {
  allocatePartPath,
  appendRelationship,
  escapeXmlText,
  registerContentTypeOverride,
  relativeTarget,
  relsPathFor,
  resolveRelTarget,
  type MutablePackage,
} from './xlsx-drawing-add'
import {
  parseRelationships,
  partPathForRels,
  removePartOverrides,
  removeRelationshipById,
  type ParsedRelationship,
} from './xlsx-sheets'
import { holdsRelationships } from '@gladoffice/ooxml-repair/opc'
import { PartNames } from '../glad/xlsx-part-names'

export class VisualEditError extends Error {}

// The spreadsheetDrawing namespace is conventionally bound to `xdr:`, but
// openpyxl writes it as the DEFAULT namespace (no prefix) — and the sidecar
// counts anchors by local name, so the index pairing must see those too.
const ANCHOR_PATTERN =
  /<([A-Za-z_][\w.-]*:)?(twoCellAnchor|oneCellAnchor|absoluteAnchor)\b[\s\S]*?<\/\1\2>/g
const ATTRIBUTE_PATTERN = /\s[\w:.-]+="([^"]*)"/g
const CHART_OWNED_RELATIONSHIP_TYPES =
  /\/(?:chartStyle|chartColorStyle|package|oleObject|theme|themeOverride|chartUserShapes|image|externalLink)$/
const CHART_OWNED_PATHS =
  /^xl\/(?:charts|media|embeddings|theme|drawings|externalLinks|oleObjects)\//

/** a whole blip element: its prefix, the prefix of its `embed` and the relationship id */
const EMBEDDED_BLIP =
  /<((?:[\w.-]+:)?)blip\b[^>]*\s([\w.-]+):embed="([^"]+)"[^>]*?(?:\/>|>[\s\S]*?<\/\1blip>)/
const SVG_BLIP_EXT = /<((?:[\w.-]+:)?)ext\b[^>]*>\s*<(?:[\w.-]+:)?svgBlip\b[\s\S]*?<\/\1ext>/

type RemovedAnchorRelationship = {
  readonly id: string
  readonly kind: 'chart' | 'image'
}

type OwnedPartRoot = {
  readonly path: string
  readonly recursive: boolean
}

export async function applyVisualEdits(
  pkg: MutablePackage,
  edits: readonly WorkbookVisualEdit[],
  touchedEntries: Set<string>,
): Promise<void> {
  const byPath = new Map<string, WorkbookVisualEdit[]>()
  for (const edit of edits) {
    const group = byPath.get(edit.drawingPath) ?? []
    group.push(edit)
    byPath.set(edit.drawingPath, group)
  }
  for (const [drawingPath, group] of byPath) {
    if (!(await pkg.has(drawingPath))) {
      throw new VisualEditError(`Workbook is missing ${drawingPath}.`)
    }
    let xml = await pkg.readText(drawingPath)
    // Removals splice text out, so process high indexes first — lower
    // indexes keep their document positions.
    const ordered = [...group].sort((left, right) => right.drawingIndex - left.drawingIndex)
    const seen = new Set<number>()
    const removedRelationships: RemovedAnchorRelationship[] = []
    for (const edit of ordered) {
      if (seen.has(edit.drawingIndex)) {
        throw new VisualEditError('Duplicate edits target the same drawing anchor.')
      }
      seen.add(edit.drawingIndex)
      if (edit.image && !edit.remove) {
        const anchor = [...xml.matchAll(ANCHOR_PATTERN)][edit.drawingIndex]
        const blip = anchor && EMBEDDED_BLIP.exec(anchor[0])
        if (!anchor || !anchor[0].includes(`<${anchor[1] ?? ''}pic`) || !blip)
          throw new VisualEditError('The selected drawing is not an embedded picture.')
        const mediaPath = await allocatePartPath(pkg, 'xl/media/image', '.png')
        pkg.addBinary(
          mediaPath,
          Uint8Array.from(atob(edit.image.base64), (char) => char.charCodeAt(0)),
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
        // Excel draws the SVG version over the embedded picture, so the old one goes too
        const svgExt = SVG_BLIP_EXT.exec(blip[0])?.[0]
        const replacement = anchor[0].replace(blip[0], () =>
          blip[0]
            .replace(`${blip[2]}:embed="${blip[3]}"`, `${blip[2]}:embed="${relId}"`)
            .replace(svgExt ?? '', '')
            .replace(/<((?:[\w.-]+:)?)extLst>\s*<\/\1extLst>/, ''),
        )
        xml = xml.slice(0, anchor.index) + replacement + xml.slice(anchor.index + anchor[0].length)
        removedRelationships.push({ id: blip[3]!, kind: 'image' })
        const svgId = svgExt && /:embed="([^"]+)"/.exec(svgExt)?.[1]
        const rels = parseRelationships(await pkg.readText(relsPath))
        if (svgId && rels.some((rel) => rel.id === svgId))
          removedRelationships.push({ id: svgId, kind: 'image' })
      }
      if (!edit.remove && (edit.text !== undefined || edit.fillColor !== undefined)) {
        xml = applyShapeContent(xml, edit)
      }
      if (edit.remove || edit.anchor) xml = applyOneEdit(xml, edit, removedRelationships)
    }
    if (removedRelationships.length > 0) {
      await cleanupRemovedAnchorRelationships(
        pkg,
        drawingPath,
        xml,
        removedRelationships,
        touchedEntries,
      )
    }
    pkg.write(drawingPath, xml)
    touchedEntries.add(drawingPath)
    await cleanupEmptyDrawingHookup(pkg, drawingPath, xml, touchedEntries)
  }
}

/**
 * Drop relationship rows no longer referenced by the drawing, then collect
 * their unshared package targets. Chart targets recursively own style, color,
 * embedded-workbook, theme-override, user-shape, and image relationships.
 */
async function cleanupRemovedAnchorRelationships(
  pkg: MutablePackage,
  drawingPath: string,
  remainingDrawingXml: string,
  removedRelationships: readonly RemovedAnchorRelationship[],
  touchedEntries: Set<string>,
): Promise<void> {
  const relsPath = relsPathFor(drawingPath)
  if (!(await pkg.has(relsPath))) {
    throw new VisualEditError('The drawing is missing its relationships part.')
  }
  let relsXml = await pkg.readText(relsPath)
  const names = new PartNames(await pkg.paths())
  const roots: OwnedPartRoot[] = []
  const kindsById = new Map<string, RemovedAnchorRelationship['kind']>()
  for (const removed of removedRelationships) {
    const previous = kindsById.get(removed.id)
    if (previous !== undefined && previous !== removed.kind) {
      throw new VisualEditError('One drawing relationship is used by incompatible visuals.')
    }
    kindsById.set(removed.id, removed.kind)
  }
  for (const [relId, kind] of kindsById) {
    // A second anchor can intentionally reuse the same relationship. Removing
    // one anchor must not break the survivor.
    if (xmlHasAttributeValue(remainingDrawingXml, relId)) continue
    const relationship = parseRelationships(relsXml).find((entry) => entry.id === relId)
    if (!relationship) {
      throw new VisualEditError(`The deleted ${kind} has no drawing relationship.`)
    }
    const expectedType = kind === 'chart' ? /\/chart$/ : /\/image$/
    if (!expectedType.test(relationship.type)) {
      throw new VisualEditError(
        `The deleted ${kind} uses an unsupported drawing relationship (${relationship.type}).`,
      )
    }
    const withoutRelationship = removeRelationshipById(relsXml, relId)
    if (withoutRelationship === relsXml) {
      throw new VisualEditError(`The deleted ${kind} relationship could not be removed safely.`)
    }
    relsXml = withoutRelationship
    if (relationship.external) continue
    const targetPath = storedTarget(names, drawingPath, relationship.target)
    if (kind === 'chart') {
      if (!/^xl\/charts\/[^/]+\.xml$/.test(targetPath) || !(await pkg.has(targetPath))) {
        throw new VisualEditError('The deleted chart relationship has an invalid package target.')
      }
      roots.push({ path: targetPath, recursive: true })
    } else if (/^xl\/media\//.test(targetPath) && (await pkg.has(targetPath))) {
      roots.push({ path: targetPath, recursive: false })
    }
  }
  const removedParts = await collectUnreferencedOwnedParts(
    pkg,
    roots,
    new Map([[relsPath, relsXml]]),
  )
  const contentTypesPath = '[Content_Types].xml'
  const originalContentTypes = removedParts.size === 0 ? '' : await pkg.readText(contentTypesPath)
  const contentTypes = removePartOverrides(originalContentTypes, removedParts, await pkg.paths())

  // All validation and relationship-graph reads above complete before the
  // package overlay is mutated, so unsupported chart dependencies fail closed.
  pkg.write(relsPath, relsXml)
  touchedEntries.add(relsPath)
  for (const path of removedParts) pkg.remove(path)
  if (contentTypes !== originalContentTypes) {
    pkg.write(contentTypesPath, contentTypes)
    touchedEntries.add(contentTypesPath)
  }
}

/**
 * Mirrors sheet-delete's relationship closure/retention pass: collect owned
 * descendants, then pull back any target reached from a surviving package part.
 */
async function collectUnreferencedOwnedParts(
  pkg: MutablePackage,
  roots: readonly OwnedPartRoot[],
  relationshipOverrides: ReadonlyMap<string, string> = new Map(),
): Promise<Set<string>> {
  // every path below is a stored entry, from the one lookup (`../media/Image1.png` names
  // the entry stored as xl/media/image1.png; a `.RELS` part belongs to its part too)
  const packagePaths = await pkg.paths()
  const names = new PartNames(packagePaths)
  const closure = new Set<string>()
  const queue = [...roots]
  while (queue.length > 0) {
    const current = queue.pop() as OwnedPartRoot
    if (closure.has(current.path) || !(await pkg.has(current.path))) continue
    closure.add(current.path)
    const childRelsPath = names.find(relsPathFor(current.path))
    if (childRelsPath === undefined) continue
    closure.add(childRelsPath)
    if (!current.recursive) continue
    const childRelationships =
      relationshipOverrides.get(childRelsPath) ?? (await pkg.readText(childRelsPath))
    for (const relationship of parseRelationships(childRelationships)) {
      if (relationship.external) continue
      const targetPath = storedTarget(names, current.path, relationship.target)
      if (
        !CHART_OWNED_RELATIONSHIP_TYPES.test(relationship.type) ||
        !CHART_OWNED_PATHS.test(targetPath)
      ) {
        throw new VisualEditError(
          `The chart carries an unsupported relationship (${relationship.type}) — deletion aborted.`,
        )
      }
      queue.push({ path: targetPath, recursive: true })
    }
  }

  const retained = new Set<string>()
  for (const relsPath of packagePaths) {
    if (!/\.rels$/i.test(relsPath) || closure.has(relsPath)) continue
    const owner = names.find(partPathForRels(relsPath)) ?? partPathForRels(relsPath)
    const relationships = relationshipOverrides.get(relsPath) ?? (await pkg.readText(relsPath))
    for (const relationship of parseRelationships(relationships)) {
      if (relationship.external) continue
      const target = storedTarget(names, owner, relationship.target)
      if (closure.has(target)) retained.add(target)
    }
  }
  const propagate = [...retained]
  while (propagate.length > 0) {
    const source = propagate.pop() as string
    const childRelsPath = names.find(relsPathFor(source))
    if (childRelsPath === undefined || !closure.has(childRelsPath) || retained.has(childRelsPath))
      continue
    retained.add(childRelsPath)
    const childRelationships =
      relationshipOverrides.get(childRelsPath) ?? (await pkg.readText(childRelsPath))
    for (const relationship of parseRelationships(childRelationships)) {
      if (relationship.external) continue
      const target = storedTarget(names, source, relationship.target)
      if (closure.has(target) && !retained.has(target)) {
        retained.add(target)
        propagate.push(target)
      }
    }
  }
  return new Set([...closure].filter((path) => !retained.has(path)))
}

/// The stored entry a relationship target names, else the name the OPC rule resolves.
function storedTarget(names: PartNames, owner: string, target: string): string {
  return names.target(owner, target) ?? resolveRelTarget(owner, target)
}

/**
 * Once the final anchor is gone, remove the worksheet hookup and empty drawing
 * only when the relationship graph is unambiguous and carries no unsupported
 * relationship rows. Otherwise the empty drawing is preserved.
 */
async function cleanupEmptyDrawingHookup(
  pkg: MutablePackage,
  drawingPath: string,
  drawingXml: string,
  touchedEntries: Set<string>,
): Promise<void> {
  const inner = /<(?:[A-Za-z_][\w.-]*:)?wsDr\b[^>]*>([\s\S]*)<\/(?:[A-Za-z_][\w.-]*:)?wsDr>/.exec(
    drawingXml,
  )?.[1]
  if (inner === undefined || inner.trim() !== '') return
  const drawingRelsPath = relsPathFor(drawingPath)
  if ((await pkg.has(drawingRelsPath)) && holdsRelationships(await pkg.readText(drawingRelsPath))) {
    return
  }

  const incoming: {
    owner: string
    relsPath: string
    relationship: ParsedRelationship
  }[] = []
  for (const candidateRelsPath of await pkg.paths()) {
    if (!candidateRelsPath.endsWith('.rels') || candidateRelsPath === drawingRelsPath) continue
    const owner = partPathForRels(candidateRelsPath)
    for (const relationship of parseRelationships(await pkg.readText(candidateRelsPath))) {
      if (!relationship.external && resolveRelTarget(owner, relationship.target) === drawingPath) {
        incoming.push({ owner, relsPath: candidateRelsPath, relationship })
      }
    }
  }
  if (incoming.length !== 1) return
  const incomingReference = incoming[0]
  if (incomingReference === undefined) return
  const { owner, relsPath, relationship } = incomingReference
  if (
    !/^xl\/worksheets\/[^/]+\.xml$/.test(owner) ||
    !/\/drawing$/.test(relationship.type) ||
    relationship.id === undefined ||
    !(await pkg.has(owner))
  ) {
    return
  }
  const worksheetXml = await pkg.readText(owner)
  const hookups = [...worksheetXml.matchAll(/<(?:[\w.-]+:)?drawing\b[^>]*\/>/g)].filter((match) =>
    xmlHasAttributeValue(match[0], relationship.id as string),
  )
  if (hookups.length !== 1 || hookups[0]?.index === undefined) return
  const hookup = hookups[0]
  const withoutHookup =
    worksheetXml.slice(0, hookup.index) + worksheetXml.slice(hookup.index + hookup[0].length)
  if (xmlHasAttributeValue(withoutHookup, relationship.id)) return
  const worksheetRels = await pkg.readText(relsPath)
  const withoutRelationship = removeRelationshipById(worksheetRels, relationship.id)
  if (withoutRelationship === worksheetRels) return
  const contentTypesPath = '[Content_Types].xml'
  const contentTypes = await pkg.readText(contentTypesPath)
  const stripped = removePartOverrides(contentTypes, [drawingPath], await pkg.paths())

  pkg.write(owner, withoutHookup)
  touchedEntries.add(owner)
  // empty only when the reader finds no relationship left (any prefix, comments ignored)
  if (holdsRelationships(withoutRelationship)) {
    pkg.write(relsPath, withoutRelationship)
    touchedEntries.add(relsPath)
  } else {
    pkg.remove(relsPath)
  }
  pkg.remove(drawingPath)
  if (await pkg.has(drawingRelsPath)) pkg.remove(drawingRelsPath)
  if (stripped !== contentTypes) {
    pkg.write(contentTypesPath, stripped)
    touchedEntries.add(contentTypesPath)
  }
}

function xmlHasAttributeValue(xml: string, value: string): boolean {
  for (const match of xml.matchAll(ATTRIBUTE_PATTERN)) {
    if (match[1] === value) return true
  }
  return false
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function applyOneEdit(
  xml: string,
  edit: WorkbookVisualEdit,
  removedRelationships: RemovedAnchorRelationship[],
): string {
  const anchors = [...xml.matchAll(ANCHOR_PATTERN)]
  const match = anchors[edit.drawingIndex]
  if (!match) {
    throw new VisualEditError(
      `Drawing anchor #${edit.drawingIndex} was not found — the file may have changed.`,
    )
  }
  const anchorXml = match[0]
  const p = match[1] ?? ''
  const kind = match[2]
  if (edit.remove) {
    // A chart's graphicFrame anchor cascades: its rel, part, and override
    // are collected here and removed after the drawing XML is final.
    if (anchorXml.includes(`<${p}graphicFrame`)) {
      const relId = /<(?:[A-Za-z_][\w.-]*:)?chart\b[^>]*\br:id="([^"]+)"/.exec(anchorXml)?.[1]
      if (!relId) {
        throw new VisualEditError(
          'This graphic frame is not a chart — deleting it is not supported.',
        )
      }
      removedRelationships.push({ id: relId, kind: 'chart' })
    } else if (anchorXml.includes(`<${p}pic`)) {
      for (const match of anchorXml.matchAll(/\s[\w.-]+:(?:embed|link)="([^"]+)"/g)) {
        const id = match[1]
        if (id !== undefined) removedRelationships.push({ id, kind: 'image' })
      }
    }
    return xml.slice(0, match.index) + xml.slice(match.index + anchorXml.length)
  }
  const anchor = edit.anchor
  if (!anchor) throw new VisualEditError('A visual edit needs a removal or a new anchor.')
  if (kind === 'absoluteAnchor') {
    throw new VisualEditError('This visual uses an absolute anchor — moving it is not supported.')
  }
  const pre = escapeRegExp(p)
  const from =
    `<${p}from><${p}col>${anchor.fromColumn}</${p}col>` +
    `<${p}colOff>${anchor.fromColumnOffset}</${p}colOff>` +
    `<${p}row>${anchor.fromRow}</${p}row>` +
    `<${p}rowOff>${anchor.fromRowOffset}</${p}rowOff></${p}from>`
  let patched = anchorXml.replace(new RegExp(`<${pre}from>[\\s\\S]*?</${pre}from>`), () => from)
  if (patched === anchorXml && !anchorXml.includes(`<${p}from>`)) {
    throw new VisualEditError('Drawing anchor has no from marker — moving it is not supported.')
  }
  if (kind === 'twoCellAnchor') {
    const to =
      `<${p}to><${p}col>${anchor.toColumn}</${p}col>` +
      `<${p}colOff>${anchor.toColumnOffset}</${p}colOff>` +
      `<${p}row>${anchor.toRow}</${p}row>` +
      `<${p}rowOff>${anchor.toRowOffset}</${p}rowOff></${p}to>`
    // An unchanged edge replaces to an identical string, so presence must be
    // checked directly (an NW resize touches only the from marker).
    const withTo = patched.replace(new RegExp(`<${pre}to>[\\s\\S]*?</${pre}to>`), () => to)
    if (withTo === patched && !patched.includes(`<${p}to>`)) {
      throw new VisualEditError('Drawing anchor has no to marker — moving it is not supported.')
    }
    patched = withTo
  }
  if (edit.frameSize) {
    // A rotated shape resized through its AABB: the anchor holds the rotated
    // bounds, so the true frame (first a:ext of the shape's xfrm) must be
    // rewritten alongside or the reload re-derives the old size.
    const ext = `<a:ext cx="${edit.frameSize.width}" cy="${edit.frameSize.height}"/>`
    const withExt = patched.replace(
      /(<a:xfrm\b[^>]*>[\s\S]*?)<a:ext\b[^>]*\/>/,
      (_, head: string) => `${head}${ext}`,
    )
    // An unchanged ext replaces to an identical string, so presence must be
    // checked directly (same caveat as the from/to markers above).
    if (withExt === patched && !/<a:xfrm\b[^>]*>[\s\S]*?<a:ext\b/.test(patched)) {
      throw new VisualEditError(
        'Drawing anchor has no frame extent — resizing it is not supported.',
      )
    }
    patched = withExt
  }
  return xml.slice(0, match.index) + patched + xml.slice(match.index + anchorXml.length)
}

const DRAWINGML = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const FILLS = new Set(['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill'])

/// A shape's text (one paragraph per line, keeping the first paragraph's and run's
/// properties) and solid fill (sheets-agent.md, A file's own tables, shapes and visuals).
function applyShapeContent(xml: string, edit: WorkbookVisualEdit): string {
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
