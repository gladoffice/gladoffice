<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Excel's Find and Replace (Ctrl+F / Ctrl+H): a modeless, draggable panel with Find and
     Replace tabs, the option set Univer's service supports, a Find All results table and
     input history. The stock Univer dialog is hidden; sessions and matching stay on
     IFindReplaceService, so streamed-workbook coverage and replace semantics are
     unchanged. Mounted once a session first reveals it; shown while one is revealed. -->
<script lang="ts">
  import { tabList } from '@gladoffice/ui/tab-keys'
  import {
    createInitFindReplaceState,
    FindBy,
    FindDirection,
    FindScope,
    type IFindMatch,
    type IFindReplaceService,
    type IFindReplaceState,
    type IReplaceAllResult,
  } from '@univerjs/find-replace'
  import {
    buildFindAllRows,
    FIND_HISTORY_KEY,
    getSessionMatches,
    hasUncommittedQuery,
    hideReplace,
    loadHistory,
    pushHistory,
    REPLACE_HISTORY_KEY,
  } from '../../renderer/find-replace-session'
  import { localPrefs } from '@gladoffice/platform/local-pref'
  import { isComposing } from '@gladoffice/ui/composing'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { getChrome } from '../context'

  /// Excel caps its own list around the tens of thousands; 500 keeps the DOM light
  /// while the footer still reports the real total.
  const RESULTS_DISPLAY_LIMIT = 500

  let { service }: { service: IFindReplaceService } = $props()

  const chrome = getChrome()
  const t = $derived(chrome.t)

  /**
   * Session state with trustworthy `revealed` flags. The state observable's INITIAL
   * snapshot claims `revealed: true` before any session starts (Univer's
   * `createInitFindReplaceState`), so the panel reads the service getters, which track
   * the real `_revealed` fields, on every emission.
   */
  const withFlags = (state: IFindReplaceState): IFindReplaceState => ({
    ...state,
    revealed: service.revealed,
    replaceRevealed: service.replaceRevealed,
  })
  let session = $state.raw(withFlags(createInitFindReplaceState()))
  let currentMatch = $state.raw<IFindMatch | null>(null)
  let replaceables = $state.raw<readonly IFindMatch[]>([])
  $effect(() => {
    const subscriptions = [
      service.state$.subscribe((next) => (session = withFlags(next))),
      service.currentMatch$.subscribe((next) => (currentMatch = next ?? null)),
      service.replaceables$.subscribe((next) => (replaceables = next)),
    ]
    return () => subscriptions.forEach((subscription) => subscription.unsubscribe())
  })

  let showResults = $state(false)
  let replaceReport: IReplaceAllResult | null = $state(null)
  let findHistory = $state(loadHistory(localPrefs, FIND_HISTORY_KEY))
  let replaceHistory = $state(loadHistory(localPrefs, REPLACE_HISTORY_KEY))
  let position: { x: number; y: number } | null = $state(null)
  let findInput: HTMLInputElement | undefined = $state()
  let composing = false
  let liveSearchTimer: number | null = null

  const revealed = $derived(session.revealed)
  const replaceTab = $derived(session.replaceRevealed)

  const cancelLiveSearch = (): void => {
    if (liveSearchTimer === null) return
    window.clearTimeout(liveSearchTimer)
    liveSearchTimer = null
  }

  // (Re)focus the query whenever the panel opens or the tab changes.
  $effect(() => {
    void replaceTab
    if (revealed) findInput?.focus()
  })
  // A new session starts clean; a pending Find-tab search must not fire into a
  // closed session.
  $effect(() => {
    if (revealed) return
    cancelLiveSearch()
    showResults = false
    replaceReport = null
    position = null
  })
  $effect(() => cancelLiveSearch)

  /** Registers the panel with Univer's layout service while it is shown. */
  function registerContainer(element: HTMLElement) {
    return { destroy: chrome.actions.registerFindContainer(element) }
  }

  function onQueryChange(value: string): void {
    replaceReport = null
    service.changeInputtingFindString(value)
    // Always drop the previous timer: a Find-tab search left pending across a tab
    // switch would otherwise commit an older value on top of this one.
    cancelLiveSearch()
    if (replaceTab) return // the replace-autosearch shim handles live search
    // Find tab: search as you type like the stock dialog, but not mid-composition.
    liveSearchTimer = window.setTimeout(() => {
      liveSearchTimer = null
      if (!composing) service.changeFindString(value)
    }, 400)
  }

  function showFindTab(): void {
    cancelLiveSearch()
    hideReplace(service)
  }

  /// Switching to Replace keeps the typed query: Univer's `revealReplace` resets the
  /// box to the searched string, so text still waiting on the live-search timer is
  /// typed back afterwards and the replace-autosearch shim commits and searches it
  /// (past Univer's 200ms research throttle, which a direct changeFindString + find
  /// here could trip over).
  function showReplaceTab(): void {
    cancelLiveSearch()
    const typed = session.inputtingFindString
    service.revealReplace()
    if (typed !== service.getFindString()) service.changeInputtingFindString(typed)
  }

  function rememberQueries(): void {
    findHistory = pushHistory(localPrefs, FIND_HISTORY_KEY, session.inputtingFindString)
    if (replaceTab && (session.replaceString ?? '') !== '') {
      replaceHistory = pushHistory(localPrefs, REPLACE_HISTORY_KEY, session.replaceString ?? '')
    }
  }

  /// Mirrors the stock dialog's Find button: commit a pending query first, then step
  /// the session.
  function findStep(direction: 'next' | 'previous'): void {
    if (session.inputtingFindString.trim() === '') return
    rememberQueries()
    if (session.findString === session.inputtingFindString) {
      if (direction === 'next') service.moveToNextMatch()
      else service.moveToPreviousMatch()
    } else {
      service.changeFindString(session.inputtingFindString)
      void service.find()
    }
  }

  function onFindAll(): void {
    if (session.inputtingFindString.trim() === '') return
    rememberQueries()
    if (session.findString !== session.inputtingFindString) {
      service.changeFindString(session.inputtingFindString)
      void service.find()
    }
    showResults = true
  }

  /// Only a searched query's matches get rewritten. The buttons are disabled while
  /// the Find what box differs from the searched string (the replace-autosearch shim
  /// searches it within 300ms); this guard covers the moment between an edit and
  /// the update.
  function onReplace(): void {
    if (hasUncommittedQuery(session)) return
    rememberQueries()
    void service.replace()
  }

  function onReplaceAll(): void {
    if (hasUncommittedQuery(session)) return
    rememberQueries()
    void service.replaceAll().then((report) => (replaceReport = report))
  }

  function onHeaderPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return
    const panel = (event.currentTarget as HTMLElement).parentElement
    if (!panel) return
    const rect = panel.getBoundingClientRect()
    const offsetX = event.clientX - rect.left
    const offsetY = event.clientY - rect.top
    const onMove = (move: PointerEvent): void => {
      position = {
        x: Math.min(Math.max(move.clientX - offsetX, 8), window.innerWidth - 120),
        y: Math.min(Math.max(move.clientY - offsetY, 8), window.innerHeight - 60),
      }
    }
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  function onPanelKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || isComposing(event)) return
    event.stopPropagation()
    chrome.actions.closeFindReplace()
  }

  function stepOnEnter(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !isComposing(event)) findStep(event.shiftKey ? 'previous' : 'next')
  }

  const results = $derived.by(() => {
    if (!showResults || !revealed) return null
    // replaceables and matchesCount change whenever the session's matches do, so they
    // stand in for the (non-observable) match list itself
    void session.matchesCount
    void session.findCompleted
    void replaceables
    const workbook = chrome.actions.findWorkbook()
    if (!workbook) return null
    return buildFindAllRows(getSessionMatches(service), workbook, RESULTS_DISPLAY_LIMIT)
  })

  const findDisabled = $derived(session.inputtingFindString.trim() === '')
  const queryPending = $derived(hasUncommittedQuery(session))
  const replaceDisabled = $derived(
    queryPending || session.matchesCount === 0 || currentMatch?.replaceable !== true,
  )
  const replaceAllDisabled = $derived(queryPending || replaceables.length === 0)
  const status = $derived.by(() => {
    if (replaceReport) {
      const replaced = t('dlgFrReplacedAll', { count: String(replaceReport.success) })
      return replaceReport.failure > 0
        ? `${replaced} (${t('dlgFrReplaceFailed', { count: String(replaceReport.failure) })})`
        : replaced
    }
    if (session.matchesCount > 0) {
      return t('dlgFrMatches', {
        position: session.matchesPosition > 0 ? String(session.matchesPosition) : '–',
        count: String(session.matchesCount),
      })
    }
    return session.findCompleted && session.findString !== '' ? t('dlgFrNoMatch') : ''
  })
