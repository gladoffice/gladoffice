// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, type Locator } from '@playwright/test'
import { repoRoot } from '../helpers'
import type { At, Session } from './session'

/** A note of the first systems chosen with a press on its head. */
async function choose({ root, pick }: At) {
  const heads = root.locator('.music-system-svg').first().locator('.vf-notehead')
  const at = pick(1000) / 1000
  // the edit before may still take notes away between the count and the press
  await expect(async () => {
    await heads.nth(Math.floor(at * (await heads.count()))).click({ force: true, timeout: 2_000 })
  }).toPass({ timeout: 60_000 })
}
const key = (keys: string[]) => async (at: At) => {
  await choose(at)
  await at.page.keyboard.press(keys[at.pick(keys.length)]!)
}

export const music: Session = {
  kind: 'music',
  name: 'session.gladmusic',
  bytes: () => readFileSync(resolve(repoRoot, 'fixtures/music/morning-light.gladmusic')),
  ready: async (_page, root) =>
    expect(root.locator('.music-render-state')).toHaveText('Ready', { timeout: 120_000 }),
  edits: {
    pitch: [10, key(['ArrowUp', 'ArrowDown', 'Control+ArrowUp', 'Control+ArrowDown'])],
    write: [6, key(['a', 'c', 'e', 'g', 'b'])],
    length: [3, key(['3', '4', '5'])],
    erase: [3, key(['Delete'])],
    copy: [
      2,
      async (at) => {
        await key(['Control+c'])(at)
        await key(['Control+v'])(at)
      },
    ],
  },
  // the engraved notes: their places and the words around them
  shows: (_page, root) =>
    // a page editor's root is no frame
    (root as Locator).evaluate((editor) =>
      [...editor.querySelectorAll('.music-system-svg')]
        .map((system) =>
          [...system.querySelectorAll('.vf-notehead, .vf-stavenote text, .vf-rest')]
            .map((note) => {
              const box = (note as SVGGraphicsElement).getBBox()
              return `${Math.round(box.x)},${Math.round(box.y)}${note.textContent}`
            })
            .join(' '),
        )
        .join('\n'),
    ),
}
