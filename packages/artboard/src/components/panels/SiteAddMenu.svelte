<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A website's add menu beside the pages bar's Add page: Add page and New article
     (docs/spec/editors/website-app.md, Standard pages). Loaded only for websites. -->
<script lang="ts">
  import { ChevronDown } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { t } from '../../i18n'
  import { editor } from '../../store/editorStore.svelte'
  import { addScene } from '../actions'
  import { errorToast } from '../overlays.svelte'
  import Popover from '../ui/Popover.svelte'
</script>

<Popover width={180}>
  {#snippet trigger(open)}
    <button
      type="button"
      data-add-page-menu
      data-command="pages.Add page menu"
      aria-label={t('Add page')}
      title={t('Add page')}
      class="add-page-menu"
      class:open
    >
      <Icon icon={ChevronDown} size={14} />
    </button>
  {/snippet}
  {#snippet children(close)}
    <div class="add-page-options">
      <button
        type="button"
        onclick={() => {
          close()
          addScene()
        }}>{t('Add page')}</button
      >
      <button
        type="button"
        data-new-article
        onclick={() => {
          close()
          editor.standard
            .addArticle()
            .catch((error) => errorToast(t('The design could not be changed.'), error))
        }}>{t('New article')}</button
      >
    </div>
  {/snippet}
</Popover>

<style>
  .add-page-menu {
    display: flex;
    height: 4rem;
    width: 1.5rem;
    align-items: center;
    justify-content: center;
    border: 2px dashed var(--color-ink-200);
    border-radius: 0.5rem;
    color: var(--color-ink-400);
    cursor: pointer;
  }

  .add-page-menu.open {
    border-color: var(--color-brand-400);
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .add-page-menu:hover {
      border-color: var(--color-brand-400);
      color: var(--color-brand-600);
    }
  }

  .add-page-options {
    display: grid;
    padding: 0.25rem;
  }

  .add-page-options button {
    padding: 0.375rem 0.5rem;
    border-radius: var(--radius-sm);
    color: var(--color-ink-800);
    font-size: 0.8125rem;
    text-align: start;
    cursor: pointer;
  }

  .add-page-options button:hover {
    background: var(--color-ink-100);
  }
</style>
