// SPDX-License-Identifier: Apache-2.0
/** Fixed chrome sizing in CSS pixels, independent of PDF scale. */
export const NOTE_MARGIN_WIDTH = 280;
export const NOTE_MARGIN_GUTTER = 24;
export const NOTE_MARGIN_SLOT = NOTE_MARGIN_WIDTH + NOTE_MARGIN_GUTTER;
export const NOTE_MARGIN_CARD_GAP = 12;
export const NOTE_MARGIN_HEADER_ANCHOR = 20;
export type NoteMarginSide = 'left' | 'right';
export interface NoteMarginAnchor {
  id: string;
  x: number;
  y: number;
}
export interface NoteMarginCard {
  id: string;
  top: number;
  height: number;
  anchor: { x: number; y: number };
}

const finite = (value: number | undefined, fallback: number) =>
  value !== undefined && Number.isFinite(value) ? value : fallback;

/** Pack around the active editor; never push its measured offset away from its pin. */
export function layoutNoteMargin(
  anchors: readonly NoteMarginAnchor[],
  heights: Readonly<Record<string, number>>,
  options: { activeId?: string | null; activeOffset?: number; gap?: number } = {},
): { cards: NoteMarginCard[]; height: number } {
  const gap = Math.max(0, finite(options.gap, NOTE_MARGIN_CARD_GAP));
  const cards = anchors.map((anchor) => ({
    id: anchor.id,
    anchor: { x: finite(anchor.x, 0), y: finite(anchor.y, 0) },
    top: Math.max(0, finite(anchor.y, 0) - NOTE_MARGIN_HEADER_ANCHOR),
    height: Math.max(1, finite(heights[anchor.id], 120)),
  }));
  const placed: NoteMarginCard[] = [];
  const active = cards.find((card) => card.id === options.activeId);
  if (active) {
    active.top = Math.max(
      0,
      active.anchor.y + finite(options.activeOffset, -NOTE_MARGIN_HEADER_ANCHOR),
    );
    placed.push(active);
  }
  for (const card of [...cards].sort((a, b) => a.anchor.y - b.anchor.y)) {
    if (card === active) continue;
    const desired = card.top;
    const candidates = [
      desired,
      0,
      ...placed.flatMap((other) => [other.top - gap - card.height, other.top + other.height + gap]),
    ];
    const available = candidates.filter(
      (top) =>
        top >= 0 &&
        placed.every(
          (other) => top + card.height + gap <= other.top || top >= other.top + other.height + gap,
        ),
    );
    available.sort((a, b) => Math.abs(a - desired) - Math.abs(b - desired) || a - b);
    card.top =
      available[0] ?? Math.max(0, ...placed.map((other) => other.top + other.height + gap));
    placed.push(card);
  }
  return { cards, height: Math.max(0, ...cards.map((card) => card.top + card.height)) };
}

/** All endpoints use page-local CSS pixels, even for a left-facing margin. */
export function noteMarginLeader(
  card: NoteMarginCard,
  pageWidth: number,
  side: NoteMarginSide,
): Array<{ x: number; y: number }> {
  const edge = side === 'left' ? 0 : finite(pageWidth, 0);
  const direction = side === 'left' ? -1 : 1;
  const endX = edge + direction * NOTE_MARGIN_GUTTER;
  const endY = card.top + Math.min(NOTE_MARGIN_HEADER_ANCHOR, card.height / 2);
  return [
    card.anchor,
    { x: edge + (direction * NOTE_MARGIN_GUTTER) / 2, y: card.anchor.y },
    { x: endX, y: endY },
  ];
}
