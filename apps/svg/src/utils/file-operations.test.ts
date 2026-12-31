// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { toDotLottie } from '../dotlottie'
import { exportLottie } from '../io/lottie-export'
import { readSvgFile } from '../io/svg-file'
import { createBlankProject, createDefaultProject } from '../model/factories'
import { Editor, type EditorHost } from '../store/editor.svelte'
import { importLottieDocument } from './file-operations'

function lottieFile(): { name: string; bytes: Uint8Array } {
  const project = createDefaultProject()
  const target = project.rootIds[0]!
  const animated = {
    ...project,
    tracks: [
      {
        id: 'fade',
        nodeId: target,
        property: 'opacity' as const,
        keyframes: [
          { id: 'a', time: 0, value: 1, easing: { kind: 'linear' as const } },
          { id: 'b', time: 1000, value: 0, easing: { kind: 'linear' as const } },
        ],
      },
    ],
  }
  return {
    name: 'motion.json',
    bytes: new TextEncoder().encode(JSON.stringify(exportLottie(animated).lottie)),
  }
}

function editorWith(host: Partial<EditorHost>): Editor {
  const editor = new Editor({
    host: {
      request: () => undefined,
      exportFile: async () => false,
      pickFile: async () => lottieFile(),
      ...host,
    },
  })
  editor.document.replaceProject(createBlankProject(), true)
  return editor
}

describe('Import Lottie', () => {
  it('opens the Lottie as a new SVG document and leaves this one alone', async () => {
    const openNew = vi.fn()
    const editor = editorWith({ openNew })
    const before = editor.document.project
    await importLottieDocument(editor)

    expect(editor.document.project).toBe(before)
    expect(editor.document.isDirty()).toBe(false)
    expect(openNew).toHaveBeenCalledOnce()
    const file = openNew.mock.calls[0]![0] as { name: string; bytes: Uint8Array; mimeType: string }
    expect(file).toMatchObject({ name: 'motion.svg', mimeType: 'image/svg+xml' })
    const opened = readSvgFile(new TextDecoder().decode(file.bytes), file.name)
    expect(opened.fromMetadata).toBe(true)
    expect(opened.project.tracks).toHaveLength(1)
  })

  it('Import Lottie opens the first animation of a .lottie file', async () => {
    const openNew = vi.fn()
    const json = JSON.parse(new TextDecoder().decode(lottieFile().bytes)) as {
      op: number
      fr: number
    }
    const pickFile = vi.fn(async () => ({
      name: 'motion.lottie',
      bytes: toDotLottie([
        { id: 'first', json },
        { id: 'second', json: { ...json, op: 1 } },
      ]),
    }))
    const editor = editorWith({ openNew, pickFile })
    await importLottieDocument(editor)

    expect(pickFile).toHaveBeenCalledWith(['.json', '.lottie', '.zip'])
    expect(openNew).toHaveBeenCalledOnce()
    const file = openNew.mock.calls[0]![0] as { name: string; bytes: Uint8Array }
    expect(file.name).toBe('motion.svg')
    const opened = readSvgFile(new TextDecoder().decode(file.bytes), file.name)
    // the first animation, not the one-frame second
    expect(opened.project.duration).toBe((json.op / json.fr) * 1000)
    expect(opened.project.tracks).toHaveLength(1)
  })

  it('replaces this document, undoably, when the host cannot open a new one', async () => {
    const editor = editorWith({})
    const before = editor.document.project
    // a zoom by hand on the open canvas: the imported drawing comes up fitted, in Animate
    const fitHandler = vi.fn(() => ({ zoom: 0.42, panX: 0, panY: 0 }))
    editor.viewport.fitHandler = fitHandler
    editor.viewport.setViewport(3, 40, -60)
    await importLottieDocument(editor)

    // fit width & height, never Fit width (the drawing must not run below the canvas)
    expect(fitHandler).toHaveBeenLastCalledWith('page')
    expect(editor.viewport.zoom).toBe(0.42)
    expect(editor.mode.mode).toBe('animate')
    expect(editor.document.project).not.toBe(before)
    expect(editor.document.project.tracks).toHaveLength(1)
    expect(editor.document.isDirty()).toBe(true)
  })
})
