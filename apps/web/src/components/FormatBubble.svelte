<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { fitFormats } from '../format-fit'
  import { CARD_MOVE_EVENT } from '../home-card-move'
  import { t } from '../i18n/runtime.svelte'

  let {
    category,
    type,
    formats,
    lines,
    actionLabel,
    onAction,
    active,
  }: {
    category: string
    type: 'opens' | 'savesAndExports'
    formats: string[]
    /** the tooltip's lines, each a translated text and the extensions it names */
    lines: { text: string; formats: string }[]
    actionLabel: string
    onAction: () => void
    active: boolean
  } = $props()

  const tooltipId = $props.id()
  /** a line's text around its extensions, which read left to right in every language */
  const parts = (line: { text: string; formats: string }) => {
    const at = line.text.indexOf(line.formats)
    return at < 0
      ? [line.text, '', '']
      : [line.text.slice(0, at), line.formats, line.text.slice(at + line.formats.length)]
  }
  let button: HTMLButtonElement
  let open = $state(false)
  let touch = $state(false)
  const hint = $derived(t(touch ? 'formatsCreateTapHint' : 'formatsCreateClickHint'))
  let press: { id: number; x: number; y: number } | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let suppressClick = false

  function cancelPress() {
    clearTimeout(timer)
    timer = undefined
    if (press) suppressClick = true
    press = undefined
  }
  $effect(() => {
    if (!active) {
      open = false
      cancelPress()
    }
    return cancelPress
  })

  function pointerDown(event: PointerEvent) {
    cancelPress()
    suppressClick = false
    touch = event.pointerType === 'touch' || event.pointerType === 'pen'
    if (!touch || event.button !== 0) return
    open = false
    press = { id: event.pointerId, x: event.clientX, y: event.clientY }
    timer = setTimeout(() => {
      suppressClick = true
      button.focus({ preventScroll: true })
      open = true
    }, 450)
  }

  function pointerMove(event: PointerEvent) {
    if (
      press?.id === event.pointerId &&
      Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10
    )
      cancelPress()
  }

  function pointerUp(event: PointerEvent) {
    if (press?.id !== event.pointerId) return
    clearTimeout(timer)
    timer = undefined
    press = undefined
  }

  /** Keep the tip outside the card's transformed stacking context. */
  function tooltip(node: HTMLDivElement) {
    document.body.append(node)
    const place = () => {
      const anchor = button.getBoundingClientRect()
      const box = node.getBoundingClientRect()
      const left = Math.max(
        8,
        Math.min(anchor.left + (anchor.width - box.width) / 2, innerWidth - box.width - 8),
      )
      const below = anchor.bottom + 6
      const top = below + box.height <= innerHeight - 8 ? below : anchor.top - box.height - 6
      node.style.left = `${left}px`
      node.style.top = `${Math.max(8, Math.min(top, innerHeight - box.height - 8))}px`
    }
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        open = false
        cancelPress()
      }
    }
    const outside = (event: PointerEvent) => {
      if (!button.contains(event.target as Node)) open = false
    }
    const observer = new ResizeObserver(place)
    observer.observe(node)
    const slot = button.parentElement!
    slot.addEventListener('transitionend', place)
    // a Move glides the whole card; the tip follows its bubble frame by frame
    const card = button.closest('.create-slot')
    card?.addEventListener(CARD_MOVE_EVENT, place)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    document.addEventListener('keydown', dismiss)
    document.addEventListener('pointerdown', outside)
    place()
    return {
      destroy() {
        observer.disconnect()
        slot.removeEventListener('transitionend', place)
        card?.removeEventListener(CARD_MOVE_EVENT, place)
        window.removeEventListener('resize', place)
        window.removeEventListener('scroll', place, true)
        document.removeEventListener('keydown', dismiss)
        document.removeEventListener('pointerdown', outside)
        node.remove()
      },
    }
  }
</script>

<svelte:window onpointermove={pointerMove} onpointerup={pointerUp} onpointercancel={cancelPress} />

<button
  bind:this={button}
  type="button"
  class="card-formats {category}"
  data-formats={type}
  aria-label={actionLabel}
  aria-describedby={open ? tooltipId : undefined}
  onpointerenter={(event) => {
    if (event.pointerType === 'touch' || event.pointerType === 'pen') return
    touch = false
    open = true
  }}
  onpointerleave={(event) => {
    if (event.pointerType !== 'touch' && event.pointerType !== 'pen') open = false
  }}
  onpointerdown={pointerDown}
  onfocus={() => {
    if (press) return
    touch = false
    open = true
  }}
  onblur={() => {
    open = false
    cancelPress()
  }}
  oncontextmenu={(event) => event.preventDefault()}
  onclick={(event) => {
    if (suppressClick && event.detail !== 0) {
      event.preventDefault()
      suppressClick = false
      return
    }
    open = false
    onAction()
  }}
>
  <span class="card-format-lines" aria-hidden="true">
    <span class="card-format-list" use:fitFormats>
      {#each formats as format (format)}<span>{format}</span>{/each}
    </span>
  </span>
  <span class="card-format-more" aria-hidden="true">
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="3" cy="8" r="1" /><circle cx="8" cy="8" r="1" /><circle cx="13" cy="8" r="1" />
    </svg>
  </span>
</button>
{#if open}
  <div use:tooltip id={tooltipId} class="card-format-tooltip" role="tooltip">
    {#each lines as line (line.text)}
      {@const [before, list, after] = parts(line)}
      <span class="card-format-tooltip-label">{before}<bdi dir="ltr">{list}</bdi>{after}</span>
    {/each}
    <span class="card-format-tooltip-hint">{hint}</span>
  </div>
{/if}
