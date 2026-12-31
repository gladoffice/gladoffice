// SPDX-License-Identifier: Apache-2.0
/**
 * The overwritten bytes over the file as it opened (docs/spec/conversions.md, Unknown files):
 * only what changed is kept, so typing in a large file copies nothing; a save does.
 */
interface Change {
  offset: number
  from: number
  to: number
}

export class HexEdits {
  readonly length: number
  /** one more for every change, an undo and a redo too (`EditorContext.onEdit`) */
  rev = 0
  #file: Uint8Array
  #changed = new Map<number, number>()
  #done: Change[] = []
  #undone: Change[] = []

  constructor(file: Uint8Array) {
    this.#file = file
    this.length = file.length
  }

  at(offset: number): number {
    return this.#changed.get(offset) ?? this.#file[offset]!
  }

  /** `joins`: the second digit of the byte just typed is one undo step with the first */
  set(offset: number, to: number, joins = false): void {
    const last = this.#done.at(-1)
    if (joins && last?.offset === offset) last.to = to
    else this.#done.push({ offset, from: this.at(offset), to })
    this.#undone = []
    this.#put(offset, to)
  }

  /** where the change it took back is, or undefined when there is none */
  undo(): number | undefined {
    const change = this.#done.pop()
    if (!change) return undefined
    this.#undone.push(change)
    this.#put(change.offset, change.from)
    return change.offset
  }

  redo(): number | undefined {
    const change = this.#undone.pop()
    if (!change) return undefined
    this.#done.push(change)
    this.#put(change.offset, change.to)
    return change.offset
  }

  /** a part of the file as it is now, as `Uint8Array.subarray` */
  subarray(start: number, end: number): Uint8Array {
    if (!this.#changed.size) return this.#file.subarray(start, end)
    const part = this.#file.slice(start, end)
    for (let i = 0; i < part.length; i++) part[i] = this.at(start + i)
    return part
  }

  /** the whole file as it is now: its own bytes while nothing differs */
  bytes(): Uint8Array {
    if (!this.#changed.size) return this.#file
    const all = this.#file.slice()
    for (const [offset, byte] of this.#changed) all[offset] = byte
    return all
  }

  #put(offset: number, byte: number) {
    if (byte === this.#file[offset]) this.#changed.delete(offset)
    else this.#changed.set(offset, byte)
    this.rev++
  }
}
