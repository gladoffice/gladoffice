<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Play, Volume2 } from 'lucide'
  import type { MediaElement } from '../../types'
  import { t } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { mediaIsStill, mediaUi, players, showMedia } from '../../media/playing.svelte'
  import { canvasHost } from './host'
  import { clipSettings, isVideo } from '../../video/model'
  import { mediaFrameCss } from '../../media/frame'
  import { drawableMediaSrc } from '../../media/media'
  import { loopSoundOf } from '../../sound/loop-sound'
  import { dataUrlBytes } from '@gladoffice/platform/base64'

  /**
   * A video or audio clip (docs/spec/editors.md, Video and audio): its poster with a play
   * button while editing, the browser's player while it plays and in a show. In a
   * thumbnail it is only its poster.
   */
  let { el }: { el: MediaElement } = $props()

  const still = mediaIsStill()
  /** a presenter view's slide (docs/spec/editors.md, Presenter view) */
  const show = showMedia()
  const playing = $derived(!still && mediaUi.playing === el.id)
  const live = $derived(!still && (playing || canvasHost.presenting() || !!show))
  let player = $state<HTMLMediaElement>()

  $effect(() => {
    if (player) player.volume = el.volume ?? 1
  })
  // a built-in loop repeats without the browser's gap (docs/spec/living-photo.md, 4.5)
  const loop = $derived(loopSoundOf(el) && el.src)
  $effect(() => {
    const p = player
    const src = loop
    if (!p || !src) return
    let gone = false
    let end: (() => void) | undefined
    void import('../../media/seamless').then((m) => {
      if (!gone) end = m.seamlessLoop(p, async () => dataUrlBytes(src).buffer)
    })
    return () => {
      gone = true
      end?.()
    }
  })
  // the toolbar reads the player (its current frame); one per element
  $effect(() => {
    const p = player
    if (!p) return
    players.set(el.id, p)
    return () => {
      if (players.get(el.id) === p) players.delete(el.id)
    }
  })
  $effect(() => (player ? show?.join?.(el.id, player) : undefined))
  // a clip stops playing when it is no longer selected
  $effect(() => {
    if (playing && !canvasHost.selection().includes(el.id)) stop()
  })
  const stop = () => {
    if (mediaUi.playing === el.id) mediaUi.playing = null
  }
  // a video's clip (docs/spec/video.md, 11): it plays from its offset, at its rate
  const clip = $derived(isVideo(canvasHost.doc()) && el.clip ? clipSettings(el) : null)
  const fromOffset = () => {
    if (!clip || !player) return
    if (player.currentTime < clip.offset / 1000) player.currentTime = clip.offset / 1000
    player.preservesPitch = false
    player.playbackRate = clip.rate
  }
  // a video's fit, crop and filters (docs/spec/video.md, 11, Framing a clip); a poster
  // without them keeps covering its box
  const frame = $derived(mediaFrameCss(el))
  const framed = $derived(
    el.fit !== undefined ||
      el.cropScale !== undefined ||
      el.cropX !== undefined ||
      el.cropY !== undefined ||
      el.filters !== undefined,
  )
  // the player owns its clicks: they neither move the element nor advance a show
  const keep = (e: Event) => e.stopPropagation()
</script>

<div
  class="artboard-media"
  style:width="100%"
  style:height="100%"
  style:overflow={framed ? 'hidden' : undefined}
  data-media={el.kind}
>
  {#if live}
    {#if el.kind === 'video'}
      <video
        bind:this={player}
        src={drawableMediaSrc(el.src)}
        poster={el.poster}
        controls
        autoplay={playing}
        muted={(show?.muted ?? false) || !!clip?.muted}
        loop={!!el.loop}
        playsinline
        style="width:100%;height:100%;{frame}"
        onpointerdown={keep}
        onclick={keep}
        onended={stop}
        onplay={fromOffset}
      ></video>
    {:else}
      <!-- an element whose sound was taken for a loop cannot have it back: a new one then -->
      {#key loop}
        <audio
          bind:this={player}
          src={el.src}
          controls
          autoplay={playing}
          muted={(show?.muted ?? false) || !!clip?.muted}
          loop={!!el.loop}
          style:width="100%"
          style:height="100%"
          onpointerdown={keep}
          onclick={keep}
          onended={stop}
          onplay={fromOffset}
        ></audio>
      {/key}
    {/if}
  {:else}
    {#if el.poster}
      <img
        src={el.poster}
        alt=""
        draggable="false"
        style="width:100%;height:100%;object-fit:cover;{framed ? frame : ''}"
      />
    {:else}
      <div class="artboard-media-icon">
        <Icon icon={el.kind === 'audio' ? Volume2 : Play} size={48} />
      </div>
    {/if}
    {#if !still}
      <button
        type="button"
        class="artboard-media-play"
        data-media-play
        aria-label={t('Play')}
        title={t('Play')}
        onpointerdown={keep}
        onclick={(e) => {
          keep(e)
          // a clip plays while it is selected (see above): the button selects it
          canvasHost.select([el.id])
          mediaUi.playing = el.id
        }}
      >
        <Icon icon={Play} size={28} />
      </button>
    {/if}
  {/if}
</div>
