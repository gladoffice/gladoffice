// SPDX-License-Identifier: Apache-2.0
/**
 * The Add files dialog's list, without the DOM (docs/spec/editors.md, PDF ribbon and
 * adding pages): which files it takes, their order and page ranges, blank pages, the
 * per-kind options and where inserted pages go.
 */
import { parsePageRanges } from '@/engine/pdfium/pages';
import { DECODED_PICTURE_EXTENSIONS } from '@/engine/convert/pictures';

export type SourceKind = 'pdf' | 'image' | 'word' | 'excel' | 'powerpoint' | 'html' | 'markdown';

/** Extensions per kind, in the order the empty state lists the kinds. */
export const SOURCE_EXTENSIONS: Record<SourceKind, readonly string[]> = {
  pdf: ['pdf'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', ...DECODED_PICTURE_EXTENSIONS],
  word: ['docx', 'docm', 'doc', 'odt', 'rtf'],
  excel: ['xlsx', 'xlsm', 'xls', 'ods', 'csv'],
  powerpoint: ['pptx', 'pptm', 'ppsx', 'ppt', 'odp'],
  html: ['html', 'htm'],
  markdown: ['md', 'markdown'],
};
export const SOURCE_KINDS = Object.keys(SOURCE_EXTENSIONS) as SourceKind[];
/** What the file picker offers: every supported extension. */
export const ALL_EXTENSIONS = SOURCE_KINDS.flatMap((kind) => SOURCE_EXTENSIONS[kind]);
/** Kinds the shell lays out in another editor first (EditorContext.convertToPdf). */
export const OFFICE_KINDS: readonly SourceKind[] = ['word', 'excel', 'powerpoint'];

export function sourceKind(name: string): SourceKind | null {
  const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase();
  if (!ext) return null;
  return SOURCE_KINDS.find((kind) => SOURCE_EXTENSIONS[kind].includes(ext)) ?? null;
}

export type BlankSize = 'current' | 'a4' | 'letter';

export interface FileEntry {
  id: string;
  type: 'file';
  kind: SourceKind;
  name: string;
  bytes: Uint8Array;
  /** Known for PDFs (once read) and pictures; null until a converted file is made. */
  pageCount: number | null;
  /** "1-3, 5"; empty is every page. */
  range: string;
  /** The open document (Create mode's first entry). */
  current?: boolean;
  /** An encrypted PDF's password, typed in its row. */
  password?: string;
  /** The PDF needs a password that has not been given (or was wrong). */
  locked?: boolean;
}

export interface BlankEntry {
  id: string;
  type: 'blank';
  count: number;
  size: BlankSize;
}

export type Entry = FileEntry | BlankEntry;

export interface AddFilesOptions {
  /** Pictures: one page the size of the picture, or the picture fitted on A4 or Letter. */
  imagePage: 'fit' | 'a4' | 'letter';
  /** Pictures on A4 or Letter: the page margin in millimetres. */
  imageMargin: number;
  /** HTML and Markdown: the paper they are laid out on. */
  paper: 'a4' | 'letter';
}

export const DEFAULT_OPTIONS: AddFilesOptions = { imagePage: 'fit', imageMargin: 10, paper: 'a4' };

export type InsertPosition =
  | { at: 'start' | 'end' }
  /** `page` is one-based, as the dialog shows it. */
  | { at: 'before' | 'after'; page: number };

let counter = 0;
const nextId = () => `entry-${++counter}`;

/** Add files at the end of the list; the ones of no supported kind come back by name. */
export function addFiles(
  entries: readonly Entry[],
  files: readonly { name: string; bytes: Uint8Array }[],
): { entries: Entry[]; skipped: string[] } {
  const added: Entry[] = [];
  const skipped: string[] = [];
  for (const file of files) {
    const kind = sourceKind(file.name);
    if (!kind) {
      skipped.push(file.name);
      continue;
    }
    added.push({
      id: nextId(),
      type: 'file',
      kind,
      name: file.name,
      bytes: file.bytes,
      pageCount: kind === 'image' ? 1 : null,
      range: '',
    });
  }
  return { entries: [...entries, ...added], skipped };
}

export function addBlank(entries: readonly Entry[], count = 1, size: BlankSize = 'a4'): Entry[] {
  return [...entries, { id: nextId(), type: 'blank', count: clampCount(count), size }];
}

export function clampCount(count: number): number {
  return Math.max(1, Math.min(500, Math.round(Number.isFinite(count) ? count : 1)));
}

/** Move the entry at `from` so it ends up at index `to`. */
export function moveEntry(entries: readonly Entry[], from: number, to: number): Entry[] {
  const list = [...entries];
  if (from < 0 || from >= list.length) return list;
  const [entry] = list.splice(from, 1);
  list.splice(Math.max(0, Math.min(list.length, to)), 0, entry!);
  return list;
}

export function removeEntry(entries: readonly Entry[], id: string): Entry[] {
  return entries.filter((entry) => entry.id !== id);
}

export function updateEntry<T extends Entry>(
  entries: readonly Entry[],
  id: string,
  patch: Partial<Omit<T, 'id' | 'type'>>,
): Entry[] {
  return entries.map((entry) => (entry.id === id ? ({ ...entry, ...patch } as Entry) : entry));
}

/** Whether a kind can have several pages, so its row takes a page range. */
export function hasRange(entry: Entry): entry is FileEntry {
  return entry.type === 'file' && entry.kind !== 'image';
}

/** Why an entry's range cannot be used, or null. */
export function rangeError(entry: Entry): 'invalid' | 'outside' | null {
  if (!hasRange(entry) || !entry.range.trim()) return null;
  if (!parsePageRanges(entry.range, Number.MAX_SAFE_INTEGER)) return 'invalid';
  if (entry.pageCount !== null && !parsePageRanges(entry.range, entry.pageCount)) return 'outside';
  return null;
}

/** The zero-based pages an entry contributes, of `pageCount`; undefined = all of them. */
export function pageIndices(entry: FileEntry, pageCount: number): number[] | undefined {
  if (!entry.range.trim()) return undefined;
  const indices = parsePageRanges(entry.range, pageCount);
  if (!indices) throw new RangeError(entry.name);
  return indices;
}

/** Pages the list makes, or null when a file still has to be converted to know. */
export function totalPages(entries: readonly Entry[]): number | null {
  let total = 0;
  for (const entry of entries) {
    if (entry.type === 'blank') total += entry.count;
    else if (entry.pageCount === null) return null;
    else if (!entry.range.trim()) total += entry.pageCount;
    else total += parsePageRanges(entry.range, entry.pageCount)?.length ?? 0;
  }
  return total;
}

export function kindsIn(entries: readonly Entry[]): Set<SourceKind> {
  return new Set(entries.flatMap((entry) => (entry.type === 'file' ? [entry.kind] : [])));
}

export function canSubmit(entries: readonly Entry[]): boolean {
  return (
    entries.length > 0 &&
    entries.every((entry) => rangeError(entry) === null && !(entry.type === 'file' && entry.locked))
  );
}

/** The zero-based index the first inserted page takes in a document of `pageCount` pages. */
export function insertIndex(position: InsertPosition, pageCount: number): number {
  if (!('page' in position)) return position.at === 'start' ? 0 : pageCount;
  const page = Math.max(1, Math.min(pageCount, Math.round(position.page) || 1));
  return position.at === 'before' ? page - 1 : page;
}

/** The position a zero-based gap between thumbnails stands for (a "+" or a drop). */
export function positionAtGap(gap: number, pageCount: number): InsertPosition {
  if (gap <= 0) return { at: 'start' };
  if (gap >= pageCount) return { at: 'end' };
  return { at: 'after', page: gap };
}
