// SPDX-License-Identifier: Apache-2.0
// docs/spec/document-accessibility.md, Part A: the Check Accessibility panel and the assistant's
// check_accessibility show what the core checker finds, and fix it through ops.
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { Editor, type JSONContent } from '@tiptap/core'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { altOfNode } from '@gladoffice/docs-core/accessibility'
import { numberBlocks } from '@gladoffice/docs-core/ai/block-numbers'
import { loadMoreOps } from '@gladoffice/docs-core/ai/more-op-catalog'
import { executeTool } from '@gladoffice/docs-core/ai/tools'
import { pictureNode } from '@gladoffice/docs-core/ai/floating-ops'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { latexParserReady } from '@gladoffice/docs-core/editor/equation'
import AccessibilityPanel from '../src/web-svelte/AccessibilityPanel.svelte'

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg=='
const disposers: (() => void | Promise<void>)[] = []
beforeAll(async () => {
  await Promise.all([loadMoreOps(), latexParserReady])
})
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose()
  document.body.replaceChildren()
})

function makeEditor(): Editor {
  const picture = pictureNode({
    base64: PNG,
    mime: 'image/png',
    naturalWidth: 2,
    naturalHeight: 2,
  }) as { node: JSONContent }
  const text = (value: string) => [{ type: 'text', text: value }]
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        { type: 'docHeading', attrs: { level: 1 }, content: text('Report') },
        { type: 'docHeading', attrs: { level: 3 }, content: text('Costs') },
        picture.node,
        { type: 'docParagraph', content: text('A view of the lake in spring.') },
      ],
    },
  })
  disposers.unshift(() => editor.destroy())
  return editor
}

function infoOf(start: DocInfo) {
  let held = start
  return {
    read: () => Promise.resolve(held),
    choose: (next: DocInfo) => {
      held = next
    },
  }
}

async function panel(overrides: Partial<ComponentProps<typeof AccessibilityPanel>> = {}) {
  const editor = makeEditor()
  const access = infoOf({ language: ['en'] })
  const props: ComponentProps<typeof AccessibilityPanel> = createComponentProps({
    editor,
    documentKey: 1,
    info: () => access,
    pageColor: null,
    canEdit: true,
    onClose: vi.fn(),
    onError: vi.fn(),
    lang: 'en',
    ...overrides,
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(AccessibilityPanel, { target, props })
  disposers.unshift(() => unmount(component))
  const rules = () =>
    [...target.querySelectorAll<HTMLElement>('[data-rule]')].map((el) => el.dataset.rule)
  const button = (rule: string, label: string) =>
    [...target.querySelectorAll<HTMLButtonElement>(`[data-rule="${rule}"] button`)].find(
      (el) => el.textContent!.trim() === label,
    )!
  const settled = (expected: string[]) => vi.waitFor(() => expect(rules()).toEqual(expected))
  flushSync()
  await tick()
  return { editor, access, props, target, button, settled }
}

it('the panel lists the findings by rule, and each fix takes its row away until nothing is left', async () => {
  const { editor, access, props, target, button, settled } = await panel()
  await settled(['missing_alt_text', 'heading_skip', 'no_title'])

  button('heading_skip', 'Make it Heading 2').click()
  await settled(['missing_alt_text', 'no_title'])
  expect(editor.state.doc.child(1).attrs.level).toBe(2)

  button('no_title', 'Use “Report”').click()
  await settled(['missing_alt_text'])
  expect(await access.read()).toMatchObject({ title: 'Report', language: ['en'] })

  target.querySelector<HTMLInputElement>('input[name="text"]')!.value = 'The lake in spring'
  button('missing_alt_text', 'Save').click()
  await settled([])
  expect(altOfNode(editor.state.doc.child(2))).toEqual({ text: 'The lake in spring' })
  expect(target.textContent).toContain('Nothing found.')
  expect(props.onError).not.toHaveBeenCalled()

  editor.commands.undo()
  await settled(['missing_alt_text'])
  button('missing_alt_text', 'Decorative').click()
  await settled([])
  expect(altOfNode(editor.state.doc.child(2))).toEqual({ text: '', decorative: true })
})

it('a text typed for a picture stays with it, and a block the assistant has numbered is the one fixed', async () => {
  const { editor, target, button, settled } = await panel()
  await settled(['missing_alt_text', 'heading_skip', 'no_title'])
  const second = { ...editor.state.doc.child(2).attrs, alt: { text: 'Kept' } }
  numberBlocks(editor.state.doc)
  const type = editor.schema.nodes.docProtected!
  editor.view.dispatch(editor.state.tr.insert(editor.state.doc.content.size, type.create(second)))
  const input = () => target.querySelector<HTMLInputElement>('input[name="text"]')!
  input().value = 'The lake'
  const intro = editor.schema.nodes.docParagraph!.create(null, editor.schema.text('Intro'))
  editor.view.dispatch(editor.state.tr.insert(0, intro))
  await vi.waitFor(() => expect(button('missing_alt_text', 'Save')).toBeTruthy())
  await new Promise((done) => setTimeout(done, 500))
  expect(input().value).toBe('The lake')
  button('missing_alt_text', 'Save').click()
  await settled(['heading_skip', 'no_title'])
  expect(altOfNode(editor.state.doc.child(3))).toEqual({ text: 'The lake' })
  expect(altOfNode(editor.state.doc.lastChild!)).toEqual({ text: 'Kept' })
})

it('a title chosen in Document Properties takes its row away', async () => {
  const { access, props, settled } = await panel()
  await settled(['missing_alt_text', 'heading_skip', 'no_title'])
  const chosen = { language: ['en'], title: 'Chosen' }
  access.choose(chosen)
  props.chosenInfo = chosen
  await settled(['missing_alt_text', 'heading_skip'])
})

it('a press on a finding selects its place, and a document that cannot be edited offers no fix', async () => {
  const { editor, target, button, settled } = await panel({ canEdit: false })
  await settled(['missing_alt_text', 'heading_skip', 'no_title'])
  button('heading_skip', 'Costs').click()
  const { from, to } = editor.state.selection
  expect(editor.state.doc.textBetween(from, to)).toBe('Costs')
  for (const fix of target.querySelectorAll<HTMLButtonElement>('.accessibility-fix'))
    expect(fix.disabled).toBe(true)
})

it('check_accessibility names each finding with its block and the op that settles it', async () => {
  const editor = makeEditor()
  const call = (extras = {}) =>
    executeTool(
      editor,
      { id: 't', name: 'check_accessibility', input: {} },
      { bullet: null, ordered: null },
      undefined,
      undefined,
      null,
      undefined,
      undefined,
      undefined,
      undefined,
      extras,
    )
  const { output, mutated } = await call({ info: infoOf({}) })
  expect(mutated).toBe(false)
  expect(output).toContain('fix: {"op":"setHeadingLevel","target":{"blockIndexes":[1]},"level":2}')
  expect(output).toMatch(/block 2 \[missing_alt_text\] "A view of the lake in spring\."/)
  expect(output).toContain('[no_title]')
  // without the file's Info nothing is claimed of it
  expect((await call()).output).not.toContain('no_title')
})
