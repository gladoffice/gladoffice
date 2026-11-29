// SPDX-License-Identifier: Apache-2.0
import type { ImageElement, ShapeElement } from '@gladoffice/artboard/model'
import type { ImportReportItem } from './import-context'

type PictureTarget = ImageElement | ShapeElement

export interface PictureReport {
  index: number
  report: Map<string, ImportReportItem>
}

export interface ImportPicture {
  bytes: () => Uint8Array | undefined
  ext: string
  target: PictureTarget
  context: PictureReport
}

export interface DeferredPicture {
  /** Structured clone keeps this reference to the element in the returned deck. */
  target: PictureTarget
  ext: string
  bytes: Uint8Array | undefined
  slide: number | undefined
}

export const reportKey = (slide: number, code: string) => `${slide}|${code}`

export function note(ctx: PictureReport, code: string, severity: ImportReportItem['severity']) {
  const key = reportKey(ctx.index, code)
  const item = ctx.report.get(key)
  if (item) item.count += 1
  else ctx.report.set(key, { code, severity, slide: ctx.index, count: 1 })
}

export function applyRaster(target: PictureTarget, url: string | null, context?: PictureReport) {
  if (target.type === 'image') target.src = url ?? ''
  else if (url && target.fillImage) target.fillImage.src = url
  else delete target.fillImage
  if (!url && context)
    note(context, target.type === 'image' ? 'picture.metafile' : 'fill.picture', 'lost')
}
