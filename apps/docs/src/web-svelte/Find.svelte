<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { tick, untrack } from 'svelte'
  import type { Transaction } from '@tiptap/pm/state'
  import { joinList, type Lang } from '@gladoffice/i18n'
  import { placesLeft } from '@gladoffice/docs-core/ai/find-places'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { replaceText } from '@gladoffice/docs-core/editor/caret-marks'
  import { locksAllow } from '@gladoffice/docs-core/editor/control-locks'
  import {
    RESULTS_LIST_CAP,
    compileFind,
    expandReplacement,
    findInTextblock,
    matchContext,
    type FindMatch,
    type FindMode,
    type FindOptions,
  } from '@gladoffice/docs-core/editor/find'
  import {
    GOTO_TARGETS,
    blockIndexAtPos,
    lineCounts,
    lineIndexAtPos,
    linePosition,
    listGoToItems,
    pageOfBlock,
    pagePositions,
    resolveGoToIndex,
    sectionPositions,
    type GoToTarget,
  } from '@gladoffice/docs-core/editor/goto'
  import {
    ERROR_KEYS,
    PLACE_KEYS,
    TARGET_KEYS,
    lastAtOrBefore,
    jumpTo,
    type FindTab,
    type FindPanelProps,
  } from '../renderer/find-panel-actions'
  import { createNavigationSearch, type SearchState } from '../renderer/navigation-search'
  import { isComposing } from '@gladoffice/ui/composing'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import { optionList, tabList } from '@gladoffice/ui/tab-keys'
  let {
    editor,
    onClose,
    focusFindNonce,
    focusReplaceNonce,
    focusGoToNonce,
    layout,
    outsideBody,
    replaceElsewhere,
    lang,
  }: FindPanelProps & { lang: Lang } = $props()
  const errorId = $props.id()
  const t: TFunc = (key, values) => translate(lang, key, values)
  let tab = $state<FindTab>('find')
  let query = $state('')
  let replacement = $state('')
  let options = $state<FindOptions>({
    matchCase: false,
    wholeWord: false,
    mode: 'literal',
    matchWidth: false,
  })
  let searchState = $state.raw<SearchState>({ matches: [], index: 0, scanning: false, error: null })
  let search: ReturnType<typeof createNavigationSearch> | undefined
  let canEdit = $state(false)
  let showResults = $state(false)
  let input = $state<HTMLInputElement>()
  let replaceInput = $state<HTMLInputElement>()
  let gotoField = $state<HTMLInputElement | { focus(options?: FocusOptions): void }>()
  let target = $state<GoToTarget>('page')
  let gotoInput = $state('')
  let gotoMiss = $state(false)
  let doc = $state.raw(untrack(() => editor.state.doc))
  // what the last Replace All did, said until the query or an option changes
  let replaced = $state.raw<{
    query: string
    options: FindOptions
    replacement: string
    count: number
    locked: number
  } | null>(null)
  let alive = false
  let focusVersion = 0
  const gotoItems = $derived(
    tab === 'goto' && !['page', 'section', 'line'].includes(target)
      ? listGoToItems(doc, target, editor.storage.listNumbering?.styles)
      : [],
  )
  const count = $derived(
    query
      ? searchState.scanning
        ? '…'
        : !searchState.matches.length
          ? t('appNoResults')
          : `${searchState.index + 1}/${searchState.matches.length}`
      : '',
  )
  const told = $derived(replaced?.query === query && replaced.options === options ? replaced : null)
  const elsewhere = $derived.by(() => {
    if (!query || searchState.scanning || (searchState.matches.length && !told)) return []
    const compiled = compileFind(query, options)
    if (!compiled.ok) return []
    const left = placesLeft(
      doc,
      outsideBody?.() ?? [],
      (p) => findInTextblock(p, 0, compiled.query, options).length > 0,
      told?.replacement,
    )
    return [...new Set(left.flatMap(({ kind }) => (kind ? [t(PLACE_KEYS[kind])] : [])))]
  })
  $effect(() => {
    const current = editor
    alive = true
    untrack(() => {
      query = ''
      replacement = ''
      gotoInput = ''
      gotoMiss = false
      target = 'page'
      options = { matchCase: false, wholeWord: false, mode: 'literal', matchWidth: false }
      searchState = { matches: [], index: 0, scanning: false, error: null }
      search = createNavigationSearch(current, (next) => (searchState = next))
      tab = focusGoToNonce ? 'goto' : focusReplaceNonce && current.isEditable ? 'replace' : 'find'
      void focus(tab)
    })
    const ownSearch = search!
    const refresh = () => {
      canEdit = !current.isDestroyed && current.isEditable
      doc = current.state.doc
      if (!canEdit && tab === 'replace') tab = 'find'
    }
    untrack(refresh)
    current.on('update', refresh)
    current.on('destroy', refresh)
    return () => {
      alive = false
      focusVersion++
      ownSearch.dispose()
      current.off('update', refresh)
      current.off('destroy', refresh)
    }
  })
  async function focus(which: FindTab) {
    const version = ++focusVersion
    const attempt = () => {
      if (!alive || version !== focusVersion) return true
      const field =
        which === 'goto' ? gotoField : which === 'replace' && canEdit ? replaceInput : input
      field?.focus()
      if (field instanceof HTMLInputElement) field.select()
      return !!field
    }
    // A target change can replace the Go To input with the bookmark select.
    if (which !== 'goto' && attempt()) return
    await tick()
    attempt()
  }
  $effect(() => {
    if (focusFindNonce)
      untrack(() => {
        if (tab === 'goto') tab = 'find'
        void focus('find')
      })
  })
  $effect(() => {
    if (focusReplaceNonce)
      untrack(() => {
        tab = canEdit ? 'replace' : 'find'
        void focus('replace')
      })
  })
  $effect(() => {
    if (focusGoToNonce)
      untrack(() => {
        tab = 'goto'
        void focus('goto')
      })
  })
  function close() {
    search?.dispose()
    onClose()
    if (!editor.isDestroyed) editor.view.focus()
  }
  function setOption(next: Partial<FindOptions>) {
    options = { ...options, ...next }
    search?.setOptions(options)
  }
  function scrollTo(match: FindMatch | null) {
    if (!match || editor.isDestroyed) return
    const { node } = editor.view.domAtPos(match.from)
    ;(node instanceof HTMLElement ? node : node.parentElement)?.scrollIntoView({ block: 'center' })
  }
  function applyReplacement(tr: Transaction, match: FindMatch) {
    const segments = expandReplacement(replacement, match, options.mode as FindMode)
    replaceText(tr, match.from, match.to, segments.join('\u0000'))
    const splits: number[] = []
    let offset = 0
    for (let i = 0; i < segments.length - 1; i++) {
      offset += segments[i].length
      splits.push(match.from + offset)
      offset++
    }
    for (const pos of splits.reverse()) {
      tr.delete(pos, pos + 1)
      tr.split(pos)
    }
  }
  function replace(all = false) {
    if (editor.isDestroyed || !editor.isEditable || !search) return
    search.flush()
    const current = search.state
    if (current.scanning || (!current.matches.length && !(all && elsewhere.length))) return
    const matches = all
      ? current.matches
          .filter((match) => locksAllow(editor.state.doc, (tr) => applyReplacement(tr, match)))
          .reverse()
      : [current.matches[current.index]]
    const locked = all ? current.matches.length - matches.length : 0
    if (matches.length)
      editor.commands.command(({ tr }) => {
        for (const match of matches) applyReplacement(tr, match)
        return true
      })
    const asked = { query, options, replacement, locked, count: matches.length }
    replaced = all && !replaceElsewhere ? asked : null
    if (all)
      void replaceElsewhere?.(
        { find: query, replace: replacement, ...options },
        matches.length > 0,
      ).then((more) => (replaced = { ...asked, count: asked.count + more }))
    const remaining = search.refresh(all ? 0 : current.index)
    if (!all && remaining?.length)
      scrollTo(remaining[Math.min(current.index, remaining.length - 1)])
  }
  function runGoTo(dir: 1 | -1, explicit = false) {
    if (editor.isDestroyed) return
    const lay = layout?.() ?? null
    const caret = editor.state.selection.from,
      view = editor.view
    let positions: Array<number | null>, current: number
    if (target === 'page' || target === 'section') {
      if (!lay) {
        gotoMiss = true
        return
      }
      positions = target === 'page' ? pagePositions(view, lay) : sectionPositions(view, lay)
      const block = blockIndexAtPos(view, lay, caret)
      current =
        target === 'page'
          ? pageOfBlock(lay, Math.max(block, 0)) - 1
          : Math.max(0, lastAtOrBefore(positions, caret))
    } else if (target === 'line') {
      if (!lay) {
        gotoMiss = true
        return
      }
      const total = lineCounts(lay).reduce((a, b) => a + b, 0)
      current = lineIndexAtPos(view, lay, caret)
      const idx = resolveGoToIndex(explicit ? gotoInput : '', current, total, dir)
      const pos = idx === null ? null : linePosition(view, lay, idx + 1)
      if (pos === null) {
        gotoMiss = true
        return
      }
      gotoMiss = false
      jumpTo(editor, pos)
      return
    } else {
      positions = gotoItems.map((item) => item.pos)
      current = lastAtOrBefore(positions, caret)
    }
    const idx =
      target === 'bookmark' && explicit && gotoInput
        ? gotoItems.findIndex((item) => item.label === gotoInput)
        : resolveGoToIndex(explicit ? gotoInput : '', current, positions.length, dir)
    const pos = idx === null ? null : positions[idx]
    if (pos === null || pos === undefined) {
      gotoMiss = true
      return
    }
    gotoMiss = false
    jumpTo(editor, pos)
  }
  function gotoKey(e: KeyboardEvent) {
    if (e.key === 'Enter' && !isComposing(e)) {
      e.preventDefault()
      runGoTo(e.shiftKey ? -1 : 1, true)
    }
  }
