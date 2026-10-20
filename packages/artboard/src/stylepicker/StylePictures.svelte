<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Search } from 'lucide'
  import Icon from '../components/ui/Icon.svelte'
  import { t } from '../i18n'
  import { pictureKind } from './pictures'

  /**
   * A style's pictures side by side (still, scene, and person where there is one), each
   * drawn whole in a 3:2 box: a person picture is never cropped to a square (docs/spec/
   * editors.md, Style picker; packages/templates/IMAGES.md, Style pictures).
   * With `onZoom` each has a magnifier at its bottom-right corner, shown on hover or
   * focus (always with a coarse pointer). The rest of the strip lets clicks through, to
   * the card's button under it.
   */
  let {
    pictures,
    url,
    onZoom,
  }: {
    /** `<id>--still`, `<id>--scene`, `<id>--person` */
    pictures: string[]
    /** a picture's thumbnail URL */
    url: (name: string) => string
    /** a magnifier was pressed on the picture at this index */
    onZoom?: (index: number) => void
  } = $props()

  const shown = $derived(pictures.slice(0, 3))
  // the strip's height from its measured width: an aspect ratio on a flex child is
  // not kept when the card is sized from its content
  let width = $state(0)
</script>

<!-- a 3:1 strip: two pictures fill it, three sit in its middle on a quiet mat -->
<div bind:clientWidth={width} class="w-full">
  <div
    class="pointer-events-none flex w-full items-center gap-0.5 overflow-hidden rounded-md bg-ink-100"
    style:height={width ? `${width / 3}px` : undefined}
    style:aspect-ratio={width ? undefined : '3 / 1'}
  >
    {#each shown as name, i (name)}
      <span
        class="relative block min-w-0 flex-1 overflow-hidden bg-ink-100"
        style:aspect-ratio="3 / 2"
        data-picture={pictureKind(name)}
      >
        <img
          crossorigin="anonymous"
          src={url(name)}
          alt=""
          loading="lazy"
          decoding="async"
          draggable="false"
          class="block h-full w-full"
          style:object-fit="contain"
        />
        {#if onZoom}
          <button
            type="button"
            class="style-zoom pointer-events-auto absolute right-1 bottom-1 flex h-6 w-6 items-center justify-center rounded-md bg-surface/90 text-ink-700 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 hover:bg-surface hover:text-ink-900 focus-visible:opacity-100"
            aria-label={t('View larger')}
            title={t('View larger')}
            onclick={(e) => {
              e.stopPropagation()
              onZoom?.(i)
            }}
            data-zoom={pictureKind(name)}
          >
            <Icon icon={Search} size={13} strokeWidth={2.25} />
          </button>
        {/if}
      </span>
    {/each}
  </div>
</div>

<style>
  /* touch screens have no hover: the magnifier always shows */
  @media (hover: none), (pointer: coarse) {
    button.style-zoom {
      opacity: 1;
    }
  }
</style>
