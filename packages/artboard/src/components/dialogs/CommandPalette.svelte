<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { Search, X } from 'lucide'
  import { platformShortcuts } from '@gladoffice/i18n'
  import { t, locale } from '../../i18n'
  import Icon from '../ui/Icon.svelte'
  import { ui } from '../uiState.svelte'
  import { buildCommands, matchCommand, type Command } from './commands'

  /** Ctrl+K: search and run any editor command. */
  const commands = buildCommands().filter((c) => !c.when || c.when())

  let query = $state('')
  const results = $derived(commands.filter((c) => matchCommand(c, query, t)))
  let active = $derived.by(() => {
    void results
    return 0
  })
  let list = $state<HTMLElement>()

  $effect(() => {
    list?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  })

  const close = () => (ui.dialog = null)
  const run = (c: Command | undefined) => {
    if (!c) return
    close()
    // let the palette unmount before commands that open other dialogs
    requestAnimationFrame(() => c.run())
  }
</script>

<div
  role="presentation"
  class="fixed inset-0 z-[92] flex items-start justify-center bg-scrim/30 px-4 pt-[12vh]"
  onpointerdown={(e) => {
    if (e.target === e.currentTarget) close()
  }}
>
  <div
    role="dialog"
    aria-modal="true"
    aria-label={t('Commands')}
    class="artboard-pop flex max-h-[70vh] w-full max-w-[520px] flex-col overflow-hidden rounded-2xl bg-surface shadow-2xl"
  >
    <div class="flex items-center gap-2.5 border-b border-ink-100 px-4">
      <Icon icon={Search} size={16} class="shrink-0 text-ink-400" />
      <input
        {@attach (node) => node.focus()}
        bind:value={query}
        placeholder={t('Type a command — “text”, “align”, “export”…')}
        aria-label={t('Search commands')}
        onkeydown={(e) => {
          if (e.key === 'ArrowDown') active = Math.min(results.length - 1, active + 1)
          else if (e.key === 'ArrowUp') active = Math.max(0, active - 1)
          else if (e.key === 'Enter') run(results[active])
          else if (e.key === 'Escape') close()
          else return
          e.preventDefault()
        }}
        class="h-12 min-w-0 flex-1 bg-transparent text-[15px] text-ink-900 outline-none placeholder:text-ink-400"
      />
      <button
        type="button"
        aria-label={t('Close')}
        onclick={close}
        class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-400 hover:bg-ink-100 hover:text-ink-700"
        ><Icon icon={X} size={16} /></button
      >
    </div>
    <div bind:this={list} class="artboard-scroll min-h-0 flex-1 overflow-y-auto py-1.5">
      {#if results.length === 0}
        <p class="px-4 py-6 text-center text-sm text-ink-400">{t('No matching commands')}</p>
      {/if}
      {#each results as c, i (c.id)}
        {#if c.group !== results[i - 1]?.group}
          <div class="px-4 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-ink-400">
            {t(c.group)}
          </div>
        {/if}
        <button
          type="button"
          data-index={i}
          onpointermove={() => (active = i)}
          onclick={() => run(c)}
          class="flex w-full items-center justify-between gap-4 px-4 py-2 text-left text-sm {i ===
          active
            ? 'bg-brand-50 text-brand-700'
            : 'text-ink-800'}"
        >
          <span>{t(c.label)}</span>
          {#if c.shortcut}
            <kbd
              class="rounded border border-ink-200 bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-ink-500"
            >
              {platformShortcuts(c.shortcut, locale.current)}
            </kbd>
          {/if}
        </button>
      {/each}
    </div>
  </div>
</div>
