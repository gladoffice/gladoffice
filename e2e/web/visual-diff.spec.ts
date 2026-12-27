// SPDX-License-Identifier: Apache-2.0
// Visual diff of the PDF editor and the artboard editors (Slides, Design, Website & App,
// Video, the template gallery): guards a refactor that must not change how they look. Each
// state, in both themes and at desktop (1440 x 900) and phone (390 x 844, touch) size, is a
// full-viewport screenshot and a dump of the computed styles of every element on screen
// (also inside the editors' iframes), keyed by a DOM path that ignores class names. Both are
// compared with baselines recorded against another build (visual-diff-helpers.ts).
//
// Usage (one Chromium worker; the baselines are per browser project):
//   1. Record the baselines against the reference build, served on some URL:
//        GLADOFFICE_TEST_URL=http://127.0.0.1:4101 bunx playwright test \
//          -c e2e/web/playwright.config.ts e2e/web/visual-diff.spec.ts \
//          --project=chromium --workers=1 --update-snapshots
//   2. Serve the build to check and compare it with them (no update flag):
//        GLADOFFICE_TEST_URL=http://127.0.0.1:4102 bunx playwright test \
//          -c e2e/web/playwright.config.ts e2e/web/visual-diff.spec.ts \
//          --project=chromium --workers=1
//   Baselines go to e2e/web/visual-baselines/chromium/ (git-ignored), or to the folder in
//   GLADOFFICE_VISUAL_BASELINES (absolute), so worktrees can share one set. A failure leaves
//   in test-results/web/<test>/ the expected, actual and diff pictures, the state's
//   <name>.styles.json and <name>.styles-diff.txt (every element and property that
//   differs; also attached to the HTML report). `--grep pdf`, `--grep "slides dark phone"`
//   and the like run a part.
//
// Tolerance (SCREENSHOT_TOLERANCE in visual-diff-helpers.ts): threshold 0.15, maxDiffPixels 0,
// computed styles exact. Measured 2026-11-15: baselines recorded against one build, then one
// full compare against the same server (308 tests, Chromium, machine load 35-60).
// - 185 states matched exactly.
// - 121 differed in pixels by anti-aliasing only: 5-396 pixels each, on transform-scaled
//   page thumbnails, template tiles, the preview's page strip and canvas text. The largest
//   per-pixel YIQ distance was 0.1223 (Playwright's threshold scale; one channel off by
//   41), next 0.110 and 0.105; all others stayed under 0.085.
// - One had no baseline yet.
// - The computed styles showed no noise except two harness gaps, both handled now: the
//   preview strip's `auto` margins (see compareDumps), and gallery cards still drawing
//   behind the preview (the gallery now settles before the card is clicked).
// A full pass took 1.1 h at load 10-30 and about 3 h at load 40-60 (one worker).
import {
  expect,
  test,
  type FrameLocator,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test'
import { readFile } from 'node:fs/promises'
import {
  dropFile,
  editor,
  featureSvg,
  featureSvgOff,
  featureVideo,
  openEditorTemplateLibrary,
} from './helpers'
import { samplePdf } from './pdf-helpers'
import {
  capture,
  settle,
  preparePage,
  THEMES,
  VIEWPORTS,
  type Theme,
  type ViewportName,
} from './visual-diff-helpers'

const active = (page: Page) =>
  page.frameLocator('.editor-panel:not([hidden]) iframe[data-editor-kind]').last()

/** a state: what to do after the page loaded, given the theme and viewport it runs in */
type Step = (page: Page, at: { phone: boolean }) => Promise<void>

/** One test per state per theme per viewport, named `<editor> <theme> <viewport> <state>`. */
function states(editorName: string, list: [string, Step][]) {
  for (const theme of THEMES)
    for (const size of Object.keys(VIEWPORTS) as ViewportName[])
      test.describe(`${editorName} ${theme} ${size}`, () => {
        test.use({
          ...VIEWPORTS[size],
          colorScheme: theme,
          timezoneId: 'UTC',
          locale: 'en-US',
          // a control that is not there fails fast, not after the whole test timeout
          actionTimeout: 30_000,
        })
        test.beforeEach(async ({ page }) => {
          await preparePage(page, theme as Theme)
        })
        for (const [state, step] of list)
          test(state, async ({ page }, info: TestInfo) => {
            await step(page, { phone: size === 'phone' })
            const name = [editorName, theme, size, state].join('-').replace(/[^a-z0-9-]+/gi, '-')
            await capture(page, info, name)
          })
      })
}

// ---------------------------------------------------------------- PDF editor (apps/pdf)

async function blankPdf(page: Page): Promise<FrameLocator> {
  await page.goto('/#/new/pdf')
  const frame = await editor(page, 'pdf')
  await expect(frame.getByTestId('page-0').locator('canvas').first()).toBeVisible()
  return frame
}

async function samplePdfOpen(page: Page): Promise<FrameLocator> {
  await page.goto('/')
  await dropFile(page, 'sample.pdf', await readFile(samplePdf), 'application/pdf')
  const frame = await editor(page, 'pdf')
  await expect(frame.getByTestId('page-0').locator('canvas').first()).toBeVisible()
  await expect(frame.getByTestId('thumb-1')).toBeVisible()
  return frame
}

/** a ribbon tab, through the "…" menu where a narrow strip moved it there */
async function pdfTab(frame: FrameLocator, id: string) {
  const control = frame.getByTestId(`tab-${id}`)
  if (!(await control.isVisible())) {
    await frame.getByTestId('tab-more').click()
    await frame.getByTestId(`tab-more-${id}`).click()
  }
  if ((await control.getAttribute('aria-selected')) !== 'true') await control.click()
  await expect(control).toHaveAttribute('aria-selected', 'true')
  if (await frame.locator('#pdf-ribbon-panel').isHidden())
    await frame.locator('.pdf-ribbon-toggle').click()
}

/** a ribbon command, from its group's menu where a narrow ribbon folded the group */
async function ribbonCommand(frame: FrameLocator, command: Locator, group: RegExp) {
  if (!(await command.isVisible())) await frame.getByRole('button', { name: group }).click()
  await command.click()
}

/**
 * A screentip shows 0.5 s after a hover or focus and hides itself 5 s later (packages/ui
 * screentip.ts): too short to outlast settling on a busy machine, so the state captured is
 * the hovered or focused control after its tip went.
 */
async function screentipCameAndWent(frame: FrameLocator) {
  const tip = frame.locator('#ui-screentip')
  await expect(tip).toBeVisible()
  await expect(tip).toBeHidden({ timeout: 15_000 })
}

async function pdfPanel(frame: FrameLocator, id: string) {
  const control = frame.getByTestId(`panel-${id}`)
  if ((await control.getAttribute('aria-pressed')) !== 'true') await control.click()
  await expect(control).toHaveAttribute('aria-pressed', 'true')
}

const pdfTabs = ['home', 'pages', 'convert', 'edit', 'review', 'forms', 'protect']
const pdfPanels = ['pages', 'bookmarks', 'attachments', 'signatures', 'comments']

test.describe('pdf', () => {
  states('pdf', [
    // a new PDF: one blank page; Home's Delete is disabled (the disabled-control state)
    ['blank', async (page) => void (await blankPdf(page))],
    ['document', async (page) => void (await samplePdfOpen(page))],
    ...pdfTabs.map((id): [string, Step] => [
      `tab ${id}`,
      async (page) => pdfTab(await samplePdfOpen(page), id),
    ]),
    ...pdfPanels.map((id): [string, Step] => [
      `panel ${id}`,
      async (page) => pdfPanel(await samplePdfOpen(page), id),
    ]),
    [
      'dialog delete pages',
      async (page) => {
        const frame = await samplePdfOpen(page)
        await pdfTab(frame, 'pages')
        await ribbonCommand(frame, frame.getByTestId('layout-delete'), /^Add & remove/)
        await expect(frame.getByTestId('delete-submit')).toBeVisible()
      },
    ],
    ...(
      [
        ['Watermark', 'watermark-text'],
        ['Page numbers', 'page-numbers-submit'],
      ] as const
    ).map(([label, ready]): [string, Step] => [
      `dialog ${label.toLowerCase()}`,
      async (page) => {
        const frame = await samplePdfOpen(page)
        await pdfTab(frame, 'pages')
        await ribbonCommand(
          frame,
          frame.getByRole('button', { name: label, exact: true }),
          /^Header, footer/,
        )
        await expect(frame.getByTestId(ready)).toBeVisible()
        await page.mouse.move(0, 0)
        await expect(frame.locator('#ui-screentip')).toBeHidden()
      },
    ]),
    [
      'menu zoom',
      async (page) => {
        const frame = await samplePdfOpen(page)
        await ribbonCommand(frame, frame.getByTestId('home-zoom'), /^Browse/)
        await expect(frame.getByTestId('zoom-in')).toBeVisible()
      },
    ],
    [
      'menu file',
      async (page) => {
        const frame = await samplePdfOpen(page)
        await frame.locator('.gladoffice-file-menu-trigger').click()
        await expect(frame.getByRole('menuitem').first()).toBeVisible()
      },
    ],
    [
      'menu page context',
      async (page) => {
        const frame = await samplePdfOpen(page)
        // a right-click's own mousedown closes this menu again in a test browser: the
        // contextmenu event alone, at the thumbnail's centre, as menus-in-window.spec.ts does
        await frame.getByTestId('thumb-1').evaluate((node) => {
          const box = node.getBoundingClientRect()
          const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }
          node.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2, ...at }))
        })
        await expect(frame.getByRole('menu').last()).toBeVisible()
      },
    ],
    [
      'find bar',
      async (page) => {
        const frame = await samplePdfOpen(page)
        await ribbonCommand(frame, frame.getByTestId('home-find'), /^Browse/)
        await expect(frame.getByTestId('find-input')).toBeVisible()
      },
    ],
    [
      'hover button',
      async (page) => {
        const frame = await samplePdfOpen(page)
        // a side-panel button: there at every width
        await frame.getByTestId('panel-bookmarks').hover()
        await screentipCameAndWent(frame)
      },
    ],
    [
      'focus button',
      async (page) => {
        const frame = await samplePdfOpen(page)
        await frame.getByTestId('panel-bookmarks').focus()
        await screentipCameAndWent(frame)
      },
    ],
  ])
})

