// SPDX-License-Identifier: Apache-2.0
// A .gladsheet's Info (docs/format/gladsheet.md, Info): workbook.json's `info` written back into
// docProps/core.xml on decoding, and the workbook's Info read without decoding its sheets.
import {
  attr,
  dec,
  el,
  kidsEl,
  lfEntries,
  parseRels,
  prettyXml,
  resolveTarget,
  shortOf,
  type Rel,
} from '@gladoffice/gladformat'
import type { Metadata } from '@gladoffice/gladformat/metadata'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { newCoreWith, putCoreInfo, storedDocInfo } from '@gladoffice/ooxml-repair/doc-info-lift'
import { GladsheetError } from './errors'
import { isTextEntry, partEntry } from './files'
import { relsXml } from './read-xlsx'
import { readWorkbookJson } from './workbook'
import { parseXml } from './xml'
import type { GladsheetFiles } from './index'

const CORE_REL =
  'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties'
const CORE_TYPE = 'application/vnd.openxmlformats-package.core-properties+xml'

const packageRels = (xml: string | undefined): Rel[] =>
  xml
    ? parseRels(xml, '_rels/.rels', (message) => {
        throw new GladsheetError('xml', message, partEntry('_rels/.rels'))
      })
    : []
/** the part a package relationship of the short type `short` points to */
const packagePart = (rels: Rel[], short: string): string | undefined => {
  const rel = rels.find((r) => !r.external && shortOf(r.type) === short)
  return rel && resolveTarget('', rel.target)
}

/**
 * The package parts with `info` written into `docProps/core.xml`, the part made, with its
 * relationship and content type, when the workbook has none (`binary`: the binary parts).
 */
export function partsWithInfo(
  parts: Map<string, string>,
  binary: Map<string, string>,
  info: Metadata | undefined,
): Map<string, string> {
  if (!info) return parts
  const out = new Map(parts)
  const rels = packageRels(out.get('_rels/.rels'))
  const named = packagePart(rels, 'core-properties')
  const core = named ?? 'docProps/core.xml'
  const text = out.get(core)
  if (text !== undefined) {
    const root = parseXml(text, partEntry(core))
    putCoreInfo(root, info)
    out.set(core, prettyXml(root))
    return out
  }
  const made = binary.has(core) ? undefined : newCoreWith(info)
  if (!made) return parts
  out.set(core, prettyXml(made))
  if (!named) {
    let n = rels.length + 1
    while (rels.some((r) => r.id === `rId${n}`)) n++
    out.set(
      '_rels/.rels',
      relsXml([...rels, { id: `rId${n}`, type: CORE_REL, target: core, external: false }]),
    )
  }
  const ct = parseXml(out.get('[Content_Types].xml')!, partEntry('[Content_Types].xml'))
  if (!kidsEl(ct).some((e) => attr(e, 'PartName') === '/' + core))
    ct.kids.push(
      el('Override', [
        ['PartName', '/' + core],
        ['ContentType', CORE_TYPE],
      ]),
    )
  out.set('[Content_Types].xml', prettyXml(ct))
  return out
}

/** The workbook's Info; throws GladsheetError as the reader does on a bad workbook.json. */
export function readGladsheetInfo(entries: GladsheetFiles): DocInfo {
  const files = lfEntries(entries, isTextEntry)
  const json = files.get('workbook.json')
  if (!json) throw new GladsheetError('missing', 'no workbook.json', 'workbook.json')
  const meta = readWorkbookJson(dec(json))
  const text = (part: string) => {
    const bytes = files.get(partEntry(part))
    return bytes ? dec(bytes) : undefined
  }
  const rels = packageRels(text('_rels/.rels'))
  const root = (short: string, usual: string) => {
    const part = packagePart(rels, short) ?? usual
    const xml = text(part)
    return xml === undefined ? undefined : parseXml(xml, partEntry(part))
  }
  return storedDocInfo(
    meta.info,
    root('core-properties', 'docProps/core.xml'),
    root('extended-properties', 'docProps/app.xml'),
  )
}
