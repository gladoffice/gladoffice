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

<div class="flex items-center justify-between p-3 pb-2">
  <h2 class="text-sm font-bold text-ink-900">
    {t(TABS.find((tab) => tab.id === id)?.label ?? id)}
  </h2>
  <button
    type="button"
    title={t('Close panel')}
    aria-label={t('Close panel')}
    onclick={() => (editor.activePanel = null)}
    class="flex h-6 w-6 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-ink-100 hover:text-ink-700"
  >
    <Icon icon={X} size={14} />
  </button>
</div>
<div class="artboard-scroll min-h-0 flex-1 overflow-y-auto">
  <Panel />
</div>
