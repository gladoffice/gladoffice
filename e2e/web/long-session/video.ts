// SPDX-License-Identifier: Apache-2.0
// A video of two scenes: its timeline's bars, clips, keyframes, captions and scenes.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Locator } from '@playwright/test'
import { createMedia } from '../../../packages/artboard/src/media/media'
import {
  createDocument,
  createPage,
  createShape,
  createText,
} from '../../../packages/artboard/src/utils/factory'
import { gladBytes } from '../glad-file'
import { measure, repoRoot, type EditorRoot } from '../helpers'
import { drawn, ordinary, ready } from './artboard'
import { drag, still, type At, type Session } from './session'

const line = (root: EditorRoot) => root.locator('[data-video-timeline]')
const scenes = (root: EditorRoot) => line(root).locator('[data-scene]')

/** One of `all`, in sight; undefined when there is none. */
async function one({ root, pick }: At, all: string): Promise<Locator | undefined> {
  const found = line(root).locator(all)
  const count = await found.count()
  if (!count) return undefined
  const it = found.nth(pick(count))
  await it.scrollIntoViewIfNeeded()
  return it
}
/** `handle` taken a second at most to either side. */
const pull = (handle: string) => async (at: At) => {
  const it = await one(at, handle)
  if (!it) return
  const box = await measure(it)
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await drag(at.page, [x, y], [x + at.pick(160) - 80, y])
}
const press = (on: string, keys: string[]) => async (at: At) => {
  await (await one(at, on))?.press(keys[at.pick(keys.length)]!)
}
const SIDEWAYS = ['ArrowLeft', 'ArrowRight', 'Shift+ArrowRight', 'Alt+ArrowLeft', 'Alt+ArrowRight']

export const video: Session = {
  kind: 'design',
  title: 'video',
  name: 'session-video.glad',
  bytes() {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Session' })
    const clip = readFileSync(resolve(repoRoot, 'fixtures/generated/clip.webm'))
    const steps = [
      { offset: 0, x: 0 },
      { offset: 1, x: 300 },
    ]
    const first = {
      ...createPage(),
      advanceAfter: 5000,
      elements: [
        {
          ...createMedia({
            kind: 'video',
            src: `data:video/webm;base64,${clip.toString('base64')}`,
            mimeType: 'video/webm',
            name: 'Clip',
            width: 640,
            height: 360,
          }),
          duration: 1000,
          time: { start: 500, end: 2500 },
          clip: { offset: 0, rate: 0.5 },
        },
        createShape({
          x: 900,
          y: 200,
          width: 300,
          height: 300,
          fill: '#cc6633',
          animations: [
            {
              effect: 'keyframes',
              trigger: 'auto',
              order: 0,
              delay: 0,
              at: 1000,
              duration: 1000,
              params: { kf: JSON.stringify(steps) },
            },
          ],
        }),
      ],
    }
    const text = createText({ text: 'A long session', x: 200, y: 200, width: 900, fontSize: 90 })
    return gladBytes({
      ...doc,
      kind: 'video',
      pages: [first, { ...createPage(), advanceAfter: 3000, elements: [text] }],
      audio: [
        { id: 'a', track: 'sfx', src: 'applause', name: 'Applause', start: 200, duration: 1800 },
        { id: 'b', track: 'sfx', src: 'chime', name: 'Chime', start: 3000, duration: 900 },
      ],
      captions: { cues: [{ id: 'c', start: 0, end: 1500, text: 'Hello' }] },
    })
  },
  ready,
  edits: {
    ...ordinary,
    trim: [6, pull('[data-trim]')],
    move: [4, press('[data-time-bar]', SIDEWAYS)],
    clip: [4, pull('[data-clip-trim]')],
    sound: [2, press('[data-clip]', SIDEWAYS)],
    caption: [2, press('[data-cue]', SIDEWAYS)],
    length: [1, pull('[data-scene-edge]')],
    split: [
      3,
      async (at) => {
        const bar = await one(at, '[data-time-bar]')
        if (!bar) return
        const box = await measure(bar)
        const ruler = await measure(line(at.root).locator('[data-ruler]'))
        await at.page.mouse.click(box.x + box.width / 2, ruler.y + ruler.height / 2)
        await bar.click({ force: true })
        await at.page.keyboard.press('s')
      },
    ],
    keyframe: [
      4,
      async (at) => {
        // the time first: another scene there has other rows
        const ruler = await measure(line(at.root).locator('[data-ruler]'))
        await at.page.mouse.click(ruler.x + at.pick(400), ruler.y + ruler.height / 2)
        const name = await one(at, '[data-row-name]')
        if (!name) return
        await name.click()
        await line(at.root).locator('[data-add-keyframe]').first().click()
      },
    ],
    retime: [4, press('[data-keyframe]', ['ArrowLeft', 'ArrowRight', 'Shift+ArrowLeft', 'Delete'])],
    visit: [2, async (at) => (await one(at, '[data-scene]'))?.press('Enter')],
    scene: [
      1,
      async (at) => {
        if ((await scenes(at.root).count()) < 4)
          await line(at.root).locator('[data-scene-add]').click()
        else await press('[data-scene]', ['Delete'])(at)
      },
    ],
  },
  // every scene's canvas and rows, what runs under all of them, and the first scene shown again
  async shows(page, root) {
    const at = Math.max(
      0,
      await scenes(root).evaluateAll((all) =>
        all.findIndex((scene) => scene.getAttribute('aria-current') === 'true'),
      ),
    )
    const names = (what: string) =>
      line(root)
        .locator(what)
        .evaluateAll((all) =>
          all.map((one) => one.getAttribute('aria-label') ?? one.textContent).join('\n'),
        )
    await page.keyboard.press('Escape')
    const seen = [await names('[data-scene], [data-clip], [data-cue]')]
    for (let i = 0; i < (await scenes(root).count()); i++) {
      await scenes(root).nth(i).press('Enter')
      const rows = () => names('[data-time-bar], [data-segment], [data-keyframe]')
      seen.push(await still(async () => `${await drawn(root)}\n${await rows()}`))
    }
    await scenes(root).nth(at).press('Enter')
    return seen.join('\n')
  },
}
