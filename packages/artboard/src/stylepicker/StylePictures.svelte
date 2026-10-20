<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { pictureKind } from './pictures'

  /**
   * A style's pictures side by side (still, scene, and person where there is one), each
   * drawn whole in a 3:2 box: a person picture is never cropped to a square (docs/spec/
   * editors.md, Style panel and picker; packages/templates/IMAGES.md, Style pictures).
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
</script>

<!-- a 3:1 strip: two pictures fill it, three sit in its middle -->
<div class="flex w-full items-center gap-0.5 overflow-hidden" style:aspect-ratio="3 / 1">
  {#each shown as name (name)}
    <span
      class="block min-w-0 flex-1 overflow-hidden bg-ink-100"
      style:aspect-ratio="3 / 2"
      data-picture={pictureKind(name)}
    >
      <img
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
