<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // Review › Check Accessibility (docs/spec/document-accessibility.md, Part A): what the core
  // checker finds, by rule. It follows the document while it is open; every fix is an op.
  import { untrack } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import { closeHistory } from '@tiptap/pm/history'
  import type { Lang } from '@gladoffice/i18n'
  import { runDocInfoOps } from '@gladoffice/ooxml-repair/doc-info-op'
  import { documentLanguage } from '@gladoffice/templates/detect-lang'
  import {
    ACCESSIBILITY_RULES,
    checkEditor,
    selectFinding,
    type AccessibilityFinding,
  } from '@gladoffice/docs-core/accessibility'
  import { blockNumber } from '@gladoffice/docs-core/ai/block-numbers'
  import type { AiInfoAccess } from '@gladoffice/docs-core/ai/info-tool'
  import { loadMoreOps } from '@gladoffice/docs-core/ai/more-op-catalog'
  import { executeOps, type Op } from '@gladoffice/docs-core/ai/ops'
  import { exportedText } from '@gladoffice/docs-core/editor/headings'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import { accessibilityText } from '@gladoffice/ui/svelte/accessibility-strings'
  import AccessibilityFindings, {
    type AccessibilityRow,
  } from '@gladoffice/ui/svelte/AccessibilityFindings.svelte'
  import Icon from './ReviewIcon.svelte'

  let {
    editor,
    documentKey,
    info,
    chosenInfo,
    pageColor,
    canEdit,
    onClose,
    onError,
    lang,
  }: {
    editor: Editor
    /** the open file: another one is checked at once */
    documentKey: unknown
    info(): AiInfoAccess
    /** the Info chosen since the file was opened: another one is checked at once */
    chosenInfo?: unknown
    pageColor: string | null
    canEdit: boolean
    onClose(): void
    onError(error: unknown): void
    lang: Lang
  } = $props()

  let found = $state.raw<(AccessibilityFinding & { node: number })[] | null>(null)
  let checked: unknown
  let run = 0
  // what is typed for a picture stays with it, wherever edits around it move it
  const nodeIds = new WeakMap<object, number>()
  let lastId = 0

  async function check() {
    const mine = ++run
    try {
      const values = await info().read()
      if (mine !== run || editor.isDestroyed) return
      const { doc } = editor.state
      checked = doc
      found = checkEditor(editor, {
        title: values.title,
        languages: values.language,
        pageColor,
        textLanguage: documentLanguage(exportedText(doc), lang).lang,
      }).map((finding) => {
        const at = (finding.from !== undefined && doc.nodeAt(finding.from)) || doc
        if (!nodeIds.has(at)) nodeIds.set(at, ++lastId)
        return { ...finding, node: nodeIds.get(at)! }
      })
    } catch (error) {
      if (mine === run) onError(error)
    }
  }

  $effect(() => {
    void [documentKey, pageColor, chosenInfo]
    untrack(() => void check())
    let timer: ReturnType<typeof setTimeout> | undefined
    // typing goes on undisturbed: the list follows in its next pause
    const later = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void check(), 400)
    }
    editor.on('update', later)
    return () => {
      run++
      clearTimeout(timer)
      editor.off('update', later)
    }
  })

  /** A finding of an older document has a place that may be gone: the list is made anew instead. */
  function current(): boolean {
    if (checked === editor.state.doc) return true
    void check()
    return false
  }
  function show(finding: AccessibilityFinding) {
    if (finding.from !== undefined && current()) selectFinding(editor, finding)
  }
  async function settle(op: Op) {
    if (!canEdit || !current()) return
    try {
      if (op.op === 'setDocumentInfo') {
        const done = await runDocInfoOps([op], info(), { call: 'apply_ops' })
        if ('error' in done) throw new Error(done.error)
      } else {
        await loadMoreOps()
        if (!current()) return
        // quick presses on neighbouring blocks stay one undo step each
        editor.view.dispatch(closeHistory(editor.state.tr))
        const done = executeOps(editor, [op], { source: 'ui' })
        if (!done.ok) throw new Error(done.error)
      }
      await check()
    } catch (error) {
      onError(error)
    }
  }
  const setAlt = (f: AccessibilityFinding, value: { text: string } | { decorative: true }) =>
    settle({
      op: 'setAltText',
      target: { blockIndexes: [blockNumber(editor.state.doc, f.block!)] },
      ...(f.picture === undefined ? {} : { pictureIndex: f.picture }),
      ...value,
    })

  function fixLabel({ op, level, language, title }: Op): string {
    if (op === 'setTableLayout') return accessibilityText(lang, 'repeatRow')
    if (op === 'setHeadingLevel')
      return level
        ? accessibilityText(lang, 'makeHeading', { level: Number(level) })
        : accessibilityText(lang, 'makeParagraph')
    if (title) return accessibilityText(lang, 'setTitle', { title: String(title) })
    const [code] = language as string[]
    const name = new Intl.DisplayNames([lang], { type: 'language' }).of(code!) ?? code!
    return accessibilityText(lang, 'setLanguage', { language: name })
  }

  function rowOf(finding: AccessibilityFinding, key: string): AccessibilityRow {
    const { rule, from, text, fix } = finding
    const alt = rule === 'missing_alt_text'
    const nameless = () =>
      alt ? accessibilityText(lang, 'picture') : translate(lang, 'appEmptyParagraph')
    return {
      rule,
      key,
      ...(from === undefined ? {} : { place: text || nameless(), show: () => show(finding) }),
      ...(alt ? { setAlt: (value) => void setAlt(finding, value) } : {}),
      ...(fix ? { fix: { label: fixLabel(fix), run: () => void settle(fix) } } : {}),
    }
  }
  const rows = $derived.by(() => {
    if (!found) return null
    // which of its node's findings by one rule: a copied block may be the same node twice
    const seen = new Map<string, number>()
    return found.map((finding) => {
      const id = `${finding.rule} ${finding.node}`
      const nth = seen.get(id) ?? 0
      seen.set(id, nth + 1)
      return rowOf(finding, `${finding.node} ${nth}`)
    })
  })
</script>

<aside class="comments-pane accessibility-pane" aria-label={accessibilityText(lang, 'title')}>
  <div class="comments-pane-head">
    <span class="comments-pane-title"
      ><Icon kind="Accessibility" size={14} /> {accessibilityText(lang, 'title')}</span
    >
    <button
      class="comments-pane-close"
      data-tip={translate(lang, 'appClose')}
      aria-label={translate(lang, 'appClose')}
      onclick={onClose}>✕</button
    >
  </div>
  <div class="comments-pane-list">
    <AccessibilityFindings {rows} rules={ACCESSIBILITY_RULES} {canEdit} {lang} />
  </div>
</aside>
