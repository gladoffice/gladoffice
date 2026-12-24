// SPDX-License-Identifier: Apache-2.0
// A picture the user attached, as a new layer (docs/spec/image-editor.md, AI: picture).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentAttachmentRequest } from '@gladoffice/platform'
import { fromBase64 } from '@gladoffice/platform/base64'
import { PictureDoc } from '../src/doc'
import { createPictureAgentSurface } from '../src/agent/surface'
import { solid } from './harness'

// the editor's codec needs a browser: the decoded picture is a 10 × 10 green square
const decoded = vi.hoisted(() => ({ types: [] as string[], during: null as (() => void) | null }))
vi.mock('../src/codec', async (load) => ({
  ...(await load<typeof import('../src/codec')>()),
  decode: async (blob: Blob) => {
    decoded.types.push(blob.type)
    decoded.during?.()
    const { solid: square } = await import('./harness')
    return { pixels: square(10, 10, [0, 255, 0, 255]), type: blob.type }
  },
}))

const PNG = fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
)
const FILES: Record<string, { name: string; bytes: Uint8Array }> = {
  a: { name: 'Logo.png', bytes: PNG },
  b: { name: 'notes.png', bytes: new TextEncoder().encode('<svg/>') },
}
const reads: AgentAttachmentRequest[] = []

function open(finish: (doc: PictureDoc) => void = () => {}) {
  const doc = new PictureDoc(40, 30, solid(40, 30, [0, 0, 255, 255]))
  const surface = createPictureAgentSurface({
    doc: () => doc,
    colors: () => ({ foreground: '#000000', background: '#ffffff' }),
    readsPictures: () => false,
    selectionChanged: () => {},
    finishPending: () => finish(doc),
    undo: () => doc.undo(),
    agentHost: {
      requestAgent: () => {},
      readAttachment: async (request) => {
        reads.push(request)
        const file = FILES[request.attachmentId]!
        return { ok: true, value: { name: file.name, bytes: file.bytes.slice() } }
      },
    },
  })
  const apply = async (ops: unknown[]) => {
    const reply = await surface.execute({
      runId: 'r',
      call: { id: 'c', name: 'image_apply', input: { ops } },
    })
    if (!reply.ok) throw new Error(reply.message)
    return reply.value
  }
  return { doc, surface, apply }
}

beforeEach(() => {
  reads.length = 0
  decoded.types.length = 0
  decoded.during = null
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }))
})
afterEach(() => vi.unstubAllGlobals())

describe('the Image tab and attached pictures', () => {
  it('insertPicture adds an attached picture as a layer', async () => {
    const { doc, surface, apply } = open()
    await surface.inspect({})
    expect((await surface.beginRun({ runId: 'r', attachmentIds: ['a', 'b'] })).ok).toBe(true)
    const done = await apply([{ op: 'insertPicture', name: 'attachment:0' }])
    expect(done.isError, done.output).toBeFalsy()
    expect(doc.layers).toHaveLength(2)
    expect(doc.layers[1]!.name).toBe('Logo')
    expect(JSON.parse(done.output).summary).toEqual(['picture "Logo" added as #1'])
    expect(reads[0]).toMatchObject({
      runId: 'r',
      attachmentId: 'a',
      accept: ['png', 'jpg', 'jpeg', 'webp'],
    })
    // the codec decodes the bytes as the type they are
    expect(decoded.types).toEqual(['image/png'])
    expect(doc.history.size).toBe(1)
  })

  it('insertPicture refuses an attachment that is not a picture', async () => {
    const { doc, surface, apply } = open()
    await surface.inspect({})
    expect((await surface.beginRun({ runId: 'r', attachmentIds: ['a', 'b'] })).ok).toBe(true)
    const fake = await apply([{ op: 'insertPicture', name: 'attachment:1' }])
    expect(fake.isError).toBe(true)
    expect(fake.output).toContain('is not a PNG, JPEG or WebP picture')
    const missing = await apply([{ op: 'insertPicture', name: 'attachment:7' }])
    expect(missing.output).toContain('not a file attached to this message')
    expect(doc.layers).toHaveLength(1)
    expect(doc.history.size).toBe(0)
    expect(decoded.types).toEqual([])
  })

  it('a text still open as the batch starts refuses it before it reads a picture', async () => {
    const { doc, surface } = open((picture) => picture.edit('stepFill', (px) => px.data.fill(9)))
    await surface.inspect({})
    expect((await surface.beginRun({ runId: 'r', attachmentIds: ['a'] })).ok).toBe(true)
    const input = { ops: [{ op: 'insertPicture', name: 'attachment:0' }] }
    const reply = await surface.execute({
      runId: 'r',
      call: { id: 'c', name: 'image_apply', input },
    })
    expect(reply).toMatchObject({ ok: false, code: 'stale' })
    expect(reads).toEqual([])
    expect(doc.history.size).toBe(1)
  })

  it('a Stop while an attached picture decodes adds nothing', async () => {
    const { doc, surface } = open()
    await surface.inspect({})
    expect((await surface.beginRun({ runId: 'r', attachmentIds: ['a'] })).ok).toBe(true)
    decoded.during = () => surface.abortRun()
    const reply = await surface.execute({
      runId: 'r',
      call: {
        id: 'c',
        name: 'image_apply',
        input: { ops: [{ op: 'invertColors' }, { op: 'insertPicture', name: 'attachment:0' }] },
      },
    })
    expect(reply.ok && !reply.value.isError).toBe(false)
    // the batch rolled back: neither the new layer nor the op before it stays
    expect(doc.layers).toHaveLength(1)
    expect(doc.history.size).toBe(0)
  })
})
