<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { critiqueInApp } from '../../agent/design-check'
  import { applyFix } from '../../agent/design-fix'
  import type { CriticIssue } from '../../agent/critic-types'
  import { t } from '../../i18n'
  import { editor } from '../../store/editorStore.svelte'
  import type { Page } from '../../types'
  import { pathTo } from '../../utils/deep-select'
  import { findElement } from '../../utils/pages'
  import { CHECK_TITLES } from './check-titles'
  import { labelOf } from './elementLabel'

  /**
   * Check design (docs/spec/editors/design-editing.md, Check design): the design critic's
   * errors and warnings, page by page, each with the fix the critic tried out.
   */
  let found = $state.raw(new Map<Page, CriticIssue[]>())
  let failed = $state(false)
  /** the page size the findings are for: a resize can keep the page objects */
  let size = ''
  const doc = $derived(editor.doc)
  const waiting = $derived(!failed && doc.pages.some((page) => !found.has(page)))
  const lists = $derived(
    doc.pages.flatMap((page, index) => {
      const issues = found.get(page)
      return issues?.length ? [{ page, index, issues }] : []
    }),
  )

  // an edit makes a new page object, so only the pages it changed are checked again
  $effect(() => {
    const now = doc
    if (size !== (size = `${now.width}×${now.height}`)) found = new Map()
    let stopped = false
    const timer = setTimeout(async () => {
      for (const [index, page] of now.pages.entries()) {
        if (untrack(() => found.has(page))) continue
        const issues = await critiqueInApp(now, [index]).then(
          (result) => result.issues,
          () => undefined,
        )
        if (stopped) return
        failed = !issues
        if (!issues) return
        const kept = [...untrack(() => found)].filter(([old]) => now.pages.includes(old))
        found = new Map(kept).set(
          page,
          issues.filter((i) => i.severity !== 'info' && CHECK_TITLES[i.check]),
        )
      }
    }, 300)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  })

  const nameOf = (page: Page, issue: CriticIssue) => {
    const el = issue.ids[0] ? findElement(page, issue.ids[0]) : undefined
    return el ? labelOf(el) : ''
  }

  function show(index: number, issue: CriticIssue) {
    if (editor.pageIndex !== index) editor.setPageIndex(index)
    // an element inside a group is shown by its group
    const tops = issue.ids.flatMap((id) => pathTo(editor.page, id)[0] ?? [])
    editor.select([...new Set(tops.filter((el) => !el.locked).map((el) => el.id))])
  }

  function fix(index: number, issue: CriticIssue) {
    const next = applyFix(editor.doc, index, issue.ops!)
    if (!next) return
    editor.replaceDocument(next, { settled: true })
    show(index, issue)
  }
</script>

<div class="check-panel" data-check-panel aria-busy={waiting}>
  <p class="muted" role="status">
    {#if failed}
      {t('The design could not be checked')}
    {:else if waiting}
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
          <li data-check={issue.check}>
            <button type="button" class="finding" onclick={() => show(index, issue)}>
              <span class="title">
                <span class="dot" class:error={issue.severity === 'error'}></span>
                {t(CHECK_TITLES[issue.check]!)}
              </span>
              <span class="muted">{nameOf(page, issue)}</span>
            </button>
            {#if issue.ops && !editor.masterView}
              <button type="button" class="fix" onclick={() => fix(index, issue)}>{t('Fix')}</button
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

  .dot.error {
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
