<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { getMarkRange } from '@tiptap/core'
  import type { ChartDisplay, NewChart } from '@gladoffice/docx-engine'
  import { readTypedNumber } from '@gladoffice/platform/typed-number'
  import { insertInline } from '@gladoffice/docs-core/editor/place'
  import { translate, type TFunc, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import {
    insertTableAt,
    supportsInsert,
    insertTopLevelBlockAtSelection,
    clampTableCount,
    MAX_TABLE_COLS,
    MAX_TABLE_ROWS,
  } from '../renderer/insert-actions'
  import { createInsertSession, type InsertDialogProps } from '../renderer/insert-session.svelte'
  import Dialog from './Dialog.svelte'
  import Icon from './InsertIcon.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { scrollIntoViewGently } from '@gladoffice/ui/scroll-into-view'
  let {
    editor,
    lang,
    onClose,
    canEdit = true,
    documentKey,
    returnFocus,
    kind,
    onInserted,
  }: InsertDialogProps & {
    kind: 'bookmark' | 'crossRef' | 'chart' | 'table' | 'link'
    onInserted?: () => void
  } = $props()
  const t: TFunc = (key, values) => translate(lang, key, values)
  const session = createInsertSession(
    () => editor,
    () => canEdit,
    () => documentKey,
    untrack(() => kind === 'chart'),
  )
  const target = session.target
  const supported = $derived(supportsInsert(target, kind))
  const writable = $derived(session.writable && supported)
  const initial = target.state
  const selection = {
    from: initial.selection.from,
    to: initial.selection.to,
    text: initial.selection.empty
      ? ''
      : initial.doc.textBetween(initial.selection.from, initial.selection.to, ' '),
  }
  const link = untrack(() => {
    if (kind !== 'link') return null
    const markType = initial.schema.marks.link
    if (!markType) return null
    const range = getMarkRange(initial.selection.$from, markType)
    if (
      !range ||
      (!initial.selection.empty && (selection.from < range.from || selection.to > range.to))
    )
      return null
    const attrs = initial.doc
      .nodeAt(range.from)
      ?.marks.find((mark) => mark.type === markType)?.attrs
    if (!attrs) return null
    return {
      ...range,
      text: initial.doc.textBetween(range.from, range.to, ' '),
      href: typeof attrs.href === 'string' ? attrs.href : '',
      tooltip: typeof attrs.tooltip === 'string' ? attrs.tooltip : null,
    }
  })
  let linkText = $state(link?.text ?? selection.text)
  let linkUrl = $state(link?.href ?? '')
  let name = $state('')
  let error = $state<StringKey | null>(null)
  function collect() {
    const result: { name: string; pos: number; preview: string }[] = []
    const source = kind === 'crossRef' ? editor : target
    source.state.doc.descendants((node, pos) => {
      if (Array.isArray(node.attrs.bookmarks))
        for (const name of node.attrs.bookmarks)
          result.push({ name, pos, preview: node.textContent.slice(0, 40) })
      return !node.isLeaf
    })
    return result
  }
  let bookmarks = $state(collect())
  let cols = $state(5)
  let rows = $state(2)
  let chartKind = $state<NewChart['kind']>('bar')
  let title = $state(untrack(() => t('ribbonChartTitlePh')))
  let categories = $state(untrack(() => [1, 2, 3].map((n) => t('ribbonCategoryN', { n }))))
  // read as it is typed: a later Region reads the same text as another number
  const typed = (text: string) => ({ text, value: readTypedNumber(text) })
  let notNumbers = $state(0)
  let series = $state(
    untrack(() => [
      { name: t('ribbonSeriesN', { n: 1 }), values: ['4', '6', '5'].map(typed) },
      { name: t('ribbonSeriesN', { n: 2 }), values: ['2', '5', '7'].map(typed) },
    ]),
  )
  const dialogTitle = $derived(
    t(
      kind === 'bookmark'
        ? 'ribbonBookmark'
        : kind === 'crossRef'
          ? 'ribbonCrossRef'
          : kind === 'chart'
            ? 'ribbonChartInsertTitle'
            : kind === 'table'
              ? 'ribbonTableInsertDialog'
              : link
                ? 'ribbonLinkEditTitle'
                : 'ribbonLinkInsertTitle',
    ),
  )
  function addBookmark() {
    if (!session.valid() || !supported) return
    const trimmed = name.trim()
    // Word: a letter of any script first, then letters, marks, digits or underscores
    if (!/^[\p{L}_][\p{L}\p{M}\p{N}_]*$/u.test(trimmed)) {
      error = 'ribbonBookmarkNameInvalid'
      return
    }
    if (bookmarks.some((b) => b.name === trimmed)) {
      error = 'ribbonBookmarkExists'
      return
    }
    const cursor = target.state.selection.$from
    let pos: number | null = null
    for (let depth = cursor.depth; depth >= 1; depth--)
      if (['docParagraph', 'docHeading', 'docListItem'].includes(cursor.node(depth).type.name)) {
        pos = cursor.before(depth)
        break
      }
    if (pos === null) {
      error = 'ribbonBookmarkNoCursor'
      return
    }
    const node = target.state.doc.nodeAt(pos)!
    target.view.dispatch(
      target.state.tr.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        bookmarks: [...(node.attrs.bookmarks ?? []), trimmed],
      }),
    )
    session.acceptOwnChange()
    bookmarks = collect()
    name = ''
    error = null
  }
  function removeBookmark(entry: { name: string; pos: number }) {
    if (!session.valid() || !supported) return
    const node = target.state.doc.nodeAt(entry.pos)
    if (!node) return
    const rest = ((node.attrs.bookmarks ?? []) as string[]).filter((n) => n !== entry.name)
    target.view.dispatch(
      target.state.tr.setNodeMarkup(entry.pos, undefined, {
        ...node.attrs,
        bookmarks: rest.length ? rest : null,
      }),
    )
    session.acceptOwnChange()
    bookmarks = collect()
  }
  function bookmarkAction(entry: { name: string; pos: number; preview: string }) {
    if (!session.valid() || !supported) return
    if (kind === 'crossRef')
      insertInline(target, {
        type: 'text',
        text: entry.preview || entry.name,
        marks: [{ type: 'refField', attrs: { name: entry.name } }],
      })
    else {
      const dom = target.view.nodeDOM(entry.pos) as HTMLElement | null
      scrollIntoViewGently(dom, { block: 'center' })
    }
    onClose()
  }
  function applyLink(remove = false) {
    if (!session.valid() || !supported) return
    const href = linkUrl.trim(),
      text = linkText.trim() || href
    if (remove) {
      if (!link) return
      target
        .chain()
        .focus()
        .setTextSelection({ from: link.from, to: link.to })
        .unsetMark('link')
        .run()
    } else {
      if (link && linkText === link.text && linkUrl === link.href) return onClose()
      if (!href) return
      if (link) {
        if (text === link.text.trim())
          target
            .chain()
            .focus()
            .setTextSelection({ from: link.from, to: link.to })
            .setMark('link', { href, rId: null, kept: null, tooltip: link.tooltip })
            .run()
        else
          target
            .chain()
            .focus()
            .deleteRange({ from: link.from, to: link.to })
            .insertContentAt(link.from, {
              type: 'text',
              text,
              marks: [{ type: 'link', attrs: { href, rId: null, tooltip: link.tooltip } }],
            })
            .run()
      } else if (selection.text && text === selection.text.trim())
        target
          .chain()
          .focus()
          .setTextSelection({ from: selection.from, to: selection.to })
          .setMark('link', { href, rId: null, kept: null })
          .run()
      else {
        const content = {
          type: 'text',
          text,
          marks: [{ type: 'link', attrs: { href, rId: null } }],
        }
        // the selected words were rewritten in the dialog; a picture has none, and stays
        if (selection.text) target.chain().focus().insertContentAt(selection, content).run()
        else insertInline(target, content)
      }
    }
    onClose()
  }
  function insert() {
    if (!session.valid() || !supported) return
    if (kind === 'table') {
      insertTableAt(
        target,
        clampTableCount(rows, MAX_TABLE_ROWS),
        clampTableCount(cols, MAX_TABLE_COLS),
      )
      onInserted?.()
      onClose()
    } else if (kind === 'link') applyLink()
    else if (kind === 'chart') {
      notNumbers = series
        .flatMap((s) => s.values)
        .filter(({ text, value }) => text.trim() && value === null).length
      if (notNumbers) return
      const spec: NewChart = {
        kind: chartKind,
        title: title.trim() || t('ribbonChartTitlePh'),
        categories: [...categories],
        series: series.map((s) => ({
          name: s.name,
          values: s.values.map(({ value }) => value),
        })),
      }
      const display: ChartDisplay = {
        partPath: '',
        kind: spec.kind,
        title: spec.title,
        categories: spec.categories,
        series: spec.series,
      }
      if (
        insertTopLevelBlockAtSelection(target, {
          type: 'docProtected',
          attrs: {
            docxIndex: null,
            blockType: 'chart',
            label: t('ribbonChart'),
            genChart: spec,
            chartDisplay: display,
          },
        })
      )
        onClose()
    }
  }
  function enter(event: KeyboardEvent, action = insert) {
    if (event.key === 'Enter' && !isComposing(event)) {
      event.preventDefault()
      action()
    }
  }
