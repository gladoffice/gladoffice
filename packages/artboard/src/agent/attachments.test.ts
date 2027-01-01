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

const PNG = fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
)
const fixture = (name: string) =>
  new Uint8Array(
    readFileSync(join(__dirname, '../../../../e2e/fixtures/conversion-matrix/viewers', name)),
  )
const MP4 = fixture('clip.mp4')
/** a playable MP3 (the conversion matrix's tone) */
const MP3 = fixture('tone.mp3')
const FILES: Record<string, AgentAttachmentFile> = {
  'id-logo': { name: 'logo.png', bytes: PNG },
  'id-clip': { name: 'clip.mp4', bytes: MP4 },
  'id-song': { name: 'Song.mp3', bytes: MP3 },
  'id-fake': { name: 'fake.png', bytes: new TextEncoder().encode('<svg/>') },
  // an ID3 header and no audio frames: not a sound anyone can play
  'id-broken': {
    name: 'broken.mp3',
    bytes: Uint8Array.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]),
  },
  // sound only, named as a video: no picture to show
  'id-soundonly': { name: 'voice.mp4', bytes: MP3 },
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
  await agent.inspect({})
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

  it('another picture in place of a generated one drops the mark of the AI', async () => {
    const doc = design()
    doc.pages[0]!.elements[0]!.extensions = {
      'com.example.planner': 1,
      'com.gladoffice.generated': { by: 'OpenAI', model: 'm-1' },
    }
    const apply = await open(doc)
    const set = { src: ref('id-logo') }
    const done = await apply([{ op: 'updateElement', id: 'photo', set }])
    expect(done.isError, done.output).toBeFalsy()
    expect(element('photo').extensions).toEqual({ 'com.example.planner': 1 })
  })

  it('an edit that lands once Slide Master view is open is refused', async () => {
    const apply = await open(design('deck'))
    vi.stubGlobal('createImageBitmap', async () => {
      editor.enterMasterView()
      return { width: 1, height: 1, close() {} }
    })
    const image = { type: 'image', src: ref('id-logo'), width: 90, height: 90 }
    await expect(apply([{ op: 'addElement', page: 0, element: image }])).rejects.toThrow(
      /^forbidden: Close Slide Master view/,
    )
    editor.closeMasterView()
    expect(editor.doc.pages[0]!.elements).toHaveLength(1)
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
      duration: expect.any(Number),
    })
    expect((element('photo') as MediaElement).duration).toBeGreaterThan(0)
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

  it('a video refuses an embedded sound in src as it refuses an attached one', async () => {
    const apply = await open(design('video'))
    const before = editor.doc
    const src = `data:audio/mpeg;base64,${Buffer.from(MP3).toString('base64')}`
    for (const op of [
      { op: 'updateElement', id: 'photo', set: { src } },
      { op: 'addElement', page: 0, element: { type: 'image', src, width: 100, height: 100 } },
    ]) {
      const done = await apply([op])
      expect(done.isError).toBe(true)
      expect(done.out.failure.error).toContain('addAudioClip')
    }
    expect(editor.doc).toBe(before)
  })

  it('a sound or video the container reader cannot use refuses the batch', async () => {
    const apply = await open(design('deck'))
    const before = editor.doc
    const broken = await apply([
      { op: 'updateElement', id: 'photo', set: { src: ref('id-broken') } },
    ])
    expect(broken.out.failure.error).toContain('"broken.mp3" is not a sound file this reads')
    const soundOnly = await apply([
      { op: 'updateElement', id: 'photo', set: { src: ref('id-soundonly') } },
    ])
    expect(soundOnly.out.failure.error).toContain('"voice.mp4" is not a video file this reads')
    expect(editor.doc).toBe(before)
    const video = await open(design('video'))
    const clip = await video([{ op: 'addAudioClip', file: ref('id-broken') }])
    expect(clip.isError).toBe(true)
    expect(clip.output).toContain('is not a sound file this reads')
    expect(editor.doc.audio ?? []).toEqual([])
  })

  it('addAudioClip puts an attached sound on a lane', async () => {
    const apply = await open(design('video'))
    const done = await apply([{ op: 'addAudioClip', file: ref('id-song'), id: 'v1' }])
    expect(done.isError, done.output).toBeFalsy()
    expect(editor.doc.audio).toEqual([
      expect.objectContaining({ id: 'v1', track: 'voice', name: 'Song', src: expect.any(String) }),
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
