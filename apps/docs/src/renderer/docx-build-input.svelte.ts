// SPDX-License-Identifier: Apache-2.0
import { model3dOf } from '@gladoffice/docs-core/model3d/picture'
import type { DocxBuildInput } from './docx-build-jobs'

export function snapshotDocxBuildInput(input: DocxBuildInput): DocxBuildInput {
  // The 3D pass only reads top-level pictures with model attributes.
  const content = input.pmJson.content?.filter((node) => model3dOf(node.attrs))
  // the save job adds the options' one function, documentPass, on its own side
  return $state.snapshot({ ...input, pmJson: { type: 'doc', content } }) as DocxBuildInput
}
