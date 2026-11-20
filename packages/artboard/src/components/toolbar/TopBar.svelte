<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { ChevronDown, Command, Download, Play, Presentation, SquarePen } from 'lucide'
  import { resolveKind } from '../../export/html/kind'
  import { canResize } from '../../data/presets'
  import { canBulk } from '../../utils/bulk'
  import { platformShortcuts } from '@gladoffice/i18n'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import { editor } from '../../store/editorStore.svelte'
  import { isVideo } from '../../video/model'
  import { t } from '../../i18n'
  import { locale } from '../../i18n/locale.svelte'
  import { getEditorConfig } from '../config'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'
  import { ui } from '../uiState.svelte'
  import { preview } from '../responsive/preview.svelte'
  import { startShow } from '../actions'
  import { toast } from '../overlays.svelte'
  import { saveMyTemplate, templateFromDeck } from '../panels/myTemplates.svelte'
  import { annotate } from '../../annotate/state.svelte'

  /**
   * Top chrome bar: history, save state and the resize/export entry points. The document's
   * name is its tab's, renamed in the shell (docs/spec/editors.md, Design › No name field).
   */
  const config = getEditorConfig()

  const saveAsTemplate = async () => {
    if (editor.masterView) return
    const template = await saveMyTemplate(config.storage, templateFromDeck(editor.documentNow, ''))
    toast(t('Saved as a template: {name}', { name: template.name }))
  }
</script>

<!-- the File row (docs/spec/shell.md): its geometry is shared; buttons are 28 px (h-7); the
     2 px gap puts quick access where Docs has it (the right cluster keeps its own gaps) -->
<header class="gladoffice-file-row">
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
          separatorBefore: true,
          onSelect: () => (ui.dialog = 'export'),
        },
        { label: t('Print…'), shortcut: '⌘P', onSelect: () => (ui.dialog = 'print') },
        ...(canResize(resolveKind(editor.doc))
          ? [
              {
                label: isVideo(editor.doc) ? t('Resize video') : t('Resize design'),
                onSelect: () => (ui.dialog = 'resize'),
              },
            ]
          : []),
        // a website's title, description, share picture, favicon and language
        ...(resolveKind(editor.doc) === 'site'
          ? [{ label: t('Website settings…'), onSelect: () => (ui.dialog = 'site-settings') }]
          : []),
        ...(canBulk(resolveKind(editor.doc))
          ? [{ label: t('Bulk create'), onSelect: () => (ui.dialog = 'bulk') }]
          : []),
        { label: t('Commands'), shortcut: '⌘K', onSelect: () => (ui.dialog = 'commands') },
        // PowerPoint's Save as Template: the deck's style in My templates
        ...(resolveKind(editor.doc) === 'deck'
          ? [{ label: t('Save as template'), onSelect: () => void saveAsTemplate() }]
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
  />

  <!-- right cluster: tighter on a phone, so a long File label (ファイル) leaves Export on screen;
       below 640 px it may shrink and slide in its own row, never the page (320 px) -->
  <div class="cluster">
    {#if preview.offered}
      <!-- a website's preview width (loaded when first shown) -->
      {#await import('../responsive/WidthSwitch.svelte') then { default: WidthSwitch }}
        <WidthSwitch />
      {/await}
    {/if}
    <button
      type="button"
      onclick={() => (ui.dialog = 'commands')}
      title={t('Search all commands (Ctrl+K)')}
      class="commands"
    >
      <Icon icon={Command} size={14} />
      <span class="commands-label">{t('Commands')}</span>
      <kbd class="commands-kbd">
        {platformShortcuts('⌘K', locale.current)}
      </kbd>
    </button>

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
        <span class="label-lg">{t('Annotate for AI')}</span>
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

    <button
      type="button"
      title={isVideo(editor.doc)
        ? t('Play full screen (Ctrl+Alt+P)')
        : t('Present full screen (Ctrl+Alt+P)')}
      aria-label={isVideo(editor.doc) ? t('Play full screen') : t('Present')}
      onclick={() => (ui.presenting = true)}
      class="present"
    >
      <Icon icon={Play} size={13} />
      <!-- a video plays full screen, not as a slide show (docs/spec/video.md, 2) -->
      <span class="label-lg">{isVideo(editor.doc) ? t('Play full screen') : t('Present')}</span>
    </button>
    {#if resolveKind(editor.doc) === 'deck'}
      <!-- Slide Show › Start: from the beginning, from here, or a custom show -->
      <Popover align="end" width={220}>
        {#snippet trigger(open)}
          <IconBtn
            small
            data-show-menu-button
            data-command="toolbar.top.Slide show options"
            label={t('Slide show options')}
            active={open}
          >
            <Icon icon={ChevronDown} size={14} />
          </IconBtn>
        {/snippet}
        {#snippet children(close)}
          <div class="show-menu" data-start-show>
            <button
              type="button"
              class="show-item"
              data-command="toolbar.top.From beginning"
              onclick={() => {
                close()
                startShow('beginning')
              }}>{t('From beginning')}</button
            >
            <button
              type="button"
              class="show-item"
              data-command="toolbar.top.From current slide"
              onclick={() => {
                close()
                startShow('current')
              }}>{t('From current slide')}</button
            >
            {#each editor.doc.customShows ?? [] as show (show.id)}
              <button
                type="button"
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
            <div class="menu-divider"></div>
            <button
              type="button"
              class="show-item"
              data-custom-shows-open
              onclick={() => {
                close()
                ui.dialog = 'custom-shows'
              }}>{t('Custom slide show…')}</button
            >
          </div>
        {/snippet}
      </Popover>
      <button
        type="button"
        title={t('Presenter view: notes and the next slide here, slides in a second window')}
        aria-label={t('Presenter view')}
        onclick={() => (ui.presenter = true)}
        class="presenter"
      >
        <Icon icon={Presentation} size={14} />
      </button>
    {/if}

    <button
      type="button"
      title={isVideo(editor.doc) ? t('Export video') : t('Export design')}
      aria-label={t('Export')}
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

  .commands {
    display: none;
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

  @media (width >= 48rem) {
    .commands {
      display: flex;
    }
  }

  @media (hover: hover) {
    .commands:hover {
      color: var(--color-ink-700);
      background-color: var(--color-ink-50);
    }
  }

  .commands-label {
    display: none;
  }

  @media (width >= 80rem) {
    .commands-label {
      display: inline;
    }
  }

  .commands-kbd {
    display: none;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.25rem;
    font-size: 10px;
    font-weight: 600;
    color: var(--color-ink-400);
  }

  @media (width >= 80rem) {
    .commands-kbd {
      display: inline;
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

  .menu-divider {
    margin-block: 0.25rem;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
  }

  .presenter {
    display: none;
    height: 1.75rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (width >= 40rem) {
    .presenter {
      display: flex;
    }
  }

  @media (hover: hover) {
    .presenter:hover {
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
