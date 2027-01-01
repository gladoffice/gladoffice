// SPDX-License-Identifier: Apache-2.0
// A screen recording watched off the page (watch-clip.ts): the file in, what was seen out, or
// `{ error }`. One job per worker (runWorkerTask).
// first: for a clip with transparency Mediabunny starts workers in this one
import '@gladoffice/platform/trusted-types-default'
import { wholePercents } from '@gladoffice/platform/worker-task'
import { watchFrames } from './watch-frames'

const scope = self as unknown as {
  postMessage(message: unknown): void
  onmessage: ((event: MessageEvent<Blob>) => void) | null
}

scope.onmessage = ({ data }) => {
  watchFrames(
    data,
    wholePercents((progress) => scope.postMessage({ progress })),
  ).then(
    (watched) => scope.postMessage(watched),
    (error: unknown) =>
      scope.postMessage({ error: error instanceof Error ? error.message : String(error) }),
  )
}
