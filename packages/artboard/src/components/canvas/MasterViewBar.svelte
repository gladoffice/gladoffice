<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { X } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { shownName, t } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'

  /** Slide Master view's own strip: what is being edited, and the way back. */
  const name = $derived(shownName(editor.doc.pages[editor.pageIndex]?.name ?? ''))
</script>

<div data-master-view class="master-view-bar">
  <span class="title">{t('Slide Master')}</span>
  <span class="name">{name}</span>
  <span class="hint">{t('Changes reach the slides when you close the view.')}</span>
  <button
    type="button"
    data-close-master-view
    onclick={() => editor.closeMasterView()}
    class="close"
  >
    <Icon icon={X} size={13} />
    {t('Close Master View')}
  </button>
</div>

<style>
  .master-view-bar {
    display: flex;
    height: 2.25rem;
    flex-shrink: 0;
    align-items: center;
    gap: 0.75rem;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-brand-50);
    padding-inline: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .title {
    font-weight: 600;
    color: var(--color-brand-700);
  }

  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--color-ink-600);
  }

  .hint {
    display: none;
    color: var(--color-ink-400);
  }

  @media (width >= 40rem) {
    .hint {
      display: inline;
    }
  }

  .close {
    margin-inline-start: auto;
    display: flex;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    background-color: var(--color-brand-600);
    padding-inline: 0.625rem;
    padding-block: 0.25rem;
    font-weight: 600;
    color: var(--color-on-brand);
  }

  @media (hover: hover) {
    .close:hover {
      background-color: var(--color-brand-700);
    }
  }
</style>
