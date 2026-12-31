<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { tick } from 'svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { menuRowsKey } from '@gladoffice/ui/svelte/menu'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import ClipboardIcon from './ClipboardIcon.svelte'
  import type { Editor } from '@tiptap/core'
  import type { EditorState, Transaction } from '@tiptap/pm/state'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { createPasteEvent } from '@gladoffice/docs-core/editor/paste-actions'
  import {
    beginForeignPaste,
    capturePasteRestore,
    defaultPasteMode,
    forceNextPasteMode,
    revertPaste,
    setDefaultPasteMode,
    takePastePayload,
    type PasteMode,
    type PastePayload,
    type PasteRestore,
  } from '@gladoffice/docs-core/editor/paste-options'

  let { editor, lang }: { editor: Editor; lang: Lang } = $props()
  type PastedRange = { from: number; to: number; restore: PasteRestore }
  type ChipState = PastedRange & { editor: Editor; payload: PastePayload; mode: PasteMode }
  const modes: readonly [PasteMode, StringKey][] = [
    ['source', 'appPasteKeepSource'],
    ['merge', 'appPasteMergeFormat'],
    ['text', 'appPasteTextOnly'],
  ]
  const REVERT_META = 'pasteOptionsRevert'
  let chip = $state.raw<ChipState | null>(null)
  let open = $state(false)
  let pos = $state.raw<{ left: number; top: number } | null>(null)
  let editable = $state(false)
  let preferred = $state<PasteMode>(defaultPasteMode())
  let root = $state<HTMLDivElement>()
  let trigger = $state<HTMLButtonElement>()
  let menu = $state<HTMLElement>()
  let reapplying = false
  let before: EditorState | null = null
  let reapplied: PastedRange | null = null

  /** The range a transaction's steps touched, in final-document coordinates. */
  function changedRangeOf(tr: Transaction): { from: number; to: number } | null {
    let from = Infinity
    let to = -Infinity
    const maps = tr.mapping.maps
    maps.forEach((stepMap, index) => {
      stepMap.forEach((_oldFrom, _oldTo, newFrom, newTo) => {
        let start = newFrom
        let end = newTo
        for (let later = index + 1; later < maps.length; later++) {
          start = maps[later]!.map(start, 1)
          end = maps[later]!.map(end, -1)
        }
        from = Math.min(from, start)
        to = Math.max(to, end)
      })
    })
    return from <= to ? { from, to } : null
  }

  $effect(() => {
    const current = editor
    chip = null
    open = false
    before = null
    reapplied = null
    reapplying = false
    // a paste made while this part was loading: its payload is not the next edit's
    takePastePayload()
    const refresh = () => {
      editable = !current.isDestroyed && current.isEditable
    }
    const destroy = () => {
      editable = false
      chip = null
      open = false
    }
    const onBefore = ({ transaction }: { transaction: Transaction }) => {
      if (transaction.docChanged) before = current.state
    }
    const onTransaction = ({
      transaction: tr,
      appendedTransactions,
    }: {
      transaction: Transaction
      appendedTransactions: Transaction[]
    }) => {
      if (!tr.docChanged) return
      if (tr.getMeta(REVERT_META)) {
        reapplied = null
        return
      }
      const payload = reapplying ? null : takePastePayload()
      if (!payload && !reapplying) {
        chip = null
        open = false
        return
      }
      const range = changedRangeOf(tr)
      const restore =
        range && before ? capturePasteRestore(before, [tr, ...appendedTransactions]) : null
      const pasted = range && restore ? { ...range, restore } : null
      if (reapplying) {
        reapplied = pasted
        return
      }
      chip = payload && pasted ? { ...pasted, editor: current, payload, mode: payload.mode } : null
      open = false
    }
    refresh()
    current.on('beforeTransaction', onBefore)
    current.on('transaction', onTransaction)
    current.on('update', refresh)
    current.on('destroy', destroy)
    return () => {
      current.off('beforeTransaction', onBefore)
      current.off('transaction', onTransaction)
      current.off('update', refresh)
      current.off('destroy', destroy)
    }
  })

  $effect(() => {
    const active = chip
    const current = editor
    if (!active || active.editor !== current) {
      pos = null
      return
    }
    const place = () => {
      try {
        const coords = current.view.coordsAtPos(Math.min(active.to, current.state.doc.content.size))
        pos = {
          left: Math.max(8, Math.min(coords.right + 6, window.innerWidth - 40)),
          top: Math.max(8, Math.min(coords.bottom + 6, window.innerHeight - 40)),
        }
      } catch {
        chip = null
      }
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  })

  $effect(() => {
    if (!chip) return
    const current = editor
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || isComposing(event)) return
      event.preventDefault()
      if (open) {
        open = false
        trigger?.focus({ preventScroll: true })
      } else {
        chip = null
        if (!current.isDestroyed) current.commands.focus()
      }
    }
    window.addEventListener('keydown', keydown)
    const offPress = onPressOutside(
      () => root,
      () => {
        if (root) open = false
      },
      { event: 'mousedown', capture: false },
    )
    return () => {
      window.removeEventListener('keydown', keydown)
      offPress()
    }
  })

  function show(next: boolean) {
    if (next && !open) preferred = defaultPasteMode()
    open = next
  }

  /** The shared menu keys, on the button too: its first arrow opens the menu and goes in. */
  async function menuKey(event: KeyboardEvent) {
    if (isComposing(event)) return
    if (event.target === trigger) {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      show(true)
      await tick()
    }
    if (!menu || (event.target !== trigger && !menu.contains(event.target as Node))) return
    const close = (refocus: boolean) => {
      show(false)
      if (refocus) trigger?.focus({ preventScroll: true })
    }
    menuRowsKey(event, close, [
      ...menu.querySelectorAll<HTMLElement>('button:not(:disabled), input'),
    ])
  }

  function applyMode(mode: PasteMode) {
    const active = chip
    if (!active || active.editor !== editor || editor.isDestroyed || !editor.isEditable) return
    if (mode === active.mode) {
      open = false
      return
    }
    const view = editor.view
    const revert = revertPaste(view.state, active.restore)
    if (!revert) {
      chip = null
      open = false
      return
    }
    reapplying = true
    try {
      view.dispatch(revert.setMeta(REVERT_META, true))
      forceNextPasteMode(mode)
      beginForeignPaste(active.payload.html)
      view.pasteHTML(
        active.payload.html,
        createPasteEvent(active.payload.html, active.payload.text),
      )
    } finally {
      reapplying = false
    }
    chip = reapplied ? { ...active, ...reapplied, mode } : null
    open = false
    editor.commands.focus()
  }
