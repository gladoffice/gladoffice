// SPDX-License-Identifier: Apache-2.0
/**
 * The one AI mark (docs/spec/ai.md, The AI mark), loaded when first shown, once per page.
 * It is decorative: a failed load leaves its control without it until the next page load,
 * and never reloads the page (`./optional-load`). This loader stays out of the mark's chunk.
 */
import { optionalOnce } from './optional-load'

/** the Svelte mark */
export const loadAiMark = optionalOnce(() => import('./svelte/AiMark.svelte'))
/** the mark's path, look and tooltip, for React */
export const loadAiMarkModule = optionalOnce(() => import('./ai-mark'))
