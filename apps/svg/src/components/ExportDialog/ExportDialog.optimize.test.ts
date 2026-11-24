// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, waitFor } from '@testing-library/svelte'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefaultProject } from '../../model/factories'
import type { Project } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import { OPTIMIZE_OPTIONS_KEY, OPTIMIZE_PLUGINS } from '../../io/svg-optimize-options'
import { optimizeEnglish } from '../../i18n/optimize/en'
import ExportDialog from './ExportDialog.svelte'

const loaded = vi.hoisted(() => ({ optimizer: 0 }))
vi.mock('../../io/svg-optimize', async (actual) => {
  loaded.optimizer += 1
  return await actual<typeof import('../../io/svg-optimize')>()
})

function animated(): Project {
  const project = { ...createDefaultProject(), name: 'Logo' }
  return {
    ...project,
    tracks: [
      {
        id: 'fade',
        nodeId: project.rootIds[0]!,
        property: 'opacity',
        keyframes: [
          { id: 'a', time: 0, value: 1, easing: { kind: 'linear' } },
          { id: 'b', time: 1000, value: 0, easing: { kind: 'linear' } },
        ],
      },
    ],
  }
}

function open(project: Project) {
  const exportFile = vi.fn(async (_file: { name: string; bytes: Uint8Array }) => true)
  const editor = new Editor({
    host: {
      request: () => undefined,
      pickFile: async () => null,
      exportFile,
      documentName: () => 'Logo',
    },
  })
  const view = render(ExportDialog, {
    props: { project, currentTime: 0, onClose: () => undefined },
    context: editorContext(editor),
  })
  const tab = (label: string) =>
    [...view.container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (button) => button.textContent === label,
    )!
  const checkbox = (plugin: string) =>
    view.container.querySelector<HTMLInputElement>(`[data-plugin="${plugin}"] input`)!
  return { ...view, exportFile, tab, checkbox }
}

const WAIT = { timeout: 20_000 }

beforeEach(() => localStorage.clear())

describe('the Optimized SVG tab', () => {
  it('every plugin offered has a label and a tip', () => {
    for (const { id } of OPTIMIZE_PLUGINS) {
      expect(optimizeEnglish, id).toHaveProperty([`export.optimize.plugin.${id}`])
      expect(optimizeEnglish, id).toHaveProperty([`export.optimize.plugin.${id}Hint`])
    }
  })

  it('the tab loads SVGO only when chosen and downloads the optimized file', async () => {
    const dialog = open(animated())
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(loaded.optimizer).toBe(0)
    await fireEvent.click(dialog.tab('Optimized SVG'))
    await waitFor(() => expect(dialog.checkbox('cleanupIds')).toBeTruthy(), WAIT)
    expect(loaded.optimizer).toBe(1)
    expect(dialog.container.querySelector('.export-filename-field input')).toHaveProperty(
      'value',
      'Logo-optimized.svg',
    )
    expect(dialog.container.textContent).toContain('reopening it loses the timeline')
    const download = [...dialog.container.querySelectorAll('footer button')].find(
      (button) => button.textContent === 'Download',
    )!
    await fireEvent.click(download)
    await waitFor(() => expect(dialog.exportFile).toHaveBeenCalled(), WAIT)
    const file = dialog.exportFile.mock.calls[0]![0]
    expect(file.name).toBe('Logo-optimized.svg')
    const svg = new TextDecoder().decode(file.bytes)
    expect(svg).toContain('@keyframes')
    expect(svg).not.toMatch(/gladoffice|data-name/)
  }, 30_000)

  it('the choices are remembered and Reset to defaults restores them', async () => {
    const first = open(animated())
    await fireEvent.click(first.tab('Optimized SVG'))
    await waitFor(() => expect(first.checkbox('removeTitle')).toBeTruthy(), WAIT)
    expect(first.checkbox('removeTitle').checked).toBe(false)
    await fireEvent.click(first.checkbox('removeTitle'))
    expect(JSON.parse(localStorage.getItem(OPTIMIZE_OPTIONS_KEY)!).plugins.removeTitle).toBe(true)
    first.unmount()

    const second = open(animated())
    await fireEvent.click(second.tab('Optimized SVG'))
    await waitFor(() => expect(second.checkbox('removeTitle')).toBeTruthy(), WAIT)
    expect(second.checkbox('removeTitle').checked).toBe(true)
    const reset = [...second.container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Reset to defaults',
    )!
    await fireEvent.click(reset)
    expect(second.checkbox('removeTitle').checked).toBe(false)
    expect(second.checkbox('collapseGroups').checked).toBe(false)
    expect(second.checkbox('cleanupIds').checked).toBe(true)
  }, 30_000)
})
