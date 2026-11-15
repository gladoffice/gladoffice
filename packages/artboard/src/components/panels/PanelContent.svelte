<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { X } from 'lucide'
  import { editor, type PanelId } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'
  import AnimatePanel from './AnimatePanel.svelte'
  import ElementsPanel from './ElementsPanel.svelte'
  import LayersPanel from './LayersPanel.svelte'
  import TemplatesPanel from './TemplatesPanel.svelte'
  import TextPanel from './TextPanel.svelte'
  import UploadsPanel from './UploadsPanel.svelte'
  import CommentsPanel from './CommentsPanel.svelte'
  import DrawPanel from './DrawPanel.svelte'
  import DesignPanel from './DesignPanel.svelte'
  import { TABS } from './tabs'

  /** The open panel with its header (the rail's drawer, or the phone's sheet). */
  let { id }: { id: PanelId } = $props()

  const PANELS = {
    templates: TemplatesPanel,
    design: DesignPanel,
    elements: ElementsPanel,
    text: TextPanel,
    uploads: UploadsPanel,
    draw: DrawPanel,
    animate: AnimatePanel,
    layers: LayersPanel,
    comments: CommentsPanel,
  }
  const Panel = $derived(PANELS[id])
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
  <Panel />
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
