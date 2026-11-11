// SPDX-License-Identifier: Apache-2.0
/** The parts of a foliate-js book object this package uses (the reader is untyped JS). */

export interface FoliateTocItem {
  label?: unknown
  href?: string
  subitems?: FoliateTocItem[]
}

export interface FoliateSection {
  id?: unknown
  load?(): Promise<string> | string
  createDocument?(): Promise<Document>
  resolveHref?(href: string): string
  linear?: string
}

export interface FoliateBook {
  metadata?: Record<string, unknown>
  sections?: FoliateSection[]
  toc?: FoliateTocItem[]
  rendition?: { layout?: string }
  dir?: string
  getCover?(): Promise<Blob | null | undefined> | Blob | null | undefined
  resolveHref?(
    href: string,
  ):
    | { index: number; anchor?(doc: Document): Element | number | null }
    | null
    | undefined
    | Promise<{ index: number; anchor?(doc: Document): Element | number | null } | null | undefined>
  isExternal?(href: string): boolean
  destroy?(): void
}

/** foliate-js's `makeBook`, loaded on use */
export async function makeBook(file: File): Promise<FoliateBook> {
  const { makeBook } = (await import('./vendor/foliate-js/view.js')) as unknown as {
    makeBook(file: File): Promise<FoliateBook>
  }
  return makeBook(file)
}
