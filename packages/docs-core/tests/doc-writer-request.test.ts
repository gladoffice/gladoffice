// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { aiLangDirectiveFor } from '../src/ai/lang-directive'
import { aiLangDirective, setModuleLang } from '../src/i18n/locale'
import { buildDocWriterRequest, DOC_MAX_CHARS } from '../src/ai/doc-writer-request'
import * as writer from '../src/ai/doc-writer'
import { HTML_RULES } from '../src/ai/protocol'

const here = dirname(fileURLToPath(import.meta.url))
const source = (name: string) => readFileSync(join(here, '../src/ai', name), 'utf8')

describe('shell-safe Docs writer helpers', () => {
  it('pure writer request and language modules never load the editor schema', () => {
    for (const name of ['doc-writer-request.ts', 'lang-directive.ts', 'doc-writer-controller.ts'])
      expect(source(name)).not.toMatch(
        /@tiptap|\.\.\/editor\/|from '\.\/protocol'|from '\.\/doc-writer'/,
      )
  })

  it('keeps the canonical exports and a by-language directive', () => {
    expect(writer.DOC_MAX_CHARS).toBe(DOC_MAX_CHARS)
    expect(writer.buildDocWriterRequest).toBe(buildDocWriterRequest)
    expect(buildDocWriterRequest({ plan: 'p', instruction: '' }, '').system).toContain(HTML_RULES)
    setModuleLang('fr')
    expect(aiLangDirective()).toBe(aiLangDirectiveFor('fr'))
    expect(aiLangDirectiveFor('de')).toContain('Deutsch')
  })
})
