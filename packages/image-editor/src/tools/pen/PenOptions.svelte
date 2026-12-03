<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Pen's options: Make selection (Shift adds, Alt subtracts), Fill path, Stroke path and Make shape. -->
<script lang="ts">
  import { selectMode } from '../../selection'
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
<button
  type="button"
  class="pe-text-button"
  disabled={!ready}
  onclick={() => void ctx.track(() => tool.fill())}
  data-pe-pen-fill>{ctx.t('fillPath')}</button
>
<button
  type="button"
  class="pe-text-button"
  disabled={!ready}
  onclick={() => tool.stroke()}
  data-pe-pen-stroke>{ctx.t('strokePath')}</button
>
<button
  type="button"
  class="pe-text-button"
  disabled={!ready}
  onclick={() => void ctx.track(tool.makeShape())}
  data-pe-pen-shape>{ctx.t('makeShape')}</button
>
<span class="pe-hint">{ctx.t('penHint')}</span>
