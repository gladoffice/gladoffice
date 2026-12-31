// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { latexToMathML } from '@gladoffice/math-latex/parse'
import type { ArtboardDocument, ImageElement } from '../types'
import { createImage } from '../utils/factory'
import { createQrImage, fitsQr, refreshGenerated } from '../utils/generated'
import { designScaleOf, pageHeight } from '../utils/pages'
import {
  color,
  element,
  elementId,
  locate,
  pageIndex,
  pageRef,
  type DrawnEquation,
  type OpContext,
  type OpRecord,
} from './op-common'

/**
 * The picture ops of the design catalog (docs/spec/agent-editors.md, Comments, generated
 * pictures, paragraphs and table sizes): Insert › QR code, Insert › Equation and Picture Tools ›
 * Remove Background and Smart Upscale. A QR code is drawn here (utils/generated.ts); the others
 * need the browser, so the app makes them before the batch runs (picture-host.ts) and hands
 * them over in the op context; elsewhere those ops are refused.
 */

const NEEDS_APP = 'needs the app: it draws the picture in the browser (the CLI cannot)'
const latex = z.string().trim().min(1).max(4000).describe('the formula in LaTeX')
const place = {
  x: z.number().optional().describe('page px, any'),
  y: z.number().optional().describe('page px, any'),
}
const qrText = z
  .string()
  .min(1)
  .max(2000)
  .refine(fitsQr, 'too long for a QR code: at most 2,331 bytes, 3 for a Chinese character')
const newId = z.string().min(1).optional().describe("the new element's id (unique)")

export const PICTURE_OP_SCHEMAS = {
  addQrCode: z
    .object({
      op: z.literal('addQrCode'),
      page: pageRef,
      text: qrText.describe('what the code holds: a link, a text'),
      color: color.optional().describe('the modules, default #1f232d'),
      background: color.optional().describe('default #ffffff'),
      id: newId,
      ...place,
      width: z.number().min(16).max(20000).optional().describe('px, square'),
    })
    .describe('Insert › QR code: a re-encodable QR picture, centred unless placed. Returns its id'),
  setQrCode: z
    .object({
      op: z.literal('setQrCode'),
      id: elementId,
      text: qrText.optional(),
      color: color.optional(),
      background: color.optional(),
    })
    .describe('Encode a QR code picture again: its text or colours'),
  addEquation: z
    .object({
      op: z.literal('addEquation'),
      page: pageRef,
      latex,
      id: newId,
      ...place,
      height: z.number().min(8).max(20000).optional().describe('px (default: drawn at 40 px type)'),
    })
    .describe(
      'Insert › Equation: a formula from LaTeX, drawn as a transparent picture (in the app only). Returns its id',
    ),
  setEquation: z
    .object({ op: z.literal('setEquation'), id: elementId, latex })
    .describe('Change an equation: drawn again as tall as it was, centred where it was (app only)'),
  removeBackground: z
    .object({ op: z.literal('removeBackground'), id: elementId })
    .describe(
      "Picture Tools › Remove Background: the image editor's cut-out makes the picture's background transparent",
    ),
  upscalePicture: z
    .object({
      op: z.literal('upscalePicture'),
      id: elementId,
      scale: z
        .union([z.literal(1), z.literal(2), z.literal(4)])
        .describe('1 cleans and sharpens at the same size'),
    })
    .describe(
      'Picture Tools › Smart Upscale: more pixels and sharper, in the same box (app only; may take minutes)',
    ),
} as const

type PictureOp = {
  [K in keyof typeof PICTURE_OP_SCHEMAS]: z.infer<(typeof PICTURE_OP_SCHEMAS)[K]>
}[keyof typeof PICTURE_OP_SCHEMAS]

export const PICTURE_NOTES = [
  'addEquation, setEquation and upscalePicture run in the browser: the CLI refuses them. QR codes and removeBackground work everywhere.',
]

/** whether a batch has an op the app prepares before it runs (picture-host.ts) */
export const needsPictures = (ops: unknown[]): boolean =>
  ops.some((raw) => {
    const name = (raw as { op?: unknown } | null)?.op
    return (
      name === 'addEquation' ||
      name === 'setEquation' ||
      name === 'removeBackground' ||
      name === 'upscalePicture'
    )
  })

/** LaTeX the Docs pipeline reads, else the op is refused with the parser's message */
export function checkLatex(source: string): void {
  const out = latexToMathML(source)
  if (!out || 'error' in out)
    throw new OpError(`latex: ${out ? out.error.message : 'nothing to draw'}`)
}

function image(doc: ArtboardDocument, id: string): ImageElement {
  const { el } = element(doc, id)
  if (el.type !== 'image') throw new OpError(`element "${id}" is a ${el.type}, not a picture`)
  return el
}

