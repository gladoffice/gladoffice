// SPDX-License-Identifier: Apache-2.0
import { arrangeTime, checkScore, type KeptChecks, type MusicDoc } from '@gladoffice/music-core'

/**
 * What several parts of the editor ask of one score after every edit, worked out once. Only the
 * last score's answer is kept, as the undo steps hold many scores.
 */
function once<T>(read: (doc: MusicDoc) => T): (doc: MusicDoc) => T {
  let known = new WeakMap<MusicDoc, { is: T }>()
  return (doc) => {
    let answer = known.get(doc)
    if (!answer) known = new WeakMap([[doc, (answer = { is: read(doc) })]])
    return answer.is
  }
}

const barChecks: KeptChecks = new WeakMap()
export const scoreIssues = once((doc) => checkScore(doc, barChecks))
export const arrangedTime = once(arrangeTime)
