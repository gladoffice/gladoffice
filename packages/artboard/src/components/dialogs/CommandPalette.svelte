<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { Search, X } from 'lucide'
  import { platformShortcuts } from '@gladoffice/i18n'
  import { t, locale } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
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
  class="palette-backdrop"
  onpointerdown={(e) => {
    if (e.target === e.currentTarget) close()
  }}
>
  <div role="dialog" aria-modal="true" aria-label={t('Commands')} class="artboard-pop palette">
    <div class="search-row">
      <Icon icon={Search} size={16} class="search-icon" />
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
        class="search-input"
      />
      <button type="button" aria-label={t('Close')} onclick={close} class="close"
        ><Icon icon={X} size={16} /></button
      >
    </div>
    <div bind:this={list} class="artboard-scroll command-list">
      {#if results.length === 0}
        <p class="no-match">{t('No matching commands')}</p>
      {/if}
      {#each results as c, i (c.id)}
        {#if c.group !== results[i - 1]?.group}
          <div class="group-title">
            {t(c.group)}
          </div>
        {/if}
        <button
          type="button"
          data-index={i}
          onpointermove={() => (active = i)}
          onclick={() => run(c)}
          class="command"
          class:active={i === active}
        >
          <span>{t(c.label)}</span>
          {#if c.shortcut}
            <kbd class="shortcut">
              {platformShortcuts(c.shortcut, locale.current)}
            </kbd>
          {/if}
        </button>
      {/each}
    </div>
  </div>
</div>

<style>
  .palette-backdrop {
    position: fixed;
    inset: 0;
    z-index: 92;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    background-color: color-mix(in oklab, var(--color-scrim) 30%, transparent);
    padding-inline: 1rem;
    padding-top: 12vh;
  }

  .palette {
    display: flex;
    max-height: 70vh;
    width: 100%;
    max-width: 520px;
    flex-direction: column;
    overflow: hidden;
    border: 1px solid var(--ab-border);
    border-radius: var(--radius-lg, 10px);
    background-color: var(--color-surface);
    box-shadow: 0 25px 50px -12px var(--ab-black-25);
  }

  .search-row {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    padding-inline: 1rem;
  }

  .search-row :global(.search-icon) {
    flex-shrink: 0;
    color: var(--color-ink-400);
  }

  .search-input {
    height: 3rem;
    min-width: 0;
    flex: 1;
    background-color: transparent;
    font-size: 15px;
    color: var(--color-ink-900);
    outline-style: none;
  }

  .search-input::placeholder {
    color: var(--color-ink-400);
  }

  .close {
    display: flex;
    height: 1.75rem;
    width: 1.75rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .close:hover {
      color: var(--color-ink-700);
      background-color: var(--color-ink-100);
    }
  }

  .command-list {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    padding-block: 0.375rem;
  }

  .no-match {
    padding-inline: 1rem;
    padding-block: 1.5rem;
    text-align: center;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-400);
  }

  .group-title {
    padding-inline: 1rem;
    padding-top: 0.5rem;
    padding-bottom: 0.25rem;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .command {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding-inline: 1rem;
    padding-block: 0.5rem;
    text-align: left;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-800);
  }

  .active {
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  .shortcut {
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.375rem;
    padding-block: 0.125rem;
    font-size: 10px;
    font-weight: 600;
    color: var(--color-ink-500);
  }
</style>
