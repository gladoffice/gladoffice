// SPDX-License-Identifier: Apache-2.0
import { wholePercents } from '@gladoffice/platform/worker-task'
import { buffers, effectOnPart, type EffectJob } from './effect-run'

addEventListener('message', async (event: MessageEvent<EffectJob>) => {
  try {
    // the share done, as whole percents
    const progress = wholePercents((share) => postMessage({ progress: share }))
    const channels = await effectOnPart(event.data, progress)
    postMessage({ channels }, { transfer: buffers(channels) })
  } catch (error) {
    postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
})
