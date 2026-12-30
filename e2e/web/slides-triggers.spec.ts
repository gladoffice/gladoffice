// SPDX-License-Identifier: Apache-2.0
// Effects started by a click on an object (docs/spec/editors/design-slide-tools.md): a quiz in
// the show and in both windows of presenter view, and one from PowerPoint and back.
import { expect, test, type FrameLocator, type Locator } from '@playwright/test'
import { resolve } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument, ElementAnimation } from '../../packages/artboard/src/types'
import {
  closeActive,
  dropFile,
  editor,
  endShowFromPresenter,
  fallbackFileApis,
  openFile,
  openPresenterView,
  repoRoot,
  saveDownload,
} from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

const canvas = '[data-artboard-page]:not([data-page-thumb] *)'

const click = (order: number, extra: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 200,
  delay: 0,
  trigger: 'click',
  order,
  ...extra,
})

/** a question whose click shows the answer and then hides it, a note on the slide's own click */
function quiz(): ArtboardDocument {
  const doc = createDocument({ name: 'Quiz', width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.motion = { policy: 'always' }
  const box = { width: 500, height: 300, fill: '#336699' }
  const on = { clickOn: 'question' }
  doc.pages = [
    {
      ...createPage(),
      elements: [
        createShape({ id: 'question', x: 100, y: 100, ...box }),
        createShape({
          id: 'answer',
          x: 700,
          y: 100,
          ...box,
          animation: click(1, on),
          animations: [click(3, { effect: 'fade-out', ...on })],
        }),
        createShape({ id: 'note', x: 100, y: 600, ...box, animation: click(2) }),
      ],
    },
    { ...createPage(), elements: [createShape({ id: 'last', x: 100, y: 100, ...box })] },
  ]
  return doc
}

const waits = (at: Locator) => expect(at).toHaveClass(/artboard-anim-hidden/)
const shows = (at: Locator) => expect(at).not.toHaveClass(/artboard-anim-hidden/)
const present = (frame: FrameLocator) =>
  frame.getByRole('button', { name: 'Present', exact: true }).first().click()

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a quiz plays its answer by a click on the question, again after coming back', async ({
  page,
}) => {
  await dropFile(page, 'Quiz.glad', gladBytes(quiz()), GLAD_MIME)
  const frame = await editor(page, 'slides')
  await present(frame)
  const at = (id: string) => frame.locator(`.artboard-tr [data-el-id="${id}"]`)
  const counter = frame.locator('.present-mode .page-count')
  await expect(counter).toHaveText('1 / 2')
  await waits(at('answer'))
  await waits(at('note'))
  await at('question').click()
  await shows(at('answer'))
  // the slide's own click is still to come
  await waits(at('note'))
  await at('question').click()
  await waits(at('answer'))
  await page.keyboard.press('ArrowRight')
  await shows(at('note'))
  await expect(counter).toHaveText('1 / 2')
  await page.keyboard.press('ArrowRight')
  await expect(counter).toHaveText('2 / 2')
  await expect(at('last')).toBeVisible()

  // coming back: the slide's own click has played, the question waits for its click again
  await page.keyboard.press('ArrowLeft')
  await expect(counter).toHaveText('1 / 2')
  await shows(at('note'))
  await waits(at('answer'))
  await at('question').click()
  await shows(at('answer'))
})

test('a click on the question in either presenter view window plays the answer in both', async ({
  page,
  context,
}) => {
  await dropFile(page, 'Quiz.glad', gladBytes(quiz()), GLAD_MIME)
  const frame = await editor(page, 'slides')
  const opened = context.waitForEvent('page')
  await openPresenterView(frame)
  const popup = await opened
  const audience = frame.locator('[data-audience-slide]')
  const mine = (id: string) => popup.locator(`[data-presenter-slide] [data-el-id="${id}"]`)
  const theirs = (id: string) => audience.locator(`[data-el-id="${id}"]`)
  await waits(mine('answer'))
  await waits(theirs('answer'))
  await mine('question').click()
  await shows(mine('answer'))
  await shows(theirs('answer'))
  // in the window a click on the slides only puts them full screen; Firefox does so only in the focused tab
  await page.bringToFront()
  await audience.press('f')
  await expect(frame.locator('[data-fullscreen-hint]')).toHaveCount(0)
  await theirs('question').click()
  await waits(mine('answer'))
  await waits(theirs('answer'))
  await expect(audience).toHaveAttribute('data-index', '0')

  // the slide's own click, the next slide, and back
  const presenter = popup.locator('[data-presenter]')
  await presenter.press('ArrowRight')
  await shows(mine('note'))
  await shows(theirs('note'))
  await presenter.press('ArrowRight')
  await expect(audience).toHaveAttribute('data-index', '1')
  await presenter.press('ArrowLeft')
  await expect(audience).toHaveAttribute('data-index', '0')
  await waits(mine('answer'))
  await waits(theirs('answer'))
  await mine('question').click()
  await shows(mine('answer'))
  await shows(theirs('answer'))
  await endShowFromPresenter(popup)
  await expect.poll(() => popup.isClosed()).toBe(true)
})

test('a PowerPoint quiz keeps its trigger when edited, saved and opened again', async ({
  page,
}, testInfo) => {
  test.slow()
  // slide 5: a button that zooms the answer in, then grows it
  const openQuiz = async (path: string) => {
    await openFile(page, path)
    const frame = await editor(page, 'slides')
    await frame.locator('[data-slide-rail] [data-page-thumb]').nth(4).click()
    const answer = frame.locator(`${canvas} [data-el-type]`).filter({ hasText: '12,480' }).last()
    await expect(answer).toBeVisible()
    return { frame, answer }
  }
  const { frame, answer } = await openQuiz(
    resolve(repoRoot, 'fixtures/slides/09-transitions-animations.pptx'),
  )
  await answer.click()
  await frame.getByRole('button', { name: 'Animate', exact: true }).first().click()
  const panel = frame.locator('[data-animate-selection]')
  const effects = panel.locator('[data-effects] li')
  await expect(effects).toHaveCount(2)
  await panel.locator('[data-add-animation]').click()
  await panel.locator('[data-pick-effect="pulse"]').click()
  await expect(effects).toHaveCount(3)

  const saved = await saveDownload(page, testInfo, 'quiz.pptx')
  const xml = strFromU8(unzipSync(new Uint8Array(saved.bytes))['ppt/slides/slide5.xml']!)
  // one sequence for the button, and the new effect in the slide's own
  expect(xml.match(/nodeType="interactiveSeq"/g)).toHaveLength(1)
  expect(xml).toContain('nodeType="mainSeq"')
  await closeActive(page)

  const again = await openQuiz(saved.path)
  await present(again.frame)
  const shown = (text: string) =>
    again.frame.locator('.artboard-tr [data-el-type]').filter({ hasText: text }).last()
  await expect(again.frame.locator('.present-mode .page-count')).toHaveText('5 / 6')
  // the answer is a group, which has the effects: the text in it only inherits being hidden
  await expect(shown('12,480')).toHaveCSS('visibility', 'hidden')
  await shown('Show answer').click()
  await expect(shown('12,480')).toHaveCSS('visibility', 'visible')
  await expect(again.frame.locator('.present-mode .page-count')).toHaveText('5 / 6')
})
