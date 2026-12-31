// SPDX-License-Identifier: Apache-2.0
// The assistant's Generative fill (docs/spec/generated-pictures.md, Assistant, CLI and MCP),
// once the user allowed the call. Loaded on first use.
import { pictureForAgent } from '@gladoffice/ai-web/picture-agent'
import type { AgentSurfaceRun } from '@gladoffice/platform/agent-surface'
import type { PictureDoc } from '../doc'
import { selectionFill } from '../generative-fill'
import type { Step } from '../history'
import { batchStep } from './batch-step'

/** The step that added the fill's layer, or why there is none in fixed English. */
export async function fillForAgent(
  doc: PictureDoc,
  prompt: string,
  name: string,
  run: AgentSurfaceRun<unknown>,
): Promise<{ step: Step | null } | { error: string }> {
  const fill = selectionFill(doc)
  if (!fill) return { error: 'nothing is selected: select the area with image_apply first' }
  const made = await pictureForAgent(
    async () => ({ prompt, aspect: fill.aspect, fill: await fill.parts() }),
    run,
  )
  run.check()
  if ('error' in made) return made
  const layer = await fill.layer(made.blob).catch(() => null)
  run.check()
  if (!layer) return { error: 'the picture could not be read' }
  const step = await batchStep(doc, 'generativeFill', async () => fill.add(layer, name), run.commit)
  return { step }
}
