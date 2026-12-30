<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // Review › Check Accessibility (docs/spec/document-accessibility.md, Part A): what the core
  // checker finds, by rule. It follows the document while it is open; every fix is an op.
  import { untrack } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import { closeHistory } from '@tiptap/pm/history'
  import { format, type Lang } from '@gladoffice/i18n'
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
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import { accessibilityStrings } from '@gladoffice/docs-core/i18n/strings-accessibility'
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

  const s = $derived(accessibilityStrings[lang])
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
        textLanguage: documentLanguage(doc.textContent, lang).lang,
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

  const groups = $derived(
    ACCESSIBILITY_RULES.map((rule) => ({
      rule,
      list: (found ?? []).filter((f) => f.rule === rule),
    })).filter(({ list }) => list.length),
  )
  /** the finding's node, and which of the node's: a copied block may be the same node twice */
  function keyed(list: NonNullable<typeof found>) {
    const seen = new Map<number, number>()
    return list.map((finding) => {
      const nth = seen.get(finding.node) ?? 0
      seen.set(finding.node, nth + 1)
      return { finding, key: `${finding.node} ${nth}` }
    })
  }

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
    if (op === 'setTableLayout') return s.repeatRow
    if (op === 'setHeadingLevel')
      return level ? format(s.makeHeading, { level: Number(level) }) : s.makeParagraph
    if (title) return format(s.setTitle, { title: String(title) })
    const [code] = language as string[]
    const name = new Intl.DisplayNames([lang], { type: 'language' }).of(code!) ?? code!
    return format(s.setLanguage, { language: name })
  }
</script>

<aside class="comments-pane accessibility-pane" aria-label={s.title}>
  <div class="comments-pane-head">
    <span class="comments-pane-title"><Icon kind="Accessibility" size={14} /> {s.title}</span>
    <button
      class="comments-pane-close"
      data-tip={translate(lang, 'appClose')}
      aria-label={translate(lang, 'appClose')}
      onclick={onClose}>✕</button
    >
  </div>
  <div class="comments-pane-list" aria-live="polite">
    {#if found && !found.length}<div class="comments-empty">{s.none}</div>{/if}
    {#each groups as { rule, list } (rule)}
      <section data-rule={rule}>
        <h3>{s[rule]} ({list.length})</h3>
        <ul>
          {#each keyed(list) as { finding, key } (key)}
            <li>
              {#if finding.from !== undefined}
                <button class="accessibility-place" onclick={() => show(finding)}>
                  {finding.text ||
                    (rule === 'missing_alt_text'
                      ? s.picture
                      : translate(lang, 'appEmptyParagraph'))}
                </button>
              {/if}
              {#if rule === 'missing_alt_text'}
                <form
                  onsubmit={(event) => {
                    event.preventDefault()
                    const text = new FormData(event.currentTarget).get('text')
                    if (typeof text === 'string' && text.trim()) void setAlt(finding, { text })
                  }}
                >
                  <input
                    name="text"
                    placeholder={s.altText}
                    aria-label={s.altText}
                    disabled={!canEdit}
                  />
                  <button class="accessibility-fix" disabled={!canEdit}>{s.save}</button>
                  <button
                    class="accessibility-fix"
                    type="button"
                    disabled={!canEdit}
                    onclick={() => setAlt(finding, { decorative: true })}>{s.decorative}</button
                  >
                </form>
              {:else if finding.fix}
                <button
                  class="accessibility-fix"
                  disabled={!canEdit}
                  onclick={() => settle(finding.fix!)}>{fixLabel(finding.fix)}</button
                >
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  </div>
</aside>

<style>
  h3 {
    margin: 4px 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    margin: 4px 0;
    padding: 6px 8px;
    border: 1px solid var(--border);
    border-radius: 6px;
    font-size: 12px;
  }
  button {
    cursor: pointer;
    font: inherit;
    color: var(--text);
  }
  button:disabled {
    cursor: default;
    opacity: 0.5;
  }
  .accessibility-place {
    display: block;
    width: 100%;
    overflow: hidden;
    border: none;
    background: none;
    padding: 2px 0;
    text-align: start;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .accessibility-place:hover {
    text-decoration: underline;
  }
  form {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  input {
    flex: 1 1 100%;
    min-width: 0;
    box-sizing: border-box;
    padding: 4px 6px;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .accessibility-fix {
    max-width: 100%;
    padding: 3px 8px;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--surface);
    text-align: start;
  }
  .accessibility-fix:hover:not(:disabled) {
    background: var(--hover);
  }
</style>
