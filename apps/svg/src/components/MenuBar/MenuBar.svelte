<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { on } from 'svelte/events'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import LibraryButton from '@gladoffice/ui/svelte/LibraryButton.svelte'
  import MenuBar, { type MenuBarEntry } from '@gladoffice/ui/svelte/MenuBar.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import { getEditor } from '../../store/editor.svelte'
  import {
    arrangeSelection,
    canConvertSelectionToPath,
    convertSelectionToPath,
    copySelection,
    cutSelection,
    deleteSelection,
    duplicateSelection,
    groupSelection,
    hasClipboardContent,
    pasteClipboard,
    selectAll,
    ungroupSelection,
  } from '../../store/editor-actions'
  import {
    canEditSelectedPaths,
    reverseSelectedPaths,
    simplifySelectedPaths,
  } from '../../store/path-ops-actions'
  import {
    canMakeClip,
    canReleaseClip,
    makeClipSelection,
    releaseClipSelection,
  } from '../../store/clip-actions'
  import { BOOLEAN_MODES, booleanSelection, canBooleanSelection } from '../../store/boolean-actions'
  import { enterMode } from '../../store/mode'
  import { insertAssetFromPicker } from '../../store/insert-asset'
  import { placeImageFromPicker } from '../../store/place-image'
  import { isEditableTarget } from '@gladoffice/ui/editable-target'
  import { platformKeys } from '../../utils/platform-keys'

  let { onImportLottie }: { onImportLottie(): void } = $props()

  const editor = getEditor()
  const { t } = editor

  type MenuName = 'edit' | 'view' | 'help'

  let openMenu = $state<string | null>(null)
  let exportOpen = $state(false)
  let shortcutsOpen = $state(false)
  const project = $derived(editor.document.project)
  const selectedIds = $derived(editor.selection.selectedIds)
  const mode = $derived(editor.mode.mode)
  // Quick access (docs/spec/shell.md): the history and the unsaved state of this tab
  const canUndo = $derived(editor.document.canUndo())
  const canRedo = $derived(editor.document.canRedo())
  const unsaved = $derived(editor.document.isDirty())
  const save = () => editor.host.request('save')

  $effect(() =>
    on(editor.keyTarget, 'keydown', (event) => {
      if (!(event instanceof KeyboardEvent) || event.key !== '?' || isEditableTarget(event.target))
        return
      event.preventDefault()
      openMenu = null
      shortcutsOpen = true
    }),
  )

  // the menus beside File, drawn by the shared menu bar (docs/spec/shell.md, Editor families)
  const menus = $derived(
    (['edit', 'view', 'help'] as const).map((id) => ({
      id,
      label: t(`menu.${id}`),
      entries: () =>
        actionsFor(id).map((entry) =>
          entry === 'separator' || !entry.shortcut
            ? entry
            : { ...entry, shortcut: platformKeys(entry.shortcut) },
        ),
    })),
  )

  // Called from the open popover only; undo, redo and paste read the stores
  // directly and change together with the project it depends on.
  function actionsFor(menu: MenuName): MenuBarEntry[] {
    const hasSelection = selectedIds.length > 0
    switch (menu) {
      case 'edit':
        return [
          {
            label: t('menu.edit.undo'),
            shortcut: t('shortcuts.keys.undo'),
            disabled: !editor.document.canUndo(),
            run: () => editor.document.undo(),
          },
          {
            label: t('menu.edit.redo'),
            shortcut: t('shortcuts.keys.redo'),
            disabled: !editor.document.canRedo(),
            run: () => editor.document.redo(),
          },
          'separator',
          {
            label: t('menu.edit.cut'),
            shortcut: t('shortcuts.keys.cut'),
            disabled: !hasSelection,
            run: () => cutSelection(editor),
          },
          {
            label: t('menu.edit.copy'),
            shortcut: t('shortcuts.keys.copy'),
            disabled: !hasSelection,
            run: () => copySelection(editor),
          },
          {
            label: t('menu.edit.paste'),
            shortcut: t('shortcuts.keys.paste'),
            disabled: !hasClipboardContent(editor),
            run: () => pasteClipboard(editor),
          },
          {
            label: t('menu.edit.duplicate'),
            shortcut: t('shortcuts.keys.duplicate'),
            disabled: !hasSelection,
            run: () => duplicateSelection(editor),
          },
          {
            label: t('menu.edit.delete'),
            shortcut: t('shortcuts.keys.delete'),
            disabled: !hasSelection,
            danger: true,
            run: () => deleteSelection(editor),
          },
          {
            label: t('menu.edit.selectAll'),
            shortcut: t('shortcuts.keys.selectAll'),
            disabled: project.rootIds.length === 0,
            run: () => selectAll(editor),
          },
          'separator',
          {
            label: t('menu.edit.group'),
            shortcut: t('shortcuts.keys.group'),
            disabled: !hasSelection,
            run: () => groupSelection(editor),
          },
          {
            label: t('menu.edit.ungroup'),
            shortcut: t('shortcuts.keys.ungroup'),
            disabled: !selectedIds.some((id) => project.nodes[id]?.type === 'group'),
            run: () => ungroupSelection(editor),
          },
          {
            label: t('menu.edit.makeClip'),
            disabled: !canMakeClip(editor),
            run: () => makeClipSelection(editor),
          },
          {
            label: t('menu.edit.releaseClip'),
            disabled: !canReleaseClip(editor),
            run: () => releaseClipSelection(editor),
          },
          'separator',
          {
            label: t('menu.edit.bringForward'),
            shortcut: t('shortcuts.keys.bringForward'),
            disabled: !hasSelection,
            run: () => arrangeSelection(editor, 'forward'),
          },
          {
            label: t('menu.edit.sendBackward'),
            shortcut: t('shortcuts.keys.sendBackward'),
            disabled: !hasSelection,
            run: () => arrangeSelection(editor, 'backward'),
          },
          {
            label: t('menu.edit.bringToFront'),
            shortcut: t('shortcuts.keys.bringToFront'),
            disabled: !hasSelection,
            run: () => arrangeSelection(editor, 'front'),
          },
          {
            label: t('menu.edit.sendToBack'),
            shortcut: t('shortcuts.keys.sendToBack'),
            disabled: !hasSelection,
            run: () => arrangeSelection(editor, 'back'),
          },
          'separator',
          {
            label: t('menu.edit.convertToPath'),
            shortcut: t('shortcuts.keys.convertToPath'),
            disabled: !canConvertSelectionToPath(editor),
            run: () => convertSelectionToPath(editor),
          },
          {
            label: t('menu.edit.reversePath'),
            disabled: !canEditSelectedPaths(editor),
            run: () => reverseSelectedPaths(editor),
          },
          {
            label: t('menu.edit.simplifyPath'),
            disabled: !canEditSelectedPaths(editor),
            run: () => simplifySelectedPaths(editor),
          },
          'separator',
          ...BOOLEAN_MODES.map((mode) => ({
            label: t(`menu.edit.${mode}`),
            disabled: !canBooleanSelection(editor),
            run: () => void booleanSelection(editor, mode),
          })),
        ]
      case 'view':
        return [
          {
            label: t('menu.view.designMode'),
            // Shift+A toggles: shown once, on the mode it switches to
            shortcut: mode === 'design' ? undefined : t('shortcuts.keys.toggleMode'),
            checked: mode === 'design',
            run: () => enterMode(editor, 'design'),
          },
          {
            label: t('menu.view.animateMode'),
            shortcut: mode === 'animate' ? undefined : t('shortcuts.keys.toggleMode'),
            checked: mode === 'animate',
            run: () => enterMode(editor, 'animate'),
          },
          'separator',
          {
            label: t('bones.showBones'),
            checkbox: true,
            checked: editor.view.showBones,
            disabled: Object.keys(project.bones ?? {}).length === 0,
            run: () => editor.view.setShowBones(!editor.view.showBones),
          },
          {
            label: t('menu.view.snap'),
            checkbox: true,
            checked: editor.view.snap,
            run: () => editor.view.setSnap(!editor.view.snap),
          },
        ]
      case 'help':
        return [
          {
            label: t('menu.help.shortcuts'),
            shortcut: t('shortcuts.keys.open'),
            run: () => {
              shortcutsOpen = true
            },
          },
        ]
    }
  }
