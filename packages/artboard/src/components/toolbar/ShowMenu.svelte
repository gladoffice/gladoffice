<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Present button's menu (design-slide-tools.md, Present button and its menu): the other
     ways to start the show. Loaded when the arrow first opens it, with the Custom shows
     dialog it leads to, out of the editor's first open (TopBar.svelte). -->
<script lang="ts">
  import { Check } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { setShowLoop } from '../../utils/pages'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { ui } from '../uiState.svelte'
  import { startPresenter, startShow } from '../actions'

  let {
    close,
    toArrow,
  }: {
    /** closes the popover */
    close: () => void
    /** the arrow again: a row that leaves the editor in front, or Tab, gives the focus back */
    toArrow: () => void
  } = $props()

  // the menu's keys (docs/spec/accessibility.md, Keyboard): the first row takes the focus,
  // the arrows, Home and End move it round the rows shown, Tab leaves and closes; no key
  // reaches the editor's shortcuts (an arrow would nudge the selection). Escape is the
  // popover's: it closes and gives the focus back to the arrow.
  const rows = (menu: HTMLElement) =>
    [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')].filter(
      (row) => typeof row.checkVisibility !== 'function' || row.checkVisibility(),
    )
  const focusFirst = (menu: HTMLElement) => rows(menu)[0]?.focus()
  function menuKeys(e: KeyboardEvent) {
    e.stopPropagation()
    // Tab goes on from the arrow, as from a closed menu
    if (e.key === 'Tab') {
      toArrow()
      return close()
    }
    const list = rows(e.currentTarget as HTMLElement)
    const at = list.indexOf(document.activeElement as HTMLElement)
    const n = list.length
    const moves: Record<string, number> = {
      ArrowDown: (at + 1) % n,
      // from the menu box itself (a click on a divider focuses it): the last row
      ArrowUp: at < 0 ? n - 1 : (at - 1 + n) % n,
      Home: 0,
      End: n - 1,
    }
    const to = moves[e.key]
    if (to === undefined || !n) return
    e.preventDefault()
    list[to]!.focus()
  }
</script>

<div
  class="show-menu"
  role="menu"
  tabindex="-1"
  aria-label={t('Slide show options')}
  data-start-show
  {@attach focusFirst}
  onkeydown={menuKeys}
>
  <button
    type="button"
    role="menuitem"
    class="show-item"
    data-command="toolbar.top.Normal"
    onclick={() => {
      close()
      startShow('current')
    }}>{t('Normal|slide show')}</button
  >
  <!-- a second window: left out on a phone (quality.md) -->
  <button
    type="button"
    role="menuitem"
    class="show-item presenter-item"
    data-command="toolbar.top.Presenter view"
    onclick={() => {
      close()
      startPresenter()
    }}>{t('Presenter view')}</button
  >
  <button
    type="button"
    role="menuitem"
    class="show-item"
    data-record-talk-open
    data-command="toolbar.top.Record…"
    disabled={!!editor.masterView}
    onclick={() => {
      close()
      toArrow()
      ui.dialog = 'record-talk'
    }}>{t('Record…')}</button
  >
  <div class="menu-divider" role="separator"></div>
  {#each editor.doc.customShows ?? [] as show (show.id)}
    <button
      type="button"
      role="menuitem"
      class="show-item"
      data-play-show={show.name}
      disabled={!show.pages.length}
      onclick={() => {
        close()
        ui.customShow = show.id
        ui.presenting = true
      }}>{show.name}</button
    >
  {/each}
  <button
    type="button"
    role="menuitem"
    class="show-item"
    data-custom-shows-open
    data-command="toolbar.top.Custom slide show…"
    onclick={() => {
      close()
      toArrow()
      ui.dialog = 'custom-shows'
    }}>{t('Custom slide show…')}</button
  >
  <div class="menu-divider" role="separator"></div>
  <!-- PowerPoint's Loop continuously until 'Esc': a deck setting, undoable -->
  <button
    type="button"
    role="menuitemcheckbox"
    aria-checked={!!editor.doc.show?.loop}
    class="show-item show-check"
    data-show-loop
    data-command="toolbar.top.Loop until Esc"
    onclick={() => {
      close()
      toArrow()
      editor.mapDocument((d) => setShowLoop(d, !d.show?.loop))
    }}
    ><span class="check" aria-hidden="true"
      >{#if editor.doc.show?.loop}<Icon icon={Check} size={14} />{/if}</span
    >{t('Loop until Esc')}</button
  >
</div>

<style>
  /* a menu (docs/spec/shell.md, UI consistency: Menus) */
  .show-menu {
    display: flex;
    flex-direction: column;
    padding: 4px;
    color: var(--color-ink-700);
  }

  .show-item {
    display: block;
    width: 100%;
    border-radius: 5px;
    padding: 7px 10px;
    text-align: start;
    font-size: 13px;
    line-height: normal;
  }

  @media (hover: hover) {
    .show-item:hover {
      background-color: var(--ab-hover);
    }
  }

  /* a checkable row: the tick in a column of its own, so the label does not move */
  .show-check {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .check {
    display: inline-flex;
    width: 14px;
    flex-shrink: 0;
  }

  .menu-divider {
    margin-block: 0.25rem;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
  }

  /* the presenter view opens a second window: not on a phone (quality.md) */
  .presenter-item {
    display: none;
  }

  @media (width >= 40rem) {
    .presenter-item {
      display: block;
    }
  }
</style>
