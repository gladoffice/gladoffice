<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ImagePlus, Play, Repeat, Square, Volume2, Zap } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { nextOrder, playsWithSlide, setPlaysWithSlide } from '../../animation/effects'
  import type { MediaElement } from '../../types'
  import { t } from '../../i18n'
  import { currentFrame, mediaUi } from '../../media/playing.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'
  import { isVideo } from '../../video/model'

  /**
   * The media toolbar (docs/spec/editors.md, Video and audio): play here, loop, start
   * with the slide in a show, volume, and the poster from the frame on screen.
   */
  let { el }: { el: MediaElement } = $props()

  const playing = $derived(mediaUi.playing === el.id)
  const change = (fn: (m: MediaElement) => void) =>
    editor.updateElements([el.id], (e) => {
      if (e.type === 'media') fn(e)
    })
  const toggleLoop = () =>
    change((m) => {
      if (m.loop) delete m.loop
      else m.loop = true
    })
  // starting with the slide is a Play animation that runs with the page (Animate panel)
  const autoplay = $derived(playsWithSlide(el))
  const toggleAutoplay = () =>
    change((m) => setPlaysWithSlide(m, !autoplay, nextOrder(editor.page.elements)))
</script>

<IconBtn
  label={playing ? t('Stop') : t('Play')}
  data-command={playing ? 'toolbar.media.Stop' : 'toolbar.media.Play'}
  active={playing}
  onclick={() => (mediaUi.playing = playing ? null : el.id)}
>
  <Icon icon={playing ? Square : Play} size={15} />
</IconBtn>
<ToolbarDivider />
<IconBtn
  label={t('Loop')}
  data-command="toolbar.media.Loop"
  active={!!el.loop}
  onclick={toggleLoop}
>
  <Icon icon={Repeat} size={15} />
</IconBtn>
<!-- a video's clip plays by itself while it shows (docs/spec/video.md, 11) -->
{#if !isVideo(editor.doc)}
  <IconBtn
    label={t('Start automatically in a show')}
    data-command="toolbar.media.Start automatically in a show"
    active={autoplay}
    onclick={toggleAutoplay}
  >
    <Icon icon={Zap} size={15} />
  </IconBtn>
{/if}
<span class="volume" title={t('Volume')}>
  <Icon icon={Volume2} size={15} />
  <NumberField
    ariaLabel={t('Volume')}
    value={Math.round((el.volume ?? 1) * 100)}
    min={0}
    max={100}
    width={34}
    suffix="%"
    command="toolbar.media.Volume"
    onCommit={(v) =>
      change((m) => {
        if (v >= 100) delete m.volume
        else m.volume = Math.max(0, v) / 100
      })}
  />
</span>
{#if el.kind === 'video'}
  <ToolbarDivider />
  <IconBtn
    label={t('Use this frame as the poster')}
    data-command="toolbar.media.Use this frame as the poster"
    disabled={!playing}
    onclick={() => {
      const poster = currentFrame(el.id)
      if (poster) change((m) => (m.poster = poster))
    }}
  >
    <Icon icon={ImagePlus} size={15} />
  </IconBtn>
{/if}
{#if isVideo(editor.doc)}
  <!-- a video's clip settings (docs/spec/video.md, 11), loaded only in a video document -->
  {#await import('../video/ClipFields.svelte') then fields}
    <ToolbarDivider />
    <fields.default {el} />
  {/await}
{/if}

<style>
  .volume {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--color-ink-500);
  }
</style>
