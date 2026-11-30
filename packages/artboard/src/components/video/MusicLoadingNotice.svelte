<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { AudioClip } from '../../types'
  import { t } from '../../i18n'
  import { clipStream, type MusicStream } from '../../video/music-stream'

  /**
   * The preview's notice while a template's music under the playhead is still rendering
   * (docs/spec/video.md, 1, Background music loading notice): centred at the top of the
   * stage, the share of the piece rendered; it goes as soon as the music sounds.
   */
  let { clips, time }: { clips: readonly AudioClip[]; time: number } = $props()

  const streams = $derived(clips.map((clip) => ({ clip, stream: clipStream(clip) })))
  /** bumped whenever one of the streams renders more */
  let version = $state(0)
  $effect(() => {
    const offs = streams.map(({ stream }) => stream.listen(() => version++))
    return () => offs.forEach((off) => off())
  })
  /** the lowest share rendered of the music behind the playhead, null when none is */
  const share = $derived.by(() => {
    void version
    const behind: MusicStream[] = streams
      .filter(({ clip, stream }) => stream.behind(clip, time))
      .map(({ stream }) => stream)
    return behind.length ? Math.min(...behind.map((s) => s.progress)) : null
  })
</script>

{#if share !== null}
  <div class="music-loading" role="status" data-music-loading>
    <span class="spin" aria-hidden="true"></span>
    {t('Background music loading… {percent}%', { percent: Math.floor(share * 100) })}
  </div>
{/if}

<style>
  .music-loading {
    position: absolute;
    top: 1rem;
    left: 50%;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 1rem;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-ink-900);
    color: var(--color-ink-50);
    font-size: 0.875rem;
    font-weight: 600;
    box-shadow: 0 4px 12px var(--ab-black-10);
    pointer-events: none;
    transform: translateX(-50%);
    animation: music-loading-in 0.2s ease-out;
  }
  .spin {
    width: 14px;
    height: 14px;
    flex: none;
    border-radius: calc(infinity * 1px);
    border: 2px solid color-mix(in srgb, var(--color-brand-500) 30%, transparent);
    border-top-color: var(--color-brand-500);
    animation: ab-spin 1s linear infinite;
  }
  @keyframes music-loading-in {
    from {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .music-loading,
    .spin {
      animation: none;
    }
  }
</style>
