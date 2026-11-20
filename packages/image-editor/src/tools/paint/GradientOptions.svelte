<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Gradient: Type, Colors, Reverse, Opacity. -->
<script lang="ts">
  import { lateText } from '../../late/strings.svelte'
  import type { ToolOptionsProps } from '../context'
  import type { GradientHandler } from '../gradient.svelte'

  let { ctx, handler }: ToolOptionsProps = $props()
  const state = $derived((handler as GradientHandler).state)
</script>

<label
  >{ctx.t('gradientType')}
  <select bind:value={state.type} data-pe-gradient-type>
    <option value="linear">{ctx.t('linear')}</option>
    <option value="radial">{ctx.t('radial')}</option>
    <option value="angle">{ctx.t('angle')}</option>
    <option value="diamond">{ctx.t('diamond')}</option>
  </select></label
>
<label
  >{ctx.t('gradientColors')}
  <select bind:value={state.colors}>
    <option value="background">{ctx.t('foregroundToBackground')}</option>
    <option value="transparent">{lateText(ctx.lang ?? 'en', 'foregroundToTransparent')}</option>
  </select></label
>
<label><input type="checkbox" bind:checked={state.reverse} /> {ctx.t('reverse')}</label>
<label>{ctx.t('opacity')} <input type="range" min="1" max="100" bind:value={state.opacity} /><span class="pe-num">{state.opacity}</span></label>
