<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { BackgroundImage } from '../../types'

  /** A page's background picture (docs/spec/editors.md, Format Background). */
  let { image }: { image: BackgroundImage } = $props()

  const size = $derived(
    image.mode === 'fill'
      ? 'cover'
      : image.mode === 'stretch'
        ? '100% 100%'
        : image.tile
          ? `${image.tile.width}px ${image.tile.height}px`
          : 'auto',
  )
</script>

<div
  data-bg-image={image.mode}
  aria-hidden="true"
  style:position="absolute"
  style:inset="0"
  style:pointer-events="none"
  style:background-image="url({JSON.stringify(image.src)})"
  style:background-size={size}
  style:background-position={image.mode === 'fill' ? 'center' : undefined}
  style:background-repeat={image.mode === 'tile' ? 'repeat' : 'no-repeat'}
  style:opacity={1 - (image.transparency ?? 0)}
></div>
