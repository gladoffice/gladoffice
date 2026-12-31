// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { buildCommentThreads, resolveCommentTarget } from '@/app/annotations/comment-threads';
import {
  layoutNoteMargin,
  noteMarginLeader,
  NOTE_MARGIN_SLOT,
} from '@/app/annotations/note-margin-layout';
import { ANNOT, type AnnotationInfo } from '@/engine/pdfium/annots';

export function note(
  index: number,
  name: string,
  patch: Partial<AnnotationInfo> = {},
): AnnotationInfo {
  return {
    index,
    object: 0,
    name,
    subtype: ANNOT.TEXT,
    rect: { left: 10, bottom: 10, right: 30, top: 30 },
    contents: name,
    author: 'Reviewer',
    subject: '',
    modified: '',
    created: '',
    color: null,
    interiorColor: null,
    opacity: 1,
    flags: 4,
    strokeWidth: 1,
    hasAppearance: false,
    ...patch,
  };
}

describe('PDF comment threads', () => {
  it('PDF comment threads reuse annotation names and preserve orphaned and nested replies', () => {
    const items = [
      note(0, 'root'),
      note(1, 'reply', { inReplyTo: 'root' }),
      note(2, 'nested', { inReplyTo: 'reply' }),
      note(3, 'orphan', { inReplyTo: 'missing' }),
    ];
    const threads = buildCommentThreads(3, items);
    expect(threads.map((t) => t.root.name)).toEqual(['root', 'orphan']);
    expect(threads[0]!.replies.map((r) => r.name)).toEqual(['reply', 'nested']);
    expect(threads[0]!.id).toBe('3:root');
    expect(threads[0]!.root).toBe(items[0]);
  });
  it('keeps unnamed and cyclic imported comments readable without inventing names', () => {
    const threads = buildCommentThreads(0, [
      note(0, ''),
      note(1, ''),
      note(2, 'a', { inReplyTo: 'b' }),
      note(3, 'b', { inReplyTo: 'a' }),
    ]);
    expect(threads.flatMap((t) => [t.root, ...t.replies])).toHaveLength(4);
    expect(new Set(threads.map((t) => t.id)).size).toBe(threads.length);
    expect(threads.filter((t) => !t.root.name)).toHaveLength(2);
  });
  it('PDF comment margin leaves textless marks and stamps out but keeps notes and markup comments', () => {
    const mark = (index: number, name: string, subtype: AnnotationInfo['subtype']) =>
      note(index, name, { subtype, contents: '' });
    const threads = buildCommentThreads(0, [
      note(0, 'empty-note', { contents: '' }),
      mark(1, 'check', ANNOT.STAMP),
      mark(2, 'drawn', ANNOT.INK),
      mark(3, 'bare-highlight', ANNOT.HIGHLIGHT),
      note(4, 'commented-highlight', { subtype: ANNOT.HIGHLIGHT, contents: 'Why?' }),
      mark(5, 'answered-stamp', ANNOT.STAMP),
      note(6, 'answer', { inReplyTo: 'answered-stamp' }),
    ]);
    expect(threads.map((t) => t.root.name)).toEqual([
      'empty-note',
      'commented-highlight',
      'answered-stamp',
    ]);
    expect(threads[2]!.replies.map((r) => r.name)).toEqual(['answer']);
  });
  it('does not collide unnamed fallback keys with a real annotation name', () => {
    const threads = buildCommentThreads(0, [note(0, ''), note(1, '@0')]);
    expect(new Set(threads.map((thread) => thread.id)).size).toBe(2);
    expect(threads.find((thread) => thread.root.name === '@0')!.id).toBe('0:@0');
  });

  it('resolves a current index by persistent name and rejects ambiguous or missing IDs', () => {
    expect(resolveCommentTarget([note(7, 'root')], { pageIndex: 0, name: 'root' })?.index).toBe(7);
    expect(
      resolveCommentTarget([note(7, 'root'), note(9, 'root')], { pageIndex: 0, name: 'root' }),
    ).toBeNull();
    expect(resolveCommentTarget([note(7, '')], { pageIndex: 0, name: '' })).toBeNull();
    expect(resolveCommentTarget([], { pageIndex: 0, name: 'gone' })).toBeNull();
  });
});

describe('PDF note margin geometry', () => {
  it('aligns cards with page pins and avoids overlap while the active draft stays anchored', () => {
    const anchors = [
      { id: 'a', x: 80, y: 22 },
      { id: 'b', x: 90, y: 45 },
      { id: 'c', x: 100, y: 65 },
    ];
    const result = layoutNoteMargin(
      anchors,
      { a: 110, b: 160, c: 130 },
      { activeId: 'b', activeOffset: -20 },
    );
    expect(result.cards.find((c) => c.id === 'b')!.top).toBe(25);
    const sorted = [...result.cards].sort((a, b) => a.top - b.top);
    for (let i = 1; i < sorted.length; i++)
      expect(sorted[i]!.top).toBeGreaterThanOrEqual(
        sorted[i - 1]!.top + sorted[i - 1]!.height + 12,
      );
    expect(result.height).toBe(Math.max(...result.cards.map((c) => c.top + c.height)));
  });
  it('keeps the editor offset anchored while zoom changes pin coordinates and heights reflow', () => {
    const result = layoutNoteMargin(
      [
        { id: 'a', x: 140, y: 340 },
        { id: 'b', x: 150, y: 345 },
      ],
      { a: 260, b: 180 },
      { activeId: 'b', activeOffset: 36 },
    );
    expect(result.cards.find((c) => c.id === 'b')!.top).toBe(381);
  });
  it('draws leaders in page-local coordinates on both outward spread sides', () => {
    const card = { id: 'a', top: 200, height: 120, anchor: { x: 100, y: 220 } };
    const right = noteMarginLeader(card, 600, 'right');
    const left = noteMarginLeader(card, 600, 'left');
    expect(right[0]).toEqual({ x: 100, y: 220 });
    expect(right.at(-1)).toEqual({ x: 624, y: 220 });
    expect(left.at(-1)).toEqual({ x: -24, y: 220 });
    expect(NOTE_MARGIN_SLOT).toBe(304);
  });
  it('handles empty geometry and non-finite imported anchors without emitting NaN', () => {
    expect(layoutNoteMargin([], {})).toEqual({ cards: [], height: 0 });
    const result = layoutNoteMargin([{ id: 'a', x: NaN, y: Infinity }], { a: NaN });
    expect(Number.isFinite(result.height)).toBe(true);
    expect(Number.isFinite(result.cards[0]!.top)).toBe(true);
  });
});
