// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { readAnnotations } from '@/engine/pdfium/annots';
import { rectToDevice } from '@/engine/pdfium/coords';
import { annotationActions, pageAnnotations } from '@/app/annotations/annotationActions';
import {
  applyCommentMutation,
  buildCommentThreads,
  commentThreadAnchors,
  type CommentMutation,
} from '@/app/annotations/comment-threads';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { undoDocumentOp, redoDocumentOp } from '@/app/document/runDocumentOp';
import { pageActions } from '@/app/document/pageActions';

afterEach(() => {
  useDocumentStore.getState().close();
  useAnnotationStore.getState().select(null);
});
const current = () => {
  const state = useDocumentStore.getState();
  return pageAnnotations(state.doc!, 0, state.pageRevisions[0]!);
};
const mutate = (request: CommentMutation) =>
  applyCommentMutation(request, {
    documentKey: 'fixture',
    canEdit: true,
    annotations: current,
    actions: annotationActions,
  });
const target = (name: string) => ({ pageIndex: 0, name });

async function openNotes() {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'notes.pdf', bytes: await makeFixture('blank') });
  await annotationActions.create(0, {
    subtype: 1,
    name: 'prior',
    contents: 'Prior note',
    rect: { left: 50, bottom: 600, right: 70, top: 620 },
  });
  await annotationActions.create(0, {
    subtype: 1,
    name: 'thread',
    contents: 'Original',
    rect: { left: 250, bottom: 620, right: 270, top: 640 },
  });
}

describe('PDF comment margin persistence through existing annotation actions', () => {
  it('shares saved root and reply records with the sidebar, including index shifts and delete undo', async () => {
    await openNotes();
    const initialTarget = target('thread');
    expect(current().find((a) => a.name === 'thread')!.index).toBe(1);
    expect(await mutate({ documentKey: 'fixture', kind: 'remove', target: target('prior') })).toBe(
      true,
    );
    expect(current().find((a) => a.name === 'thread')!.index).toBe(0);
    const historyBefore = useHistoryStore.getState().past.length;
    expect(
      await mutate({
        documentKey: 'fixture',
        kind: 'update',
        target: initialTarget,
        contents: 'Edited beside the page',
      }),
    ).toBe(true);
    expect(
      await mutate({
        documentKey: 'fixture',
        kind: 'reply',
        target: initialTarget,
        contents: '  Saved reply  ',
      }),
    ).toBe(true);
    expect(useHistoryStore.getState().past.length).toBe(historyBefore + 2);
    const selected = useAnnotationStore.getState().selected;
    const thread = buildCommentThreads(0, current())[0]!;
    expect(thread.root.contents).toBe('Edited beside the page');
    expect(thread.replies[0]!.contents).toBe('Saved reply');
    expect(thread.replies[0]!.inReplyTo).toBe(thread.root.name);
    // The same fresh records feed CommentsPanel; no margin-specific data is saved.
    const saved = await PdfDocument.open(useDocumentStore.getState().doc!.save());
    try {
      expect(readAnnotations(saved, 0).map((a) => [a.name, a.contents, a.inReplyTo])).toEqual(
        current().map((a) => [a.name, a.contents, a.inReplyTo]),
      );
    } finally {
      saved.dispose();
    }
    expect(await mutate({ documentKey: 'fixture', kind: 'remove', target: initialTarget })).toBe(
      true,
    );
    expect(current()).toHaveLength(0);
    expect(await undoDocumentOp()).toBe(true);
    expect(buildCommentThreads(0, current())[0]!.replies[0]!.contents).toBe('Saved reply');
    expect(await redoDocumentOp()).toBe(true);
    expect(current()).toHaveLength(0);
    expect(selected).toBeNull();
  });
  it('deletes only the requested reply and undo restores its persistent parent link', async () => {
    await openNotes();
    await mutate({
      documentKey: 'fixture',
      kind: 'reply',
      target: target('thread'),
      contents: 'First reply',
    });
    await mutate({
      documentKey: 'fixture',
      kind: 'reply',
      target: target('thread'),
      contents: 'Second reply',
    });
    const first = current().find((a) => a.contents === 'First reply')!;
    expect(
      await mutate({ documentKey: 'fixture', kind: 'remove', target: target(first.name) }),
    ).toBe(true);
    expect(current().some((a) => a.contents === 'First reply')).toBe(false);
    expect(current().some((a) => a.contents === 'Second reply')).toBe(true);
    await undoDocumentOp();
    expect(current().find((a) => a.name === first.name)).toMatchObject({
      contents: 'First reply',
      inReplyTo: 'thread',
    });
  });
  it('projects real saved rotated annotation rectangles at both zoom levels and spread sides', async () => {
    await openNotes();
    await pageActions.rotate([0], 1);
    const doc = useDocumentStore.getState().doc!;
    const threads = buildCommentThreads(0, current());
    for (const scale of [0.65, 1.5])
      for (const side of ['left', 'right'] as const) {
        const anchors = commentThreadAnchors(
          threads,
          (annotation) => rectToDevice(doc, 0, annotation.rect, scale),
          side,
        );
        const r = rectToDevice(doc, 0, threads[1]!.root.rect, scale);
        expect(anchors[1]).toEqual({
          id: '0:thread',
          x: side === 'left' ? r.left : r.left + r.width,
          y: r.top + r.height / 2,
        });
        expect(anchors[1]!.x).toBeGreaterThan(0);
        expect(anchors[1]!.y).toBeGreaterThan(0);
      }
  });
  it('rejects stale document, changed permission and missing annotation before dispatch', async () => {
    await openNotes();
    const actions = {
      update: vi.fn(async () => true),
      reply: vi.fn(async () => true),
      remove: vi.fn(async () => true),
    };
    const request: CommentMutation = {
      documentKey: 'fixture',
      kind: 'reply',
      target: target('thread'),
      contents: 'Do not save',
    };
    expect(
      await applyCommentMutation(request, {
        documentKey: 'other',
        canEdit: true,
        annotations: current,
        actions,
      }),
    ).toBe(false);
    expect(
      await applyCommentMutation(request, {
        documentKey: 'fixture',
        canEdit: false,
        annotations: current,
        actions,
      }),
    ).toBe(false);
    expect(
      await applyCommentMutation(request, {
        documentKey: 'fixture',
        canEdit: true,
        annotations: () => [],
        actions,
      }),
    ).toBe(false);
    expect(
      await applyCommentMutation(request, {
        documentKey: 'fixture',
        canEdit: true,
        annotations: () => current().map((a) => ({ ...a, flags: a.flags | 128 })),
        actions,
      }),
    ).toBe(false);
    expect(actions.reply).not.toHaveBeenCalled();
  });
});

