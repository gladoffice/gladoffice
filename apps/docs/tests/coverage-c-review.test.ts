// SPDX-License-Identifier: Apache-2.0
// Review commands in a mounted Docs root: the Markup views, Previous/Next change, and the
// Comments pane's Reopen and Delete reply, checked on the document, the view and the saved
// file (docs/testing/coverage.md).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { parseDocx } from '@gladoffice/docx-engine'
import { collectRevisions } from '@gladoffice/docs-core/editor/revisions'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

type View = Awaited<ReturnType<typeof nativeRetirementDocs>>

/** The stylesheet's Markup-view rules: jsdom applies them to the mounted root. */
function markupRules() {
  const css = readFileSync(join(__dirname, '../src/renderer/styles.css'), 'utf8')
  const rules = css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('}')
    .filter((rule) => /\.rev-display-\w+ \.(doc-del|doc-ins)\b/.test(rule))
    .map((rule) => `${rule.trim()}}`)
  expect(rules.length).toBeGreaterThan(1)
  const style = document.head.appendChild(document.createElement('style'))
  style.textContent = rules.join('\n')
  return style
}

async function open() {
  const view = await nativeRetirementDocs()
  view.controller.editor.commands.insertContent('Keep gone end')
  flushSync()
  return view
}
function reviewTab(view: View) {
  view.target.querySelector<HTMLButtonElement>('[data-ribbon-tab="review"]')!.click()
  flushSync()
}
/** a Review ribbon control by its coverage id (data-command `review.<key>`) */
const command = (view: View, key: string) =>
  view.target.querySelector<HTMLButtonElement>(`[data-command="review.${key}"]`)!
function menuItem(view: View, opener: string, value: string) {
  view.target.querySelector<HTMLButtonElement>(`[data-opens="review.${opener}"]`)!.click()
  flushSync()
  const item = view.target.querySelector<HTMLButtonElement>(
    `[data-rb-panel] [data-command="review.${opener}"][data-value="${value}"]`,
  )
  expect(item, value).not.toBeNull()
  item!.click()
  flushSync()
}
/** "Keep new gone end": " new" a tracked insertion, "gone " a tracked deletion. */
function tracked(view: View) {
  reviewTab(view)
  command(view, 'ribbonTrackChanges').click()
  flushSync()
  expect(view.controller.trackChanges).toBe(true)
  const { editor } = view.controller
  editor.commands.deleteRange({ from: 6, to: 11 })
  editor.commands.insertContentAt(5, ' new')
  flushSync()
  expect(collectRevisions(editor.state.doc).map((r) => r.kind)).toEqual(['ins', 'del'])
  return editor
}
const shown = (view: View, selector: string) =>
  [...view.target.querySelectorAll<HTMLElement>(`.ProseMirror ${selector}`)].map(
    (el) => getComputedStyle(el).display !== 'none',
  )

it('Docs Review Markup views show and hide tracked insertions and deletions', async () => {
  const view = await open()
  const style = markupRules()
  try {
    tracked(view)
    const app = view.target.querySelector('.app')!
    expect(shown(view, '.doc-del')).toEqual([true])
    expect(shown(view, '.doc-ins')).toEqual([true])
    for (const [label, mode, del, ins] of [
      ['Simple Markup', 'simple', false, true],
      ['No Markup', 'none', false, true],
      ['Original', 'original', true, false],
      ['All Markup', 'all', true, true],
    ] as const) {
      menuItem(view, 'ribbonRevDisplay', mode)
      expect(view.controller.revisionDisplay).toBe(mode)
      expect(app.classList.contains(`rev-display-${mode}`)).toBe(mode !== 'all')
      expect(shown(view, '.doc-del'), label).toEqual([del])
      expect(shown(view, '.doc-ins'), label).toEqual([ins])
    }
    // a view only changes what is shown: the tracked changes are all still saved
    const { bytes } = await view.controller.serializeDocument()
    const runs = (await parseDocx(bytes)).blocks[0].runs ?? []
    expect(runs.filter((run) => run.ins).map((run) => run.text)).toEqual([' new'])
    expect(runs.filter((run) => run.del).map((run) => run.text)).toEqual(['gone '])
  } finally {
    style.remove()
  }
})

