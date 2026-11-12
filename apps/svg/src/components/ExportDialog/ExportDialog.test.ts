// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render } from '@testing-library/svelte'
import { describe, expect, it, vi } from 'vitest'
import { createDefaultProject } from '../../model/factories'
import { Editor, editorContext } from '../../store/editor.svelte'
import ExportDialog from './ExportDialog.svelte'

describe('ExportDialog', () => {
  it('offers animated SVG, static SVG, PNG and Lottie', () => {
    const { container } = render(ExportDialog, {
      props: { project: createDefaultProject(), currentTime: 0, onClose: () => undefined },
      context: editorContext(new Editor()),
    })

    const tabs = [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)
    expect(tabs).toEqual(['Animated SVG', 'Static SVG', 'PNG', 'Lottie'])
  })

  it('saves an export through the shell', async () => {
    const exportFile = vi.fn(async () => true)
    const editor = new Editor({
      host: { request: () => undefined, pickFile: async () => null, exportFile },
    })
    const project = { ...createDefaultProject(), name: 'Logo' }
    const { container } = render(ExportDialog, {
      props: { project, currentTime: 0, onClose: () => undefined },
      context: editorContext(editor),
    })

    await fireEvent.click(container.querySelector<HTMLButtonElement>('.export-action-primary')!)
    await vi.waitFor(() => expect(exportFile).toHaveBeenCalledOnce())
    const [file] = exportFile.mock.calls[0] as unknown as [
      { name: string; mimeType: string; bytes: Uint8Array },
    ]
    expect(file.name).toBe('Logo.svg')
    expect(file.mimeType).toBe('image/svg+xml')
    expect(new TextDecoder().decode(file.bytes)).toMatch(/^<svg[\s>]/)
    expect(new TextDecoder().decode(file.bytes)).not.toContain('gladoffice')
  })
})
