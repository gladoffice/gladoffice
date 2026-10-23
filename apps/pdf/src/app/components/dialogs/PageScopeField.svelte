<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { parsePageRanges } from '@/engine/pdfium/pages';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useViewStore } from '@/app/stores/viewStore';
  import { t, watch } from '@/web-svelte/reactive';
  import { input, type PageScopeValue } from './form';
  let { value = $bindable() }: { value: PageScopeValue } = $props();
  const document = watch(useDocumentStore);
  const view = watch(useViewStore);
  const pages = $derived(document.current.pages.length);
  const selected = $derived(view.current.selectedPages.length);
  const valid = $derived(value.scope !== 'range' || parsePageRanges(value.range, pages) !== null);
</script>

<fieldset class="rounded border border-slate-200 p-2">
  <legend class="px-1 text-[12px] text-slate-600">{t('dialogs.scope.title')}</legend>
  <div class="flex flex-wrap gap-x-4 gap-y-1">
    {#each ['all', 'current', 'selected', 'range'] as scope}
      {#if scope !== 'selected' || selected > 0}
        <label class="flex items-center gap-2 text-[13px] text-slate-700">
          <input
            type="radio"
            name="scope"
            value={scope}
            bind:group={value.scope}
            class="h-3.5 w-3.5"
          />
          {t(`dialogs.scope.${scope}`, { count: scope === 'all' ? pages : selected })}
        </label>
      {/if}
    {/each}
  </div>
  {#if value.scope === 'range'}
    <input
      class={[input, 'mt-2', !valid && 'border-red-400']}
      placeholder={t('dialogs.scope.rangePlaceholder')}
      bind:value={value.range}
      data-testid="scope-range"
    />
  {/if}
</fieldset>
