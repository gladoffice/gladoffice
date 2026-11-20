<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The command search popover (docs/spec/command-search.md, The popover): a field and the
     results below it, anchored to the quick-access button. It shows a command; it never runs one. -->
<script lang="ts">
  import { format, isLang } from '@gladoffice/i18n'
  import { dropdownOf } from '../menu-position'
  import { search, type IndexEntry } from './build'
  import type { SearchStrings } from './strings'
  import type { SearchCommand } from './types'

  let {
    anchor,
    entries,
    recent,
    strings,
    lang,
    onact,
    field = $bindable(),
  }: {
    /** the quick-access button */
    anchor: HTMLElement
    entries: readonly IndexEntry[]
    /** recently used command ids, most recent first */
    recent: readonly string[]
    strings: SearchStrings
    lang: string
    /** a row was chosen */
    onact: (command: SearchCommand) => void
    field?: HTMLInputElement
  } = $props()

  const id = $props.id()
  let query = $state('')
  let active = $state(0)
  let list = $state<HTMLElement>()
  const results = $derived(search(entries, query, recent))

  // a new query starts at the first result
  $effect(() => {
    void results
    active = 0
  })

  // the active row stays in sight
  $effect(() => {
    list?.querySelector(`#${CSS.escape(`${id}-${active}`)}`)?.scrollIntoView?.({ block: 'nearest' })
  })

  function where(command: SearchCommand): string {
    const language = isLang(lang) ? lang : 'en'
    if (command.place === 'shortcut')
      return format(strings.shortcut, { key: command.shortcut ?? '' }, language)
    if (command.place === 'context') return strings.contextMenu
    return command.path.join(' › ')
  }

  function key(event: KeyboardEvent) {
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
      onact(results[active]!)
    }
  }
</script>

<div
  class="gladoffice-command-search"
  role="dialog"
  aria-label={strings.search}
  popover="manual"
  {@attach (node: HTMLElement) => {
    node.showPopover?.()
    return dropdownOf(anchor)(node)
  }}
>
  <input
    bind:this={field}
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
      </div>
    {:else}
      <div class="gladoffice-command-search-empty">{strings.noResults}</div>
    {/each}
  </div>
</div>
