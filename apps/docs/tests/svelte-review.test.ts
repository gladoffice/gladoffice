// SPDX-License-Identifier: Apache-2.0
import { handleRevision } from '../src/renderer/settle-command'
import { presetPrompt } from './docs-preset-prompt'
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { Editor } from '@tiptap/core'
import { LANGS } from '@gladoffice/i18n'
import { platform } from '@gladoffice/platform'
import type { CommentInfo } from '@gladoffice/docx-engine'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import Review from '../src/web-svelte/Review.svelte'
import Comments from '../src/web-svelte/CommentsPanel.svelte'
import Compare from '../src/web-svelte/ComparePanel.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'

vi.mock('react', () => {
  throw new Error('Svelte review UI must not load React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose()
  document.body.replaceChildren()
  localStorage.clear()
  vi.restoreAllMocks()
})
function makeEditor() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: '<p>Review anchor</p>',
  })
  disposers.push(() => editor.destroy())
  return editor
}
function review() {
  const props: ComponentProps<typeof Review> = createComponentProps({
    editor: makeEditor(),
    lang: 'en',
    hasDoc: true,
    aiAvailable: true,
    dropdown: null,
    setDropdown: (updater: (previous: string | null) => string | null) => {
      props.dropdown = updater(props.dropdown)
    },
    onAiPreset: vi.fn(),
    commentCount: 3,
    openCommentCount: 2,
    resolvedCommentCount: 1,
    onShowComments: vi.fn(),
    canComment: true,
    onNewComment: vi.fn(),
    commentAtCaret: true,
    onDeleteComment: vi.fn(),
    onDeleteAllComments: vi.fn(),
    onGotoComment: vi.fn(),
    trackChanges: false,
    onTrackChanges: vi.fn(),
    spellcheck: true,
    onSpellcheck: vi.fn(),
    revisionDisplay: 'all',
    onRevisionDisplay: vi.fn(),
    revisionCount: 2,
    revisionsElsewhere: [],
    onAcceptRevision: vi.fn(),
    onRejectRevision: vi.fn(),
    onGotoRevision: vi.fn(),
    isProtected: false,
    commentsAllowed: false,
    trackChangesForced: false,
    protectActive: false,
    onProtectDoc: vi.fn(),
    onCompare: vi.fn(),
    onAccessibility: vi.fn(),
    readOnly: false,
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Review, { target, props })
  disposers.unshift(() => unmount(component))
  flushSync()
  const button = (key: StringKey, panel = false) =>
    (panel
      ? undefined
      : target.querySelector<HTMLButtonElement>(`[data-review-command="${key}"]`)) ??
    [
      ...target.querySelectorAll<HTMLButtonElement>(
        panel ? '[data-rb-panel] button' : 'button.rb-big',
      ),
    ].find((item) => item.textContent?.trim().replace(/ ✓$/, '') === translate(props.lang, key))!
  const click = async (key: StringKey, panel = false) => {
    button(key, panel).click()
    await tick()
  }
  return { props, target, button, click }
}
function comments(overrides: Partial<ComponentProps<typeof Comments>> = {}) {
  const props: ComponentProps<typeof Comments> = createComponentProps({
    lang: 'en',
    comments: [
      { id: 'c1', text: 'Thread', author: 'A' },
      { id: 'r1', text: 'Reply text', parentId: 'c1', author: 'B' },
      { id: 'c2', text: 'Resolved', done: true, author: 'C' },
    ],
    docNode: makeEditor().state.doc,
    composing: true,
    canEdit: true,
    onSubmitNew: vi.fn(),
    onReply: vi.fn(),
    onEdit: vi.fn(),
    onResolve: vi.fn(),
    onCancelNew: vi.fn(),
    onDelete: vi.fn(),
    onClose: vi.fn(),
    focus: null,
    ...overrides,
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Comments, { target, props })
  disposers.unshift(() => unmount(component))
  flushSync()
  const button = (key: StringKey, scope: ParentNode = target) =>
    [...scope.querySelectorAll<HTMLButtonElement>('button')].find(
      (item) => item.textContent?.trim() === translate(props.lang, key),
    )!
  return { props, target, button }
}
function input(element: HTMLTextAreaElement, value: string) {
  element.value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
function key(element: HTMLElement, value: string, ctrlKey = false) {
  element.dispatchEvent(
    new KeyboardEvent('keydown', { key: value, ctrlKey, bubbles: true, cancelable: true }),
  )
  flushSync()
}

it('Docs Svelte Review dispatches comment commands and revision menus', async () => {
  const ui = review()
  for (const [key, handler, argument] of [
    ['ribbonNewComment', 'onNewComment', undefined],
    ['ribbonShowComments', 'onShowComments', undefined],
    ['ribbonPrevComment', 'onGotoComment', -1],
    ['ribbonNextComment', 'onGotoComment', 1],
    ['ribbonPrevChange', 'onGotoRevision', -1],
    ['ribbonNextChange', 'onGotoRevision', 1],
    ['ribbonTrackChanges', 'onTrackChanges', true],
    ['ribbonSpellcheckBtn', 'onSpellcheck', false],
    ['ribbonCompare', 'onCompare', undefined],
    ['ribbonAccessibility', 'onAccessibility', undefined],
    ['ribbonProtectDoc', 'onProtectDoc', undefined],
  ] as const) {
    await ui.click(key)
    if (argument === undefined) expect(ui.props[handler]).toHaveBeenCalledWith()
    else expect(ui.props[handler]).toHaveBeenCalledWith(argument)
  }
  for (const [menu, item, handler, ...args] of [
    ['ribbonDeleteComment', 'ribbonDeleteComment', 'onDeleteComment'],
    ['ribbonDeleteComment', 'ribbonDeleteResolvedComments', 'onDeleteAllComments', true],
    ['ribbonDeleteComment', 'ribbonDeleteAllComments', 'onDeleteAllComments', false],
    ['ribbonAccept', 'ribbonAcceptOne', 'onAcceptRevision', false, handleRevision],
    ['ribbonAccept', 'ribbonAcceptAll', 'onAcceptRevision', true, handleRevision],
    ['ribbonReject', 'ribbonRejectOne', 'onRejectRevision', false, handleRevision],
    ['ribbonReject', 'ribbonRejectAll', 'onRejectRevision', true, handleRevision],
    ['ribbonRevDisplay', 'ribbonRevDisplaySimple', 'onRevisionDisplay', 'simple'],
    ['ribbonRevDisplay', 'ribbonRevDisplayAll', 'onRevisionDisplay', 'all'],
    ['ribbonRevDisplay', 'ribbonRevDisplayNone', 'onRevisionDisplay', 'none'],
    ['ribbonRevDisplay', 'ribbonRevDisplayOriginal', 'onRevisionDisplay', 'original'],
  ] as const) {
    await ui.click(menu)
    await ui.click(item, true)
    expect(ui.props[handler]).toHaveBeenCalledWith(...args)
    expect(ui.props.dropdown).toBeNull()
  }
})

it('Docs Svelte Review names the places beside the text that hold changes, and Accept All is open for them alone', async () => {
  const ui = review()
  ui.props.revisionCount = 0
  ui.props.revisionsElsewhere = [
    ['header', 2],
    ['footnotes', 1],
  ]
  await tick()
  await ui.click('ribbonAccept')
  expect(document.querySelector('.also-in')!.textContent).toBe(
    'Also in: headers (2), footnotes (1)',
  )
  expect(ui.button('ribbonAcceptOne', true).disabled).toBe(true)
  await ui.click('ribbonAcceptAll', true)
  expect(ui.props.onAcceptRevision).toHaveBeenCalledWith(true, handleRevision)
})

it('Docs Svelte Review rechecks read-only protection and forced tracking in open menus', async () => {
  const ui = review()
  await ui.click('ribbonAccept')
  ui.props.trackChangesForced = true
  await tick()
  expect(ui.button('ribbonAcceptAll', true).disabled).toBe(true)
  ui.button('ribbonAcceptAll', true).click()
  expect(ui.props.onAcceptRevision).not.toHaveBeenCalled()
  expect(ui.button('ribbonTrackChanges').disabled).toBe(true)
  ui.props.trackChangesForced = false
  ui.props.dropdown = null
  await tick()
  await ui.click('ribbonDeleteComment')
  ui.props.isProtected = true
  await tick()
  expect(ui.button('ribbonDeleteAllComments', true).disabled).toBe(true)
  ui.props.commentsAllowed = true
  ui.props.editor.setEditable(false)
  await tick()
  expect(ui.button('ribbonNewComment').disabled).toBe(false)
  await ui.click('ribbonDeleteAllComments', true)
  expect(ui.props.onDeleteAllComments).toHaveBeenCalledWith(false)
  ui.props.readOnly = true
  await tick()
  expect(ui.button('ribbonNewComment').disabled).toBe(true)
  expect(ui.button('ribbonCompare').disabled).toBe(false)
  expect(ui.button('ribbonRevDisplay').disabled).toBe(false)
  ui.props.hasDoc = false
  await tick()
  for (const button of ui.target.querySelectorAll<HTMLButtonElement>('.rb-big'))
    expect(button.disabled).toBe(true)
})

it('Docs Svelte Review retains menu focus across all UI languages', async () => {
  const ui = review()
  await ui.click('ribbonRevDisplay')
  const option = ui.button('ribbonRevDisplaySimple', true)
  option.focus()
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(ui.button('ribbonRevDisplaySimple', true)).toBe(option)
    expect(document.activeElement).toBe(option)
  }
  key(option, 'Escape')
  await tick()
  expect(ui.props.dropdown).toBeNull()
  expect(document.activeElement).toBe(ui.button('ribbonRevDisplay'))
})

it('Docs Svelte Review preserves selection and whole-document AI consent', async () => {
  const ui = review()
  const confirm = vi.spyOn(platform.dialogs, 'confirm').mockResolvedValue(false)
  await ui.click('ribbonEditorBtn')
  expect(ui.props.onAiPreset).not.toHaveBeenCalled()
  confirm.mockResolvedValue(true)
  await ui.click('ribbonEditorBtn')
  expect(ui.props.onAiPreset).toHaveBeenCalledWith('docs.proofread')
  expect(await presetPrompt('docs.proofread')).toBe(translate('en', 'ribbonEditorPrompt'))
  expect(localStorage.getItem('gladoffice.docs.aiRewriteAcknowledged')).toBe('1')
  ui.props.editor.commands.setTextSelection({ from: 1, to: 7 })
  await ui.click('ribbonEditorBtn')
  expect(ui.props.onAiPreset).toHaveBeenLastCalledWith('docs.proofread-selection')
  expect(await presetPrompt('docs.proofread-selection')).toBe(
    translate('en', 'ribbonEditorSelectionPrompt'),
  )
  expect(confirm).toHaveBeenCalledTimes(2)
  await ui.click('ribbonTranslate')
  // a selection into the 21 languages, and the whole document
  expect(ui.target.querySelectorAll('[data-rb-panel] [data-value]')).toHaveLength(21)
  expect(
    ui.target.querySelectorAll('[data-rb-panel] [data-command="review.translate-document"]'),
  ).toHaveLength(1)
  ui.target.querySelector<HTMLButtonElement>('[data-rb-panel] button')!.click()
  expect(ui.props.onAiPreset).toHaveBeenLastCalledWith('docs.translate-selection:en')
  expect(await presetPrompt('docs.translate-selection:en')).toBe(
    translate('en', 'ribbonTranslateSelectionPrompt', {
      lang: translate('en', 'ribbonLangEnglish'),
    }),
  )
  // Translate is there without a provider too (docs/spec/translate-offline.md)
  expect(ui.target.querySelectorAll('.gladoffice-ai')).toHaveLength(3)
})

it('Docs Svelte Comments creates replies and preserves drafts across all UI languages', async () => {
  const ui = comments()
  const draft = ui.target.querySelector<HTMLTextAreaElement>('.comment-compose textarea')!
  input(draft, '  New draft  ')
  draft.focus()
  draft.setSelectionRange(2, 5)
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(document.activeElement).toBe(draft)
    expect(draft.value).toBe('  New draft  ')
    expect(draft.selectionStart).toBe(2)
  }
  key(draft, 'Enter', true)
  expect(ui.props.onSubmitNew).toHaveBeenCalledWith('New draft')
  expect(draft.value).toBe('')
  ui.button('appReply').click()
  await tick()
  const reply = ui.target.querySelector<HTMLTextAreaElement>('.comment-thread-actions textarea')!
  input(reply, '  Reply draft ')
  key(reply, 'Enter', true)
  expect(ui.props.onReply).toHaveBeenCalledWith('c1', 'Reply draft')
  expect(ui.target.querySelector('.comment-thread-actions textarea')).toBeNull()
})

it('Docs Svelte Comments commits edits before resolve and cancels deleted drafts', async () => {
  const ui = comments()
  ui.target.querySelector<HTMLButtonElement>('.comment-reply .comment-card-edit')!.click()
  await tick()
  const edit = ui.target.querySelector<HTMLTextAreaElement>('.comment-reply textarea')!
  input(edit, ' Changed reply ')
  ui.button('appResolve').click()
  await tick()
  expect(ui.props.onEdit).toHaveBeenCalledWith('r1', 'Changed reply')
  expect(ui.props.onResolve).toHaveBeenCalledWith('c1', true)
  expect(vi.mocked(ui.props.onEdit).mock.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(ui.props.onResolve).mock.invocationCallOrder[0]!,
  )
  ui.target.querySelector<HTMLButtonElement>('.comment-card-edit')!.click()
  await tick()
  input(ui.target.querySelector<HTMLTextAreaElement>('.comment-card textarea')!, 'Unsaved')
  ui.target.querySelector<HTMLButtonElement>('.comment-card-del')!.click()
  await tick()
  expect(ui.props.onDelete).toHaveBeenCalledWith('c1')
  expect(ui.props.onEdit).toHaveBeenCalledOnce()
  expect(ui.target.querySelector('.comment-card textarea')).toBeNull()
})

it('Docs Svelte Comments blocks stale composers after permissions change', async () => {
  const ui = comments()
  ui.target.querySelector<HTMLButtonElement>('.comment-card-edit')!.click()
  await tick()
  const edit = ui.target.querySelector<HTMLTextAreaElement>('.comment-card textarea')!
  const draft = ui.target.querySelector<HTMLTextAreaElement>('.comment-compose textarea')!
  input(edit, 'Saved too late')
  input(draft, 'Created too late')
  ui.props.canEdit = false
  await tick()
  key(edit, 'Enter', true)
  key(draft, 'Enter', true)
  ui.button('appResolve').click()
  ui.target.querySelector<HTMLButtonElement>('.comment-card-del')!.click()
  expect(ui.props.onEdit).not.toHaveBeenCalled()
  expect(ui.props.onSubmitNew).not.toHaveBeenCalled()
  expect(ui.props.onResolve).not.toHaveBeenCalled()
  expect(ui.props.onDelete).not.toHaveBeenCalled()
  expect(edit.disabled).toBe(true)
  expect(draft.value).toBe('Created too late')
})

it('Docs Svelte Comments reveals focused resolved threads and follows document anchors', async () => {
  const scroll = vi.fn()
  const originalScroll = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = scroll
  disposers.push(() => {
    HTMLElement.prototype.scrollIntoView = originalScroll
  })
  const ui = comments()
  const content = document.body.appendChild(document.createElement('div'))
  content.className = 'ProseMirror'
  content.innerHTML = '<span class="doc-comment" data-comment-ids="c1 c2">Anchor text</span>'
  ui.props.comments = [...ui.props.comments]
  await tick()
  expect(ui.target.querySelector('.comment-anchor')?.textContent).toContain('Anchor text')
  ui.target.querySelector<HTMLButtonElement>('.comment-card')!.click()
  expect(content.querySelector('.doc-comment')?.classList.contains('doc-comment-flash')).toBe(true)
  expect(ui.target.querySelector('[data-comment-id="c2"]')).toBeNull()
  ui.props.focus = { id: 'c2', nonce: 1 }
  await tick()
  await tick()
  expect(ui.target.querySelector('[data-comment-id="c2"] .active')).not.toBeNull()
  expect(scroll).toHaveBeenCalled()
  const count = scroll.mock.calls.length
  ui.props.lang = 'fr'
  await tick()
  expect(scroll).toHaveBeenCalledTimes(count)
  vi.unstubAllGlobals()
})

it('Docs Svelte Compare renders changes unchanged runs and identical results', async () => {
  const props: ComponentProps<typeof Compare> = createComponentProps({
    lang: 'en',
    otherName: 'Comparison.docx',
    entries: [
      { kind: 'same', left: 'First', right: 'First' },
      { kind: 'same', left: 'Second', right: 'Second' },
      { kind: 'changed', left: 'Before', right: 'After' },
      { kind: 'added', right: '' },
      { kind: 'removed', left: 'Gone' },
    ],
    onClose: vi.fn(),
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Compare, { target, props })
  disposers.unshift(() => unmount(component))
  flushSync()
  expect(target.querySelectorAll('.compare-same')).toHaveLength(1)
  expect(target.querySelector('.compare-same')?.textContent).toBe(
    translate('en', 'appCompareSameRun', { n: 2 }),
  )
  expect(target.querySelector('.compare-changed')?.textContent).toContain('Before')
  expect(target.querySelector('.compare-changed')?.textContent).toContain('After')
  expect(target.querySelector('.compare-added')?.textContent?.trim()).toBe(
    translate('en', 'appEmptyParagraph'),
  )
  expect(target.querySelector('.compare-removed .compare-right')).toBeNull()
  const close = target.querySelector<HTMLButtonElement>('button')!
  close.focus()
  for (const lang of LANGS) {
    props.lang = lang
    await tick()
    expect(document.activeElement).toBe(close)
  }
  close.click()
  expect(props.onClose).toHaveBeenCalledOnce()
  props.entries = [{ kind: 'same', left: 'Same', right: 'Same' }]
  await tick()
  expect(target.querySelector('.comments-empty')?.textContent).toBe(
    translate(props.lang, 'appCompareIdentical'),
  )
})

it('Docs Svelte Comments retains reply and edit focus across languages and cancels with Escape', async () => {
  const ui = comments()
  ui.button('appReply').click()
  await tick()
  const reply = ui.target.querySelector<HTMLTextAreaElement>('.comment-thread-actions textarea')!
  input(reply, 'Draft reply')
  reply.focus()
  reply.setSelectionRange(1, 4)
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(document.activeElement).toBe(reply)
    expect(reply.value).toBe('Draft reply')
    expect(reply.selectionStart).toBe(1)
  }
  key(reply, 'Escape')
  expect(ui.props.onReply).not.toHaveBeenCalled()
  ui.target.querySelector<HTMLButtonElement>('.comment-card-edit')!.click()
  await tick()
  const edit = ui.target.querySelector<HTMLTextAreaElement>('.comment-card textarea')!
  input(edit, 'Draft edit')
  edit.focus()
  edit.setSelectionRange(2, 4)
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(document.activeElement).toBe(edit)
    expect(edit.value).toBe('Draft edit')
    expect(edit.selectionStart).toBe(2)
  }
  key(edit, 'Escape')
  expect(ui.props.onEdit).not.toHaveBeenCalled()
  expect(ui.target.querySelector('.comment-card textarea')).toBeNull()
})

