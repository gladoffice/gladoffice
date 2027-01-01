// SPDX-License-Identifier: Apache-2.0
// Record script as animation (docs/spec/svg-record.md): what the app, the in-app assistant and
// the command line share. Each brings the page that runs the script.
import { msg, type TranslationMessage } from '../i18n'
import '../i18n/en-late'
import { savedArtwork } from '../io/svg-file'
import type { Project } from '../model/types'
import { withRecording } from './apply'
import { asRecording, LAYER_KEY, MAX_ADDED } from './protocol'

/** Runs the scripts of `svg` in the content page `svg-record`; its answer, unchecked. */
export type ScriptRunner = (svg: string) => Promise<unknown>

/** The drawing at rest, scripts included, each layer's element carrying its id. */
export function recordedMarkup(project: Project): string {
  const nodes = Object.fromEntries(
    Object.entries(project.nodes).map(([id, node]) => [
      id,
      node.type === 'foreign'
        ? {
            ...node,
            markup: node.markup.replace(/^<[\w:-]+/, (tag) => `${tag} ${LAYER_KEY}="${id}"`),
          }
        : { ...node, attrs: { ...node.attrs, [LAYER_KEY]: id } },
    ]),
  )
  return savedArtwork({ ...project, nodes, tracks: [] })
}

/** What became of the script, said to the user; `project` is absent when nothing did. */
export interface ScriptRecorded {
  project?: Project
  moves: boolean
  /** how it plays, then what was lost */
  messages: [TranslationMessage, ...TranslationMessage[]]
}

/**
 * The drawing moving as its own script moves it, without the script. `latest` gives the
 * drawing to change once the script has run, when it may have been edited meanwhile.
 */
export async function recordScript(
  project: Project,
  run: ScriptRunner,
  latest: () => Project = () => project,
): Promise<ScriptRecorded> {
  const recording = asRecording(await run(recordedMarkup(project)))
  if (!recording) throw new Error('the script did not let itself be recorded')
  const applied = withRecording(latest(), recording)
  if (!applied) return { moves: false, messages: [msg('record.nothing')] }
  const moves = applied.span.frames > 0
  const seconds = Math.round(applied.project.duration / 100) / 10
  return {
    project: applied.project,
    moves,
    messages: [
      msg(`record.${moves ? applied.span.kind : 'static'}`, { seconds }),
      ...applied.losses.map((loss) => msg(`record.lost.${loss}`, { count: MAX_ADDED })),
    ],
  }
}
