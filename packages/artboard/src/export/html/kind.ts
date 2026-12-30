// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { ArtboardDocument, DocKind } from '../../types'

/**
 * how a document exports when it doesn't say: several landscape pages read as slides, unless one
 * is folded (docs/spec/leaflets.md, Model): a leaflet at a slide's px to the inch prints too small
 */
export function resolveKind(doc: ArtboardDocument): DocKind {
  if (doc.kind) return doc.kind
  const slides = doc.pages.length > 1 && doc.width > doc.height && !doc.pages.some((p) => p.fold)
  return slides ? 'deck' : 'design'
}
