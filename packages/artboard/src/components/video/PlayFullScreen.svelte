<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { showFullScreen } from '../actions'
  import { ui } from '../uiState.svelte'
  import PreviewStage from './PreviewStage.svelte'
  import { timeline } from './state.svelte'

  /**
   * Play full screen (docs/spec/video.md, 2): a video's Present plays the timeline's
   * preview stage over the whole window, in the browser's full screen where allowed, from
   * the playhead. Escape, a click on the stage or leaving full screen return to the editor
   * with the playhead where it stopped. `ui.playDoc` (a deck's recorded talk) plays in place of the
   * document, from its start.
   */
  const talk = ui.playDoc
  const { playhead, length } = timeline
  let root: HTMLElement

  // once, on mount: nothing it reads (the playhead, playing) re-runs it
  $effect(() => {
    untrack(() => {
      timeline.fullscreen = true
      if (talk) {
        timeline.playhead = 0
        // no Timeline panel keeps it for a deck
        timeline.length = talk.pages.reduce((sum, page) => sum + page.advanceAfter!, 0)
      }
      timeline.play()
    })
    showFullScreen(root)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      timeline.stopPreview()
    }
    // the browser's own Esc leaves full screen first: that returns too
    const onFullscreen = () => {
      if (!document.fullscreenElement) timeline.stopPreview()
    }
    window.addEventListener('keydown', onKey, true)
    document.addEventListener('fullscreenchange', onFullscreen)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.removeEventListener('fullscreenchange', onFullscreen)
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
      untrack(() => {
        timeline.fullscreen = false
        timeline.stopPreview()
        // the slide's own clock is where it was
        if (talk) Object.assign(timeline, { playhead, length })
        ui.playDoc = null
      })
    }
  })
  // the preview ended (Escape, a click, an edit): back to the editor
  $effect(() => {
    if (!timeline.previewing) ui.presenting = false
  })
</script>

<div bind:this={root} class="play-full-screen" data-play-full-screen>
  <PreviewStage full played={talk ?? undefined} />
</div>

<style>
  .play-full-screen {
    position: fixed;
    inset: 0;
    z-index: 120;
    background-color: var(--color-show);
  }
</style>
