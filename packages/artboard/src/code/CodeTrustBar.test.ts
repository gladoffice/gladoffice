// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The trust prompt (docs/spec/code-layer.md, 4)
import { fireEvent, render } from '@testing-library/svelte'
import { beforeEach, describe, expect, it } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import CodeTrustBar from './CodeTrustBar.svelte'
import { codeSrc, createCode } from './model'
import { codeDigest, isTrusted, trustScript } from './trust.svelte'

beforeEach(() => localStorage.clear())

const script = (text: string) => ({
  ...createCode({ width: 100, height: 100 }),
  src: codeSrc(text),
})

function open(...texts: string[]) {
  const doc = createDocument({ width: 1280, height: 720 })
  doc.pages[0]!.elements = texts.map(script)
  editor.loadDoc(doc)
}

describe('the trust prompt', () => {
  it('Run code trusts every script the document holds', async () => {
    await trustScript(codeSrc('// mine'))
    open('// one', '// two', '// mine')
    const bar = render(CodeTrustBar)
    const run = await bar.findByRole('button', { name: 'Run code' })
    expect(bar.container.textContent).toContain('This file has code that has not run.')
    await fireEvent.click(run)
    for (const text of ['// one', '// two'])
      expect(isTrusted(await codeDigest(codeSrc(text)))).toBe(true)
    expect(bar.queryByRole('button', { name: 'Run code' })).toBeNull()
    bar.unmount()
  })

  it('Not now hides the bar until other code arrives', async () => {
    open('// one')
    const bar = render(CodeTrustBar)
    await fireEvent.click(await bar.findByRole('button', { name: 'Not now' }))
    expect(bar.queryByRole('button', { name: 'Run code' })).toBeNull()
    expect(isTrusted(await codeDigest(codeSrc('// one')))).toBe(false)
    // a pasted element with another script asks again
    editor.addElements([script('// pasted')])
    await bar.findByRole('button', { name: 'Run code' })
    // a document with only trusted code shows nothing
    await trustScript(codeSrc('// mine'))
    open('// mine')
    await expect.poll(() => bar.queryByRole('button', { name: 'Run code' })).toBeNull()
    bar.unmount()
  })
})
