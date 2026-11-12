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

/** the types foliate-js tells a CBZ and an FB2 by (it reads names case-sensitively) */
const TYPES: Record<string, string> = {
  cbz: 'application/vnd.comicbook+zip',
  fb2: 'application/x-fictionbook+xml',
}

/** foliate-js's `makeBook`, loaded on use; `BOOK.CBZ` is a comic as `book.cbz` is */
export async function makeBook(file: File): Promise<FoliateBook> {
  const { makeBook } = (await import('./vendor/foliate-js/view.js')) as unknown as {
    makeBook(file: File): Promise<FoliateBook>
  }
  const type = TYPES[/\.(\w+)$/.exec(file.name)?.[1]?.toLowerCase() ?? '']
  return makeBook(type && type !== file.type ? new File([file], file.name, { type }) : file)
}
