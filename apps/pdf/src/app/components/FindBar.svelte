<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, ChevronUp, X } from 'lucide';
  import { searchDocument } from '@/engine/pdfium/textsel';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useAnnotationStore } from '@/app/stores/annotationStore';
  import { useViewStore } from '@/app/stores/viewStore';
  import Icon from '@/web-svelte/Icon.svelte';
  import { t, watch } from '@/web-svelte/reactive';

  const annotation = watch(useAnnotationStore);
  const document = watch(useDocumentStore);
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
    const st = useAnnotationStore.getState();
    const doc = useDocumentStore.getState().doc;
    if (!doc || !text.trim()) {
      st.setFindHits([], -1);
      return;
    }
    const timer = setTimeout(() => {
      const found = searchDocument(doc, text, options);
      st.setFindHits(found, found.length ? 0 : -1);
      if (found[0]) useViewStore.getState().goToPage(found[0].pageIndex);
    }, 150);
    return () => clearTimeout(timer);
  });

  function step(dir: 1 | -1) {
    if (!hits.length) return;
    const next = (current + dir + hits.length) % hits.length;
    useAnnotationStore.getState().setFindCurrent(next);
    useViewStore.getState().goToPage(hits[next]!.pageIndex);
  }
</script>

{#if open}
  <div
    class="flex max-h-[50%] min-w-0 shrink-0 flex-wrap items-center gap-2 overflow-y-auto border-b border-slate-300 bg-slate-50 px-3 py-1 text-[12px] sm:max-h-none sm:shrink sm:flex-nowrap sm:overflow-visible"
    data-testid="find-bar"
  >
    <input
      {@attach (input) => input.focus()}
      data-testid="find-input"
      class="h-6 min-w-0 w-full flex-[1_1_100%] rounded border border-slate-300 bg-white px-2 outline-none focus:border-blue-500 sm:w-56 sm:flex-initial"
      placeholder={t('find.placeholder')}
      value={query}
      oninput={(e) => useAnnotationStore.getState().setFindQuery(e.currentTarget.value)}
      onkeydown={(e) => {
        if (e.key === 'Enter') step(e.shiftKey ? -1 : 1);
        if (e.key === 'Escape') useAnnotationStore.getState().setFindOpen(false);
      }}
    />
    <span
      class="w-20 max-w-full break-words text-slate-600 sm:max-w-none sm:break-normal"
      data-testid="find-count"
      >{hits.length
        ? t('find.count', { current: current + 1, total: hits.length })
        : query
          ? t('find.none')
          : ''}</span
    >
    <button
      type="button"
      aria-label={t('find.prev')}
      onclick={() => step(-1)}
      class="rounded p-0.5 hover:bg-slate-200"><Icon icon={ChevronUp} size={14} /></button
    >
    <button
      type="button"
      aria-label={t('find.next')}
      onclick={() => step(1)}
      class="rounded p-0.5 hover:bg-slate-200"
      data-testid="find-next"><Icon icon={ChevronDown} size={14} /></button
    >
    <label class="flex min-w-0 max-w-full items-center gap-1 text-slate-600 sm:max-w-none">
      <input
        type="checkbox"
        class="shrink-0 sm:shrink"
        checked={matchCase}
        onchange={(e) =>
          useAnnotationStore.getState().setFindOptions({ matchCase: e.currentTarget.checked })}
      />
      <span class="min-w-0 break-words sm:break-normal">{t('find.matchCase')}</span>
    </label>
    <label class="flex min-w-0 max-w-full items-center gap-1 text-slate-600 sm:max-w-none">
      <input
        type="checkbox"
        class="shrink-0 sm:shrink"
        checked={wholeWord}
        onchange={(e) =>
          useAnnotationStore.getState().setFindOptions({ wholeWord: e.currentTarget.checked })}
      />
      <span class="min-w-0 break-words sm:break-normal">{t('find.wholeWord')}</span>
    </label>
    <span class="flex-1"></span>
    <button
      type="button"
      aria-label={t('common.close')}
      onclick={() => useAnnotationStore.getState().setFindOpen(false)}
      class="rounded p-0.5 hover:bg-slate-200"><Icon icon={X} size={14} /></button
    >
  </div>
{/if}
