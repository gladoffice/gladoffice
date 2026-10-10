// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ATTACHMENT_LIMITS as limits,
  createAgentAttachmentRegistry,
  createAttachmentSkill,
} from '../src/agent-attachments'

const bytes = (size: number, name = 'local.txt') => new File([new Uint8Array(size).fill(65)], name)
const deferred = <T>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((yes) => {
    resolve = yes
  })
  return { promise, resolve }
}
const call = (input: unknown) => ({
  id: 'review-read',
  name: 'read_attachment',
  input: input as Record<string, unknown>,
})
afterEach(() => vi.restoreAllMocks())

describe('independent attachment authority review', () => {
  it('separate registries with the same session label cannot exchange handles', async () => {
    const first = createAgentAttachmentRegistry('same-mounted-label')
    const second = createAgentAttachmentRegistry('same-mounted-label')
    const one = first.register([new File(['FIRST'], '/private/notes.txt')])[0]!
    const two = second.register([new File(['SECOND'], '/private/notes.txt')])[0]!
    expect(one.id).not.toBe(two.id)
    expect(one.id).not.toMatch(/private|notes|FIRST/)
    expect(() => second.capture('same-mounted-label', [one.id])).toThrow()
    const capture = second.capture('same-mounted-label', [two.id])
    expect(await capture.read(one.id, 0)).toMatchObject({ ok: false })
    first.dispose()
    second.dispose()
  })

  it('returned metadata and capture arrays cannot rewrite captured authority or order', async () => {
    const registry = createAgentAttachmentRegistry('mounted')
    const refs = registry.register([new File(['ONE'], 'one.txt'), new File(['TWO'], 'two.txt')])
    const originals = structuredClone(refs)
    const capture = registry.capture(
      'mounted',
      refs.map((item) => item.id),
    )
    refs[0]!.id = refs[1]!.id
    refs[0]!.name = 'SPOOFED'
    const exposed = capture.files as { id: string; name: string; sizeBytes: number }[]
    exposed[0]!.id = refs[1]!.id
    exposed.reverse()
    registry.remove(originals[0]!.id)
    const later = registry.register([new File(['THREE'], 'three.txt')])[0]!
    expect(capture.files).toEqual(originals)
    expect(await capture.read(originals[0]!.id, 0)).toMatchObject({ ok: true, text: 'ONE' })
    expect(await capture.read(later.id, 0)).toMatchObject({ ok: false })
    capture.dispose()
    expect(await capture.read(originals[0]!.id, 0)).toMatchObject({ ok: false })
    expect(() => registry.capture('mounted', [originals[0]!.id])).toThrow()
    registry.dispose()
  })

  it('removed pinned files consume the full byte budget until their capture settles', () => {
    const registry = createAgentAttachmentRegistry('mounted')
    const refs = registry.register(Array.from({ length: 8 }, () => bytes(limits.maxFileBytes)))
    const capture = registry.capture(
      'mounted',
      refs.map((item) => item.id),
    )
    refs.forEach((item) => registry.remove(item.id))
    expect(() => registry.register([bytes(1)])).toThrow(/size limit/)
    capture.dispose()
    expect(registry.register([bytes(1)])).toHaveLength(1)
    registry.dispose()
  })

  it('canceled unresolved byte reads keep their retention budget until the underlying work settles', async () => {
    const registry = createAgentAttachmentRegistry('mounted')
    const locals = Array.from({ length: 8 }, () => bytes(limits.maxFileBytes))
    const pending = locals.map(() => deferred<ArrayBuffer>())
    locals.forEach((local, index) =>
      vi
        .spyOn(local, 'slice')
        .mockReturnValue({ arrayBuffer: () => pending[index]!.promise } as Blob),
    )
    const refs = registry.register(locals)
    const capture = registry.capture(
      'mounted',
      refs.map((item) => item.id),
    )
    const reads = refs.map((item) => capture.read(item.id, 0))
    refs.forEach((item) => registry.remove(item.id))
    capture.dispose()
    expect(await Promise.all(reads)).toEqual(
      refs.map(() => ({ ok: false, error: 'The attachment read was canceled.' })),
    )
    let blocked = false
    try {
      registry.register([bytes(1)])
    } catch {
      blocked = true
    }
    pending.forEach((item) => item.resolve(new ArrayBuffer(limits.maxFileBytes)))
    await Promise.resolve()
    await Promise.resolve()
    expect(registry.register([bytes(1)])).toHaveLength(1)
    registry.dispose()
    expect(
      blocked,
      'All 16 MiB are still held by unresolved File reads after capture disposal',
    ).toBe(true)
  })

  it('repeated canceled captures cannot multiply pending byte reads for the same registered File', async () => {
    const registry = createAgentAttachmentRegistry('mounted')
    const local = new File(['LOCAL'], 'local.txt')
    const pending = deferred<ArrayBuffer>()
    const read = vi
      .spyOn(local, 'slice')
      .mockReturnValue({ arrayBuffer: () => pending.promise } as Blob)
    const [ref] = registry.register([local])
    for (let index = 0; index < 3; index++) {
      let capture
      try {
        capture = registry.capture('mounted', [ref!.id])
      } catch {
        continue
      }
      const reading = capture.read(ref!.id, 0)
      capture.dispose()
      expect(await reading).toMatchObject({ ok: false })
    }
    const pendingReads = read.mock.calls.length
    pending.resolve(new TextEncoder().encode('LOCAL').buffer)
    await Promise.resolve()
    await Promise.resolve()
    const current = registry.capture('mounted', [ref!.id])
    expect(await current.read(ref!.id, 0)).toMatchObject({ ok: true, text: 'LOCAL' })
    registry.dispose()
    expect(
      pendingReads,
      'Canceled captures must not multiply native reads for the same File before settlement',
    ).toBe(1)
  })

  it('a full retained file count also blocks an empty file after draft removal', () => {
    const registry = createAgentAttachmentRegistry('mounted')
    const refs = registry.register(Array.from({ length: limits.maxFiles }, () => bytes(0)))
    const capture = registry.capture(
      'mounted',
      refs.map((item) => item.id),
    )
    refs.forEach((item) => registry.remove(item.id))
    expect(() => registry.register([bytes(0)])).toThrow(/count limit/)
    capture.dispose()
    expect(registry.register([bytes(0)])).toHaveLength(1)
    registry.dispose()
  })

  it('a failed mixed batch consumes no file slots or byte budget', () => {
    const registry = createAgentAttachmentRegistry('mounted')
    const local = bytes(limits.maxFileBytes)
    const read = vi.spyOn(local, 'slice')
    expect(() =>
      registry.register([local, new File(['binary'], 'document.pdf', { type: 'text/plain' })]),
    ).toThrow(/unsupported/)
    expect(read).not.toHaveBeenCalled()
    expect(
      registry.register(Array.from({ length: 8 }, () => bytes(limits.maxFileBytes))),
    ).toHaveLength(8)
    expect(() => registry.register([bytes(1)])).toThrow(/size limit/)
    registry.dispose()
  })

  it('HTML and SVG remain inert text and their URLs never trigger a network request', async () => {
    const request = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Unexpected network request'))
    const registry = createAgentAttachmentRegistry('mounted')
    const contents =
      '<script>globalThis.attachmentReviewExecuted = true</script><img src="https://invalid.example/private">'
    const refs = registry.register([new File([contents], 'markup.html', { type: 'text/html' })])
    const capture = registry.capture(
      'mounted',
      refs.map((item) => item.id),
    )
    expect(await capture.read(refs[0]!.id, 0)).toMatchObject({ ok: true, text: contents })
    expect(request).not.toHaveBeenCalled()
    expect('attachmentReviewExecuted' in globalThis).toBe(false)
    registry.dispose()
  })

  it.each(
    [
      { index: 0, path: '/private/notes.txt' },
      { index: 0, url: 'https://invalid.example/private' },
      { id: 'opaque-handle' },
      { index: '0' },
      { index: 0, offset: '0' },
      { index: 0, length: 100 },
      { index: 0, offset: Infinity },
      { index: -1 },
      { index: Number.MAX_SAFE_INTEGER + 1 },
      null,
      [],
    ].map((input) => ({ input })),
  )(
    'rejects non-index lookup and malformed arguments without accessing File bytes: %j',
    async ({ input }) => {
      const registry = createAgentAttachmentRegistry('mounted')
      const local = new File(['READ-ME-ONLY-WHEN-AUTHORIZED'], 'local.txt')
      const read = vi.spyOn(local, 'slice')
      const refs = registry.register([local])
      const capture = registry.capture(
        'mounted',
        refs.map((item) => item.id),
      )
      const skill = createAttachmentSkill(refs, capture, () => true)
      expect(await skill.executeTool(call(input))).toMatchObject({ isError: true, mutated: false })
      expect(read).not.toHaveBeenCalled()
      registry.dispose()
    },
  )

  it.each([
    { data: [0xef, 0xbb, 0xbf, 0xce, 0xa9, 0xf0, 0x9f, 0x98, 0x80] },
    { data: [0xff, 0xfe, 0xa9, 0x03, 0x3d, 0xd8, 0x00, 0xde] },
    { data: [0xfe, 0xff, 0x03, 0xa9, 0xd8, 0x3d, 0xde, 0x00] },
  ])('decodes explicit UTF BOMs without a replacement character: %j', async ({ data }) => {
    const registry = createAgentAttachmentRegistry('mounted')
    const [ref] = registry.register([new File([new Uint8Array(data)], 'encoded.txt')])
    const capture = registry.capture('mounted', [ref!.id])
    expect(await capture.read(ref!.id, 0)).toMatchObject({ ok: true, text: 'Ω😀', totalChars: 3 })
    registry.dispose()
  })

  it.each(
    [
      [0xc0, 0xaf],
      [0xed, 0xa0, 0x80],
      [0xf4, 0x90, 0x80, 0x80],
      [0xff, 0xfe, 0x00, 0xd8],
      [0xfe, 0xff, 0xd8, 0x00],
      [0xff, 0xfe, 0x41],
      [0x41, 0x00, 0x42],
      [0x41, 0x7f, 0x42],
    ].map((data) => ({ data })),
  )('fails closed on malformed encoding or binary controls: %j', async ({ data }) => {
    const registry = createAgentAttachmentRegistry('mounted')
    const refs = registry.register([new File([new Uint8Array(data)], 'encoded.txt')])
    const capture = registry.capture(
      'mounted',
      refs.map((item) => item.id),
    )
    expect(await capture.read(refs[0]!.id, 0)).toMatchObject({ ok: false })
    registry.dispose()
  })

  it('pages a multi-page UTF-8 fixture exactly and caches one bounded read', async () => {
    const registry = createAgentAttachmentRegistry('mounted')
    const text = '\u{1f600}'.repeat(25_000) + 'END'
    const local = new File([text], 'unicode.txt')
    const read = vi.spyOn(local, 'slice')
    const refs = registry.register([local])
    const capture = registry.capture(
      'mounted',
      refs.map((item) => item.id),
    )
    let offset = 0
    let joined = ''
    while (offset < text.length) {
      const result = await capture.read(refs[0]!.id, offset)
      expect(result.ok).toBe(true)
      if (!result.ok) throw new Error('Unexpected decoding failure')
      expect(result.text.length).toBeLessThanOrEqual(limits.readChunkChars)
      expect(result.offset).toBe(offset)
      expect(result.totalChars).toBe(text.length)
      joined += result.text
      offset = result.end
    }
    expect(joined).toBe(text)
    expect(await capture.read(refs[0]!.id, offset)).toMatchObject({
      ok: true,
      text: '',
      end: text.length,
    })
    expect(await capture.read(refs[0]!.id, offset + 1)).toMatchObject({ ok: false })
    expect(read).toHaveBeenCalledExactlyOnceWith(0, limits.maxFileBytes + 1)
    registry.dispose()
  })
})