// ------------------------------------------- artboard editors (packages/artboard)

/** the kinds: their new link, their template gallery category and the editor's own name */
const kinds = [
  { name: 'slides', link: 'slides', category: 'presentation' },
  { name: 'design', link: 'design', category: 'poster' },
  { name: 'site', link: 'site', category: 'website' },
  { name: 'video', link: 'video', category: 'video' },
] as const

async function newDocument(page: Page, link: string): Promise<FrameLocator> {
  await page.goto(`/#/new/${link}`)
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0)
  const frame = active(page)
  await expect(frame.locator('.gladoffice-file-menu-trigger')).toBeVisible()
  return frame
}

async function gallery(page: Page, category: string) {
  await page.goto(`/#/templates?category=${category}`)
  const cards = page.locator('#template-gallery').getByTestId('template-card')
  await expect(cards.first()).toBeVisible()
  return cards
}

/**
 * The first card's preview. `settled`: the gallery's cards finish drawing first, as they
 * show behind the preview (a website card draws its page late; for the template states
 * the gallery is gone once the template opens, so they skip the wait)
 */
async function preview(page: Page, category: string, { settled = false } = {}) {
  const cards = await gallery(page, category)
  if (settled) await settle(page)
  await cards.first().click()
  const use = page.locator('.template-preview').getByRole('button', { name: 'Use this template' })
  await expect(use).toBeVisible()
  // the pointer rests away from the cards: a hovered website card renders its whole page
  await page.mouse.move(0, 0)
  return use
}

