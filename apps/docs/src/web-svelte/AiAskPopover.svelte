<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!--
  Floating "Ask AI" entry on a text selection, plus the anchored popover that
  captures one instruction: sent immediately (a selection-scoped run in the agent
  dock) or queued as an anchored edit. Clicking a queued anchor in the document
  re-opens the same popover in edit mode.

  Fixed positioning; ProseMirror's coordsAtPos already speaks viewport
  coordinates. Positions refresh while the document scrolls; outside clicks commit
  non-empty text into the queue (it stays editable there) instead of discarding it.
-->
<script lang="ts">
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { onMount, tick } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import { NodeSelection } from '@tiptap/pm/state'
  import { CellSelection } from '@tiptap/pm/tables'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import {
    AI_QUEUE_ANCHOR_CLICK,
    queueAnchorRange,
  } from '@gladoffice/docs-core/editor/ai-queue-anchors'
  import { setInactiveSelectionShown } from '@gladoffice/docs-core/editor/inactive-selection'
  import { loadAiMark } from '@gladoffice/ui/ai-mark-load'
  import { isComposing } from '@gladoffice/ui/composing'
  import {
    EDIT_INSTRUCTION_MAX,
    EDIT_QUEUE_MAX,
    truncate,
    type DocsEditQueueItem,
  } from '@gladoffice/docs-core/ai/edit-queue'

  interface Props {
    editor: Editor
    lang: Lang
    queueFull: boolean
    getItem: (qid: string) => DocsEditQueueItem | undefined
    /** run the instruction right away as a selection-scoped request in the dock */
    onSendNow: (text: string) => void
    /** anchor the current selection and append to the queue */
    onQueueAdd: (text: string) => void
    onQueueUpdate: (qid: string, text: string) => void
    onQueueRemove: (qid: string) => void
  }
  let {
    editor,
    lang,
    queueFull,
    getItem,
    onSendNow,
    onQueueAdd,
    onQueueUpdate,
    onQueueRemove,
  }: Props = $props()

  interface AnchorRect {
    left: number
    top: number
    right: number
    bottom: number
  }
  type OpenState = { mode: 'new' } | { mode: 'edit'; qid: string }
  type SelectionKind = 'image' | 'chart' | 'table' | 'text'

  const WIDTH = 340
  const GAP = 8
  const EDGE = 8
  const EST_HEIGHT = 150
  /** Suggestions match what the AI can actually do to the selected element */
  const CHIP_KEYS: Record<SelectionKind, StringKey[]> = {
    image: ['aiChipReplaceImage', 'aiChipRegenImage', 'aiChipImageCaption'],
    chart: ['aiChipChartData', 'aiChipChartTitle'],
    table: ['aiChipTableEdit', 'aiChipPolish', 'aiChipFixGrammar'],
    text: ['aiChipPolish', 'aiChipShorten', 'aiChipExpand', 'aiChipFixGrammar'],
  }

  const t = (key: StringKey, params?: Record<string, string | number>) =>
    translate(lang, key, params)

  let trigger = $state.raw<{ left: number; top: number } | null>(null)
  let open = $state.raw<OpenState | null>(null)
  let kind = $state<SelectionKind>('text')
  let text = $state('')
  let rect = $state.raw<AnchorRect | null>(null)
  let box = $state<HTMLDivElement>()
  let input = $state<HTMLInputElement>()

  function selectionKind(): SelectionKind {
    const sel = editor.state.selection
    if (sel instanceof CellSelection) return 'table'
    if (sel instanceof NodeSelection) {
      if (sel.node.type.name === 'docTable') return 'table'
      if (sel.node.type.name === 'docProtected') {
        // native docx charts are passthrough blocks + chartDisplay; AI/UI-created ones are blockType 'chart'
        if (sel.node.attrs.chartDisplay) return 'chart'
        const blockType = sel.node.attrs.blockType as string
        if (blockType === 'image') return 'image'
        if (blockType === 'chart') return 'chart'
        if (blockType === 'table') return 'table'
      }
    }
    return 'text'
  }

  /** viewport rect of a PM position range */
  function rangeRect(from: number, to: number): AnchorRect | null {
    try {
      const a = editor.view.coordsAtPos(from)
      const b = editor.view.coordsAtPos(to)
      return {
        left: Math.min(a.left, b.left),
        top: Math.min(a.top, b.top),
        right: Math.max(a.right, b.right),
        bottom: Math.max(a.bottom, b.bottom),
      }
    } catch {
      return null // positions can be transiently unmappable mid-transaction
    }
  }
  function anchorRect(state: OpenState | null): AnchorRect | null {
    if (!state) return null
    if (state.mode === 'edit') {
      const range = queueAnchorRange(editor.state, state.qid)
      return range ? rangeRect(range.from, range.to) : null
    }
    const { from, to, empty } = editor.state.selection
    return empty ? null : rangeRect(from, to)
  }

  // The floating trigger follows the live selection while the editor is focused;
  // a clicked queued anchor re-opens the popover on that item.
  onMount(() => {
    const update = () => {
      if (open) {
        trigger = null
        return
      }
      const { empty, to } = editor.state.selection
      if (empty || !editor.isFocused) {
        trigger = null
        return
      }
      const c = rangeRect(to, to)
      trigger = c ? { left: c.right + 6, top: c.bottom + 4 } : null
    }
    const hide = () => {
      trigger = null
    }
    const onAnchorClick = (event: Event) => {
      const qid = (event as CustomEvent<{ qid: string }>).detail?.qid
      const item = qid ? getItem(qid) : undefined
      if (!item) return
      text = item.instruction
      open = { mode: 'edit', qid: item.qid }
      trigger = null
    }
    editor.on('selectionUpdate', update)
    editor.on('focus', update)
    editor.on('blur', hide)
    const scroller = document.querySelector('.editor-scroll')
    scroller?.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    window.addEventListener(AI_QUEUE_ANCHOR_CLICK, onAnchorClick)
    // this module loads on its own: words can be selected before it is there
    update()
    return () => {
      editor.off('selectionUpdate', update)
      editor.off('focus', update)
      editor.off('blur', hide)
      scroller?.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      window.removeEventListener(AI_QUEUE_ANCHOR_CLICK, onAnchorClick)
    }
  })

  // Popover position follows scroll/resize; a vanished anchor hides it.
  $effect(() => {
    const state = open
    if (!state) return
    const update = () => {
      rect = anchorRect(state)
    }
    update()
    const scroller = document.querySelector('.editor-scroll')
    scroller?.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      scroller?.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  })

  // Focus and select the instruction whenever the popover opens on a target.
  $effect(() => {
    if (!open) return
    void tick().then(() => {
      input?.focus()
      input?.select()
    })
  })

  function close() {
    const inside = box?.contains(document.activeElement)
    open = null
    text = ''
    setInactiveSelectionShown(editor, false)
    if (inside) editor?.view.focus()
  }

  /** outside click keeps whatever was typed: a new note lands in the queue, an edit is saved */
  function commitOrClose() {
    const state = open
    const value = text.trim()
    if (state && value) {
      if (state.mode === 'edit') onQueueUpdate(state.qid, value)
      else if (!queueFull) onQueueAdd(value)
    }
    close()
  }
  $effect(() => {
    if (!open) return
    return onPressOutside(
      () => box,
      () => commitOrClose(),
      { doc: document },
    )
  })

  // the input takes the DOM selection with it: keep the targeted range visible while the popover is open
  function openFromSelection() {
    text = ''
    kind = selectionKind()
    open = { mode: 'new' }
    trigger = null
    setInactiveSelectionShown(editor, true)
  }

  const canSubmit = $derived(text.trim().length > 0)
  const excerpt = $derived.by(() => {
    void rect
    const state = open
    if (!state) return ''
    let raw: string
    if (state.mode === 'edit') {
      const range = queueAnchorRange(editor.state, state.qid)
      raw = range
        ? editor.state.doc.textBetween(range.from, range.to, ' ', ' ')
        : (getItem(state.qid)?.capturedText ?? '')
    } else {
      const { from, to } = editor.state.selection
      raw = editor.state.doc.textBetween(from, to, ' ', ' ')
    }
    return raw.replace(/\s+/g, ' ').trim()
  })
  const position = $derived.by(() => {
    if (!rect) return null
    const height = box?.offsetHeight || EST_HEIGHT
    const below = rect.bottom + GAP
    const above = rect.top - GAP - height
    const top =
      below + height <= window.innerHeight - EDGE
        ? below
        : above >= EDGE
          ? above
          : Math.max(EDGE, window.innerHeight - EDGE - height)
    const left = Math.min(
      Math.max(EDGE, (rect.left + rect.right) / 2 - WIDTH / 2),
      Math.max(EDGE, window.innerWidth - WIDTH - EDGE),
    )
    return { left, top }
  })

  function submit(state: OpenState) {
    if (!canSubmit) return
    if (state.mode === 'edit') {
      onQueueUpdate(state.qid, text.trim())
      close()
    } else if (!queueFull) {
      onQueueAdd(text.trim())
      close()
    }
  }
