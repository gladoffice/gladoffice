// SPDX-License-Identifier: Apache-2.0
/**
 * Offline speech for the CLI and MCP (docs/spec/tts.md, 9): the Node engine of
 * `@gladoffice/tts`, loaded on use, reading the speech files from `packages/tts/files/` or
 * from `GLADOFFICE_TTS_DIR`. Without the files the command says so.
 */
import type { SpeakRequest, SpeechEngine, SpeechResult } from '@gladoffice/tts'
import type { ResolvedSpeech } from '@gladoffice/artboard/agent/op-common'
import { speechRequests } from '@gladoffice/artboard/agent/video-speech'
import { CliError, EXIT } from '../result'

async function engine(env: NodeJS.ProcessEnv): Promise<SpeechEngine> {
  const node = await import('@gladoffice/tts/node')
  const dir = env.GLADOFFICE_TTS_DIR
  return dir ? node.nodeSpeech(dir) : node.speech
}

/** the voice ids `tts` takes */
export { VOICES } from '@gladoffice/tts'

/** the whole speech for `request`, or a CliError when this install has no speech files */
export async function speak(request: SpeakRequest, env: NodeJS.ProcessEnv): Promise<SpeechResult> {
  const speech = await engine(env)
  if ((await speech.availability()).state !== 'ready')
    throw new CliError(
      EXIT.usage,
      'speech is not available: the speech files are not installed',
      undefined,
      {
        reason: 'unsupported',
        suggestion:
          'run `bun run assets:fetch` in a checkout, or set GLADOFFICE_TTS_DIR to the speech files',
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
