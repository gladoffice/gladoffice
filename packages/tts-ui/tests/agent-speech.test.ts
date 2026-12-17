// SPDX-License-Identifier: Apache-2.0
// The in-app agent's speech (docs/spec/tts.md, 9): why a `tts` op is refused.
import { expect, it, vi } from 'vitest'
import type { SpeechAvailability } from '@gladoffice/tts'

const availability = vi.hoisted(() => vi.fn<() => Promise<SpeechAvailability>>())
vi.mock('@gladoffice/tts/client', () => ({ speech: { availability } }))

import { agentSpeech } from '../src/agent-speech'

it('a file list that cannot be fetched is refused as a failed download', async () => {
  availability.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await expect(agentSpeech({ text: 'hi' })).rejects.toThrow(
    'the speech files could not be downloaded: check the connection and try again',
  )
  availability.mockResolvedValueOnce({ state: 'missing' })
  await expect(agentSpeech({ text: 'hi' })).rejects.toThrow('not available in this build')
})