it('Docs Svelte Comments does not submit a reply after permission or target removal', async () => {
  const ui = comments()
  ui.button('appReply').click()
  await tick()
  const reply = ui.target.querySelector<HTMLTextAreaElement>('.comment-thread-actions textarea')!
  input(reply, 'Late reply')
  ui.props.canEdit = false
  await tick()
  key(reply, 'Enter', true)
  expect(ui.props.onReply).not.toHaveBeenCalled()
  ui.props.canEdit = true
  ui.props.comments = ui.props.comments.filter(
    (comment: CommentInfo) => comment.id !== 'c1' && comment.id !== 'r1',
  )
  await tick()
  key(reply, 'Enter', true)
  expect(ui.props.onReply).not.toHaveBeenCalled()
})

it('Docs Svelte Review keeps revision summaries readable and gates comment targets', async () => {
  const ui = review()
  await ui.click('ribbonAiComments')
  expect(ui.props.onAiPreset).toHaveBeenLastCalledWith('docs.comments')
  expect(await presetPrompt('docs.comments')).toBe(translate('en', 'ribbonAiCommentsPrompt'))
  ui.props.isProtected = true
  ui.props.trackChangesForced = true
  await tick()
  expect(ui.button('ribbonAiComments').disabled).toBe(true)
  await ui.click('ribbonAiRevisions')
  expect(ui.props.onAiPreset).toHaveBeenLastCalledWith('docs.revisions')
  expect(await presetPrompt('docs.revisions')).toBe(translate('en', 'ribbonAiRevisionsPrompt'))
  ui.props.commentsAllowed = true
  ui.props.commentAtCaret = false
  ui.props.resolvedCommentCount = 0
  await tick()
  await ui.click('ribbonDeleteComment')
  expect(ui.button('ribbonDeleteComment', true).disabled).toBe(true)
  expect(ui.button('ribbonDeleteResolvedComments', true).disabled).toBe(true)
  expect(ui.button('ribbonDeleteAllComments', true).disabled).toBe(false)
  ui.props.openCommentCount = 0
  ui.props.revisionCount = 0
  await tick()
  for (const key of [
    'ribbonPrevComment',
    'ribbonNextComment',
    'ribbonAiComments',
    'ribbonPrevChange',
    'ribbonNextChange',
    'ribbonAiRevisions',
  ] as const)
    expect(ui.button(key).disabled).toBe(true)
})

