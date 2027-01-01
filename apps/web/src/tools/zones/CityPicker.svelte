<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { findPlaces, isZone, type Place, type Places } from '@gladoffice/tools-core/zones'
  import { isComposing } from '@gladoffice/ui/composing'
  import { dropdownOf } from '@gladoffice/ui/menu-position'
  import { dismissPopover } from '@gladoffice/ui/popover-dismiss'
  import { t } from './strings'

  /** Types a city, a country or a region and adds its zone */
  let {
    places,
    at,
    taken,
    time,
    add,
  }: {
    places: Places
    at: number
    /** the ids of the cities shown already */
    taken: readonly string[]
    time: (zone: string, at: number) => string
    add: (place: Place) => void
  } = $props()

  const uid = $props.id()
  let field: HTMLInputElement | undefined = $state()
  let list: HTMLElement | undefined = $state()
  let typed = $state('')
  let open = $state(false)
  let active = $state(0)

  const found = $derived(
    typed.trim()
      ? findPlaces(places, typed)
          // a zone newer than the browser has no time here
          .filter(({ id, zone }) => !taken.includes(id) && isZone(zone))
          .slice(0, 40)
      : [],
  )
  const shown = $derived(open && !!typed.trim())

  $effect(() => {
    if (!shown) return
    return dismissPopover(
      () => (open = false),
      () => [field, list],
    )
  })
  $effect(() => {
    if (shown) list?.children[active]?.scrollIntoView?.({ block: 'nearest' })
  })

  function pick(place: Place | undefined) {
    if (!place) return
    add(place)
    typed = ''
    open = false
    field?.focus()
  }

  function key(event: KeyboardEvent) {
    if (isComposing(event) || !shown) return
    if (event.key === 'Enter') pick(found[active])
    else if (event.key === 'ArrowDown') active = Math.min(found.length - 1, active + 1)
    else if (event.key === 'ArrowUp') active = Math.max(0, active - 1)
    else return
    event.preventDefault()
  }
</script>

<div class="tool-field">
  <label for="{uid}-field">{t('add')}</label>
  <input
    bind:this={field}
    id="{uid}-field"
    type="text"
    role="combobox"
    aria-autocomplete="list"
    aria-expanded={shown}
    aria-controls="{uid}-list"
    aria-activedescendant={shown && found[active] ? `${uid}-${active}` : undefined}
    autocomplete="off"
    spellcheck="false"
    bind:value={typed}
    oninput={() => {
      open = true
      active = 0
    }}
    onkeydown={key}
    onblur={() => (open = false)}
  />
  {#if shown && found.length}
    <!-- a press keeps the focus, and with it the phone's keyboard, in the field -->
    <div
      bind:this={list}
      class="list"
      id="{uid}-list"
      role="listbox"
      tabindex="-1"
      aria-label={t('add')}
      onpointerdown={(event) => event.preventDefault()}
      onmousedown={(event) => event.preventDefault()}
      {@attach dropdownOf(field)}
    >
      {#each found as place, index (place.id)}
        <!-- svelte-ignore a11y_click_events_have_key_events (the field has the keys) -->
        <div
          id="{uid}-{index}"
          role="option"
          tabindex="-1"
          aria-selected={index === active}
          onclick={() => pick(place)}
        >
          <span
            >{place.city}{#if place.region !== place.city}<small>{place.region}</small>{/if}</span
          >
          <span class="time">{time(place.zone, at)}</span>
        </div>
      {/each}
    </div>
  {/if}
  <p class="tool-note" role="status">{shown && !found.length ? t('nothingFound') : ''}</p>
</div>

<style>
  .tool-field {
    position: relative;
    flex: 1 1 260px;
  }
  .list {
    position: fixed;
    z-index: 20;
    box-sizing: border-box;
    max-height: 320px;
    overflow: auto;
    padding: var(--menu-panel-padding);
    border: 1px solid var(--border);
    border-radius: var(--radius-8);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  [role='option'] {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    min-height: var(--control-height);
    padding: 0 10px;
    border-radius: var(--radius-sm);
  }
  [role='option']:hover {
    background: var(--hover);
  }
  [role='option'][aria-selected='true'] {
    background: var(--bg-selected);
  }
  small {
    margin-inline-start: var(--space-3);
    color: var(--text-secondary);
    font-size: 14px;
  }
  .time {
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  [role='status']:empty {
    display: none;
  }
</style>
