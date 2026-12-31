// SPDX-License-Identifier: Apache-2.0
// The File button is the kind colour at rest, on hover and open, its label readable (4.5:1), in
// both themes, in every editor and viewer (docs/spec/shell.md, UI consistency): no editor's
// blanket button rule reaches it.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import {
  closeActive,
  dropFile,
  editor,
  fallbackFileApis,
  feature3d,
  featureSvg,
  featureVideo,
  repoRoot,
  type Kind,
} from './helpers'

test.setTimeout(600_000)

const fixture = (name: string) =>
  readFileSync(resolve(repoRoot, 'e2e/fixtures/conversion-matrix/viewers', name))

interface Case {
  /** what the report calls it */
  name: string
  kind: Kind
  /** the `--kind-<token>-accent` colour; none: the editor's own --accent (Docs, Sheets, PDF) */
  token?: string
  open(page: Page): Promise<void>
}

/** a new document from its new link (`#/new/<type>`; shell.md, New links) */
const newLink = (type: string) => async (page: Page) => {
  await page.goto('about:blank')
  await page.goto(`/#/new/${type}`)
}

/** a file dropped on Home, which opens it in its viewer */
const dropped = (name: string, bytes: Buffer, mimeType: string) => async (page: Page) => {
  await page.goto('about:blank')
  await page.goto('/')
  await dropFile(page, name, bytes, mimeType)
}