</script>

<div
  class="find-panel gladoffice-form"
  role="dialog"
  tabindex="-1"
  aria-label={t('appFindPlaceholder')}
  onkeydown={(e) => {
    if (e.key === 'Escape' && !isComposing(e)) {
      e.preventDefault()
      e.stopPropagation()
      close()
    }
  }}
>
  <div class="find-tabs" role="tablist" aria-label={t('appFindPlaceholder')} {@attach tabList}>
    {#each canEdit ? ['find', 'replace', 'goto'] : ['find', 'goto'] as id (id)}
      <button
        type="button"
        role="tab"
        aria-selected={tab === id}
        class="find-tab"
        class:on={tab === id}
        onclick={() => {
          tab = id as FindTab
          void focus(tab)
        }}
        >{t(
          id === 'find' ? 'appFindPlaceholder' : id === 'replace' ? 'appReplace' : 'appGoToTitle',
        )}</button
      >
    {/each}
    <span class="find-spacer"></span><button
      type="button"
      class="find-btn find-close"
      data-tip={t('appCloseEsc')}
      aria-label={t('appCloseEsc')}
      onclick={close}>✕</button
    >
  </div>
  {#if tab !== 'goto'}
    <div class="find-row">
      <input
        bind:this={input}
        class="find-input"
        placeholder={t('appFindPlaceholder')}
        aria-label={t('appFindPlaceholder')}
        value={query}
        aria-invalid={!!searchState.error}
        aria-describedby={searchState.error ? `${errorId}-find` : undefined}
        oninput={(e) => {
          query = e.currentTarget.value
          search?.schedule(query)
        }}
        onkeydown={(e) => {
          if (e.key === 'Enter' && !isComposing(e)) {
            e.preventDefault()
            scrollTo(search?.step(e.shiftKey ? -1 : 1) ?? null)
          }
        }}
      />
      <span class="find-count" aria-live="polite">{count}</span>
      <button
        type="button"
        class="find-btn"
        data-tip={t('appPrevMatch')}
        aria-label={t('appPrevMatch')}
        onclick={() => scrollTo(search?.step(-1) ?? null)}
        disabled={!searchState.matches.length || searchState.scanning}>‹</button
      >
      <button
        type="button"
        class="find-btn"
        data-tip={t('appNextMatch')}
        aria-label={t('appNextMatch')}
        onclick={() => scrollTo(search?.step(1) ?? null)}
        disabled={!searchState.matches.length || searchState.scanning}>›</button
      >
    </div>
    <div class="find-row find-options">
      {#snippet chip(
        on: boolean,
        label: string,
        tip: Parameters<TFunc>[0],
        click: () => void,
      )}<button
          type="button"
          class="find-opt"
          class:on
          data-tip={t(tip)}
          aria-label={t(tip)}
          aria-pressed={on}
          onclick={click}>{label}</button
        >{/snippet}
      {@render chip(options.matchCase, 'Aa', 'appMatchCase', () =>
        setOption({ matchCase: !options.matchCase }),
      )}
      {@render chip(options.wholeWord, 'W', 'appWholeWord', () =>
        setOption({ wholeWord: !options.wholeWord }),
      )}
      {@render chip(options.mode === 'wildcard', '*?', 'appUseWildcards', () =>
        setOption({ mode: options.mode === 'wildcard' ? 'literal' : 'wildcard' }),
      )}
      {@render chip(options.mode === 'regex', '.*', 'appUseRegex', () =>
        setOption({ mode: options.mode === 'regex' ? 'literal' : 'regex' }),
      )}
      {@render chip(!!options.matchWidth, 'Ａa', 'appMatchWidth', () =>
        setOption({ matchWidth: !options.matchWidth }),
      )}
      <span class="find-spacer"></span>
      {#if query && searchState.matches.length}<button
          type="button"
          class="find-opt find-results-toggle"
          class:on={showResults}
          aria-expanded={showResults}
          onclick={() => (showResults = !showResults)}
          >{t('appFindResults', { count: searchState.matches.length })}</button
        >{/if}
    </div>
    {#if searchState.error}<div id={`${errorId}-find`} class="find-error" role="alert">
        {t(ERROR_KEYS[searchState.error] ?? 'appFindErrInvalid')}
      </div>{/if}
    {#if tab === 'replace' && canEdit}
      <div class="find-row">
        <input
          bind:this={replaceInput}
          class="find-input"
          placeholder={t('appReplacePlaceholder')}
          aria-label={t('appReplacePlaceholder')}
          bind:value={replacement}
          onkeydown={(e) => {
            if (e.key === 'Enter' && !isComposing(e)) {
              e.preventDefault()
              replace()
            }
          }}
        /><button
          type="button"
          class="find-action"
          onclick={() => replace()}
          disabled={!searchState.matches.length || searchState.scanning}>{t('appReplace')}</button
        ><button
          type="button"
          class="find-action"
          onclick={() => replace(true)}
          disabled={(!searchState.matches.length && !elsewhere.length) || searchState.scanning}
          >{t('appReplaceAll')}</button
        >
      </div>
    {/if}
    {#if told || elsewhere.length}<div class="find-hint find-elsewhere" role="status">
        {[
          ...(told ? [t('appReplacedCount', { count: told.count })] : []),
          ...(told?.locked ? [t('appReplaceLocked', { count: told.locked })] : []),
          ...(elsewhere.length
            ? [t('appStillElsewhere', { places: joinList(elsewhere, lang) })]
            : []),
        ].join(' ')}
      </div>{/if}
    {#if showResults && searchState.matches.length}
      <div
        class="find-results"
        role="listbox"
        aria-label={t('appFindResults', { count: searchState.matches.length })}
        {@attach optionList}
      >
        {#each searchState.matches.slice(0, RESULTS_LIST_CAP) as match, i (`${match.from}-${i}`)}
          {@const ctx = matchContext(match)}
          <button
            type="button"
            role="option"
            aria-selected={i === searchState.index}
            class="find-result"
            class:on={i === searchState.index}
            onclick={() => scrollTo(search?.go(i) ?? null)}
            ><span class="find-result-ctx">{ctx.before}</span><mark>{ctx.hit}</mark><span
              class="find-result-ctx">{ctx.after}</span
            ></button
          >
        {/each}
        {#if searchState.matches.length > RESULTS_LIST_CAP}<div class="find-results-note">
            {t('appFindResultsCapped', {
              shown: RESULTS_LIST_CAP,
              total: searchState.matches.length,
            })}
          </div>{/if}
      </div>
    {/if}
  {:else}
    <div class="find-row">
      <LazySelect
        class="find-select"
        label={t('appGoToWhat')}
        value={target}
        options={GOTO_TARGETS.map((item) => ({ value: item, label: t(TARGET_KEYS[item]) }))}
        onchange={(e) => {
          target = e.currentTarget.value as GoToTarget
          gotoInput = ''
          gotoMiss = false
          void focus('goto')
        }}
      />
      {#if target === 'bookmark'}
        <LazySelect
          bind:this={gotoField}
          class="find-select find-goto-input"
          label={t('appGoToBookmark')}
          value={gotoInput}
          options={[
            { value: '', label: t('appGoToPickBookmark') },
            ...gotoItems.map((item) => ({ value: item.label, label: item.label })),
          ]}
          aria-invalid={gotoMiss}
          aria-describedby={gotoMiss ? `${errorId}-goto` : undefined}
          onchange={(e) => {
            gotoInput = e.currentTarget.value
            gotoMiss = false
          }}
          onkeydown={gotoKey}
        />
      {:else}
        <input
          bind:this={gotoField}
          class="find-input find-goto-input"
          placeholder={t('appGoToNumberHint')}
          aria-label={t('appGoToNumberHint')}
          value={gotoInput}
          aria-invalid={gotoMiss}
          aria-describedby={gotoMiss ? `${errorId}-goto` : undefined}
          oninput={(e) => {
            gotoInput = e.currentTarget.value
            gotoMiss = false
          }}
          onkeydown={gotoKey}
        />
      {/if}
    </div>
    <div class="find-row">
      <span id={`${errorId}-goto`} class="find-hint" class:find-hint-miss={gotoMiss}
        >{gotoMiss ? t('appGoToNotFound') : t('appGoToRelativeHint')}</span
      ><span class="find-spacer"></span><button
        type="button"
        class="find-action"
        onclick={() => runGoTo(-1)}>{t('appGoToPrevious')}</button
      ><button type="button" class="find-action" onclick={() => runGoTo(1)}
        >{t('appGoToNext')}</button
      ><button
        type="button"
        class="find-action find-action-primary"
        onclick={() => runGoTo(1, true)}>{t('appGoToTitle')}</button
      >
    </div>
  {/if}
</div>

<style>
  @media (max-width: 639px) {
    .find-panel {
      left: 8px;
      right: 8px;
      min-width: 0;
      max-height: calc(100% - 16px);
      overflow-y: auto;
    }
    .find-row,
    .find-tabs {
      flex-wrap: wrap;
      min-width: 0;
    }
    .find-input {
      flex: 1 1 140px;
      width: auto;
    }
    .find-input,
    .find-row :global(.find-select) {
      min-width: 0;
      max-width: 100%;
    }
    .find-goto-input {
      flex: 1 1 120px;
    }
    .find-btn,
    .find-count {
      flex-shrink: 0;
    }
    .find-results {
      width: auto;
      min-width: 0;
    }
    .find-action,
    .find-results-toggle {
      max-width: 100%;
      height: auto;
      min-height: 26px;
      white-space: normal;
      overflow-wrap: anywhere;
    }
  }
</style>
