// SPDX-License-Identifier: Apache-2.0
// The one AI mark (docs/spec/ai.md, AI mark): the small star every control that sends
// content to the user's AI provider shows, the shell's AI button's star filled, with the
// tooltip "Uses your AI provider". On-device features (background removal, select subject,
// OCR, local speech, trace, the Smart fill) never show it. Svelte controls use
// `svelte/AiMark.svelte`; React draws `AI_MARK_PATH` in a span with `AI_MARK_STYLE`. Its look
// is inline, so it adds no CSS to any editor's first open.
import { reactiveStrings } from './svelte/reactive-strings.svelte'
import en from './ai-mark-locales/en'
import { optionalOnce } from './optional-load'

/** the star's outline: lucide's Astroid, the shell's AI button (tests/ai-mark.test.ts), filled */
export const AI_MARK_PATH =
  'M12.983 21.186a1 1 0 0 1-1.966 0 10 10 0 0 0-8.203-8.203 1 1 0 0 1 0-1.966 10 10 0 0 0 8.203-8.203 1 1 0 0 1 1.966 0 10 10 0 0 0 8.203 8.203 1 1 0 0 1 0 1.966 10 10 0 0 0-8.203 8.203'
/** the star, filled with the text colour; decorative (the control names the action) */
export const AI_MARK_SVG = `<svg viewBox="0 0 24 24" width="10" height="10" fill="currentColor" aria-hidden="true" focusable="false"><path d="${AI_MARK_PATH}"/></svg>`
/** after a label, in the brand's secondary colour; its class `gladoffice-ai-mark` is no `ai-*`
 * class, so the AI gate hides it only with its control */
export const AI_MARK_STYLE =
  'display:inline-flex;flex:none;align-items:center;vertical-align:middle;line-height:0;margin-inline-start:4px;color:var(--color-brand-secondary)'

// a tooltip dictionary is decorative too: fetched once per page, a failed load keeps English
// until the next page load and never reloads
const dictionary = reactiveStrings(
  en,
  Object.fromEntries(
    Object.entries(
      import.meta.glob<{ default: typeof en }>([
        './ai-mark-locales/*.ts',
        '!./ai-mark-locales/en.ts',
      ]),
    ).map(([path, load]) => [path, optionalOnce(load)]),
  ),
)
/** The locale's strings for React, and the reactive tooltip for Svelte. */
export const loadAiMarkStrings = dictionary.stringsFor
export function aiMarkTip(lang: string): string {
  return dictionary.text(lang, 'tip')
}
