// SPDX-License-Identifier: Apache-2.0
// svg_apply's recordScript (docs/spec/svg-record.md): View › Record script as animation as an
// op. The surfaces hand over the page that runs the script: a hidden frame in the app, a local
// Chrome on the command line.
import { translate } from '../i18n'
import { hasOwnScript } from '../io/svg-script'
import type { Project } from '../model/types'
import type { ScriptRunner } from '../record/record'
import type { Imported } from './lottie-op'

/** the drawing a batch's recordScript op makes, by the op's index */
export async function recordBatch(
  project: Project,
  ops: unknown[],
  run: ScriptRunner | undefined,
): Promise<Map<number, Imported>> {
  const index = ops.findIndex((raw) => (raw as { op?: unknown } | null)?.op === 'recordScript')
  return index < 0 ? new Map() : new Map([[index, await recordOne(project, index, run)]])
}

async function recordOne(project: Project, index: number, run?: ScriptRunner): Promise<Imported> {
  if (index > 0) return { error: 'recordScript comes first in its batch: put the others after it' }
  if (!hasOwnScript(project)) return { error: 'the drawing has no script of its own' }
  if (!run) return { error: 'recordScript cannot run here' }
  try {
    const { recordScript } = await import('../record/record')
    const made = await recordScript(project, run)
    return {
      project: made.project ?? project,
      warnings: made.messages.map(({ key, vars }) => translate('en', key, vars)),
    }
  } catch (error) {
    return { error: `the script could not be recorded: ${(error as Error).message}` }
  }
}
