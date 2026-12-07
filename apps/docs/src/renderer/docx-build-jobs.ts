// SPDX-License-Identifier: Apache-2.0
import {
  saveDocx,
  type ParsedDocFull,
  type SaveBlock,
  type SaveOptions,
} from '@gladoffice/docx-engine'
import type { PmNode, SavePlan } from '@gladoffice/docs-core/editor/convert'
import type { FieldModel } from '@gladoffice/docs-core/editor/convert/field-model'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import type { OpenedFontEmbedding } from './font-embed-save'
import { savePass } from './model3d-open'

export interface DocxBuildInput {
  saveBlocks: SaveBlock[]
  options: SaveOptions
  pmJson: PmNode
  /** what `pmJson` shows of fields, when `pmJson` holds only what the 3D pass reads */
  fields?: FieldModel
  chartPatches: SavePlan['chartPatches']
  docInfo?: DocInfo | null
}

export interface DocxBuildRequest extends DocxBuildInput {
  parsed: ParsedDocFull
}

export interface PostedDocxBuild extends DocxBuildInput {
  parsedId: number
  parsed?: ParsedDocFull
}

export type DocxBuildResult =
  { kind: 'built'; bytes: Uint8Array; fontEmbedding: OpenedFontEmbedding } | { kind: 'missing' }

/** The same DOCX package passes on either thread. */
export async function runDocxBuild(request: DocxBuildRequest): Promise<Uint8Array> {
  let { options } = request
  if (request.chartPatches.length > 0) {
    const { chartPartPatches } = await import('@gladoffice/docs-core/chart-part-patches')
    const { partXml, partBinary } = await chartPartPatches(request.parsed, request.chartPatches)
    options = {
      ...options,
      ...(partXml ? { partXml: { ...options.partXml, ...partXml } } : {}),
      ...(partBinary ? { partBinary: { ...options.partBinary, ...partBinary } } : {}),
    }
  }
  const bytes = await saveDocx(request.parsed, request.saveBlocks, options)
  // no field lost that the editor did not remove, in the body and around it; else the save
  // refuses (docs-source-roundtrip.md, Every field written once)
  const { checkAroundParts } = await import('@gladoffice/docs-core/editor/convert/around-check')
  const { checkBodyFields } = await import('@gladoffice/docs-core/editor/convert/field-check')
  const { fieldModel } = await import('@gladoffice/docs-core/editor/convert/field-model')
  const fields = request.fields ?? fieldModel(request.pmJson)
  checkAroundParts(request.parsed, bytes, options, fields)
  await checkBodyFields(request.parsed, bytes, fields)
  const withModels = await savePass(bytes, request.pmJson)
  const { repairPackage } = await import('@gladoffice/ooxml-repair')
  const fixed = await repairPackage(withModels, 'docx')
  if (!request.docInfo) return fixed
  const { writeDocInfo } = await import('@gladoffice/ooxml-repair/doc-info-write')
  return writeDocInfo(fixed, 'docx', request.docInfo)
}
