// SPDX-License-Identifier: Apache-2.0
import type { Channels } from '@gladoffice/audio-core'
import type { FormatId } from '../formats'
import { wholePercents } from '@gladoffice/platform/worker-task'
import { encodePcm } from './pcm'

addEventListener(
  'message',
  async (
    event: MessageEvent<{ id: FormatId; channels: Channels; rate: number; kbps?: number }>,
  ) => {
    try {
      const { id, channels, rate, kbps } = event.data
      // the share encoded, as whole percents
      const progress = wholePercents((share) => postMessage({ progress: share }))
      const bytes = await encodePcm(id, channels, rate, progress, kbps)
      postMessage({ bytes }, { transfer: [bytes.buffer] })
    } catch (error) {
      postMessage({ error: error instanceof Error ? error.message : String(error) })
    }
  },
)
