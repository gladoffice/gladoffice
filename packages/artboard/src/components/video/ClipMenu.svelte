<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Scissors } from 'lucide'
  import { t } from '../../i18n'
  import type { MediaElement } from '../../types'
  import Icon from '../ui/Icon.svelte'
  import ClipFields from './ClipFields.svelte'

  /**
   * A media clip's menu on the timeline (docs/spec/video.md, 11): Split at the playhead,
   * then Speed, Mute, Volume, Fade in, Fade out and Loop. It opens where the bar was
   * right-clicked (or under it from the keyboard) and closes on Esc or a click outside.
   */
  let {
    el,
    x,
    y,
    canSplit,
    onSplit,
    onClose,
  }: {
    el: MediaElement
    /** where it opens, px in the window */
    x: number
    y: number
    /** the playhead is inside the clip, at least 100 ms from its ends */
    canSplit: boolean
    onSplit: () => void
    onClose: () => void
  } = $props()

  let node = $state<HTMLElement>()
  let pos = $state({ left: 0, top: 0 })

  $effect(() => {
    if (!node) return
    const box = node.getBoundingClientRect()
    pos = {
      left: Math.max(8, Math.min(x, window.innerWidth - box.width - 8)),
      top: y + box.height > window.innerHeight - 8 ? Math.max(8, y - box.height) : y,
    }
    node.querySelector<HTMLElement>('button, select, input')?.focus()
  })
  $effect(() => {
    const outside = (e: PointerEvent) => {
      if (node && !node.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', key, true)
    }
  })
</script>

<div
  bind:this={node}
  class="fixed z-50 flex max-w-[360px] flex-col gap-2 rounded-lg border border-ink-200 bg-surface p-2 text-xs text-ink-700 shadow-lg"
  style:left="{pos.left}px"
  style:top="{pos.top}px"
  role="dialog"
  aria-label={t('Clip settings')}
  data-clip-menu
>
  <button
    type="button"
    class="flex items-center gap-1.5 self-start rounded px-1.5 py-1 text-ink-700 hover:bg-ink-50 disabled:opacity-50"
    disabled={!canSplit}
    title={t('Split at the playhead (S)')}
    data-clip-split
    onclick={() => {
      onSplit()
      onClose()
    }}
  >
    <Icon icon={Scissors} size={13} />
    <span>{t('Split at the playhead')}</span>
  </button>
  <ClipFields {el} full />
</div>

<style>
  button {
    cursor: pointer;
  }
  button:disabled {
    cursor: default;
  }
</style>
