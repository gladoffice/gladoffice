// SPDX-License-Identifier: Apache-2.0
import {
  readHeadingLines,
  type HeadingLine,
  type HeadingPage,
} from '@/engine/pdfium/heading-lines';
import type { PdfDocument } from '@/engine/pdfium/document';
import { yieldToMain } from '@gladoffice/platform/yield-to-main';

export interface HeadingNode {
  title: string;
  pageIndex: number;
  fraction: number;
  children: HeadingNode[];
}
const MAX_PAGES = 200,
  MAX_CHARACTERS = 1000000,
  MAX_LINES = 10000,
  MAX_HEADINGS = 500;
const titleLike = (text: string) => {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const digits = text.match(/\p{N}/gu)?.length ?? 0;
  const words = text.split(/\s+/);
  return (
    text.length <= 120 &&
    letters >= 2 &&
    digits <= letters &&
    !/[.!?,;:。！？；，：]$/.test(text) &&
    !(
      words.length >= 4 &&
      words.filter((word) => [...word].length === 1).length >= words.length * 0.8
    )
  );
};

/** Larger-than-body size tiers are conservative navigation suggestions, never bookmarks. */
export function outlineFromLines(input: readonly HeadingLine[]): HeadingNode[] {
  const lines = input
    .filter((line) => Number.isFinite(line.size) && line.size > 0 && line.text.trim())
    .slice(0, MAX_LINES);
  const sizes = new Map<number, number>();
  for (const line of lines)
    sizes.set(line.size, (sizes.get(line.size) ?? 0) + line.text.replace(/\s/g, '').length);
  const ranked = [...sizes].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  if (!ranked.length) return [];
  const [body, bodyWeight] = ranked[0]!;
  // Near-equal distributions are typically tables, slides or decorative callouts.
  if (ranked[1] && ranked[1][1] >= bodyWeight * 0.9) return [];
  const candidates: (HeadingLine & { lastY: number })[] = [];
  let headingLines = 0,
    previous = -2;
  lines.forEach((line, index) => {
    if (line.size < Math.max(body + 1, body * 1.12) || !titleLike(line.text)) return;
    headingLines++;
    const last = candidates[candidates.length - 1];
    if (
      last &&
      previous === index - 1 &&
      last.pageIndex === line.pageIndex &&
      last.size === line.size &&
      last.lastY > line.y &&
      last.lastY - line.y <= 1.8 * line.size &&
      Math.abs(last.x - line.x) <= line.size &&
      last.text.length + line.text.length + 1 <= 120
    ) {
      last.text += ` ${line.text}`;
      last.lastY = line.y;
      last.top = Math.min(last.top, line.top);
    } else candidates.push({ ...line, lastY: line.y });
    previous = index;
  });
  if (headingLines > lines.length * 0.4) return [];
  const repeated = new Map<string, Set<number>>();
  const keyFor = (text: string) => text.toLocaleLowerCase('en').replace(/\s+/g, ' ').trim();
  for (const line of candidates) {
    if (line.top > line.pageHeight * 0.12 && line.top < line.pageHeight * 0.88) continue;
    const key = keyFor(line.text);
    const pages = repeated.get(key) ?? new Set<number>();
    pages.add(line.pageIndex);
    repeated.set(key, pages);
  }
  const headings = candidates.filter((line) => {
    const atEdge = line.top <= line.pageHeight * 0.12 || line.top >= line.pageHeight * 0.88;
    return !(atEdge && (repeated.get(keyFor(line.text))?.size ?? 0) >= 2);
  });
  if (headings.length < 2 || headings.length > MAX_HEADINGS) return [];
  const tiers: number[] = [];
  for (const size of [...new Set(headings.map((h) => h.size))].sort((a, b) => b - a)) {
    if (!tiers.length || tiers[tiers.length - 1]! - size > 1) tiers.push(size);
  }
  const result: HeadingNode[] = [],
    stack: { level: number; node: HeadingNode }[] = [];
  for (const heading of headings) {
    const level = Math.min(
      3,
      Math.max(
        0,
        tiers.findIndex((size) => size - heading.size <= 1),
      ),
    );
    const node: HeadingNode = {
      title: heading.text,
      pageIndex: heading.pageIndex,
      fraction: Math.max(0, Math.min(1, heading.top / Math.max(1, heading.pageHeight))),
      children: [],
    };
    while (stack.length && stack[stack.length - 1]!.level >= level) stack.pop();
    (stack[stack.length - 1]?.node.children ?? result).push(node);
    stack.push({ level, node });
  }
  return result;
}

export async function scanHeadingOutline({
  pageCount,
  readPage,
  isCurrent,
  yieldPage = yieldToMain,
}: {
  pageCount: number;
  readPage(page: number, characterLimit: number): HeadingPage;
  isCurrent(): boolean;
  yieldPage?(): Promise<void>;
}): Promise<HeadingNode[] | null> {
  const lines: HeadingLine[] = [];
  let characters = 0;
  for (
    let page = 0;
    page < Math.min(pageCount, MAX_PAGES) &&
    characters < MAX_CHARACTERS &&
    lines.length < MAX_LINES;
    page++
  ) {
    if (!isCurrent()) return null;
    const content = readPage(page, Math.min(20000, MAX_CHARACTERS - characters));
    characters += content.characters;
    lines.push(...content.lines.slice(0, MAX_LINES - lines.length));
    await yieldPage();
    if (!isCurrent()) return null;
  }
  return isCurrent() ? outlineFromLines(lines) : null;
}
export function buildHeadingOutline(
  doc: PdfDocument,
  isCurrent: () => boolean,
): Promise<HeadingNode[] | null> {
  return scanHeadingOutline({
    pageCount: doc.pageCount,
    readPage: (index, limit) => readHeadingLines(doc, index, limit),
    isCurrent: () => !doc.isDisposed && isCurrent(),
  });
}
