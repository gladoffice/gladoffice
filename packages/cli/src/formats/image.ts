// SPDX-License-Identifier: Apache-2.0
/**
 * The picture editor's op catalogue for `gladoffice guide image` and the MCP `image_apply`
 * schema (docs/spec/picture-editor.md, AI → Guide): the same definitions the editor's
 * validator uses (packages/picture-editor/src/agent/catalog.ts).
 */
import { imageOpCatalogBody } from '../../../picture-editor/src/agent'
import { renderGroups, signatureFromSchema, withFingerprint, type JsonSchema, type OpCatalog } from '../op-catalog'

let cached: OpCatalog | undefined
export async function imageOpCatalog(): Promise<OpCatalog> {
  cached ??= withFingerprint(imageOpCatalogBody())
  return cached
}

const INTRO = [
  'Picture ops (`gladoffice image apply --ops`): a JSON array; every entry has "op". A batch is atomic and one undo step in the app.',
  'Layers are numbered from the bottom (#0, as `gladoffice image read <file>` lists them); an op changes the active layer, or the one given as "layer". Adjustments, filters, fills and gradients keep to the selection when there is one. Coordinates are picture pixels from the top-left corner; colours are #rrggbb (foreground and background where allowed).',
  'Field notation: bare = string, n = number, bool = boolean, ? = optional, a|b = one of.',
]

/** The guide prints each op's typed fields and their ranges: the MCP tool lists the ops by name only. */
export function imageGuideText(group?: string): string {
  const catalog = cached ?? withFingerprint(imageOpCatalogBody())
  const typed = {
    ...catalog,
    ops: catalog.ops.map((e) => (e.schema ? { ...e, signature: signatureFromSchema(e.schema) } : e)),
  }
  const lines = [...INTRO, '']
  if (!group) {
    lines.push('Groups (`gladoffice guide image <group>` prints one with its fields):')
    for (const g of catalog.groups) lines.push(`  ${g.name}: ${g.summary ?? ''} (${g.ops.join(', ')})`)
    return lines.join('\n')
  }
  for (const line of renderGroups(typed, group)) {
    lines.push(line)
    // the ranges and choices of each field under its op
    const op = /^ {2}(\S+) \{/.exec(line)?.[1]
    const schema = op ? catalog.ops.find((e) => e.op === op)?.schema : undefined
    for (const [key, field] of Object.entries(schema?.properties ?? {}) as [string, JsonSchema][])
      if (field.description) lines.push(`      ${key}: ${field.description}`)
  }
  const examples = catalog.ops.filter((e) => e.group === group && e.examples?.length).flatMap((e) => e.examples!)
  if (examples.length) lines.push('', 'Examples:', ...examples.map((x) => `  ${x}`))
  return lines.join('\n')
}
