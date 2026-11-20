<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Pen's options: Make selection (Shift adds, Alt subtracts), Fill path and Stroke path. -->
<script lang="ts">
  import { selectMode } from '../../selection'
  import { lateText } from '../../late/strings.svelte'
  import type { ToolOptionsProps } from '../context'
  import type { PenHandler } from '../pen'

  let { ctx, handler }: ToolOptionsProps = $props()
  const tool = $derived(handler as PenHandler)
  const ready = $derived(tool.state.count >= 2)
</script>

<button
  type="button"
  class="pe-text-button"
  title={`${ctx.t('makeSelection')} (Enter)`}
  disabled={!ready}
  onclick={(e) => tool.makeSelection(selectMode(e))}
  data-pe-pen-select>{ctx.t('makeSelection')}</button
>
<button type="button" class="pe-text-button" disabled={!ready} onclick={() => tool.fill()} data-pe-pen-fill>{ctx.t('fillPath')}</button>
<button type="button" class="pe-text-button" disabled={!ready} onclick={() => tool.stroke()} data-pe-pen-stroke>{ctx.t('strokePath')}</button>
<span class="pe-hint">{lateText(ctx.lang ?? 'en', 'penHint')}</span>
