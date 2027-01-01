<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    addLap,
    elapsed,
    lapTimes,
    startOrStop,
    stopwatchText,
  } from '@gladoffice/tools-core/timer'
  import Stage from './Stage.svelte'
  import { t } from './strings'
  import { changeWatch, resetWatch, timers } from './timers.svelte'

  const running = $derived(timers.watch.since !== null)
  let now = $state(Date.now())
  $effect(() => {
    if (!running) return
    let frame = requestAnimationFrame(function next() {
      now = Date.now()
      frame = requestAnimationFrame(next)
    })
    return () => cancelAnimationFrame(frame)
  })

  const time = $derived(elapsed(timers.watch, now))
  const laps = $derived(
    lapTimes(timers.watch)
      .map((lap, at) => ({ ...lap, number: at + 1 }))
      .reverse(),
  )
</script>

<div class="tool-stack">
  <Stage label={t('stopwatch')} digits={stopwatchText(time)}>
    {#snippet actions()}
      <button type="button" class="tool-button primary" onclick={() => changeWatch(startOrStop)}
        >{running ? t('stop') : time ? t('goOn') : t('start')}</button
      >
      <button
        type="button"
        class="tool-button"
        disabled={!running}
        onclick={() => changeWatch(addLap)}>{t('lap')}</button
      >
      <button type="button" class="tool-button" disabled={running || !time} onclick={resetWatch}
        >{t('reset')}</button
      >
    {/snippet}
  </Stage>
  {#if laps.length}
    <table aria-label={t('laps')}>
      <thead>
        <tr>
          <th scope="col">{t('lap')}</th>
          <th scope="col">{t('lapTime')}</th>
          <th scope="col">{t('total')}</th>
        </tr>
      </thead>
      <tbody>
        {#each laps as { number, lap, total } (number)}
          <tr>
            <th scope="row">{number}</th>
            <td><bdi>{stopwatchText(lap)}</bdi></td>
            <td><bdi>{stopwatchText(total)}</bdi></td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</div>

<style>
  table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  th,
  td {
    padding: var(--space-3) var(--space-4);
    border-bottom: 1px solid var(--border);
    font-weight: 400;
    text-align: end;
  }
  th {
    color: var(--text-secondary);
  }
  th:first-child {
    text-align: start;
  }
</style>
