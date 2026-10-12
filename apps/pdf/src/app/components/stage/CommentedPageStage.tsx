// SPDX-License-Identifier: Apache-2.0
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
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
import { PageStage } from './PageStage';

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
export function CommentedPageStage() {
  const { t, i18n } = useTranslation();
  const doc = useDocumentStore((state) => state.doc);
  const pages = useDocumentStore((state) => state.pages);
  const revisions = useDocumentStore((state) => state.pageRevisions);
  const sourceGeneration = useDocumentStore((state) => state.sourceGeneration);
  const readingKey = useViewStore((state) => state.readingKey);
  const zoom = useViewStore((state) => state.zoom);
  const facing = useViewStore((state) => state.facing);
  const selected = useAnnotationStore((state) => state.selected);
  const documentKey = `${readingKey ?? 'standalone'}:${sourceGeneration}`;
  const [measurements, setMeasurements] = useState<{
    key: string;
    heights: Record<number, number>;
  }>({ key: '', heights: {} });
  const threads = useMemo(
    () =>
      pages.map((page) =>
        doc && !doc.isDisposed
          ? buildCommentThreads(
              page.index,
              pageAnnotations(doc, page.index, revisions[page.index] ?? 0),
            )
          : [],
      ),
    [doc, pages, revisions],
  );
  const canEdit = canAnnotate(doc);
  const language = i18n.language;
  // Stable props: a new margin array relays out every page row.
  const pageMargins = useMemo<Array<PageMarginGeometry | undefined>>(
    () =>
      threads.map((items, index) =>
        items.length
          ? {
              side: facing && index % 2 === 0 ? 'left' : 'right',
              width: NOTE_MARGIN_SLOT,
              height: measurements.key === documentKey ? measurements.heights[index] : undefined,
            }
          : undefined,
      ),
    [threads, facing, measurements, documentKey],
  );
  const pageComments = useMemo<Array<CommentMarginProps | undefined>>(() => {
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
      !!doc &&
      !doc.isDisposed &&
      useDocumentStore.getState().doc === doc &&
      sourceKey() === documentKey;
    const guard = {
      assertCurrent() {
        if (!isCurrent() || !canAnnotate(doc)) throw new DocumentOpCancelled();
      },
    };
    return threads.map((items, pageIndex) => {
      if (!doc || !items.length) return undefined;
      const side = pageMargins[pageIndex]!.side;
      const page = pages[pageIndex]!;
      const width = Math.round(page.width * zoom);
      const loaded = doc.hasLoadedPage(pageIndex);
      let anchors: CommentMarginProps['anchors'];
      try {
        anchors = commentThreadAnchors(
          items,
          (annotation) => rectToDevice(doc, pageIndex, annotation.rect, width / page.width),
          side,
        );
      } finally {
        if (!loaded) doc.releasePage(pageIndex);
      }
      return {
        documentKey,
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
              doc,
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
              documentKey,
              guard,
              annotations: (index) =>
                pageAnnotations(doc, index, useDocumentStore.getState().pageRevisions[index] ?? 0),
              actions: annotationActions,
            });
          } catch {
            return false;
          }
        },
        async onPrepareTarget(request) {
          try {
            guard.assertCurrent();
            if (request.documentKey !== documentKey) return null;
            return await annotationActions.ensureName(request.pageIndex, request.index, guard);
          } catch {
            return null;
          }
        },
        onHeightChange(height) {
          if (sourceKey() !== documentKey) return;
          setMeasurements((prior) =>
            prior.key === documentKey && prior.heights[pageIndex] === height
              ? prior
              : {
                  key: documentKey,
                  heights: {
                    ...(prior.key === documentKey ? prior.heights : {}),
                    [pageIndex]: height,
                  },
                },
          );
        },
      };
    });
  }, [threads, pageMargins, doc, pages, zoom, selected, canEdit, documentKey, t, language]);
  return <PageStage pageMargins={pageMargins} pageComments={pageComments} />;
}
