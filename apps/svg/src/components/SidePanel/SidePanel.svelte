<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'

  import BonesPanel from '../BonesPanel/BonesPanel.svelte'
  import LayersPanel from '../LayersPanel/LayersPanel.svelte'
  import PropertiesPanel from '../PropertiesPanel/PropertiesPanel.svelte'
  const editor = getEditor()
  const { t } = editor

  const TABS = ['properties', 'layers', 'bones'] as const
  let activeTab = $state<(typeof TABS)[number]>('properties')
  const tabLabel = (tab: (typeof TABS)[number]) =>
    t(tab === 'bones' ? 'bones.panel' : `side.${tab}`)
</script>

<aside class="side-panel" aria-label={t('side.inspector')}>
  <div class="panel-tabs" role="tablist" aria-label={t('side.panels')}>
    {#each TABS as tab (tab)}
      <button
        class={['panel-tab', activeTab === tab && 'is-active']}
        type="button"
        role="tab"
        aria-selected={activeTab === tab}
        onclick={() => {
          activeTab = tab
        }}>{tabLabel(tab)}</button
      >
    {/each}
  </div>
  {#if activeTab === 'properties'}
    <PropertiesPanel />
  {:else if activeTab === 'layers'}
    <LayersPanel />
  {:else}
    <BonesPanel />
  {/if}
</aside>
