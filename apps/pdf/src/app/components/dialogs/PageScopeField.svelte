<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { parsePageRanges } from '@/engine/pdfium/pages';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { t, watch } from '@/web-svelte/reactive';
  import { input, type PageScopeValue } from './form';
  let { value = $bindable() }: { value: PageScopeValue } = $props();
  const document = watch(documentStore);
  const view = watch(viewStore);
  const pages = $derived(document.current.pages.length);
  const selected = $derived(view.current.selectedPages.length);
  const valid = $derived(value.scope !== 'range' || parsePageRanges(value.range, pages) !== null);
</script>

<fieldset class="page-scope-field">
  <legend class="legend">{t('dialogs.scope.title')}</legend>
  <div class="row">
    {#each ['all', 'current', 'selected', 'range'] as scope}
      {#if scope !== 'selected' || selected > 0}
        <label class="label">
          <input
            type="radio"
            name="scope"
            value={scope}
            bind:group={value.scope}
            class="radio-input"
          />
          {t(`dialogs.scope.${scope}`, { count: scope === 'all' ? pages : selected })}
        </label>
      {/if}
    {/each}
  </div>
  {#if value.scope === 'range'}
    <input
      class={[input, 'scope-range', !valid && 'not-valid']}
      placeholder={t('dialogs.scope.rangePlaceholder')}
      bind:value={value.range}
      data-testid="scope-range"
    />
  {/if}
</fieldset>

<style>
  .page-scope-field {
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border);
    padding: 0.5rem;
  }

  .legend {
    padding-inline: 0.25rem;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    column-gap: 1rem;
    row-gap: 0.25rem;
  }

  .label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .radio-input {
    height: 0.875rem;
    width: 0.875rem;
  }

  .scope-range {
    margin-top: 0.5rem;
  }

  .not-valid {
    border-color: var(--danger);
  }
</style>
