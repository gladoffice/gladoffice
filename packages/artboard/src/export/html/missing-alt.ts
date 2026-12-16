// SPDX-License-Identifier: Apache-2.0
// The website export's missing-alt notice (docs/spec/editors/website-app.md, Semantic HTML
// export; template-semantics.md, Alt text): the pictures whose alt the user never wrote and
// for which the export writes none of its own. Never blocks an export.
import type { ArtboardDocument, CanvasElement, DocKind } from '../../types'
import { resolveKind } from './kind'
import { figureParts } from './figure-parts'

/** roles whose alt the export writes itself (semantic-tags.ts) or leaves empty on purpose */
const AUTOMATIC = new Set(['icon', 'logo', 'qr'])

export interface MissingAlt {
  page: number
  pageName: string
  name: string
}

/** A website's pictures without alt text, in page and layer order; none for other kinds. */
export function missingAlt(doc: ArtboardDocument, kind: DocKind = resolveKind(doc)): MissingAlt[] {
  if (kind !== 'site') return []
  const out: MissingAlt[] = []
  doc.pages.forEach((page, index) => {
    const visit = (elements: readonly CanvasElement[]) => {
      // a figure's caption is its picture's alt (semantic-tags.ts)
      const figure = figureParts(elements.filter((element) => !element.hidden))
      const captioned =
        figure?.kind === 'figure' && figure.caption.text.trim() ? figure.main : undefined
      for (const element of elements) {
        // a decorative element and everything in it is hidden from readers
        if (element.hidden || element.deco) continue
        if (element.type === 'group') visit(element.children)
        else if (
          element.type === 'image' &&
          element.alt === undefined &&
          element !== captioned &&
          // a linked picture is named by its link's destination (semantic-tags.ts linkLabel)
          !element.link &&
          !AUTOMATIC.has(element.role ?? '') &&
          element.generated?.kind !== 'qr'
        )
          out.push({
            page: index,
            pageName: page.name || `Page ${index + 1}`,
            name: element.name?.trim() || '',
          })
      }
    }
    visit(page.elements)
  })
  return out
}

/** `page: picture` names, the first `limit` and a count of the rest; '' when none. */
export function missingAltList(
  found: readonly MissingAlt[],
  picture: string,
  more: (count: number) => string,
  limit = 10,
): string {
  const names = found.slice(0, limit).map((entry) => `${entry.pageName}: ${entry.name || picture}`)
  if (found.length > limit) names.push(more(found.length - limit))
  return names.join(', ')
}