/** the first template of the category, opened as a new document */
async function template(page: Page, category: string): Promise<FrameLocator> {
  await (await preview(page, category)).click()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0)
  const frame = active(page)
  await expect(frame.locator('.artboard-page-shell').first()).toBeVisible()
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute('title', /Opening…/)
  // The video gallery's first template renders its score in a worker. Network idle can
  // precede the clips joining the document and the transport gaining its tempo control.
  if (category === 'video')
    await expect(frame.getByRole('button', { name: 'Beat grid' })).toBeVisible({ timeout: 90_000 })
  return frame
}

/**
 * a left-rail panel (phones: a bottom tab), opened; Templates opens the template library over
 * the editor instead, its cards shown
 */
async function railPanel(frame: FrameLocator, label: string) {
  if (label === 'Templates') {
    const library = await openEditorTemplateLibrary(frame)
    await expect(library.getByTestId('template-card').first()).toBeVisible()
    return
  }
  const tab = frame.getByRole('button', { name: label, exact: true }).first()
  if (!(await tab.count())) test.skip(true, `no ${label} panel here`)
  if ((await tab.getAttribute('aria-pressed')) !== 'true') await tab.click()
  await expect(tab).toHaveAttribute('aria-pressed', 'true')
}

/**
 * The page's first element with text, selected: with a click where the click reaches it, or
 * else (a video scene at 0 s, its text not in yet or under a shape) with a click on its row
 * in the timeline; the stage stays at 0 s, so the picture is the same every run
 */
