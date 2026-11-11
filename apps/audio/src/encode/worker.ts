// SPDX-License-Identifier: Apache-2.0
import type { Channels } from '@gladoffice/audio-core'
import type { FormatId } from '../formats'
import { encodePcm } from './pcm'

addEventListener(
  'message',
  async (
    event: MessageEvent<{ id: FormatId; channels: Channels; rate: number; bits: 16 | 24 }>,
  ) => {
    try {
      const { id, channels, rate, bits } = event.data
      const bytes = await encodePcm(id, channels, rate, bits)
      postMessage({ bytes }, { transfer: [bytes.buffer] })
    } catch (error) {
      postMessage({ error: error instanceof Error ? error.message : String(error) })
    }
  },
)
