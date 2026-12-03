// SPDX-License-Identifier: Apache-2.0
/**
 * The one AI mark (docs/spec/ai.md, The AI mark), loaded when first shown, once per page, by
 * every control: the Svelte mark (`default`) and, for React, its path, look and tooltip, from
 * one load of the mark's chunk and one cache. It is decorative: a failed load leaves its
 * controls without it until the next page load and never reloads the page
 * (`./optional-load`). This loader stays out of the mark's chunk.
 */
import { optionalOnce } from './optional-load'

export const loadAiMark = optionalOnce(() =>
  Promise.all([import('./svelte/AiMark.svelte'), import('./ai-mark')]).then(
    ([component, parts]) => ({ ...parts, default: component.default }),
  ),
)
