// SPDX-License-Identifier: Apache-2.0
// A video template's music on its way (docs/spec/video.md, 1, Templates with sound and
// captions): from the moment the template is applied until its clips join the document (a
// library piece rendered), the Music lane shows each clip at its place
// as loading, and an export waits for them. Light: in every first open, nothing but state.
import type { ArtboardDocument, AudioClip } from '../types'

/**
 * one apply's music still to come: its clips, the state that applied the template, and the
 * history then (its length and last state)
 */
interface MusicWait {
  clips: readonly AudioClip[]
  base: ArtboardDocument
  depth: number
  before: ArtboardDocument | undefined
}

/**
 * whether the music of `wait` still has a state to join (as components/video/template-music.ts
 * joins it): the applied state is current or in the history, or a sync without an undo step
 * replaced it and no step was made or undone since
 */
const waitJoins = (
  wait: MusicWait,
  doc: ArtboardDocument,
  past: readonly ArtboardDocument[],
): boolean =>
  doc === wait.base ||
  past.includes(wait.base) ||
  (past.length === wait.depth && past.at(-1) === wait.before)

/**
 * the template music clips still on their way that `doc` (with history `past`) shows loading:
 * the latest apply's, while it has a state to join, less those already in the document
 */
export function waitingClips(
  doc: ArtboardDocument,
  past: readonly ArtboardDocument[],
): readonly AudioClip[] {
  const wait = templateMusicWait.current
  if (!wait || !waitJoins(wait, doc, past)) return []
  const have = new Set((doc.audio ?? []).map((c) => c.id))
  return wait.clips.filter((c) => !have.has(c.id))
}

class Wait {
  /** the latest apply's music still loading, if any (a later apply replaces it); raw, so
   * `base` stays the history's own state */
  current = $state.raw<MusicWait | null>(null)
}
const templateMusicWait = new Wait()

let pending: Promise<unknown>[] = []

/**
 * `clips` shown loading from now until `job` settles (it adds them, or gives up); `base` and
 * `past`: the editor's state and history as the apply left them
 */
export function waitForTemplateMusic(
  clips: readonly AudioClip[],
  base: ArtboardDocument,
  past: readonly ArtboardDocument[],
  job: Promise<unknown>,
): void {
  if (!clips.length) return
  const wait: MusicWait = { clips, base, depth: past.length, before: past.at(-1) }
  templateMusicWait.current = wait
  const settled = job.then(
    () => undefined,
    () => undefined,
  )
  pending.push(settled)
  void settled.then(() => {
    pending = pending.filter((p) => p !== settled)
    if (templateMusicWait.current === wait) templateMusicWait.current = null
  })
}

/** resolves once every template's music under way has joined the document or given up */
export async function templateMusicReady(): Promise<void> {
  while (pending.length) await Promise.all(pending)
}
