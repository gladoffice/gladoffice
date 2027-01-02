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
    gridDays,
    isoDate,
    isoParts,
    isoWeekday,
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
    ...rest
  }: {
    /** the text field's, for a `<label for>` */
    id?: string
    /** what the text field has to do with a text beside it, such as its problem */
    'aria-describedby'?: string | undefined
    'aria-invalid'?: boolean | undefined
    'aria-required'?: boolean | undefined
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
  let field: HTMLInputElement | undefined = $state()
  let pop: HTMLElement | undefined = $state()
  let button: HTMLButtonElement | undefined = $state()
  let grid: HTMLElement | undefined = $state()

  const first = $derived(firstWeekday(lang))
  const activeDate = $derived(isoParts(active))
  const days = $derived(activeDate ? gridDays(activeDate.year, activeDate.month - 1, first) : [])
  const weeks = $derived(
    Array.from({ length: days.length / 7 }, (_, w) => days.slice(w * 7, w * 7 + 7)),
  )
  const names = $derived(weekdayNames(lang, first))
  const title = $derived(activeDate ? monthTitle(lang, activeDate.year, activeDate.month - 1) : '')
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
    // a text that is not a date gives the last date back
    const parsed = draft.trim() === '' ? '' : parseDate(draft, lang)
    if (parsed === null) draft = null
    else set(parsed)
    // the field shows the date as the language writes it, also when that text did not change
    if (field) field.value = formatDate(value, lang)
  }

  async function focusActive(): Promise<void> {
    await tick()
    grid?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
  }

  /** a press on the button while the grid is open: the grid already closed as focus left it */
  let pressedOpen = false

  function toggle(): void {
    if (pressedOpen) {
      pressedOpen = false
      open = false
      return
    }
    if (open) {
      open = false
      return
    }
    commit()
    active = isoParts(value) ? value : today
    open = true
    void focusActive()
  }

  function close(): void {
    open = false
    button?.focus()
  }

  function pick(day: string): void {
    // the grid's weeks may run past 9999 or before year 1: those days are no date
    if (!isoParts(day)) return
    set(day)
    close()
  }

  function move(next: string): void {
    if (!isoParts(next)) return
    active = next
    void focusActive()
  }

  function gridKey(event: KeyboardEvent): void {
    const rtl = wrap ? getComputedStyle(wrap).direction === 'rtl' : false
    const weekday = (isoWeekday(active) - (first % 7) + 7) % 7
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

  /**
   * Focus leaving the grid (Tab, Shift+Tab back to the button or a click on the text field)
   * closes it, so a later Escape reaches the dialog around it.
   */
  function popoverLeft(event: FocusEvent): void {
    const to = event.relatedTarget as Node | null
    // no target: the focused day left with its month (Page Down redraws the grid)
    if (!to || pop?.contains(to)) return
    open = false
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
    {...rest}
    bind:this={field}
    class="date-field-text"
    type="text"
    inputmode="numeric"
    autocomplete="off"
    aria-label={label}
    aria-invalid={invalid || rest['aria-invalid']}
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
    onpointerdown={() => (pressedOpen = open)}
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
      bind:this={pop}
      role="dialog"
      aria-label={labels.choose}
      tabindex="-1"
      onkeydown={popoverKey}
      onfocusout={popoverLeft}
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
              {#each week as iso (iso)}
                {@const real = isoParts(iso) !== null}
                <td
                  role="gridcell"
                  aria-disabled={!real || undefined}
                  tabindex={iso === active ? 0 : -1}
                  aria-selected={iso === value}
                  aria-current={iso === today ? 'date' : undefined}
                  class:outside={iso.slice(0, 7) !== active.slice(0, 7)}
                  data-date={iso}
                  onclick={() => pick(iso)}
                  onkeydown={gridKey}>{new Intl.NumberFormat(lang).format(+iso.slice(8))}</td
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
  /* Arabic has no short names of the days: without a gap they ran into one another */
  .date-field-grid th {
    padding: 4px 2px;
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
  /* a day before year 1 or after 9999 is no date */
  .date-field-grid td[aria-disabled='true'] {
    visibility: hidden;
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
