<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { LibraryBig } from 'lucide'
  import { t } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { getEditorConfig } from '../config'

  /**
   * The Templates panel header's Open template library (docs/spec/libraries.md, 5): the
   * host's template gallery, opened to use a template here (insert mode: a template of this
   * editor comes back to `insertLibraryItem`, which asks as the panel's tiles do); absent
   * when the host has no libraries.
   */
  const { openLibrary } = getEditorConfig()
</script>

{#if openLibrary}
  <button
    type="button"
    title={t('Open template library')}
    aria-label={t('Open template library')}
    data-command="panel.templates.Open template library"
    onclick={() => openLibrary('templates', { insert: true })}
    class="open-library"
  >
    <Icon icon={LibraryBig} size={14} />
  </button>
{/if}

<style>
  .open-library {
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    color: var(--color-ink-400);
    transition-property: color, background-color;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .open-library:hover {
      color: var(--color-ink-700);
      background-color: var(--color-ink-100);
    }
  }
</style>
