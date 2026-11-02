// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
  addBlank,
  addFiles,
  canSubmit,
  insertIndex,
  kindsIn,
  moveEntry,
  pageIndices,
  positionAtGap,
  rangeError,
  removeEntry,
  sourceKind,
  totalPages,
  updateEntry,
  type FileEntry,
} from '@/app/add-files/model';

const file = (name: string) => ({ name, bytes: new Uint8Array([1]) });

describe('PDF add-files model', () => {
  it('PDF add-files model mixes kinds, skips unsupported files and keeps the order', () => {
    const { entries, skipped } = addFiles(
      [],
      [
        file('a.pdf'),
        file('photo.JPG'),
        file('notes.zip'),
        file('report.docx'),
        file('letter.rtf'),
        file('sheet.xlsx'),
        file('deck.pptx'),
        file('page.html'),
        file('README.md'),
        file('noext'),
      ],
    );
    expect(skipped).toEqual(['notes.zip', 'noext']);
    expect(entries.map((entry) => (entry as FileEntry).kind)).toEqual([
      'pdf',
      'image',
      'word',
      'word',
      'excel',
      'powerpoint',
      'html',
      'markdown',
    ]);
    // pictures are one page; others are known once read or converted
    expect(entries.map((entry) => (entry as FileEntry).pageCount)).toEqual([
      null,
      1,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect([...kindsIn(entries)]).toEqual([
      'pdf',
      'image',
      'word',
      'excel',
      'powerpoint',
      'html',
      'markdown',
    ]);
    // more files go after the ones already listed
    const more = addFiles(entries, [file('z.png')]).entries;
    expect((more.at(-1) as FileEntry).name).toBe('z.png');
    expect(new Set(more.map((entry) => entry.id)).size).toBe(more.length);
    expect(sourceKind('x.Markdown')).toBe('markdown');
    expect(sourceKind('x.odp')).toBe('powerpoint');
  });

  it('PDF add-files model reorders, removes and validates page ranges', () => {
    let entries = addFiles([], [file('a.pdf'), file('b.png'), file('c.pdf')]).entries;
    const [a, b, c] = entries;
    entries = moveEntry(entries, 2, 0);
    expect(entries.map((entry) => entry.id)).toEqual([c!.id, a!.id, b!.id]);
    entries = moveEntry(entries, 0, 5);
    expect(entries.map((entry) => entry.id)).toEqual([a!.id, b!.id, c!.id]);
    entries = removeEntry(entries, b!.id);
    expect(entries.map((entry) => entry.id)).toEqual([a!.id, c!.id]);

    entries = updateEntry<FileEntry>(entries, a!.id, { pageCount: 4, range: '1-2, 4' });
    expect(rangeError(entries[0]!)).toBeNull();
    expect(pageIndices(entries[0] as FileEntry, 4)).toEqual([0, 1, 3]);
    entries = updateEntry<FileEntry>(entries, a!.id, { range: '3-9' });
    expect(rangeError(entries[0]!)).toBe('outside');
    expect(canSubmit(entries)).toBe(false);
    entries = updateEntry<FileEntry>(entries, a!.id, { range: 'two' });
    expect(rangeError(entries[0]!)).toBe('invalid');
    // an unknown page count accepts any well-formed range until the file is converted
    entries = updateEntry<FileEntry>(entries, a!.id, { pageCount: null, range: '3-9' });
    expect(rangeError(entries[0]!)).toBeNull();
    entries = updateEntry<FileEntry>(entries, a!.id, { range: '' });
    expect(pageIndices(entries[0] as FileEntry, 4)).toBeUndefined();
    expect(canSubmit(entries)).toBe(true);
    // a locked PDF waits for its password
    entries = updateEntry<FileEntry>(entries, c!.id, { locked: true });
    expect(canSubmit(entries)).toBe(false);
    expect(canSubmit([])).toBe(false);
  });

  it('PDF add-files model adds blank pages with their size', () => {
    let entries = addFiles([], [file('a.png')]).entries;
    entries = addBlank(entries, 3, 'letter');
    entries = addBlank(entries, 0);
    expect(entries.slice(1)).toEqual([
      expect.objectContaining({ type: 'blank', count: 3, size: 'letter' }),
      expect.objectContaining({ type: 'blank', count: 1, size: 'a4' }),
    ]);
    expect(totalPages(entries)).toBe(5);
    expect(totalPages(addFiles(entries, [file('x.docx')]).entries)).toBeNull();
    const pdf = addFiles([], [file('a.pdf')]).entries;
    expect(
      totalPages(updateEntry<FileEntry>(pdf, pdf[0]!.id, { pageCount: 6, range: '2-4' })),
    ).toBe(3);
  });

  it('PDF add-files model resolves insert positions', () => {
    expect(insertIndex({ at: 'start' }, 5)).toBe(0);
    expect(insertIndex({ at: 'end' }, 5)).toBe(5);
    expect(insertIndex({ at: 'before', page: 1 }, 5)).toBe(0);
    expect(insertIndex({ at: 'after', page: 1 }, 5)).toBe(1);
    expect(insertIndex({ at: 'before', page: 5 }, 5)).toBe(4);
    expect(insertIndex({ at: 'after', page: 5 }, 5)).toBe(5);
    // out of range numbers stay inside the document
    expect(insertIndex({ at: 'after', page: 99 }, 5)).toBe(5);
    expect(insertIndex({ at: 'before', page: 0 }, 5)).toBe(0);
    expect(positionAtGap(0, 5)).toEqual({ at: 'start' });
    expect(positionAtGap(2, 5)).toEqual({ at: 'after', page: 2 });
    expect(positionAtGap(5, 5)).toEqual({ at: 'end' });
  });
});
