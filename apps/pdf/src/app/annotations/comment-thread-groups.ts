// SPDX-License-Identifier: Apache-2.0
/**
 * What a comment thread is, without the editor: the margin (comment-threads.ts) and the
 * command line's hidden-data check (src/headless/hidden-data.ts) group annotations alike.
 */
import { ANNOT, type AnnotationInfo } from '../../engine/pdfium/annots';

export interface CommentThread {
  id: string;
  pageIndex: number;
  root: AnnotationInfo;
  replies: readonly AnnotationInfo[];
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
  // every item of a walked chain shares its root: a long reply chain is walked once
  const roots = new Map<AnnotationInfo, AnnotationInfo>();
  const rootOf = (item: AnnotationInfo): AnnotationInfo => {
    const chain: AnnotationInfo[] = [];
    const onChain = new Map<AnnotationInfo, number>();
    let current = item;
    let root: AnnotationInfo;
    while (true) {
      const known = roots.get(current);
      if (known) {
        root = known;
        break;
      }
      const seen = onChain.get(current);
      if (seen !== undefined) {
        root = chain.slice(seen).reduce((a, b) => (order.get(a)! < order.get(b)! ? a : b));
        break;
      }
      onChain.set(current, chain.length);
      chain.push(current);
      const parent = current.inReplyTo ? named.get(current.inReplyTo) : undefined;
      if (!parent) {
        root = current;
        break;
      }
      current = parent;
    }
    for (const member of chain) roots.set(member, root);
    return root;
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
