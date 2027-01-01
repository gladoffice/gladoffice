<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { writeLocalPref } from '@gladoffice/platform/local-pref'
  import type { Editor } from '@tiptap/core'
  import type { Node as PmNode } from '@tiptap/pm/model'
  import { TextSelection, type Transaction } from '@tiptap/pm/state'
  import { isRtlLang, type Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import {
    collectHeadings,
    type HeadingRef,
    type HeadingStyles,
  } from '@gladoffice/docs-core/editor/headings'
  import {
    HIGHLIGHT_CAP,
    RESULTS_LIST_CAP,
    type FindMatch,
  } from '@gladoffice/docs-core/editor/find'
  import {
    buildHeadingTree,
    deleteHeadingSubtree,
    headingAtPos,
    headingKey,
    hitCounts,
    insertHeadingSibling,
    moveHeadingSubtree,
    resultContext,
    selectHeadingSubtree,
    setHeadingLevel,
    visibleRows,
    type NavNode,
  } from '@gladoffice/docs-core/editor/nav-outline'
  import {
    sessionOf,
    persistSession,
    readWidth,
    WIDTH_KEY,
    MIN_WIDTH,
    MAX_WIDTH,
    type NavTab,
  } from '../renderer/navigation-session'
  import { createNavigationSearch, type SearchState } from '../renderer/navigation-search'
  import NavigationPages from './NavigationPages.svelte'
  import NavigationMenu from './NavigationMenu.svelte'
  import { ChevronRight } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { tabList } from '@gladoffice/ui/tab-keys'

  let {
    editor,
    doc,
    zoom,
    pageInfo,
    onClose,
    lang,
  }: {
    editor: Editor
    doc: PmNode
    zoom: number
    pageInfo: { current: number; total: number }
    onClose(): void
    lang: Lang
  } = $props()
  const t: TFunc = (key, values) => translate(lang, key, values)
  let tab = $state<NavTab>('headings')
  let collapsed = $state(new Set<string>())
  let maxLevel = $state(9)
  let query = $state('')
  let searchState = $state.raw<SearchState>({ matches: [], index: 0, scanning: false, error: null })
  let search: ReturnType<typeof createNavigationSearch> | undefined
  let preSearchTab: NavTab = 'headings'
  let width = $state(readWidth())
  let viewportWidth = $state(window.innerWidth)
  const maximumWidth = $derived(
    viewportWidth < 640 ? Math.max(0, Math.floor(viewportWidth * 0.6)) : MAX_WIDTH,
  )
  const minimumWidth = $derived(Math.min(MIN_WIDTH, maximumWidth))
  const displayedWidth = $derived(Math.min(maximumWidth, Math.max(minimumWidth, width)))
  let caret = $state(0)
  let canEdit = $state(false)
  let menu = $state<{ x: number; y: number; index: number } | null>(null)
  let drag = $state<{ index: number; where: 'before' | 'after' } | null>(null)
  let dragFrom: number | null = null
  let treeRoot = $state<HTMLDivElement>()
  /** Closing the heading menu from inside it (Escape, an action) returns focus to its row. */
  function closeMenu() {
    const index = menu?.index
    const inside = !!document.activeElement?.closest('.nav-menu')
    menu = null
    if (inside && index !== undefined)
      treeRoot?.querySelector<HTMLElement>(`[role="treeitem"][data-index="${index}"]`)?.focus()
  }
  let resizeCleanup: (() => void) | undefined
  let layoutVersion = $state(0)
  const styles = $derived(editor.storage.listNumbering?.styles as HeadingStyles | undefined)
  const headings = $derived(collectHeadings(doc, styles, true))
  const tree = $derived(buildHeadingTree(headings))
  const rows = $derived(visibleRows(tree, collapsed, maxLevel))
  const counts = $derived(query ? hitCounts(headings, searchState.matches, doc.content.size) : null)
  const hitPositions = $derived(
    query ? searchState.matches.slice(0, HIGHLIGHT_CAP).map((m) => m.from) : null,
  )
  const currentIndex = $derived.by(() => {
    let idx = headingAtPos(headings, caret)
    const shown = new Set(rows.map((r) => r.node.index))
    const parents = new Map<number, number>()
    const walk = (nodes: NavNode[]) =>
      nodes.forEach((n) => {
        parents.set(n.index, n.parent)
        walk(n.children)
      })
    walk(tree)
    while (idx >= 0 && !shown.has(idx)) idx = parents.get(idx) ?? -1
    return idx
  })
  $effect(() => {
    const current = editor
    untrack(() => {
      const session = sessionOf(current)
      tab = session.tab
      collapsed = new Set(session.collapsed)
      maxLevel = session.maxLevel
      query = session.query
      preSearchTab = tab === 'results' ? 'headings' : tab
      menu = null
      drag = null
      dragFrom = null
      searchState = { matches: [], index: 0, scanning: false, error: null }
      search = createNavigationSearch(current, (state) => (searchState = state))
      if (query) search.schedule(query)
    })
    const ownSearch = search!
    const refresh = () => {
      caret = current.state.selection.from
      canEdit = !current.isDestroyed && current.isEditable
    }
    refresh()
    current.on('selectionUpdate', refresh)
    current.on('update', refresh)
    current.on('destroy', refresh)
    return () => {
      current.off('selectionUpdate', refresh)
      current.off('update', refresh)
      current.off('destroy', refresh)
      ownSearch.dispose()
      resizeCleanup?.()
    }
  })
  $effect(() => {
    if (currentIndex >= 0)
      treeRoot
        ?.querySelector<HTMLElement>(`[data-index="${currentIndex}"]`)
        ?.scrollIntoView({ block: 'nearest' })
  })
  $effect(() => {
    void doc
    void pageInfo.total
    layoutVersion = untrack(() => layoutVersion + 1)
  })
  function setTab(next: NavTab) {
    tab = next
    const session = sessionOf(editor)
    session.tab = next
    persistSession(session)
  }
  function setMaxLevel(next: number) {
    maxLevel = next
    const session = sessionOf(editor)
    session.maxLevel = next
    persistSession(session)
  }
  function setCollapsed(next: Set<string>) {
    collapsed = next
    sessionOf(editor).collapsed = next
  }
  function toggle(ref: HeadingRef) {
    const next = new Set(collapsed)
    const key = headingKey(ref)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setCollapsed(next)
  }
  function onQuery(next: string) {
    if (!query && next) {
      preSearchTab = tab === 'results' ? 'headings' : tab
      setTab('results')
    } else if (query && !next) setTab(preSearchTab)
    query = next
    sessionOf(editor).query = next
    search?.schedule(next)
  }
  function goMatch(match: FindMatch | null) {
    if (!match || editor.isDestroyed) return
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, match.from, match.to)),
    )
    const { node } = editor.view.domAtPos(match.from)
    ;(node instanceof HTMLElement ? node : node.parentElement)?.scrollIntoView({ block: 'center' })
  }
  function jump(pos: number) {
    if (editor.isDestroyed) return
    const { state, view } = editor
    view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(pos + 1), 1)))
    const node = view.nodeDOM(pos)
    if (node instanceof HTMLElement) node.scrollIntoView({ block: 'start' })
    view.focus()
  }
  function run(fn: (tr: Transaction) => boolean, mutation = true) {
    if (editor.isDestroyed || (mutation && !editor.isEditable)) return
    const tr = editor.state.tr
    if (fn(tr)) {
      editor.view.dispatch(tr.scrollIntoView())
      editor.view.focus()
    }
  }
  function action(action: string) {
    if (!menu) return
    const i = menu.index
    if (!headings[i]) return
    if (action === 'promote' || action === 'demote')
      run((tr) =>
        setHeadingLevel(
          tr,
          editor.schema,
          headings[i].pos,
          headings[i].level + (action === 'promote' ? -1 : 1),
          styles,
        ),
      )
    if (action === 'before' || action === 'after')
      run((tr) => insertHeadingSibling(tr, editor.schema, headings, i, action))
    if (action === 'delete') run((tr) => deleteHeadingSubtree(tr, editor.schema, headings, i))
    if (action === 'select')
      run((tr) => {
        selectHeadingSubtree(tr, headings, i)
        return true
      }, false)
    if (action === 'expand') setCollapsed(new Set())
    if (action === 'collapse') setCollapsed(new Set(headings.map(headingKey)))
  }
  function dragStart(e: DragEvent, i: number) {
    if (!editor.isEditable) return
    dragFrom = i
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', headings[i].text)
    }
  }
  function dragOver(e: DragEvent, i: number) {
    if (dragFrom === null || !editor.isEditable) return
    const from = dragFrom
    const end =
      headings.slice(from + 1).find((h) => h.level <= headings[from].level)?.pos ?? doc.content.size
    if (headings[i].pos >= headings[from].pos && headings[i].pos < end) {
      drag = null
      return
    }
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    drag = { index: i, where: e.clientY - rect.top < rect.height / 2 ? 'before' : 'after' }
  }
  function drop(e: DragEvent, i: number) {
    e.preventDefault()
    const from = dragFrom
    const where = drag?.index === i ? drag.where : 'before'
    endDrag()
    if (from !== null) run((tr) => moveHeadingSubtree(tr, headings, from, i, where))
  }
  function endDrag() {
    dragFrom = null
    drag = null
  }
  // the pane stands at the start of the window: at the right in a right-to-left language
  const grows = $derived(isRtlLang(lang) ? -1 : 1)
  function resize(e: PointerEvent) {
    resizeCleanup?.()
    const el = e.currentTarget as HTMLElement,
      startX = e.clientX,
      startW = displayedWidth
    el.setPointerCapture(e.pointerId)
    const move = (event: PointerEvent) =>
      (width = Math.min(
        maximumWidth,
        Math.max(minimumWidth, startW + (event.clientX - startX) * grows),
      ))
    const end = () => {
      resizeCleanup?.()
      writeLocalPref(WIDTH_KEY, String(width))
    }
    resizeCleanup = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', end)
      el.removeEventListener('pointercancel', end)
      resizeCleanup = undefined
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
  }
