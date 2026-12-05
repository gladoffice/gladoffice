<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The fields Header & Footer and Page Numbers share: the text's font, size and colour, its
     margin from the page edge, the first number and the pages it goes on. -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { input, field, BASE14_OPTIONS, type PageScopeValue } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import NumberInput from './NumberInput.svelte';
  import type { Base14 } from '@/engine/pdfium/objects';

  let {
    font = $bindable(),
    size = $bindable(),
    color = $bindable(),
    margin = $bindable(),
    start = $bindable(),
    scope = $bindable(),
  }: {
    font: Base14;
    size: number;
    color: string;
    margin: number;
    start: number;
    scope: PageScopeValue;
  } = $props();
</script>

<div class="look">
  <label class={[field, 'wide']}>
    <span class="pdf-label">{t('dialogs.text.font')}</span>
    <select class={input} bind:value={font}>
      {#each BASE14_OPTIONS as option (option.value)}
        <option value={option.value}>
          {option.label}
        </option>
      {/each}
    </select>
  </label>
  <label class={field}>
    <span class="pdf-label">{t('dialogs.text.size')}</span>
    <NumberInput min={4} max={72} unit="pt" bind:value={size} />
  </label>
  <label class={field}>
    <span class="pdf-label">{t('dialogs.text.color')}</span>
    <input type="color" bind:value={color} class="color" />
  </label>
  <label class={field}>
    <span class="pdf-label">{t('dialogs.headerFooter.margin')}</span>
    <NumberInput min={0} max={200} unit="pt" bind:value={margin} />
  </label>
</div>
<div class="pdf-pair">
  <label class={field}>
    <span class="pdf-label">{t('dialogs.headerFooter.start')}</span>
    <NumberInput min={0} bind:value={() => start, (n) => (start = Math.round(n))} />
  </label>
</div>
<PageScopeField bind:value={scope} />

<style>
  .look {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  @media (width >= 640px) {
    .look {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }

    .wide {
      grid-column: span 2 / span 2;
    }
  }

  .color {
    height: 1.75rem;
    width: 3.5rem;
    cursor: pointer;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--surface);
    padding: 0.125rem;
  }
</style>
