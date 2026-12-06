// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { stripTheme } from '../../../fly-through/strip/themes'
import { locale } from '../../../i18n/locale.svelte'
import { editor } from '../../../store/editorStore.svelte'
import { createDocument } from '../../../utils/factory'
import { stubBrowser } from '../../test-editor'
import { rows } from '../../../../tests/select'

import Panel from './Panel.svelte'

const lib = vi.hoisted(() => ({
  assets: async (): Promise<{ id: string; name: string }[]> => [],
}))
vi.mock('./library', () => ({
  libraryAssets: () => lib.assets(),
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
  const { container } = render(Panel, { props: { target: {}, stop: undefined } })
  const offered = rows(container.querySelector('[data-strip-theme]')!)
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
    expect(offered.find((o) => o.label === name)?.value).toBe(id)
})

// third review of names first: a late list of the language left behind names nothing
it("the heroes keep the names of the interface language's list when an older one comes late", async () => {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.flyThrough = { kind: 'strip', theme: 'park' }
  editor.loadDoc(doc)
  const hero = stripTheme('park').heroes[0]!
  let lateFrench: ((list: { id: string; name: string }[]) => void) | undefined
  lib.assets = () =>
    locale.current === 'fr'
      ? new Promise((resolve) => (lateFrench = resolve))
      : Promise.resolve([{ id: hero, name: 'Runner' }])
  const { container } = render(Panel, { props: { target: {}, stop: undefined } })
  const button = () => container.querySelector(`[data-strip-hero="${hero}"]`)!
  try {
    await vi.waitFor(() => expect(button().getAttribute('title')).toBe('Runner'))
    locale.current = 'fr'
    flushSync()
    locale.current = 'en'
    flushSync()
    await tick()
    lateFrench!([{ id: hero, name: 'Coureur' }])
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(button().getAttribute('title')).toBe('Runner')
  } finally {
    locale.current = 'en'
    lib.assets = async () => []
  }
})
