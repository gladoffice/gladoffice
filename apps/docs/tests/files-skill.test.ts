// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: imports the moved Docs core from @gladoffice/docs-core.
import { describe, expect, it, vi } from 'vitest'
import type { AttachmentMeta, AttachmentReadResult } from '@gladoffice/docs-core/shared/ipc'
import { createFilesSkill } from '@gladoffice/docs-core/ai/files-skill'

const ATT: AttachmentMeta = {
  path: '/tmp/notes.md',
  name: 'notes.md',
  ext: 'md',
  sizeBytes: 2048,
}

function mockReader(result: AttachmentReadResult) {
  return vi.fn(async () => result)
}

describe('files skill', () => {
  it('lists attachments in the per-turn context and stays silent without any', () => {
    const host = { readAttachment: mockReader({ ok: true }) }
    const skill = createFilesSkill(() => [ATT], host)
    expect(skill.buildContext?.()).toContain('notes.md')
    expect(skill.buildContext?.()).toContain('2KB')
    const empty = createFilesSkill(() => [], host)
    expect(empty.buildContext?.()).toBe('')
  })

  it('reads a slice and reports paging info', async () => {
    const readAttachment = mockReader({
      ok: true,
      name: 'notes.md',
      totalChars: 50_000,
      offset: 0,
      text: 'hello'.repeat(10),
    })
    const skill = createFilesSkill(() => [ATT], { readAttachment })
    const result = await skill.executeTool({
      id: 't1',
      name: 'read_attachment',
      input: { index: 0 },
    })
    expect(readAttachment).toHaveBeenCalledWith('/tmp/notes.md', 0, 24_000)
    expect(result.isError).toBeFalsy()
    expect(result.mutated).toBeFalsy()
    expect(result.output).toContain('total characters 50000')
    expect(result.output).toContain('offset=50') // continue hint at slice end
  })

  it('rejects an invalid attachment index without calling IPC', async () => {
    const readAttachment = mockReader({ ok: true })
    const skill = createFilesSkill(() => [ATT], { readAttachment })
    const result = await skill.executeTool({
      id: 't2',
      name: 'read_attachment',
      input: { index: 5 },
    })
    expect(result.isError).toBe(true)
    expect(readAttachment).not.toHaveBeenCalled()
  })

  it('answers image attachments locally without reading text', async () => {
    const readAttachment = mockReader({ ok: true })
    const skill = createFilesSkill(
      () => [{ path: '/tmp/photo.png', name: 'photo.png', ext: 'png', sizeBytes: 1024 }],
      { readAttachment },
    )
    const result = await skill.executeTool({
      id: 't-img',
      name: 'read_attachment',
      input: { index: 0 },
    })
    expect(result.isError).toBeFalsy()
    expect(result.output).toContain('image attachment')
    expect(readAttachment).not.toHaveBeenCalled()
  })

  it('surfaces main-process parse errors as tool errors', async () => {
    const readAttachment = mockReader({ ok: false, error: 'File exceeds the size limit' })
    const skill = createFilesSkill(() => [ATT], { readAttachment })
    const result = await skill.executeTool({
      id: 't3',
      name: 'read_attachment',
      input: { index: 0 },
    })
    expect(result.isError).toBe(true)
    expect(result.output).toContain('size limit')
  })
})
