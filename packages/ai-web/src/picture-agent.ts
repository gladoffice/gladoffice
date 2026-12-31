// SPDX-License-Identifier: Apache-2.0
// One picture for an editor's assistant, once the user allowed the call
// (docs/spec/generated-pictures.md, Assistant, CLI and MCP).
import type { AgentProgress } from '@gladoffice/platform'
import {
  makePictures,
  PictureError,
  pictureMaker,
  type PictureProblem,
  type PictureRequest,
} from './pictures'
import { PROVIDER_PROBLEMS } from './provider-problems'

function problemEnglish(problem: PictureProblem): string {
  switch (problem) {
    case 'refused':
      return 'The provider refused this description under its content rules. Do not retry it unchanged.'
    case 'no-picture':
      return 'The provider sent no picture; it may have refused the description.'
    case 'changed':
      return 'The AI settings changed, so nothing was made.'
    default:
      return PROVIDER_PROBLEMS[problem]
  }
}

/**
 * The picture, or why there is none in fixed English for the model; a caller asks its own
 * `signal` first, as a stopped run is answered so too. `request` is made only once a provider
 * is there.
 */
export async function pictureForAgent(
  request: () => Promise<Omit<PictureRequest, 'model' | 'count'>>,
  run: { signal: AbortSignal; progress(progress: AgentProgress): void },
): Promise<{ blob: Blob; by: string; model: string } | { error: string }> {
  // a provider takes up to minutes, and a call silent for 30 seconds is given up (agent-rpc.md)
  const alive = setInterval(() => run.progress({ done: 0, total: 1 }), 10_000)
  try {
    const maker = await pictureMaker()
    if (!maker) return { error: "the user's AI provider makes no pictures" }
    const { model, name: by } = maker
    const [blob] = await makePictures(maker, { ...(await request()), model }, run.signal)
    return { blob: blob!, by, model }
  } catch (error) {
    return {
      error:
        error instanceof PictureError
          ? problemEnglish(error.problem)
          : 'the picture could not be read',
    }
  } finally {
    clearInterval(alive)
  }
}
