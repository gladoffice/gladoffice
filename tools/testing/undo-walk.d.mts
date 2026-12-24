// SPDX-License-Identifier: Apache-2.0
type Awaitable<T> = T | Promise<T>
export interface UndoCore {
  /** the document's parts as text (a hash for pixels and bytes) */
  state(): Awaitable<Record<string, string>>
  /** how many steps can be undone (a walk stays under the history's limit) */
  depth(): number
  undo(): unknown
  redo(): unknown
  /** one operation, which may be refused; its name */
  act(random: () => number): Awaitable<string>
}
export function seeded(seed: number): () => number
export function pick<T>(random: () => number, list: readonly T[]): T
export function undoWalk(core: UndoCore, random: () => number, count: number): Promise<void>
