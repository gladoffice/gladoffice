// SPDX-License-Identifier: Apache-2.0
/**
 * An effect's op on a copy of a part (docs/spec/audio.md, Long actions): Preview runs it
 * on the page, Apply in a Worker that Cancel terminates.
 */
import { AudioDoc, type Channels } from '@gladoffice/audio-core'
import { applyAudioOps } from '@gladoffice/audio-core/ops'
import { runWorkerTask } from '@gladoffice/platform/worker-task'

export interface EffectJob {
  part: Channels
  rate: number
  op: Record<string, unknown>
  noiseProfile?: Channels
}

/** the op on the part as its own whole track: the new samples, or an Error saying why not */
export async function effectOnPart(
  { part, rate, op, noiseProfile }: EffectJob,
  progress?: (share: number) => void,
): Promise<Channels> {
  const scratch = AudioDoc.fromChannels(part, rate, '')
  const track = scratch.tracks[0]!.id
  const result = await applyAudioOps(scratch, [op], {
    selection: { track, start: 0, end: scratch.length },
    ...(noiseProfile ? { noiseProfile } : {}),
    ...(progress ? { progress } : {}),
  })
  if ('failure' in result) throw new Error(result.failure.error)
  return scratch.renderTrack(track, 0, scratch.length)
}

/** each buffer once, for a transfer list */
export const buffers = (channels: Channels): ArrayBuffer[] => [
  ...new Set(channels.map((c) => c.buffer as ArrayBuffer)),
]

/** in a Worker where there is one; aborting `signal` terminates it */
export async function runEffect(
  job: EffectJob,
  options: { signal?: AbortSignal; progress?: (share: number) => void },
): Promise<Channels> {
  if (typeof Worker === 'undefined') return effectOnPart(job, options.progress)
  const worker = new Worker(new URL('./effect.worker.ts', import.meta.url), { type: 'module' })
  const { channels } = await runWorkerTask<{ channels: Channels }>(worker, job, {
    ...options,
    transfer: buffers(job.part),
  })
  return channels
}