function newOne(doc: ArtboardDocument, id: string | undefined, el: ImageElement) {
  if (id === undefined) return el
  if (locate(doc, id)) throw new OpError(`element id "${id}" is already used`)
  return Object.assign(el, { id })
}

function drawn(context: OpContext, source: string): DrawnEquation {
  checkLatex(source)
  const picture = context.equations?.get(source)
  if (!picture) throw new OpError(`equations ${NEEDS_APP}`)
  return picture
}

export function applyPictureOp(
  doc: ArtboardDocument,
  op: PictureOp,
  context: OpContext,
): OpRecord & { transparent?: number } {
  switch (op.op) {
    case 'addQrCode': {
      const at = pageIndex(doc, op.page)
      // Insert › QR code's size and colours
      const size = op.width ?? Math.round(240 * designScaleOf(doc))
      const qr = createQrImage(
        { text: op.text, color: op.color ?? '#1f232d', background: op.background ?? '#ffffff' },
        {
          width: size,
          height: size,
          x: op.x ?? Math.round((doc.width - size) / 2),
          y: op.y ?? Math.round((pageHeight(doc, doc.pages[at]) - size) / 2),
        },
      )
      doc.pages[at]!.elements.push(newOne(doc, op.id, qr))
      return { op: op.op, created: qr.id }
    }
    case 'setQrCode': {
      const el = image(doc, op.id)
      if (el.generated?.kind !== 'qr') throw new OpError(`element "${op.id}" is not a QR code`)
      if (op.text === undefined && op.color === undefined && op.background === undefined)
        throw new OpError('give text, color or background')
      el.generated = {
        ...el.generated,
        ...(op.text !== undefined ? { text: op.text } : {}),
        ...(op.color !== undefined ? { color: op.color } : {}),
        ...(op.background !== undefined ? { background: op.background } : {}),
      }
      refreshGenerated(el)
      return { op: op.op, id: el.id }
    }
    case 'addEquation': {
      const at = pageIndex(doc, op.page)
      const picture = drawn(context, op.latex)
      const aspect = picture.width / picture.height
      const height = op.height ?? picture.height
      const width = Math.round(height * aspect)
      const el = createImage({
        src: picture.src,
        width,
        height,
        naturalAspect: aspect,
        equation: op.latex,
        x: op.x ?? Math.round((doc.width - width) / 2),
        y: op.y ?? Math.round((pageHeight(doc, doc.pages[at]) - height) / 2),
      })
      doc.pages[at]!.elements.push(newOne(doc, op.id, el))
      return { op: op.op, created: el.id }
    }
    case 'setEquation': {
      const el = image(doc, op.id)
      if (el.equation === undefined) throw new OpError(`element "${op.id}" is not an equation`)
      const picture = drawn(context, op.latex)
      // the dialog's Update: as tall as it was, centred where it was
      const aspect = picture.width / picture.height
      const width = Math.round(el.height * aspect)
      Object.assign(el, {
        src: picture.src,
        equation: op.latex,
        naturalAspect: aspect,
        x: Math.round(el.x + (el.width - width) / 2),
        width,
      })
      return { op: op.op, id: el.id }
    }
    case 'removeBackground': {
      const el = image(doc, op.id)
      if (!el.src) throw new OpError(`element "${op.id}" has no picture yet`)
      if (!context.cutouts) throw new OpError(`removeBackground ${NEEDS_APP}`)
      if (!context.cutouts.has(el.id))
        throw new OpError(
          `picture "${op.id}" is new in this batch: remove its background in the next one`,
        )
      const cut = context.cutouts.get(el.id)
      if (!cut) throw new OpError(`the cut-out model found no background to remove in "${op.id}"`)
      // the cut-out was made before the batch: an earlier op of it put another picture there
      if (cut.from !== el.src)
        throw new OpError(
          `picture "${op.id}" changed earlier in this batch: remove its background in the next one`,
        )
      el.src = cut.src
      // the cut-out is a plain picture now: no longer an icon, QR code or equation
      delete el.generated
      delete el.equation
      return { op: op.op, id: el.id, transparent: cut.transparent }
    }
    case 'upscalePicture': {
      const el = image(doc, op.id)
      if (!el.src) throw new OpError(`element "${op.id}" has no picture yet`)
      if (!context.upscales) throw new OpError(`upscalePicture ${NEEDS_APP}`)
      const made = context.upscales.get(el.id)
      // made before the batch, from the picture as it was then
      if (made?.from !== el.src)
        throw new OpError(
          `picture "${op.id}" is new or changed earlier in this batch: upscale it in the next one`,
        )
      el.src = made.src
      delete el.generated
      delete el.equation
      return { op: op.op, id: el.id }
    }
  }
}
