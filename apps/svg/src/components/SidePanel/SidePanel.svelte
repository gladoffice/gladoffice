<script lang="ts">
  import { t } from '../../i18n'
  import LayersPanel from '../LayersPanel/LayersPanel.svelte'
  import PropertiesPanel from '../PropertiesPanel/PropertiesPanel.svelte'

  let activeTab = $state<'properties' | 'layers'>('properties')
</script>

<aside class="side-panel" aria-label={t('side.inspector')}>
  <div class="panel-tabs" role="tablist" aria-label={t('side.panels')}>
    {#each ['properties', 'layers'] as const as tab (tab)}
      <button
        class={['panel-tab', activeTab === tab && 'is-active']}
        type="button"
        role="tab"
        aria-selected={activeTab === tab}
        onclick={() => { activeTab = tab }}
      >{t(`side.${tab}`)}</button>
    {/each}
  </div>
  {#if activeTab === 'properties'}
    <PropertiesPanel />
  {:else}
    <LayersPanel />
  {/if}
</aside>
