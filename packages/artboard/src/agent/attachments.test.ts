// SPDX-License-Identifier: Apache-2.0
// The user's own files in the design agent (docs/spec/agent-editors.md, The user's files):
// "attachment:<index>" in a src and in a video's addAudioClip file.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentAttachmentRequest, Reply, AgentAttachmentFile } from '@gladoffice/platform'
import { fromBase64 } from '@gladoffice/platform/base64'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument, ImageElement, MediaElement } from '../types'
import { createDocument, createImage } from '../utils/factory'
import { createArtboardAgentSurface } from './surface'
import { registerVideoOps } from './video-ops'

vi.mock('../media/import', async (load) => ({
  ...(await load<typeof import('../media/import')>()),
  // jsdom plays no audio: the length the browser would read
  audioLength: async () => 3000,
}))

const PNG = fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
)
const MP4 = new Uint8Array(
  readFileSync(join(__dirname, '../../../../e2e/fixtures/conversion-matrix/viewers/clip.mp4')),
)
const MP3 = Uint8Array.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0])
const FILES: Record<string, AgentAttachmentFile> = {
  'id-logo': { name: 'logo.png', bytes: PNG },
  'id-clip': { name: 'clip.mp4', bytes: MP4 },
  'id-song': { name: 'Song.mp3', bytes: MP3 },
  'id-fake': { name: 'fake.png', bytes: new TextEncoder().encode('<svg/>') },
}
const IDS = Object.keys(FILES)
const ref = (id: string) => `attachment:${IDS.indexOf(id)}`

/** the shell's reader: the run's files, refused outside the tool's types */
const reads: AgentAttachmentRequest[] = []
async function readAttachment(
  request: AgentAttachmentRequest,
): Promise<Reply<AgentAttachmentFile>> {
  reads.push(request)
  const file = FILES[request.attachmentId]
  if (!file) return { ok: false, code: 'invalid', message: 'gone' }
  const ext = file.name.split('.').pop()!.toLowerCase()
  if (!request.accept.includes(ext)) return { ok: false, code: 'unsupported', message: 'no' }
  return { ok: true, value: { name: file.name, bytes: file.bytes.slice() } }
}

function design(kind?: ArtboardDocument['kind']): ArtboardDocument {
  const doc = createDocument({ name: 'Poster', width: 1920, height: 1080 })
  if (kind) doc.kind = kind
  doc.pages[0]!.elements = [
    Object.assign(createImage({ src: '', x: 0, y: 0, width: 600, height: 400 }), { id: 'photo' }),
  ]
  return doc
}

async function open(doc: ArtboardDocument) {
  editor.loadDoc(doc)
  const agent = createArtboardAgentSurface({ readAttachment })
  const begun = await agent.beginRun({ runId: 'r', attachmentIds: IDS })
  if (!begun.ok) throw new Error(begun.message)
  return async (ops: unknown[]) => {
    const reply = await agent.execute({
      runId: 'r',
      call: { id: 'c', name: 'design_apply', input: { ops } },
    })
    if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
    return { ...reply.value, out: JSON.parse(reply.value.output) as Record<string, any> }
  }
}

const element = (id: string) =>
  editor.doc.pages[0]!.elements.find((el) => el.id === id) as ImageElement | MediaElement

beforeAll(() => registerVideoOps())
beforeEach(() => {
  reads.length = 0
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }))
})
afterEach(() => vi.unstubAllGlobals())

describe("the user's attached files in design_apply", () => {
  it('an attached picture fills an image element and a page background', async () => {
    const apply = await open(design())
    const done = await apply([
      { op: 'updateElement', id: 'photo', set: { src: ref('id-logo') } },
      { op: 'setBackground', page: 0, picture: { src: ref('id-logo') } },
    ])
    expect(done.isError, done.output).toBeFalsy()
    const src = `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`
    expect(element('photo')).toMatchObject({ type: 'image', src })
    expect(editor.doc.pages[0]!.backgroundImage).toMatchObject({ src })
    // one file named twice is read once
    expect(reads).toHaveLength(1)
    expect(reads[0]).toMatchObject({ runId: 'r', attachmentId: 'id-logo' })
  })

  it('an attached video becomes a video element with its length', async () => {
    const apply = await open(design('video'))
    const done = await apply([
      {
        op: 'addElement',
        page: 0,
        element: { type: 'image', id: 'hero', src: ref('id-clip'), width: 1920, height: 1080 },
      },
    ])
    expect(done.isError, done.output).toBeFalsy()
    expect(element('hero')).toMatchObject({
      type: 'media',
      kind: 'video',
      mimeType: 'video/mp4',
      duration: 1000,
    })
    expect((element('hero') as MediaElement).src.startsWith('data:video/mp4;base64,')).toBe(true)
  })

  it('an attached sound becomes an audio element in a deck', async () => {
    const apply = await open(design('deck'))
    const done = await apply([{ op: 'updateElement', id: 'photo', set: { src: ref('id-song') } }])
    expect(done.isError, done.output).toBeFalsy()
    expect(element('photo')).toMatchObject({
      type: 'media',
      kind: 'audio',
      mimeType: 'audio/mpeg',
      duration: 3000,
    })
    expect(element('photo')).not.toHaveProperty('cropX')
  })

  it('a video refuses an attached sound in src and names addAudioClip', async () => {
    const apply = await open(design('video'))
    const before = editor.doc
    const done = await apply([{ op: 'updateElement', id: 'photo', set: { src: ref('id-song') } }])
    expect(done.isError).toBe(true)
    expect(done.out.failure).toMatchObject({ index: 0, op: 'updateElement' })
    expect(done.out.failure.error).toContain('addAudioClip')
    expect(editor.doc).toBe(before)
  })

  it('addAudioClip puts an attached sound on a lane', async () => {
    const apply = await open(design('video'))
    const done = await apply([{ op: 'addAudioClip', file: ref('id-song'), id: 'v1' }])
    expect(done.isError, done.output).toBeFalsy()
    expect(editor.doc.audio).toEqual([
      expect.objectContaining({ id: 'v1', track: 'voice', name: 'Song', duration: 3000 }),
    ])
    expect(editor.doc.audio![0]!.src.startsWith('data:audio/mpeg;base64,')).toBe(true)
    expect(reads[0]!.accept).not.toContain('png')
  })

  it('an attachment the run does not have refuses the batch', async () => {
    const apply = await open(design())
    const before = editor.doc
    const done = await apply([
      { op: 'updateElement', id: 'photo', set: { alt: 'Logo' } },
      { op: 'updateElement', id: 'photo', set: { src: 'attachment:9' } },
    ])
    expect(done.isError).toBe(true)
    expect(done.out.failure).toMatchObject({ index: 1, op: 'updateElement' })
    expect(done.out.failure.error).toContain('not a file attached to this message')
    expect(editor.doc).toBe(before)
    expect(reads).toHaveLength(0)
  })

  it('a file that is no picture refuses the batch', async () => {
    const apply = await open(design())
    const before = editor.doc
    const done = await apply([{ op: 'updateElement', id: 'photo', set: { src: ref('id-fake') } }])
    expect(done.isError).toBe(true)
    expect(done.out.failure.error).toContain('is not a PNG, JPEG or WebP picture')
    expect(editor.doc).toBe(before)
  })
})