async function selectText(frame: FrameLocator) {
  const found = await frame
    .locator('.artboard-page-shell')
    .first()
    .evaluate((shell) => {
      const all = [...shell.querySelectorAll<HTMLElement>('[data-el-id]')]
      const shown = all.find((el) => {
        const box = el.getBoundingClientRect()
        return el.innerText.trim() && box.width > 8 && box.height > 8 && box.top >= 0
      })
      if (!shown) return null
      const box = shown.getBoundingClientRect()
      const hit = shell.ownerDocument.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      )
      return { id: shown.dataset.elId!, reached: !!hit && shown.contains(hit) }
    })
  expect(found, 'a text element on the first page').toBeTruthy()
  const element = frame.locator(`.artboard-page-shell [data-el-id="${found!.id}"]`).first()
  if (found!.reached) {
    await element.click()
    return element
  }
  // a phone folds the timeline: its sheet opens for the pick and folds again
  const fold = frame.locator('[data-timeline-fold][aria-expanded="false"]')
  const folded = await fold.isVisible()
  if (folded) await fold.click()
  await frame.locator(`[data-element-row="${found!.id}"] [data-row-name]`).click()
  if (folded) await frame.locator('[data-timeline-fold][aria-expanded="true"]').click()
  return element
}

/** a File menu item (its name may end with its shortcut) */
async function fileMenuItem(frame: FrameLocator, label: string) {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: label }).first().click()
}

/**
 * The dialogs and views the artboard editor loads when first shown (editors/design.md, First
 * open), each in its open state: Slides only and desktop only (a phone reaches them through
 * other menus; the components are the same), kept short for run time.
 */
