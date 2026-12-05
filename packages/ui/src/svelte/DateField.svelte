<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A date (docs/spec/shell.md, UI consistency: Dates are a shared field): a text field that
     shows and reads the date in the interface language's order, and a button that opens a
     month grid kept in the window (dropdownOf). The value is an ISO date (YYYY-MM-DD, '' for
     none). The grid is an ARIA grid: arrows move a day or a week, Page Up and Page Down a
     month, Home and End the week's first and last day, Enter or Space picks, Escape closes;
     focus goes back to the button. Native date inputs look and work differently in Chromium,
     WebKit and WebKitGTK, so none is used. -->
<script lang="ts">
  import {
    addDays,
    addMonths,
    firstWeekday,
    formatDate,
    fromIsoDate,
    isoDate,
    monthDays,
    monthTitle,
    parseDate,
    weekdayNames,
  } from '@gladoffice/i18n/calendar'
  import { tick } from 'svelte'
  import { dropdownOf } from '../menu-position'
  import { dismissPopover } from '../popover-dismiss'

  let {
    value = $bindable(''),
    lang,
    label,
    labels,
    required = false,
    onchange,
  }: {
    /** the ISO date, '' for none */
    value?: string
    /** the interface language: the field's order, the week's first day, the names */
    lang: string
    /** the field's accessible name */
    label: string
    /** the button's and the month buttons' names, in the interface language */
    labels: { choose: string; previousMonth: string; nextMonth: string }
    required?: boolean
    /** after the value changed (typed or picked) */
    onchange?: (value: string) => void
  } = $props()

  let draft = $state<string | null>(null)
  const shownText = $derived(draft ?? formatDate(value, lang))
  const invalid = $derived(draft !== null && draft.trim() !== '' && !parseDate(draft, lang))

  let open = $state(false)
  /** the focused day in the grid (ISO) */
  let active = $state('')
  let wrap: HTMLElement | undefined = $state()
  let button: HTMLButtonElement | undefined = $state()
  let grid: HTMLElement | undefined = $state()

  const first = $derived(firstWeekday(lang))
  const activeDate = $derived(fromIsoDate(active))
  const days = $derived(
    activeDate ? monthDays(activeDate.getFullYear(), activeDate.getMonth(), first) : [],
  )
  const weeks = $derived(
    Array.from({ length: days.length / 7 }, (_, w) => days.slice(w * 7, w * 7 + 7)),
  )
  const names = $derived(weekdayNames(lang, first))
  const title = $derived(
    activeDate ? monthTitle(lang, activeDate.getFullYear(), activeDate.getMonth()) : '',
  )
  const today = isoDate(new Date())

  $effect(() => {
    if (!open) return
    return dismissPopover(
      () => (open = false),
      () => [wrap],
    )
  })

  function set(next: string): void {
    draft = null
    if (next === value) return
    value = next
    onchange?.(next)
  }

  /** the typed text, read when the field is left or Enter is pressed */
  function commit(): void {
    if (draft === null) return
    if (draft.trim() === '') return set('')
    const parsed = parseDate(draft, lang)
    // a text that is not a date gives the last date back
    if (parsed) set(parsed)
    else draft = null
  }

  async function focusActive(): Promise<void> {
    await tick()
    grid?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
  }

  function toggle(): void {
    if (open) {
      open = false
      return
    }
    commit()
    active = fromIsoDate(value) ? value : today
    open = true
    void focusActive()
  }

  function close(): void {
    open = false
    button?.focus()
  }

  function pick(day: string): void {
    set(day)
    close()
  }

  function move(next: string): void {
    active = next
    void focusActive()
  }

  function gridKey(event: KeyboardEvent): void {
    const rtl = wrap ? getComputedStyle(wrap).direction === 'rtl' : false
    const date = fromIsoDate(active)!
    const weekday = (date.getDay() - (first % 7) + 7) % 7
    const steps: Record<string, () => string> = {
      ArrowLeft: () => addDays(active, rtl ? 1 : -1),
      ArrowRight: () => addDays(active, rtl ? -1 : 1),
      ArrowUp: () => addDays(active, -7),
      ArrowDown: () => addDays(active, 7),
      PageUp: () => addMonths(active, event.shiftKey ? -12 : -1),
      PageDown: () => addMonths(active, event.shiftKey ? 12 : 1),
      Home: () => addDays(active, -weekday),
      End: () => addDays(active, 6 - weekday),
    }
    if (steps[event.key]) {
      event.preventDefault()
      move(steps[event.key]!())
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      pick(active)
    }
  }

  function popoverKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return
    // the grid closes, not the dialog around it
    event.preventDefault()
    event.stopPropagation()
    close()
  }
</script>

