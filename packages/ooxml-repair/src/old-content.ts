// SPDX-License-Identifier: Apache-2.0
// What Office writes beside the content about the content, and no other writer keeps up to
// date: once the content changed it tells of what was there before (docs/spec/
// office-hidden-data.md, Every changed save).
import { relType, resolveTarget } from './opc'
import type { Kind } from './package'
import { attr, children, decode, localName, parse, removeEl, serialize, walk, type El } from './xml'

/** The package being saved; a part that is not there reads as nothing. */
interface PackageParts {
  read(name: string): Promise<string | undefined>
  write(name: string, xml: string): void
  remove(name: string): Promise<void>
}

const APP_LISTS = new Set(['TitlesOfParts', 'HeadingPairs', 'HLinks'])

/** `app.xml`'s lists of the content: slide titles, sheet names, headings and links. */
export function dropContentLists(app: El): void {
  for (const el of children(app)) if (APP_LISTS.has(localName(el))) removeEl(el)
}

/** The folder Excel last saved the workbook in (`x15ac:absPath`). */
export const savedFolders = (workbook: El): El[] =>
  walk(workbook).filter((el) => localName(el) === 'absPath')

const WRAPPERS = new Set(['AlternateContent', 'Choice', 'absPath'])

export function dropSavedFolders(workbook: El): void {
  for (const el of savedFolders(workbook)) {
    const block = el.parent?.parent
    const alone = block && walk(block).every((k) => WRAPPERS.has(localName(k)))
    removeEl(alone && localName(block) === 'AlternateContent' ? block : el)
  }
}

/** Drop the package's thumbnail, `dropContentLists` and, in a workbook, `dropSavedFolders`. */
export async function dropOldContent(pkg: PackageParts, kind: Kind): Promise<void> {
  const edit = async (name: string | undefined, change: (root: El) => void) => {
    const xml = name && (await pkg.read(name))
    const doc = xml ? parse(xml) : null
    if (!doc) return
    change(doc.root)
    if (doc.root.dirty) pkg.write(name!, doc.head + serialize(doc.root) + xml!.slice(doc.root.e))
  }
  const named: Record<string, string> = {}
  const gone: string[] = []
  await edit('_rels/.rels', (root) => {
    for (const rel of children(root)) {
      if (attr(rel, 'TargetMode') === 'External') continue
      const type = relType(attr(rel, 'Type') ?? '')
      const part = resolveTarget('_rels/.rels', decode(attr(rel, 'Target') ?? ''))
      named[type] ??= part
      if (type !== 'thumbnail') continue
      removeEl(rel)
      gone.push(part)
    }
  })
  for (const part of gone) await pkg.remove(part)
  await edit(named['extended-properties'], dropContentLists)
  if (kind === 'xlsx') await edit(named.officeDocument, dropSavedFolders)
}

/** `dropOldContent` for a package held as its parts by name. */
export const dropOldContentFrom = (parts: Map<string, Uint8Array>, kind: Kind): Promise<void> =>
  dropOldContent(
    {
      read: async (name) => {
        const bytes = parts.get(name)
        return bytes && new TextDecoder().decode(bytes)
      },
      write: (name, xml) => void parts.set(name, new TextEncoder().encode(xml)),
      remove: async (name) => void parts.delete(name),
    },
    kind,
  )
