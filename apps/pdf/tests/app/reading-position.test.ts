// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import { createReadingPositionStore, READING_STORAGE_KEY } from '@/app/view/reading-position';
const state = { page: 4, fraction: 0.35, zoom: 1.5, zoomMode: 'fit-width' as const, facing: true };
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});
it('PDF reading state survives save, clamps deleted pages and tolerates corrupt or full storage', () => {
  const store = createReadingPositionStore(localStorage);
  store.capture('office-A', state);
  store.flush();
  expect(store.read('office-A', 3)).toEqual({ ...state, page: 2 });
  expect(store.read('office-B', 3)).toBeNull();
  store.copy('office-A', 'save-as');
  expect(store.read('save-as', 9)).toEqual(state);
  store.dispose();
  expect(createReadingPositionStore(localStorage).read('office-A', 9)).toEqual(state);
  localStorage.setItem(READING_STORAGE_KEY, '{broken');
  expect(createReadingPositionStore(localStorage).read('office-A', 9)).toBeNull();
  const full = createReadingPositionStore({
    getItem: () => null,
    setItem: () => {
      throw new Error('full');
    },
  });
  expect(() => {
    full.capture('A', state);
    full.dispose();
  }).not.toThrow();
});
it('PDF reading storage bounds file identities and flushes the latest capture on disposal', () => {
  vi.useFakeTimers();
  const store = createReadingPositionStore(localStorage);
  for (let i = 0; i < 150; i++) store.capture(`office-${i}`, { ...state, page: i });
  store.capture('office-149', { ...state, fraction: 0.7 });
  store.dispose();
  const text = localStorage.getItem(READING_STORAGE_KEY)!;
  expect(text.length).toBeLessThanOrEqual(65536);
  const reopened = createReadingPositionStore(localStorage);
  expect(reopened.read('office-0', 200)).toBeNull();
  expect(reopened.read('office-149', 200)?.fraction).toBe(0.7);
});
it('PDF reading storage rejects corrupt records without affecting valid records', () => {
  localStorage.setItem(
    READING_STORAGE_KEY,
    JSON.stringify({
      version: 1,
      entries: [
        { id: 'invalid', state: { ...state, zoom: 'huge' } },
        { id: 'valid', state },
      ],
    }),
  );
  const store = createReadingPositionStore(localStorage);
  expect(store.read('invalid', 10)).toBeNull();
  expect(store.read('valid', 10)).toEqual(state);
  store.dispose();
});

it('PDF reading storage merges independent tabs without erasing newer file positions', () => {
  const first = createReadingPositionStore(localStorage);
  const second = createReadingPositionStore(localStorage);
  first.capture('first-file', state);
  first.flush();
  second.capture('second-file', { ...state, page: 7 });
  second.flush();
  first.capture('first-file', { ...state, fraction: 0.8 });
  first.dispose();
  second.dispose();
  const reopened = createReadingPositionStore(localStorage);
  expect(reopened.read('first-file', 10)?.fraction).toBe(0.8);
  expect(reopened.read('second-file', 10)?.page).toBe(7);
});
