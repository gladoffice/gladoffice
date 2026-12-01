// SPDX-License-Identifier: Apache-2.0
// A run attachment for an editor tool (docs/spec/workspace-agent-host.md, Run attachments).
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentAttachmentRequest } from '../src/agent'
import { attachmentPicture, readRunAttachment, runAttachmentId } from '../src/agent-attachment'
import { AgentSurfaceError } from '../src/agent-surface'

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
const run = { id: 'r1', attachmentIds: ['a:1', 'a:2'] }

afterEach(() => vi.unstubAllGlobals())

describe('run attachments', () => {
  it('an attachment reference names a run file by index or id', () => {
    expect(runAttachmentId(run.attachmentIds, 'attachment:0')).toBe('a:1')
    expect(runAttachmentId(run.attachmentIds, 'attachment:1')).toBe('a:2')
    expect(runAttachmentId(run.attachmentIds, 'attachment:a:2')).toBe('a:2')
    for (const wrong of ['attachment:2', 'attachment:', 'a:1', 'attachment:-1', 3, null])
      expect(runAttachmentId(run.attachmentIds, wrong)).toBeNull()
  })

  it("a run attachment is read through the host and refused outside the tool's types", async () => {
    const asked: AgentAttachmentRequest[] = []
    const read = async (request: AgentAttachmentRequest) => {
      asked.push(request)
      return request.attachmentId === 'a:1'
        ? { ok: true as const, value: { name: 'logo.png', bytes: PNG } }
        : { ok: false as const, code: 'unsupported' as const, message: 'no' }
    }
    expect(await readRunAttachment(read, run, 'attachment:0', ['png'])).toEqual({
      name: 'logo.png',
      bytes: PNG,
    })
    expect(asked[0]).toEqual({ runId: 'r1', attachmentId: 'a:1', accept: ['png'] })
    await expect(readRunAttachment(read, run, 'attachment:1', ['png'])).rejects.toThrow(
      'is not a file this takes (png)',
    )
    await expect(readRunAttachment(read, run, 'attachment:5', ['png'])).rejects.toThrow(
      'is not a file attached to this message',
    )
    await expect(readRunAttachment(undefined, run, 'attachment:0', ['png'])).rejects.toBeInstanceOf(
      AgentSurfaceError,
    )
    // a reference to no file never reaches the host
    expect(asked).toHaveLength(2)
  })

  it('an attached picture must decode as a PNG, JPEG or WebP picture', async () => {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', async () => ({ width: 40, height: 20, close }))
    const picture = await attachmentPicture({ name: 'photo.jpg', bytes: PNG })
    // the type comes from the bytes, not the name
    expect(picture).toMatchObject({ mime: 'image/png', width: 40, height: 20 })
    expect(picture.src.startsWith('data:image/png;base64,iVBORw0KGgo')).toBe(true)
    expect(close).toHaveBeenCalled()
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
    await expect(attachmentPicture({ name: 'a.png', bytes: svg })).rejects.toThrow(
      'is not a PNG, JPEG or WebP picture',
    )
    vi.stubGlobal('createImageBitmap', async () => {
      throw new Error('broken')
    })
    await expect(attachmentPicture({ name: 'b.png', bytes: PNG })).rejects.toThrow(
      'could not be decoded',
    )
  })
})