</script>

{#if trigger && !open}
  <button
    class="ai-ask-trigger"
    style:left={`${trigger.left}px`}
    style:top={`${trigger.top}px`}
    onmousedown={(event) => event.preventDefault()}
    onclick={openFromSelection}
  >
    {t('aiAskBtn')}{#await loadAiMark()}<span
        style="display:inline-block;width:14px"
        aria-hidden="true"
      ></span>{:then { default: AiMark }}<AiMark {lang} />{:catch}<!-- no mark -->{/await}
  </button>
{/if}
{#if open && position}
  {@const state = open}
  <div
    bind:this={box}
    class="ai-ask-pop"
    style:left={`${position.left}px`}
    style:top={`${position.top}px`}
    style:width={`${WIDTH}px`}
    role="dialog"
    aria-label={t(state.mode === 'edit' ? 'aiAskEditTitle' : 'aiAskTitle')}
    tabindex="-1"
    onkeydown={(event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close()
      }
    }}
  >
    <button
      type="button"
      class="ai-ask-pop-close"
      data-tip={t('appClose')}
      aria-label={t('appClose')}
      onclick={close}
    >
      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" aria-hidden="true">
        <path
          d="M6 6l12 12M18 6L6 18"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        />
      </svg>
    </button>
    <div class="ai-ask-pop-title">{t(state.mode === 'edit' ? 'aiAskEditTitle' : 'aiAskTitle')}</div>
    {#if excerpt}<div class="ai-ask-pop-sub">{truncate(excerpt, 60)}</div>{/if}
    <input
      bind:this={input}
      class="ai-ask-pop-input"
      value={text}
      maxlength={EDIT_INSTRUCTION_MAX}
      placeholder={t('aiAskPlaceholder')}
      aria-label={t('aiAskPlaceholder')}
      oninput={(event) => {
        text = event.currentTarget.value
      }}
      onkeydown={(event) => {
        if (event.key === 'Enter' && !isComposing(event)) {
          event.preventDefault()
          submit(state)
        }
      }}
    />
    {#if state.mode === 'new'}
      <div class="ai-ask-pop-chips">
        {#each CHIP_KEYS[kind] as key (key)}
          <!-- filling rather than submitting: the shorthand almost always wants a qualifier -->
          <button
            class="ai-ask-chip"
            onclick={() => {
              text = t(key)
              input?.focus()
            }}>{t(key)}</button
          >
        {/each}
      </div>
    {/if}
    <div class="ai-ask-pop-foot">
      {#if state.mode === 'edit'}
        <button
          class="ai-ask-cancel"
          onclick={() => {
            onQueueRemove(state.qid)
            close()
          }}>{t('ribbonGroupDelete')}</button
        >
        <button
          class="ai-ask-confirm"
          disabled={!canSubmit}
          onclick={() => {
            onQueueUpdate(state.qid, text.trim())
            close()
          }}>{t('aiAskUpdate')}</button
        >
      {:else}
        <button
          class="ai-ask-cancel"
          disabled={!canSubmit}
          onclick={() => {
            onSendNow(text.trim())
            close()
          }}>{t('aiAskSendNow')}</button
        >
        <button
          class="ai-ask-confirm"
          disabled={!canSubmit || queueFull}
          data-tip={queueFull ? t('aiQueueFullNotice', { max: EDIT_QUEUE_MAX }) : undefined}
          onclick={() => {
            onQueueAdd(text.trim())
            close()
          }}>{t('aiAskQueue')}</button
        >
      {/if}
    </div>
  </div>
{/if}
