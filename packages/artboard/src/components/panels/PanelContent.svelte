<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { X } from 'lucide'
  import { editor, type PanelId } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import TemplatesPanel from './TemplatesPanel.svelte'
  import OpenTemplateLibrary from './OpenTemplateLibrary.svelte'
  import LazyPart from '../LazyPart.svelte'
  import { lazyParts } from '../lazy-parts'
  import { TABS } from './tabs'

  /** The open panel with its header (the rail's drawer, or the phone's sheet). */
  let { id }: { id: PanelId } = $props()

  // Templates comes with the editor (Design opens on it); the others load when they first
  // open (lazy-parts.ts)
  const lazy = $derived(id === 'templates' ? undefined : lazyParts[id])
  // Living Photo's panel sits in the Animate panel's place, with no tab of its own
  const title = $derived(
    id === 'living' ? 'Living Photo' : (TABS.find((tab) => tab.id === id)?.label ?? id),
  )
</script>

<!-- the panel, named for command search's paths (command-search.md) -->
<div role="region" aria-label={t(title)} class="panel-region">
  <div class="header">
    <h2 class="title">
      {t(title)}
    </h2>
    {#if id === 'templates'}<OpenTemplateLibrary />{/if}
    <button
      type="button"
      title={t('Close panel')}
      aria-label={t('Close panel')}
      data-command="panel.content.Close panel"
      onclick={() => (editor.activePanel = null)}
      class="close"
    >
      <Icon icon={X} size={14} />
    </button>
  </div>
  <div class="artboard-scroll body">
    {#if lazy}<LazyPart part={lazy} />{:else if id === 'templates'}<TemplatesPanel />{/if}
  </div>
</div>

<style>
  .panel-region {
    display: contents;
  }

  .header {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.75rem;
    padding-bottom: 0.5rem;
  }

  .title {
    flex: 1;
    min-width: 0;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    font-weight: 700;
    color: var(--color-ink-900);
  }

  .close {
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    color: var(--color-ink-400);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .close:hover {
      color: var(--color-ink-700);
      background-color: var(--color-ink-100);
    }
  }

  .body {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
  }
</style>
