// SPDX-License-Identifier: Apache-2.0
// apply_ops' setDocumentInfo (docs/spec/document-info.md, Agents): the shared Office Info op
// (@gladoffice/ooxml-repair/doc-info-op), run through the host's Document properties path,
// alone in its call as importDesignMd is.
import {
  docInfoOpLine,
  runDocInfoOps,
  type DocInfoAccess,
} from '@gladoffice/ooxml-repair/doc-info-op'

export {
  docInfoContextLines as infoContextLines,
  hasDocInfoOp as hasInfoOp,
} from '@gladoffice/ooxml-repair/doc-info-op'
export type AiInfoAccess = DocInfoAccess

/** the op's line in the apply_ops guide */
export const INFO_OP_SIGNATURE = docInfoOpLine('apply_ops', 'get_document_context')

/** An apply_ops call holding setDocumentInfo. */
export const setInfoOps = (
  input: Record<string, unknown>,
  access: AiInfoAccess | undefined,
): Promise<{ output: string } | { error: string }> =>
  runDocInfoOps(input.ops as unknown[], access, {
    call: 'apply_ops',
    dryRun: input.dryRun === true,
  })
