<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The floating panels over the grid (editors.md, Sheets chrome, Floating panels): what
     the controller publishes opens them, each body loaded on first use. They sit after
     the frame's <main>, in the root stacking order, as the React panels did. -->
<script lang="ts">
  import { getChrome } from '../context'
  import LazyDialog from '../dialogs/LazyDialog.svelte'
  import LazyPanel from './LazyPanel.svelte'

  const chrome = getChrome()
  const s = $derived(chrome.snapshot)
</script>

{#if s.chartPanel?.kind === 'format'}
  <LazyPanel load={() => import('./ChartFormatPane.svelte')} props={{ panel: s.chartPanel }} />
{:else if s.chartPanel?.kind === 'select-data'}
  <LazyDialog
    load={() => import('./SelectDataDialog.svelte')}
    props={{ panel: s.chartPanel }}
    onCancel={() => chrome.actions.closeChartPanel()}
  />
{/if}
{#if s.findReplace}
  <LazyPanel load={() => import('./FindReplacePanel.svelte')} props={{ service: s.findReplace }} />
{/if}
{#if s.slicers.length > 0 || s.timelines.length > 0}
  <div class="slicer-stack">
    {#if s.slicers.length > 0}
      <LazyPanel load={() => import('./SlicerPanels.svelte')} props={{ slicers: s.slicers }} />
    {/if}
    {#if s.timelines.length > 0}
      <LazyPanel
        load={() => import('./TimelinePanels.svelte')}
        props={{ timelines: s.timelines }}
      />
    {/if}
  </div>
{/if}
{#if s.accessibilityOpen}
  <LazyPanel load={() => import('./AccessibilityWindow.svelte')} props={{}} />
{/if}
{#if s.watchCells}
  <LazyPanel load={() => import('./WatchWindow.svelte')} props={{ cells: s.watchCells }} />
{/if}