</script>

<svelte:window onresize={() => (viewportWidth = window.innerWidth)} />

<aside class="nav-pane" style:width="{displayedWidth}px">
  <div class="nav-pane-head">
    <span class="nav-pane-title">{t('appNavTitle')}</span><button
      class="nav-pane-close"
      aria-label={t('appClose')}
      data-tip={t('appClose')}
      onclick={onClose}
      ><svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width={20 / 14}
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg
      ></button
    >
  </div>
  <div class="nav-search">
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width={20 / 13}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"><circle cx="6.9" cy="6.9" r="4.2" /><path d="M 10 10 13.4 13.4" /></svg
    >
    <input
      class="nav-search-input"
      type="search"
      value={query}
      placeholder={t('appNavSearch')}
      aria-label={t('appNavSearch')}
      spellcheck={false}
      oninput={(e) => onQuery(e.currentTarget.value)}
      onkeydown={(e) => {
        if (isComposing(e)) return
        if (e.key === 'Enter') {
          e.preventDefault()
          goMatch(search?.step(e.shiftKey ? -1 : 1) ?? null)
        } else if (e.key === 'Escape' && query) {
          e.preventDefault()
          onQuery('')
        }
      }}
    />
    {#if query}<span class="nav-search-count"
        >{searchState.scanning
          ? '…'
          : !searchState.matches.length
            ? '0'
            : `${searchState.index + 1}/${searchState.matches.length}`}</span
      >{/if}
  </div>
  <div class="nav-tabs" role="tablist" aria-label={t('appNavTitle')} {@attach tabList}>
    {#each ['headings', 'pages', 'results'] as id}
      <button
        role="tab"
        type="button"
        aria-selected={tab === id}
        class="nav-tab"
        class:on={tab === id}
        onclick={() => setTab(id as NavTab)}
        >{t(
          id === 'headings'
            ? 'appNavTabHeadings'
            : id === 'pages'
              ? 'appNavTabPages'
              : 'appNavTabResults',
        )}</button
      >
    {/each}
  </div>
  <div class="nav-body">
    {#if tab === 'headings'}
      <div
        class="nav-tree"
        role="tree"
        tabindex="-1"
        bind:this={treeRoot}
        ondragleave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) drag = null
        }}
      >
        {#each rows as row (`${headingKey(row.node.ref)}-${row.node.index}`)}
          {@const i = row.node.index}
          {@const count = counts?.subtree[i] ?? 0}
          <div
            class="nav-row"
            class:on={i === currentIndex}
            class:dim={!!counts && count === 0}
            class:drop-before={drag?.index === i && drag.where === 'before'}
            class:drop-after={drag?.index === i && drag.where === 'after'}
            role="treeitem"
            aria-level={row.node.ref.level}
            aria-expanded={row.hasChildren ? !row.collapsed : undefined}
            aria-selected={i === currentIndex}
            data-index={i}
            data-tip={row.node.ref.text}
            tabindex="0"
            draggable={canEdit}
            style:padding-inline-start="{6 + row.depth * 14}px"
            onclick={() => jump(row.node.ref.pos)}
            onkeydown={(e) => {
              if (e.key === 'Enter') jump(row.node.ref.pos)
              else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                e.preventDefault()
                const rect = e.currentTarget.getBoundingClientRect()
                menu = { x: rect.left, y: rect.bottom, index: i }
              }
            }}
            oncontextmenu={(e) => {
              e.preventDefault()
              menu = { x: e.clientX, y: e.clientY, index: i }
            }}
            ondragstart={(e) => dragStart(e, i)}
            ondragover={(e) => dragOver(e, i)}
            ondrop={(e) => drop(e, i)}
            ondragend={endDrag}
          >
            <button
              type="button"
              class="nav-twisty"
              class:leaf={!row.hasChildren}
              class:closed={row.collapsed}
              tabindex="-1"
              aria-label={row.collapsed ? t('appNavExpand') : t('appNavCollapse')}
              onclick={(e) => {
                e.stopPropagation()
                if (row.hasChildren) toggle(row.node.ref)
              }}
              >{#if row.hasChildren}<Icon
                  icon={ChevronRight}
                  size={12}
                  mirrors={row.collapsed}
                />{/if}</button
            >
            <span class="nav-row-text">{row.node.ref.text || '\u00a0'}</span>
            {#if counts && count > 0}<span class="nav-badge" title={t('appFindResults', { count })}
                >{count}</span
              >{/if}
          </div>
        {/each}
        {#if rows.length === 0}<div class="nav-empty">{t('appNavNoHeadings')}</div>{/if}
      </div>
    {:else if tab === 'pages'}
      <NavigationPages
        {editor}
        {zoom}
        width={displayedWidth}
        {layoutVersion}
        currentPage={pageInfo.current}
        {hitPositions}
        {lang}
      />
    {:else}
      <div class="nav-results" role="listbox" aria-label={t('appNavTabResults')}>
        {#if !query}<div class="nav-empty">{t('appNavSearchHint')}</div>{/if}
        {#if query && !searchState.scanning && !searchState.matches.length}<div class="nav-empty">
            {t('appNavNoResults')}
          </div>{/if}
        {#each searchState.matches.slice(0, RESULTS_LIST_CAP) as match, i (`${match.from}-${i}`)}
          {@const ctx = resultContext(match)}
          <button
            type="button"
            role="option"
            aria-selected={i === searchState.index}
            class="nav-result"
            class:on={i === searchState.index}
            onclick={() => goMatch(search?.go(i) ?? null)}
            ><span class="nav-result-ctx">{ctx.before}</span><mark>{ctx.hit}</mark><span
              class="nav-result-ctx">{ctx.after}</span
            ></button
          >
        {/each}
        {#if searchState.matches.length > RESULTS_LIST_CAP}<div class="nav-results-note">
            {t('appFindResultsCapped', {
              shown: RESULTS_LIST_CAP,
              total: searchState.matches.length,
            })}
          </div>{/if}
      </div>
    {/if}
  </div>
  <!-- A focusable separator is the ARIA window splitter pattern. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="nav-pane-resizer"
    role="separator"
    aria-orientation="vertical"
    aria-valuenow={displayedWidth}
    aria-valuemin={minimumWidth}
    aria-valuemax={maximumWidth}
    tabindex="0"
    onpointerdown={resize}
    onkeydown={(e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        width = Math.min(
          maximumWidth,
          Math.max(minimumWidth, displayedWidth + (e.key === 'ArrowLeft' ? -10 : 10) * grows),
        )
        writeLocalPref(WIDTH_KEY, String(width))
      }
    }}
  ></div>
  {#if menu && headings[menu.index]}<NavigationMenu
      {...menu}
      heading={headings[menu.index]}
      {canEdit}
      {maxLevel}
      {lang}
      onClose={closeMenu}
      onAction={action}
      onShowLevels={setMaxLevel}
    />{/if}
</aside>

<style>
  @media (max-width: 639px) {
    .nav-pane-resizer {
      inset-inline-end: 0;
    }
  }
</style>
