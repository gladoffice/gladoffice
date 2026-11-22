// SPDX-License-Identifier: Apache-2.0
// The motion policy in the browser (docs/spec/motion.md, 9.27): the author chooses in the
// Animate panel how viewers get motion (No animation, the viewer's system, Always), and
// website Present (the export) and the show play by it, whatever the viewer's
// prefers-reduced-motion says.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { createDocument, createShape, createText } from '../../packages/artboard/src/utils/factory'
import type {
  ArtboardDocument,
  ElementAnimation,
  MotionPolicy,
} from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis, homeCardName } from './helpers'

const fx = (effect: ElementAnimation['effect'], extra: Partial<ElementAnimation> = {}) =>
  ({ effect, duration: 800, delay: 0, trigger: 'auto', order: 0, ...extra }) as ElementAnimation

/** a site: a heading that rises, a loop, and a card below the fold that reveals on scroll */
function siteDoc(policy?: MotionPolicy): ArtboardDocument {
  const doc = createDocument({ name: 'Policy', width: 1440, height: 900 })
  doc.kind = 'site'
  if (policy) doc.motion = { policy }
  const page = doc.pages[0]!
  page.height = 3000
  page.elements = [
    createText({
      id: 'hero',
      text: 'Welcome',
      x: 80,
      y: 80,
      width: 800,
      height: 100,
      animation: fx('rise', { duration: 560 }),
    }),
    createShape({
      id: 'bob',
      x: 1000,
      y: 200,
      width: 120,
      height: 120,
      fill: '#cc6633',
      animation: fx('float', { trigger: 'loop', duration: 1500 }),
    }),
    createShape({
      id: 'below',
      x: 80,
      y: 2200,
      width: 600,
      height: 400,
      fill: '#336699',
      // on a website an entrance below the fold waits for the scroll (motion.md, 6.1)
      animation: fx('rise', { duration: 560 }),
    }),
  ]
  return doc
}

/** a one-slide deck whose title rises slowly as the slide starts */
function deckDoc(policy?: MotionPolicy): ArtboardDocument {
  const doc = createDocument({ name: 'Policy deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  if (policy) doc.motion = { policy }
  doc.pages[0]!.elements = [
    createText({
      id: 'title',
      text: 'Slow title',
      x: 200,
      y: 400,
      width: 1200,
      height: 200,
      fontSize: 96,
      animation: fx('rise', { duration: 4000 }),
    }),
  ]
  return doc
}

async function open(page: Page, doc: ArtboardDocument) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(
    page,
    `${doc.name}.glad`,
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  return editor(page, doc.kind === 'deck' ? 'slides' : 'design')
}

/** website Present; the frame showing the export */
async function presentSite(page: Page, doc: ArtboardDocument): Promise<FrameLocator> {
  const frame = await open(page, doc)
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  await expect(frame.locator('[data-web-present="site"]')).toBeVisible()
  const site = frame.frameLocator('[data-web-present-frame]')
  await expect(site.locator('.artboard-frame')).toBeVisible()
  return site
}

/** what the presented site plays: elements still waiting, endless animations, the toggle */
const state = (site: FrameLocator) =>
  site.locator('body').evaluate(() => ({
    waiting: [...document.querySelectorAll('.artboard-anim-hidden')].map((n) =>
      n.getAttribute('data-el-id'),
    ),
    // a loop plays a few periods and rests (docs/spec/motion.md, 1.5): never endless
    loops: document
      .getAnimations()
      .filter((a) => (a.effect?.getTiming().iterations ?? 1) > 1 && a.playState === 'running')
      .length,
    pause: document.querySelectorAll('button[aria-pressed]').length,
    smooth: getComputedStyle(document.documentElement).scrollBehavior,
  }))

test.describe('Present shows a website under its motion policy', () => {
  test('never: everything at once, no loops and no pause toggle', async ({ page }) => {
    const site = await presentSite(page, siteDoc('never'))
    await page.waitForTimeout(300)
    const s = await state(site)
    expect(s.waiting).toEqual([])
    expect(s.loops).toBe(0)
    expect(s.pause).toBe(0)
  })

  test('system: a viewer who does not ask for less gets reveals and loops', async ({ page }) => {
    const site = await presentSite(page, siteDoc())
    await expect.poll(async () => (await state(site)).loops).toBeGreaterThan(0)
    const s = await state(site)
    expect(s.waiting).toContain('below')
    // bounded loops need no pause toggle
    expect(s.pause).toBe(0)
  })

  test('system: a viewer who asks for reduced motion gets no reveals or loops', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const site = await presentSite(page, siteDoc())
    await page.waitForTimeout(300)
    const s = await state(site)
    expect(s.waiting).toEqual([])
    expect(s.loops).toBe(0)
  })

  test('always: loops and reveals although the viewer asks for reduced motion', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const site = await presentSite(page, siteDoc('always'))
    await expect.poll(async () => (await state(site)).loops).toBeGreaterThan(0)
    const s = await state(site)
    // the card below the fold waits for its scroll reveal
    expect(s.waiting).toContain('below')
    expect(s.pause).toBe(0)
  })
})

