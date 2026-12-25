<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { t } from '@/web-svelte/reactive';
  import { input, type PageScopeValue } from './form';
  let { value = $bindable() }: { value: PageScopeValue } = $props();
  const document = documentStore;
  const view = viewStore;
  const pages = $derived(document.current.pages.length);
  const selected = $derived(view.current.selectedPages.length);
</script>

<fieldset class="scope">
  <legend class="legend">{t('dialogs.scope.title')}</legend>
  <div class="options">
    {#each ['all', 'current', 'selected', 'range'] as scope}
      {#if scope !== 'selected' || selected > 0}
        <label class="choice">
          <input type="radio" name="scope" value={scope} bind:group={value.scope} class="radio" />
          {t(`dialogs.scope.${scope}`, { count: scope === 'all' ? pages : selected })}
        </label>
      {/if}
    {/each}
  </div>
  {#if value.scope === 'range'}
    <input
      class={[input, 'range']}
      placeholder={t('dialogs.scope.rangePlaceholder')}
      aria-label={t('dialogs.scope.range')}
      bind:value={value.range}
      data-testid="scope-range"
    />
  {/if}
</fieldset>

<style>
  .scope {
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

  .options {
    display: flex;
    flex-wrap: wrap;
    column-gap: 1rem;
    row-gap: 0.25rem;
  }

  .choice {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .radio {
    height: 0.875rem;
    width: 0.875rem;
  }

  .range {
    margin-top: 0.5rem;
  }
</style>
