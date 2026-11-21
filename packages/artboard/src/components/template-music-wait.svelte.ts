// SPDX-License-Identifier: Apache-2.0
// A video template's music on its way (docs/spec/video.md, 1, Templates with sound and
// captions): from the moment the template is applied until its clips join the document (a
// library piece rendered, a sound file fetched), the Music lane shows each clip at its place
// as loading, and an export waits for them. Light: in every first open, nothing but state.
import type { ArtboardDocument, AudioClip } from '../types'

/** one apply's music still to come: its clips and the state that applied the template */
export interface MusicWait {
  clips: readonly AudioClip[]
  base: ArtboardDocument
}

class Wait {
  /** the latest apply's music still loading, if any (a later apply replaces it); raw, so
   * `base` stays the history's own state */
  current = $state.raw<MusicWait | null>(null)
}
export const templateMusicWait = new Wait()

let pending: Promise<unknown>[] = []

/** `clips` shown loading from now until `job` settles (it adds them, or gives up) */
export function waitForTemplateMusic(
  clips: readonly AudioClip[],
  base: ArtboardDocument,
  job: Promise<unknown>,
): void {
  if (!clips.length) return
  const wait: MusicWait = { clips, base }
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
