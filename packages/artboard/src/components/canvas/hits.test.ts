// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it } from 'vitest'
import { createLightField } from '../../lightfield/insert'
import { posterKey } from '../../lightfield/poster'
import { editor } from '../../store/editorStore.svelte'
import { closeEditor, cmd, drag, nodeOf, openEditor, stubBrowser } from '../test-editor'

beforeAll(stubBrowser)
afterEach(closeEditor)

it('a light field marked as a ground takes no canvas hits and one without deco does', async () => {
  const field = createLightField({ width: 640, height: 360 })
  field.poster = 'data:image/png;base64,AAAA'
  field.posterOf = posterKey(field)
  const ground = { ...field, id: 'ground', deco: 'ground' as const }
  await openEditor([ground, field])
  expect(nodeOf(ground.id).style.pointerEvents).toBe('none')
  expect(nodeOf(field.id).style.pointerEvents).toBe('')
  // Cross into the two overlapping fields from the empty canvas.
  drag(cmd('canvas.marquee')!, { x: 700, y: 400 }, { x: 600, y: 300 })
  expect(editor.selection).toEqual([field.id])
})