test.describe('the show plays by the motion policy', () => {
  /** the title in the show, and whether it is animating right after the show starts */
  async function showTitle(page: Page, doc: ArtboardDocument) {
    const frame = await open(page, doc)
    await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
    const title = frame.locator('.artboard-tr [data-el-id="title"]')
    await expect(title).toBeVisible()
    return title.evaluate((n) => ({
      running: n.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length,
      // the longest running effect, ms: the full entrance or a reduced fade
      longest: Math.max(
        0,
        ...n
          .getAnimations({ subtree: true })
          .map((a) => Number(a.effect?.getComputedTiming().endTime ?? 0)),
      ),
      opacity: Number(getComputedStyle(n).opacity),
      // a waiting entrance is hidden by visibility (docs/spec/motion.md, 1.7)
      visibility: getComputedStyle(n).visibility,
    }))
  }

  test('never: the slide shows in its final state', async ({ page }) => {
    const seen = await showTitle(page, deckDoc('never'))
    expect(seen.running).toBe(0)
    expect(seen.opacity).toBe(1)
    expect(seen.visibility).toBe('visible')
  })

  test('always: the entrance plays for a viewer who asks for reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const seen = await showTitle(page, deckDoc('always'))
    expect(seen.running).toBeGreaterThan(0)
    // the whole 4 s rise, not the reduced level's short fade
    expect(seen.longest).toBeGreaterThan(3500)
  })

  test('system: a viewer who asks for reduced motion gets a short fade', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const seen = await showTitle(page, deckDoc())
    expect(seen.longest).toBeLessThan(3500)
  })
})

test('the Animate panel sets the motion policy as one undo step', async ({ page }) => {
  const frame = await open(page, siteDoc())
  await page.keyboard.press('Escape')
  await frame.getByRole('button', { name: 'Animate', exact: true }).first().click()
  const policy = frame.locator('[data-motion-policy]')
  await expect(policy).toContainText('Animation for viewers')
  const choice = (value: MotionPolicy) => policy.locator(`input[value="${value}"]`)
  await expect(choice('system')).toBeChecked()
  await policy.getByText('No animation', { exact: true }).click()
  await expect(choice('never')).toBeChecked()
  await policy.getByText('Always animate', { exact: true }).click()
  await expect(choice('always')).toBeChecked()
  // each choice is one step: undo goes back one choice at a time
  await frame.locator('[data-motion-policy] legend').click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(choice('never')).toBeChecked()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(choice('system')).toBeChecked()
  // and Present follows the choice: No animation shows the site at once
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(choice('never')).toBeChecked()
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const site = frame.frameLocator('[data-web-present-frame]')
  await expect(site.locator('.artboard-frame')).toBeVisible()
  expect((await state(site)).waiting).toEqual([])
})

test('every kind that animates offers the motion policy', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  for (const kind of ['Slides', 'Website', 'Design'] as const) {
    await page.getByRole('button', { name: 'GladOffice home' }).click()
    // Home's card for Slides says New presentation (the presentation wording)
    const card = kind === 'Slides' ? 'New presentation' : `New ${kind}`
    await page.getByRole('link', { name: homeCardName(card) }).click()
    const frame = await editor(page, kind === 'Slides' ? 'slides' : 'design')
    await page.keyboard.press('Escape')
    await frame.getByRole('button', { name: 'Animate', exact: true }).first().click()
    await expect(frame.locator('[data-motion-policy]'), kind).toBeVisible()
    await expect(frame.locator('[data-motion-policy] input[type="radio"]')).toHaveCount(4)
  }
})
