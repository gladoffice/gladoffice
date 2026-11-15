<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { X } from 'lucide'
  import { editor, type PanelId } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'
  import AnimatePanel from './AnimatePanel.svelte'
  import TemplatesPanel from './TemplatesPanel.svelte'
  import LazyPart from '../LazyPart.svelte'
  import { lazyParts } from '../lazy-parts'
  import { TABS } from './tabs'

  /** The open panel with its header (the rail's drawer, or the phone's sheet). */
  let { id }: { id: PanelId } = $props()

  // Templates (Design opens on it) and Animate come with the editor; the others load when
  // they first open (lazy-parts.ts)
  const PANELS = {
    templates: TemplatesPanel,
    animate: AnimatePanel,
  }
  const Panel = $derived(id === 'templates' || id === 'animate' ? PANELS[id] : undefined)
</script>

<div class="header">
  <h2 class="title">
    {t(TABS.find((tab) => tab.id === id)?.label ?? id)}
  </h2>
  <button
    type="button"
    title={t('Close panel')}
    aria-label={t('Close panel')}
    onclick={() => (editor.activePanel = null)}
    class="close"
  >
    <Icon icon={X} size={14} />
  </button>
</div>
<div class="artboard-scroll body">
  {#if Panel}<Panel />{:else}<LazyPart part={lazyParts[id as Exclude<PanelId, 'templates' | 'animate'>]} />{/if}
</div>

<style>
  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.75rem;
    padding-bottom: 0.5rem;
  }

  .title {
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
