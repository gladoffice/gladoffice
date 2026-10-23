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
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useViewStore } from '@/app/stores/viewStore';
  import { useAnnotationStore } from '@/app/stores/annotationStore';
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
    return `${useViewStore.getState().readingKey ?? 'standalone'}:${useDocumentStore.getState().sourceGeneration}`;
  }

  /** Production annotation view; all PDF mutations stay in annotationActions. */
  const documentState = watch(useDocumentStore);
  const view = watch(useViewStore);
  const annotation = watch(useAnnotationStore);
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
      useDocumentStore.getState().doc === document &&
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
      const loaded = document.hasLoadedPage(pageIndex);
      let anchors: CommentMarginProps['anchors'];
      try {
        anchors = commentThreadAnchors(
          items,
          (annotation) => rectToDevice(document, pageIndex, annotation.rect, width / page.width),
          side,
        );
      } finally {
        if (!loaded) document.releasePage(pageIndex);
      }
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
              useDocumentStore.getState().pageRevisions[target.pageIndex] ?? 0,
            ),
            target,
          );
          if (found) useAnnotationStore.getState().select({ ...target, index: found.index });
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
                  useDocumentStore.getState().pageRevisions[index] ?? 0,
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
