// SPDX-License-Identifier: Apache-2.0
// A website's fields as a .glad file opens: its settings (keepSite) and its semantic fields
// (docs/spec/template-semantics.md, Semantic websites, New fields): a picture's, chart's or
// group's `alt` (a string of at most 2,000 characters) and a page's `post` (well formed, else dropped).
import { cleanPost } from '../site/posts'
import { keepSite } from '../site/settings'
import type { ArtboardDocument } from '../types'
import { forEachElement } from '../utils/pages'

export function keepWebsite(doc: ArtboardDocument): void {
  keepSite(doc)
  for (const page of [...doc.pages, ...(doc.masters ?? []).map((m) => m.page)]) {
    const p = page as { post?: unknown }
    if (p.post !== undefined) {
      const post = cleanPost(p.post)
      if (post) page.post = post
      else delete p.post
    }
    forEachElement(page, (el) => {
      const e = el as { alt?: unknown }
      if (e.alt === undefined) return
      if (/^(image|chart|group)$/.test(el.type) && typeof e.alt === 'string')
        e.alt = e.alt.slice(0, 2000)
      else delete e.alt
    })
  }
}
