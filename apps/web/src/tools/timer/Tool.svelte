<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { keepAwake } from '@gladoffice/platform/keep-awake'
  import { countdownText, hasEnded, leftOf } from '@gladoffice/tools-core/timer'
  import { tabList } from '@gladoffice/ui/tab-keys'
  import { onDestroy, onMount } from 'svelte'
  import { readQuery, writeQuery } from '../address'
  import Countdowns from './Countdowns.svelte'
  import StopwatchView from './StopwatchView.svelte'
  import { t } from './strings'
  import { pageOpen, timers } from './timers.svelte'

  /** A countdown and a stopwatch (docs/spec/tools.md, Timer) */

  const tabs = ['countdown', 'stopwatch'] as const
  let tab = $state<(typeof tabs)[number]>(
    readQuery().get('tab') === 'stopwatch' ? 'stopwatch' : 'countdown',
  )
  function show(next: (typeof tabs)[number]) {
    tab = next
    writeQuery({ tab: next === 'countdown' ? undefined : next })
  }

  onMount(pageOpen)

  const running = $derived(timers.list.filter(({ ends }) => ends !== null))
  const awake = $derived(running.length > 0 || timers.watch.since !== null)
  $effect(() => (awake ? keepAwake() : undefined))

  // the tab's title says the time that is over first
  const title = $derived(
    timers.list.some(hasEnded)
      ? t('over')
      : running.length
        ? countdownText(Math.min(...running.map((timer) => leftOf(timer, timers.now))))
        : '',
  )
  const own = document.title
  $effect(() => {
    document.title = title ? `${title} · ${own}` : own
  })
  onDestroy(() => {
    // another page may have named the tab already
    if (document.title.endsWith(` · ${own}`)) document.title = own
  })
</script>

<div>
  <div class="tool-tabs" role="tablist" aria-labelledby="tool-title" {@attach tabList}>
    {#each tabs as each (each)}
      <button
        type="button"
        role="tab"
        id="timer-tab-{each}"
        aria-controls="timer-panel"
        aria-selected={tab === each}
        onclick={() => show(each)}>{t(each)}</button
      >
    {/each}
  </div>
  <div id="timer-panel" role="tabpanel" aria-labelledby="timer-tab-{tab}">
    {#if tab === 'countdown'}<Countdowns />{:else}<StopwatchView />{/if}
  </div>
</div>
