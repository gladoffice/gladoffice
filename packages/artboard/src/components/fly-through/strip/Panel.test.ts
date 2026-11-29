// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { render } from '@testing-library/svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { editor } from '../../../store/editorStore.svelte'
import { createDocument } from '../../../utils/factory'
import { stubBrowser } from '../../test-editor'

import Panel from './Panel.svelte'

vi.mock('./library', () => ({
  libraryAssets: async () => [],
  readAsset: async () => undefined,
  searchPieces: async () => [],
}))

beforeAll(stubBrowser)
afterEach(() => document.body.replaceChildren())

it('the picker lists a new theme by its name', () => {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.flyThrough = { kind: 'strip', theme: 'park' }
  editor.loadDoc(doc)
  const { getByRole } = render(Panel, { props: { target: {}, stop: undefined } })
  for (const [name, id] of [
    ['Running track', 'track'],
    ['City street', 'street'],
    ['Snowy town', 'snow-town'],
    ['Ski slope', 'ski-slope'],
    ['Ski-jump hill', 'ski-jump'],
    ['Winter forest', 'snow-forest'],
    ['Alpine ridge', 'alpine'],
    ['Dirt track', 'dirt-track'],
    ['Swimming pool', 'pool'],
    ['Gymnasium', 'gym'],
    ['Beach', 'beach'],
    ['Open-water surf', 'surf-sea'],
  ] as const)
    expect((getByRole('option', { name }) as HTMLOptionElement).value).toBe(id)
})
