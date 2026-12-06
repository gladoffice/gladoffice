<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The shared Select for a field an editor shows at its opening (docs/spec/shell.md, UI
     consistency: Selects are our own; MIGRATION-native-controls.md, Fields of an opening): it
     draws the closed Select at once, in the closed-select look the shell loads with its page
     (menu-select.css in apps/web/src/main.ts), and loads Select itself while the page is idle,
     or at the field's first focus, click or key, so the opening never waits for the list code.
     Then Select takes its place, with the same markup: focus stays on it, and a click or an
     opening key given before it was in opens its list. Props, binding, events and `focus()`
     are Select's; list `packages/ui/src/svelte/Select.svelte` in the kind's `likelyAfterOpen`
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

  let inner: { focus(options?: FocusOptions): void } | undefined = $state()
  let host: HTMLElement | undefined = $state()
  /** what the user asked of the field before Select was in: 'click', an arrow, typed letters */
  let asked: string[] = []
  let typedAt = 0
  /** MenuSelect's type-ahead window */
  const TYPE_AHEAD_MS = 700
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

  /**
   * the drawn field until Select is in: its focus, press and keys load it. What the user asked
   * of it is kept and given to the Select once it is in: a press (or Enter or Space, which
   * press a button) as a click, an arrow as that key, typed letters in order (a press held
   * until then would lose its click: the pressed button is gone). Focus moving to another
   * control meanwhile drops it.
   */
  function early(button: HTMLButtonElement): () => void {
    const doc = button.ownerDocument
    const ask = (then: string[]): void => {
      asked = then
      needSelect()
    }
    const press = (event: PointerEvent): void => {
      if (event.button !== 0) return
      pressing = true
      pressedBy = event.pointerId
      ask(['click'])
    }
    const key = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.metaKey || (event.altKey && event.key !== 'ArrowDown')) return
      const typing = asked.length > 0 && asked.every((k) => k.length === 1 || k === 'wait')
      const typed = event.key.length === 1 && event.key !== ' '
      // Enter or Space after type-ahead picks the matched row, as in the open list
      if ((event.key === 'Enter' || event.key === ' ') && typing) ask([...asked, 'pick'])
      else if (event.key === 'Enter' || event.key === ' ') ask(['click'])
      else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') ask([event.key])
      else if (typed) {
        // a pause longer than the list's type-ahead window is replayed as one: the list then
        // starts a new search from the row the earlier letters reached
        const now = Date.now()
        const pause = now - typedAt > TYPE_AHEAD_MS
        ask(typing ? [...asked, ...(pause ? ['wait'] : []), event.key] : [event.key])
        typedAt = now
      } else return
      event.preventDefault()
    }
    const click = (event: MouseEvent): void => {
      event.preventDefault()
      pressing = false
      ask(['click'])
    }
    const focus = (): void => void loadSelect().catch(() => {})
    const drop = (): void => {
      asked = []
      pressing = false
    }
    const away = (event: FocusEvent): void => {
      if (event.target !== button) drop()
    }
    // a press released off the field is no click, as on a button
    const release = (event: PointerEvent): void => {
      if (pressing && !event.composedPath().includes(button)) drop()
    }
    // a touch that became a scroll; the focus leaving the frame (an editor's own document)
    button.addEventListener('pointercancel', drop)
    doc.defaultView?.addEventListener('blur', drop)
    button.addEventListener('pointerdown', press)
    button.addEventListener('click', click)
    button.addEventListener('keydown', key)
    button.addEventListener('focus', focus)
    doc.addEventListener('focusin', away)
    doc.addEventListener('pointerup', release, true)
    return () => {
      doc.removeEventListener('pointerup', release, true)
      button.removeEventListener('pointercancel', drop)
      doc.defaultView?.removeEventListener('blur', drop)
      button.removeEventListener('pointerdown', press)
      button.removeEventListener('click', click)
      button.removeEventListener('keydown', key)
      button.removeEventListener('focus', focus)
      doc.removeEventListener('focusin', away)
    }
  }

  // Select replaces the drawn field: the focus moves along, and what was asked is given to it
  let replay: { focus: boolean; then: string[] } | undefined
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
    void tick().then(async () => {
      // a press still held when Select came in opens it when released over the field, as a
      // button's click; not when it became a scroll, the window lost the focus or it went away
      if (then[0] === 'click' && pressing) {
        const doc = trigger()?.ownerDocument ?? document
        const released = await new Promise<boolean>((resolve) => {
          const done = (ok: boolean): void => {
            pressing = false
            resolve(ok)
            stop.abort()
          }
          const over = (event: PointerEvent): boolean => {
            const box = trigger()?.getBoundingClientRect()
            return (
              !!box &&
              event.clientX >= box.left &&
              event.clientX <= box.right &&
              event.clientY >= box.top &&
              event.clientY <= box.bottom
            )
          }
          const options = { capture: true, signal: stop.signal }
          const up = (event: PointerEvent): void => {
            if (event.pointerId === pressedBy) done(over(event))
          }
          const cancel = (event: PointerEvent): void => {
            if (event.pointerId === pressedBy) done(false)
          }
          doc.addEventListener('pointerup', up, options)
          doc.addEventListener('pointercancel', cancel, options)
          doc.defaultView?.addEventListener('blur', () => done(false), { signal: stop.signal })
          stop.signal.addEventListener('abort', () => resolve(false))
        })
        if (!released) return
      }
      if (focus || then.length) inner?.focus()
      for (const key of then) {
        const button = trigger()
        if (disabled || !button) return
        // no instanceof: an editor's frame has its own HTMLElement
        const row = button.ownerDocument.activeElement as HTMLElement | null
        if (key === 'wait') await new Promise((resolve) => setTimeout(resolve, TYPE_AHEAD_MS + 50))
        else if (key === 'click') button.click()
        else if (key === 'pick') {
          if (row?.getAttribute('role') === 'option') row.click()
        } else button.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
        await tick()
      }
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
