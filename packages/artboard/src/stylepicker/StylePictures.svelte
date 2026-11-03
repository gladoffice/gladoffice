<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { pictureKind } from './pictures'

  /**
   * A style's pictures side by side (still, scene, and person where there is one), each
   * drawn whole in a 3:2 box: a person picture is never cropped to a square (docs/spec/
   * editors.md, Style card; packages/templates/IMAGES.md, Style pictures).
   */
  let {
    pictures,
    url,
  }: {
    /** `<id>--still`, `<id>--scene`, `<id>--person` */
    pictures: string[]
    /** a picture's thumbnail URL */
    url: (name: string) => string
  } = $props()

  const shown = $derived(pictures.slice(0, 3))
  // the strip's height from its measured width: an aspect ratio on a flex child is
  // not kept when the card is sized from its content
  let width = $state(0)
</script>

<!-- a 3:1 strip: two pictures fill it, three sit in its middle on a quiet mat -->
<div bind:clientWidth={width} class="w-full">
  <div
    class="flex w-full items-center gap-0.5 overflow-hidden rounded-md bg-ink-100"
    style:height={width ? `${width / 3}px` : undefined}
    style:aspect-ratio={width ? undefined : '3 / 1'}
  >
    {#each shown as name (name)}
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
      </span>
    {/each}
  </div>
</div>
