<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tabListKeydown } from '@gladoffice/ui/tab-keys'
  import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'
  import { getEditor } from '../../store/editor.svelte'

  import Icon from '../Icon.svelte'
  import PropertiesPanel from '../PropertiesPanel/PropertiesPanel.svelte'

  // the tabs other than Properties load when first chosen, not at the editor's opening
  // (docs/spec/svg-editor.md, Inspector)
  const panels = {
    layers: lazyPart(() => import('../LayersPanel/LayersPanel.svelte')),
    bones: lazyPart(() => import('../BonesPanel/BonesPanel.svelte')),
    swatches: lazyPart(() => import('../SwatchesPanel/SwatchesPanel.svelte')),
  }
  const editor = getEditor()
  const { t } = editor

  const TABS = ['properties', 'layers', 'bones', 'swatches'] as const
  type Tab = (typeof TABS)[number]
  let chosenTab = $state<Tab>('properties')
  // the Swatches tab only for a document with swatches (svg-asset-library.md, 12)
  const tabs: readonly Tab[] = $derived(
    editor.document.project.swatches?.length ? TABS : TABS.filter((tab) => tab !== 'swatches'),
  )
  const activeTab = $derived(tabs.includes(chosenTab) ? chosenTab : 'properties')
  // on a phone the inspector is a band under the canvas, closed at first (Look: Phone layout)
  let open = $state(false)
  const bodyId = $props.id()
  const tabLabel = (tab: Tab) =>
    t(tab === 'bones' ? 'bones.panel' : tab === 'swatches' ? 'swatches.panel' : `side.${tab}`)
</script>

<aside class={['side-panel', open && 'is-open']} aria-label={t('side.inspector')}>
  <button
    class="side-panel-toggle"
    type="button"
    data-command="svg.inspector.toggle"
    aria-expanded={open}
    aria-controls={bodyId}
    onclick={() => {
      open = !open
    }}><span>{t('side.inspector')}</span><Icon name="chevronDown" /></button
  >
  <!-- arrows move between the tabs (docs/spec/accessibility.md, Composite widgets) -->
  <div
    class="panel-tabs"
    id={bodyId}
    role="tablist"
    aria-label={t('side.panels')}
    tabindex="-1"
    onkeydown={(event) =>
      tabListKeydown(
        event,
        [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')],
        getComputedStyle(event.currentTarget).direction === 'rtl',
      )}
  >
    {#each tabs as tab (tab)}
      <button
        class={['panel-tab', activeTab === tab && 'is-active']}
        type="button"
        role="tab"
        data-command="svg.panel.{tab}"
        aria-selected={activeTab === tab}
        tabindex={activeTab === tab ? 0 : -1}
        onclick={() => {
          chosenTab = tab
        }}>{tabLabel(tab)}</button
      >
    {/each}
  </div>
  {#if activeTab === 'properties'}
    <PropertiesPanel />
  {:else}
    {@const Panel = panels[activeTab].need()}
    {#if Panel}<Panel />{/if}
  {/if}
</aside>
