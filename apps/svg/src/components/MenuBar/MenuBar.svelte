<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { on } from 'svelte/events'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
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
  import { BOOLEAN_MODES, booleanSelection, canBooleanSelection } from '../../store/boolean-actions'
  import { enterMode } from '../../store/mode'
  import { placeImageFromPicker } from '../../store/place-image'
  import { isEditableTarget } from '@gladoffice/ui/editable-target'
  import { menuAt } from '@gladoffice/ui/menu-position'
  import { platformKeys } from '../../utils/platform-keys'

  let { onImportLottie }: { onImportLottie(): void } = $props()

  const editor = getEditor()
  const { t } = editor

  interface MenuAction {
    label: string
    shortcut?: string
    disabled?: boolean
    danger?: boolean
    /** Present on radio and checkbox items only; the checked one carries the mark. */
    checked?: boolean
    /** A checkbox item (View › Show bones) rather than one of a radio group. */
    checkbox?: boolean
    run(): void
  }

  type MenuEntry = MenuAction | 'separator'
  type MenuName = 'edit' | 'view' | 'help'

  let openMenu = $state<MenuName | null>(null)

  /**
   * A menu opens under its button and stays in the window, moved in from the edge on a
   * phone (docs/spec/shell.md, Menus stay in the window).
   */
  function belowButton(menu: MenuName) {
    return (node: HTMLElement) => {
      const box = menuButtons[menu]!.getBoundingClientRect()
      const rtl = getComputedStyle(node).direction === 'rtl'
      return menuAt({ x: rtl ? box.right : box.left, y: box.bottom + 2 }, { rtl })(node)
    }
  }
  let exportOpen = $state(false)
  let shortcutsOpen = $state(false)
  let menuElement = $state<HTMLElement>()
  const project = $derived(editor.document.project)
  const selectedIds = $derived(editor.selection.selectedIds)
  const mode = $derived(editor.mode.mode)
  // Quick access (docs/spec/shell.md): the history and the unsaved state of this tab
  const canUndo = $derived(editor.document.canUndo())
  const canRedo = $derived(editor.document.canRedo())
  const unsaved = $derived(editor.document.isDirty())
  const save = () => editor.host.request('save')

  $effect(() => {
    if (!openMenu) return
    return on(window, 'pointerdown', (event) => {
      if (!menuElement?.contains(event.target as Node)) openMenu = null
    })
  })

  // Escape closes the open menu and nothing else: the editor's Escape (clear the
  // selection) never sees it; focus goes back to the menu's button.
  const menuButtons: Partial<Record<MenuName, HTMLButtonElement>> = {}
  $effect(() => {
    const menu = openMenu
    if (!menu) return
    return on(
      window,
      'keydown',
      (event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        openMenu = null
        menuButtons[menu]?.focus()
      },
      { capture: true },
    )
  })

  $effect(() =>
    on(editor.keyTarget, 'keydown', (event) => {
      if (!(event instanceof KeyboardEvent) || event.key !== '?' || isEditableTarget(event.target))
        return
      event.preventDefault()
      openMenu = null
      shortcutsOpen = true
    }),
  )

  const MENUS: MenuName[] = ['edit', 'view', 'help']

  // Called from the open popover only; undo, redo and paste read the stores
  // directly and change together with the project it depends on.
  function actionsFor(menu: MenuName): MenuEntry[] {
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
  <nav class="menu-items" aria-label={t('app.applicationMenu')} bind:this={menuElement}>
    {#each MENUS as menu (menu)}
      <div class="menu-wrap">
        <button
          class={['menu-button', openMenu === menu && 'is-open']}
          type="button"
          aria-haspopup="menu"
          aria-expanded={openMenu === menu}
          bind:this={menuButtons[menu]}
          onclick={() => {
            openMenu = openMenu === menu ? null : menu
          }}
          onpointerenter={() => {
            // while a menu is open, pointing at another opens that one
            if (openMenu && openMenu !== menu) openMenu = menu
          }}>{t(`menu.${menu}`)}</button
        >
        {#if openMenu === menu}
          <div class="menu-popover" role="menu" {@attach belowButton(menu)}>
            {#each actionsFor(menu) as action, index (action === 'separator' ? `separator-${index}` : action.label)}
              {#if action === 'separator'}
                <div class="menu-separator" role="separator"></div>
              {:else}
                <button
                  type="button"
                  role={action.checked === undefined
                    ? 'menuitem'
                    : action.checkbox
                      ? 'menuitemcheckbox'
                      : 'menuitemradio'}
                  aria-checked={action.checked}
                  class={action.danger ? 'is-danger' : undefined}
                  disabled={action.disabled}
                  onclick={() => {
                    action.run()
                    openMenu = null
                  }}
                >
                  <span class="menu-item-label"
                    >{#if action.checked !== undefined}<span
                        class="menu-radio-mark"
                        aria-hidden="true">{action.checked ? '✓' : ''}</span
                      >{/if}{action.label}</span
                  >
                  {#if action.shortcut}<kbd>{platformKeys(action.shortcut)}</kbd>{/if}
                </button>
              {/if}
            {/each}
          </div>
        {/if}
      </div>
    {/each}
  </nav>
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