const loadedOnUse: [string, (frame: FrameLocator) => Promise<void>][] = [
  [
    'dialog export',
    async (frame) => {
      await fileMenuItem(frame, 'Export design')
      await expect(frame.getByRole('dialog', { name: 'Export' })).toBeVisible()
    },
  ],
  [
    'dialog print',
    async (frame) => {
      await fileMenuItem(frame, 'Print…')
      await expect(frame.getByRole('dialog', { name: 'Print' })).toBeVisible()
    },
  ],
  [
    'dialog shortcuts',
    async (frame) => {
      await frame.locator('[data-command="shortcuts.list"]').click()
      await expect(frame.getByRole('dialog', { name: /shortcuts/i })).toBeVisible()
    },
  ],
  [
    'dialog custom shows',
    async (frame) => {
      await frame.locator('[data-command="toolbar.top.Slide show options"]').click()
      await frame.locator('[data-command="toolbar.top.Custom slide show…"]').click()
      await expect(frame.getByRole('dialog', { name: 'Custom Shows' })).toBeVisible()
    },
  ],
  [
    'dialog bulk',
    async (frame) => {
      await fileMenuItem(frame, 'Bulk create')
      await expect(frame.getByRole('dialog', { name: 'Bulk create' })).toBeVisible()
    },
  ],
  [
    'dialog header footer',
    async (frame) => {
      await railPanel(frame, 'Text')
      await frame.getByRole('button', { name: /Header & Footer/ }).click()
      await expect(frame.getByRole('dialog', { name: 'Header & Footer' })).toBeVisible()
    },
  ],
  [
    'dialog equation',
    async (frame) => {
      await railPanel(frame, 'Elements')
      const equation = frame.getByRole('button', { name: 'Equation', exact: true })
      // this section above it loads by itself and moves the rest of the panel down
      await expect(frame.getByRole('button', { name: 'Insert 3D model' })).toBeAttached()
      await equation.evaluate((button) =>
        button.scrollIntoView({ block: 'center', behavior: 'instant' }),
      )
      await equation.click()
      await expect(frame.getByRole('dialog', { name: 'Equation' })).toBeVisible()
    },
  ],
  [
    'view sorter',
    async (frame) => {
      await frame.getByRole('button', { name: 'Slide Sorter' }).click()
      await expect(frame.getByRole('button', { name: 'Normal' }).first()).toBeVisible()
    },
  ],
  [
    'view outline',
    async (frame) => {
      await frame.getByRole('button', { name: 'Outline view' }).click()
      await expect(frame.getByRole('button', { name: 'Normal' }).first()).toBeVisible()
    },
  ],
]

/**
 * The left rail's panels (phones: bottom tabs), Templates the template library over the editor.
 * Slides opens every one; the other kinds only those whose content depends on the kind, as the
 * rest are the same components (kept short for run time).
 */
const railPanels = ['Templates', 'Design', 'Elements', 'Animate']
const deckOnlyPanels = ['Text', 'Uploads', 'Draw', 'Layers', 'Comments']

for (const kind of kinds)
  test.describe(kind.name, () => {
    if (kind.name === 'video') test.skip(!featureVideo, 'Video is off (FEATURE_VIDEO)')
    states(kind.name, [
      // the new document, with no side panel open
      ['new', async (page) => void (await newDocument(page, kind.link))],
      ['gallery', async (page) => void (await gallery(page, kind.category))],
      [
        'gallery preview',
        async (page) => void (await preview(page, kind.category, { settled: true })),
      ],
      // the status bar shows in every state; a video's timeline in every video state
      ['template', async (page) => void (await template(page, kind.category))],
      ...[...railPanels, ...(kind.name === 'slides' ? deckOnlyPanels : [])].map(
        (label): [string, Step] => [
          `panel ${label.toLowerCase()}`,
          async (page) => railPanel(await template(page, kind.category), label),
        ],
      ),
      ['selected', async (page) => void (await selectText(await template(page, kind.category)))],
      [
        'animate selected',
        async (page) => {
          const frame = await template(page, kind.category)
          await selectText(frame)
          await railPanel(frame, 'Animate')
        },
      ],
      [
        'context menu',
        async (page) => {
          const frame = await template(page, kind.category)
          const element = await selectText(frame)
          // on a phone a small text's selection handles cover its centre; the press there
          // reaches the selection, which opens the same menu
          await element.click({ button: 'right', force: true })
          await expect(frame.getByRole('menu').last()).toBeVisible()
        },
      ],
      [
        'menu file',
        async (page) => {
          const frame = await template(page, kind.category)
          await frame.locator('.gladoffice-file-menu-trigger').click()
          await expect(frame.getByRole('menuitem').first()).toBeVisible()
        },
      ],
      ...(kind.name !== 'slides'
        ? []
        : loadedOnUse.map(([name, open]): [string, Step] => [
            name,
            async (page, at) => {
              test.skip(at.phone, 'desktop only')
              await open(await template(page, kind.category))
            },
          ])),
      // a rail button hovered and focused: the same in every kind, so Slides only
      ...(kind.name !== 'slides'
        ? []
        : ([
            [
              // the colour picker (@gladoffice/ui HsvPicker in the artboard's shell)
              'background picker',
              async (page, { phone }) => {
                const frame = await newDocument(page, kind.link)
                const swatch = frame.getByRole('button', { name: 'Page background color' }).first()
                // The picker measures the swatch when opened, including its desktop hover scale.
                if (!phone) {
                  await swatch.hover()
                  await swatch.evaluate(async (el) => {
                    await Promise.all(el.getAnimations().map((animation) => animation.finished))
                  })
                }
                await swatch.click()
                await expect(frame.getByRole('slider', { name: 'Hue' })).toBeVisible()
              },
            ],
            [
              'hover button',
              async (page) => {
                const frame = await template(page, kind.category)
                await frame.getByRole('button', { name: 'Text', exact: true }).first().hover()
              },
            ],
            [
              'focus button',
              async (page) => {
                const frame = await template(page, kind.category)
                await frame.getByRole('button', { name: 'Text', exact: true }).first().focus()
              },
            ],
          ] satisfies [string, Step][])),
    ])
  })

