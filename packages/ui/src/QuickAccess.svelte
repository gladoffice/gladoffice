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
    holdTyping,
    isCommandSearchKey,
  } from './command-search/button'
  import type { CommandSearchHost, CommandSearchProvider } from './command-search/types'
  import { fileMenuText } from './strings-file-menu'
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
  // Search commands is named in English until another language's dictionary is fetched, the
  // first time the button is pointed at or focused (command-search.md, Strings)
  let named = $state(['en', 'Search commands'])
  let searchOpen = $state(false)
  let group = $state<HTMLElement>()
  const buttons = $derived([
    {
      id: 'save',
      label: fileMenuText(lang, 'save'),
      keys: '⌘S',
      icon: Save,
      enabled: canSave,
      run: onSave,
    },
    {
      id: 'undo',
      label: fileMenuText(lang, 'undo'),
      keys: '⌘Z',
      icon: Undo2,
      enabled: canUndo,
      run: onUndo,
    },
    // Office's convention: ⇧⌘Z on macOS, Ctrl+Y elsewhere
    {
      id: 'redo',
      label: fileMenuText(lang, 'redo'),
      keys: IS_MAC ? '⇧⌘Z' : '⌘Y',
      icon: Redo2,
      enabled: canRedo,
      run: onRedo,
    },
    ...(search
      ? [
          {
            id: 'search',
            label: named[0] === language ? named[1]! : 'Search commands',
            keys: COMMAND_SEARCH_KEYS,
            icon: CommandSearchIcon,
            enabled: true,
            run: () => openSearch(true),
            more: {
              'aria-haspopup': 'dialog' as const,
              'aria-expanded': searchOpen,
              onpointerenter: nameIt,
              onfocus: nameIt,
            },
          },
        ]
      : []),
  ])

  /** the next button on, else the one before, else File; after Save, File: never Undo */
  function offToNext(id: string) {
    const on = (after = '') => [...group!.querySelectorAll<HTMLElement>(`${after}:enabled`)]
    const next = id != 'save' && (on(`[data-command="quick.${id}"] ~ `)[0] ?? on().at(-1))
    const file = '.gladoffice-file-menu-trigger'
    ;(next || group!.closest(`:has(${file})`)?.querySelector<HTMLElement>(file))?.focus()
  }

  const load = () => import('./command-search/open')
  function nameIt() {
    const want = language
    if (named[0] !== want)
      void load()
        .then((m) => m.searchName(want))
        .then((name) => (named = [want, name]))
  }
  function openSearch(toggle: boolean) {
    nameIt()
    const typed = holdTyping(window)
    void load()
      .then((m) => {
        const button = group?.querySelector<HTMLButtonElement>('[data-command="quick.search"]')
        if (button && (!toggle || !m.closeCommandSearch(button)))
          return m.openCommandSearch({
            button,
            provider: search!,
            lang: language,
            onchange: (open) => (searchOpen = open),
            typed,
          })
      })
      .finally(typed)
  }
  // the key works anywhere in the editor's document, before the editor's own handlers, but
  // only while this group is shown (another tab's editor is hidden) and no modal dialog has
  // the focus; the group keeps the search for the assistant's find_control (command-search.md,
  // The assistant asks where)
  $effect(() => {
    if (group)
      (group as CommandSearchHost).commandSearch = search && {
        provider: search,
        lang: () => language,
        assistant: () => import('./command-search/assistant'),
      }
    return (
      search &&
      on(
        window,
        'keydown',
        (event) => {
          if (
            !isCommandSearchKey(event) ||
            group?.checkVisibility?.() === false ||
            (event.target as Element).closest?.('dialog, [aria-modal="true"]')
          )
            return
          event.preventDefault()
          event.stopPropagation()
          openSearch(false)
        },
        { capture: true },
      )
    )
  })
</script>

<div class="gladoffice-quick-access" role="group" bind:this={group}>
  {#each buttons as button (button.keys)}
    {@const tip = `${button.label} (${platformShortcuts(button.keys, language)})`}
    <button
      type="button"
      class="gladoffice-quick-access-button"
      data-command={`quick.${button.id}`}
      aria-label={button.label}
      title={screenTips ? undefined : tip}
      data-tip={screenTips ? tip : undefined}
      {...button.more}
      disabled={!button.enabled}
      onmousedown={(event) => event.preventDefault()}
      onkeydown={(event) => event.repeat && event.key == 'Enter' && event.preventDefault()}
      {@attach (el) => {
        // Undo at the last step: the focus would drop on the page's body (accessibility.md)
        if (!button.enabled && el === document.activeElement) offToNext(button.id)
      }}
      onclick={() => button.run()}><Icon icon={button.icon} size={16} /></button
    >
  {/each}
  {#if separator}<span class="gladoffice-quick-access-separator" aria-hidden="true"></span>{/if}
</div>
