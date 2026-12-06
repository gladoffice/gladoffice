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
   * what the user gave the drawn field before Select was in, given to the Select in order once
   * it is in: 'click' (a press, or Enter or Space while no row has the focus: it opens or
   * closes the list), 'Escape', an arrow, a typed letter with the time it was typed (the list's
   * type-ahead measures its pauses from it), or 'pick' (Enter or Space on the row reached)
   */
  type Asked = { key: string; at?: number }

  let inner: { focus(options?: FocusOptions): void } | undefined = $state()
  let host: HTMLElement | undefined = $state()
  let asked: Asked[] = []
  /** the list as the queued input leaves it: open, and with a row focused */
  let open = false
  let onRow = false
  /**
   * the drawn field shows the list it will open as open, so a popover's Escape on the window
   * leaves Escape to it (inOpenSelect), as with the Select
   */
  let expanded = $state(false)
  /**
   * a press is down on the drawn field: Select waits for its release, so the browser's own
   * click (hit-tested, one pointer, not after a scroll) reaches the drawn field
   */
  let held = $state(false)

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
    // the first press down on the field (its pointer and a token, so a late timer or another
    // pointer never ends a newer press); a press whose focus went elsewhere gives no click
    let pointer: number | undefined
    let press = 0
    let dropped = false
    const release = (): void => {
      held = false
      pointer = undefined
    }
    const queue = (key: string, at?: number): void => {
      asked = [...asked, { key, at }]
      needSelect()
    }
    button.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0 || pointer !== undefined) return
        pointer = event.pointerId
        press++
        dropped = false
        held = true
        needSelect()
      },
      on,
    )
    // the press's own pointer: its click comes right after its pointerup; a cancel is no click
    const capture = { capture: true, signal: stop.signal }
    doc.addEventListener(
      'pointerup',
      (event) => {
        if (event.pointerId !== pointer) return
        // the next press may begin at once; this one's hold ends after its click
        pointer = undefined
        const mine = press
        setTimeout(() => mine === press && pointer === undefined && release())
      },
      capture,
    )
    doc.addEventListener(
      'pointercancel',
      (event) => event.pointerId === pointer && release(),
      capture,
    )
    button.addEventListener(
      'click',
      (event) => {
        event.preventDefault()
        // another pointer's click toggles the list but leaves the held press holding
        const by = (event as PointerEvent).pointerId
        if (pointer === undefined || by === undefined || by === pointer) release()
        if (dropped) return void (dropped = false)
        queue('click')
        open = !open
        onRow = false
        expanded = open
      },
      on,
    )
    button.addEventListener(
      'keydown',
      (event) => {
        if (event.ctrlKey || event.metaKey || (event.altKey && event.key !== 'ArrowDown')) return
        const key = event.key
        // a held Space presses the button once, on its release
        if (key === ' ' && event.repeat) return void event.preventDefault()
        if (key === 'Escape') {
          // a closed field leaves Escape to the page; an open list takes it, as Select's does
          if (!open) return
          queue(key)
          open = onRow = false
          event.stopPropagation()
        } else if ((key === 'Enter' || key === ' ') && open && onRow) {
          queue('pick')
          open = onRow = false
        } else if (key === 'Enter' || key === ' ') {
          queue('click')
          open = !open
          onRow = false
        } else if (key === 'ArrowDown' || key === 'ArrowUp' || key.length === 1) {
          queue(key, key.length === 1 ? Date.now() : undefined)
          open = onRow = true
        } else if (open && ['Home', 'End', 'PageUp', 'PageDown'].includes(key)) {
          queue(key)
          onRow = true
        } else return
        expanded = open
        event.preventDefault()
      },
      on,
    )
    button.addEventListener('focus', () => void loadSelect().catch(() => {}), on)
    // the focus going to another control, or out of the frame (an editor's own document)
    const drop = (): void => {
      asked = []
      open = onRow = expanded = false
      if (held) dropped = true
      release()
    }
    doc.addEventListener('focusin', (event) => event.target !== button && drop(), on)
    doc.defaultView?.addEventListener('blur', drop, on)
    return () => stop.abort()
  }

  // Select replaces the drawn field (once no press is down on it): the focus moves along, and
  // what was asked is given to it, unless the user moves on to another control meanwhile
  let replay: { focus: boolean; then: Asked[] } | undefined
  const Loaded = $derived(selectComponent() as unknown as typeof SelectComponent<T> | undefined)
  const Swapped = $derived(Loaded && !held ? Loaded : undefined)
  $effect.pre(() => {
    if (!Swapped) return
    const button = trigger()
    replay = { focus: !!button && button === button.ownerDocument.activeElement, then: asked }
    asked = []
    open = onRow = expanded = false
  })
  $effect(() => {
    if (!Swapped || !replay) return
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
      if (stop.signal.aborted) return
      if (focus || then.length) inner?.focus()
      for (const { key, at } of then) {
        const button = trigger()
        if (stop.signal.aborted || disabled || !button) break
        // no instanceof: an editor's frame has its own HTMLElement
        const row = button.ownerDocument.activeElement as HTMLElement | null
        const onOption = row?.getAttribute('role') === 'option'
        // Enter or Space with no row reached (letters that matched nothing) press the trigger
        if (key === 'pick' && onOption) row!.click()
        else if (key === 'click' || key === 'pick') {
          button.click()
          // a press there leaves the focus on the field, also when it closed the list
          if (button.ownerDocument.activeElement === button.ownerDocument.body) button.focus()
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
  {#if Swapped}
    <Swapped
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
        aria-expanded={expanded}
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
