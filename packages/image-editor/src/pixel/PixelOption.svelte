<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- One of the tools' pixel options after their own (docs/spec/image-editor.md, Pixel art):
     Anti-alias for the selections, Eraser › Pixel, Move's Snap to pixels. `option` names it
     (./options.ts gives each tool its own). Loaded when such a tool is first chosen, with the
     mode's code, which the pointer then reaches. -->
<script lang="ts">
  import { lateText } from '../late/strings.svelte'
  import type { ExtraOptionsProps, PixelOptions } from '../tools/context'
  import './mode'

  let { ctx, option }: ExtraOptionsProps & { option: 'antiAlias' | 'eraser' | 'snap' } = $props()
  const pixel = $derived(ctx.pixel as PixelOptions)
  const LABELS = { antiAlias: 'antiAlias', eraser: 'pixelEraser', snap: 'snapPixels' } as const
  const MARKS = {
    antiAlias: 'data-pe-select-antialias',
    eraser: 'data-pe-eraser-pixel',
    snap: 'data-pe-snap-pixels',
  }
</script>

<label
  ><input type="checkbox" bind:checked={pixel[option]} {...{ [MARKS[option]]: '' }} />
  {lateText(ctx.lang ?? 'en', LABELS[option])}</label
>