it('Docs Review Next and Previous change select each change, switching a hiding view to All Markup', async () => {
  const view = await open()
  const editor = tracked(view)
  const selected = () =>
    editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)
  editor.commands.setTextSelection(1)
  // the change count follows edits on a throttle; Next/Previous wait for it
  await vi.waitFor(() => expect(command(view, 'ribbonNextChange').disabled).toBe(false))
  command(view, 'ribbonNextChange').click()
  flushSync()
  expect(selected()).toBe(' new')
  command(view, 'ribbonNextChange').click()
  flushSync()
  expect(selected()).toBe('gone ')
  command(view, 'ribbonPrevChange').click()
  flushSync()
  expect(selected()).toBe(' new')
  // No Markup hides the deletion: going to it shows All Markup first, then selects it
  menuItem(view, 'ribbonRevDisplay', 'none')
  editor.commands.setTextSelection(1)
  command(view, 'ribbonNextChange').click()
  flushSync()
  expect(selected()).toBe(' new')
  expect(view.controller.revisionDisplay).toBe('none')
  command(view, 'ribbonNextChange').click()
  flushSync()
  expect(view.controller.revisionDisplay).toBe('all')
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(selected()).toBe('gone ')
  // navigation never edits the document
  expect(collectRevisions(editor.state.doc).map((r) => r.kind)).toEqual(['ins', 'del'])
})

async function commented() {
  const view = await open()
  const { controller } = view
  controller.editor.commands.setTextSelection({ from: 1, to: 5 })
  controller.startNewComment()
  flushSync()
  controller.submitNewComment('Parent note')
  flushSync()
  const parent = controller.comments[0].id
  expect(controller.replyToComment(parent, 'First reply')).toBe(true)
  flushSync()
  expect(controller.replyToComment(parent, 'Second reply')).toBe(true)
  flushSync()
  const pane = view.target.querySelector<HTMLElement>('.comments-pane')!
  expect(pane.querySelectorAll('.comment-reply')).toHaveLength(2)
  return { view, controller, pane, parent }
}
const savedComments = async (view: View) =>
  (await parseDocx((await view.controller.serializeDocument()).bytes)).comments
/** the Resolve / Reopen control of the comments pane (panel.comments-resolve) */
const buttonIn = (root: ParentNode, value: 'resolve' | 'reopen') =>
  root.querySelector<HTMLButtonElement>(
    `[data-command="panel.comments-resolve"][data-value="${value}"]`,
  )!

it('Docs Comments Reopen brings a resolved thread back as open, in the pane and the saved file', async () => {
  const { view, controller, pane } = await commented()
  buttonIn(pane, 'resolve').click()
  flushSync()
  expect(controller.comments.every((comment) => comment.done)).toBe(true)
  expect(pane.querySelector('.comment-thread')).toBeNull()
  pane.querySelector<HTMLButtonElement>('[data-opens="panel.comments-resolved"]')!.click()
  flushSync()
  buttonIn(pane, 'reopen').click()
  flushSync()
  expect(controller.comments.map((comment) => !!comment.done)).toEqual([false, false, false])
  expect(pane.querySelector('[data-opens="panel.comments-resolved"]')).toBeNull()
  expect(buttonIn(pane, 'resolve')).not.toBeNull()
  expect((await savedComments(view)).map((comment) => !!comment.done)).toEqual([
    false,
    false,
    false,
  ])
})

it('Docs Comments Delete reply removes only that reply, in the pane and the saved file', async () => {
  const { view, controller, pane, parent } = await commented()
  const reply = pane.querySelectorAll<HTMLElement>('.comment-reply')[0]
  reply.querySelector<HTMLButtonElement>('[data-command="panel.comments-delete-reply"]')!.click()
  flushSync()
  expect(controller.comments.map((comment) => comment.text)).toEqual([
    'Parent note',
    'Second reply',
  ])
  expect(pane.querySelectorAll('.comment-reply')).toHaveLength(1)
  const saved = await savedComments(view)
  expect(saved.map((comment) => comment.text)).toEqual(['Parent note', 'Second reply'])
  expect(saved[1].parentId).toBe(saved[0].id)
  expect(controller.comments[0].id).toBe(parent)
})
