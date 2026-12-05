<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { Check, ChevronDown, Download, Play, SquarePen } from 'lucide'
  import { setShowLoop } from '../../utils/pages'
  import { resolveKind } from '../../export/html/kind'
  import { canResize } from '../../data/presets'
  import { canBulk } from '../../utils/bulk'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import { editor } from '../../store/editorStore.svelte'
  import { isVideo } from '../../video/model'
  import { t } from '../../i18n'
  import { locale } from '../../i18n/locale.svelte'
  import { getEditorConfig } from '../config'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Popover from '../ui/Popover.svelte'
  import { ui } from '../uiState.svelte'
  import { preview } from '../responsive/preview.svelte'
  import { startPresenter, startShow } from '../actions'
  import { saveAsTemplate } from '../panels/myTemplates.svelte'
  import { annotate } from '../../annotate/state.svelte'
  import { loadAiMark } from '@gladoffice/ui/ai-mark-load'

  /**
   * Top chrome bar: history, save state and the resize/export entry points. The document's
   * name is its tab's, renamed in the shell (docs/spec/editors.md, Design › No name field).
   */
  const config = getEditorConfig()
  let bar = $state<HTMLElement>()

  // the browser copy and the template file (design-slides-more.md, My templates)
  const saveDeckAsTemplate = () => {
    if (!editor.masterView) void saveAsTemplate(config, editor.documentNow, '')
  }

  // the present menu's keys (docs/spec/accessibility.md, Keyboard): the first row takes the
  // focus, the arrows, Home and End move it round the rows shown, Tab leaves and closes;
  // no key reaches the editor's shortcuts (an arrow would nudge the selection). Escape is
  // the popover's: it closes and gives the focus back to the arrow.
  const rows = (menu: HTMLElement) =>
    [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')].filter(
      (row) => typeof row.checkVisibility !== 'function' || row.checkVisibility(),
    )
  const focusFirst = (menu: HTMLElement) => rows(menu)[0]?.focus()
  /** the arrow again: a row that leaves the editor in front, or Tab, gives the focus back */
  const toArrow = () => bar?.querySelector<HTMLElement>('[data-show-menu-button]')?.focus()
  function menuKeys(e: KeyboardEvent, close: () => void) {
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

<!-- the File row (docs/spec/shell.md): its geometry is shared; buttons are 28 px (h-7); the
     2 px gap puts quick access where Docs has it (the right cluster keeps its own gaps) -->
<header bind:this={bar} class="gladoffice-file-row">
  {#if config.request}
    {@const request = config.request}
    <FileMenu
      background="var(--color-brand-600)"
      backgroundHover="var(--color-brand-700)"
      lang={locale.current}
      onOpen={() => request('open')}
      onSave={() => request('save')}
      onSaveAs={() => request('save-as')}
      extraItems={[
        {
          label: isVideo(editor.doc) ? t('Export video') : t('Export design'),
          command: 'file.export',
          separatorBefore: true,
          onSelect: () => (ui.dialog = 'export'),
        },
        {
          label: t('Print…'),
          command: 'file.print',
          shortcut: '⌘P',
          onSelect: () => (ui.dialog = 'print'),
        },
        ...(canResize(resolveKind(editor.doc))
          ? [
              {
                label: isVideo(editor.doc) ? t('Resize video') : t('Resize design'),
                command: 'file.resize',
                onSelect: () => (ui.dialog = 'resize'),
              },
            ]
          : []),
        // the Info and the fonts the file embeds (document-info.md; font-embedding.md, 2)
        {
          label: t('Document properties…'),
          command: 'file.documentProperties',
          onSelect: () => (ui.dialog = 'document-properties'),
        },
        // a website's title, description, share picture, favicon and language
        ...(resolveKind(editor.doc) === 'site'
          ? [
              {
                label: t('Website settings…'),
                command: 'file.siteSettings',
                onSelect: () => (ui.dialog = 'site-settings'),
              },
            ]
          : []),
        ...(canBulk(resolveKind(editor.doc))
          ? [
              {
                label: t('Bulk create'),
                command: 'file.bulk',
                onSelect: () => (ui.dialog = 'bulk'),
              },
            ]
          : []),
        // PowerPoint's Save as Template: the deck's style in My templates
        ...(resolveKind(editor.doc) === 'deck'
          ? [
              {
                label: t('Save as template'),
                command: 'file.saveAsTemplate',
                onSelect: saveDeckAsTemplate,
              },
            ]
          : []),
      ]}
    />
  {/if}

  <QuickAccess
    lang={locale.current}
    separator={false}
    canSave={!!config.request && editor.unsaved}
    canUndo={editor.past.length > 0}
    canRedo={editor.future.length > 0}
    onSave={() => config.request?.('save')}
    onUndo={() => editor.undo()}
    onRedo={() => editor.redo()}
    search={() =>
      import('../command-search').then((m) =>
        m.source({ bar: () => bar, toPptx: () => !!config.toPptx }),
      )}
  />

  <!-- right cluster: tighter on a phone, so a long File label (ファイル) leaves Export on screen;
       below 640 px it may shrink and slide in its own row, never the page (320 px) -->
  <div class="cluster" role="group" aria-label={t('Top bar')}>
    {#if preview.offered}
      <!-- a website's preview width (loaded when first shown) -->
      {#await import('../responsive/WidthSwitch.svelte') then { default: WidthSwitch }}
        <WidthSwitch />
      {/await}
    {/if}

    {#if config.request}
      <button
        type="button"
        onclick={() => config.request?.('save')}
        title={editor.dirty
          ? t('You have unsaved changes — click to save now')
          : t('All changes saved — click to save again')}
        class="save-state"
      >
        <span class="save-dot {editor.dirty ? 'dirty' : ''}"></span>
        <span class="label-sm">{editor.dirty ? t('Unsaved changes') : t('Saved')}</span>
      </button>
    {/if}

    {#if annotate.available && !editor.masterView}
      <!-- Annotate for AI (docs/spec/editors.md): only while an AI is reachable, and not
           in Slide Master view (an AI is sent the slides) -->
      <button
        type="button"
        title={t('Mark up this page for the AI')}
        aria-label={t('Annotate for AI')}
        aria-pressed={annotate.active}
        data-annotate-open
        data-command="toolbar.top.Annotate for AI"
        onclick={() => annotate.toggle()}
        class="annotate {annotate.active ? 'active' : ''}"
      >
        <Icon icon={SquarePen} size={14} />
        <span class="label-lg">{t('Annotate for AI')}</span>{#await loadAiMark()}<span
            style="display:inline-block;width:14px"
            aria-hidden="true"
          ></span>{:then { default: AiMark }}<AiMark
            lang={locale.current}
          />{:catch}<!-- no mark -->{/await}
      </button>
    {/if}
    {#if canResize(resolveKind(editor.doc))}
      <button
        type="button"
        title={isVideo(editor.doc) ? t('Resize video') : t('Resize design')}
        data-command={isVideo(editor.doc)
          ? 'toolbar.top.Resize video'
          : 'toolbar.top.Resize design'}
        onclick={() => (ui.dialog = 'resize')}
        class="resize-btn"
      >
        {t('Resize')}
      </button>
    {/if}

    <!-- full screen from the current slide (design-slide-tools.md, Present button and its
         menu); a video plays full screen, not as a slide show (docs/spec/video.md, 2) -->
    {#snippet present(split: boolean)}
      <button
        type="button"
        title={isVideo(editor.doc) ? t('Play full screen (⌥⌘P)') : t('Present full screen (⌥⌘P)')}
        aria-label={isVideo(editor.doc) ? t('Play full screen') : t('Present')}
        data-command={isVideo(editor.doc) ? 'toolbar.top.Play full screen' : 'toolbar.top.Present'}
        onclick={() => startShow('current')}
        class="present {split ? 'split-main' : ''}"
      >
        <Icon icon={Play} size={13} />
        <span class="label-lg">{isVideo(editor.doc) ? t('Play full screen') : t('Present')}</span>
      </button>
    {/snippet}
    <!-- Slide Master view is a deck's, whatever its master pages make resolveKind say -->
    {#if editor.masterView || resolveKind(editor.doc) === 'deck'}
      <!-- one split button: Present, and the arrow for the other ways to start the show -->
      <div class="present-split" data-present-split>
        {@render present(true)}
        <Popover align="end" width={220}>
          {#snippet trigger(open)}
            <button
              type="button"
              title={t('Slide show options')}
              aria-label={t('Slide show options')}
              data-show-menu-button
              data-command="toolbar.top.Slide show options"
              class="split-arrow {open ? 'open' : ''}"
            >
              <Icon icon={ChevronDown} size={14} />
            </button>
          {/snippet}
          {#snippet children(close)}
            <div
              class="show-menu"
              role="menu"
              tabindex="-1"
              aria-label={t('Slide show options')}
              data-start-show
              {@attach focusFirst}
              onkeydown={(e) => menuKeys(e, close)}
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
          {/snippet}
        </Popover>
      </div>
    {:else}
      {@render present(false)}
    {/if}

    <button
      type="button"
      title={isVideo(editor.doc) ? t('Export video') : t('Export design')}
      aria-label={t('Export')}
      data-command="toolbar.top.Export"
      onclick={() => (ui.dialog = 'export')}
      class="export"
    >
      <Icon icon={Download} size={14} />
      <span class="label-sm">{t('Export')}</span>
    </button>
  </div>
</header>

<style>
  .gladoffice-file-row {
    flex-shrink: 0;
    gap: 0.125rem;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
  }

  .cluster {
    margin-left: auto;
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.25rem;
    overflow-x: auto;
  }

  @media (width >= 40rem) {
    .cluster {
      gap: 0.5rem;
      overflow-x: visible;
      flex-shrink: 0;
    }
  }

  .save-state {
    display: flex;
    height: 1.75rem;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    padding-inline: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .save-state:hover {
      color: var(--color-ink-600);
      background-color: var(--color-ink-50);
    }
  }

  .save-dot {
    height: 0.375rem;
    width: 0.375rem;
    flex-shrink: 0;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-success);
  }

  .dirty {
    background-color: var(--color-warning);
  }

  .label-sm {
    display: none;
  }

  @media (width >= 40rem) {
    .label-sm {
      display: inline;
    }
  }

  .annotate,
  .present {
    display: flex;
    height: 1.75rem;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.625rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    cursor: pointer;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .active {
    border-color: var(--color-brand-300);
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .annotate:not(.active):hover {
      background-color: var(--color-ink-50);
    }
  }

  .label-lg {
    display: none;
  }

  @media (width >= 64rem) {
    .label-lg {
      display: inline;
    }
  }

  .resize-btn {
    display: none;
    height: 1.75rem;
    flex-shrink: 0;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (width >= 40rem) {
    .resize-btn {
      display: block;
    }
  }

  @media (hover: hover) {
    .resize-btn:hover {
      background-color: var(--color-ink-50);
    }
  }

  @media (hover: hover) {
    .present:hover {
      background-color: var(--color-ink-50);
    }
  }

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
    text-align: left;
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

  /* Present and its arrow: one rounded box, the divider in the border's colour; each half
     keeps its own focus ring (the editor's, editor.css) */
  .present-split {
    display: flex;
    height: 1.75rem;
    flex-shrink: 0;
    align-items: stretch;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
  }

  .present.split-main {
    height: 100%;
    border-style: none;
    border-radius: 0;
    border-start-start-radius: calc(0.5rem - 1px);
    border-end-start-radius: calc(0.5rem - 1px);
  }

  .split-arrow {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-inline-start: 1px solid var(--color-ink-200);
    border-start-end-radius: calc(0.5rem - 1px);
    border-end-end-radius: calc(0.5rem - 1px);
    padding-inline: 0.375rem;
    color: var(--color-ink-700);
    cursor: pointer;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .split-arrow.open {
    background-color: var(--color-ink-50);
  }

  @media (hover: hover) {
    .split-arrow:hover {
      background-color: var(--color-ink-50);
    }
  }

  .export {
    display: flex;
    height: 1.75rem;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    background-color: var(--color-brand-600);
    padding-inline: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-on-brand);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .export:hover {
      background-color: var(--color-brand-700);
    }
  }
</style>
