// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Living Photo with its switch off (docs/spec/living-photo.md, 1 and 4.1): no entry point
// shows and the panel is not a part of the editor.
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { editor } from '../../../store/editorStore.svelte'
import { createImage } from '../../../utils/factory'
import { overlays } from '../../overlays.svelte'
import { ui } from '../../uiState.svelte'
import { openCanvasMenu } from '../../canvas/contextMenu'
import { lazyParts } from '../../lazy-parts'
import { closeEditor, openEditor, stubBrowser } from '../../test-editor'
import { openLivingPanel } from '../living-open'

vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: false,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_LIVING: false,
}))

beforeAll(stubBrowser)
afterEach(() => {
  overlays.menu = null
  closeEditor()
})

it('with the switch off no entry point shows', async () => {
  await openEditor([
    createImage({ id: 'p', src: 'data:image/png;base64,cGhvdG8=', naturalAspect: 4 / 3 }),
  ])
  editor.select(['p'])
  flushSync()
  await tick()
  flushSync()
  // the toolbar has Remove background but no Living Photo
  expect(document.querySelector('[data-remove-background-open]')).not.toBeNull()
  expect(document.querySelector('[data-command="image.living"]')).toBeNull()
  // the context menu has Edit image but no Living Photo…
  openCanvasMenu(10, 10, 'p')
  const labels = (overlays.menu?.items ?? []).flatMap((i) =>
    typeof i === 'object' && 'label' in i ? [i.label] : [],
  )
  expect(labels).toContain('Edit image')
  expect(labels).not.toContain('Living Photo…')
  // nothing opens the panel, and the editor has no panel to load
  openLivingPanel('p')
  expect(editor.activePanel).not.toBe('living')
  expect(ui.living).toBeNull()
  expect(lazyParts.living).toBeNull()
  expect(lazyParts.livingOverlay).toBeNull()
})
