// SPDX-License-Identifier: Apache-2.0
// jsdom has no ResizeObserver (the list measures its Mood column with one).
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver
