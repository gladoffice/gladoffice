<script lang="ts">
  import { on } from 'svelte/events'
  import { chooseLocale, getLocale, getRegisteredLocales, t } from '../../i18n'
  import { useDocumentStore } from '../../store/document'
  import {
    canConvertSelectionToPath,
    convertSelectionToPath,
    copySelection,
    deleteSelection,
    duplicateSelection,
    groupSelection,
    hasClipboardContent,
    pasteClipboard,
    ungroupSelection,
  } from '../../store/editor-actions'
  import { enterMode } from '../../store/mode'
  import { documentState, modeState, playbackState, selectionState } from '../../store/reactive.svelte'
  import { isEditableTarget } from '../../utils/dom'
  import {
    createNewProject,
    importLottieDocument,
    importSvgDocument,
    openDocument,
    openSampleProject,
    saveProject,
    saveProjectAs,
  } from '../../utils/file-operations'
  import ExportDialog from '../ExportDialog/ExportDialog.svelte'
  import ShortcutsModal from '../ShortcutsModal/ShortcutsModal.svelte'

  interface MenuAction {
    label: string
    shortcut?: string
    disabled?: boolean
    danger?: boolean
    /** Present on radio items only; the checked one carries the mark. */
    checked?: boolean
    run(): void
  }

  type MenuEntry = MenuAction | 'separator'
  type MenuName = 'file' | 'edit' | 'view' | 'help'

  let openMenu = $state<MenuName | null>(null)
  let exportOpen = $state(false)
  let shortcutsOpen = $state(false)
  let menuElement = $state<HTMLElement>()
  const project = $derived(documentState.current.project)
  const dirty = $derived(documentState.current.isDirty())
  const selectedIds = $derived(selectionState.current.selectedIds)
  const mode = $derived(modeState.current.mode)

  $effect(() => {
    if (!openMenu) return
    return on(window, 'pointerdown', (event) => {
      if (!menuElement?.contains(event.target as Node)) openMenu = null
    })
  })

  $effect(() => on(window, 'keydown', (event) => {
    if (event.key !== '?' || isEditableTarget(event.target)) return
    event.preventDefault()
    openMenu = null
    shortcutsOpen = true
  }))

  const MENUS: MenuName[] = ['file', 'edit', 'view', 'help']

  // Called from the open popover only; undo, redo and paste read the stores
  // directly and change together with the project it depends on.
  function actionsFor(menu: MenuName): MenuEntry[] {
    const hasSelection = selectedIds.length > 0
    switch (menu) {
      case 'file':
        return [
          { label: t('menu.file.new'), run: createNewProject },
          { label: t('menu.file.open'), run: () => void openDocument() },
          { label: t('menu.file.openSample'), run: openSampleProject },
          'separator',
          { label: t('menu.file.save'), shortcut: t('shortcuts.keys.save'), run: () => void saveProject() },
          { label: t('menu.file.saveAs'), shortcut: t('shortcuts.keys.saveAs'), run: () => void saveProjectAs() },
          'separator',
          { label: t('menu.file.importSvg'), run: () => void importSvgDocument() },
          { label: t('menu.file.importLottie'), run: () => void importLottieDocument() },
          { label: t('menu.file.export'), run: () => { exportOpen = true } },
        ]
      case 'edit':
        return [
          {
            label: t('menu.edit.undo'), shortcut: t('shortcuts.keys.undo'), disabled: !useDocumentStore.getState().canUndo(),
            run: () => useDocumentStore.getState().undo(),
          },
          {
            label: t('menu.edit.redo'), shortcut: t('shortcuts.keys.redo'), disabled: !useDocumentStore.getState().canRedo(),
            run: () => useDocumentStore.getState().redo(),
          },
          'separator',
          { label: t('menu.edit.copy'), shortcut: t('shortcuts.keys.copy'), disabled: !hasSelection, run: copySelection },
          { label: t('menu.edit.paste'), shortcut: t('shortcuts.keys.paste'), disabled: !hasClipboardContent(), run: pasteClipboard },
          { label: t('menu.edit.duplicate'), shortcut: t('shortcuts.keys.duplicate'), disabled: !hasSelection, run: duplicateSelection },
          { label: t('menu.edit.delete'), shortcut: t('shortcuts.keys.delete'), disabled: !hasSelection, danger: true, run: deleteSelection },
          'separator',
          { label: t('menu.edit.group'), shortcut: t('shortcuts.keys.group'), disabled: !hasSelection, run: groupSelection },
          {
            label: t('menu.edit.ungroup'), shortcut: t('shortcuts.keys.ungroup'),
            disabled: !selectedIds.some((id) => project.nodes[id]?.type === 'group'), run: ungroupSelection,
          },
          'separator',
          {
            label: t('menu.edit.convertToPath'), shortcut: t('shortcuts.keys.convertToPath'),
            disabled: !canConvertSelectionToPath(), run: convertSelectionToPath,
          },
        ]
      case 'view':
        return [
          { label: t('menu.view.designMode'), shortcut: t('shortcuts.keys.toggleMode'), checked: mode === 'design', run: () => enterMode('design') },
          { label: t('menu.view.animateMode'), shortcut: t('shortcuts.keys.toggleMode'), checked: mode === 'animate', run: () => enterMode('animate') },
          'separator',
          { label: t('menu.view.language'), disabled: true, run: () => undefined },
          ...getRegisteredLocales().map((code): MenuAction => ({
            label: t(`locale.${code}`),
            disabled: code === getLocale(),
            run: () => chooseLocale(code),
          })),
        ]
      case 'help':
        return [{ label: t('menu.help.shortcuts'), shortcut: t('shortcuts.keys.open'), run: () => { shortcutsOpen = true } }]
    }
  }
