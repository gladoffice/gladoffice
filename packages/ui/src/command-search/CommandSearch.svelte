<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The command search popover (docs/spec/command-search.md, The popover): a field and the
     results below it, anchored to the quick-access button. It shows a command; it never runs one. -->
<script lang="ts">
  import { format, isLang, platformShortcuts } from '@gladoffice/i18n'
  import Icon from '../svelte/Icon.svelte'

  /** Run's glyph: a play triangle, GladOffice's own, drawn as lucide draws */
  const RUN: [string, Record<string, string>][] = [['path', { d: 'M7 4.5v15L19.5 12z' }]]
  import { dropdownOf } from '../menu-position'
  import { search, type IndexEntry } from './build'
  import type { SearchStrings } from './strings'
  import type { SearchCommand } from './types'

  let {
    anchor,
    index,
    strings,
    lang,
    onact,
    onrun,
  }: {
    /** the quick-access button */
    anchor: HTMLElement
    /** the editor's commands and its recently used ids (most recent first), when read */
    index: Promise<{ entries: readonly IndexEntry[]; recent: readonly string[] }>
    strings: SearchStrings
    lang: string
    /** a row was chosen: show the command */
    onact: (command: SearchCommand) => void
    /** Run (or Shift+Enter) on a direct command: activate its control */
    onrun: (command: SearchCommand) => void
  } = $props()

  const id = $props.id()
  let query = $state('')
  let active = $state(0)
  let list = $state<HTMLElement>()
  let loaded = $state.raw<{ entries: readonly IndexEntry[]; recent: readonly string[] }>()
  $effect(() => {
    void index.then((value) => (loaded = value))
  })
  const results = $derived(loaded ? search(loaded.entries, query, loaded.recent, lang) : [])
  const language = $derived(isLang(lang) ? lang : 'en')
  const runTip = $derived(`${strings.runCommand} (${platformShortcuts('⇧↩', language)})`)
  /** said as the results change: the rows' changes alone are not */
  const status = $derived(
    !loaded
      ? ''
      : results.length
        ? format(strings.resultCount, { count: results.length }, language)
        : strings.noResults,
  )
  /** Run is offered on a command that acts at once and can now */
  const runs = (command: SearchCommand) => !!command.direct && !command.disabled

  // a new query starts at the first result
  $effect(() => {
    void results
    active = 0
  })

  // the active row stays in sight
  $effect(() => {
    list?.children[active]?.scrollIntoView?.({ block: 'nearest' })
  })

  function where(command: SearchCommand): string {
    if (command.place === 'shortcut')
      return format(strings.shortcut, { key: command.shortcut ?? '' }, language)
    if (command.place === 'context') return strings.contextMenu
    return command.path.join(' › ')
  }

  function key(event: KeyboardEvent) {
    // an input method's key: Enter confirms its conversion (Japanese, Korean on macOS)
    if (event.isComposing || event.keyCode === 229) return
    const count = results.length
    const next = {
      ArrowDown: active + 1,
      ArrowUp: active - 1,
      Home: 0,
      End: count - 1,
    }[event.key]
    if (next !== undefined && count) {
      // Home and End stay in the field while it has text to move through
      if ((event.key === 'Home' || event.key === 'End') && query) return
      event.preventDefault()
      active = (next + count) % count
    } else if (event.key === 'Enter' && results[active]) {
      event.preventDefault()
      // Shift+Enter runs a command that can run at once; any other is shown
      const command = results[active]!
      if (event.shiftKey && runs(command)) onrun(command)
      else onact(command)
    }
  }
</script>

<div
  class="gladoffice-command-search"
  role="dialog"
  aria-label={strings.search}
  aria-busy={loaded ? undefined : 'true'}
  popover="manual"
  {@attach (node: HTMLElement) => {
    node.showPopover?.()
    return dropdownOf(anchor)(node)
  }}
>
  <input
    bind:value={query}
    class="gladoffice-command-search-field"
    type="text"
    role="combobox"
    aria-label={strings.search}
    aria-expanded="true"
    aria-controls={`${id}-list`}
    aria-autocomplete="list"
    aria-activedescendant={results.length ? `${id}-${active}` : undefined}
    placeholder={strings.placeholder}
    autocomplete="off"
    spellcheck="false"
    onkeydown={key}
  />
  <div
    bind:this={list}
    id={`${id}-list`}
    class="gladoffice-command-search-list"
    role="listbox"
    aria-label={strings.results}
  >
    {#each results as command, index (command.id)}
      <!-- the field keeps the keyboard (aria-activedescendant); a click anywhere on a row acts -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <div
        id={`${id}-${index}`}
        class={[
          'gladoffice-command-search-row',
          index === active && 'is-active',
          command.disabled && 'is-disabled',
        ]}
        role="option"
        tabindex="-1"
        aria-selected={index === active}
        aria-disabled={command.disabled || undefined}
        data-search-id={command.id}
        onpointermove={() => (active = index)}
        onmousedown={(event) => event.preventDefault()}
        onclick={() => onact(command)}
      >
        <span class="gladoffice-command-search-name">{command.name}</span>
        {#if command.shortcut && command.place !== 'shortcut'}<kbd>{command.shortcut}</kbd>{/if}
        <span class="gladoffice-command-search-path">{where(command)}</span>
        {#if command.disabled && command.reason}<span class="gladoffice-command-search-reason"
            >{command.reason}</span
          >{/if}
        {#if runs(command)}
          <button
            type="button"
            class="gladoffice-command-search-run"
            tabindex="-1"
            aria-hidden="true"
            aria-label={runTip}
            title={runTip}
            onclick={(event) => {
              event.stopPropagation()
              onrun(command)
            }}><Icon icon={RUN} size={14} /></button
          >
        {/if}
      </div>
    {:else}
      {#if loaded}<div class="gladoffice-command-search-empty">{strings.noResults}</div>{/if}
    {/each}
  </div>
  <div class="gladoffice-command-search-status" role="status">{status}</div>
</div>