// ---------------------------------------------------------------- SVG Vector (apps/svg)

/** a new drawing with a rectangle drawn and selected, so every Edit row is enabled */
async function svgDrawing(page: Page, lang = 'en'): Promise<Locator> {
  if (lang !== 'en')
    await page.addInitScript((lang) => {
      try {
        localStorage.setItem('gladoffice.ui.language', lang)
      } catch {
        // an opaque frame has no storage
      }
    }, lang)
  await page.goto('/#/new/svg')
  const frame = await editor(page, 'svg')
  await frame.locator('.toolbar button').nth(2).click()
  const box = (await frame.locator('.canvas-viewport').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 8 })
  await page.mouse.up()
  await page.mouse.move(0, 0)
  return frame
}

/** the editor's menus beside File, by position: Edit, View, Help */
const svgMenuButton = (frame: Locator, index: number) =>
  frame.locator('nav [aria-haspopup="menu"]').nth(index)

async function svgMenu(frame: Locator, index: number) {
  await svgMenuButton(frame, index).click()
  await expect(frame.getByRole('menu')).toBeVisible()
}

test.describe('svg', () => {
  test.skip(!featureSvg, featureSvgOff)
  states('svg', [
    ['new', async (page) => void (await svgDrawing(page))],
    ['menu edit', async (page) => svgMenu(await svgDrawing(page), 0)],
    ['menu view', async (page) => svgMenu(await svgDrawing(page), 1)],
    [
      'menu row hover',
      async (page) => {
        const frame = await svgDrawing(page)
        await svgMenu(frame, 0)
        await frame.getByRole('menuitem').nth(2).hover()
      },
    ],
    [
      'menu danger hover',
      async (page) => {
        const frame = await svgDrawing(page)
        await svgMenu(frame, 0)
        await frame.locator('[role="menu"] .is-danger').hover()
      },
    ],
    [
      'menu row focus',
      async (page) => {
        const frame = await svgDrawing(page)
        await svgMenu(frame, 0)
        await frame.getByRole('menuitem').nth(2).focus()
      },
    ],
    ['hover menu button', async (page) => svgMenuButton(await svgDrawing(page), 1).hover()],
    [
      'hover tool button',
      async (page) => (await svgDrawing(page)).locator('.toolbar button').nth(4).hover(),
    ],
    [
      'layer context menu',
      async (page, at) => {
        test.skip(at.phone, 'the layers panel is folded on a phone')
        const frame = await svgDrawing(page)
        await frame.getByRole('tab', { name: 'Layers', exact: true }).click()
        await frame.locator('.layer-row').first().click({ button: 'right' })
        await expect(frame.getByRole('menu')).toBeVisible()
      },
    ],
    [
      'fill picker',
      async (page, at) => {
        test.skip(at.phone, 'the properties panel is folded on a phone')
        const frame = await svgDrawing(page)
        await frame.getByRole('tab', { name: 'Properties', exact: true }).click()
        await frame.getByRole('button', { name: 'Edit Fill', exact: true }).first().click()
        await expect(frame.locator('.color-popover')).toBeVisible()
      },
    ],
    ['rtl new', async (page) => void (await svgDrawing(page, 'ar'))],
    ['rtl menu edit', async (page) => svgMenu(await svgDrawing(page, 'ar'), 0)],
  ])
})
