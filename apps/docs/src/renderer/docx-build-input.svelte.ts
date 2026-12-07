// SPDX-License-Identifier: Apache-2.0
import { model3dOf } from '@gladoffice/docs-core/model3d/picture'
import { fieldModel } from '@gladoffice/docs-core/editor/convert/field-model'
import type { DocxBuildInput } from './docx-build-jobs'

export function snapshotDocxBuildInput(input: DocxBuildInput): DocxBuildInput {
  // The 3D pass only reads top-level pictures with model attributes; the save's field checks
  // read what the document shows of fields.
  const content = input.pmJson.content?.filter((node) => model3dOf(node.attrs))
  return $state.snapshot({
    ...input,
    fields: input.fields ?? fieldModel(input.pmJson),
    pmJson: { type: 'doc', content },
  })
}
