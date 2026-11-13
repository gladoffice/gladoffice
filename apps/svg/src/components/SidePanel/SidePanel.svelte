<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'

  import BonesPanel from '../BonesPanel/BonesPanel.svelte'
  import Icon from '../Icon.svelte'
  import LayersPanel from '../LayersPanel/LayersPanel.svelte'
  import PropertiesPanel from '../PropertiesPanel/PropertiesPanel.svelte'
  const editor = getEditor()
  const { t } = editor

  const TABS = ['properties', 'layers', 'bones'] as const
  let activeTab = $state<(typeof TABS)[number]>('properties')
  // on a phone the inspector is a band under the canvas, closed at first (Look: Phone layout)
  let open = $state(false)
  const bodyId = $props.id()
  const tabLabel = (tab: (typeof TABS)[number]) =>
    t(tab === 'bones' ? 'bones.panel' : `side.${tab}`)
</script>

<aside class={['side-panel', open && 'is-open']} aria-label={t('side.inspector')}>
  <button
    class="side-panel-toggle"
    type="button"
    aria-expanded={open}
    aria-controls={bodyId}
    onclick={() => {
      open = !open
    }}><span>{t('side.inspector')}</span><Icon name="chevronDown" /></button
  >
  <div class="panel-tabs" id={bodyId} role="tablist" aria-label={t('side.panels')}>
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
