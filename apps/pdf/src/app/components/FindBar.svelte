<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, ChevronUp, X } from 'lucide';
  import { searchDocument } from '@/engine/pdfium/textsel';
  import { documentStore } from '@/app/stores/documentStore';
  import { annotationStore } from '@/app/stores/annotationStore';
  import { viewStore } from '@/app/stores/viewStore';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
  import { t, watch } from '@/web-svelte/reactive';

  const annotation = watch(annotationStore);
  const document = watch(documentStore);
  const open = $derived(annotation.current.findOpen);
  const query = $derived(annotation.current.findQuery);
  const matchCase = $derived(annotation.current.findMatchCase);
  const wholeWord = $derived(annotation.current.findWholeWord);
  const hits = $derived(annotation.current.findHits);
  const current = $derived(annotation.current.findCurrent);
  const revision = $derived(document.current.revision);

  // Re-run the search when the query, options or document change.
  $effect(() => {
    const text = query;
    const options = { matchCase, wholeWord };
    void revision;
    if (!open) return;
    const st = annotationStore.getState();
    const doc = documentStore.getState().doc;
    if (!doc || !text.trim()) {
      st.setFindHits([], -1);
      return;
    }
    const timer = setTimeout(() => {
      const found = searchDocument(doc, text, options);
      st.setFindHits(found, found.length ? 0 : -1);
      if (found[0]) viewStore.getState().goToPage(found[0].pageIndex);
    }, 150);
    return () => clearTimeout(timer);
  });

  function step(dir: 1 | -1) {
    if (!hits.length) return;
    const next = (current + dir + hits.length) % hits.length;
    annotationStore.getState().setFindCurrent(next);
    viewStore.getState().goToPage(hits[next]!.pageIndex);
  }
</script>

{#if open}
  <div class="find-bar" data-testid="find-bar">
    <input
      {@attach (input) => input.focus()}
      data-testid="find-input"
      data-command="find.query"
      class="find-input"
      placeholder={t('find.placeholder')}
      value={query}
      oninput={(e) => annotationStore.getState().setFindQuery(e.currentTarget.value)}
      onkeydown={(e) => {
        if (e.key === 'Enter') step(e.shiftKey ? -1 : 1);
        if (e.key === 'Escape') annotationStore.getState().setFindOpen(false);
      }}
    />
    <span class="find-count" data-testid="find-count"
      >{hits.length
        ? t('find.count', { current: current + 1, total: hits.length })
        : query
          ? t('find.none')
          : ''}</span
    >
    <button type="button" aria-label={t('find.prev')}
      data-command="find.prev" onclick={() => step(-1)} class="find-button"
      ><Icon icon={ChevronUp} size={14} /></button
    >
    <button
      type="button"
      aria-label={t('find.next')}
      data-command="find.next"
      onclick={() => step(1)}
      class="find-button"
      data-testid="find-next"><Icon icon={ChevronDown} size={14} /></button
    >
    <label class="option">
      <input
        type="checkbox"
        class="option-check"
        checked={matchCase}
        data-command="find.matchCase"
        onchange={(e) =>
          annotationStore.getState().setFindOptions({ matchCase: e.currentTarget.checked })}
      />
      <span class="option-text">{t('find.matchCase')}</span>
    </label>
    <label class="option">
      <input
        type="checkbox"
        class="option-check"
        checked={wholeWord}
        data-command="find.wholeWord"
        onchange={(e) =>
          annotationStore.getState().setFindOptions({ wholeWord: e.currentTarget.checked })}
      />
      <span class="option-text">{t('find.wholeWord')}</span>
    </label>
    <span class="spacer"></span>
    <button
      type="button"
      aria-label={t('common.close')}
      onclick={() => annotationStore.getState().setFindOpen(false)}
      class="find-button"><Icon icon={X} size={14} /></button
    >
  </div>
{/if}

<style>
  .find-bar {
    display: flex;
    max-height: 50%;
    min-width: 0;
    flex-shrink: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    overflow-y: auto;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--surface-subtle);
    padding-inline: 0.75rem;
    padding-block: 0.25rem;
    font-size: 12px;
  }

  @media (width >= 40rem) {
    .find-bar {
      max-height: none;
      flex-shrink: 1;
      flex-wrap: nowrap;
      overflow: visible;
    }
  }

  .find-input {
    height: 1.5rem;
    width: 100%;
    min-width: 0;
    flex: 1 1 100%;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--surface);
    padding-inline: 0.5rem;
    outline-style: none;
  }

  .find-input:focus {
    border-color: var(--accent);
  }

  @media (width >= 40rem) {
    .find-input {
      width: 14rem;
      flex: 0 auto;
    }
  }

  .find-count {
    width: 5rem;
    max-width: 100%;
    overflow-wrap: break-word;
    color: var(--text-secondary);
  }

  @media (width >= 40rem) {
    .find-count {
      max-width: none;
      overflow-wrap: normal;
      word-break: normal;
    }
  }

  .find-button {
    border-radius: 0.25rem;
    padding: 0.125rem;
  }

  @media (hover: hover) {
    .find-button:hover {
      background-color: var(--border);
    }
  }

  .option {
    display: flex;
    max-width: 100%;
    min-width: 0;
    align-items: center;
    gap: 0.25rem;
    color: var(--text-secondary);
  }

  @media (width >= 40rem) {
    .option {
      max-width: none;
    }
  }

  .option-check {
    flex-shrink: 0;
  }

  @media (width >= 40rem) {
    .option-check {
      flex-shrink: 1;
    }
  }

  .option-text {
    min-width: 0;
    overflow-wrap: break-word;
  }

  @media (width >= 40rem) {
    .option-text {
      overflow-wrap: normal;
      word-break: normal;
    }
  }

  .spacer {
    flex: 1;
  }
</style>
