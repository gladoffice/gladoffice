<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { htmlLang } from '@gladoffice/i18n'
  import type { ComparedLine, ComparedRow } from '@gladoffice/tools-core/text'
  import { messageForError } from '../../file-kind'
  import { currentLang } from '../../i18n/runtime.svelte'
  import { kept } from '../kept.svelte'
  import { folded, type Shown } from './folded'
  import { t } from './strings'
  import { latest, type TextWork } from './work'

  let { work }: { work: TextWork } = $props()

  /** rows drawn at once; a page of ten thousand lines would hold the window */
  const PAGE = 400
  const uid = $props.id()
  const texts = kept('compare', { before: '', after: '' })
  let rows = $state.raw<ComparedRow[]>()
  let opened = $state.raw<ReadonlySet<number>>(new Set())
  let limit = $state(PAGE)
  let failure = $state('')

  const compare = latest(async ({ before, after }: { before: string; after: string }) => {
    failure = ''
    try {
      rows = before && after ? await work.run('compare', before, after) : undefined
      opened = new Set()
      limit = PAGE
    } catch (error) {
      failure = t('failed', { error: messageForError(error) })
    }
  })
  $effect(() => void compare({ ...texts }))

  const number = $derived(new Intl.NumberFormat(htmlLang(currentLang())))
  const count = (kind: ComparedRow['kind']) =>
    number.format(rows?.filter((row) => row.kind === kind).length ?? 0)
  const shown = $derived<Shown[]>(rows ? folded(rows, opened) : [])
  const same = $derived(!!rows && rows.every(({ kind }) => kind === 'same'))

  let list = $state<HTMLElement>()
  /** the button goes with what it opens: the focus stays where the reader was */
  function unfold(at: number) {
    opened = new Set(opened).add(at)
    list?.focus({ preventScroll: true })
  }
</script>

{#snippet side(line: ComparedLine | undefined, kind: ComparedRow['kind'], own: 'before' | 'after')}
  {@const differs = !!line && kind !== 'same'}
  <div class={['side', own, { differs, none: !line, repeated: kind === 'same' }]}>
    {#if line}
      <span class="number" aria-hidden="true">{number.format(line.number)}</span>
      <span class="sign" aria-hidden="true">{differs ? (own === 'before' ? '−' : '+') : ''}</span>
      {#if differs}<span class="visually-hidden"
          >{t(own === 'before' ? 'removed' : 'added')}:
        </span>{/if}
      <span class="line" dir="auto"
        >{#each line.parts as part, at (at)}{#if part.changed}<svelte:element
              this={own === 'before' ? 'del' : 'ins'}>{part.text}</svelte:element
            >{:else}{part.text}{/if}{/each}</span
      >
    {/if}
  </div>
{/snippet}

<div class="tool-stack">
  <div class="fields">
    {#each ['before', 'after'] as const as own (own)}
      <div class="tool-field">
        <label for="{uid}-{own}">{t(own)}</label>
        <textarea
          id="{uid}-{own}"
          spellcheck="false"
          autocomplete="off"
          placeholder={t('textHint')}
          bind:value={texts[own]}></textarea>
      </div>
    {/each}
  </div>
  {#if failure}
    <p class="tool-failure" role="alert">{failure}</p>
  {:else if !rows}
    <p class="tool-note">{t('compareHint')}</p>
  {:else if same}
    <p class="same" data-compare-same>{t('same')}</p>
  {:else}
    <section aria-labelledby="{uid}-differences">
      <h2 id="{uid}-differences">{t('differences')}</h2>
      <p class="tool-note summary">
        <span>{t('linesChanged', { count: count('changed') })}</span>
        <span>{t('linesRemoved', { count: count('removed') })}</span>
        <span>{t('linesAdded', { count: count('added') })}</span>
      </p>
      <div class="rows" bind:this={list} tabindex="-1" role="group" aria-label={t('differences')}>
        {#each shown.slice(0, limit) as item (item.at)}
          {#if item.hidden !== undefined}
            <button type="button" class="fold" onclick={() => unfold(item.at)}
              >{t('showUnchanged', { count: number.format(item.hidden) })}</button
            >
          {:else}
            <div class="row" data-row={item.row.kind}>
              {@render side(item.row.before, item.row.kind, 'before')}
              {@render side(item.row.after, item.row.kind, 'after')}
            </div>
          {/if}
        {/each}
      </div>
      {#if shown.length > limit}
        <button type="button" class="tool-button more" onclick={() => (limit += PAGE)}
          >{t('showMore')}</button
        >
      {/if}
    </section>
  {/if}
</div>

<style>
  .fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-5);
  }
  textarea {
    /* in place of dir="auto": see Edit.svelte */
    unicode-bidi: plaintext;
    width: 100%;
    height: clamp(140px, 26vh, 280px);
    padding: var(--space-4);
    border-radius: var(--radius-12);
    line-height: 1.6;
    resize: vertical;
  }
  .same {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
  }
  .summary {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-5);
    margin: var(--space-2) 0 var(--space-4);
  }
  .rows {
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: var(--radius-12);
    background: var(--surface);
  }
  .row {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .side {
    display: grid;
    grid-template-columns: 5ch 2ch minmax(0, 1fr);
    min-width: 0;
    padding: 2px var(--space-3) 2px 0;
    line-height: 1.6;
  }
  .side:dir(rtl) {
    padding: 2px 0 2px var(--space-3);
  }
  .side.after {
    border-inline-start: 1px solid var(--border);
  }
  .side.none {
    background: var(--surface-subtle);
  }
  .before.differs {
    background: var(--danger-bg);
  }
  .after.differs {
    background: var(--success-bg);
  }
  .number {
    color: var(--text-secondary);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    line-height: 24px;
    text-align: end;
    user-select: none;
  }
  .sign {
    font-weight: 700;
    text-align: center;
    user-select: none;
  }
  .before .sign {
    color: var(--danger);
  }
  .after .sign {
    color: var(--success);
  }
  .line {
    grid-column: 3;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  del,
  ins {
    border-radius: 3px;
    text-decoration-thickness: 2px;
    text-underline-offset: 3px;
    box-decoration-break: clone;
  }
  del {
    background: color-mix(in srgb, var(--danger) 16%, transparent);
    text-decoration-line: line-through;
    text-decoration-color: color-mix(in srgb, var(--danger) 70%, transparent);
  }
  ins {
    background: color-mix(in srgb, var(--success) 18%, transparent);
    text-decoration-line: underline;
    text-decoration-color: var(--success);
  }
  .fold {
    display: block;
    width: 100%;
    min-height: 36px;
    border: 0;
    border-block: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-secondary);
    font-size: 14px;
    cursor: pointer;
  }
  .fold:first-child {
    border-top: 0;
  }
  .fold:last-child {
    border-bottom: 0;
  }
  .fold:hover {
    background: var(--hover);
    color: var(--text);
  }
  .fold:focus-visible {
    outline-offset: -2px;
  }
  .more {
    margin-top: var(--space-4);
  }
  /* one below the other; a line that is the same stands there once */
  @media (max-width: 760px) {
    .fields,
    .row {
      grid-template-columns: minmax(0, 1fr);
    }
    .side.after {
      border-inline-start: 0;
    }
    .side.none,
    .after.repeated {
      display: none;
    }
    .side {
      grid-template-columns: 4ch 2ch minmax(0, 1fr);
    }
  }
  @media (max-width: 760px), (pointer: coarse) {
    .fold {
      min-height: 44px;
    }
  }
</style>
