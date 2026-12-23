<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The style search (docs/spec/styles-site.md, Search): an index of names and other names,
  // and its synonyms, fetched once on first focus; the results are links to the style pages. In the top bar;
  // on a phone it is a magnifier until focused (CSS, site.css), and Esc leaves it.
  import { untrack } from 'svelte'
  import { fold, matches, queryExpansion, type Entry } from '../lib/search-core'
  import type { Expansion } from '@gladoffice/artboard/search/expand'
  import { isComposing } from '@gladoffice/ui/composing'

  interface Props {
    lang: string
    home: string
    index: string
    /** `synonyms-<lang>.json` */
    synonyms: string
    strings: { label: string; placeholder: string; none: string; one: string; other: string }
  }
  let { lang, home, index, synonyms, strings }: Props = $props()

  let query = $state('')
  let entries = $state.raw<Entry[]>([])
  let expansion = $state.raw<Expansion | undefined>()
  let loading: Promise<void> | undefined
  let open = $state(false)
  let active = $state(0)
  const uid = $props.id()
  const id = `search-${uid}`

  function load() {
    loading ??= fetch(index)
      .then((r) => (r.ok ? r.json() : []))
      .then((data: Entry[]) => {
        entries = data
      })
      .catch(() => {
        loading = undefined
      })
    // without synonyms the search still answers as typed
    if (!expansion)
      fetch(synonyms)
        .then((r) => (r.ok ? r.json() : {}))
        .then((table) => (expansion = queryExpansion(table)))
        .catch(() => {})
  }

  const results = $derived(
    query.trim() ? matches(entries, fold(query), expansion).slice(0, 12) : [],
  )
  const count = $derived(
    query.trim()
      ? (new Intl.PluralRules(lang).select(results.length) === 'one'
          ? strings.one
          : strings.other
        ).replace('{count}', String(results.length))
      : '',
  )

  function start() {
    load()
    open = true
  }

  // the field is there before this script: what was typed until now has had no event. Once only:
  // the synonyms' arrival must not open a list that Esc closed
  function started(input: HTMLInputElement) {
    if (document.activeElement === input) untrack(start)
  }

  function key(event: KeyboardEvent) {
    if (isComposing(event)) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      active = Math.min(active + 1, results.length - 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      active = Math.max(active - 1, 0)
    } else if (event.key === 'Escape') {
      if (open && query.trim()) open = false
      else (event.currentTarget as HTMLInputElement).blur()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const hit = results[active]
      if (hit) location.href = `${home}${hit[0]}`
    }
  }
</script>

<label class="search-label" for={id}>{strings.label}</label>
<svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true"
  ><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2" /><path
    d="M16 16l4.5 4.5"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
  /></svg
>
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
  {@attach started}
  onfocus={start}
  oninput={() => {
    start()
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