</script>

{#if revealed}
  <div
    class="find-replace-panel"
    role="dialog"
    tabindex="-1"
    aria-label={t('dlgFrTitle')}
    style:left={position ? `${position.x}px` : undefined}
    style:top={position ? `${position.y}px` : undefined}
    style:right={position ? 'auto' : undefined}
    use:registerContainer
    onkeydown={onPanelKey}
  >
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <header onpointerdown={onHeaderPointerDown}>
      {t('dlgFrTitle')}
      <button
        type="button"
        class="fr-close"
        data-command="panel.closeFindReplace"
        aria-label={t('dlgClose')}
        onclick={() => chrome.actions.closeFindReplace()}>×</button
      >
    </header>
    <div class="dialog-tabs" role="tablist" aria-label={t('dlgFrTitle')} {@attach tabList}>
      <button
        type="button"
        role="tab"
        aria-selected={!replaceTab}
        class={replaceTab ? '' : 'active'}
        onclick={showFindTab}>{t('dlgFrTabFind')}</button
      >
      <button
        type="button"
        role="tab"
        aria-selected={replaceTab}
        class={replaceTab ? 'active' : ''}
        onclick={showReplaceTab}>{t('dlgFrTabReplace')}</button
      >
    </div>
    <div class="fr-grid">
      <label>
        {t('dlgFrFindWhat')}
        <input
          bind:this={findInput}
          data-command="find.query"
          list="fr-find-history"
          value={session.inputtingFindString}
          oninput={(event) => onQueryChange(event.currentTarget.value)}
          oncompositionstart={() => (composing = true)}
          oncompositionend={(event) => {
            composing = false
            onQueryChange(event.currentTarget.value)
          }}
          onkeydown={stepOnEnter}
        />
      </label>
      <datalist id="fr-find-history">
        {#each findHistory as entry (entry)}<option value={entry}></option>{/each}
      </datalist>
      {#if replaceTab}
        <label>
          {t('dlgFrReplaceWith')}
          <input
            data-command="find.replace-with"
            list="fr-replace-history"
            value={session.replaceString ?? ''}
            oninput={(event) => {
              replaceReport = null
              service.changeReplaceString(event.currentTarget.value)
            }}
            onkeydown={stepOnEnter}
          />
        </label>
        <datalist id="fr-replace-history">
          {#each replaceHistory as entry (entry)}<option value={entry}></option>{/each}
        </datalist>
      {/if}
      <div class="fr-options">
        <div class="select-field">
          {t('dlgFrScope')}
          <Select
            label={t('dlgFrScope')}
            value={session.findScope}
            options={[
              { value: FindScope.SUBUNIT, label: t('dlgFrScopeSheet') },
              { value: FindScope.UNIT, label: t('dlgFrScopeWorkbook') },
            ]}
            onchange={(event) => service.changeFindScope(event.currentTarget.value as FindScope)}
          />
        </div>
        <div class="select-field">
          {t('dlgFrOrder')}
          <Select
            label={t('dlgFrOrder')}
            value={session.findDirection}
            options={[
              { value: FindDirection.ROW, label: t('dlgFrOrderRow') },
              { value: FindDirection.COLUMN, label: t('dlgFrOrderColumn') },
            ]}
            onchange={(event) =>
              service.changeFindDirection(event.currentTarget.value as FindDirection)}
          />
        </div>
        <div class="select-field">
          {t('dlgFrLookIn')}
          <Select
            label={t('dlgFrLookIn')}
            value={session.findBy}
            options={[
              { value: FindBy.VALUE, label: t('dlgFrLookInValue') },
              { value: FindBy.FORMULA, label: t('dlgFrLookInFormula') },
            ]}
            onchange={(event) => service.changeFindBy(event.currentTarget.value as FindBy)}
          />
        </div>
      </div>
      <div class="fr-checks">
        <label class="dialog-check">
          <input
            type="checkbox"
            checked={session.caseSensitive}
            onchange={(event) => service.changeCaseSensitive(event.currentTarget.checked)}
          />
          {t('dlgFrMatchCase')}
        </label>
        <label class="dialog-check">
          <input
            type="checkbox"
            checked={session.matchesTheWholeCell}
            onchange={(event) => service.changeMatchesTheWholeCell(event.currentTarget.checked)}
          />
          {t('dlgFrMatchCell')}
        </label>
      </div>
    </div>
    <div class="fr-status" role="status">{status}</div>
    <div class="fr-actions">
      <button type="button" disabled={findDisabled} onclick={onFindAll}>{t('dlgFrFindAll')}</button>
      <button
        type="button"
        data-command="find.step-previous"
        disabled={findDisabled}
        onclick={() => findStep('previous')}>{t('dlgFrFindPrev')}</button
      >
      <button
        type="button"
        data-command="find.step-next"
        disabled={findDisabled}
        onclick={() => findStep('next')}>{t('dlgFrFindNext')}</button
      >
      {#if replaceTab}
        <button
          type="button"
          data-command="find.onReplace"
          disabled={replaceDisabled}
          onclick={onReplace}>{t('dlgFrReplace')}</button
        >
        <button type="button" disabled={replaceAllDisabled} onclick={onReplaceAll}
          >{t('dlgFrReplaceAll')}</button
        >
      {/if}
      <button
        type="button"
        data-command="panel.closeFindReplace"
        onclick={() => chrome.actions.closeFindReplace()}>{t('dlgClose')}</button
      >
    </div>
    {#if showResults && results}
      <div class="fr-results">
        <table>
          <thead>
            <tr>
              <th>{t('dlgFrResultSheet')}</th>
              <th>{t('dlgFrResultCell')}</th>
              <th>{t('dlgFrResultValue')}</th>
            </tr>
          </thead>
          <tbody>
            {#each results.rows as row (`${row.sheetId}:${row.address}`)}
              <!-- A pointer shortcut, as in Excel: the keyboard steps with Find Next. -->
              <tr onclick={() => chrome.actions.jumpToRange(row.sheetId, row.bounds)}>
                <td>{row.sheetName}</td>
                <td>{row.address}</td>
                <td>{row.content}</td>
              </tr>
            {/each}
          </tbody>
        </table>
        <div class="fr-results-count">
          {results.total > results.rows.length
            ? t('dlgFrResultsTruncated', {
                shown: String(results.rows.length),
                count: String(results.total),
              })
            : t('dlgFrResultsCount', { count: String(results.total) })}
        </div>
      </div>
    {/if}
  </div>
{/if}
