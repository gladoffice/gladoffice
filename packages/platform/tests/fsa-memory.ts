// SPDX-License-Identifier: Apache-2.0
// A File System Access directory handle in memory, for the package-folder tests.
import type { DirectoryHandleLike } from '../src/package-folder'

/** A minimal File System Access directory handle over a map. */
export function fsaHandle(name: string): DirectoryHandleLike {
  const children = new Map<string, Uint8Array | DirectoryHandleLike>()
  const handle: DirectoryHandleLike = {
    kind: 'directory',
    name,
    async *values() {
      for (const [child, value] of children)
        yield value instanceof Uint8Array
          ? { kind: 'file' as const, name: child }
          : { kind: 'directory' as const, name: child }
    },
    async getFileHandle(child, options) {
      if (children.has(child) && !(children.get(child) instanceof Uint8Array))
        throw new DOMException('a folder', 'TypeMismatchError')
      if (!children.has(child)) {
        if (!options?.create) throw new DOMException('missing', 'NotFoundError')
        children.set(child, new Uint8Array())
      }
      return {
        kind: 'file' as const,
        name: child,
        async getFile() {
          return new File([(children.get(child) as Uint8Array).slice()], child)
        },
        async createWritable() {
          let pending = new Uint8Array()
          return {
            async write(bytes: Uint8Array<ArrayBuffer>) {
              pending = bytes.slice()
            },
            async close() {
              children.set(child, pending)
            },
          }
        },
      }
    },
    async getDirectoryHandle(child, options) {
      const value = children.get(child)
      if (value && !(value instanceof Uint8Array)) return value
      if (!options?.create || value) throw new DOMException('missing', 'NotFoundError')
      const made = fsaHandle(child)
      children.set(child, made)
      return made
    },
    async removeEntry(child) {
      children.delete(child)
    },
  }
  return handle
}
