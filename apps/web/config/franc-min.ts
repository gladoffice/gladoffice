// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'

const ID = '\0gladoffice-no-language-detection'

/**
 * Univer's text layout asks franc-min for the language of every text, with about 40 KB Brotli of
 * trigrams, and uses the answer only to hyphenate. A workbook's texts are never hyphenated
 * (apps/web/tests/franc-min.test.ts checks both), so the build answers franc's own "undetermined".
 */
export function noLanguageDetection(): Plugin {
  return {
    name: 'gladoffice-no-language-detection',
    apply: 'build',
    enforce: 'pre',
    resolveId: (source) => (source === 'franc-min' ? ID : null),
    load: (id) => (id === ID ? "export const franc = () => 'und'" : null),
  }
}
