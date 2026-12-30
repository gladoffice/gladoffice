<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { on } from 'svelte/events'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import LibraryButton from '@gladoffice/ui/svelte/LibraryButton.svelte'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import MenuBar from '@gladoffice/ui/svelte/MenuBar.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import { getEditor } from '../../store/editor.svelte'
  import { menusIn } from './menus'
  import { enterMode, VIEW_MODES, viewModeOf } from '../../store/mode'
  import Icon from '../Icon.svelte'
  import { placeImageFromPicker } from '../../store/place-image'
  import { importVectorDocument } from '../../utils/file-operations'
  import { isEditableTarget } from '@gladoffice/ui/editable-target'

  let { onImportLottie }: { onImportLottie(): void } = $props()

  const editor = getEditor()
  const { t } = editor

  let openMenu = $state<string | null>(null)
  let header = $state<HTMLElement>()
  const project = $derived(editor.document.project)
  const mode = $derived(viewModeOf(editor))
  const MODE_ICONS = { design: 'modeDesign', animate: 'modeAnimate', code: 'code' } as const
  // Quick access (docs/spec/shell.md): the history and the unsaved state of this tab
  const canUndo = $derived(editor.document.canUndo())
  const canRedo = $derived(editor.document.canRedo())
  const unsaved = $derived(editor.document.openedUnsaved || editor.document.isDirty())
  const save = () => editor.host.request('save')
  // the default tab: the dialog reads a search's tab only as it opens, so one may be left unread
  const openExport = () => {
    editor.view.exportFormat = null
    editor.view.exportOpen = true
  }

  $effect(() =>
    on(editor.keyTarget, 'keydown', (event) => {
      if (!(event instanceof KeyboardEvent) || event.key !== '?' || isEditableTarget(event.target))
        return
      event.preventDefault()
      openMenu = null
      editor.view.shortcutsOpen = true
    }),
  )

  // the menus beside File, drawn by the shared menu bar (docs/spec/shell.md, Editor families)
  const menus = $derived(menusIn(editor))
</script>

<!-- The File row (docs/spec/shell.md): File, Quick access, then the editor's own menus. -->
<header class="menu-bar gladoffice-file-row" bind:this={header}>
  <FileMenu
    lang={editor.lang}
    background="var(--svg-accent)"
    backgroundHover="var(--svg-accent-hover)"
    onOpen={() => editor.host.request('open')}
    onSave={save}
    onSaveAs={() => editor.host.request('save-as')}
    extraItems={[
      {
        label: t('menu.file.placeImage'),
        command: 'svg.file.placeImage',
        separatorBefore: true,
        onSelect: () => void placeImageFromPicker(editor),
      },
      {
        label: t('menu.file.importLottie'),
        command: 'svg.file.importLottie',
        onSelect: onImportLottie,
      },
      {
        label: t('menu.file.importVector'),
        command: 'svg.file.importVector',
        onSelect: () => void importVectorDocument(editor),
      },
      {
        label: t('menu.file.export'),
        command: 'svg.file.export',
        onSelect: openExport,
      },
    ]}
  />
  <QuickAccess
    lang={editor.lang}
    canSave={unsaved}
    {canUndo}
    {canRedo}
    onSave={save}
    onUndo={() => editor.document.undo()}
    onRedo={() => editor.document.redo()}
    search={() => import('../../command-search').then((m) => m.source(editor, header!))}
  />
  {#if editor.host.openAssets}
    <!-- the library button: the SVG assets in insert mode (svg-editor.md, SVG assets) -->
    <LibraryButton
      label={t('menu.assets')}
      tooltip={t('menu.assetsTip')}
      data="library-button"
      command="svg.library"
      href={editor.host.assetsHref}
      onclick={(event) => {
        // a modified click on the link is the browser's (a new tab)
        if (editor.host.assetsHref) {
          if (!plainClick(event)) return
          event.preventDefault()
        }
        editor.host.openAssets?.()
      }}
    >
      {#snippet icon()}
        <path d="M7 3.5l4 7H3z" /><rect x="13.5" y="3.5" width="7" height="7" rx="1" /><circle
          cx="7"
          cy="17"
          r="3.5"
        /><path d="M13.5 14h7M13.5 17.5h7M13.5 21h4" />
      {/snippet}
    </LibraryButton>
  {/if}
  <MenuBar {menus} label={t('app.applicationMenu')} bind:open={openMenu} />
  <div class="topbar-actions" role="group" aria-label={t('app.applicationMenu')}>
    <div class="mode-switch" role="radiogroup" aria-label={t('mode.switch')}>
      {#each VIEW_MODES as option (option)}
        <button
          type="button"
          role="radio"
          data-command={`svg.mode.${option}`}
          aria-checked={mode === option}
          aria-label={t(`mode.${option}`)}
          title={t(`mode.${option}`)}
          class={mode === option ? 'is-active' : undefined}
          onclick={() => enterMode(editor, option)}><Icon name={MODE_ICONS[option]} /></button
        >
      {/each}
    </div>
    <button class="export-button" type="button" data-command="svg.export" onclick={openExport}
      >{t('menu.file.export')}</button
    >
  </div>
</header>
<!-- The export dialog (with its exporters) and the shortcuts list load on first use. -->
{#if editor.view.exportOpen}
  {#await import('../ExportDialog/ExportDialog.svelte') then { default: ExportDialog }}
    <ExportDialog
      {project}
      currentTime={editor.playback.currentTime}
      onClose={() => {
        editor.view.exportOpen = false
      }}
    />
  {/await}
{/if}
{#if editor.view.shortcutsOpen}
  {#await import('../ShortcutsModal/ShortcutsModal.svelte') then { default: ShortcutsModal }}
    <ShortcutsModal
      onClose={() => {
        editor.view.shortcutsOpen = false
      }}
    />
  {/await}
{/if}
