// SPDX-License-Identifier: Apache-2.0
import { ANNOT, FLAG_LOCKED, type AnnotationInfo } from '@/engine/pdfium/annots';
import type { DocumentOpGuard } from '@/app/document/runDocumentOp';
import type { DeviceRect } from '@/engine/pdfium/coords';
import type { NoteMarginAnchor, NoteMarginSide } from './note-margin-layout';

/** A persistent PDF identity; never keep a mutable annotation array index here. */
export interface CommentTarget {
  pageIndex: number;
  name: string;
}

export interface CommentThread {
  id: string;
  pageIndex: number;
  root: AnnotationInfo;
  replies: readonly AnnotationInfo[];
}

export type CommentMutation = { documentKey: string; target: CommentTarget } & (
  { kind: 'update' | 'reply'; contents: string } | { kind: 'remove' }
);

export interface CommentMarginLabels {
  marginLabel: string;
  anonymous: string;
  noText: string;
  reply: string;
  replyPlaceholder: string;
  delete: string;
  edit: string;
  contents: string;
  apply: string;
  cancel: string;
  saveFailed: string;
  unnamedThread: string;
}

/** Kept framework-free so the React host and Svelte view share one typed boundary. */
export interface CommentMarginProps {
  documentKey: string;
  lang: string;
  labels: CommentMarginLabels;
  threads: readonly CommentThread[];
  anchors: readonly NoteMarginAnchor[];
  pageWidth: number;
  side: NoteMarginSide;
  selectedName: string | null;
  canEdit: boolean;
  onSelect: (target: CommentTarget) => void;
  onMutate: (request: CommentMutation) => Promise<boolean>;
  /** Explicit undoable promotion before editing an unnamed imported thread. */
  onPrepareTarget?: (request: {
    documentKey: string;
    pageIndex: number;
    index: number;
  }) => Promise<string | null>;
  onHeightChange?: (height: number) => void;
}

/** Group /IRT chains without copying or mutating the annotation records. */
export function buildCommentThreads(
  pageIndex: number,
  annotations: readonly AnnotationInfo[],
): CommentThread[] {
  const items = annotations.filter(
    (a) => ![ANNOT.WIDGET, ANNOT.POPUP, ANNOT.LINK].includes(a.subtype as 20),
  );
  const named = new Map<string, AnnotationInfo>();
  const duplicate = new Set<string>();
  for (const item of items) {
    if (!item.name) continue;
    if (named.has(item.name)) duplicate.add(item.name);
    else named.set(item.name, item);
  }
  for (const name of duplicate) named.delete(name);
  const order = new Map(items.map((a, index) => [a, index]));
  const rootOf = (item: AnnotationInfo): AnnotationInfo => {
    const chain: AnnotationInfo[] = [];
    let current = item;
    while (true) {
      const seen = chain.indexOf(current);
      if (seen !== -1) {
        return chain.slice(seen).reduce((a, b) => (order.get(a)! < order.get(b)! ? a : b));
      }
      chain.push(current);
      const parent = current.inReplyTo ? named.get(current.inReplyTo) : undefined;
      if (!parent) return current;
      current = parent;
    }
  };
  const groups = new Map<AnnotationInfo, AnnotationInfo[]>();
  for (const item of items) {
    const root = rootOf(item);
    if (!groups.has(root)) groups.set(root, []);
    if (item !== root) groups.get(root)!.push(item);
  }
  const reservedIds = new Set([...named.keys()].map((name) => `${pageIndex}:${name}`));
  // The margin holds comments: notes, and markup that carries text or replies. A textless
  // stamp, check/cross mark, drawing or bare highlight is not a comment (legacy parity).
  const isComment = (root: AnnotationInfo, replies: readonly AnnotationInfo[]) =>
    root.subtype === ANNOT.TEXT || !!root.contents.trim() || replies.length > 0;
  return [...groups]
    .filter(([root, replies]) => isComment(root, replies))
    .map(([root, replies]) => {
      let id = `${pageIndex}:${root.name}`;
      if (!root.name || duplicate.has(root.name)) {
        id = `${pageIndex}:@${root.index}`;
        while (reservedIds.has(id)) id += '@';
        reservedIds.add(id);
      }
      return { id, pageIndex, root, replies };
    });
}

/** A selected reply selects its root's card; the sidebar still owns its selection. */
export function isSelectedCommentThread(thread: CommentThread, name: string | null): boolean {
  return !!name && (thread.root.name === name || thread.replies.some((r) => r.name === name));
}

/** Refuse unnamed or ambiguous targets instead of changing a different annotation. */
export function resolveCommentTarget(
  annotations: readonly AnnotationInfo[],
  target: CommentTarget,
): AnnotationInfo | null {
  if (!target.name) return null;
  const matches = annotations.filter((a) => a.name === target.name);
  return matches.length === 1 ? matches[0]! : null;
}

export function canEditComment(annotation: AnnotationInfo, allowUnnamed = false): boolean {
  return (allowUnnamed || !!annotation.name) && !(annotation.flags & (FLAG_LOCKED | 64));
}

/** Reuse PDFium's crop/rotation-aware rectangle projection, not a second transform. */
export function commentThreadAnchors(
  threads: readonly CommentThread[],
  project: (annotation: AnnotationInfo) => DeviceRect,
  side: NoteMarginSide,
): NoteMarginAnchor[] {
  return threads.map((thread) => {
    const rect = project(thread.root);
    return {
      id: thread.id,
      x: side === 'left' ? rect.left : rect.left + rect.width,
      y: rect.top + rect.height / 2,
    };
  });
}

/** Adapter only: all mutation, serialization and undo stay in annotationActions. */
export async function applyCommentMutation(
  request: CommentMutation,
  context: {
    documentKey: string;
    canEdit: boolean;
    guard?: DocumentOpGuard;
    annotations: (pageIndex: number) => readonly AnnotationInfo[];
    actions: {
      update: (
        pageIndex: number,
        index: number,
        patch: { contents: string },
        guard?: DocumentOpGuard,
      ) => Promise<boolean>;
      reply: (
        pageIndex: number,
        index: number,
        contents: string,
        guard?: DocumentOpGuard,
      ) => Promise<boolean>;
      remove: (pageIndex: number, index: number, guard?: DocumentOpGuard) => Promise<boolean>;
    };
  },
): Promise<boolean> {
  if (request.documentKey !== context.documentKey || !context.canEdit) return false;
  const target = resolveCommentTarget(
    context.annotations(request.target.pageIndex),
    request.target,
  );
  if (!target || !canEditComment(target)) return false;
  const { pageIndex } = request.target;
  if (request.kind === 'remove')
    return context.actions.remove(pageIndex, target.index, context.guard);
  if (request.kind === 'reply') {
    const contents = request.contents.trim();
    return contents
      ? context.actions.reply(pageIndex, target.index, contents, context.guard)
      : false;
  }
  return context.actions.update(
    pageIndex,
    target.index,
    { contents: request.contents },
    context.guard,
  );
}
