// SPDX-License-Identifier: Apache-2.0
// The fields each slides op takes, so a misspelt or unknown one is refused instead of
// silently dropped (docs/spec/agent-editors.md, MCP coverage › Op batches). The pptx-ops
// executor ignores fields it does not read; its op reference (signature, field table,
// examples) is the list, plus the fields its handlers read that the reference leaves out.
import type { OpDoc } from '@gladoffice/pptx-ops/op-docs'
import { closestField, unknownFieldError } from '../op-errors'
import { TEXTS_FIELDS, TEXTS_OP } from './office-texts'
import { FILE_OPS } from './pptx-file-ops'

/** Fields a handler reads that its reference does not name (`tests/slides-op-fields.test.ts` keeps this complete). */
const UNDOCUMENTED: Record<string, readonly string[]> = {
  addBlankSlide: ['layout', 'layoutPath'],
  addChart: ['gridlines', 'gapWidthPct', 'overlapPct', 'catAxisTickOut'],
  addMedia: ['poster', 'name'],
  addModel3d: ['poster', 'name'],
  addPicture: ['name', 'descr'],
  // the copied slide (the app's clipboard; slides apply builds it from `from`)
  pasteSlide: ['bundle', 'png'],
  deleteElement: ['els'],
  reorderElement: ['to'],
  replacePicture: [
    'keepSrcRect',
    'background',
    'group',
    'tileScale',
    'fill',
    'layerBytes',
    'layerExt',
    'keepEffects',
  ],
  setBackground: ['source', 'tile'],
  setSlideLayout: ['layoutPath'],
  setTableStyle: ['rtl'],
  setEffects: ['group'],
  setFont: ['cells'],
  setImageFill: ['group'],
  setParagraphFormat: ['cells'],
  setPictureSrcRect: ['group'],
  setShapeGeometry: ['group'],
  addAnimation: ['durationMs', 'delayMs'],
}

/** The top-level field names of a signature such as `{kind,offset:{x,y},title?} — note`. */
function signatureFields(sig: string): string[] {
  const out: string[] = []
  const shape = sig.split(' — ')[0]!
  let depth = 0
  let token = ''
  const flush = () => {
    const m = /^\s*([A-Za-z_]\w*)\??\s*(?::|$)/.exec(token)
    if (m) out.push(m[1]!)
    token = ''
  }
  for (const ch of shape) {
    if ('{[('.includes(ch)) {
      if (depth === 1) token += ch
      depth++
      if (depth === 1) token = ''
    } else if ('}])'.includes(ch)) {
      depth--
      if (depth === 0) flush()
      else if (depth === 1) token += ch
    } else if (depth === 1 && (ch === ',' || ch === '|')) {
      // `bundle|png` names two fields; `"a"|"b"` after a colon is a value
      if (ch === '|' && /:/.test(token)) token += ch
      else flush()
    } else if (depth >= 1) token += ch
  }
  if (/group (?:children|members)/.test(sig)) out.push('group')
  if (/\babsBox\b/.test(sig)) out.push('absBox')
  return out
}

/** Field names from the reference's field tables, "`x` also accepted" notes and examples. */
function bodyFields(doc: Pick<OpDoc, 'body' | 'examples'>): string[] {
  const out: string[] = []
  let inTable = false
  for (const line of doc.body.split('\n')) {
    const cell = /^\|\s*([^|]*?)\s*\|/.exec(line)?.[1]
    if (cell === undefined) inTable = false
    else if (/^Field$/i.test(cell)) inTable = true
    else if (inTable && !/^-+$/.test(cell))
      for (const name of cell.split(','))
        if (/^`?\w+`?$/.test(name.trim())) out.push(name.trim().replace(/`/g, ''))
  }
  for (const m of doc.body.matchAll(/`(\w+)` also accepted/g)) out.push(m[1]!)
  for (const example of doc.examples) {
    try {
      for (const item of [JSON.parse(example) as unknown].flat())
        if (item && typeof item === 'object') out.push(...Object.keys(item))
    } catch {
      // an example that is not one JSON value names no fields
    }
  }
  return out
}

/** Every op's fields, `op` and `target` included. */
export function slidesOpFields(docs: Record<string, OpDoc>): Map<string, string[]> {
  const fields = new Map<string, string[]>()
  for (const [name, doc] of Object.entries(docs)) {
    const file = FILE_OPS[name]
    const names = [
      'op',
      'target',
      ...signatureFields(file?.sig ?? doc.sig),
      ...bodyFields(doc),
      ...(file ? bodyFields({ body: file.body, examples: [] }) : []),
      ...(UNDOCUMENTED[name] ?? []),
    ]
    fields.set(
      name,
      [...new Set(names)].filter((n) => n !== 'op'),
    )
  }
  fields.set('importDesignMd', ['target', 'markdown'])
  fields.set(TEXTS_OP, TEXTS_FIELDS)
  // setChart's patch fields, from its signature `{patch:{kind?,barDir?,…}}`, under a key no op has
  const patch = /patch:\{([^}]*)\}/.exec(docs.setChart?.sig ?? '')?.[1] ?? ''
  fields.set(
    CHART_PATCH,
    patch
      .split(',')
      .map((f) =>
        f
          .trim()
          .replace(/\?$/, '')
          .replace(/[?:].*$/, ''),
      )
      .filter(Boolean),
  )
  return fields
}

/** The key slidesOpFields stores setChart's patch fields under. */
const CHART_PATCH = 'setChart patch'

/** Why a slides op is refused for its fields, or null: unknown top-level fields, and an unknown setChart patch field. */
export function slidesFieldError(
  op: Record<string, unknown>,
  fields: Map<string, string[]>,
): string | null {
  const name = typeof op.op === 'string' ? op.op : ''
  const own = unknownFieldError(name, op, fields.get(name), (key) => {
    // a chart's gridlines and axis titles are set once it exists
    const patch = name === 'addChart' ? closestField(key, fields.get(CHART_PATCH) ?? []) : undefined
    return patch ? `set it after adding with setChart patch.${patch}` : undefined
  })
  if (own) return own
  if (name === 'setChart' && op.patch && typeof op.patch === 'object') {
    const patch = unknownFieldError(
      CHART_PATCH,
      op.patch as Record<string, unknown>,
      fields.get(CHART_PATCH),
    )
    if (patch) return patch
  }
  return null
}
