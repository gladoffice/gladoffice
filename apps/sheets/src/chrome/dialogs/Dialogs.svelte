<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The open dialog, if any: one at a time, like Excel's modal dialogs. Each body is
     its own chunk, fetched when that dialog first opens (editors.md, First open). -->
<script lang="ts">
  import { getChrome } from '../context'
  import LazyDialog from './LazyDialog.svelte'

  const chrome = getChrome()
  const dialog = $derived(chrome.dialog)

  async function withActions<T>(body: Promise<T>): Promise<T> {
    return (await Promise.all([body, chrome.actions.loadDialogActions()]))[0]
  }
</script>

{#if dialog}
  <!-- which dialog is open, for tests (docs/testing/coverage.md: data-command="dialog.<kind>") -->
  <div class="sheets-dialog-host" data-command={`dialog.${dialog.kind}`}>
    {#key dialog}
      {#if dialog.kind === 'delimited-save'}
        <LazyDialog load={() => import('./DelimitedSaveDialog.svelte')} props={{ dialog }} />
      {:else if dialog.kind === 'format-cells'}
        <LazyDialog load={() => import('./FormatCellsDialog.svelte')} props={{}} />
      {:else if dialog.kind === 'axis-size' || dialog.kind === 'link' || dialog.kind === 'chart-text'}
        <LazyDialog load={() => import('./TextPromptDialog.svelte')} props={{ dialog }} />
      {:else if dialog.kind === 'sort'}
        <LazyDialog load={() => import('./SortDialog.svelte')} props={{}} />
      {:else if dialog.kind === 'remove-duplicates'}
        <LazyDialog
          load={() => import('./RemoveDuplicatesDialog.svelte')}
          props={{ hasHeader: dialog.hasHeader }}
        />
      {:else if dialog.kind === 'csv-delimiter'}
        <LazyDialog
          load={() => import('./CsvDelimiterDialog.svelte')}
          props={{ reopen: dialog.reopen }}
        />
      {:else if dialog.kind === 'name-manager'}
        <LazyDialog load={() => import('./NameManagerDialog.svelte')} props={{}} />
      {:else if dialog.kind === 'pivot'}
        <LazyDialog load={() => withActions(import('./PivotDialog.svelte'))} props={{}} />
      {:else if dialog.kind === 'pivot-edit'}
        <LazyDialog
          load={() => withActions(import('./PivotDialog.svelte'))}
          props={{ seed: dialog.seed }}
        />
      {:else if dialog.kind === 'insert-function'}
        <LazyDialog
          load={async () => {
            const [body] = await Promise.all([
              import('./InsertFunctionDialog.svelte'),
              chrome.actions.loadFunctionDescriptions(),
            ])
            return body
          }}
          props={{ initialCategory: dialog.category }}
        />
      {:else if dialog.kind === 'goal-seek'}
        <LazyDialog load={() => import('./GoalSeekDialog.svelte')} props={{}} />
      {:else if dialog.kind === 'subtotal'}
        <LazyDialog load={() => import('./SubtotalDialog.svelte')} props={{}} />
      {:else if dialog.kind === 'consolidate'}
        <LazyDialog load={() => withActions(import('./ConsolidateDialog.svelte'))} props={{}} />
      {:else if dialog.kind === 'goto'}
        <LazyDialog load={() => import('./GoToDialog.svelte')} props={{}} />
      {:else if dialog.kind === 'zoom'}
        <LazyDialog load={() => import('./ZoomDialog.svelte')} props={{}} />
      {:else if dialog.kind === 'translate'}
        <LazyDialog load={() => withActions(import('./TranslateDialog.svelte'))} props={{}} />
      {:else if dialog.kind === 'document-properties'}
        <LazyDialog load={() => import('./DocumentProperties.svelte')} props={{}} />
      {:else if dialog.kind === 'header-footer'}
        <LazyDialog load={() => withActions(import('./HeaderFooterDialog.svelte'))} props={{}} />
      {:else if dialog.kind === 'allow-edit-ranges'}
        <LazyDialog load={() => import('./AllowEditRangesDialog.svelte')} props={{}} />
      {:else if dialog.kind === 'cells'}
        <LazyDialog
          load={() => import('./InsertDeleteCellsDialog.svelte')}
          props={{ mode: dialog.mode }}
        />
      {:else if dialog.kind === 'advanced-filter'}
        <LazyDialog
          load={() => withActions(import('./AdvancedFilterDialog.svelte'))}
          props={{ columns: dialog.columns }}
        />
      {:else if dialog.kind === 'symbol'}
        <LazyDialog load={() => import('./SymbolDialog.svelte')} props={{}} />
      {:else if dialog.kind === 'icons'}
        <LazyDialog load={() => import('./IconsDialog.svelte')} props={{}} />
      {:else if dialog.kind === 'equation'}
        <LazyDialog load={() => import('./EquationDialog.svelte')} props={{}} />
      {:else if dialog.kind === 'chart-video'}
        <LazyDialog
          load={() => import('./ChartVideoDialog.svelte')}
          props={{ grid: dialog.grid }}
        />
      {:else if dialog.kind === 'recommended-charts'}
        <LazyDialog
          load={() => import('./RecommendedChartsDialog.svelte')}
          props={{ recommendations: dialog.recommendations }}
        />
      {:else if dialog.kind === 'full-load'}
        <LazyDialog
          load={() => import('./FullLoadDialog.svelte')}
          props={{ tooLarge: dialog.tooLarge }}
        />
      {:else if dialog.kind === 'pivot-field-picker'}
        <LazyDialog
          load={() => import('./FieldPickerDialog.svelte')}
          props={{ filter: dialog.filter, picker: dialog.picker }}
        />
      {/if}
    {/key}
  </div>
{/if}

<style>
  /* only a marker: the dialog's own layout is unchanged */
  .sheets-dialog-host {
    display: contents;
  }
</style>
