// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect } from '@playwright/test'
import { repoRoot, type EditorRoot } from '../helpers'
import type { At, Session } from './session'

const WORDS = 'river stone quiet lantern harbour seven maple window 城市 été'.split(' ')
const content = (root: EditorRoot) => root.locator('.editor-scroll .tiptap').first()

/** The caret or a selection of a few characters in a paragraph chosen at random. */
async function place({ root, pick }: At, select = false) {
  const [a, b, c] = [pick(1e6), pick(1e6), pick(1e6)]
  await content(root).evaluate(
    (editor: HTMLElement, { a, b, c, select }) => {
      const texts: Text[] = []
      const walk = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, (node) =>
        node.parentElement!.closest('[contenteditable]') === editor && node.textContent!.trim()
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP,
      )
      while (walk.nextNode()) texts.push(walk.currentNode as Text)
      editor.focus()
      const text = texts[a % texts.length]
      if (!text) return
      const from = b % (text.length + 1)
      const to = select ? Math.min(text.length, from + 1 + (c % 12)) : from
      getSelection()!.setBaseAndExtent(text, from, text, to)
      text.parentElement!.scrollIntoView({ block: 'center' })
    },
    { a, b, c, select },
  )
}
const key =
  (keys: string[], select = false) =>
  async (at: At) => {
    await place(at, select)
    await at.page.keyboard.press(keys[at.pick(keys.length)]!)
  }

export const docs: Session = {
  kind: 'docs',
  name: 'session.docx',
  bytes: () => readFileSync(resolve(repoRoot, 'fixtures/docs/31-newsletter-layout.docx')),
  ready: async (_page, root) => {
    await content(root).click()
    await expect(content(root)).toBeFocused()
  },
  edits: {
    type: [
      10,
      async (at) => {
        await place(at)
        await at.page.keyboard.type(` ${WORDS[at.pick(WORDS.length)]}`)
      },
    ],
    split: [2, key(['Enter'])],
    erase: [4, key(['Backspace', 'Delete', 'Control+Backspace'])],
    cut: [2, key(['Delete', 'Control+x'], true)],
    mark: [5, key(['Control+b', 'Control+i', 'Control+u'], true)],
    align: [2, key(['Control+e', 'Control+l', 'Control+r', 'Control+j'])],
    copy: [
      3,
      async (at) => {
        await place(at, true)
        await at.page.keyboard.press('Control+c')
        await place(at)
        await at.page.keyboard.press('Control+v')
      },
    ],
  },
  shows: (_page, root) =>
    content(root).evaluate((editor: HTMLElement) => {
      const lines: string[] = []
      let block: Element | null = null
      let look = ''
      // a line under the text is not inherited: it may be on any element around it
      const underlined = (at: Element | null, end: Element): boolean =>
        !!at &&
        at !== end &&
        (getComputedStyle(at).textDecorationLine.includes('underline') ||
          underlined(at.parentElement, end))
      const walk = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
      while (walk.nextNode()) {
        const text = walk.currentNode as Text
        const parent = text.parentElement!
        // page gaps, list numbers and fields are drawn, not typed
        if (parent.closest('[contenteditable]') !== editor) continue
        const style = getComputedStyle(parent)
        const own = parent.closest('p, h1, h2, h3, h4, h5, h6, td') ?? editor
        const now = [
          Number(style.fontWeight) > 500 ? 'b' : '',
          style.fontStyle === 'italic' ? 'i' : '',
          underlined(parent, own) ? 'u' : '',
        ].join('')
        if (own !== block) lines.push(`\n${own.tagName} ${style.textAlign}: `)
        if (own !== block || now !== look) lines.push(`[${now}]`)
        lines.push(text.data)
        block = own
        look = now
      }
      return lines.join('')
    }),
}
