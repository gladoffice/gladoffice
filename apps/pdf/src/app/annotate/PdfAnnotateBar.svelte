<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import type { AnnotateHost } from '@gladoffice/annotate/host';
  import { annotate } from '@gladoffice/annotate/state';
  import { lazyPart } from '@gladoffice/ui/svelte/lazy-part';
  import { showToast } from '@gladoffice/ui/toast-bus';
  import { lang } from '@/app/i18n.svelte';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { annotatedPdfPage, indexOfPage, pageIdOf, toPage } from './page';

  /** The shared bar with a PDF page as its host (docs/spec/ai.md, PDF editor). */
  let { t, send }: Pick<AnnotateHost, 't' | 'send'> = $props();
  const narrow = new MediaQuery('(max-width: 639px)');
  const bar = lazyPart(() => import('@gladoffice/annotate/AnnotateBar.svelte'));

  /** the marked page wherever the view is scrolled to, else the page in view */
  const pageIndex = $derived.by(() => {
    const { pages } = documentStore.current;
    const marked = annotate.set && !annotate.faded ? indexOfPage(annotate.set.pageId) : -1;
    return marked < 0 ? Math.min(viewStore.current.currentPage, pages.length - 1) : marked;
  });
  const pageId = $derived.by(() => {
    // another page may stand at the same index now
    void documentStore.current;
    return pageIndex < 0 ? '' : pageIdOf(pageIndex);
  });

  const host: AnnotateHost = {
    t: (source, params) => t(source, params),
    get lang() {
      return lang();
    },
    get page() {
      return { id: pageId };
    },
    keyboardPoint() {
      const { doc, pages } = documentStore.getState();
      const { width, height } = pages[pageIndex]!;
      return toPage(doc!, pageIndex, { x: width / 2, y: height / 2 });
    },
    async content(set) {
      const found = await annotatedPdfPage(set);
      if (!found) return null;
      const { page, words, canvas, shown, width, isCurrent } = found;
      const { pageNumber } = page.id;
      return {
        page,
        words,
        pageIndex: pageNumber,
        number: pageNumber,
        isCurrent,
        pictures: async () =>
          (await import('@gladoffice/annotate/draw')).markedPictures(canvas, shown, width),
      };
    },
    get send() {
      return send;
    },
    toast: (message) => showToast(message, 'info'),
    failed: (message, error) => showToast(message, 'error', error),
  };
  const Bar = $derived(bar.need());
</script>

<div class="annotate-bar-slot">
  {#if Bar}<Bar {host} side={!narrow.current} />{/if}
</div>

<style>
  /* the bar's colours are the artboard's names for the suite's tokens */
  .annotate-bar-slot {
    --font-sans: var(--font-ui);
    --color-surface: var(--surface);
    --color-ink-100: var(--border);
    --color-ink-200: var(--border-strong);
    --color-ink-500: var(--text-muted);
    --color-ink-700: var(--text);
    --color-ink-800: var(--text);
    --color-ink-900: var(--text-primary);
    --color-brand-50: var(--accent-soft);
    --color-brand-400: var(--accent);
    --color-brand-600: var(--accent);
    --color-brand-700: var(--accent-dark);
    --color-on-brand: var(--pdf-on-accent);

    display: contents;
  }

  .annotate-bar-slot :global(button:not(:disabled)) {
    cursor: pointer;
  }
</style>