</script>

<Dialog
  {lang}
  label={dialogTitle}
  class={kind === 'chart' ? 'modal-chart' : ''}
  {onClose}
  {returnFocus}
>
  {#if kind === 'bookmark' || kind === 'crossRef'}
    {#if kind === 'bookmark'}
      <div class="modal-row">
        <input
          aria-label={t('ribbonBookmarkNamePh')}
          placeholder={t('ribbonBookmarkNamePh')}
          bind:value={name}
          oninput={() => (error = null)}
          onkeydown={(event) => enter(event, addBookmark)}
        /><button class="btn-primary" disabled={!writable} onclick={addBookmark}
          >{t('ribbonAdd')}</button
        >
      </div>
      {#if error}<div class="modal-error" role="alert">{t(error)}</div>{/if}
    {/if}
    <div class="bookmark-list">
      {#if bookmarks.length === 0}<div class="bookmark-empty">
          {t(kind === 'bookmark' ? 'ribbonBookmarkEmpty' : 'ribbonCrossRefEmpty')}
        </div>{/if}
      {#each bookmarks as entry (`${entry.name}-${entry.pos}`)}
        <div class="bookmark-row">
          <button
            class="bookmark-name"
            disabled={!writable}
            data-tip={entry.preview}
            onclick={() => bookmarkAction(entry)}>{entry.name}</button
          ><span class="bookmark-preview">{entry.preview}</span>{#if kind === 'bookmark'}<button
              class="bookmark-del"
              disabled={!writable}
              aria-label={t('ribbonBookmarkDeleteTip')}
              data-tip={t('ribbonBookmarkDeleteTip')}
              onclick={() => removeBookmark(entry)}><Icon kind="Close" size={12} /></button
            >{/if}
        </div>
      {/each}
    </div>
  {:else if kind === 'link'}
    <label
      >{t('ribbonLinkText')}<input
        bind:value={linkText}
        placeholder={t('ribbonLinkTextPh')}
      /></label
    >
    <label
      >{t('ribbonLinkAddress')}<input
        bind:value={linkUrl}
        data-field="link-address"
        placeholder="https://…"
        onkeydown={(event) => enter(event)}
      /></label
    >
  {:else if kind === 'table'}
    <div class="font-dialog-row">
      <label
        >{t('ribbonTableColsLabel')}<input
          type="number"
          min="1"
          max={MAX_TABLE_COLS}
          value={cols}
          oninput={(event) =>
            (cols = clampTableCount(Number(event.currentTarget.value), MAX_TABLE_COLS))}
          onkeydown={(event) => enter(event)}
        /></label
      ><label
        >{t('ribbonTableRowsLabel')}<input
          type="number"
          min="1"
          max={MAX_TABLE_ROWS}
          value={rows}
          oninput={(event) =>
            (rows = clampTableCount(Number(event.currentTarget.value), MAX_TABLE_ROWS))}
          onkeydown={(event) => enter(event)}
        /></label
      >
    </div>
  {:else if kind === 'chart'}
    <div class="modal-row">
      {#each [['bar', 'ribbonChartBar'], ['line', 'ribbonChartLine'], ['pie', 'ribbonChartPie']] as [value, key] (value)}<button
          class:btn-primary={chartKind === value}
          aria-pressed={chartKind === value}
          onclick={() => (chartKind = value as NewChart['kind'])}>{t(key as StringKey)}</button
        >{/each}
    </div>
    <div class="modal-row">
      <input
        aria-label={t('ribbonChartTitlePh')}
        bind:value={title}
        placeholder={t('ribbonChartTitlePh')}
      />
    </div>
    <div class="chart-data-scroll">
      <table class="chart-data-grid">
        <thead
          ><tr
            ><th></th>{#each categories as _category, index (index)}<th
                ><input
                  aria-label={t('ribbonCategoryN', { n: index + 1 })}
                  bind:value={categories[index]}
                /></th
              >{/each}</tr
          ></thead
        ><tbody
          >{#each series as row, index (index)}<tr
              ><th
                ><input
                  aria-label={t('ribbonSeriesN', { n: index + 1 })}
                  bind:value={row.name}
                /></th
              >{#each row.values as cell, column (column)}<td
                  ><input
                    aria-label={`${row.name}: ${categories[column]}`}
                    inputmode="decimal"
                    value={cell.text}
                    oninput={(event) => (row.values[column] = typed(event.currentTarget.value))}
                  /></td
                >{/each}</tr
            >{/each}</tbody
        >
      </table>
    </div>
    <div class="modal-row">
      <button
        onclick={() => {
          categories.push(t('ribbonCategoryN', { n: categories.length + 1 }))
          for (const row of series) row.values.push(typed(''))
        }}>{t('ribbonChartAddCategory')}</button
      ><button
        disabled={chartKind === 'pie'}
        onclick={() =>
          series.push({
            name: t('ribbonSeriesN', { n: series.length + 1 }),
            values: categories.map(() => typed('')),
          })}>{t('ribbonChartAddSeries')}</button
      >
    </div>
    {#if notNumbers}<div class="modal-error" role="alert">
        {t('ribbonChartNotNumbers', { count: notNumbers })}
      </div>{/if}
  {/if}
  <div class="gladoffice-dialog-actions">
    {#if kind === 'link' && link}<button disabled={!writable} onclick={() => applyLink(true)}
        >{t('ribbonLinkRemove')}</button
      >{/if}
    <button onclick={onClose}>{t(kind === 'bookmark' ? 'ribbonClose' : 'ribbonCancel')}</button>
    {#if kind === 'link' || kind === 'table' || kind === 'chart'}<button
        class="gladoffice-dialog-primary"
        data-command={`dialog.insert-${kind}`}
        disabled={!writable || (kind === 'link' && !linkUrl.trim())}
        onclick={insert}
        >{t(
          kind === 'table' ? 'ribbonOk' : kind === 'link' && link ? 'ribbonApply' : 'ribbonInsert',
        )}</button
      >{/if}
  </div>
</Dialog>

<style>
  .chart-data-scroll {
    max-width: 100%;
    overflow-x: auto;
  }

  .chart-data-grid input {
    box-sizing: border-box;
    width: 90px;
    min-width: 90px;
  }
</style>
