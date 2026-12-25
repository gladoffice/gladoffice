// SPDX-License-Identifier: Apache-2.0
import type { EditorContext } from './types'

/**
 * What is saved but nobody did: a closed list, for a person's change taken for one of these would
 * be overwritten in silence. Each has its reason in docs/spec/agent-rpc.md (Places).
 */
export type NobodysChange =
  | 'page numbers after layout'
  | '3D poster'
  | 'live draft'
  | 'late template part'
  | 'chart data after its cells'
  | 'sheet zoom'
  | 'format taken by a formula'

/** The changes of one document, counted once for the shell (shell.md, Save state) and the AI. */
export interface DocumentEdits {
  /** The revision the shell saves and recovers by. */
  readonly rev: number
  /** The changes somebody made: the user, or an AI. */
  readonly count: number
  /**
   * Somebody changed the document at `place`, in words for the AI. `COMPARED`: the surface finds
   * the words by comparing its content; null: the place cannot be named.
   */
  changed(place: string | null): void
  nobody(change: NobodysChange): void
  /** Another document stands here now, which the shell knows by itself. */
  replaced(): void
  /** The places changed after `count`; null when one of them has no name or is forgotten. */
  since(count: number): string[] | null
  /** Tells the shell the revision as it is: a converted file is a change from the file. */
  tell(): void
}

export const COMPARED = ''
const KEPT = 1000

export function documentEdits(
  context: Pick<EditorContext, 'onEdit' | 'onDirty'>,
  rev = 0,
): DocumentEdits {
  let count = 0
  let places: (string | null)[] = []
  const tell = () => (context.onEdit ? context.onEdit(rev) : context.onDirty(true))
  const raise = () => {
    rev++
    tell()
  }
  const add = (place: string | null) => {
    count++
    places = [...places.slice(1 - KEPT), place]
  }
  return {
    get rev() {
      return rev
    },
    get count() {
      return count
    },
    changed(place) {
      add(place)
      raise()
    },
    nobody: raise,
    replaced: () => add(null),
    since(from) {
      const made = count - from
      const named = places.slice(places.length - made).filter((place) => place !== null)
      return made <= places.length && named.length === made ? named : null
    },
    tell,
  }
}