</script>

{#if chip && pos}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    bind:this={root}
    class="paste-chip"
    onkeydown={menuKey}
    style:left={`${pos.left}px`}
    style:top={`${pos.top}px`}
    data-testid="paste-options-chip"
  >
    <button
      bind:this={trigger}
      class="paste-chip-btn"
      data-tip={translate(lang, 'appPasteOptions')}
      aria-label={translate(lang, 'appPasteOptions')}
      aria-haspopup="menu"
      aria-expanded={open}
      onclick={() => show(!open)}
    >
      <ClipboardIcon kind="paste" size={16} />
      <span class="paste-chip-caret">▾</span>
    </button>
    {#if open}
      <div
        bind:this={menu}
        class="paste-chip-menu"
        role="menu"
        aria-label={translate(lang, 'appPasteOptions')}
      >
        {#each modes as [mode, key] (mode)}
          <button
            role="menuitemradio"
            aria-checked={chip.mode === mode}
            class:active={chip.mode === mode}
            class="paste-chip-item"
            disabled={!editable}
            onclick={() => applyMode(mode)}
          >
            <span class="paste-chip-check">{chip.mode === mode ? '✓' : ''}</span>
            {translate(lang, key)}
          </button>
        {/each}
        <div class="paste-chip-sep"></div>
        <label class="paste-chip-remember">
          <input
            type="checkbox"
            role="menuitemcheckbox"
            aria-checked={preferred === chip.mode}
            checked={preferred === chip.mode}
            onchange={(event) => {
              if (!chip) return
              preferred = event.currentTarget.checked ? chip.mode : 'source'
              setDefaultPasteMode(preferred)
              event.currentTarget.checked = preferred === chip.mode
            }}
          />
          {translate(lang, 'appPasteRememberDefault')}
        </label>
      </div>
    {/if}
  </div>
{/if}