<div class="date-field" bind:this={wrap}>
  <input
    class="date-field-text"
    type="text"
    inputmode="numeric"
    autocomplete="off"
    aria-label={label}
    aria-invalid={invalid || undefined}
    placeholder={formatDate(today, lang)}
    {required}
    value={shownText}
    oninput={(event) => (draft = event.currentTarget.value)}
    onchange={commit}
    onblur={commit}
    onkeydown={(event) => {
      if (event.key === 'Enter' && draft !== null) {
        event.preventDefault()
        commit()
      }
    }}
  />
  <button
    bind:this={button}
    type="button"
    class="date-field-button"
    aria-label={labels.choose}
    aria-haspopup="dialog"
    aria-expanded={open}
    onclick={toggle}
  >
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"
      ><rect x="2" y="3" width="12" height="11" rx="1.5" stroke="currentColor" /><path
        d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3"
        stroke="currentColor"
        stroke-linecap="round"
      /></svg
    >
  </button>
  {#if open && activeDate}
    <div
      class="date-field-pop"
      role="dialog"
      aria-label={labels.choose}
      tabindex="-1"
      onkeydown={popoverKey}
      {@attach dropdownOf(button)}
    >
      <div class="date-field-head">
        <button
          type="button"
          class="date-field-month"
          aria-label={labels.previousMonth}
          onclick={() => move(addMonths(active, -1))}>‹</button
        >
        <span class="date-field-title" aria-live="polite">{title}</span>
        <button
          type="button"
          class="date-field-month"
          aria-label={labels.nextMonth}
          onclick={() => move(addMonths(active, 1))}>›</button
        >
      </div>
      <table class="date-field-grid" role="grid" aria-label={title} bind:this={grid}>
        <thead>
          <tr>
            {#each names as name, i (i)}<th scope="col" abbr={name}>{name}</th>{/each}
          </tr>
        </thead>
        <tbody>
          {#each weeks as week, w (w)}
            <tr>
              {#each week as day (day.getTime())}
                {@const iso = isoDate(day)}
                <td
                  role="gridcell"
                  tabindex={iso === active ? 0 : -1}
                  aria-selected={iso === value}
                  aria-current={iso === today ? 'date' : undefined}
                  class:outside={day.getMonth() !== activeDate.getMonth()}
                  data-date={iso}
                  onclick={() => pick(iso)}
                  onkeydown={gridKey}>{new Intl.NumberFormat(lang).format(day.getDate())}</td
                >
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</div>

<style>
  .date-field {
    position: relative;
    display: inline-flex;
    align-items: stretch;
    min-width: 0;
    max-width: 100%;
  }
  .date-field-text {
    flex: 1;
    min-width: 0;
    box-sizing: border-box;
    min-height: var(--control-height);
    padding: 0 8px;
    border: 1px solid var(--border-strong);
    border-start-end-radius: 0;
    border-end-end-radius: 0;
    border-start-start-radius: var(--radius-md);
    border-end-start-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .date-field-text[aria-invalid='true'] {
    border-color: var(--danger);
  }
  .date-field-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--control-height);
    min-height: var(--control-height);
    padding: 0;
    border: 1px solid var(--border-strong);
    border-inline-start: 0;
    border-start-start-radius: 0;
    border-end-start-radius: 0;
    border-start-end-radius: var(--radius-md);
    border-end-end-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    cursor: pointer;
  }
  .date-field-button:hover {
    background: var(--hover);
  }
  .date-field-pop {
    position: absolute;
    top: calc(100% + 4px);
    inset-inline-start: 0;
    z-index: 1000;
    box-sizing: border-box;
    padding: 8px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-menu);
    font-size: var(--text-md);
  }
  .date-field-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 4px;
  }
  .date-field-title {
    font-weight: 600;
  }
  .date-field-month {
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 16px;
    cursor: pointer;
  }
  .date-field-month:hover {
    background: var(--hover);
  }
  .date-field-grid {
    border-collapse: collapse;
  }
  .date-field-grid th {
    padding: 4px 0;
    color: var(--text-secondary);
    font-weight: 400;
    font-size: var(--text-sm);
    text-align: center;
  }
  .date-field-grid td {
    width: 32px;
    height: 30px;
    border-radius: 5px;
    text-align: center;
    cursor: pointer;
  }
  .date-field-grid td:hover {
    background: var(--hover);
  }
  .date-field-grid td.outside {
    color: var(--text-secondary);
  }
  .date-field-grid td[aria-current='date'] {
    font-weight: 600;
  }
  .date-field-grid td[aria-selected='true'] {
    background: var(--accent);
    color: var(--on-accent, var(--surface));
  }
  .date-field-grid td:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
</style>
