// SPDX-License-Identifier: Apache-2.0
// A template as the style engine takes it, for the gallery's styled cards (docs/spec/
// editors.md, Style panel and picker › Gallery style bar): its pages as they are (the
// worker gets a copy), with the document kind its category gives.
import type { ArtboardDocument, Template } from '../types'
import { createDocument } from '../utils/factory'
import { docKindFor } from '../utils/pages'

const docs = new WeakMap<Template, ArtboardDocument>()

/** one document per template object, so the worker is sent each template once */
export function templatePreviewDoc(template: Template): ArtboardDocument {
  let doc = docs.get(template)
  if (!doc) {
    doc = {
      ...createDocument({ name: template.name, width: template.width, height: template.height }),
      pages: template.pages,
      kind: docKindFor(template.category),
    }
    docs.set(template, doc)
  }
  return doc
}
