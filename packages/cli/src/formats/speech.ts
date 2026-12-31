// SPDX-License-Identifier: Apache-2.0
/**
 * Offline speech for the CLI and MCP (docs/spec/tts.md, 9): the Node engine of
 * `@gladoffice/tts`, loaded on use, reading the speech files from `GLADOFFICE_TTS_DIR` or
 * the checkout's `packages/tts/files/`.
 */
import { ROBOT, type SpeakRequest, type SpeechEngine, type SpeechResult } from '@gladoffice/tts'
import type { ResolvedSpeech } from '@gladoffice/artboard/agent/op-common'
import { speechRequests } from '@gladoffice/artboard/agent/video-speech'
import { speechFilesDir } from '../resources'
import { CliError, EXIT } from '../result'

const engines = new Map<string, SpeechEngine>()

async function engine(dir: string): Promise<SpeechEngine> {
  const node = await import('@gladoffice/tts/node')
  let speech = engines.get(dir)
  if (!speech) {
    speech = node.nodeSpeech(dir)
    engines.set(dir, speech)
  }
  return speech
}

/** the voice ids `tts` takes */
export { VOICES } from '@gladoffice/tts'

/** the whole speech for `request`, or a CliError when this install has no speech files */
export async function speak(request: SpeakRequest, env: NodeJS.ProcessEnv): Promise<SpeechResult> {
  const dir = speechFilesDir(env)
  // the robot voice reads no files, so it needs no folder
  if (request.voice === ROBOT) return (await engine(dir ?? '')).speakAll(request)
  const speech = dir ? await engine(dir) : undefined
  if (!speech || (await speech.availability()).state !== 'ready')
    throw new CliError(
      EXIT.usage,
      'speech is not available: the speech files are not installed',
      undefined,
      {
        reason: 'unsupported',
        suggestion:
          'run `bun run assets:fetch` in a checkout, or set GLADOFFICE_TTS_DIR to the speech files, or use voice robot, which needs none',
      },
    )
  return speech.speakAll(request)
}

/** the speech a video batch's tts ops ask for (docs/spec/tts.md, 9), made before it runs */
export async function readSpeech(
  ops: readonly unknown[],
  env: NodeJS.ProcessEnv,
): Promise<Map<string, ResolvedSpeech>> {
  const out = new Map<string, ResolvedSpeech>()
  for (const { key, request } of speechRequests(ops))
    if (!out.has(key)) out.set(key, await speak(request, env))
  return out
}
