<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A calendar with public holidays, and counting with dates (docs/spec/tools.md, Dates). -->
<script lang="ts">
  import type { Component } from 'svelte'
  import { tabList } from '@gladoffice/ui/tab-keys'
  import { readQuery, writeQuery } from '../address'
  import Age from './Age.svelte'
  import Between from './Between.svelte'
  import Calendar from './Calendar.svelte'
  import { Place } from './place.svelte'
  import Shift from './Shift.svelte'
  import { t } from './strings'

  const tabs = { calendar: Calendar, between: Between, shift: Shift, age: Age }
  type Tab = keyof typeof tabs
  const names = Object.keys(tabs) as Tab[]

  const uid = $props.id()
  const place = new Place()
  const asked = readQuery()
  /** in the address only when it was there or has been chosen: a guess is not for a link */
  let linked = asked.has('place')
  let tab = $state(names.find((name) => name === asked.get('tab')) ?? 'calendar')
  const Part = $derived(tabs[tab] as Component<{ place: Place; chosen: () => void }>)

  const keep = () =>
    writeQuery({
      tab: tab === 'calendar' ? undefined : tab,
      place: linked ? place.toString() : undefined,
    })
  function show(next: Tab) {
    tab = next
    keep()
  }
  function chosen() {
    linked = true
    keep()
  }
</script>

<div class="tool-tabs" role="tablist" aria-label={t('view')} {@attach tabList}>
  {#each names as name (name)}
    <button
      type="button"
      role="tab"
      id="{uid}-{name}"
      aria-selected={tab === name}
      aria-controls="{uid}-panel"
      onclick={() => show(name)}>{t(`tab_${name}`)}</button
    >
  {/each}
</div>
<div id="{uid}-panel" role="tabpanel" aria-labelledby="{uid}-{tab}">
  <Part {place} {chosen} />
</div>
