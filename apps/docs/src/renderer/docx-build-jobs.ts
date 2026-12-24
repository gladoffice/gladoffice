// SPDX-License-Identifier: Apache-2.0
import { saveDocx, type ParsedDocFull, type SaveOptions } from '@gladoffice/docx-engine'
import type { PmNode, SavePlan } from '@gladoffice/docs-core/editor/convert'
import type { AddedFields } from '@gladoffice/docs-core/editor/convert/field-check'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import type { OpenedFontEmbedding } from './font-embed-save'
import { savePass } from './model3d-open'

export interface DocxBuildInput {
  saveBlocks: SavePlan['saveBlocks']
  options: SaveOptions
  pmJson: PmNode
  /** the fields the document holds (field-check.ts) */
  heldFields: string[]
  chartPatches: SavePlan['chartPatches']
  docInfo?: DocInfo | null
  recovery?: boolean
}

export interface DocxBuildRequest extends DocxBuildInput {
  parsed: ParsedDocFull
  /** the fields the document gained since it was opened: asked only when more were written */
  addedFields: () => AddedFields
}

export interface PostedDocxBuild extends DocxBuildInput {
  parsedId: number
  parsed?: ParsedDocFull
  /** left out until the worker asks for it (`added-fields`) */
  addedFields?: AddedFields
}

export type DocxBuildResult =
  | { kind: 'built'; bytes: Uint8Array; fontEmbedding: OpenedFontEmbedding }
  | { kind: 'missing' | 'added-fields' }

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
  if (request.parsed.internal.documentXml.includes('<w:dataBinding')) {
    const { writeDataBindings } = await import('@gladoffice/docs-core/docx-data-binding')
    const { docInfo } = request
    // the Document Properties are written after the save, over the properties parts
    options = {
      ...options,
      documentPass: (xml, pkg) =>
        writeDataBindings(xml, {
          ...pkg,
          write: (path, part) =>
            !(docInfo && path.startsWith('docProps/')) && !!pkg.write?.(path, part),
        }),
    }
  }
  const bytes = await saveDocx(request.parsed, request.saveBlocks, { ...options, paraIds: true })
  // a field the editor does not model, lost, refuses the save; never the recovery copy, which
  // keeps the unsaved edits (docs-source-roundtrip.md, Every field written once)
  if (!request.recovery) {
    const { checkFields } = await import('@gladoffice/docs-core/editor/convert/field-check')
    const { parsed, heldFields, addedFields } = request
    checkFields(parsed.internal.originalBytes, bytes, heldFields, addedFields)
  }
  const withModels = await savePass(bytes, request.pmJson)
  const { repairPackage } = await import('@gladoffice/ooxml-repair')
  const fixed = await repairPackage(withModels, 'docx')
  if (!request.docInfo) return fixed
  const { writeDocInfo } = await import('@gladoffice/ooxml-repair/doc-info-write')
  return writeDocInfo(fixed, 'docx', request.docInfo)
}
