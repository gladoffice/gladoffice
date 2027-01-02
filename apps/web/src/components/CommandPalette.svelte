<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { LANGS } from '@gladoffice/i18n'
  import { isComposing } from '@gladoffice/ui/composing'
  import { showModalWhen } from '@gladoffice/ui/show-modal'
  import { openFromCloud, saveToCloud } from '../cloud/commands'
  import { cloudHere } from '../cloud/here'
  import { homeCategories } from '../file-kind'
  import { nativeLanguageNames } from '../language'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { changeLanguage } from '../lib/language-switch'
  import { theme, toggleTheme } from '../lib/theme.svelte'
  import {
    workspace,
    activeTab,
    activate,
    openFiles,
    requestSave,
    ai,
  } from '../lib/workspace.svelte'
  import { createNew } from '../lib/new-link.svelte'
  import { agentDock, toggleAgentDock } from '../lib/agent-dock.svelte'
  import { openHomePage } from '../lib/ui.svelte'
  import { pageCards } from '../page-cards'
  import type { PageId } from '../shell-registry'
  import { appUpdatesEntry, install, installEntry, openInstall } from '../lib/install.svelte'

  let { open = $bindable(false) }: { open: boolean } = $props()

  interface Command {
    id: string
    label: string
    /** what people type for it, separated by commas */
    words?: string
    run(): void
  }

  let dialog = $state<HTMLDialogElement>()
  let query = $state('')
  let selected = $state(0)
  let everyday = $state.raw<typeof import('../tools/commands')>()
  $effect(() => {
    // offline before its first use the palette goes without the tools, which need the network too
    if (open) void import('../tools/commands').then((loaded) => (everyday = loaded)).catch(() => {})
  })

  /** a page in Home's place, or `part` of it */
  const page = (id: PageId, label: string, part?: string): Command => ({
    id: part ? `tool-${part}` : `page-${id}`,
    label,
    run: () => {
      activate('home', false)
      openHomePage(id, part)
    },
  })

  const commands = $derived.by((): Command[] => {
    // a website can have become known since the palette was last open, and no event says so
    void open
    const tab = activeTab()
    return [
      // Home's create cards, so New Website and New Video are here too (docs/spec/shell.md,
      // Command palette)
      ...homeCategories.map((category) => ({
        id: `new-${category.id}`,
        label: t(`action_${category.id}`),
        run: () => createNew(category),
      })),
      // then Website content and Tools, Batch convert and each tool (docs/spec/shell.md, Command palette)
      ...pageCards()
        .filter((card) => 'palette' in card)
        .map((card) => page(card.id, t(`label_${card.id}`))),
      { ...page('convert', t('label_convert')), words: everyday?.t('words_convert') },
      ...(everyday?.tools ?? []).map(({ id }) => ({
        ...page('tools', everyday!.t(`tool_${id}`), id),
        words: everyday!.t(`words_${id}`),
      })),
      ...(everyday?.shortcuts ?? []).map((shortcut) => ({
        id: `tool-${shortcut.id}`,
        label: everyday!.t(`short_${shortcut.id}`),
        words: everyday!.t(`words_${shortcut.id}`),
        run: () => ('run' in shortcut ? void shortcut.run() : void (location.hash = shortcut.href)),
      })),
      { id: 'open-pdf', label: t('openPdf'), run: () => void openFiles(['.pdf']) },
      { id: 'open', label: t('openFile'), run: () => void openFiles() },
      ...(cloudHere
        ? [
            {
              id: 'open-from-cloud',
              label: t('openFromCloudMenu'),
              run: () => void openFromCloud(),
            },
          ]
        : []),
      ...(tab
        ? [
            { id: 'save', label: t('save'), run: () => requestSave(tab) },
            { id: 'save-as', label: t('saveAs'), run: () => requestSave(tab, true) },
          ]
        : []),
      ...(tab && cloudHere
        ? [
            {
              id: 'save-to-cloud',
              label: t('saveToCloudMenu'),
              run: () => void saveToCloud(tab),
            },
          ]
        : []),
      { id: 'home', label: t('home'), run: () => activate('home') },
      ...workspace.tabs.map((other) => ({
        id: `tab-${other.id}`,
        label: t('switchToTab', { name: other.title }),
        run: () => activate(other.id),
      })),
      {
        id: 'theme',
        label: t(theme.effective === 'dark' ? 'switchToLight' : 'switchToDark'),
        run: () => toggleTheme(),
      },
      // the AI button's one entry: the dock, with the AI settings until a provider is set
      {
        id: 'ai',
        label: t(agentDock.open ? 'agentDockClose' : 'agentDockOpen'),
        run: () => toggleAgentDock(ai.available),
      },
      ...(installEntry()
        ? [
            {
              id: 'install',
              label: t(install.installed ? 'installOfflineUse' : 'installTitle'),
              run: openInstall,
            },
          ]
        : appUpdatesEntry()
          ? [{ id: 'app-updates', label: t('appUpdatesStorage'), run: openInstall }]
          : []),
      ...LANGS.map((code) => ({
        id: `lang-${code}`,
        label: t('languageNamed', { name: nativeLanguageNames[code] }),
        run: () => void changeLanguage(code),
      })),
    ]
  })
  const matches = $derived.by(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (words.length && everyday) return everyday.findCommands(commands, query, currentLang())
    return commands.filter((command) =>
      words.every((word) => command.label.toLowerCase().includes(word)),
    )
  })

  $effect(() => {
    if (showModalWhen(dialog, open)) {
      query = ''
      selected = 0
    }
  })
  $effect(() => {
    // Keep the highlight inside the list as the query narrows it.
    if (open && selected >= matches.length) selected = Math.max(0, matches.length - 1)
  })
  $effect(() => {
    if (!open) return
    const command = matches[selected]
    if (command)
      dialog?.querySelector(`#command-${command.id}`)?.scrollIntoView({ block: 'nearest' })
  })

  function run(command: Command | undefined): void {
    if (!command) return
    dialog?.close()
    command.run()
  }
  function keydown(event: KeyboardEvent): void {
    if (isComposing(event)) {
      // the browser would close the dialog on it
      if (event.key === 'Escape') event.preventDefault()
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      selected = (selected + step + matches.length) % Math.max(1, matches.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      run(matches[selected])
    }
  }
</script>

{#if open}
  <dialog
    id="command-palette"
    class="shell-dialog gladoffice-dialog command-palette"
    aria-label={t('commandPalette')}
    bind:this={dialog}
    onclose={() => (open = false)}
  >
    <div class="command-heading">
      <input
        type="search"
        class="command-input"
        placeholder={t('commandSearch')}
        aria-label={t('commandSearch')}
        aria-controls="command-list"
        aria-activedescendant={matches[selected] ? `command-${matches[selected].id}` : undefined}
        bind:value={query}
        onkeydown={keydown}
      />
      <button
        data-close
        type="button"
        class="gladoffice-dialog-close"
        aria-label={t('close')}
        onclick={() => dialog?.close()}
      ></button>
    </div>
    <ul id="command-list" role="listbox" aria-label={t('commandPalette')}>
      {#each matches as command, index (command.id)}
        <li
          id="command-{command.id}"
          role="option"
          aria-selected={index === selected}
          onpointermove={() => (selected = index)}
          onclick={() => run(command)}
          onkeydown={() => {}}
        >
          {command.label}
        </li>
      {:else}
        <li class="command-empty" role="presentation">{t('noCommands')}</li>
      {/each}
    </ul>
  </dialog>
{/if}
