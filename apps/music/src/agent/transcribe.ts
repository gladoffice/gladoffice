// SPDX-License-Identifier: Apache-2.0
/**
 * `transcribeAudio` in the editor's AI panel (docs/spec/music/hum.md, Agent and command line
 * › In the editor's AI panel): a take attached to the message, checked in the command
 * line's order, read to mono and heard in Record melody's Worker, and written with the op's
 * options. The call reports itself alive all along, and stops at its own deadline before
 * the dock's. Loaded on first use, with what it needs.
 */
import type { AgentHostPort } from '@gladoffice/platform'
import type { AgentSurfaceRun } from '@gladoffice/platform/agent-surface'
import { readRunAttachment } from '@gladoffice/platform/agent-attachment'
import { MAX_HUM_BYTES, isLosslessAudio, notHumAudio } from '@gladoffice/audio-core/hum-audio'
import type { MusicDoc, MusicOp } from '@gladoffice/music-core'
import { humTargetError, transcribeHeard, transcribeTarget } from '@gladoffice/music-core/hum'
import { hearFile } from '../hum/hear'

/** Before the dock's hard cap of 10 minutes: a call it gave up on never writes. */
const TRANSCRIBE_MAX_MS = 9 * 60_000
/** Well inside the dock's 30-second wait: the attachment's read and every step count. */
const ALIVE_MS = 10_000

/** The ops the attached take stands for; throws the refusal, said as the command line says it. */
export async function transcribeAttached<T>(
  doc: MusicDoc,
  read: AgentHostPort['readAttachment'] | undefined,
  run: AgentSurfaceRun<T>,
  op: Extract<MusicOp, { op: 'transcribeAudio' }>,
): Promise<object[]> {
  // the destination first: a mistyped section or track is said before the file is read
  const target = humTargetError(doc, transcribeTarget(doc, op))
  if (target) throw new Error(target)
  const late = new AbortController()
  const signal = AbortSignal.any([run.signal, late.signal])
  let done = 0
  const alive = setInterval(() => run.progress({ done, total: 10 }), ALIVE_MS)
  const deadline = setTimeout(
    () => late.abort(new Error('Hearing the take took too long; nothing was written.')),
    TRANSCRIBE_MAX_MS,
  )
  try {
    const { name, bytes } = await readRunAttachment(read, run, op.file, ['wav', 'flac'])
    signal.throwIfAborted()
    if (!isLosslessAudio(bytes.subarray(0, 12))) throw notHumAudio(name)
    if (bytes.byteLength > MAX_HUM_BYTES)
      throw new Error(`${name} is larger than ${MAX_HUM_BYTES / 2 ** 20} MiB.`)
    const notes = await hearFile(bytes, name, {
      signal,
      progress: (share) => run.progress({ done: (done = Math.round(share * 10)), total: 10 }),
    })
    signal.throwIfAborted()
    const ops = transcribeHeard(doc, op, { notes }).ops
    if (!ops.length) throw new Error(`No melody was heard in ${name}.`)
    return ops
  } finally {
    clearInterval(alive)
    clearTimeout(deadline)
  }
}
