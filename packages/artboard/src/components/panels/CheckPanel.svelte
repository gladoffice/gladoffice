<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { applyFix } from '../../agent/design-fix'
  import type { CriticIssue } from '../../agent/critic-types'
  import { t } from '../../i18n'
  import { editor } from '../../store/editorStore.svelte'
  import type { Page } from '../../types'
  import { findElement } from '../../utils/pages'
  import { CHECK_TITLES } from './check-titles'
  import { followCritic } from './follow-critic.svelte'
  import { labelOf } from './elementLabel'
  import { selectFound } from './select-found'

  /**
   * Check design (docs/spec/editors/design-editing.md, Check design): the design critic's
   * errors and warnings, page by page, each with the fix the critic tried out.
   */
  const uid = $props.id()
  const critic = followCritic((issue) => !!CHECK_TITLES[issue.check])
  const doc = $derived(editor.doc)
  const lists = $derived(
    doc.pages.flatMap((page, index) => {
      const issues = critic.found.get(page)
      return issues?.length ? [{ page, index, issues }] : []
    }),
  )

  const nameOf = (page: Page, issue: CriticIssue) => {
    const el = issue.ids[0] ? findElement(page, issue.ids[0]) : undefined
    return el ? labelOf(el) : ''
  }

  const show = (index: number, issue: CriticIssue) => selectFound(index, issue.ids)

  function fix(index: number, issue: CriticIssue) {
    const next = applyFix(editor.doc, index, issue.ops!)
    if (!next) return
    editor.replaceDocument(next, { settled: true })
    show(index, issue)
  }
</script>

<div class="check-panel" data-check-panel aria-busy={critic.waiting}>
  <p class="muted" role="status">
    {#if critic.failed}
      {t('The design could not be checked')}
    {:else if critic.waiting}
      {t('Checking…')}
    {:else if !lists.length}
      {t('No problems found')}
    {/if}
  </p>
  {#each lists as { page, index, issues } (page.id)}
    <section>
      <h3>
        {doc.kind === 'deck' ? t('Slide {n}', { n: index + 1 }) : t('Page {n}', { n: index + 1 })}
      </h3>
      <ul>
        {#each issues as issue (issue.n)}
          {@const id = `${uid}-${page.id}-${issue.n}`}
          <li data-check={issue.check}>
            <button type="button" class="finding" {id} onclick={() => show(index, issue)}>
              <span class="title">
                <span class="dot" class:error={issue.severity === 'error'}></span>
                {t(CHECK_TITLES[issue.check]!)}
              </span>
              <span class="muted">{nameOf(page, issue)}</span>
              <span class="sr-only">{issue.severity === 'error' ? t('Error') : t('Warning')}</span>
            </button>
            {#if issue.ops && !editor.masterView}
              <button
                type="button"
                class="fix"
                aria-describedby={id}
                onclick={() => fix(index, issue)}>{t('Fix')}</button
              >
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/each}
</div>

<style>
  .check-panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding-inline: 0.75rem;
    padding-bottom: 1rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .muted {
    color: var(--color-ink-400);
  }

  .muted:empty {
    display: none;
  }

  h3 {
    margin-bottom: 0.25rem;
    font-weight: 700;
    color: var(--color-ink-700);
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  li {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border: 1px solid var(--color-ink-100);
    border-radius: 0.5rem;
  }

  .finding {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    padding: 0.5rem;
    text-align: start;
    color: var(--color-ink-900);
  }

  .finding .muted {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .dot {
    display: inline-block;
    height: 0.5rem;
    width: 0.5rem;
    margin-inline-end: 0.25rem;
    border-radius: 50%;
    background-color: var(--color-warning);
  }

  /* square: the colour alone does not say it */
  .dot.error {
    border-radius: 1px;
    background-color: var(--color-danger);
  }

  .fix {
    margin-inline-end: 0.5rem;
    border-radius: 0.375rem;
    background-color: var(--color-brand-50);
    padding: 0.25rem 0.625rem;
    font-weight: 600;
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .finding:hover,
    .fix:hover {
      text-decoration: underline;
    }
  }
</style>
