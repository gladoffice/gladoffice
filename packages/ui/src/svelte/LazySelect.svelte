<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The shared Select for a field an editor shows at its opening (docs/spec/shell.md, UI
     consistency: Selects are our own; MIGRATION-native-controls.md, Fields of an opening): it
     draws the closed Select at once, in its own small sheet's closed look
     (menu-select-closed.css), and loads Select itself while the page is idle, or at the
     field's first focus, press or key, so the opening never waits for the list code. Then
     Select takes its place, with the same markup, and what the user asked of the field
     meanwhile is given to it. Props, binding, events and `focus()` are Select's; list
     `packages/ui/src/svelte/Select.svelte` in the kind's `likelyAfterOpen`
     (apps/web/src/shell-registry.ts) so it loads while idle and works offline. -->
<script lang="ts" generics="T extends string | number">
  import { tick, type ComponentProps } from 'svelte'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { CARET_SVG } from '../caret'
  // the drawn field's look, also in an editor's own frame, which lacks the shell's sheets
  import '../menu-select-closed.css'
  import type SelectComponent from './Select.svelte'
  import { loadSelect, loadSelectWhenIdle, needSelect, selectComponent } from './lazy-select.svelte'

  type Props = ComponentProps<typeof SelectComponent<T>>

  let {
    value = $bindable(),
    options,
    label,
    labelledby,
    id,
    name,
    disabled = false,
    action = false,
    class: className = '',
    oninput,
    onchange,
    ...rest
  }: Props = $props()

  /**
   * one thing the user asked before Select was in: 'click' (a press, Enter or Space), an
   * arrow, a typed letter with the time it was typed (the list's type-ahead measures its
   * pauses from it), or 'pick' (Enter or Space after letters: the matched row)
   */
  type Asked = { key: string; at?: number }

  let inner: { focus(options?: FocusOptions): void } | undefined = $state()
  let host: HTMLElement | undefined = $state()
  let asked: Asked[] = []
  /** a press on the drawn field is still down: its click waits for the release */
  let pressing = false
  let pressedBy = 0

  $effect(loadSelectWhenIdle)

  // as Select (and a bound native select): an undefined value takes the first enabled option
  $effect.pre(() => {
    if (value !== undefined) return
    const first = options.find((option) => !option.disabled)
    if (first) value = first.value
  })

  const chosen = $derived(options.findIndex((option) => option.value === value))
  const sent = $derived(chosen >= 0 && !options[chosen]!.disabled && !disabled)

  const trigger = (): HTMLButtonElement | null | undefined =>
    host?.querySelector<HTMLButtonElement>('[role="combobox"]')

  /** the drawn field until Select is in: its focus, press and keys load it */
  function early(button: HTMLButtonElement): () => void {
    const doc = button.ownerDocument
    const stop = new AbortController()
    const on = { signal: stop.signal }
    const ask = (then: Asked[]): void => {
      asked = then
      needSelect()
    }
    const drop = (): void => {
      asked = []
      pressing = false
    }
    button.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0) return
        pressing = true
        pressedBy = event.pointerId
        ask([{ key: 'click' }])
      },
      on,
    )
    button.addEventListener(
      'click',
      (event) => {
        event.preventDefault()
        pressing = false
        ask([{ key: 'click' }])
      },
      on,
    )
    button.addEventListener(
      'keydown',
      (event) => {
        if (event.ctrlKey || event.metaKey || (event.altKey && event.key !== 'ArrowDown')) return
        const typing = asked.length > 0 && asked.every((a) => a.at !== undefined)
        const enter = event.key === 'Enter' || event.key === ' '
        if (enter && typing) ask([...asked, { key: 'pick' }])
        else if (enter) ask([{ key: 'click' }])
        else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') ask([{ key: event.key }])
        else if (event.key.length === 1) {
          const letter = { key: event.key, at: Date.now() }
          ask(typing ? [...asked, letter] : [letter])
        } else return
        event.preventDefault()
      },
      on,
    )
    button.addEventListener('focus', () => void loadSelect().catch(() => {}), on)
    // the focus going to another control, or out of the frame (an editor's own document), a
    // touch that became a scroll, a release off the field (no click, as on a button) drop it
    doc.addEventListener('focusin', (event) => event.target !== button && drop(), on)
    doc.defaultView?.addEventListener('blur', drop, on)
    button.addEventListener('pointercancel', drop, on)
    const release = (event: PointerEvent): void => {
      if (pressing && event.pointerId === pressedBy && !event.composedPath().includes(button))
        drop()
    }
    doc.addEventListener('pointerup', release, { capture: true, signal: stop.signal })
    return () => stop.abort()
  }

  /** whether a release at this point hits the field (not something covering part of it) */
  function over(event: PointerEvent): boolean {
    const field = trigger()
    if (!field) return false
    const hit = field.ownerDocument.elementFromPoint?.(event.clientX, event.clientY)
    if (hit) return field.contains(hit)
    const box = field.getBoundingClientRect()
    return (
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom
    )
  }

  // Select replaces the drawn field: the focus moves along, and what was asked is given to it,
  // unless the user moves on to another control meanwhile
  let replay: { focus: boolean; then: Asked[] } | undefined
  const Loaded = $derived(selectComponent() as unknown as typeof SelectComponent<T> | undefined)
  $effect.pre(() => {
    if (!Loaded) return
    const button = trigger()
    replay = { focus: !!button && button === button.ownerDocument.activeElement, then: asked }
    asked = []
  })
  $effect(() => {
    if (!Loaded || !replay) return
    const { focus, then } = replay
    replay = undefined
    const stop = new AbortController()
    const doc = host?.ownerDocument ?? document
    const on = { signal: stop.signal }
    for (const root of new Set([doc, (host?.getRootNode() ?? doc) as Document | ShadowRoot]))
      root.addEventListener(
        'focusin',
        (event) => {
          if (host && !event.composedPath().includes(host)) stop.abort()
        },
        on,
      )
    doc.defaultView?.addEventListener('blur', () => stop.abort(), on)
    void tick().then(async () => {
      // a press still held when Select came in opens it when the same pointer is released over
      // the field, as a button's click; not when it became a scroll
      if (stop.signal.aborted) return
      if (then[0]?.key === 'click' && pressing) {
        const released = await new Promise<boolean>((resolve) => {
          const done = (ok: boolean): void => {
            pressing = false
            resolve(ok)
          }
          const capture = { capture: true, signal: stop.signal }
          doc.addEventListener(
            'pointerup',
            (event) => event.pointerId === pressedBy && done(over(event)),
            capture,
          )
          doc.addEventListener(
            'pointercancel',
            (event) => event.pointerId === pressedBy && done(false),
            capture,
          )
          stop.signal.addEventListener('abort', () => done(false))
        })
        if (!released) return
      }
      if (stop.signal.aborted) return
      if (focus || then.length) inner?.focus()
      for (const { key, at } of then) {
        const button = trigger()
        if (stop.signal.aborted || disabled || !button) return
        // no instanceof: an editor's frame has its own HTMLElement
        const row = button.ownerDocument.activeElement as HTMLElement | null
        if (key === 'click') button.click()
        else if (key === 'pick') {
          if (row?.getAttribute('role') === 'option') row.click()
        } else {
          const event = new KeyboardEvent('keydown', { key, bubbles: true })
          // a letter keeps the time it was typed: the list's type-ahead measures pauses from it
          if (at !== undefined) Object.defineProperty(event, 'typedAt', { value: at })
          button.dispatchEvent(event)
        }
        await tick()
      }
      stop.abort()
    })
    return () => stop.abort()
  })

  /** focuses the field, as `select.focus()` (`bind:this` on the LazySelect) */
  export function focus(options?: FocusOptions): void {
    if (inner) inner.focus(options)
    else trigger()?.focus(options)
  }
