<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The open dialog, if any: one at a time, like Excel's modal dialogs. -->
<script lang="ts">
  import { getChrome } from '../context'
  import AdvancedFilterDialog from './AdvancedFilterDialog.svelte'
  import AllowEditRangesDialog from './AllowEditRangesDialog.svelte'
  import ConsolidateDialog from './ConsolidateDialog.svelte'
  import EquationDialog from './EquationDialog.svelte'
  import FormatCellsDialog from './FormatCellsDialog.svelte'
  import FullLoadDialog from './FullLoadDialog.svelte'
  import GoalSeekDialog from './GoalSeekDialog.svelte'
  import GoToDialog from './GoToDialog.svelte'
  import HeaderFooterDialog from './HeaderFooterDialog.svelte'
  import IconsDialog from './IconsDialog.svelte'
  import InsertDeleteCellsDialog from './InsertDeleteCellsDialog.svelte'
  import InsertFunctionDialog from './InsertFunctionDialog.svelte'
  import NameManagerDialog from './NameManagerDialog.svelte'
  import PivotDialog from './PivotDialog.svelte'
  import RecommendedChartsDialog from './RecommendedChartsDialog.svelte'
  import RemoveDuplicatesDialog from './RemoveDuplicatesDialog.svelte'
  import SortDialog from './SortDialog.svelte'
  import SubtotalDialog from './SubtotalDialog.svelte'
  import SymbolDialog from './SymbolDialog.svelte'
  import TextPromptDialog from './TextPromptDialog.svelte'
  import ZoomDialog from './ZoomDialog.svelte'

  const chrome = getChrome()
  const dialog = $derived(chrome.dialog)
</script>

{#if dialog}
  {#key dialog}
    {#if dialog.kind === 'format-cells'}
      <FormatCellsDialog />
    {:else if dialog.kind === 'axis-size' || dialog.kind === 'link' || dialog.kind === 'chart-text'}
      <TextPromptDialog {dialog} />
    {:else if dialog.kind === 'sort'}
      <SortDialog />
    {:else if dialog.kind === 'remove-duplicates'}
      <RemoveDuplicatesDialog />
    {:else if dialog.kind === 'name-manager'}
      <NameManagerDialog />
    {:else if dialog.kind === 'pivot'}
      <PivotDialog />
    {:else if dialog.kind === 'pivot-edit'}
      <PivotDialog seed={dialog.seed} />
    {:else if dialog.kind === 'insert-function'}
      <InsertFunctionDialog initialCategory={dialog.category} />
    {:else if dialog.kind === 'goal-seek'}
      <GoalSeekDialog />
    {:else if dialog.kind === 'subtotal'}
      <SubtotalDialog />
    {:else if dialog.kind === 'consolidate'}
      <ConsolidateDialog />
    {:else if dialog.kind === 'goto'}
      <GoToDialog />
    {:else if dialog.kind === 'zoom'}
      <ZoomDialog />
    {:else if dialog.kind === 'header-footer'}
      <HeaderFooterDialog />
    {:else if dialog.kind === 'allow-edit-ranges'}
      <AllowEditRangesDialog />
    {:else if dialog.kind === 'cells'}
      <InsertDeleteCellsDialog mode={dialog.mode} />
    {:else if dialog.kind === 'advanced-filter'}
      <AdvancedFilterDialog columns={dialog.columns} />
    {:else if dialog.kind === 'symbol'}
      <SymbolDialog />
    {:else if dialog.kind === 'icons'}
      <IconsDialog />
    {:else if dialog.kind === 'equation'}
      <EquationDialog />
    {:else if dialog.kind === 'recommended-charts'}
      <RecommendedChartsDialog recommendations={dialog.recommendations} />
    {:else if dialog.kind === 'full-load'}
      <FullLoadDialog tooLarge={dialog.tooLarge} />
    {/if}
  {/key}
{/if}
