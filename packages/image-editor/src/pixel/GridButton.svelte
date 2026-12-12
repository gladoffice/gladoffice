<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The status bar's Pixel grid button while Pixel art mode is on (docs/spec/image-editor.md,
     Pixel art): pressed while the grid shows from 800 %; a click hides or shows it. -->
<script lang="ts">
  import { draw } from '../editor/canvas'
  import type { EditorState } from '../editor/state.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { lateText } from '../late/strings.svelte'
  import { Grid3x3 } from '../vendor/lucide/late-icons'

  let { ed }: { ed: EditorState } = $props()
  const label = $derived(lateText(ed.code, 'pixelGrid'))
</script>

<button
  type="button"
  class="pe-view-tool"
  aria-label={label}
  title={label}
  aria-pressed={ed.pixel.grid}
  data-pe-pixel-grid
  onclick={() => {
    ed.pixel.grid = !ed.pixel.grid
    draw(ed)
  }}><Icon icon={Grid3x3} size={16} /></button
>
