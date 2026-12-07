// SPDX-License-Identifier: Apache-2.0
// A save refused because it would lose a field, in the words the user reads
// (docs/spec/docs-source-roundtrip.md, Every field written once).
import { PARAGRAPH_MARKUP_KEPT } from '@gladoffice/docs-core/editor/convert/field-refusal'
import { t } from '@gladoffice/docs-core/i18n/locale'

/** `error` as the save reports it: a refusal with a known code in the UI language */
export function saveError(error: unknown): unknown {
  const { code } = (error ?? {}) as { code?: string }
  return code === PARAGRAPH_MARKUP_KEPT ? new Error(t('appDocsFieldLost')) : error
}
