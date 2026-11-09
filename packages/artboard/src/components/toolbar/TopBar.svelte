<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import {
    ChevronDown,
    Command,
    Download,
    Play,
    Presentation,
    Redo2,
    SquarePen,
    Undo2,
  } from 'lucide'
  import { resolveKind } from '../../export/html/kind'
  import { canResize } from '../../data/presets'
  import { canBulk } from '../../utils/bulk'
  import { platformShortcuts } from '@gladoffice/i18n'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { locale } from '../../i18n/locale.svelte'
  import { getEditorConfig } from '../config'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'
  import { ui } from '../uiState.svelte'
  import { preview } from '../responsive/preview.svelte'
  import { startShow } from '../actions'
  import { toast } from '../overlays.svelte'
  import { saveMyTemplate, templateFromDeck } from '../panels/myTemplates.svelte'
  import { annotate } from '../../annotate/state.svelte'

  /**
   * Top chrome bar: document name, history, save state and
   * the resize/export entry points.
   */
  const config = getEditorConfig()

  /** the name being typed; null shows the document's */
  let draft = $state<string | null>(null)
  const shown = $derived(draft ?? editor.doc.name)

  const saveAsTemplate = async () => {
    if (editor.masterView) return
    const template = await saveMyTemplate(config.storage, templateFromDeck(editor.documentNow, ''))
    toast(t('Saved as a template: {name}', { name: template.name }))
  }

  const commitName = () => {
    const next = draft?.trim()
    if (next && next !== editor.doc.name) editor.renameDoc(next)
    draft = null
  }
</script>

<!-- the File row (docs/spec/shell.md): its geometry is shared; buttons are 28 px (h-7) -->
<header class="gladoffice-file-row shrink-0 gap-1 border-ink-100 bg-surface sm:gap-1.5">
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
          label: t('Export design'),
          separatorBefore: true,
          onSelect: () => (ui.dialog = 'export'),
        },
        { label: t('Print…'), shortcut: '⌘P', onSelect: () => (ui.dialog = 'print') },
        ...(canResize(resolveKind(editor.doc))
          ? [{ label: t('Resize design'), onSelect: () => (ui.dialog = 'resize') }]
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

  <!-- document name — borderless inline rename -->
  <input
    value={shown}
    title={t('Rename design')}
    aria-label={t('Design name')}
    spellcheck="false"
    oninput={(e) => (draft = e.currentTarget.value)}
    onblur={commitName}
    onkeydown={(e) => {
      if (e.key === 'Escape') draft = null
      if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
    }}
    class="h-7 min-w-0 max-w-56 shrink rounded-lg border border-transparent bg-transparent px-2 text-sm font-medium text-ink-900 outline-none transition-colors hover:border-ink-200 focus:border-brand-400"
    style:width="{Math.min(28, Math.max(8, shown.length + 2))}ch"
  />

  <IconBtn
    small
    label={t('Undo (Ctrl+Z)')}
    disabled={!editor.past.length}
    onclick={() => editor.undo()}
  >
    <Icon icon={Undo2} size={16} />
  </IconBtn>
  <IconBtn
    small
    label={t('Redo (Ctrl+Shift+Z)')}
    disabled={!editor.future.length}
    onclick={() => editor.redo()}
  >
    <Icon icon={Redo2} size={16} />
  </IconBtn>

  <!-- right cluster: tighter on a phone, so a long File label (ファイル) leaves Export on screen;
       below 640 px it may shrink and slide in its own row, never the page (320 px) -->
  <div
    class="ml-auto flex min-w-0 items-center gap-1 overflow-x-auto sm:shrink-0 sm:gap-2 sm:overflow-x-visible"
  >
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
      class="hidden h-7 items-center gap-1.5 rounded-lg px-2 text-xs text-ink-400 transition-colors hover:bg-ink-50 hover:text-ink-700 md:flex"
    >
      <Icon icon={Command} size={14} />
      <span class="hidden xl:inline">{t('Commands')}</span>
      <kbd
        class="hidden rounded border border-ink-200 px-1 text-[10px] font-semibold text-ink-400 xl:inline"
      >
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
        class="flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs text-ink-400 transition-colors hover:bg-ink-50 hover:text-ink-600"
      >
        <span class="h-1.5 w-1.5 shrink-0 rounded-full {editor.dirty ? 'bg-warning' : 'bg-success'}"
        ></span>
        <span class="hidden sm:inline">{editor.dirty ? t('Unsaved changes') : t('Saved')}</span>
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
        onclick={() => annotate.toggle()}
        class="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors {annotate.active
          ? 'border-brand-300 bg-brand-50 text-brand-700'
          : 'border-ink-200 text-ink-700 hover:bg-ink-50'}"
      >
        <Icon icon={SquarePen} size={14} />
        <span class="hidden lg:inline">{t('Annotate for AI')}</span>
      </button>
    {/if}
    {#if canResize(resolveKind(editor.doc))}
      <button
        type="button"
        title={t('Resize design')}
        onclick={() => (ui.dialog = 'resize')}
        class="hidden h-7 shrink-0 rounded-lg border border-ink-200 px-3 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50 sm:block"
      >
        {t('Resize')}
      </button>
    {/if}

    <button
      type="button"
      title={t('Present full screen (Ctrl+Alt+P)')}
      aria-label={t('Present')}
      onclick={() => (ui.presenting = true)}
      class="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50"
    >
      <Icon icon={Play} size={13} />
      <span class="hidden lg:inline">{t('Present')}</span>
    </button>
    {#if resolveKind(editor.doc) === 'deck'}
      <!-- Slide Show › Start: from the beginning, from here, or a custom show -->
      <Popover align="end" width={220}>
        {#snippet trigger(open)}
          <IconBtn small data-show-menu-button label={t('Slide show options')} active={open}>
            <Icon icon={ChevronDown} size={14} />
          </IconBtn>
        {/snippet}
        {#snippet children(close)}
          {@const item = 'block w-full rounded-md px-3 py-1.5 text-left text-xs hover:bg-ink-50'}
          <div class="flex flex-col p-1 text-ink-700" data-start-show>
            <button
              type="button"
              class={item}
              onclick={() => {
                close()
                startShow('beginning')
              }}>{t('From beginning')}</button
            >
            <button
              type="button"
              class={item}
              onclick={() => {
                close()
                startShow('current')
              }}>{t('From current slide')}</button
            >
            {#each editor.doc.customShows ?? [] as show (show.id)}
              <button
                type="button"
                class={item}
                data-play-show={show.name}
                disabled={!show.pages.length}
                onclick={() => {
                  close()
                  ui.customShow = show.id
                  ui.presenting = true
                }}>{show.name}</button
              >
            {/each}
            <div class="my-1 border-t border-ink-100"></div>
            <button
              type="button"
              class={item}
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
        class="hidden h-7 shrink-0 items-center justify-center rounded-lg sm:flex border border-ink-200 px-2 text-ink-700 transition-colors hover:bg-ink-50"
      >
        <Icon icon={Presentation} size={14} />
      </button>
    {/if}

    <button
      type="button"
      title={t('Export design')}
      aria-label={t('Export')}
      onclick={() => (ui.dialog = 'export')}
      class="flex h-7 shrink-0 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-on-brand transition-colors hover:bg-brand-700"
    >
      <Icon icon={Download} size={14} />
      <span class="hidden sm:inline">{t('Export')}</span>
    </button>
  </div>
</header>
