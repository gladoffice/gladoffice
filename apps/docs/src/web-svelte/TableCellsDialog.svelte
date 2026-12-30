<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import {
    canShiftCells,
    deleteCells,
    insertRowsOrColumns,
    splitCellsInto,
    type DeleteCellsMode,
  } from '@gladoffice/docs-core/editor/table-ops'
  import {
    applyTableValue,
    tableValueOf,
    TWIPS_PER_CM,
    type TableCellsDialogProps,
  } from '../renderer/table-dialog-values'
  import { createTableDialogSession } from '../renderer/table-dialog-session'
  import Dialog from './Dialog.svelte'
  import LengthInput from './LengthInput.svelte'

  let {
    kind,
    editor,
    sectionContentWidthPx = 600,
    onClose,
    canEdit = true,
    documentKey,
    returnFocus,
    lang,
  }: TableCellsDialogProps & { lang: Lang } = $props()
  const source = untrack(() => editor)
  const focusTarget = untrack(() => {
    if (returnFocus) return returnFocus
    const active = source.view.dom.ownerDocument.activeElement as HTMLElement | null
    return active && active !== source.view.dom.ownerDocument.body ? active : source.view.dom
  })
  const shiftAllowed = untrack(() => canShiftCells(source.state))
  let cols = $state(2)
  let rows = $state(1)
  let mergeFirst = $state(true)
  let where = $state<'above' | 'below' | 'left' | 'right'>('below')
  let count = $state(1)
  let mode = $state<DeleteCellsMode>(shiftAllowed ? 'shiftLeft' : 'row')
  let value = $state(untrack(() => tableValueOf(source.getAttributes('docTable'))))
  const touched = new Set<'margins'>()
  let allowed = $state(false)
  let closed = false
  let session: ReturnType<typeof createTableDialogSession> | undefined
  const titles = {
    splitCells: 'ribbonSplitCellsDialog',
    insertCells: 'ribbonInsertCells',
    deleteCells: 'ribbonDeleteCells',
    cellMargins: 'ribbonTableOptions',
  } as const
  const classes = {
    splitCells: 'split-cells-dialog',
    insertCells: 'insert-cells-dialog',
    deleteCells: 'delete-cells-dialog',
    cellMargins: 'cell-margins-dialog',
  }
  const margins = [
    ['marginTopCm', 'ribbonMarginTop'],
    ['marginBottomCm', 'ribbonMarginBottom'],
    ['marginLeftCm', 'ribbonMarginLeft'],
    ['marginRightCm', 'ribbonMarginRight'],
  ] as const
  const insertOptions = [
    ['above', 'ribbonInsertAbove'],
    ['below', 'ribbonInsertBelow'],
    ['left', 'ribbonInsertLeft'],
    ['right', 'ribbonInsertRight'],
  ] as const
  const deleteOptions = [
    ['shiftLeft', 'ribbonDeleteShiftLeft'],
    ['shiftUp', 'ribbonDeleteShiftUp'],
    ['row', 'ribbonDeleteEntireRow'],
    ['column', 'ribbonDeleteEntireColumn'],
  ] as const
  const t = (key: StringKey) => translate(lang, key)
  function number(input: HTMLInputElement, max: number) {
    const next = Math.min(max, Math.max(1, Math.round(Number(input.value) || 1)))
    input.value = String(next)
    return next
  }
  const disabled = $derived(!allowed || (kind === 'splitCells' && rows === 1 && cols === 1))
  onMount(() => {
    session = createTableDialogSession(
      source,
      () => editor,
      () => {
        allowed = session?.canEdit() ?? false
      },
      { canEdit: () => canEdit, documentKey: () => documentKey },
    )
    allowed = session.canEdit()
    return () => session?.dispose()
  })
  $effect(() => {
    void editor
    void canEdit
    void documentKey
    allowed = session?.canEdit() ?? false
  })
  function close() {
    if (closed) return
    closed = true
    session?.dispose()
    onClose()
  }
  function submit() {
    if (disabled || closed) return
    if (
      session?.apply(() => {
        if (kind === 'cellMargins') applyTableValue(source, value, touched, sectionContentWidthPx)
        else {
          const command =
            kind === 'splitCells'
              ? splitCellsInto(rows, cols, mergeFirst)
              : kind === 'insertCells'
                ? insertRowsOrColumns(count, where, sectionContentWidthPx)
                : deleteCells(mode)
          command(source.state, source.view.dispatch)
        }
      })
    )
      close()
  }
</script>

<Dialog
  {lang}
  label={t(titles[kind])}
  class={`gs-form table-small-dialog ${classes[kind]}`}
  onClose={close}
  returnFocus={focusTarget}
>
  <form
    onsubmit={(event) => {
      event.preventDefault()
      submit()
    }}
  >
    {#if kind === 'splitCells'}
      <div class="table-dialog-grid">
        <label
          >{t('ribbonTableColsLabel')}<input
            type="number"
            min={1}
            max={50}
            value={cols}
            oninput={(event) => {
              cols = number(event.currentTarget, 50)
            }}
          /></label
        >
        <label
          >{t('ribbonTableRowsLabel')}<input
            type="number"
            min={1}
            max={50}
            value={rows}
            oninput={(event) => {
              rows = number(event.currentTarget, 50)
            }}
          /></label
        >
      </div>
      <label class="table-dialog-check"
        ><input type="checkbox" bind:checked={mergeFirst} />{t('ribbonMergeBeforeSplit')}</label
      >
    {:else if kind === 'insertCells'}
      <div class="table-dialog-radios" role="radiogroup" aria-label={t(titles[kind])}>
        {#each insertOptions as [option, label] (option)}
          <label
            ><input type="radio" name="insert-cells-where" value={option} bind:group={where} />{t(
              label,
            )}</label
          >
        {/each}
      </div>
      <label
        >{t('ribbonInsertCount')}<input
          type="number"
          min={1}
          max={100}
          value={count}
          oninput={(event) => {
            count = number(event.currentTarget, 100)
          }}
        /></label
      >
    {:else if kind === 'deleteCells'}
      <div class="table-dialog-radios" role="radiogroup" aria-label={t(titles[kind])}>
        {#each deleteOptions as [option, label] (option)}
          {@const enabled = shiftAllowed || option === 'row' || option === 'column'}
          <label class:disabled={!enabled}
            ><input
              type="radio"
              name="delete-cells-mode"
              value={option}
              bind:group={mode}
              disabled={!enabled}
            />{t(label)}</label
          >
        {/each}
      </div>
      {#if !shiftAllowed}<p class="modal-desc">{t('ribbonShiftNeedsPlainGrid')}</p>{/if}
    {:else}
      <p class="modal-desc">{t('ribbonCellMargins')}</p>
      <div class="table-properties-grid">
        {#each margins as [key, label] (key)}
          <label
            >{t(label)}<span
              ><LengthInput
                value={Math.round(value[key] * TWIPS_PER_CM)}
                min={0}
                max={50 * TWIPS_PER_CM}
                ariaLabel={t(label)}
                live
                onCommit={(twips) => {
                  touched.add('margins')
                  value[key] = (twips ?? 0) / TWIPS_PER_CM
                }}
                onEnter={submit}
              /></span
            ></label
          >
        {/each}
      </div>
    {/if}
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={close}>{t('ribbonCancel')}</button>
      <button type="submit" class="gladoffice-dialog-primary" {disabled}>{t('ribbonOk')}</button>
    </div>
  </form>
</Dialog>
