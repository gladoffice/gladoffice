<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  let {
    category,
    type,
    formats,
    label,
    active,
  }: {
    category: string
    type: 'opensAndSaves' | 'exportsOnly'
    formats: string[]
    label: string
    active: boolean
  } = $props()

  const tooltipId = $props.id()
  const formatText = $derived(formats.join(' '))
  const formatStart = $derived(label.indexOf(formatText))
  let button: HTMLButtonElement
  let open = $state(false)
  $effect(() => {
    if (!active) open = false
  })

  /** Measure whole extensions against the space left beside the trailing dots. */
  function fit(node: HTMLButtonElement) {
    const line = node.querySelector<HTMLElement>('.card-format-lines')!
    const items = [...line.querySelectorAll<HTMLElement>('span')]
    const measure = () => {
      for (const item of items) item.hidden = false
      const edge = line.getBoundingClientRect().right
      let full = false
      for (const item of items) {
        full ||= item.getBoundingClientRect().right > edge + 0.5
        item.hidden = full
      }
    }
    const observer = new ResizeObserver(measure)
    observer.observe(node.parentElement!)
    measure()
    return { destroy: () => observer.disconnect() }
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
      if (event.key === 'Escape') open = false
    }
    const outside = (event: PointerEvent) => {
      if (!button.contains(event.target as Node)) open = false
    }
    const observer = new ResizeObserver(place)
    observer.observe(node)
    const slot = button.parentElement!
    slot.addEventListener('transitionend', place)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    document.addEventListener('keydown', dismiss)
    document.addEventListener('pointerdown', outside)
    place()
    return {
      destroy() {
        observer.disconnect()
        slot.removeEventListener('transitionend', place)
        window.removeEventListener('resize', place)
        window.removeEventListener('scroll', place, true)
        document.removeEventListener('keydown', dismiss)
        document.removeEventListener('pointerdown', outside)
        node.remove()
      },
    }
  }
</script>

<button
  bind:this={button}
  use:fit
  type="button"
  class="card-formats {category}"
  data-formats={type}
  aria-label={label}
  aria-describedby={open ? tooltipId : undefined}
  onpointerenter={(event) => {
    if (event.pointerType !== 'touch') open = true
  }}
  onpointerleave={(event) => {
    if (event.pointerType !== 'touch') open = false
  }}
  onfocus={() => (open = true)}
  onblur={() => (open = false)}
  onclick={() => (open = true)}
>
  <span class="card-format-lines" aria-hidden="true">
    {#each formats as format (format)}<span>{format}</span>{/each}
  </span>
  <span class="card-format-more" aria-hidden="true">
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="3" cy="8" r="1" /><circle cx="8" cy="8" r="1" /><circle cx="13" cy="8" r="1" />
    </svg>
  </span>
</button>
{#if open}
  <div use:tooltip id={tooltipId} class="card-format-tooltip" role="tooltip">
    {label.slice(0, formatStart)}<bdi dir="ltr">{formatText}</bdi>{label.slice(
      formatStart + formatText.length,
    )}
  </div>
{/if}
