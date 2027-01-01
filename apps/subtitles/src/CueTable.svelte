<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The cues (docs/spec/subtitles.md, 9): rows of one height, only those in view in the page. The
     table keeps the focus and names its current row (`aria-activedescendant`). -->
<script lang="ts">
  import { TriangleAlert } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import type { CueIssue } from '@gladoffice/subtitles-core/check'
  import { cueSpeed } from '@gladoffice/subtitles-core/check'
  import { clock } from './clock'
  import type { SubtitleController } from './controller.svelte'

  let { controller: c, onEditText }: { controller: SubtitleController; onEditText: () => void } =
    $props()

  /** also in the styles: two lines of text */
  const ROW = 44
  /** rows drawn above and below the view */
  const SPARE = 6

  const uid = $props.id()
  let view: HTMLElement
  let height = $state(0)
  let scrolled = $state(0)

  const first = $derived(Math.max(0, Math.floor(scrolled / ROW) - SPARE))
  const rows = $derived(c.doc.cues.slice(first, Math.ceil((scrolled + height) / ROW) + SPARE))

  // the current cue stays in view, also when a command moves it
  $effect(() => {
    const at = c.current === undefined ? undefined : c.index.get(c.current)
    if (at === undefined || !view) return
    if (at * ROW < view.scrollTop) view.scrollTop = at * ROW
    else if ((at + 1) * ROW > view.scrollTop + view.clientHeight)
      view.scrollTop = (at + 1) * ROW - view.clientHeight
  })

  const say = ({ code, value, limit }: CueIssue) =>
    c.t(`issue_${code}`, { value: value ?? 0, limit: limit ?? 0 })

  function keydown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const page = Math.max(1, Math.floor(height / ROW) - 1)
    const by = {
      ArrowUp: -1,
      ArrowDown: 1,
      PageUp: -page,
      PageDown: page,
      Home: -Infinity,
      End: Infinity,
    }[event.key]
    if (by) c.move(by, event.shiftKey)
    else if (event.key === 'Enter' && c.cue) onEditText()
    else return
    event.preventDefault()
  }

  function press(event: PointerEvent, id: number) {
    if (event.button !== 0) return
    c.select(id, { extend: event.shiftKey, toggle: event.ctrlKey || event.metaKey })
  }
</script>

<div
  class="su-table"
  role="grid"
  tabindex="0"
  aria-label={c.t('cues')}
  aria-rowcount={(c.doc.cues.length || 1) + 1}
  aria-multiselectable="true"
  aria-activedescendant={c.current === undefined ? undefined : `${uid}-${c.current}`}
  data-su-table
  onkeydown={keydown}
>
  <div class="su-row su-head" role="row" aria-rowindex="1">
    <span role="columnheader">{c.t('number')}</span>
    <span role="columnheader">{c.t('start')}</span>
    <span role="columnheader">{c.t('end')}</span>
    <span role="columnheader">{c.t('text')}</span>
    <span role="columnheader" class="su-speed">{c.t('speed')}</span>
    <span></span>
  </div>
  <div
    class="su-view"
    role="rowgroup"
    bind:this={view}
    bind:clientHeight={height}
    onscroll={() => (scrolled = view.scrollTop)}
  >
    {#if c.doc.cues.length}
      <div class="su-space" role="presentation" style:height="{c.doc.cues.length * ROW}px">
        {#each rows as cue, i (cue.id)}
          {@const issues = c.issuesByCue.get(cue.id)}
          <!-- the table has the keys -->
          <!-- svelte-ignore a11y_interactive_supports_focus -->
          <div
            class="su-row"
            class:su-selected={c.selected.has(cue.id)}
            class:su-current={c.current === cue.id}
            role="row"
            id="{uid}-{cue.id}"
            aria-rowindex={first + i + 2}
            aria-selected={c.selected.has(cue.id)}
            data-su-cue={cue.id}
            style:transform="translateY({(first + i) * ROW}px)"
            onpointerdown={(event) => press(event, cue.id)}
            ondblclick={onEditText}
          >
            <span role="gridcell">{first + i + 1}</span>
            <span role="gridcell" dir="ltr">{clock(cue.start)}</span>
            <span role="gridcell" dir="ltr">{clock(cue.end)}</span>
            <span role="gridcell" class="su-text" dir="auto">{cue.text}</span>
            <span role="gridcell" class="su-speed"
              >{Math.round(cueSpeed(c.doc.format, cue) ?? 0) || ''}</span
            >
            <span
              role="gridcell"
              class="su-issue"
              class:su-error={issues?.some((issue) => issue.code === 'times')}
              title={issues?.map(say).join('\n')}
              >{#if issues}<Icon icon={TriangleAlert} size={16} /><span class="visually-hidden"
                  >{issues.map(say).join('. ')}</span
                >{/if}</span
            >
          </div>
        {/each}
      </div>
    {:else}
      <!-- a row: a row group without one is an error for screen readers -->
      <div class="su-empty" role="row" aria-rowindex="2">
        <span role="gridcell" aria-colspan="6">{c.t('noCues')}</span>
      </div>
    {/if}
  </div>
</div>

<style>
  .su-table {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    outline: none;
  }
  .su-table:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .su-row {
    display: grid;
    grid-template-columns: 5ch 12ch 12ch minmax(0, 1fr) 10ch 24px;
    gap: 12px;
    align-items: center;
    padding: 0 12px;
    font-size: var(--text-md);
    font-variant-numeric: tabular-nums;
  }
  .su-head {
    flex: none;
    height: 28px;
    border-bottom: 1px solid var(--border);
    background: var(--chrome-bg);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    white-space: nowrap;
  }
  .su-view {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    /* the head's columns stand over the rows' whether or not there is a scrollbar */
    scrollbar-gutter: stable;
  }
  .su-head {
    scrollbar-gutter: stable;
    overflow: hidden;
  }
  .su-space {
    position: relative;
  }
  .su-space .su-row {
    position: absolute;
    inset: 0 0 auto;
    box-sizing: border-box;
    height: 44px;
    border-bottom: 1px solid var(--border);
    cursor: default;
    user-select: none;
  }
  .su-space .su-row:hover {
    background: var(--bg-hover);
  }
  .su-space .su-row.su-selected {
    background: var(--bg-selected);
  }
  .su-space .su-row.su-current {
    box-shadow: inset 3px 0 0 var(--accent);
  }
  .su-text {
    display: -webkit-box;
    overflow: hidden;
    line-height: 1.35;
    white-space: pre-line;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .su-speed {
    text-align: end;
  }
  .su-issue {
    display: grid;
    place-items: center;
    color: var(--warning);
  }
  .su-error {
    color: var(--danger);
  }
  .su-empty {
    margin: 32px 12px;
    color: var(--text-secondary);
    text-align: center;
  }
  /* a phone: the end and the speed are in the fields under the table */
  @media (max-width: 600px) {
    .su-row {
      grid-template-columns: 4ch 12ch minmax(0, 1fr) 20px;
      gap: 8px;
    }
    .su-row > :nth-child(3),
    .su-row > :nth-child(5) {
      display: none;
    }
  }
</style>