</script>

<header class="menu-bar">
  <div class="brand-cluster">
    <div class="app-title" aria-label={t('app.applicationName')}>
      <svg class="app-mark" viewBox="0 0 20 20" aria-hidden="true">
        <rect x="1" y="1" width="18" height="18" rx="5" />
        <path d="M6.5 5.5 14 10l-7.5 4.5Z" />
      </svg>
      <span>{t('app.name')}</span>
    </div>
    <nav class="menu-items" aria-label={t('app.applicationMenu')} bind:this={menuElement}>
      {#each MENUS as menu (menu)}
        <div class="menu-wrap">
          <button
            class={['menu-button', openMenu === menu && 'is-open']}
            type="button"
            aria-haspopup="menu"
            aria-expanded={openMenu === menu}
            onclick={() => { openMenu = openMenu === menu ? null : menu }}
          >{t(`menu.${menu}`)}</button>
          {#if openMenu === menu}
            <div class="menu-popover" role="menu">
              {#each actionsFor(menu) as action, index (action === 'separator' ? `separator-${index}` : action.label)}
                {#if action === 'separator'}
                  <div class="menu-separator" role="separator"></div>
                {:else}
                  <button
                    type="button"
                    role={action.checked === undefined ? 'menuitem' : 'menuitemradio'}
                    aria-checked={action.checked}
                    class={action.danger ? 'is-danger' : undefined}
                    disabled={action.disabled}
                    onclick={() => {
                      action.run()
                      openMenu = null
                    }}
                  >
                    <span class="menu-item-label">{#if action.checked !== undefined}<span class="menu-radio-mark" aria-hidden="true">{action.checked ? '✓' : ''}</span>{/if}{action.label}</span>
                    {#if action.shortcut}<kbd>{action.shortcut}</kbd>{/if}
                  </button>
                {/if}
              {/each}
            </div>
          {/if}
        </div>
      {/each}
    </nav>
  </div>
  <div class="document-name">
    <strong>{project.name}</strong>
    <span class={dirty ? 'dirty-dot' : 'dirty-dot is-hidden'} title={t('app.unsavedChanges')} aria-hidden={!dirty}></span>
  </div>
  <div class="topbar-actions">
    <span class="language-chip">{t(`locale.${getLocale()}`)}</span>
    <div class="mode-switch" role="radiogroup" aria-label={t('mode.switch')}>
      {#each ['design', 'animate'] as const as option (option)}
        <button
          type="button"
          role="radio"
          aria-checked={mode === option}
          class={mode === option ? 'is-active' : undefined}
          onclick={() => enterMode(option)}
        >{t(`mode.${option}`)}</button>
      {/each}
    </div>
    <button class="export-button" type="button" onclick={() => { exportOpen = true }}>{t('menu.file.export')}</button>
  </div>
</header>
{#if exportOpen}
  <ExportDialog {project} currentTime={playbackState.current.currentTime} onClose={() => { exportOpen = false }} />
{/if}
{#if shortcutsOpen}
  <ShortcutsModal onClose={() => { shortcutsOpen = false }} />
{/if}
