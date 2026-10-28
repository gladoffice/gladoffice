<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The style search (docs/spec/styles-site.md, Search): an index of names and other names,
  // fetched once on first focus; the results are links to the style pages.
  import { fold, matches, type Entry } from '../lib/search-core'

  interface Props {
    lang: string
    home: string
    index: string
    strings: { label: string; placeholder: string; none: string; one: string; other: string }
  }
  let { lang, home, index, strings }: Props = $props()

  let query = $state('')
  let entries = $state.raw<Entry[]>([])
  let loading: Promise<void> | undefined
  let open = $state(false)
  let active = $state(0)
  const id = `search-${Math.random().toString(36).slice(2, 8)}`

  function load() {
    loading ??= fetch(index)
      .then((r) => (r.ok ? r.json() : []))
      .then((data: Entry[]) => {
        entries = data
      })
      .catch(() => {
        loading = undefined
      })
  }

  const results = $derived(query.trim() ? matches(entries, fold(query)).slice(0, 12) : [])
  const count = $derived(
    query.trim()
      ? (new Intl.PluralRules(lang).select(results.length) === 'one' ? strings.one : strings.other).replace(
          '{count}',
          String(results.length),
        )
      : '',
  )

  function key(event: KeyboardEvent) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      active = Math.min(active + 1, results.length - 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      active = Math.max(active - 1, 0)
    } else if (event.key === 'Escape') {
      open = false
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const hit = results[active]
      if (hit) location.href = `${home}${hit[0]}`
    }
  }
</script>

<label class="search-label" for={id}>{strings.label}</label>
<input
  {id}
  type="search"
  name="q"
  autocomplete="off"
  spellcheck="false"
  placeholder={strings.placeholder}
  role="combobox"
  aria-expanded={open && results.length > 0}
  aria-controls={`${id}-list`}
  aria-autocomplete="list"
  bind:value={query}
  onfocus={() => {
    load()
    open = true
  }}
  oninput={() => {
    load()
    open = true
    active = 0
  }}
  onkeydown={key}
  onblur={() => setTimeout(() => (open = false), 150)}
/>
<p class="sr" aria-live="polite">{count}</p>
{#if open && query.trim()}
  <ul class="search-results" id={`${id}-list`} role="listbox">
    {#each results as hit, i (hit[0])}
      <li role="option" aria-selected={i === active}>
        <a href={`${home}${hit[0]}`} class:active={i === active}>
          <span class="search-name">{hit[1]}</span>
          {#if hit[3]}<span class="search-also">{hit[3]}</span>{/if}
        </a>
      </li>
    {:else}
      <li class="search-none">{strings.none.replace('{query}', query.trim())}</li>
    {/each}
  </ul>
{/if}
