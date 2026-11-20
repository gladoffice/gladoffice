<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Save, Undo and Redo right after File in every editor (docs/spec/shell.md, Quick access),
     then Search commands (docs/spec/command-search.md), whose search loads on use. -->
<script lang="ts">
  import { Redo2, Save, Undo2 } from 'lucide'
  import { IS_MAC, isLang, platformShortcuts } from '@gladoffice/i18n'
  import { on } from 'svelte/events'
  import {
    COMMAND_SEARCH_KEYS,
    CommandSearchIcon,
    isCommandSearchKey,
  } from './command-search/button'
  import type { CommandSearchProvider } from './command-search/types'
  import { FILE_MENU_LABELS } from './strings-file-menu'
  import Icon from './svelte/Icon.svelte'
  import './tokens.css'
  import './file-menu.css'

  let {
    lang,
    canSave = false,
    canUndo = false,
    canRedo = false,
    onSave,
    onUndo,
    onRedo,
    screenTips = false,
    separator = true,
    search,
  }: {
    lang: string
    canSave?: boolean
    canUndo?: boolean
    canRedo?: boolean
    onSave: () => void
    onUndo: () => void
    onRedo: () => void
    /** the editor shows ScreenTips (`installScreenTips`): the tip goes in data-tip, not title */
    screenTips?: boolean
    /** a divider after the group, where more controls follow it in the row */
    separator?: boolean
    /** the editor's command search adapter: draws Search commands last (command-search.md) */
    search?: CommandSearchProvider
  } = $props()

  const language = $derived(isLang(lang) ? lang : 'en')
  const labels = $derived(FILE_MENU_LABELS[language])
  const buttons = $derived([
    { id: 'save', label: labels.save, keys: '⌘S', icon: Save, enabled: canSave, run: onSave },
    { id: 'undo', label: labels.undo, keys: '⌘Z', icon: Undo2, enabled: canUndo, run: onUndo },
    // Office's convention: ⇧⌘Z on macOS, Ctrl+Y elsewhere
    {
      id: 'redo',
      label: labels.redo,
      keys: IS_MAC ? '⇧⌘Z' : '⌘Y',
      icon: Redo2,
      enabled: canRedo,
      run: onRedo,
    },
  ])

  // Search commands: its name in English until the dictionary of another language is fetched,
  // the first time the button is pointed at or focused (command-search.md, Strings)
  let searchButton = $state<HTMLButtonElement>()
  let searchOpen = $state(false)
  let names = $state<Record<string, string>>({ en: 'Search commands' })
  const load = () => import('./command-search/open')
  const searchTip = $derived(
    `${names[language] ?? names.en} (${platformShortcuts(COMMAND_SEARCH_KEYS, language)})`,
  )
  function nameIt() {
    const lang = language
    if (!names[lang]) void load().then(async (m) => (names[lang] = await m.searchName(lang)))
  }
  function openSearch(toggle: boolean) {
    void load().then((m) => {
      if (toggle && m.closeCommandSearch()) return
      if (search && searchButton)
        void m.openCommandSearch({
          button: searchButton,
          provider: search,
          lang: language,
          onchange: (open) => (searchOpen = open),
        })
    })
  }
  // the key works anywhere in the editor's document, before the editor's own handlers, and
  // only while this group is shown (another tab's editor is hidden)
  $effect(() => {
    if (!search) return
    return on(
      window,
      'keydown',
      (event) => {
        if (!isCommandSearchKey(event) || !searchButton) return
        if (searchButton.checkVisibility?.() === false) return
        event.preventDefault()
        event.stopPropagation()
        nameIt()
        openSearch(false)
      },
      { capture: true },
    )
  })
</script>

<div class="gladoffice-quick-access" role="group">
  {#each buttons as button (button.keys)}
    {@const tip = `${button.label} (${platformShortcuts(button.keys, language)})`}
    <button
      type="button"
      class="gladoffice-quick-access-button"
      data-command={`quick.${button.id}`}
      aria-label={button.label}
      title={screenTips ? undefined : tip}
      data-tip={screenTips ? tip : undefined}
      disabled={!button.enabled}
      onmousedown={(event) => event.preventDefault()}
      onclick={() => button.run()}><Icon icon={button.icon} size={16} /></button
    >
  {/each}
  {#if search}
    <button
      type="button"
      class="gladoffice-quick-access-button"
      data-command="quick.search"
      aria-label={names[language] ?? names.en}
      aria-haspopup="dialog"
      aria-expanded={searchOpen}
      title={screenTips ? undefined : searchTip}
      data-tip={screenTips ? searchTip : undefined}
      bind:this={searchButton}
      onmousedown={(event) => event.preventDefault()}
      onpointerenter={nameIt}
      onfocus={nameIt}
      onclick={() => openSearch(true)}><Icon icon={CommandSearchIcon} size={16} /></button
    >
  {/if}
  {#if separator}<span class="gladoffice-quick-access-separator" aria-hidden="true"></span>{/if}
</div>
