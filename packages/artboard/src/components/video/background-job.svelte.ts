// SPDX-License-Identifier: Apache-2.0
// A long job behind the video editor (docs/spec/stt.md, 4; docs/spec/video.md, 15): one at a time,
// with its notice and Cancel over the canvas while the person keeps working.
import { mount, unmount } from 'svelte'
import type { EditorConfig } from '../config'
import JobNotice from './JobNotice.svelte'

export class Job {
  /** `changed`: the transcript waits for an answer, as the video changed under it */
  step = $state<'download' | 'transcribe' | 'changed' | 'watch'>('transcribe')
  percent = $state(0)
  /** the answer to `changed` */
  replace = () => {}
  constructor(readonly cancel: () => void) {}
}

let running: HTMLElement | null = null

/** shows the job that runs, if one does: a second one joins it */
export function joinJob(): boolean {
  running?.querySelector<HTMLElement>('[data-transcribe-cancel]')?.focus()
  return running !== null
}

/** runs `work` unless a job runs already; `busy`: what closing the tab stops */
export async function runJob(
  { onBusy, closed }: Pick<EditorConfig, 'onBusy' | 'closed'>,
  busy: string | null,
  work: (job: Job, signal: AbortSignal) => Promise<void>,
): Promise<void> {
  const area = document.querySelector<HTMLElement>('[data-canvas-area]')
  if (closed?.aborted || !area || joinJob()) return
  const control = new AbortController()
  const stop = () => control.abort()
  closed?.addEventListener('abort', stop, { once: true })
  const job = new Job(stop)
  running = document.createElement('div')
  area.append(running)
  const notice = mount(JobNotice, { target: running, props: { job } })
  const ended = busy === null ? undefined : onBusy?.(busy)
  try {
    await work(job, control.signal)
  } finally {
    closed?.removeEventListener('abort', stop)
    void unmount(notice)
    running.remove()
    running = null
    ended?.()
  }
}
