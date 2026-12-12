// SPDX-License-Identifier: Apache-2.0
/**
 * The code element ops of the design catalog (docs/spec/code-layer.md, 8): add a code element
 * and change its script, runtime, params or poster time. DOM-free and Node-free: trust is the
 * app's (surface.ts trusts what `codeScripts` lists once the batch has passed).
 */
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import type { ArtboardDocument, CodeElement } from '../types'
import { CODE_RUNTIMES } from '../code/protocol'
import { codeSrc } from '../code/model'
import { pageHeight } from '../utils/pages'
import { uid } from '../utils/id'
import { boxFields, element, elementId, locate, pageIndex, pageRef, stackIndex } from './op-common'
import type { OpRecord } from './op-common'

/** the longest script an op writes, in characters */
export const MAX_SCRIPT = 256 * 1024

const script = z
  .string()
  .min(1)
  .max(MAX_SCRIPT)
  .describe('the JavaScript: sets glad.render = (t, info) => { … } (guide design code)')
const runtime = z.enum(CODE_RUNTIMES).describe('canvas2d (glad.ctx) or webgl2 (glad.gl)')
const params = z
  .record(z.string(), z.unknown())
  .describe("the script's own JSON values, read as glad.params")
const posterTime = z
  .number()
  .min(0)
  .describe('seconds on the page clock the poster shows and the canvas rests on')

export const CODE_OP_SCHEMAS = {
  addCode: z
    .object({
      op: z.literal('addCode'),
      page: pageRef,
      id: z.string().optional(),
      script,
      runtime: runtime.optional().describe('canvas2d (default) or webgl2'),
      params: params.optional(),
      posterTime: posterTime.optional(),
      ...boxFields,
      index: stackIndex,
    })
    .strict()
    .describe(
      'Add a code element: its script draws on a canvas at the moments the host asks for, sandboxed with no network; half the page, centred, unless x/y/width/height are given. Returns the new id',
    ),
  setCode: z
    .object({
      op: z.literal('setCode'),
      id: elementId,
      script: script.optional(),
      runtime: runtime.optional(),
      params: params.optional().describe('replaces the whole object'),
      posterTime: posterTime.optional(),
    })
    .strict()
    .describe("Change a code element's script, runtime, params or poster time"),
}

type CodeOp = {
  [K in keyof typeof CODE_OP_SCHEMAS]: z.infer<(typeof CODE_OP_SCHEMAS)[K]>
}[keyof typeof CODE_OP_SCHEMAS]

const json = (v: Record<string, unknown>) =>
  JSON.parse(JSON.stringify(v)) as Record<string, unknown>

export function applyCodeOp(doc: ArtboardDocument, op: CodeOp): OpRecord {
  if (op.op === 'addCode') {
    const page = doc.pages[pageIndex(doc, op.page)]!
    if (op.id !== undefined && locate(doc, op.id))
      throw new OpError(`element id "${op.id}" is already used`)
    const width = op.width ?? doc.width / 2
    const height = op.height ?? pageHeight(doc, page) / 2
    const el: CodeElement = {
      id: op.id ?? uid(),
      type: 'code',
      x: op.x ?? (doc.width - width) / 2,
      y: op.y ?? (pageHeight(doc, page) - height) / 2,
      width,
      height,
      rotation: 0,
      opacity: 1,
      src: codeSrc(op.script),
      runtime: op.runtime ?? 'canvas2d',
      ...(op.params ? { params: json(op.params) } : {}),
      seek: true,
      ...(op.posterTime ? { posterTime: op.posterTime } : {}),
    }
    const index =
      op.index === undefined ? page.elements.length : Math.min(op.index, page.elements.length)
    page.elements.splice(index, 0, el)
    return { op: op.op, page: page.id, created: el.id }
  }
  const { el } = element(doc, op.id)
  if (el.type !== 'code') throw new OpError(`"${op.id}" is a ${el.type}, not a code element`)
  if (op.script !== undefined) el.src = codeSrc(op.script)
  if (op.runtime !== undefined) el.runtime = op.runtime
  if (op.params !== undefined) el.params = json(op.params)
  if (op.posterTime !== undefined) el.posterTime = op.posterTime
  el.seek = true
  // the poster shows what the old code drew: B redraws it from the new one
  if (op.script !== undefined || op.runtime !== undefined || op.params !== undefined) {
    delete el.poster
    delete el.posterOf
  }
  return { op: op.op, id: el.id }
}

/** the scripts a batch's code ops write, which the in-app agent trusts (code-layer.md, 4) */
export const codeScripts = (ops: readonly unknown[]): string[] =>
  ops.flatMap((op) => {
    const o = op as { op?: unknown; script?: unknown } | null
    return (o?.op === 'addCode' || o?.op === 'setCode') && typeof o.script === 'string'
      ? [o.script]
      : []
  })

export const CODE_NOTES = [
  'Code elements (addCode, setCode): a script that draws on a canvas, in Design, Slides, Website & App and Video. It runs in a sandboxed worker with no network, no DOM and no wall clock; where it cannot run (PNG, PDF, PPTX, untrusted) its poster shows. Use one only for generative art, particles or shaders a picture or the motion ops cannot make.',
  "The contract: the script runs once (setup), then the host calls glad.render(t, info) for any moment t in seconds, in any order (a scrub goes backwards, an export starts mid-way), so draw t from t alone. info.scroll (0-1, a website page's scroll) and info.flight (0-1, a fly-through's position) are there when the host has them. A returned promise is waited for.",
  "glad gives canvas (an OffscreenCanvas), ctx (canvas2d, scaled so you draw in the element's px) or gl (webgl2), width, height, pixelRatio, params (the element's params), seed and random() (seeded; Math.random is the same). performance.now() and Date.now() are the moment being drawn. Optional: glad.resize = () => …, glad.pointer = (p) => … (a viewer's pointer; never in exports).",
  'Rules: no fetch, import or other address (nothing loads); no GSAP; carry any seekable library inside the script. A script is at most 256 KB. A new script, runtime or params drops the old poster.',
]