</script>

<span class="gladoffice-select-host" bind:this={host}>
  {#if Loaded}
    <Loaded
      bind:this={inner}
      bind:value
      {options}
      {label}
      {labelledby}
      {id}
      {name}
      {disabled}
      {action}
      class={className}
      {oninput}
      {onchange}
      {...rest}
    />
  {:else}
    {@const named = label ?? (rest['aria-label'] as string | undefined)}
    {@const labelledBy = labelledby ?? (rest['aria-labelledby'] as string | undefined)}
    <div class="menu-select gladoffice-select">
      <button
        {id}
        type="button"
        class={className}
        role="combobox"
        data-picker="true"
        aria-label={labelledBy ? undefined : named}
        aria-labelledby={labelledBy}
        aria-haspopup="listbox"
        aria-expanded="false"
        {disabled}
        {...rest}
        value={chosen >= 0 ? String(value) : ''}
        {@attach early}
      >
        <span class="menu-select-value">{options[chosen]?.label ?? ''}</span>
        {@html trustedHtml(CARET_SVG)}
      </button>
    </div>
    {#if name}<input
        type="hidden"
        {name}
        form={rest.form}
        value={sent ? String(value) : ''}
        disabled={!sent}
      />{/if}
  {/if}
</span>

<style>
  .gladoffice-select-host {
    display: contents;
  }
</style>
