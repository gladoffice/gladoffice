// SPDX-License-Identifier: Apache-2.0
import { untrack } from 'svelte'
import { whileFront, type FrontSignal } from '@gladoffice/platform/front'
import type { Editor } from '../store/editor.svelte'

/** Drives the playhead while playing; the loop stops with the component that owns it. */
export function usePlayback(editor: Editor, front?: FrontSignal): void {
  const playback = editor.playback
  const duration = $derived(editor.document.project.duration)
  const playing = $derived(playback.playing)

  $effect(() => {
    const limit = duration
    untrack(() => {
      if (playback.currentTime > limit) playback.seek(Math.max(0, limit))
    })
  })

  $effect(() => {
    if (!playing) return
    if (duration <= 0) {
      untrack(() => {
        playback.seek(0)
        playback.pause()
      })
      return
    }

    // only the eye follows it: behind, it waits where it is (docs/spec/shell.md, Background
    // tabs rest)
    return whileFront(front, () => {
      let frame = 0
      let previousTime = performance.now()
      const advance = (now: number) => {
        const delta = Math.max(0, now - previousTime)
        previousTime = now
        let nextTime = playback.currentTime + delta
        if (nextTime >= duration) {
          if (playback.loop) nextTime %= duration
          else {
            playback.seek(duration)
            playback.pause()
            return
          }
        }
        playback.seek(nextTime)
        frame = requestAnimationFrame(advance)
      }

      frame = requestAnimationFrame(advance)
      return () => cancelAnimationFrame(frame)
    })
  })
}