function anchoredEditor(text: string) {
  const editor = makeEditor()
  editor.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        content: [{ type: 'text', text, marks: [{ type: 'comment', attrs: { ids: 'c1' } }] }],
      },
    ],
  })
  const root = editor.view.dom
  const anchor = root.querySelector<HTMLElement>('.doc-comment')!
  const scroll = vi.fn()
  anchor.scrollIntoView = scroll
  return { editor, root, anchor, scroll }
}

it('Docs Svelte Comments isolates anchors between editors with overlapping comment IDs', async () => {
  const first = anchoredEditor('First document anchor')
  const second = anchoredEditor('Second document anchor')
  const firstUi = comments({ docNode: first.editor.state.doc, anchorRoot: first.root })
  const secondUi = comments({ docNode: second.editor.state.doc, anchorRoot: second.root })
  expect(firstUi.target.querySelector('.comment-anchor')?.textContent).toBe(
    '“First document anchor”',
  )
  expect(secondUi.target.querySelector('.comment-anchor')?.textContent).toBe(
    '“Second document anchor”',
  )
  firstUi.target.querySelector<HTMLElement>('.comment-card')!.click()
  await tick()
  expect(first.scroll).toHaveBeenCalledOnce()
  expect(second.scroll).not.toHaveBeenCalled()
  expect(first.anchor.classList.contains('doc-comment-flash')).toBe(true)
  expect(second.anchor.classList.contains('doc-comment-flash')).toBe(false)
  first.anchor.classList.remove('doc-comment-flash')
  key(secondUi.target.querySelector<HTMLElement>('.comment-card')!, 'Enter')
  expect(second.scroll).toHaveBeenCalledOnce()
  expect(first.scroll).toHaveBeenCalledOnce()
  expect(second.anchor.classList.contains('doc-comment-flash')).toBe(true)
  expect(first.anchor.classList.contains('doc-comment-flash')).toBe(false)
})

it('Docs Svelte Comments follows root changes without losing drafts or using unrelated anchors', async () => {
  const first = anchoredEditor('Old anchor')
  const second = anchoredEditor('Current anchor')
  const ui = comments({ docNode: first.editor.state.doc, anchorRoot: first.root })
  const draft = ui.target.querySelector<HTMLTextAreaElement>('.comment-compose textarea')!
  input(draft, 'Unsent comment')
  draft.focus()
  ui.props.anchorRoot = second.root
  await tick()
  expect(ui.target.querySelector('.comment-anchor')?.textContent).toBe('“Current anchor”')
  expect(document.activeElement).toBe(draft)
  expect(draft.value).toBe('Unsent comment')
  ui.target.querySelector<HTMLElement>('.comment-card')!.click()
  expect(first.scroll).not.toHaveBeenCalled()
  expect(second.scroll).toHaveBeenCalledOnce()
  ui.props.anchorRoot = null
  await tick()
  expect(ui.target.querySelector('.comment-anchor')).toBeNull()
  ui.target.querySelector<HTMLElement>('.comment-card')!.click()
  expect(first.scroll).not.toHaveBeenCalled()
  expect(second.scroll).toHaveBeenCalledOnce()
})
