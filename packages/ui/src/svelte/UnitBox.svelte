<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The unit inside a number field (docs/spec/shell.md, UI consistency › Units inside number
     fields): the field, given as the child, ends before the unit, which lies over the field's
     end in the muted text colour, takes no pointer and cannot be selected. The child receives
     the unit's id for its `aria-describedby`, so the unit is the field's description. Its look
     is unit-box.css, put into the document with the first box. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import css from '../unit-box.css?inline'
  import { stylesOnce } from '../styles-once'

  let {
    unit,
    children,
    class: className = '',
  }: {
    /** the unit's symbol (pt, px, °, %…), the same in every language; empty draws none */
    unit: string
    /** the field; its argument is the unit's id (undefined without a unit) */
    children: Snippet<[string | undefined]>
    class?: string
  } = $props()

  const uid = $props.id()
  /** the unit's drawn width: the field's text ends before it */
  let width = $state(0)

  /** the unit's width, again when it changes (a font loading) */
  function measure(node: HTMLElement): (() => void) | void {
    const read = (): void => void (width = node.offsetWidth)
    read()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(read)
    observer.observe(node)
    return () => observer.disconnect()
  }
</script>

<span
  class="gladoffice-unit-box {className}"
  class:gladoffice-unit-box-on={!!unit}
  style:--unit-room={unit
    ? `calc(${width}px - 3px${/^[°%×]/.test(unit) ? '' : ' + 0.25em'})`
    : undefined}
  {@attach (node) => stylesOnce(node, 'data-gladoffice-unit-box', css)}
  >{@render children(unit ? `${uid}-unit` : undefined)}{#if unit}<span
      id="{uid}-unit"
      class="gladoffice-unit"
      aria-hidden="true"
      {@attach measure}>{unit}</span
    >{/if}</span
>
