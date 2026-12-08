// SPDX-License-Identifier: Apache-2.0
// The package surface the CLI and the Docs UIs rely on: open a docx into the
// Tiptap schema, apply a catalog op, and plan the save.
import { beforeAll, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildBlankDocx, parseDocx } from '@gladoffice/docx-engine'
import { editorExtensions } from '../src/editor/extensions'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'
import { executeOps, opNames } from '../src/ai/ops'
import { getLang, setModuleLang, t } from '../src/i18n/locale'
import { loadMoreOps } from '../src/ai/more-op-catalog'

beforeAll(() => loadMoreOps())

describe('docs-core', () => {
  it('opens a blank docx, applies a catalog op and plans the save', async () => {
    const parsed = await parseDocx(await buildBlankDocx())
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
    })
    editor.commands.setContent(blocksToPmDoc(parsed.blocks) as never)

    editor.commands.insertContent('Hello core')
    expect(opNames()).toContain('findReplace')
    const outcome = executeOps(editor, [{ op: 'findReplace', find: 'core', replace: 'package' }])
    expect(outcome.ok, JSON.stringify(outcome)).toBe(true)
    expect(editor.state.doc.textContent).toContain('Hello package')

    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan).toBeTruthy()
    editor.destroy()
  })

  it('translates through the module-level language', () => {
    const before = getLang()
    setModuleLang('en')
    expect(t('aiSummarizeBtn')).toBe('AI Summarize')
    setModuleLang('fr')
    expect(t('aiSummarizeBtn')).toBe('Résumé IA')
    setModuleLang(before)
  })
})
