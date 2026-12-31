// SPDX-License-Identifier: Apache-2.0
/**
 * Speech for an in-app agent's `tts` op (docs/spec/tts.md, 9), made by the browser client
 * loaded on use. The agent never starts the first-use download: the person decides about it
 * in the speech dialog, so the op is refused until the files are stored; the refusal names the
 * robot voice, which needs none.
 */
import { ROBOT, type SpeakRequest, type SpeechResult } from '@gladoffice/tts'

export async function agentSpeech(
  request: SpeakRequest,
  run?: { signal: AbortSignal; progress?(progress: { done: number }): void },
): Promise<SpeechResult> {
  const { speech } = await import('@gladoffice/tts/client')
  if (request.voice !== ROBOT) {
    const found = await speech.availability().catch(() => {
      throw new Error(
        'the speech files could not be downloaded: check the connection and try again, or use voice robot',
      )
    })
    if (found.state === 'missing')
      throw new Error('speech is not available in this build: use voice robot')
    if (found.state === 'download')
      throw new Error(
        'the speech files are not downloaded: Insert speech… or Generate narration… downloads them once, or use voice robot',
      )
  }
  // each chunk is reported: a call that is silent for 30 seconds is given up (agent-rpc.md, Long calls)
  let done = 0
  return speech.speakAll(
    request,
    run ? { signal: run.signal, onSpoken: () => run.progress?.({ done: ++done }) } : {},
  )
}
