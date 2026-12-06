// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF editor's op catalogue for `gladoffice guide pdf` and the MCP `pdf_apply` schema
 * (docs/spec/pdf-agent.md, Command line and MCP): the in-app tools' own definitions
 * (`@gladoffice/pdf/headless`).
 */
import { signatureOf } from '@gladoffice/platform/op-catalog'
import { pdfOpCatalogBody, PDF_WATERMARK_TOOL } from '@gladoffice/pdf/headless'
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
  if (!catalog) {
    const body = pdfOpCatalogBody()
    const { name: op, description, inputSchema } = PDF_WATERMARK_TOOL
    const schema = inputSchema as JsonSchema
    catalog = withFingerprint({
      domain: body.domain,
      groups: [...body.groups, { name: 'decoration', summary: 'page watermarks', ops: [op] }],
      ops: [
        ...body.ops,
        {
          op,
          group: 'decoration',
          note: description,
          signature: signatureOf(schema),
          schema,
          available: false,
          reason: `${description} In the PDF editor, choose Pages > Watermark.`,
        },
      ],
    })
  }
  return catalog
}

const INTRO = [
  'PDF ops (`gladoffice pdf apply <file.pdf> --ops`): a JSON array; every entry has "op". The ops and their fields are the PDF editor AI\'s. A batch runs in order on one document and is strict by default (one rejected op writes nothing); best-effort mode applies the valid ops and reports the rest.',
  'Pages are one-based. Read the form first (`gladoffice pdf read <file.pdf> --json`, detail.fields): pdf_fields_set names a field by its page, fieldIndex and name as listed there. Rectangles are PDF points, origin bottom-left.',
  '`pdf read --with all` adds the page sizes, notes and replies, links, images, bookmarks, attachments, decorations and security (permissions, signatures); `--find <text>` gives where a phrase is before pdf_redact_text removes it. Redaction is permanent: ask the user first, and keep the original (`--out`).',
  FIELD_NOTATION,
]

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
