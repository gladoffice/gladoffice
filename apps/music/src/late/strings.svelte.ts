// SPDX-License-Identifier: Apache-2.0
/**
 * The music editor's late strings (docs/spec/music/editor.md, Zoom and system spacing): a
 * dictionary of its own for parts that load after the first open (the status bar's zoom
 * group), loaded with them, so the editor's first open does not carry their words. Every
 * language but English is fetched when first needed; a label shown before it arrived follows.
 */
import { reactiveStrings } from '@gladoffice/ui/svelte/reactive-strings'
import { en, pendingEn } from './locales/en'

type Strings = Record<keyof typeof en | keyof typeof pendingEn, string>

/** a late string in UI language `code` (English until that language arrives) */
export const { text: lateText } = reactiveStrings<Strings>(
  { ...en, ...pendingEn },
  import.meta.glob<{ default: Strings }>(['./locales/*.ts', '!./locales/en.ts']),
)
