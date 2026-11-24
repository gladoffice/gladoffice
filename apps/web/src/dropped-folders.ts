// SPDX-License-Identifier: Apache-2.0
/**
 * A drop's folders (docs/spec/gladdoc.md, Folder form): where the browser hands a dropped
 * folder's handle (Chromium's `getAsFileSystemHandle`), the folder is taken apart from the
 * files, read synchronously while the drop event lasts; elsewhere it stays among the files.
 */
interface DropItem {
  kind: string
  webkitGetAsEntry?(): { isDirectory: boolean; name: string } | null
  getAsFileSystemHandle?(): Promise<unknown>
}

export function splitDrop(transfer: { files: ArrayLike<File>; items?: ArrayLike<DropItem> }): {
  files: File[]
  folders: Promise<unknown>[]
} {
  const folders: Promise<unknown>[] = []
  const names = new Set<string>()
  for (const item of Array.from(transfer.items ?? [])) {
    if (item.kind !== 'file' || !item.getAsFileSystemHandle) continue
    const entry = item.webkitGetAsEntry?.()
    if (!entry?.isDirectory) continue
    folders.push(item.getAsFileSystemHandle())
    names.add(entry.name)
  }
  // a folder also shows as an empty pseudo-file of its name
  const files = Array.from(transfer.files).filter((file) => !names.has(file.name))
  return { files, folders }
}
