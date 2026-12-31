// SPDX-License-Identifier: Apache-2.0
// The editor's parts that load on first use stay out of its first open (docs/spec/svg-editor.md,
// Lazy; quality.md, Budgets), and appear once they have arrived.
import { fireEvent } from '@testing-library/svelte'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountApp, stubCanvasLayout } from './hooks/test/app-testing'
import { SRC, staticGraph } from './hooks/test/static-graph'
import { enLate } from './i18n/en-late'
import { handleKit, layerMenu, timeline } from './lazy-parts'
import { createPath } from './model/factories'
import { enterMode } from './store/mode'

beforeEach(stubCanvasLayout)
afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

/** Waits for a cold import (the first in this file) and draws again. */
const arrived = (check: () => void) =>
  vi.waitFor(
    () => {
      flushSync()
      check()
    },
    { timeout: 20_000 },
  )

describe('lazy parts', { timeout: 30_000 }, () => {
  it('no first-use part is in the first open', () => {
    const graph = staticGraph(join(SRC, 'mount.ts'))
    expect(graph.has('lazy-parts.ts')).toBe(true)
    for (const part of [
      'hooks/handles-kit.ts',
      'model/shape-handles.ts',
      'components/CanvasStage/ShapeHandlesOverlay.svelte',
      'components/CanvasStage/NodeEditOverlay.svelte',
      'components/CanvasStage/ArtboardOverlay.svelte',
      'components/CanvasStage/SnapGuides.svelte',
      'model/artboards.ts',
      'io/export-part.ts',
      'io/drawn-bounds.ts',
      'components/PropertiesPanel/PathSection.svelte',
      'components/PropertiesPanel/MarkerFields.svelte',
      'components/PropertiesPanel/ForeignSection.svelte',
      'components/PropertiesPanel/BoneSection.svelte',
      'components/PropertiesPanel/ShapeSection.svelte',
      'components/CanvasStage/ShapeAdjustHandles.svelte',
      'components/Toolbar/ShapesGallery.svelte',
      'components/LayersPanel/LayerContextMenu.svelte',
      'components/CanvasStage/TextEditBox.svelte',
      'components/CurveEditor/CurveEditor.svelte',
      'components/Timeline/Timeline.svelte',
      'components/Timeline/TransportBar.svelte',
      'components/Timeline/helpers.ts',
      'store/bone-actions.ts',
      'store/bone-commands.ts',
      'bones/edit.ts',
      'store/insert-asset.ts',
      'store/path-ops-actions.ts',
    ])
      expect(graph.has(part), part).toBe(false)
  })

  it('the English of late parts loads with them, and no first word is among it', () => {
    const graph = staticGraph(join(SRC, 'mount.ts'))
    expect(graph.has('i18n/en-late.ts')).toBe(false)
    const late = Object.keys(enLate)
    const wrong: string[] = []
    for (const file of readdirSync(SRC, { recursive: true, encoding: 'utf8' })) {
      const path = file.replaceAll('\\', '/')
      if (!/\.(?:ts|svelte)$/.test(path) || /\.test\.ts$|\/test\/|^i18n\//.test(path)) continue
      const source = readFileSync(join(SRC, path), 'utf8')
      const named =
        [...source.matchAll(/['"`]([\w-]+(?:\.[\w-]+)+)['"`]/g)].some(
          ([, key]) => key! in enLate,
        ) ||
        [...source.matchAll(/`([\w-]+(?:\.[\w-]*)+)\$\{/g)].some(([, start]) =>
          late.some((key) => key.startsWith(start!)),
        )
      if (named && !/^\s*import '[./]+\/i18n\/en-late'$/m.test(source)) wrong.push(path)
    }
    expect(wrong).toEqual([])
  })

  it("a rectangle's handles and Properties section load with the first selected rectangle", async () => {
    const { editor, view, viewport } = mountApp()
    expect(handleKit.component).toBeUndefined()
    editor.selection.select(['a'])
    flushSync()
    await arrived(() => {
      expect(viewport.querySelector('.shape-handle[data-shape-handle="rect-size"]')).not.toBeNull()
      expect(view.queryByRole('spinbutton', { name: 'Radius X' })).not.toBeNull()
    })
    expect(handleKit.component).toBeDefined()
  })

  it("the Node tool's points load with its first use", async () => {
    const { editor, key, viewport } = mountApp([createPath({ id: 'p', d: 'M10 10 L60 10 L60 60' })])
    editor.selection.select(['p'])
    key({ key: 'n' })
    expect(editor.tool.active).toBe('node')
    await arrived(() =>
      expect(viewport.querySelector('.node-edit-overlay [data-anchor]')).not.toBeNull(),
    )
  })

  it('the timeline loads with the first Animate mode, never in Design mode', async () => {
    const { editor, view } = mountApp()
    expect(view.container.querySelector('.timeline-dock')).toBeNull()
    expect(timeline.component).toBeUndefined()
    enterMode(editor, 'animate')
    await arrived(() => expect(view.container.querySelector('.timeline-dock')).not.toBeNull())
    enterMode(editor, 'design')
    flushSync()
    expect(view.container.querySelector('.timeline-dock')).toBeNull()
  })

  it('the canvas layer menu loads with the first right-click', async () => {
    const { editor, view, viewport } = mountApp()
    expect(layerMenu.component).toBeUndefined()
    fireEvent.contextMenu(viewport.querySelector('[data-node-id="a"]')!, {
      clientX: 20,
      clientY: 20,
    })
    flushSync()
    expect(editor.selection.selectedIds).toEqual(['a'])
    await arrived(() => expect(view.getByRole('menu').textContent).toContain('Duplicate'))
  })
})