const NS = 'http://schemas.microsoft.com/xps/2005/06'
const xps = zipSync({
  '_rels/.rels': strToU8(
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="R0" Type="${NS}/fixedrepresentation" Target="/FixedDocSeq.fdseq"/></Relationships>`,
  ),
  'FixedDocSeq.fdseq': strToU8(
    `<FixedDocumentSequence xmlns="${NS}"><DocumentReference Source="Documents/1/FixedDoc.fdoc"/></FixedDocumentSequence>`,
  ),
  'Documents/1/FixedDoc.fdoc': strToU8(
    `<FixedDocument xmlns="${NS}"><PageContent Source="Pages/1.fpage"/></FixedDocument>`,
  ),
  'Documents/1/Pages/1.fpage': strToU8(
    `<FixedPage xmlns="${NS}" Width="816" Height="1056"><Path Data="M 96,96 L 720,96 720,300 96,300 Z" Fill="#FF3366AA"/></FixedPage>`,
  ),
})
const dxf = [
  [0, 'SECTION'],
  [2, 'ENTITIES'],
  [0, 'LINE'],
  [8, '0'],
  [10, 0],
  [20, 0],
  [11, 100],
  [21, 50],
  [0, 'ENDSEC'],
  [0, 'EOF'],
]
  .map(([code, value]) => `${code}\n${value}\n`)
  .join('')
const ics =
  'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//t//t//EN\r\nBEGIN:VEVENT\r\nUID:1\r\n' +
  'DTSTAMP:20261101T000000Z\r\nDTSTART:20261102T100000Z\r\nDTEND:20261102T110000Z\r\n' +
  'SUMMARY:Meet\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'
const ipynb = JSON.stringify({
  nbformat: 4,
  nbformat_minor: 5,
  metadata: {},
  cells: [{ cell_type: 'markdown', metadata: {}, source: ['# Title'] }],
})

const cases: Case[] = [
  { name: 'docs', kind: 'docs', open: newLink('docs') },
  { name: 'sheets', kind: 'sheets', open: newLink('sheets') },
  { name: 'pdf', kind: 'pdf', open: newLink('pdf') },
  { name: 'slides', kind: 'slides', token: 'slides', open: newLink('slides') },
  { name: 'design', kind: 'design', token: 'design', open: newLink('design') },
  { name: 'web', kind: 'design', token: 'web', open: newLink('site') },
  ...(featureVideo
    ? [{ name: 'movie', kind: 'design' as const, token: 'movie', open: newLink('video') }]
    : []),
  { name: 'image', kind: 'image', token: 'image', open: newLink('image') },
  ...(featureSvg
    ? [{ name: 'svg', kind: 'svg' as const, token: 'svg', open: newLink('svg') }]
    : []),
  { name: 'code', kind: 'code', token: 'code', open: newLink('text') },
  { name: 'music', kind: 'music', token: 'music', open: newLink('music') },
  { name: 'audio', kind: 'audio', token: 'audio', open: newLink('audio') },
  { name: 'subtitles', kind: 'subtitles', token: 'subtitles', open: newLink('subtitles') },
  ...(feature3d
    ? [{ name: 'scene3d', kind: 'scene3d' as const, token: 'scene3d', open: newLink('3d') }]
    : []),
  {
    name: 'ebook',
    kind: 'ebook',
    token: 'ebook',
    open: dropped('comic.cbz', fixture('comic.cbz'), 'application/vnd.comicbook+zip'),
  },
  {
    name: 'archive',
    kind: 'archive',
    token: 'archive',
    open: dropped(
      'notes.zip',
      Buffer.from(zipSync({ 'notes/readme.txt': strToU8('Hello') })),
      'application/zip',
    ),
  },
  {
    name: 'font',
    kind: 'font',
    token: 'font',
    open: dropped('matrix.otf', fixture('matrix.otf'), 'font/otf'),
  },
  {
    name: 'email',
    kind: 'email',
    token: 'email',
    open: dropped('mail.eml', fixture('mail.eml'), 'message/rfc822'),
  },
  {
    name: 'calendar',
    kind: 'calendar',
    token: 'calendar',
    open: dropped('cal.ics', Buffer.from(ics), 'text/calendar'),
  },
  {
    name: 'notebook',
    kind: 'notebook',
    token: 'notebook',
    open: dropped('nb.ipynb', Buffer.from(ipynb), 'application/x-ipynb+json'),
  },
  {
    name: 'video',
    kind: 'video',
    token: 'video',
    open: dropped('clip.mp4', fixture('clip.mp4'), 'video/mp4'),
  },
  {
    name: 'model',
    kind: 'model',
    token: 'model',
    open: dropped('cube.glb', fixture('cube.glb'), 'model/gltf-binary'),
  },
  {
    name: 'paged',
    kind: 'paged',
    token: 'paged',
    open: dropped('page.xps', Buffer.from(xps), 'application/vnd.ms-xpsdocument'),
  },
  { name: 'cad', kind: 'cad', token: 'cad', open: dropped('plan.dxf', Buffer.from(dxf), '') },
  {
    name: 'hex',
    kind: 'hex',
    token: 'hex',
    // no new link: the Other viewers/editors page opens any file in it
    open: async (page) => {
      await page.goto('about:blank')
      await page.goto('/#/viewers')
      const chooser = page.waitForEvent('filechooser')
      await page.locator('.viewer-choice.hex').click()
      await (
        await chooser
      ).setFiles({
        name: 'blob.bin',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from([0, 1, 2, 3]),
      })
    },
  },
]

/** the colours the trigger should show, read where it is, from the kind's tokens */
function expectedColours(trigger: Locator, token: string | undefined) {
  return trigger.evaluate((element, token) => {
    const view = element.ownerDocument.defaultView!
    const probe = element.ownerDocument.createElement('span')
    // beside the trigger: the editor's own variables apply to it
    element.parentElement!.append(probe)
    const read = (value: string) => {
      probe.style.backgroundColor = ''
      probe.style.backgroundColor = value
      return view.getComputedStyle(probe).backgroundColor
    }
    const colours = {
      rest: read(token ? `var(--kind-${token}-accent)` : 'var(--accent)'),
      hover: read(token ? `var(--kind-${token}-accent-hover)` : 'var(--accent-dark)'),
    }
    probe.remove()
    return colours
  }, token)
}

/** the trigger's background and label colours, and the label's contrast ratio (WCAG) */
const colours = (trigger: Locator) =>
  trigger.evaluate((element) => {
    const style = element.ownerDocument.defaultView!.getComputedStyle(element)
    // any CSS colour (rgb, color-mix, oklab) as sRGB, through a 1 px canvas
    const context = element.ownerDocument.createElement('canvas').getContext('2d')!
    const srgb = (colour: string) => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = colour
      context.fillRect(0, 0, 1, 1)
      return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)]
    }
    const luminance = (colour: string) => {
      const [r, g, b] = srgb(colour).map((v) => {
        const c = v / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    const [light, dark] = [luminance(style.color), luminance(style.backgroundColor)].sort(
      (a, b) => b - a,
    )
    return {
      background: style.backgroundColor,
      text: style.color,
      contrast: Math.round(((light! + 0.05) / (dark! + 0.05)) * 100) / 100,
    }
  })

/** the trigger's colours once they settle on `want` (a transition may run), else the last */
async function settled(trigger: Locator, want: string) {
  let last = await colours(trigger)
  for (let i = 0; i < 25 && last.background !== want; i++) {
    await trigger.page().waitForTimeout(200)
    last = await colours(trigger)
  }
  return last
}

for (const theme of ['light', 'dark'] as const)
  test(`the File button is the kind colour at rest and on hover in ${theme}`, async ({ page }) => {
    await fallbackFileApis(page)
    await page.addInitScript((t) => localStorage.setItem('gladoffice.ui.theme', t), theme)
    await page.emulateMedia({ colorScheme: theme })
    // every kind is checked; the report names each one that fails and how
    const failures: string[] = []
    for (const item of cases) {
      await test.step(item.name, async () => {
        try {
          await item.open(page)
          const root = await editor(page, item.kind)
          const trigger = root.locator('.gladoffice-file-menu-trigger')
          const expected = await expectedColours(trigger, item.token)
          if (expected.rest === 'rgba(0, 0, 0, 0)')
            failures.push(`${item.name}: no kind colour where the trigger is`)
          await page.mouse.move(0, 0)
          const rest = await settled(trigger, expected.rest)
          if (rest.background !== expected.rest)
            failures.push(`${item.name} at rest: ${rest.background}, not ${expected.rest}`)
          await trigger.hover()
          const hover = await settled(trigger, expected.hover)
          if (hover.background !== expected.hover)
            failures.push(`${item.name} on hover: ${hover.background}, not ${expected.hover}`)
          // open: the hover colour stays while the menu shows (`.open`)
          await trigger.click()
          await expect(trigger).toHaveClass(/\bopen\b/)
          await page.mouse.move(0, 0)
          const open = await settled(trigger, expected.hover)
          if (open.background !== expected.hover)
            failures.push(`${item.name} open: ${open.background}, not ${expected.hover}`)
          // the label reads in every state (WCAG AA, 4.5:1)
          for (const [state, seen] of [
            ['at rest', rest],
            ['on hover', hover],
            ['open', open],
          ] as const)
            if (seen.contrast < 4.5)
              failures.push(
                `${item.name} ${state}: label ${seen.text} on ${seen.background} is ${seen.contrast}:1`,
              )
          await page.keyboard.press('Escape')
          await expect(trigger).not.toHaveClass(/\bopen\b/)
          await closeActive(page)
        } catch (error) {
          failures.push(`${item.name}: ${String(error).split('\n')[0]}`)
        }
      })
    }
    expect(failures).toEqual([])
  })
