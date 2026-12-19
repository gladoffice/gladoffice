// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { ArtboardDocument } from '../types'
import { relayoutChanged } from '../components/responsive/ops'
import { storedMeasure } from '../components/responsive/measure'
import { resolveKind } from '../export/html/kind'
import { isRtlDocument } from '../layout/direction'

/** the page at `index` relaid at the document's width, when it has auto layout (every edit) */
export function relaidOut(doc: ArtboardDocument, index: number): ArtboardDocument {
  const page = doc.pages[index]
  if (!page) return doc
  const kind = resolveKind(doc)
  const laid = relayoutChanged(page, doc.width, storedMeasure, {
    kind: kind === 'app' ? 'app' : 'site',
    designHeight: doc.height,
    // a right-to-left document runs its rows right to left, as its export does
    rtl: isRtlDocument(doc),
  })
  return laid === page ? doc : { ...doc, pages: doc.pages.map((p, i) => (i === index ? laid : p)) }
}
