<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick } from 'svelte';
  import { ChevronDown, ChevronUp, X } from 'lucide';
  import { searchDocument, type SearchHit } from '@/engine/pdfium/textsel';
  import { searchPageHits } from '@/app/render/pageMirror';
  import { documentStore } from '@/app/stores/documentStore';
  import { annotationStore } from '@/app/stores/annotationStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { isComposing } from '@gladoffice/ui/composing';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
  import { t } from '@/web-svelte/reactive';

  const annotation = annotationStore;
  const document = documentStore;
  const open = $derived(annotation.current.findOpen);
  const query = $derived(annotation.current.findQuery);
  const matchCase = $derived(annotation.current.findMatchCase);
  const wholeWord = $derived(annotation.current.findWholeWord);
  const hits = $derived(annotation.current.findHits);
  const current = $derived(annotation.current.findCurrent);
  const revision = $derived(document.current.revision);

  /** What is searched for: another object after each change. */
  const asked = $derived({ open, query, matchCase, wholeWord, revision });
  let ended = $state.raw<typeof asked>();
  /** From the first key to the end of the search: no "No matches" before it. */
  const searching = $derived(asked !== ended);

  const count = $derived(
    hits.length
      ? t('find.count', { current: current + 1, total: hits.length })
      : query && !searching
        ? t('find.none')
        : '',
  );

  // Re-run the search when the query, options or document change.
  $effect(() => {
    const search = asked;
    const { query: text, matchCase, wholeWord } = search;
    const options = { matchCase, wholeWord };
    if (!search.open) return;
    const st = annotationStore.getState();
    const doc = documentStore.getState().doc;
    if (!doc || !text.trim()) {
      st.setFindHits([], -1);
      ended = search;
      return;
    }
    // the next keystroke, option or document stops this search (pdf.md, Search keeps the
    // window responsive); hits show page by page, at most every 100 ms
    const controller = new AbortController();
    let shown = 0;
    let lastShown = 0;
    const show = (found: readonly SearchHit[]) => {
      if (!shown && found[0]) viewStore.getState().goToPage(found[0].pageIndex);
      // the first hits start at the first; later pages keep the one the user moved to
      const current = shown ? annotationStore.getState().findCurrent : 0;
      st.setFindHits(found.slice(), found.length ? Math.max(0, current) : -1);
      shown = found.length;
      lastShown = performance.now();
    };
    const timer = setTimeout(() => {
      // the last query's hits go; the count stays empty until this search finds one or ends
      st.setFindHits([], -1);
      void searchDocument(doc, text, options, {
        signal: controller.signal,
        page: (index) => searchPageHits(doc, index, text, options),
        onHits: (found) => {
          if (!shown || performance.now() - lastShown >= 100) show(found);
        },
      })
        .then((found) => {
          if (found && !controller.signal.aborted && (found.length !== shown || !found.length))
            show(found);
        })
        .catch((error: unknown) => {
          // the document was replaced or closed under the search: the next one starts over
          if (!doc.isDisposed) console.error('search failed', error);
        })
        .finally(() => {
          if (!controller.signal.aborted) ended = search;
        });
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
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
      {@attach (input) => {
        input.focus();
        // the page takes the keys of the closed bar, so the arrows scroll on from the match
        return () =>
          void tick().then(() => {
            const page = input.ownerDocument;
            if (page.activeElement === page.body)
              page
                .querySelector<HTMLElement>('[data-testid="page-stage"]')
                ?.focus({ preventScroll: true });
          });
      }}
      data-testid="find-input"
      data-command="find.query"
      class="find-input"
      placeholder={t('find.placeholder')}
      aria-label={t('find.placeholder')}
      value={query}
      oninput={(e) => annotationStore.getState().setFindQuery(e.currentTarget.value)}
      onkeydown={(e) => {
        if (isComposing(e)) return;
        if (e.key === 'Enter') step(e.shiftKey ? -1 : 1);
        if (e.key === 'Escape') annotationStore.getState().setFindOpen(false);
      }}
    />
    <span class="find-count" aria-hidden="true" data-testid="find-count">{count}</span>
    <!-- said once: the shown count grows ten times a second while a long PDF is searched -->
    <span class="said" role="status">{searching ? '' : count}</span>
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

  .said {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
