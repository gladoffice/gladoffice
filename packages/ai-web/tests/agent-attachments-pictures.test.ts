// SPDX-License-Identifier: Apache-2.0
// docs/spec/ai-local-attachments.md, Pictures. Node has no canvas: PNG, JPEG and WebP
// pass unchanged; the browser redraws them (E2E).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { createAgentAttachmentRegistry, createAttachmentSkill } from '../src/agent-attachments'

const png = new Uint8Array(
  readFileSync(
    fileURLToPath(new URL('../../pdf2docx/ocr-helper/fixtures/smoke-en.png', import.meta.url)),
  ),
)
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
const call = (index: number) => ({ id: 'read', name: 'read_attachment', input: { index } })

function setup(ocr: boolean, files: File[]) {
  const recognize = vi.fn(async () => 'THE QUICK BROWN FOX')
  const registry = createAgentAttachmentRegistry('session', {
    ocr: () => (ocr ? { languages: ['eng'] } : null),
    backends: { recognizer: async () => ({ recognize, terminate: () => {} }) },
  })
  const references = registry.register(files)
  const capture = registry.capture(
    'session',
    references.map((reference) => reference.id),
  )
  const skill = createAttachmentSkill(references, capture, () => true)
  return { registry, references, capture, skill, recognize }
}

describe('picture attachments', () => {
  it('a picture attachment registers without OCR and its bytes reach an editor tool', async () => {
    const { capture, references, registry } = setup(false, [
      new File([png], 'signature.png', { type: 'image/png' }),
    ])
    expect(references).toMatchObject([{ name: 'signature.png', picture: true }])
    expect(capture.ocr).toBe(false)
    const read = await capture.file(references[0]!.id, ['png', 'jpg'])
    expect(read.ok && read.bytes).toEqual(png)
    registry.dispose()
  })

  it('read_attachment shows a picture as an image, without OCR text when OCR is off', async () => {
    const { skill, recognize, registry } = setup(false, [
      new File([png], 'photo.png', { type: 'image/png' }),
    ])
    expect(skill.buildContext!()).toContain('"picture":true')
    const result = await skill.executeTool!(call(0))
    expect(result).toMatchObject({
      images: [{ base64: base64(png), mime: 'image/png' }],
      mutated: false,
    })
    expect(result.isError).toBeFalsy()
    expect(result.output).toContain('Picture "photo.png" (attached as an image).')
    expect(result.output).toContain('OCR) is off')
    expect(recognize).not.toHaveBeenCalled()
    registry.dispose()
  })

  it('with OCR on a picture also brings its recognized text', async () => {
    const { skill, recognize, registry } = setup(true, [
      new File([png], 'photo.png', { type: 'image/png' }),
    ])
    const result = await skill.executeTool!(call(0))
    expect(result.images).toHaveLength(1)
    expect(result.output).toContain('THE QUICK BROWN FOX')
    expect(recognize).toHaveBeenCalledTimes(1)
    registry.dispose()
  })

  it('a picture whose bytes are not a picture fails explicitly', async () => {
    const { skill, registry } = setup(false, [
      new File(['not a picture'], 'photo.png', { type: 'image/png' }),
      // BMP needs a canvas to become PNG; without one it cannot be sent
      new File([new Uint8Array([0x42, 0x4d, 0, 0])], 'old.bmp', { type: 'image/bmp' }),
    ])
    for (const index of [0, 1]) {
      const result = await skill.executeTool!(call(index))
      expect(result).toMatchObject({ isError: true, mutated: false })
      expect(result.images).toBeUndefined()
      expect(result.output).toContain('could not be read')
    }
    registry.dispose()
  })
})
