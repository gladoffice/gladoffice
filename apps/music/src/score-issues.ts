// SPDX-License-Identifier: Apache-2.0
import { checkScore, type Issue, type MusicDoc } from '@gladoffice/music-core'

const known = new WeakMap<MusicDoc, Issue[]>()

/** A score's check, made once: the issue list and the player both ask for it after every edit. */
export function scoreIssues(doc: MusicDoc): Issue[] {
  let issues = known.get(doc)
  if (!issues) known.set(doc, (issues = checkScore(doc)))
  return issues
}
