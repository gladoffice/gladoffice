// SPDX-License-Identifier: Apache-2.0
/**
 * `transcribeAudio` in the editor's AI panel (docs/spec/music/hum.md, Agent and command line
 * › In the editor's AI panel): a take attached to the message, checked in the command
 * line's order, read to mono and heard in Record melody's Worker with its progress
 * reported, and written with the op's options. Loaded on first use, with what it needs.
 */
import type { AgentHostPort } from '@gladoffice/platform'
import type { AgentSurfaceRun } from '@gladoffice/platform/agent-surface'
import { readRunAttachment } from '@gladoffice/platform/agent-attachment'
import { MAX_HUM_BYTES, isLosslessAudio, notHumAudio } from '@gladoffice/audio-core/hum-audio'
import type { MusicDoc, MusicOp } from '@gladoffice/music-core'
import { humTargetError, transcribeHeard, transcribeTarget } from '@gladoffice/music-core/hum'
import { hearFile } from '../hum/hear'

/** Past this a call the dock gave up on (its hard cap is 10 minutes) is never written. */
const TRANSCRIBE_MAX_MS = 9 * 60_000

/** The ops the attached take stands for; throws the refusal, said as the command line says it. */
export async function transcribeAttached<T>(
  doc: MusicDoc,
  read: AgentHostPort['readAttachment'] | undefined,
  run: AgentSurfaceRun<T>,
  op: Extract<MusicOp, { op: 'transcribeAudio' }>,
): Promise<object[]> {
  const started = Date.now()
  // the destination first: a mistyped section or track is said before the file is read
  const target = humTargetError(doc, transcribeTarget(doc, op))
  if (target) throw new Error(target)
  const { name, bytes } = await readRunAttachment(read, run, op.file, ['wav', 'flac'])
  run.signal.throwIfAborted()
  if (!isLosslessAudio(bytes.subarray(0, 12))) throw notHumAudio(name)
  if (bytes.byteLength > MAX_HUM_BYTES)
    throw new Error(`${name} is larger than ${MAX_HUM_BYTES / 2 ** 20} MiB.`)
  // each tenth heard keeps the call alive past the dock's deadline (agent-rpc.md, Long calls)
  const notes = await hearFile(bytes, name, {
    signal: run.signal,
    progress: (share) => run.progress({ done: Math.round(share * 10), total: 10 }),
  })
  run.signal.throwIfAborted()
  if (Date.now() - started > TRANSCRIBE_MAX_MS)
    throw new Error(`Hearing ${name} took too long; nothing was written. Send a shorter take.`)
  const ops = transcribeHeard(doc, op, { notes }).ops
  if (!ops.length) throw new Error(`No melody was heard in ${name}.`)
  return ops
}
