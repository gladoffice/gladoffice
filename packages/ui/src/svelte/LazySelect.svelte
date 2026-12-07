<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The shared Select for a field an editor shows at its opening (docs/spec/shell.md, UI
     consistency: Selects are our own; MIGRATION-native-controls.md, Fields of an opening): it
     draws the closed Select at once, in its own small sheet's closed look
     (menu-select-closed.css), and loads Select itself while the page is idle, or at the
     field's first focus, press or key, so the opening never waits for the list code. Then
     Select takes its place, with the same markup. Before that, a press or an opening key only
     asks for the list: it opens once Select is in, if the field still has the focus; typed
     letters and other keys are not replayed. Props, binding, events and `focus()` are
     Select's; list `packages/ui/src/svelte/Select.svelte` in the kind's `likelyAfterOpen`
     (apps/web/src/shell-registry.ts) so it loads while idle and works offline. -->
<script lang="ts" generics="T extends string | number">
  import { tick, untrack, type ComponentProps } from 'svelte'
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
  /**
   * the user asked for the list before Select was in; the drawn field shows it as expanded,
   * so a popover listening for Escape on the window leaves the key to it (inOpenSelect)
   */
  let wanted = $state(false)
  /** a press is down on the drawn field: Select waits, so the browser's click reaches it */
  let held = $state(false)
  let heldBy: number | undefined
  let presses = 0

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

  /** the drawn field until Select is in: its focus, press or opening key loads it */
  function early(button: HTMLButtonElement): () => void {
    const doc = button.ownerDocument
    const stop = new AbortController()
    const on = { signal: stop.signal }
    const ask = (): void => {
      wanted = true
      // as Select's list takes the focus (WebKit leaves it outside a clicked button)
      button.focus({ preventScroll: true })
      needSelect()
    }
    button.addEventListener('focus', () => void loadSelect().catch(() => {}), on)
    button.addEventListener(
      'pointerdown',
      (event) => {
        // another pointer's press while one is held is not the held one; the same pointer
        // pressing again (its last release's timer still pending) starts a new press
        if (event.button !== 0 || (held && event.pointerId !== heldBy)) return
        held = true
        needSelect()
        // this press's own release (another pointer's is not): its click comes right after
        // it; a cancel is no click
        const id = (heldBy = event.pointerId)
        const mine = ++presses
        const press = new AbortController()
        stop.signal.addEventListener('abort', () => press.abort())
        const end = (click: boolean) => (e: PointerEvent) => {
          if (e.pointerId !== id) return
          press.abort()
          // a later press of the same pointer is its own: this one's timer leaves it alone
          const done = (): void => void (presses === mine && (held = false))
          // a release waits for its click; a cancel has none
          if (click) setTimeout(done)
          else done()
        }
        const capture = { capture: true, signal: press.signal }
        doc.addEventListener('pointerup', end(true), capture)
        doc.addEventListener('pointercancel', end(false), capture)
      },
      on,
    )
    button.addEventListener(
      'click',
      (event) => {
        event.preventDefault()
        // another pointer's click leaves the held press holding
        const by = (event as PointerEvent).pointerId
        if (!held || by === heldBy) held = false
        if (wanted) wanted = false
        else ask()
      },
      on,
    )
    button.addEventListener(
      'keydown',
      (event) => {
        const key = event.key
        if (event.ctrlKey || event.metaKey || event.shiftKey) return
        if (key === 'Escape' && wanted) {
          wanted = false
          event.stopPropagation()
        } else if (event.altKey ? key === 'ArrowDown' : OPENING.includes(key)) ask()
        else return
        event.preventDefault()
      },
      on,
    )
    // the focus leaving the field (another control, another window) takes the request back
    button.addEventListener('blur', () => (wanted = false), on)
    doc.defaultView?.addEventListener('blur', () => (wanted = held = false), on)
    return () => stop.abort()
  }
  const OPENING = ['Enter', ' ', 'ArrowDown', 'ArrowUp']

  // Select replaces the drawn field (once no press is down on it); the focus moves along, and
  // the list asked for opens, only if the field still has the focus
  let opening: boolean | undefined
  const Loaded = $derived(selectComponent() as unknown as typeof SelectComponent<T> | undefined)
  const Swapped = $derived(Loaded && !held ? Loaded : undefined)
  $effect.pre(() => {
    if (!Swapped) return
    untrack(() => {
      const button = trigger()
      const root = button?.getRootNode() as Document | ShadowRoot | undefined
      const focused = !!button && root?.activeElement === button
      opening = focused ? wanted : undefined
      wanted = false
    })
  })
  $effect(() => {
    if (!Swapped || opening === undefined) return
    const open = opening
    opening = undefined
    void tick().then(() => {
      // the drawn field went with the swap; anything focused since (a dialog) keeps the focus
      if (!host) return
      const doc = host.ownerDocument
      // an editor's frame whose focus went to the shell (or elsewhere) keeps no claim to it
      const view = doc.defaultView
      if (view && view !== view.top && !doc.hasFocus()) return
      const root = host.getRootNode() as Document | ShadowRoot
      const free = (el: Element | null) => !el || el === doc.body || host!.contains(el)
      const outer = doc.activeElement
      if (!free(root.activeElement)) return
      if (root !== doc && !free(outer) && outer !== (root as ShadowRoot).host) return
      inner?.focus()
      if (open && !disabled) trigger()?.click()
    })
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
        aria-expanded={wanted}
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
