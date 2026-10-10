<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render comparison results in Svelte with live translations. -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { summarize, type CompareEntry } from '@gladoffice/docs-core/editor/compare'
  import Icon from './ReviewIcon.svelte'
  let {
    otherName,
    entries,
    onClose,
    lang,
  }: { otherName: string; entries: CompareEntry[]; onClose(): void; lang: Lang } = $props()
  const t: TFunc = (key, values) => translate(lang, key, values)
  const counts = $derived(summarize(entries))
  const rows = $derived.by(() => {
    const result: Array<{ entry?: CompareEntry; sameCount?: number }> = []
    let sameRun = 0
    for (const entry of entries) {
      if (entry.kind === 'same') {
        sameRun++
        continue
      }
      if (sameRun > 0) {
        result.push({ sameCount: sameRun })
        sameRun = 0
      }
      result.push({ entry })
    }
    if (sameRun > 0) result.push({ sameCount: sameRun })
    return result
  })
</script>

<aside class="comments-pane compare-pane">
  <div class="comments-pane-head">
    <span class="comments-pane-title"
      ><Icon kind="Compare" size={14} /> {t('appCompareResult')}</span
    >
    <button
      class="comments-pane-close"
      data-tip={t('appClose')}
      aria-label={t('appClose')}
      onclick={onClose}>✕</button
    >
  </div>
  <div class="compare-meta">
    {t('appCompareWithPrefix')}<b>{otherName}</b>{t('appCompareStats', { ...counts })}
  </div>
  <div class="comments-pane-list">
    {#if counts.added + counts.removed + counts.changed === 0}<div class="comments-empty">
        {t('appCompareIdentical')}
      </div>{/if}
    {#each rows as row, index (index)}
      {#if row.sameCount !== undefined}<div class="compare-same">
          {t('appCompareSameRun', { n: row.sameCount })}
        </div>{/if}
      {#if row.entry}
        <div class={`compare-card compare-${row.entry.kind}`}>
          {#if row.entry.kind !== 'added'}<div class="compare-left">
              {row.entry.left || t('appEmptyParagraph')}
            </div>{/if}
          {#if row.entry.kind !== 'removed'}<div class="compare-right">
              {row.entry.right || t('appEmptyParagraph')}
            </div>{/if}
        </div>
      {/if}
    {/each}
  </div>
</aside>
