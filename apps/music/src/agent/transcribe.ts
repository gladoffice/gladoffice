// SPDX-License-Identifier: Apache-2.0
/**
 * `transcribeAudio` in the editor's AI panel (docs/spec/music/hum.md, Agent and command line
 * › In the editor's AI panel): a take attached to the message, checked in the command
 * line's order, read to mono and heard in Record melody's Worker, and written with the op's
 * options. The surface keeps the call alive and gives it its deadline (`longCall`); every
 * wait here ends with it. Loaded on first use, with what it needs.
 */
import type { AgentHostPort } from '@gladoffice/platform'
import type { AgentSurfaceRun } from '@gladoffice/platform/agent-surface'
import { readRunAttachment } from '@gladoffice/platform/agent-attachment'
import { untilAborted } from '@gladoffice/platform/worker-task'
import { MAX_HUM_BYTES, isLosslessAudio, notHumAudio } from '@gladoffice/audio-core/hum-audio'
import type { MusicDoc, MusicOp } from '@gladoffice/music-core'
import {
  clickedBpm,
  humTargetError,
  transcribeHeard,
  transcribeTarget,
} from '@gladoffice/music-core/hum'
import { hearFile } from '../hum/hear'
import type { LongCall } from './surface'

/** The ops the attached take stands for; throws the refusal, said as the command line says it. */
export async function transcribeAttached<T>(
  doc: MusicDoc,
  read: AgentHostPort['readAttachment'] | undefined,
  run: AgentSurfaceRun<T>,
  op: Extract<MusicOp, { op: 'transcribeAudio' }>,
  call: Pick<LongCall, 'signal' | 'progress'>,
): Promise<object[]> {
  // the destination first: a mistyped section or track is said before the file is read
  const target = humTargetError(doc, transcribeTarget(doc, op))
  if (target) throw new Error(target)
  const { signal } = call
  // a read that never ends still ends with the call
  const { name, bytes } = await untilAborted(
    readRunAttachment(read, run, op.file, ['wav', 'flac']),
    signal,
  )
  if (!isLosslessAudio(bytes.subarray(0, 12))) throw notHumAudio(name)
  if (bytes.byteLength > MAX_HUM_BYTES)
    throw new Error(`${name} is larger than ${MAX_HUM_BYTES / 2 ** 20} MiB.`)
  const notes = await hearFile(bytes, name, {
    signal,
    progress: (share) => call.progress(Math.round(share * 10)),
    bpm: clickedBpm(op),
  })
  signal.throwIfAborted()
  const ops = transcribeHeard(doc, op, { notes }).ops
  if (!ops.length) throw new Error(`No melody was heard in ${name}.`)
  return ops
}
