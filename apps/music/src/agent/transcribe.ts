// SPDX-License-Identifier: Apache-2.0
/**
 * `transcribeAudio` in the editor's AI panel (docs/spec/music/hum.md, Agent and command line
 * › In the editor's AI panel): a take attached to the message, checked in the command
 * line's order, read to mono by the command line's reader, heard in Record melody's
 * Worker and written with the op's options. Loaded on first use.
 */
import type { AgentHostPort } from '@gladoffice/platform'
import type { AgentSurfaceRun } from '@gladoffice/platform/agent-surface'
import { readRunAttachment } from '@gladoffice/platform/agent-attachment'
import {
  MAX_HUM_BYTES,
  isLosslessAudio,
  notHumAudio,
  readHumAudio,
} from '@gladoffice/audio-core/hum-audio'
import type { MusicDoc, MusicOp } from '@gladoffice/music-core'
import { hearTake } from '../hum/hear'

/** The ops the attached take stands for; throws the refusal, said as the command line says it. */
export async function transcribeAttached<T>(
  doc: MusicDoc,
  read: AgentHostPort['readAttachment'] | undefined,
  run: AgentSurfaceRun<T>,
  op: Extract<MusicOp, { op: 'transcribeAudio' }>,
): Promise<object[]> {
  const hum = await import('@gladoffice/music-core/hum')
  // the destination first: a mistyped section or track is said before the file is read
  const target = hum.humTargetError(doc, hum.transcribeTarget(doc, op))
  if (target) throw new Error(target)
  const source = await readRunAttachment(read, run, op.file, ['wav', 'flac'])
  run.signal.throwIfAborted()
  const { name, bytes } = source
  if (!isLosslessAudio(bytes.subarray(0, 12))) throw notHumAudio(name)
  if (bytes.byteLength > MAX_HUM_BYTES)
    throw new Error(`${name} is larger than ${MAX_HUM_BYTES / 2 ** 20} MiB.`)
  const { samples, sampleRate } = readHumAudio(bytes, name, {
    maxSeconds: hum.MAX_HUM_SECONDS,
    maxSamples: hum.MAX_HUM_SAMPLES,
  })
  if (samples.length > hum.MAX_HUM_SECONDS * sampleRate)
    throw new Error(
      `${name} is longer than ${hum.MAX_HUM_SECONDS / 60} minutes; hum to score hears one melody line at a time.`,
    )
  const notes = await hearTake(samples, sampleRate, run.signal)
  run.signal.throwIfAborted()
  const ops = hum.transcribeHeard(doc, op, { notes }).ops
  if (!ops.length) throw new Error(`No melody was heard in ${name}.`)
  return ops
}