</script>

<!-- The File row (docs/spec/shell.md): File, Quick access, then the editor's own menus. -->
<header class="menu-bar gladoffice-file-row">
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
        separatorBefore: true,
        onSelect: () => void placeImageFromPicker(editor),
      },
      { label: t('menu.file.importLottie'), onSelect: onImportLottie },
      {
        label: t('menu.file.export'),
        onSelect: () => {
          exportOpen = true
        },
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
  />
  {#if editor.host.pickAsset}
    <!-- the library button: the SVG assets in insert mode (svg-editor.md, SVG assets) -->
    <LibraryButton
      label={t('menu.assets')}
      tooltip={t('menu.assetsTip')}
      data="library-button"
      onclick={() => void insertAssetFromPicker(editor)}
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
  <div class="topbar-actions">
    <div class="mode-switch" role="radiogroup" aria-label={t('mode.switch')}>
      {#each ['design', 'animate'] as const as option (option)}
        <button
          type="button"
          role="radio"
          aria-checked={mode === option}
          class={mode === option ? 'is-active' : undefined}
          onclick={() => enterMode(editor, option)}>{t(`mode.${option}`)}</button
        >
      {/each}
    </div>
    <button
      class="export-button"
      type="button"
      onclick={() => {
        exportOpen = true
      }}>{t('menu.file.export')}</button
    >
  </div>
</header>
<!-- The export dialog (with its exporters) and the shortcuts list load on first use. -->
{#if exportOpen}
  {#await import('../ExportDialog/ExportDialog.svelte') then { default: ExportDialog }}
    <ExportDialog
      {project}
      currentTime={editor.playback.currentTime}
      onClose={() => {
        exportOpen = false
      }}
    />
  {/await}
{/if}
{#if shortcutsOpen}
  {#await import('../ShortcutsModal/ShortcutsModal.svelte') then { default: ShortcutsModal }}
    <ShortcutsModal
      onClose={() => {
        shortcutsOpen = false
      }}
    />
  {/await}
{/if}
