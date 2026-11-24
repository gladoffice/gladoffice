<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The canvas scrollbars (CanvasScrollbars.svelte) as the editors place them: loaded right
     after the canvas first shows, so no editor's first open carries them (docs/spec/editors.md,
     Canvas scrollbars). Its props pass through. -->
<script lang="ts" module>
  import { lazyPart } from './lazy-part.svelte'

  const part = lazyPart(() => import('./CanvasScrollbars.svelte'))
</script>

<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import type CanvasScrollbars from './CanvasScrollbars.svelte'

  let props: ComponentProps<typeof CanvasScrollbars> = $props()
  const Bars = $derived(part.need())
</script>

{#if Bars}<Bars {...props} />{/if}