describe('PDF imported thread preparation through annotationActions', () => {
  it('prepares persistent names in one undo step and leaves already named targets unchanged', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    const { createAnnotation } = await import('@/engine/pdfium/annots');
    createAnnotation(doc, 0, {
      subtype: 1,
      name: '',
      contents: 'Imported',
      rect: { left: 20, bottom: 600, right: 40, top: 620 },
    });
    const bytes = doc.save();
    doc.dispose();
    await useDocumentStore.getState().openBytes({ name: 'imported.pdf', bytes });
    const name = await annotationActions.ensureName(0, 0);
    expect(name).toBeTruthy();
    expect(current()[0]!.name).toBe(name);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(await annotationActions.ensureName(0, 0)).toBe(name);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(await undoDocumentOp()).toBe(true);
    expect(current()[0]!.name).toBe('');
    expect(await redoDocumentOp()).toBe(true);
    expect(current()[0]!.name).toBe(name);
  });
  it('passes an annotation creation guard through the asynchronous pipeline', async () => {
    await useDocumentStore
      .getState()
      .openBytes({ name: 'blank.pdf', bytes: await makeFixture('blank') });
    const { DocumentOpCancelled } = await import('@/app/document/runDocumentOp');
    let checks = 0;
    const ok = await annotationActions.create(
      0,
      {
        subtype: 1,
        contents: 'Should not commit',
        rect: { left: 20, bottom: 600, right: 40, top: 620 },
      },
      true,
      {
        assertCurrent() {
          checks++;
          if (checks > 1) throw new DocumentOpCancelled();
        },
      },
    );
    expect(ok).toBe(false);
    expect(checks).toBeGreaterThan(1);
    expect(current()).toHaveLength(0);
    expect(useHistoryStore.getState().past).toHaveLength(0);
  });
});

describe('PDF margin mutation-time permissions', () => {
  it('forwards the current guard for update, reply and removal without committing revoked permission', async () => {
    await openNotes();
    const { DocumentOpCancelled } = await import('@/app/document/runDocumentOp');
    const before = current().map((annotation) => [annotation.name, annotation.contents]);
    const history = useHistoryStore.getState().past.length;
    for (const kind of ['update', 'reply', 'remove'] as const) {
      let checks = 0;
      const guard = {
        assertCurrent() {
          checks++;
          if (checks > 1) throw new DocumentOpCancelled();
        },
      };
      const request: CommentMutation =
        kind === 'remove'
          ? { documentKey: 'fixture', kind, target: target('thread') }
          : { documentKey: 'fixture', kind, target: target('thread'), contents: 'Denied' };
      expect(
        await applyCommentMutation(request, {
          documentKey: 'fixture',
          canEdit: true,
          annotations: current,
          actions: annotationActions,
          guard,
        }),
      ).toBe(false);
      expect(checks).toBeGreaterThan(1);
    }
    expect(current().map((annotation) => [annotation.name, annotation.contents])).toEqual(before);
    expect(useHistoryStore.getState().past).toHaveLength(history);
  });
});
