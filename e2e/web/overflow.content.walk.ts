// SPDX-License-Identifier: Apache-2.0
// The overflow walk with long user content (docs/testing/overflow.md, Long content): a file
// whose own name and inner names are long, as many words and as one word of 120 characters.
import { editorRoot } from '../sweep/clicker'
import { dropFile, editor, type Kind } from './helpers'
import { dealt, leave, minutes, openPage, out, say, test, wanted, widths } from './overflow-fixture'
import { longFiles } from './overflow-samples'
import { longWord, longWords, Walk } from './overflow-walk'

const mine = dealt()
for (const { id, kind, extension, bytes } of longFiles.filter(wanted))
  for (const [content, text] of [
    ['long-words', longWords],
    ['long-word', longWord],
  ] as const)
    for (const width of widths.filter(mine))
      test(`${id} with ${content} at ${width}`, async ({ browser, prepared }) => {
        const page = await openPage(browser, prepared, width)
        // the name on comments and annotations (packages/ui/src/user-name.ts)
        await page.addInitScript(
          (name) => localStorage.setItem('gladoffice.ui.userName', name),
          text,
        )
        const file = await bytes(text)
        const fresh = async () => {
          await leave(page)
          await page.goto('/')
          await dropFile(page, `${text}.${extension}`, file, '')
          await editor(page, kind as Kind)
          return editorRoot(page, kind)
        }
        const root = await fresh()
        const walk = new Walk(page, prepared, out, `${id}+${content}`, width, fresh, root, content)
        // the shell's own places of the name: the tab, its menu and the recent files
        await walk.also('tab menu', () =>
          page.locator('.tab[aria-selected="true"]').click({ button: 'right' }),
        )
        await walk.also('tab rename', () => page.locator('.tab[aria-selected="true"]').dblclick())
        const part = await walk.run(minutes)
        await walk.also('Home with recent files', () => page.locator('header .brand').click())
        walk.write()
        say(part)
        await page.context().close()
      })
