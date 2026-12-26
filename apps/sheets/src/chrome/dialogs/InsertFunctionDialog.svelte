<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Excel's Insert Function: browse or search the engine's function catalog, read
     the syntax, finish the formula here and apply it to the active cell. -->
<script lang="ts">
  import {
    buildFunctionCatalog,
    FUNCTION_CATEGORIES,
    type FunctionCategory,
    type FunctionSpec,
  } from '../../renderer/function-catalog'
  import { getChrome } from '../context'
  import { isComposing } from '@gladoffice/ui/composing'
  import { ListboxGrid } from '@gladoffice/ui/svelte/listbox-grid'
  import Dropdown from '@gladoffice/ui/svelte/Dropdown.svelte'
  import { CATEGORY_LABELS, FALLBACK_CATALOG } from '../function-fallback'
  import Dialog from './Dialog.svelte'

  let { initialCategory }: { initialCategory: string } = $props()

  const chrome = getChrome()
  const t = $derived(chrome.t)
  const targetLabel = chrome.actions.activeCell()
  /// Descriptions from the running formula engine (already localised).
  const functions = chrome.actions.listFunctions()
  const catalog = $derived(
    buildFunctionCatalog(
      functions,
      FALLBACK_CATALOG.map((spec) => {
        const description = t(spec.descKey)
        return { ...spec, abstract: description, description }
      }),
    ),
  )
  const categories = $derived.by(() => {
    const present = new Set(catalog.map((spec) => spec.category))
    return ['All', ...FUNCTION_CATEGORIES.filter((name) => present.has(name))]
  })
  let query = $state('')
  // svelte-ignore state_referenced_locally
  let category = $state(initialCategory)
  let picked: FunctionSpec | null = $state.raw(null)
  let formula = $state('')
  let error: string | null = $state(null)
  const activeCategory = $derived(categories.includes(category) ? category : 'All')
  const matches = $derived.by(() => {
    const needle = query.trim().toUpperCase()
    return catalog.filter(
      (spec) =>
        (activeCategory === 'All' || spec.category === activeCategory) &&
        (needle === '' ||
          spec.name.includes(needle) ||
          spec.abstract.toUpperCase().includes(needle)),
    )
  })

  // one Tab stop, or Tab would go through several hundred functions to reach the formula
  const list = new ListboxGrid()
  $effect(() => {
    void matches
    list.active = 0
  })

  function pick(spec: FunctionSpec): void {
    list.active = matches.indexOf(spec)
    picked = spec
    formula = `=${spec.name}(${spec.syntax.endsWith('()') ? ')' : ''}`
    error = null
  }
  function apply(): void {
    error = chrome.actions.applyFormula(formula)
    if (error === null) chrome.closeDialog()
  }
</script>

<Dialog
  label={t('appInsertFunction')}
  className="insert-function-dialog"
  onClose={chrome.closeDialog}
  title={t('dlgFnTitle', { target: targetLabel })}
>
  <div class="fn-filter-row">
    <input
      data-autofocus
      placeholder={t('dlgFnSearchPlaceholder')}
      aria-label={t('dlgFnSearchPlaceholder')}
      bind:value={query}
    />
    <Dropdown
      ariaLabel={t('dlgFcCategory')}
      value={activeCategory}
      options={categories.map((name) => ({
        value: name,
        label: t(CATEGORY_LABELS[name as 'All' | FunctionCategory]),
      }))}
      onPick={(value) => (category = value)}
    />
  </div>
  <div
    class="fn-list"
    role="listbox"
    tabindex="-1"
    aria-label={t('appInsertFunction')}
    bind:this={list.element}
    onkeydown={(event) => list.onKey(event, matches, pick)}
  >
    {#each matches as spec, index (spec.name)}
      <button
        class="fn-row"
        tabindex={index === list.active ? 0 : -1}
        class:active={picked?.name === spec.name}
        role="option"
        aria-selected={picked?.name === spec.name}
        onclick={() => pick(spec)}
      >
        <strong>{spec.name}</strong>
        <span title={spec.abstract}>{spec.abstract}</span>
      </button>
    {/each}
    {#if matches.length === 0}<p class="dialog-note">{t('dlgFnNoMatch')}</p>{/if}
  </div>
  {#if picked}
    <p class="dialog-note fn-syntax">
      <code>{picked.syntax}</code>
      {#if picked.description !== picked.abstract}<span>{picked.description}</span>{/if}
    </p>
  {/if}
  <label class="fn-formula">
    {t('dlgFnFormula')}
    <input
      bind:value={formula}
      placeholder={t('dlgFnFormulaPlaceholder')}
      onkeydown={(event) => {
        if (event.key === 'Enter' && !isComposing(event)) {
          event.preventDefault()
          apply()
        }
      }}
    />
  </label>
  {#if error}<p class="dialog-note" role="alert">{error}</p>{/if}
  <div class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('dlgCancel')}</button>
    <button class="gladoffice-dialog-primary" disabled={formula.trim() === ''} onclick={apply}
      >{t('dlgFnInsert')}</button
    >
  </div>
</Dialog>
