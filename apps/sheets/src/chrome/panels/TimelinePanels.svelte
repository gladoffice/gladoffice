<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Timelines over the worksheet: one panel per timeline with a month strip. A click
     selects one month; Shift-click extends the range. -->
<script lang="ts">
  import { monthKeyParts, type MonthKey } from '@gladoffice/xlsx-gateway/domain/pivot-timeline'
  import { monthLabel, type TimelineUiState } from '../../renderer/panel-models'
  import { getChrome } from '../context'

  let { timelines }: { timelines: readonly TimelineUiState[] } = $props()

  const chrome = getChrome()
  const t = $derived(chrome.t)

  function monthsOf(timeline: TimelineUiState): MonthKey[] {
    const months: MonthKey[] = []
    for (let key = timeline.minMonth; key <= timeline.maxMonth; key++) months.push(key)
    return months
  }

  function rangeLabel(timeline: TimelineUiState): string {
    const range = timeline.range
    if (range === null) return `${monthLabel(timeline.minMonth)} – ${monthLabel(timeline.maxMonth)}`
    return range.start === range.end
      ? monthLabel(range.start)
      : `${monthLabel(range.start)} – ${monthLabel(range.end)}`
  }

  function pick(timeline: TimelineUiState, key: MonthKey, event: MouseEvent): void {
    const range = timeline.range
    if (event.shiftKey && range !== null) {
      chrome.actions.setTimelineRange(timeline.id, {
        start: Math.min(range.start, key),
        end: Math.max(range.end, key),
      })
    } else {
      chrome.actions.setTimelineRange(timeline.id, { start: key, end: key })
    }
  }
</script>

<div class="slicer-stack">
  {#each timelines as timeline (timeline.id)}
    {@const range = timeline.range}
    <section
      class="slicer-panel timeline-panel"
      aria-label={t('dlgTimelineAria', { name: timeline.fieldName })}
    >
      <header>
        <span class="slicer-title" data-tip={timeline.pivotPath}>{timeline.fieldName}</span>
        <button
          class="slicer-clear"
          data-tip={t('dlgTimelineClear')}
          aria-label={t('dlgTimelineClear')}
          disabled={range === null}
          onclick={() => chrome.actions.setTimelineRange(timeline.id, null)}>⧉</button
        >
        <button
          class="slicer-close"
          data-tip={t('dlgTimelineRemove')}
          aria-label={t('dlgTimelineRemove')}
          onclick={() => chrome.actions.removeTimeline(timeline.id)}>×</button
        >
      </header>
      <div class="timeline-range">{rangeLabel(timeline)}</div>
      <div class="timeline-months">
        {#each monthsOf(timeline) as key (key)}
          {@const month = monthKeyParts(key).month}
          <button
            class={range !== null && key >= range.start && key <= range.end
              ? 'timeline-month selected'
              : 'timeline-month'}
            data-tip={monthLabel(key)}
            onclick={(event) => pick(timeline, key, event)}
            >{month === 1 ? monthLabel(key) : String(month)}</button
          >
        {/each}
      </div>
    </section>
  {/each}
</div>
