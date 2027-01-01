// SPDX-License-Identifier: Apache-2.0
// Design and Slides are one editor with two documents; Website and Video add to its edits.
import {
  createDocument,
  createPage,
  createShape,
  createText,
} from '../../../packages/artboard/src/utils/factory'
import { gladBytes } from '../glad-file'
import type { EditorRoot } from '../helpers'
import { drag, type At, type Session } from './session'

const PAGE = '[data-artboard-page]:not([data-page-thumb] *)'
// one that a breakpoint hides takes no press
const elements = (root: EditorRoot) =>
  root.locator(`${PAGE} [data-el-type]`).filter({ visible: true })

/** One element selected with a press in its middle; false on an empty page. */
export async function choose({ page, root, pick }: At): Promise<boolean> {
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  const all = elements(root)
  const count = await all.count()
  if (!count) return false
  await all.nth(pick(count)).click({ force: true, position: { x: 6, y: 6 } })
  return true
}
const key =
  (keys: string[], times = 1) =>
  async (at: At) => {
    if (!(await choose(at))) return
    const pressed = keys[at.pick(keys.length)]!
    for (let i = 0; i < times; i++) await at.page.keyboard.press(pressed)
  }
const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']

/** The edits of every document of this editor. */
export const ordinary: Session['edits'] = {
  text: [
    4,
    async ({ page, root, pick }) => {
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      // few enough that a page stays one that a person would make
      if ((await elements(root).count()) > 25) {
        await page.keyboard.press('Control+a')
        await page.keyboard.press('Delete')
      }
      await page.keyboard.press('t')
      await page.keyboard.type(['River', 'Stone 城市', 'Lantern été', '1234'][pick(4)]!)
      await page.keyboard.press('Escape')
    },
  ],
  nudge: [6, key([...ARROWS, ...ARROWS.map((arrow) => `Shift+${arrow}`)], 3)],
  twice: [3, key(['Control+d'])],
  erase: [3, key(['Delete'])],
  // a text's size, another element's place in the stack
  step: [2, key(['Control+]', 'Control+['])],
  copy: [
    2,
    async (at) => {
      if (!(await choose(at))) return
      await at.page.keyboard.press('Control+c')
      await at.page.keyboard.press('Control+v')
    },
  ],
  drag: [
    4,
    async (at) => {
      if (!(await choose(at))) return
      const all = elements(at.root)
      const box = await all.nth(at.pick(await all.count())).boundingBox()
      if (!box) return
      const to = [box.x + at.pick(120) - 50, box.y + at.pick(100) - 40] as const
      await drag(at.page, [box.x + 6, box.y + 6], to)
    },
  ],
}

export const ready: Session['ready'] = async (_page, root) => {
  // the first key goes to the document, not to the tab
  await root
    .locator(PAGE)
    .first()
    .click({ position: { x: 3, y: 3 } })
}

/** The page on the canvas: each element's kind, place and text. */
export const drawn = (root: EditorRoot): Promise<string> =>
  root
    .locator(PAGE)
    .first()
    .evaluate((slide) =>
      [...slide.querySelectorAll<HTMLElement>('[data-el-type]')]
        .map((el) => {
          const { transform } = el.style
          // a text measured again may differ by a hundredth of a pixel
          const [left, top, width, height] = (['left', 'top', 'width', 'height'] as const).map(
            (side) => Math.round(parseFloat(el.style[side])),
          )
          return [el.dataset.elType, left, top, width, height, transform, el.textContent].join(' ')
        })
        .join('\n'),
    )

function artboard(kind: 'design' | 'slides'): Session {
  return {
    kind,
    name: `session-${kind}.glad`,
    bytes() {
      const doc = createDocument({ width: 1280, height: 720, name: 'Session' })
      if (kind === 'slides') Object.assign(doc, { kind: 'deck' })
      doc.pages[0]!.elements = [
        createText({ id: 'title', text: 'A long session', x: 100, y: 80, width: 500 }),
        createShape({ id: 'box', x: 300, y: 300, width: 200, height: 120 }),
      ]
      doc.pages.push(createPage())
      return gladBytes(doc)
    },
    edits: ordinary,
    ready,
    shows: (_page, root) => drawn(root),
  }
}

export const design = artboard('design')
export const slides = artboard('slides')
