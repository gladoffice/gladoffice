// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { ArtboardDocument, DocKind } from '../../types'

/** how a document exports when it doesn't say: several landscape pages read as slides */
export function resolveKind(doc: ArtboardDocument): DocKind {
  return doc.kind ?? (doc.pages.length > 1 && doc.width > doc.height ? 'deck' : 'design')
}
