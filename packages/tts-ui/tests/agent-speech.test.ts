// SPDX-License-Identifier: Apache-2.0
// The in-app agent's speech (docs/spec/tts.md, 9): why a `tts` op is refused.
import { expect, it, vi } from 'vitest'
import type { SpeechAvailability, SpeechEngine, SpeechResult } from '@gladoffice/tts'

const availability = vi.hoisted(() => vi.fn<() => Promise<SpeechAvailability>>())
const speakAll = vi.hoisted(() => vi.fn<SpeechEngine['speakAll']>())
vi.mock('@gladoffice/tts/client', () => ({ speech: { availability, speakAll } }))

import { agentSpeech } from '../src/agent-speech'

it('a file list that cannot be fetched is refused as a failed download', async () => {
  availability.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await expect(agentSpeech({ text: 'hi' })).rejects.toThrow(
    'the speech files could not be downloaded: check the connection and try again',
  )
  availability.mockResolvedValueOnce({ state: 'missing' })
  await expect(agentSpeech({ text: 'hi' })).rejects.toThrow('not available in this build')
})

it('a refusal before the download names the robot voice, which is never refused', async () => {
  availability.mockReset().mockResolvedValueOnce({ state: 'download', bytes: 1e8 })
  await expect(agentSpeech({ text: 'hi' })).rejects.toThrow(/not downloaded.*or use voice robot/)
  speakAll.mockResolvedValueOnce({} as SpeechResult)
  await agentSpeech({ text: 'hi', voice: 'robot' })
  expect(availability).toHaveBeenCalledOnce()
  expect(speakAll).toHaveBeenCalledWith({ text: 'hi', voice: 'robot' }, {})
})

it('a long speech reports each chunk to the run, so the call does not time out', async () => {
  availability.mockResolvedValueOnce({ state: 'ready', bytes: 1 })
  speakAll.mockImplementationOnce(async (_request, options) => {
    options?.onSpoken?.()
    options?.onSpoken?.()
    return {} as SpeechResult
  })
  const progress = vi.fn()
  await agentSpeech({ text: 'hi' }, { signal: new AbortController().signal, progress })
  expect(progress.mock.calls).toEqual([[{ done: 1 }], [{ done: 2 }]])
})
