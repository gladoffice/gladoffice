// SPDX-License-Identifier: Apache-2.0
import { arrange, checkScore, type MusicDoc } from '@gladoffice/music-core'

/**
 * What several parts of the editor ask of one score after every edit, worked out once. Only the
 * last score's answer is kept: the undo steps hold many scores, and an arrangement is large.
 */
function once<T>(read: (doc: MusicDoc) => T): (doc: MusicDoc) => T {
  let known = new WeakMap<MusicDoc, { is: T }>()
  return (doc) => {
    let answer = known.get(doc)
    if (!answer) known = new WeakMap([[doc, (answer = { is: read(doc) })]])
    return answer.is
  }
}

export const scoreIssues = once(checkScore)
export const arrangementOf = once(arrange)
