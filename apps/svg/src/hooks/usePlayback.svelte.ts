import { usePlaybackStore } from '../store/playback'
import { documentState, playbackState } from '../store/reactive.svelte'

export function usePlayback(): void {
  const duration = $derived(documentState.current.project.duration)
  const playing = $derived(playbackState.current.playing)

  $effect(() => {
    const playback = usePlaybackStore.getState()
    if (playback.currentTime > duration) playback.seek(Math.max(0, duration))
  })

  $effect(() => {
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
  })
}
