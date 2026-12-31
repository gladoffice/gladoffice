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
  let entries = $state.raw<Entry[] | undefined>()
  let expansion = $state.raw<Expansion | undefined>()
  let loading: Promise<void> | undefined
  let open = $state(false)
  let chosen = $state(0)
  const uid = $props.id()
  const id = `search-${uid}`

  function load() {
    loading ??= fetch(index)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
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

  /** what the page shows and says: nothing (undefined) before the index is here */
  const results = $derived(
    open && query.trim() && entries
      ? matches(entries, fold(query), expansion).slice(0, 12)
      : undefined,
  )
  const listed = $derived(!!results?.length)
  /** the synonyms' arrival can shorten or lengthen the list under the choice */
  const active = $derived(Math.max(0, Math.min(chosen, (results?.length ?? 0) - 1)))
  const none = $derived(strings.none.replace('{query}', query.trim()))
  const said = $derived.by(() => {
    if (!results) return ''
    if (!results.length) return none
    const one = new Intl.PluralRules(lang).select(results.length) === 'one'
    return (one ? strings.one : strings.other).replace('{count}', String(results.length))
  })
  $effect(() => {
    if (results?.[active])
      document.getElementById(`${id}-${active}`)?.scrollIntoView?.({ block: 'nearest' })
  })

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
      if (listed) chosen = active + 1
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      chosen = active - 1
    } else if (event.key === 'Escape') {
      if (open && query.trim()) open = false
      else (event.currentTarget as HTMLInputElement).blur()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const hit = results?.[active]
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
  aria-expanded={listed}
  aria-controls={listed ? `${id}-list` : undefined}
  aria-activedescendant={listed ? `${id}-${active}` : undefined}
  aria-autocomplete="list"
  bind:value={query}
  {@attach started}
  onfocus={start}
  oninput={() => {
    start()
    chosen = 0
  }}
  onkeydown={key}
  onblur={() => setTimeout(() => (open = false), 150)}
/>
<p class="sr" aria-live="polite">{said}</p>
{#if results?.length}
  <ul class="search-results" id={`${id}-list`} role="listbox" aria-label={strings.label}>
    {#each results as hit, i (hit[0])}
      <li role="none">
        <!-- the link is the option: the arrow keys choose it, so Tab passes it by -->
        <a
          href={`${home}${hit[0]}`}
          id={`${id}-${i}`}
          role="option"
          tabindex="-1"
          aria-selected={i === active}
          class:active={i === active}
        >
          <span class="search-name">{hit[1]}</span>
          {#if hit[3]}<span class="search-also">{hit[3]}</span>{/if}
        </a>
      </li>
    {/each}
  </ul>
{:else if results}
  <div class="search-results">
    <p class="search-none">{none}</p>
  </div>
{/if}
