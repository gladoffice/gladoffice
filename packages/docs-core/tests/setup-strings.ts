// SPDX-License-Identifier: Apache-2.0
// Tests render Docs in any language without waiting for its labels: load them all first
// (the editor loads one language on demand, docs/spec/editors.md, Docs, First open).
import { LANGS } from '@gladoffice/i18n'
import { latexParserReady } from '../src/editor/equation'
import { loadDocsStrings } from '../src/i18n/locale'

await Promise.all(LANGS.map((lang) => loadDocsStrings(lang)))
// and the LaTeX parser, which the editor loads just after opening (docs/spec/equations.md)
await latexParserReady
