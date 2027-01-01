// SPDX-License-Identifier: Apache-2.0
import { expect } from '@playwright/test'
import { AudioDoc } from '../../../packages/audio-core/src/model'
import { projectBytes } from '../../../packages/audio-core/src/project'
import { measure, nextFrame, type EditorRoot } from '../helpers'
import { fields, near } from './pixels'
import { drag, type At, type Session } from './session'

const RATE = 44100
const waves = (root: EditorRoot) => root.locator('canvas.au-wave')
const command = (root: EditorRoot, name: string) => root.locator(`[data-command="${name}"]`)
const idle = (root: EditorRoot) => expect(root.locator('.au-live .au-status')).toHaveCount(0)

/** A part of one track's sound selected: a sixth of what is in sight at most. */
async function part(at: At) {
  const box = await measure(waves(at.root).nth(at.pick(await waves(at.root).count())))
  const [x, y] = [box.x + 5 + at.pick(box.width * 0.8), box.y + box.height / 2]
  await drag(at.page, [x, y], [x + 10 + at.pick(box.width / 6), y])
}
/** The cursor put somewhere in one track. */
async function place(at: At) {
  const box = await measure(waves(at.root).nth(at.pick(await waves(at.root).count())))
  await at.page.mouse.click(box.x + 5 + at.pick(box.width - 10), box.y + box.height / 2)
}
/** An enabled control of a track, pressed. */
const track = (name: string) => async (at: At) => {
  const all = command(at.root, name)
  await all.nth(at.pick(await all.count())).click()
}
async function effect(at: At) {
  await part(at)
  await command(at.root, 'menu.effects').click()
  const name = ['gain', 'fadeIn', 'fadeOut', 'reverse', 'echo', 'lowPass'][at.pick(6)]!
  await command(at.root, `effect.${name}`).click()
  const dialog = at.root.getByRole('dialog')
  await dialog.locator('.gladoffice-dialog-primary').click()
  await expect(dialog).toHaveCount(0)
  await idle(at.root)
}

export const audio: Session = {
  kind: 'audio',
  name: 'session.gladaudio',
  bytes() {
    // a tone that grows and falls, so a part moved elsewhere is seen
    const sound = Float32Array.from(
      { length: RATE * 8 },
      (_, i) => 0.8 * Math.sin((2 * Math.PI * i) / RATE / 3) * Math.sin((880 * Math.PI * i) / RATE),
    )
    const doc = new AudioDoc(RATE, 1)
    for (const name of ['Voice', 'Music'])
      doc.addTrack(name, [{ source: [sound], offset: 0, length: sound.length, at: 0 }])
    return projectBytes(doc, { bits: 16 })
  },
  async ready(_page, root) {
    await idle(root)
    await root.locator('.au-editor').focus()
  },
  edits: {
    erase: [
      4,
      async (at) => {
        await part(at)
        await at.page.keyboard.press('Delete')
      },
    ],
    paste: [
      6,
      async (at) => {
        await part(at)
        await at.page.keyboard.press(['Control+c', 'Control+x'][at.pick(2)]!)
        await place(at)
        await at.page.keyboard.press('Control+v')
      },
    ],
    split: [
      2,
      async (at) => {
        await place(at)
        const split = at.root.getByRole('button', { name: 'Split', exact: true })
        if (await split.isEnabled()) await split.click()
      },
    ],
    silence: [
      1,
      async (at) => {
        await part(at)
        await command(at.root, 'menu.edit').click()
        const silence = command(at.root, 'toolbar.silence')
        if (await silence.isEnabled()) await silence.click()
        else await at.page.keyboard.press('Escape')
      },
    ],
    effect: [4, effect],
    label: [
      2,
      async (at) => {
        await place(at)
        await at.page.keyboard.press('Control+b')
        await at.root.locator('.au-label-field').fill(['River', 'Stone 城市'][at.pick(2)]!)
        await at.page.keyboard.press('Enter')
      },
    ],
    volume: [
      2,
      async (at) => {
        const all = command(at.root, 'track.volume')
        await all.nth(at.pick(await all.count())).fill(String(at.pick(200) / 100))
      },
    ],
    mute: [1, track('track.mute')],
    solo: [1, track('track.solo')],
    track: [
      1,
      async (at) => {
        if ((await waves(at.root).count()) < 4)
          await at.root.getByRole('button', { name: 'Add track', exact: true }).click()
        else await track('track.remove')(at)
      },
    ],
  },
  alike: near(6),
  // the whole sound in the width, with the cursor at the start of the first track
  async shows(_page, root) {
    await idle(root)
    await root.getByRole('button', { name: 'Zoom to fit', exact: true }).click()
    await waves(root)
      .first()
      .click({ position: { x: 0, y: 20 } })
    await nextFrame(root.locator('.au-editor'))
    const words = await root
      .locator('.au-editor')
      .evaluate((editor) =>
        [
          ...editor.querySelectorAll<HTMLElement>(
            '.au-length, .au-name, .au-label, .au-head-row > *',
          ),
        ].map((el) =>
          [
            el.textContent,
            (el as HTMLInputElement).value,
            el.getAttribute('aria-pressed'),
            parseFloat(el.style.left),
          ]
            .join('-')
            .replace(/\s/g, '_'),
        ),
      )
    const drawn: string[] = []
    for (const wave of await waves(root).all()) drawn.push(await fields(wave))
    return [...words, ...drawn].join(' ')
  },
}
