// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF editor's op catalogue for `gladoffice guide pdf` and the MCP `pdf_apply` schema
 * (docs/spec/pdf-agent.md, Command line and MCP): the in-app tools' own definitions
 * (`@gladoffice/pdf/headless`).
 */
import { TESSDATA_SHA256 } from '@gladoffice/ocr/tessdata'
import { pdfOpCatalogBody } from '@gladoffice/pdf/headless'
import {
  groupExamples,
  FIELD_NOTATION,
  renderGroups,
  withFingerprint,
  type JsonSchema,
  type OpCatalog,
} from '../op-catalog'

let catalog: OpCatalog | undefined

export function pdfOpCatalog(): OpCatalog {
  catalog ??= withFingerprint(pdfOpCatalogBody())
  return catalog
}

const INTRO = [
  'PDF ops (`gladoffice pdf apply <file.pdf> --ops`): a JSON array; every entry has "op". The ops and their fields are the PDF editor AI\'s. A batch runs in order on one document and is strict by default (one rejected op writes nothing); best-effort mode applies the valid ops and reports the rest.',
  'Pages are one-based. Read the form first (`gladoffice pdf read <file.pdf> --json`, detail.fields): pdf_fields_set names a field by its page, fieldIndex and name as listed there. Rectangles are PDF points, origin bottom-left. A picture (signature, background) is a `file` path. A path that does not exist yet is a new PDF: start its batch with pdf_pages_insert_blank or pdf_pages_insert_file.',
  '`pdf read --with all` adds the page sizes, notes and replies, links, images, bookmarks, attachments, decorations, security (permissions, signatures) and accessibility (what a screen reader lacks; pdf_accessibility_set, pdf_ocr, pdf_metadata_set and pdf_field_update mend it); `--find <text>` gives where a phrase is before pdf_redact_text removes it. `--texts` gives every text by id for a translation with pdf_texts_write. Redaction is permanent: ask the user first, and keep the original (`--out`).',
  FIELD_NOTATION,
]

const IN_APP =
  "Text recognition (OCR) of scanned pages runs here: `pdf_ocr` adds a searchable text layer, and `convert` to docx, pptx or txt recognizes scanned pages first (`gladoffice guide pdf ocr`). Removing an image's background runs in the app: with the PDF open in a GladOffice tab, connect with `live_connect` and call `live_tab_execute` with the editor's image cut-out tool (`live_tab_inspect` lists the tab's tools and their fields). Setting or removing a password and digital signing are the user's own steps in the app (Protect), never an op: tell the user, and do not ask for the password. Page labels have no op: `pdf read --with sizes` gives them, and they stay with their pages when pages move."

/** `guide pdf ocr`: a scanned PDF's route to text (docs/spec/pdf-agent.md, OCR without the app). */
export const PDF_OCR_GUIDE = [
  'OCR of a scanned PDF: recognize the text of scanned pages (pictures with no text layer) so they can be searched, copied and converted. It runs here, in this process; no app or browser is needed.',
  '`pdf read` says `empty_reason: "scan"` for such a page. `pdf apply` with `{"op":"pdf_ocr"}` (optional `pages`, `languages` such as ["deu","eng"], at most three) adds an invisible text layer placed over the words; `pdf read` then gives the text and `--find` finds it.',
  "`convert` of a scanned PDF to docx, pptx or txt recognizes its scanned pages first; `--ocr-lang eng+deu` picks the languages (default eng), `--ocr-lang none` turns it off. `image read <picture> --ocr` gives a picture's text with word boxes.",
  `Languages: ${Object.keys(TESSDATA_SHA256).join(', ')}. Each language's data (0.4-3 MB) downloads once from gladoffice.com, is checked against its pinned SHA-256 and kept in the cache folder; offline, set GLADOFFICE_TESSDATA_DIR to a folder with the <lang>.traineddata.gz files.`,
].join('\n')

/** A field's range or choices and its description, from its schema. */
function fieldLine(key: string, field: JsonSchema): string | undefined {
  const parts: string[] = []
  const items = field.items as JsonSchema | undefined
  const bounds = (s: JsonSchema) => {
    const min = s.minimum as number | undefined
    const max = s.maximum as number | undefined
    if (min !== undefined && max !== undefined) return `${min}-${max}`
    if (min !== undefined) return `${min} or more`
    return max !== undefined ? `at most ${max}` : ''
  }
  if (field.enum) parts.push(`one of ${field.enum.join(', ')}`)
  else if (field.type === 'integer' || field.type === 'number') parts.push(bounds(field))
  else if (items && (items.type === 'integer' || items.type === 'number'))
    parts.push(`list of ${bounds(items)}`)
  if (field.description) parts.push(field.description)
  const text = parts.filter(Boolean).join('; ')
  return text ? `      ${key}: ${text}` : undefined
}

/** The guide prints each op's fields with their ranges: the MCP tool's ops name no op (guide("pdf") lists them). */
export function pdfGuideText(group?: string): string {
  const all = pdfOpCatalog()
  const lines = [...INTRO, '']
  if (!group) {
    lines.splice(-1, 0, IN_APP)
    lines.push('Groups (`gladoffice guide pdf <group>` prints one with its fields):')
    for (const g of all.groups) lines.push(`  ${g.name}: ${g.summary ?? ''} (${g.ops.join(', ')})`)
    return lines.join('\n')
  }
  for (const line of renderGroups(all, group)) {
    lines.push(line)
    const op = /^ {2}(\S+) \{/.exec(line)?.[1]
    const schema = op ? all.ops.find((e) => e.op === op)?.schema : undefined
    for (const [key, field] of Object.entries(schema?.properties ?? {}) as [string, JsonSchema][]) {
      const text = fieldLine(key, field)
      if (text) lines.push(text)
    }
  }
  lines.push(...groupExamples(all, group))
  return lines.join('\n')
}
