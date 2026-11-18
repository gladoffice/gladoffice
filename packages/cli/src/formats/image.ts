// SPDX-License-Identifier: Apache-2.0
/**
 * The picture editor's op catalogue for `gladoffice guide image` and the MCP `image_apply`
 * schema (docs/spec/image-editor.md, AI → Guide): the same definitions the editor's
 * validator uses (packages/image-editor/src/agent/catalog.ts).
 */
import { imageOpCatalogBody, imageOps, needText, type Need } from '@gladoffice/image-editor/agent'
import { pictureLibrary } from '../resources'
import {
  renderGroups,
  signatureFromSchema,
  withFingerprint,
  type JsonSchema,
  type OpCatalog,
  type OpEntry,
} from '../op-catalog'

const cached = new Map<boolean, OpCatalog>()

/** why the frames ops do not run here (`gladoffice image apply` refuses them with it) */
const FRAMES_REFUSED =
  'the command line opens and saves no animation (GIF, APNG or WebP frames); with the animation open in a GladOffice Image tab, connect it with live_connect and run the op there with live_tab_execute (tool image_apply)'

/** why an op that needs the app's browser, a model or the picture library does not run here */
const needRefused = (need: Need) =>
  `${needText(need)}; with the picture open in a GladOffice Image tab, connect it with live_connect and run the op there with live_tab_execute (tool image_apply)`

/**
 * The catalogue; without the picture library (`pictures` false) the ops that take a library
 * picture are left out (docs/spec/ai.md, Without the picture library).
 */
function catalogFor(pictures: boolean): OpCatalog {
  let catalog = cached.get(pictures)
  if (!catalog) {
    const all = imageOpCatalogBody()
    const needs = new Map(imageOps().flatMap((d) => (d.needs ? [[d.op, d.needs] as const] : [])))
    // the frames ops and the ops that need the app are the app's: the command line opens and
    // saves no animation and runs no model, text drawing or picture library
    const body = {
      ...all,
      ops: all.ops.map((e): OpEntry => {
        if (e.group === 'frames') return { ...e, available: false, reason: FRAMES_REFUSED }
        const need = needs.get(e.op)
        return need ? { ...e, available: false, reason: needRefused(need) } : e
      }),
    }
    const library = new Set([...needs].filter(([, need]) => need === 'library').map(([op]) => op))
    catalog = withFingerprint(
      pictures
        ? body
        : {
            ...body,
            groups: body.groups.map((g) => ({ ...g, ops: g.ops.filter((op) => !library.has(op)) })),
            ops: body.ops.filter((e) => !library.has(e.op)),
          },
    )
    cached.set(pictures, catalog)
  }
  return catalog
}

export async function imageOpCatalog(pictures = pictureLibrary() !== null): Promise<OpCatalog> {
  return catalogFor(pictures)
}

const INTRO = [
  'Picture ops (`gladoffice image apply --ops`): a JSON array; every entry has "op". A batch is atomic and one undo step in the app.',
  'Layers are numbered from the bottom (#0, as `gladoffice image read <file>` lists them); an op changes the active layer, or the one given as "layer". Adjustments, filters, fills and gradients keep to the selection when there is one. Coordinates are picture pixels from the top-left corner; colours are #rrggbb (foreground and background where allowed).',
  'Field notation: bare = string, n = number, bool = boolean, ? = optional, a|b = one of.',
]

/**
 * The guide prints each op's typed fields and their ranges: the MCP tool lists the ops by
 * name only. `pictures`: whether the picture library is here (`catalogFor`).
 */
export function imageGuideText(group?: string, pictures = pictureLibrary() !== null): string {
  const catalog = catalogFor(pictures)
  const typed = {
    ...catalog,
    ops: catalog.ops.map((e) =>
      e.schema ? { ...e, signature: signatureFromSchema(e.schema) } : e,
    ),
  }
  const lines = [...INTRO, '']
  if (!group) {
    lines.push('Groups (`gladoffice guide image <group>` prints one with its fields):')
    for (const g of catalog.groups)
      lines.push(`  ${g.name}: ${g.summary ?? ''} (${g.ops.join(', ')})`)
    return lines.join('\n')
  }
  for (const line of renderGroups(typed, group)) {
    lines.push(line)
    // the ranges and choices of each field under its op (an op of the app only: its fields too,
    // for live_tab_execute)
    const op = /^ {2}(\S+) (?:\{|— )/.exec(line)?.[1]
    const entry = op ? typed.ops.find((e) => e.op === op) : undefined
    if (entry?.available === false) {
      lines.push(`    fields: ${entry.signature.replaceAll('\n', '\n    ')}`)
      if (entry.note) lines.push(`    — ${entry.note}`)
    }
    const schema = entry?.schema
    for (const [key, field] of Object.entries(schema?.properties ?? {}) as [string, JsonSchema][])
      if (field.description) lines.push(`      ${key}: ${field.description}`)
  }
  const examples = catalog.ops
    .filter((e) => e.group === group && e.examples?.length)
    .flatMap((e) => e.examples!)
  if (examples.length) lines.push('', 'Examples:', ...examples.map((x) => `  ${x}`))
  return lines.join('\n')
}
