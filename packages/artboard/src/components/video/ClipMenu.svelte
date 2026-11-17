<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Scissors } from 'lucide'
  import { menuAt } from '@gladoffice/ui/menu-position'
  import { t } from '../../i18n'
  import type { MediaElement } from '../../types'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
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

  $effect(() => {
    node?.querySelector<HTMLElement>('button, select, input')?.focus()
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
  class="clip-menu"
  {@attach menuAt({ x, y })}
  role="dialog"
  aria-label={t('Clip settings')}
  data-clip-menu
>
  <button
    type="button"
    class="clip-split"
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
  .clip-menu {
    position: fixed;
    z-index: 50;
    display: flex;
    max-width: 360px;
    flex-direction: column;
    gap: 0.5rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
  }

  .clip-split {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    align-self: flex-start;
    border-radius: 0.25rem;
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .clip-split:hover {
      background-color: var(--color-ink-50);
    }
  }

  button {
    cursor: pointer;
  }
</style>
