<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ImagePlus, Play, Repeat, Square, Volume2, Zap } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { effectsOf, nextOrder, setEffects } from '../../animation/effects'
  import type { MediaElement } from '../../types'
  import { t } from '../../i18n'
  import { currentFrame, mediaUi } from '../../media/playing.svelte'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'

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
  const autoplay = $derived(el.animation?.effect === 'play' && el.animation.trigger === 'auto')
  const toggleAutoplay = () =>
    change((m) => {
      if (autoplay) setEffects(m, effectsOf(m).slice(1))
      else {
        const order = nextOrder(editor.page.elements)
        const play = { effect: 'play', trigger: 'auto', duration: 0, delay: 0, order } as const
        setEffects(m, [play, ...effectsOf(m)])
      }
    })
</script>

<IconBtn
  label={playing ? t('Stop') : t('Play')}
  active={playing}
  onclick={() => (mediaUi.playing = playing ? null : el.id)}
>
  <Icon icon={playing ? Square : Play} size={15} />
</IconBtn>
<ToolbarDivider />
<IconBtn label={t('Loop')} active={!!el.loop} onclick={toggleLoop}>
  <Icon icon={Repeat} size={15} />
</IconBtn>
<IconBtn label={t('Start automatically in a show')} active={autoplay} onclick={toggleAutoplay}>
  <Icon icon={Zap} size={15} />
</IconBtn>
<span class="flex items-center gap-1 text-ink-500" title={t('Volume')}>
  <Icon icon={Volume2} size={15} />
  <NumberField
    value={Math.round((el.volume ?? 1) * 100)}
    min={0}
    max={100}
    width={34}
    suffix="%"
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
    disabled={!playing}
    onclick={() => {
      const poster = currentFrame(el.id)
      if (poster) change((m) => (m.poster = poster))
    }}
  >
    <Icon icon={ImagePlus} size={15} />
  </IconBtn>
{/if}
