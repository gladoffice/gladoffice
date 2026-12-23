<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Liquify's options: the tool (Push, Twirl, Pucker, Bloat, Reconstruct), Size, Strength, Cancel and OK. -->
<script lang="ts">
  import '../late/words'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import type { ToolOptionsProps } from '../tools/context'
  import { LIQUIFY_TOOLS, type LiquifyHandler } from './liquify.svelte'

  let { ctx, handler }: ToolOptionsProps = $props()
  const tool = $derived(handler as LiquifyHandler)
  const end = (apply: boolean) =>
    ctx.enqueue(
      () => {
        if (apply) tool.commit?.()
        else tool.cancel?.()
        ctx.exitMode?.()
      },
      { finish: false },
    )
</script>

{#each LIQUIFY_TOOLS as id (id)}
  <button
    type="button"
    class="pe-text-button"
    aria-pressed={tool.state.tool === id}
    onclick={() => (tool.state.tool = id)}
    data-pe-liquify-tool={id}>{ctx.t(id)}</button
  >
{/each}
<SliderField
  label={ctx.t('size')}
  min={4}
  max={600}
  bind:value={tool.state.size}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-liquify-size': '' }}
/>
<SliderField
  label={ctx.t('strength')}
  min={1}
  max={100}
  unit="%"
  bind:value={tool.state.strength}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-liquify-strength': '' }}
/>
<span class="pe-pending"
  ><button type="button" class="pe-text-button" onclick={() => end(false)} data-pe-cancel
    >{ctx.t('cancel')}</button
  ><button
    type="button"
    class="pe-text-button pe-primary"
    onclick={() => end(true)}
    data-pe-liquify-ok>{ctx.t('ok')}</button
  ></span
>
