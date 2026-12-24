// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/code-layer.md, 8
import { beforeEach, describe, expect, it } from 'vitest'
import type { CodeElement } from '../types'
import { createDocument } from '../utils/factory'
import { codeSrc, codeText, runnable } from '../code/model'
import { codeDigest, isTrusted, trustedCode, trustScript } from '../code/trust.svelte'
import { editor } from '../store/editorStore.svelte'
import { applyDesignOps, describeDesign } from './design-ops'
import { MAX_SCRIPT } from './code-ops'
import { createArtboardAgentSurface } from './surface'

const SCRIPT = 'glad.render = (t) => glad.ctx.fillRect(0, 0, t, t)'

beforeEach(() => localStorage.clear())

function run(ops: unknown[], doc = createDocument({ width: 1000, height: 600 })) {
  const r = applyDesignOps(doc, ops)
  if ('failure' in r) throw new Error(r.failure.error)
  return { doc: r.doc, records: r.records, code: r.doc.pages[0]!.elements[0] as CodeElement }
}

describe('code ops', () => {
  it('addCode adds a runnable code element with its script', () => {
    const { code, records } = run([{ op: 'addCode', page: 0, script: SCRIPT, params: { n: 2 } }])
    expect(records[0]!.created).toBe(code.id)
    expect(code).toMatchObject({ type: 'code', runtime: 'canvas2d', params: { n: 2 } })
    expect({ x: code.x, y: code.y, width: code.width, height: code.height }).toEqual({
      x: 250,
      y: 150,
      width: 500,
      height: 300,
    })
    expect(codeText(code.src)).toBe(SCRIPT)
    expect(runnable(code)).toBe(true)
  })

  it('setCode changes the script and drops a stale poster', () => {
    const first = run([{ op: 'addCode', page: 0, id: 'c', script: SCRIPT }])
    Object.assign(first.code, { poster: 'data:image/webp;base64,AA==', posterOf: 'x' })
    const { code } = run(
      [{ op: 'setCode', id: 'c', script: 'glad.render = () => {}', runtime: 'webgl2' }],
      first.doc,
    )
    expect(codeText(code.src)).toBe('glad.render = () => {}')
    expect(code.runtime).toBe('webgl2')
    expect(code.poster).toBeUndefined()
    expect(code.posterOf).toBeUndefined()
    // the poster time alone keeps the poster: B redraws it at the new moment
    const timed = run([{ op: 'setCode', id: 'c', posterTime: 2 }], first.doc).code
    expect(timed).toMatchObject({ posterTime: 2, poster: 'data:image/webp;base64,AA==' })
  })

  it('a script over 256 KB or an unknown runtime is refused', () => {
    const doc = createDocument({ width: 1000, height: 600 })
    for (const op of [
      { op: 'addCode', page: 0, script: 'x'.repeat(MAX_SCRIPT + 1) },
      { op: 'addCode', page: 0, script: SCRIPT, runtime: 'webgpu' },
    ])
      expect(applyDesignOps(doc, [op])).toHaveProperty('failure')
    const shape = run([{ op: 'addElement', page: 0, element: { type: 'shape', id: 's' } }], doc)
    expect(applyDesignOps(shape.doc, [{ op: 'setCode', id: 's', script: SCRIPT }])).toHaveProperty(
      'failure',
    )
  })

  it('design read shows the script', () => {
    const { doc } = run([{ op: 'addCode', page: 0, script: SCRIPT }])
    expect(describeDesign(doc).pages[0]!.elements[0]).toMatchObject({
      type: 'code',
      runtime: 'canvas2d',
      script: SCRIPT,
    })
  })

  it('an agent-added script is not trusted', async () => {
    editor.loadDoc(createDocument({ width: 1000, height: 600 }))
    const agent = createArtboardAgentSurface()
    await agent.inspect({})
    await agent.beginRun({ runId: 'r', attachmentIds: [] })
    const reply = await agent.execute({
      runId: 'r',
      call: {
        id: 'c',
        name: 'design_apply',
        input: { ops: [{ op: 'addCode', page: 0, script: SCRIPT }] },
      },
    })
    await agent.endRun({ runId: 'r' })
    expect(reply.ok && JSON.parse(reply.value.output)).toMatchObject({ applied: true })
    // the user reviews it and presses Run code first (code-layer.md, 4)
    expect(isTrusted(await codeDigest(codeSrc(SCRIPT)))).toBe(false)
    expect(editor.documentNow.pages[0]!.elements.some((el) => el.type === 'code')).toBe(true)
  })

  it('an agent replacing a trusted script leaves the new script untrusted', async () => {
    const doc = createDocument({ width: 1000, height: 600 })
    const added = run([{ op: 'addCode', page: 0, id: 'c', script: SCRIPT }], doc)
    editor.loadDoc(added.doc)
    // the user pressed Run code on the first script
    await trustScript(added.code.src)
    expect(await trustedCode(added.code)).toBe(true)
    const agent = createArtboardAgentSurface()
    await agent.inspect({})
    await agent.beginRun({ runId: 'r', attachmentIds: [] })
    const replaced = 'glad.render = () => glad.ctx.clearRect(0, 0, 9, 9)'
    const reply = await agent.execute({
      runId: 'r',
      call: {
        id: 'c',
        name: 'design_apply',
        input: { ops: [{ op: 'setCode', id: 'c', script: replaced }] },
      },
    })
    await agent.endRun({ runId: 'r' })
    expect(reply.ok && JSON.parse(reply.value.output)).toMatchObject({ applied: true })
    const now = editor.documentNow.pages[0]!.elements[0] as CodeElement
    expect(codeText(now.src)).toBe(replaced)
    expect(await trustedCode(now)).toBe(false)
    expect(isTrusted(await codeDigest(codeSrc(SCRIPT)))).toBe(true)
  })
})
