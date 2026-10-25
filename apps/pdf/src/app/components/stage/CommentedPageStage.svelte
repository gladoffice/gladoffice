<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { lang, t, watch } from '@/web-svelte/reactive';
  import type { PdfDocument } from '@/engine/pdfium/document';
  import { rectToDevice } from '@/engine/pdfium/coords';
  import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
  import { annotationActions, pageAnnotations } from '@/app/annotations/annotationActions';
  import {
    applyCommentMutation,
    buildCommentThreads,
    commentThreadAnchors,
    resolveCommentTarget,
    type CommentMarginProps,
  } from '@/app/annotations/comment-threads';
  import { NOTE_MARGIN_SLOT } from '@/app/annotations/note-margin-layout';
  import { DocumentOpCancelled } from '@/app/document/runDocumentOp';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { annotationStore } from '@/app/stores/annotationStore';
  import { type PageMarginGeometry } from '@/app/view/spread';
  import PageStage from './PageStage.svelte';

  function canAnnotate(document: PdfDocument | null): boolean {
    return (
      !!document &&
      !document.isDisposed &&
      (isOwnerUnlocked(document) || readPermissions(document).annotate)
    );
  }

  function sourceKey(): string {
    return `${viewStore.getState().readingKey ?? 'standalone'}:${documentStore.getState().sourceGeneration}`;
  }

  /** Production annotation view; all PDF mutations stay in annotationActions. */
  const documentState = watch(documentStore);
  const view = watch(viewStore);
  const annotation = watch(annotationStore);
  const doc = $derived(documentState.current.doc);
  const pages = $derived(documentState.current.pages);
  const revisions = $derived(documentState.current.pageRevisions);
  const sourceGeneration = $derived(documentState.current.sourceGeneration);
  const readingKey = $derived(view.current.readingKey);
  const zoom = $derived(view.current.zoom);
  const facing = $derived(view.current.facing);
  const selected = $derived(annotation.current.selected);
  const documentKey = $derived(`${readingKey ?? 'standalone'}:${sourceGeneration}`);
  let measurements = $state.raw({ key: '', heights: {} as Record<number, number> });
  const threads = $derived(
    pages.map((page) =>
      doc && !doc.isDisposed
        ? buildCommentThreads(
            page.index,
            pageAnnotations(doc, page.index, revisions[page.index] ?? 0),
          )
        : [],
    ),
  );
  // Each thread root's device rectangle at ANCHOR_SCALE, worked out once per annotation change:
  // zoom, language and selection only rescale it, so they never reload every commented page.
  const ANCHOR_SCALE = 8;
  const anchorRects = $derived(
    threads.map((items, pageIndex) => {
      if (!doc || doc.isDisposed || !items.length) return undefined;
      const document = doc;
      const loaded = document.hasLoadedPage(pageIndex);
      try {
        return new Map(
          items.map((thread) => [
            thread.root,
            rectToDevice(document, pageIndex, thread.root.rect, ANCHOR_SCALE),
          ]),
        );
      } finally {
        if (!loaded) document.releasePage(pageIndex);
      }
    }),
  );
  const canEdit = $derived(canAnnotate(doc));
  const language = $derived(lang());
  // Stable props: a new margin array relays out every page row.
  const pageMargins = $derived<Array<PageMarginGeometry | undefined>>(
    threads.map((items, index) =>
      items.length
        ? {
            side: facing && index % 2 === 0 ? 'left' : 'right',
            width: NOTE_MARGIN_SLOT,
            height: measurements.key === documentKey ? measurements.heights[index] : undefined,
          }
        : undefined,
    ),
  );
  const pageComments = $derived.by((): Array<CommentMarginProps | undefined> => {
    const document = doc;
    const key = documentKey;
    const labels = {
      marginLabel: t('comments.marginLabel'),
      anonymous: t('comments.anonymous'),
      noText: t('comments.noText'),
      reply: t('comments.reply'),
      replyPlaceholder: t('comments.replyPlaceholder'),
      delete: t('comments.delete'),
      edit: t('comments.edit'),
      contents: t('comments.contents'),
      apply: t('common.apply'),
      cancel: t('common.cancel'),
      saveFailed: t('comments.saveFailed'),
      unnamedThread: t('comments.unnamedThread'),
    };
    const isCurrent = () =>
      !!document &&
      !document.isDisposed &&
      documentStore.getState().doc === document &&
      sourceKey() === key;
    const guard = {
      assertCurrent() {
        if (!isCurrent() || !canAnnotate(document)) throw new DocumentOpCancelled();
      },
    };
    return threads.map((items, pageIndex) => {
      if (!document || !items.length) return undefined;
      const side = pageMargins[pageIndex]!.side;
      const page = pages[pageIndex]!;
      const width = Math.round(page.width * zoom);
      const rects = anchorRects[pageIndex]!;
      const ratio = width / page.width / ANCHOR_SCALE;
      const anchors = commentThreadAnchors(
        items,
        (annotation) => {
          const r = rects.get(annotation)!;
          const left = Math.round(r.left * ratio);
          const top = Math.round(r.top * ratio);
          return {
            left,
            top,
            width: Math.round((r.left + r.width) * ratio) - left,
            height: Math.round((r.top + r.height) * ratio) - top,
          };
        },
        side,
      );
      return {
        documentKey: key,
        lang: language,
        labels,
        threads: items,
        anchors,
        pageWidth: width,
        side,
        selectedName: selected?.pageIndex === pageIndex ? selected.name : null,
        canEdit,
        onSelect(target) {
          if (!isCurrent()) return;
          const found = resolveCommentTarget(
            pageAnnotations(
              document,
              target.pageIndex,
              documentStore.getState().pageRevisions[target.pageIndex] ?? 0,
            ),
            target,
          );
          if (found) annotationStore.getState().select({ ...target, index: found.index });
        },
        async onMutate(request) {
          try {
            guard.assertCurrent();
            return await applyCommentMutation(request, {
              documentKey: key,
              guard,
              annotations: (index) =>
                pageAnnotations(
                  document,
                  index,
                  documentStore.getState().pageRevisions[index] ?? 0,
                ),
              actions: annotationActions,
            });
          } catch {
            return false;
          }
        },
        async onPrepareTarget(request) {
          try {
            guard.assertCurrent();
            if (request.documentKey !== key) return null;
            return await annotationActions.ensureName(request.pageIndex, request.index, guard);
          } catch {
            return null;
          }
        },
        onHeightChange(height) {
          if (sourceKey() !== key) return;
          if (measurements.key === key && measurements.heights[pageIndex] === height) return;
          measurements = {
            key,
            heights: {
              ...(measurements.key === key ? measurements.heights : {}),
              [pageIndex]: height,
            },
          };
        },
      };
    });
  });
</script>

<PageStage {pageMargins} {pageComments} />
