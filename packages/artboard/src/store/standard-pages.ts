// SPDX-License-Identifier: Apache-2.0
// The editor's side of a website's standard pages (docs/spec/editors/website-app.md,
// Standard pages): the generated pages follow the switches, an edit of one is refused,
// Convert to ordinary page, New article and Post details. The generator loads lazily.
import type { ArtboardDocument, Page } from '../types'
import type { PagePost } from '../site/settings'
import type { StandardPages as Switches } from '../site/settings'
import {
  generatedKind,
  isGenerated,
  keepGenerated,
  missingStandardPages,
  syncStandard,
  today,
  type StandardKind,
} from '../site/standard'
import { uid } from '../utils/id'
import { sameTree } from './same-tree'

/** what the standard pages need of the editor */
interface Host {
  doc: ArtboardDocument
  pageIndex: number
  readonly masterView: unknown
  mapDocument(fn: (doc: ArtboardDocument) => void, opts?: { noHistory?: boolean }): void
  outside(fn: (doc: ArtboardDocument) => void): void
  amendFrom(base: ArtboardDocument, fn: (doc: ArtboardDocument) => void): boolean
  setPageIndex(i: number): void
}

const maker = () => import('../site/standard-make')

export { withoutGenerated } from '../site/standard'

/** the designed pages' count: where a new page goes at the latest (generated pages stay last) */
export const designedCount = (doc: ArtboardDocument) =>
  doc.pages.filter((p) => !isGenerated(p)).length

export class StandardPagesStore {
  /** called when an edit of a generated page is refused (the UI offers Convert) */
  onGeneratedEdit: ((index: number) => void) | null = null
  /** set while the store itself writes generated pages */
  #system = false

  constructor(private readonly host: Host) {}

  /**
   * `next` as an edit of `before` may make it: generated pages kept and in their place;
   * null when the edit changed nothing but a generated page (refused).
   */
  guard(before: ArtboardDocument, next: ArtboardDocument): ArtboardDocument | null {
    if (!this.#system) {
      const kept = keepGenerated(before, next)
      if (!kept) {
        const i = before.pages.findIndex((p, k) => isGenerated(p) && next.pages[k] !== p)
        this.onGeneratedEdit?.(Math.max(0, i))
        return null
      }
      next = kept
    }
    return syncStandard(next)
  }

  /** after a change (or opening): make the wanted generated pages the document lacks */
  changed(quiet: boolean) {
    if (missingStandardPages(this.host.doc).length) void this.#fill(this.host.doc, quiet)
  }

  /** a generated page that is shown is made again from the document as it is now */
  shown() {
    const page = this.host.doc.pages[this.host.pageIndex]
    if (page && generatedKind(page)) void this.#refresh(page.id, generatedKind(page)!)
  }

  #asSystem(fn: (doc: ArtboardDocument) => void, opts?: { noHistory?: boolean }) {
    this.#system = true
    try {
      this.host.mapDocument(fn, opts)
    } finally {
      this.#system = false
    }
  }

  /**
   * Add the generated pages `base` wants as part of the step that made `base` (or without a
   * step, when it came without one).
   */
  async #fill(base: ArtboardDocument, quiet: boolean) {
    let pages: Page[]
    try {
      pages = await (await maker()).makeStandard(base, missingStandardPages(base))
    } catch (e) {
      console.error('standard pages', e)
      return
    }
    const add = (d: ArtboardDocument) => {
      const want = new Set(missingStandardPages(d))
      for (const page of pages) if (want.has(generatedKind(page)!)) d.pages.push(page)
      d.pages = syncStandard(d).pages
    }
    if (quiet || !this.host.amendFrom(base, add))
      if (missingStandardPages(this.host.doc).length) this.#asSystem(add, { noHistory: true })
  }

  async #refresh(id: string, kind: StandardKind) {
    const [page] = await (await maker()).makeStandard(this.host.doc, [kind])
    const at = this.host.doc.pages.findIndex((p) => p.id === id)
    if (!page || at < 0 || sameTree(page, this.host.doc.pages[at])) return
    this.#asSystem(
      (d) => {
        const k = d.pages.findIndex((p) => p.id === id)
        if (k >= 0) d.pages[k] = page
      },
      { noHistory: true },
    )
  }

  /** the two switches (Website settings, the pages bar's Standard pages): one undo step */
  setSwitches(on: Switches | undefined) {
    this.host.mapDocument((d) => {
      const site = { ...d.site }
      if (on && (on.article || on.lists)) site.standardPages = on
      else delete site.standardPages
      if (Object.keys(site).length) d.site = site
      else delete d.site
    })
  }

  /** Convert to ordinary page: the generated page keeps its look and becomes editable */
  convert(index: number) {
    const kind = generatedKind(this.host.doc.pages[index] ?? {})
    if (!kind) return
    const id = uid()
    const day = today()
    this.#asSystem((d) => {
      const page = d.pages[index]!
      page.id = id
      delete page.generated
      page.role = kind === 'blog' ? 'archive' : kind === 'article' ? 'article' : 'not-found'
      if (kind === 'article') page.post ??= { date: day, slug: '' }
      else delete page.post
    })
    const at = this.host.doc.pages.findIndex((p) => p.id === id)
    if (at >= 0) this.host.setPageIndex(at)
  }

  /** New article: an ordinary post page after the current page, shown */
  async addArticle() {
    if (this.host.masterView) return
    const page = await (await maker()).makeArticle(this.host.doc, uid())
    const at = Math.min(this.host.pageIndex + 1, designedCount(this.host.doc))
    this.host.mapDocument((d) => {
      d.pages.splice(at, 0, page)
    })
    this.host.setPageIndex(at)
  }

  /** before the website goes out: each article gets its address for good. No edit: undoing one
   * does not move an article on the web */
  async namePosts() {
    if (this.host.masterView || !this.host.doc.pages.some((page) => page.post)) return
    const { postNames, setPostNames } = await import('../site/post-names')
    const names = postNames(this.host.doc)
    if (names.size) this.host.outside((d) => setPostNames(d, names))
  }

  /** Post details: the page's post and its category, date, author and tags, one undo step */
  async setPost(index: number, post: PagePost | undefined) {
    const page = this.host.doc.pages[index]
    if (!page || isGenerated(page)) return
    const next = (await maker()).withPost(page, post)
    this.host.mapDocument((d) => {
      const k = d.pages.findIndex((p) => p.id === page.id)
      if (k >= 0) d.pages[k] = next
    })
  }
}
