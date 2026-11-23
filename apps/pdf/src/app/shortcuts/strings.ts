// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list's own dictionary (docs/spec/editors.md, Keyboard shortcuts
// button): English with the list, every other language fetched when the list first opens.
import { reactiveStrings } from '@gladoffice/ui/svelte/reactive-strings';
import { en } from './locales/en';

type ShortcutStrings = Record<keyof typeof en, string>;

export const shortcutStrings = reactiveStrings<ShortcutStrings>(
  en,
  import.meta.glob<{ default: ShortcutStrings }>(['./locales/*.ts', '!./locales/en.ts']),
);
