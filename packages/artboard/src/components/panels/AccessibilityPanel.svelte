<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // File › Check accessibility (docs/spec/document-accessibility.md, Part D): what the core
  // checker finds in the presentation, following it; every fix is a design op.
  import AccessibilityFindings, {
    type AccessibilityRow,
  } from '@gladoffice/ui/svelte/AccessibilityFindings.svelte'
  import {
    checkDeck,
    CONTRAST_CHECKS,
    DECK_RULES,
    type DeckFinding,
  } from '../../agent/accessibility'
  import type { FixOp } from '../../agent/critic-types'
  import { applyFix } from '../../agent/design-fix'
  import { locale, t } from '../../i18n'
  import { editor } from '../../store/editorStore.svelte'
  import { findElement } from '../../utils/pages'
  import { labelOf } from './elementLabel'
  import { followCritic } from './follow-critic.svelte'
  import { selectFound } from './select-found'

  const critic = followCritic((issue) => CONTRAST_CHECKS.has(issue.check))

  function run(index: number, op: FixOp) {
    const next = applyFix(editor.doc, index, [op])
    if (next) editor.replaceDocument(next, { settled: true })
  }

  function rowOf(finding: DeckFinding, key: string): AccessibilityRow {
    const { rule, page, ids, text, fix } = finding
    const el = ids[0] ? findElement(editor.doc.pages[page]!, ids[0]) : undefined
    const what = text || (el ? labelOf(el) : '')
    return {
      rule,
      key,
      place: `${t('Slide {n}', { n: page + 1 })}${what ? `: ${what}` : ''}`,
      show: () => selectFound(page, ids),
      ...(rule === 'missing_alt_text'
        ? {
            setAlt: (value) =>
              run(page, {
                op: 'updateElement',
                id: ids[0]!,
                set: { alt: 'text' in value ? value.text : '' },
              }),
          }
        : {}),
      ...(fix ? { fix: { label: t('Header row'), run: () => run(page, fix) } } : {}),
    }
  }

  const rows = $derived.by(() => {
    const { pages } = editor.doc
    // the critic's numbers and page are of its own run, which had the one page
    const issues = pages.flatMap((page, index) =>
      (critic.found.get(page) ?? []).map((issue) => ({ ...issue, page: index })),
    )
    const found = checkDeck(editor.doc, issues)
    if (!found.length && critic.waiting) return null
    return found.map((f) => rowOf(f, [pages[f.page]!.id, ...f.ids, f.message].join(' ')))
  })
</script>

<div class="accessibility-panel" data-accessibility-panel aria-busy={critic.waiting}>
  {#if critic.failed}<p role="status">{t('The design could not be checked')}</p>{/if}
  <AccessibilityFindings
    {rows}
    rules={DECK_RULES}
    canEdit={!editor.masterView}
    lang={locale.current}
  />
</div>

<style>
  .accessibility-panel {
    padding-inline: 0.5rem;
    padding-bottom: 1rem;
  }
</style>
