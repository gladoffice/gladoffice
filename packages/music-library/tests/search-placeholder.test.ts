// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/svelte'
import { expect, it, vi } from 'vitest'
import MusicLibrary from '../src/MusicLibrary.svelte'
import { FakePlayer } from './fake-player.svelte'
import { diskFiles } from './served'

it('the search placeholder uses the short label at phone width', async () => {
  const view = render(MusicLibrary, {
    props: {
      lang: 'en',
      files: diskFiles(),
      player: new FakePlayer(),
      onOpen: vi.fn(),
      onClose: vi.fn(),
    },
  })
  try {
    const search = await view.findByRole('searchbox')
    expect(search.getAttribute('placeholder')).toBe(
      'Search by name, mood, use, instrument or country',
    )
    vi.stubGlobal('innerWidth', 390)
    await fireEvent.resize(window)
    expect(search.getAttribute('placeholder')).toBe('Search music')
  } finally {
    vi.unstubAllGlobals()
    cleanup()
  }
})
