import { useEffect } from 'react'
import { useDocumentStore } from '../store/document'
import { usePlaybackStore } from '../store/playback'

export function usePlayback(): void {
  const duration = useDocumentStore((state) => state.project.duration)
  const playing = usePlaybackStore((state) => state.playing)

  useEffect(() => {
    const playback = usePlaybackStore.getState()
    if (playback.currentTime > duration) playback.seek(Math.max(0, duration))
  }, [duration])

  useEffect(() => {
    if (!playing) return
    if (duration <= 0) {
      usePlaybackStore.getState().seek(0)
      usePlaybackStore.getState().pause()
      return
    }

    let frame = 0
    let previousTime = performance.now()
    const advance = (now: number) => {
      const delta = Math.max(0, now - previousTime)
      previousTime = now
      const state = usePlaybackStore.getState()
      let nextTime = state.currentTime + delta
      if (nextTime >= duration) {
        if (state.loop) nextTime %= duration
        else {
          state.seek(duration)
          state.pause()
          return
        }
      }
      state.seek(nextTime)
      frame = requestAnimationFrame(advance)
    }

    frame = requestAnimationFrame(advance)
    return () => cancelAnimationFrame(frame)
  }, [duration, playing])
}
