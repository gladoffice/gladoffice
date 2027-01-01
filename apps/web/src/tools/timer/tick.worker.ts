// SPDX-License-Identifier: Apache-2.0
// Four ticks a second while asked for. In a worker, because browsers let the timers of a page out
// of sight run only once a minute, and a countdown would end that much late.
let timer: ReturnType<typeof setInterval> | undefined

addEventListener('message', ({ data }: MessageEvent<boolean>) => {
  clearInterval(timer)
  timer = data ? setInterval(() => postMessage(null), 250) : undefined
})
